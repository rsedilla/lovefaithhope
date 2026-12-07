-- Cases 10 and 11, database half: admin MFA reset (G1, SKILL.md §3.16), sign-out and "your sessions" on lfh_auth
-- (G3, L2), unverified staff sessions (H1), session columns lfh_auth can't set (L3), push on a shared device (M3).
-- Each lfh_auth statement is the DM 1.1 statement, sent straight to the database.
\ir _actors.psql

-- Setup: Therapist 1 has two live sessions (S-old-1 verified, S-old-2), a push subscription and 10 recovery codes.
:as_owner
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('t1-old-1'), test.uid('therapist.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('t1-old-2'), test.uid('therapist.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = test.h('t1-old-1');
INSERT INTO lfh.mfa_recovery_code (user_id, code_hash)
SELECT test.uid('therapist.1@example.invalid'), test.h('rc-' || g) FROM generate_series(1, 10) g;
:as_therapist_1
SELECT test.is(lfh.register_push(test.h('t1-old-2'), 'https://push.example.invalid/t1', 'k', 'a', NULL), false, 'H1: register_push on an unverified staff session -> false');
SELECT test.is(lfh.register_push(test.h('t1-old-1'), 'https://push.example.invalid/t1', 'k', 'a', NULL), true, 'register_push on a verified staff session -> true');

-- G1: admin MFA reset, all in one transaction.
:as_coordinator
SELECT test.is(lfh.admin_reset_mfa(test.uid('therapist.1@example.invalid')), false, 'G1: admin_reset_mfa by a coordinator -> false');
:as_admin
SELECT test.is(lfh.admin_reset_mfa(test.uid('admin.1@example.invalid')), false, 'G1: admin_reset_mfa on the own account -> false');
SELECT test.is(lfh.admin_reset_mfa(test.uid('parent.a@example.invalid')), false, 'G1: admin_reset_mfa on a parent -> false');
:as_super
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE kind = 'mfa_reset_by_admin'), 0::bigint, 'G1: refused resets log nothing');
:as_admin
SELECT test.is(lfh.admin_reset_mfa(test.uid('therapist.1@example.invalid')), true, 'G1: admin resets Therapist 1');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE user_id = test.uid('therapist.1@example.invalid')), 0::bigint, 'G1: no session left');
SELECT test.is((SELECT count(*) FROM lfh.push_subscription WHERE user_id = test.uid('therapist.1@example.invalid')), 0::bigint, 'G1: no push subscription left');
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('therapist.1@example.invalid')), 0::bigint, 'G1: no recovery code left');
SELECT test.is((SELECT count(*) FROM lfh.staff_mfa WHERE user_id = test.uid('therapist.1@example.invalid')), 0::bigint, 'G1: no TOTP left');
SELECT test.ok((SELECT mfa_reset_at IS NOT NULL FROM lfh.app_user WHERE email = 'therapist.1@example.invalid'), 'G1: mfa_reset_at set');
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE kind = 'mfa_reset_by_admin' AND user_id = test.uid('therapist.1@example.invalid')
                AND actor_user_id = test.uid('admin.1@example.invalid')), 1::bigint, 'G1: one mfa_reset_by_admin event with the admin as actor');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'staff_mfa' AND operation = 'DELETE'
                AND old_row ->> 'totp_secret_enc' = '[redacted]'), 1::bigint, 'G1: the TOTP delete is change-logged with the secret redacted');
:as_therapist_1
SELECT test.is(lfh.actor_role(), NULL::text, 'G1 / case 10: after the reset Therapist 1 has no actor role on lfh_app');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment$$) + test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'G1: and reads nothing');

