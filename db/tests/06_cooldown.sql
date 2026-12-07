-- Per-account cool-down (ADR 0015 Decision 2; SKILL.md §3.18; DM 1.1, §10), cases 10 and 11, database half.
-- Earlier failures are inserted by the test setup as lfh_owner with chosen occurred_at values. Each user below
-- is a fresh synthetic account, so the scenarios don't share events.
\ir _actors.psql

:as_owner
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
SELECT 'cool.' || n || '@example.invalid', 'therapist', 'active', 'Cool ' || n, '$argon2id$test-only$x', now(), now()
FROM generate_series(1, 9) AS n;
INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
SELECT id, '\x01', now() FROM lfh.app_user WHERE email LIKE 'cool.%' AND email <> 'cool.9@example.invalid';  -- cool.9: not enrolled
-- Sessions: S-unv (unverified) and S-ok (verified before the failures) for cool.1; S-new for cool.9.
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('c1-unv'), test.uid('cool.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('c1-ok'),  test.uid('cool.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('c9-new'), test.uid('cool.9@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = test.h('c1-ok');

-- Five wrong second-factor codes for cool.1 (and cool.9) within 15 minutes.
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, occurred_at)
SELECT test.uid(e), 'mfa_failed', test.uid(e), now() - make_interval(mins => n)
FROM unnest(ARRAY['cool.1@example.invalid', 'cool.9@example.invalid']) AS e, generate_series(1, 5) AS n;
:as_auth
SELECT test.ok(lfh.auth_cooldown_until(test.uid('cool.1@example.invalid')) IS NOT NULL, 'cool-down: 5 mfa_failed in 15 minutes -> a cool-down');
SELECT test.ok(lfh.auth_cooldown_until(test.uid('cool.1@example.invalid')) BETWEEN now() + interval '13 minutes' AND now() + interval '15 minutes',
               'cool-down: it ends 15 minutes after the 5th (latest) failure');
SELECT test.throws($$UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = test.h('c1-unv')$$, 'LF040', 'cool-down: hand-written verify during the cool-down -> LF040');
SELECT test.is(test.affected($$UPDATE lfh.user_session s SET mfa_verified_at = now() FROM lfh.app_user u
  WHERE s.id_hash = test.h('c1-unv') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.id = s.user_id AND u.status = 'active' AND u.role <> 'parent' AND lfh.auth_cooldown_until(u.id) IS NULL$$),
  0::bigint, 'cool-down: the DM second-factor statement matches 0 rows during the cool-down');
SELECT test.is(test.affected($$UPDATE lfh.user_session SET last_seen_at = now(), idle_expires_at = now() + interval '30 minutes'
  WHERE id_hash = test.h('c1-ok') AND idle_expires_at > now() AND absolute_expires_at > now()$$), 1::bigint,
  'cool-down: a session verified before the cool-down keeps working (extend, no LF040)');
SELECT test.throws($$INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
                     VALUES (test.h('c1-x'), test.uid('cool.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day')$$,
                   '42501', 'cool-down: a new session during the cool-down -> 42501 (session_auth_insert)');
SELECT test.throws($$INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) VALUES (test.uid('cool.1@example.invalid'), test.h('rc'))$$,
                   '42501', 'cool-down: new recovery codes during the cool-down -> 42501 (recovery_code_auth_insert)');
SELECT test.throws($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES (test.uid('cool.9@example.invalid'), '\x01', now())$$,
                   '42501', 'cool-down: first enrolment during the cool-down -> 42501 (staff_mfa_auth_insert)');
SELECT test.is(test.affected($$UPDATE lfh.mfa_recovery_code SET used_at = now() WHERE user_id = test.uid('cool.1@example.invalid') AND used_at IS NULL
                               AND lfh.auth_cooldown_until(test.uid('cool.1@example.invalid')) IS NULL$$), 0::bigint,
  'cool-down: spending a recovery code with the DM condition -> 0 rows');

-- Mixed failures count together; both orders. Positive control: 2 + 2 -> no cool-down.
:as_owner
INSERT INTO audit.auth_event (user_id, kind, occurred_at)
SELECT test.uid('cool.2@example.invalid'), k::audit.auth_event_kind, now() - make_interval(mins => n)
FROM (VALUES ('signin_failed', 6), ('signin_failed', 5), ('signin_failed', 4), ('mfa_failed', 3), ('mfa_failed', 2)) AS v(k, n);
INSERT INTO audit.auth_event (user_id, kind, occurred_at)
SELECT test.uid('cool.3@example.invalid'), k::audit.auth_event_kind, now() - make_interval(mins => n)
FROM (VALUES ('mfa_failed', 6), ('mfa_failed', 5), ('signin_failed', 4), ('signin_failed', 3), ('signin_failed', 2)) AS v(k, n);
INSERT INTO audit.auth_event (user_id, kind, occurred_at)
SELECT test.uid('cool.4@example.invalid'), k::audit.auth_event_kind, now() - make_interval(mins => n)
FROM (VALUES ('signin_failed', 6), ('signin_failed', 5), ('mfa_failed', 3), ('mfa_failed', 2)) AS v(k, n);
INSERT INTO audit.auth_event (user_id, kind, occurred_at)
SELECT test.uid('cool.5@example.invalid'), k::audit.auth_event_kind, now() - make_interval(mins => n)
FROM (VALUES ('recheck_failed', 6), ('recheck_failed', 5), ('signin_failed', 4), ('signin_failed', 3), ('mfa_failed', 2)) AS v(k, n);
:as_auth
SELECT test.ok(lfh.auth_cooldown_until(test.uid('cool.2@example.invalid')) IS NOT NULL, 'cool-down: 3 signin_failed then 2 mfa_failed -> cool-down');
SELECT test.ok(lfh.auth_cooldown_until(test.uid('cool.3@example.invalid')) IS NOT NULL, 'cool-down: 2 mfa_failed then 3 signin_failed -> cool-down');
SELECT test.is(lfh.auth_cooldown_until(test.uid('cool.4@example.invalid')), NULL::timestamptz, 'cool-down: 2 + 2 failures -> none (positive control)');
SELECT test.ok(lfh.auth_cooldown_until(test.uid('cool.5@example.invalid')) IS NOT NULL, 'cool-down: wrong re-check passwords count with sign-in and code failures');
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('c4-ok'), test.uid('cool.4@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
SELECT test.is(test.affected($$UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = test.h('c4-ok')$$), 1::bigint, 'cool-down: with no cool-down the right code verifies the session');

-- Window and end.
:as_owner
INSERT INTO audit.auth_event (user_id, kind, occurred_at)          -- 5th failure 14 minutes ago
SELECT test.uid('cool.6@example.invalid'), 'signin_failed', now() - make_interval(mins => 14 + n) FROM generate_series(0, 4) n;
INSERT INTO audit.auth_event (user_id, kind, occurred_at)          -- 5th failure 16 minutes ago
SELECT test.uid('cool.7@example.invalid'), 'signin_failed', now() - make_interval(mins => 16 + n) FROM generate_series(0, 4) n;
INSERT INTO audit.auth_event (user_id, kind, occurred_at)          -- spread over 20 minutes, never 5 within 15
SELECT test.uid('cool.8@example.invalid'), 'signin_failed', now() - make_interval(mins => n * 5) FROM generate_series(0, 4) n;
INSERT INTO audit.auth_event (user_id, kind, occurred_at)          -- kinds that don't count
SELECT test.uid('admin.2@example.invalid'), k::audit.auth_event_kind, now() - interval '1 minute'
FROM unnest(ARRAY['code_failed', 'invite_failed', 'cooldown_refused', 'lockout_started']) k, generate_series(1, 5);
:as_auth
SELECT test.ok(lfh.auth_cooldown_until(test.uid('cool.6@example.invalid')) BETWEEN now() AND now() + interval '1 minute 1 second',
               'cool-down: 5th failure 14 minutes ago -> cool-down ending about a minute from now');
SELECT test.is(lfh.auth_cooldown_until(test.uid('cool.7@example.invalid')), NULL::timestamptz, 'cool-down: 5th failure 16 minutes ago -> over');
SELECT test.is(lfh.auth_cooldown_until(test.uid('cool.8@example.invalid')), NULL::timestamptz, 'cool-down: 5 failures over 20 minutes, never 5 within 15 -> none');
SELECT test.is(lfh.auth_cooldown_until(test.uid('admin.2@example.invalid')), NULL::timestamptz, 'cool-down: code_failed, invite_failed, cooldown_refused, lockout_started do not count');

-- Parents too; Parent B unaffected.
:as_owner
INSERT INTO audit.auth_event (user_id, kind, occurred_at)
SELECT test.uid('parent.a@example.invalid'), 'signin_failed', now() - make_interval(mins => n) FROM generate_series(1, 5) n;
:as_auth
SELECT test.throws($$INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
                     VALUES (test.h('pa-x'), test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day')$$,
                   '42501', 'cool-down: Parent A with 5 failed sign-ins -> new session refused');
SELECT test.lives($$INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
                    VALUES (test.h('pb-x'), test.uid('parent.b@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day')$$,
                  'cool-down: Parent B unaffected');
-- lfh_auth can't backdate or forward-date an event (no column grant on occurred_at).
SELECT test.throws($$INSERT INTO audit.auth_event (user_id, kind, occurred_at) VALUES (test.uid('parent.b@example.invalid'), 'signin_ok', now() - interval '1 hour')$$,
                   '42501', 'lfh_auth sets auth_event.occurred_at -> permission denied');
SELECT test.throws($$UPDATE audit.auth_event SET occurred_at = now() - interval '1 day' WHERE user_id = test.uid('parent.a@example.invalid')$$,
                   '42501', 'lfh_auth rewrites an auth event -> 42501 (no UPDATE grant)');

-- Only lfh_auth may call it.
:as_parent_a
SELECT test.throws($$SELECT lfh.auth_cooldown_until(test.uid('parent.a@example.invalid'))$$, '42501', 'auth_cooldown_until() as lfh_app -> permission denied');
:as_worker
SELECT test.throws($$SELECT lfh.auth_cooldown_until(test.uid('parent.a@example.invalid'))$$, '42501', 'auth_cooldown_until() as lfh_worker -> permission denied');