-- Old session can't enrol (session older than mfa_reset_at); a new session can, once.
:as_owner
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('t1-before'), test.uid('therapist.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
UPDATE lfh.app_user SET mfa_reset_at = clock_timestamp() + interval '1 second' WHERE email = 'therapist.1@example.invalid';
:as_auth
SELECT test.throws($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES (test.uid('therapist.1@example.invalid'), '\x01', now())$$,
                   '42501', 'G1: hand-written enrolment with only a pre-reset session -> 42501');
SELECT test.is(test.affected($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
  SELECT s.user_id, '\x01', now() FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('t1-before') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active' AND u.role <> 'parent' AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
    AND lfh.auth_cooldown_until(u.id) IS NULL
  ON CONFLICT (user_id) DO NOTHING$$), 0::bigint, 'G1: the enrolment statement with a pre-reset session inserts 0 rows');
:as_owner
SELECT pg_sleep(1.1);
:as_auth
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('t1-new'), test.uid('therapist.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
SELECT test.is(test.affected($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
  SELECT s.user_id, '\x02', now() FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('t1-new') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active' AND u.role <> 'parent' AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
    AND lfh.auth_cooldown_until(u.id) IS NULL
  ON CONFLICT (user_id) DO NOTHING$$), 1::bigint, 'G1: a session created after the reset enrols (1 row)');
SELECT test.is(test.affected($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
  SELECT s.user_id, '\x03', now() FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('t1-new') AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
  ON CONFLICT (user_id) DO NOTHING$$), 0::bigint, 'G1: a second enrolment never overwrites (0 rows)');
SELECT test.throws($$UPDATE lfh.staff_mfa SET totp_secret_enc = '\x09' WHERE user_id = test.uid('therapist.1@example.invalid')$$, '42501', 'G1: lfh_auth swaps a TOTP secret in place -> permission denied');
SELECT test.throws($$DELETE FROM lfh.staff_mfa WHERE user_id = test.uid('therapist.1@example.invalid')$$, '42501', 'G1: lfh_auth deletes a TOTP row -> permission denied');

-- L3: lfh_auth can't choose created_at or mfa_verified_at.
SELECT test.throws($$INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, created_at)
                     VALUES (test.h('x1'), test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '2 days', now() + interval '1 day')$$,
                   '42501', 'L3: session INSERT naming created_at -> permission denied');
SELECT test.throws($$INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, mfa_verified_at)
                     VALUES (test.h('x2'), test.uid('therapist.2@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day', now())$$,
                   '42501', 'L3: session INSERT naming mfa_verified_at -> permission denied');
SELECT test.throws($$UPDATE lfh.user_session SET created_at = now() + interval '1 day'$$, '42501', 'L3: session UPDATE of created_at -> permission denied');

-- H1: who can be verified. Parent sessions never; staff without TOTP never.
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('pa-1'), test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('pa-2'), test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('pb-1'), test.uid('parent.b@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('t2-unv'), test.uid('therapist.2@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('t2-ok'),  test.uid('therapist.2@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
SELECT test.ok((SELECT created_at BETWEEN now() - interval '1 minute' AND now() AND mfa_verified_at IS NULL FROM lfh.user_session WHERE id_hash = test.h('pa-1')), 'L3: an allowed insert gets the database created_at and no mfa_verified_at');
SELECT test.throws($$UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = test.h('pa-1')$$, '42501', 'H1: marking a parent session verified -> 42501');
UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = test.h('t2-ok');

-- H1: with an unverified staff session (t2-unv) the gated statements match 0 rows; the verified one works.
SELECT test.is(test.rows($$SELECT o.public_id FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id JOIN lfh.user_session o ON o.user_id = s.user_id
  WHERE s.id_hash = test.h('t2-unv') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)$$), 0::bigint, 'H1: "your sessions" with an unverified staff session -> 0 rows');
SELECT test.is(test.rows($$SELECT o.public_id FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id JOIN lfh.user_session o ON o.user_id = s.user_id
  WHERE s.id_hash = test.h('t2-ok') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)$$), 2::bigint, 'H1: the same list with the verified session -> 2 rows (positive control)');
SELECT test.is(test.affected($$DELETE FROM lfh.user_session o USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('t2-unv') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND o.user_id = s.user_id$$), 0::bigint, 'H1: sign out everywhere from an unverified staff session -> 0 rows');
SELECT test.is(test.affected($$UPDATE lfh.app_user u SET password_hash = 'x', password_changed_at = now() FROM lfh.user_session s
  WHERE s.id_hash = test.h('t2-unv') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND u.id = s.user_id AND u.status = 'active'
    AND lfh.auth_cooldown_until(u.id) IS NULL$$), 0::bigint, 'H1: password change from an unverified staff session -> 0 rows');
SELECT test.throws($$INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) VALUES (test.uid('therapist.1@example.invalid'), test.h('new-rc'))$$,
                   '42501', 'H1: recovery codes for a user with no verified session -> 42501');

-- G3 / case 11: revoke and sign out on lfh_auth, keyed by the current session.
SELECT test.is(test.affected(format($$DELETE FROM lfh.user_session o USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('pa-1') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND o.user_id = s.user_id AND o.public_id = %L$$,
  (SELECT public_id FROM lfh.user_session WHERE id_hash = test.h('pb-1')))), 0::bigint, 'G3: Parent A revokes Parent B session by public_id -> 0 rows');
SELECT test.is(test.affected(format($$DELETE FROM lfh.user_session o USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('pa-1') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND o.user_id = s.user_id AND o.public_id = %L$$,
  (SELECT public_id FROM lfh.user_session WHERE id_hash = test.h('pa-2')))), 1::bigint, 'G3: Parent A revokes the own other session -> 1 row');
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE id_hash = test.h('pb-1')), 1::bigint, 'G3: Parent B session untouched');
-- L2: an expired session can't sign out everywhere, but can sign out itself.
:as_owner
UPDATE lfh.user_session SET idle_expires_at = now() - interval '1 minute' WHERE id_hash = test.h('pa-1');
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('pa-3'), test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
:as_auth
SELECT test.is(test.affected($$DELETE FROM lfh.user_session o USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = test.h('pa-1') AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND o.user_id = s.user_id$$), 0::bigint, 'L2: sign out everywhere with an expired session -> 0 rows');
SELECT test.is(test.affected($$DELETE FROM lfh.user_session WHERE id_hash = test.h('pa-1')$$), 1::bigint, 'L2: sign out (this device) with the expired session -> 1 row');
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE id_hash = test.h('pa-3')), 1::bigint, 'L2: the live session survives');

-- G3: lfh_app has no grant on sessions or auth events.
:as_parent_a
SELECT test.throws($$DELETE FROM lfh.user_session$$, '42501', 'G3: lfh_app deletes sessions -> permission denied');
SELECT test.throws($$INSERT INTO audit.auth_event (user_id, kind) VALUES (test.uid('parent.a@example.invalid'), 'signout')$$, '42501', 'G3: lfh_app writes auth events -> permission denied');
SELECT test.throws($$SELECT lfh.session_is_actors(test.h('pa-3'))$$, '42501', 'M3: session_is_actors() is internal -> permission denied');

-- M3: push on a shared device. Parent A (session pa-3) registers endpoint E, then Parent B (pb-1) on the same browser.
SELECT test.is(lfh.register_push(test.h('pb-1'), 'https://push.example.invalid/E', 'k', 'a', NULL), false, 'M3: Parent A registers with Parent B session hash -> false');
SELECT test.is(lfh.register_push(test.h('pa-1'), 'https://push.example.invalid/E', 'k', 'a', NULL), false, 'M3: register_push with an ended session -> false');
SELECT test.is(lfh.register_push(test.h('pa-3'), 'https://push.example.invalid/E', 'kA', 'aA', 'phone'), true, 'M3: Parent A registers E');
SELECT test.is(lfh.register_push(test.h('pa-3'), 'https://push.example.invalid/E', 'kA', 'aA', 'phone'), true, 'M3: registering the same endpoint again -> true, no 23505');
:as_parent_b
SELECT test.is(lfh.register_push(test.h('pb-1'), 'https://push.example.invalid/E', 'kB', 'aB', 'phone'), true, 'M3: Parent B registers the same endpoint');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.push_subscription WHERE endpoint = 'https://push.example.invalid/E'), 1::bigint, 'M3: exactly one row for the endpoint');
SELECT test.is((SELECT user_id FROM lfh.push_subscription WHERE endpoint = 'https://push.example.invalid/E'), test.uid('parent.b@example.invalid'), 'M3: owned by the last user');
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE id_hash = test.h('pa-3')), 1::bigint, 'M3: Parent A session untouched');
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.push_subscription$$), 0::bigint, 'M3: Parent A sees no subscription now');
