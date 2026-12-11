-- Part 4 of the first staff sign-in, database half (ADR 0044, ADR 0045; SKILL.md §3.13, §3.18, §8.2, §8.3;
-- DM 1.1 "TOTP enrolment", "New recovery codes", "Count of unused recovery codes", 3.7, 4.5, 4.7, §10; cases 10,
-- 11, 13, 14). Every lfh_auth statement is the DM 1.1 statement, sent straight to the database as lfh_auth; the
-- helper functions below only wrap those statements so each transaction can be written once (SECURITY INVOKER:
-- they run as the login that calls them). Synthetic accounts only.
\ir _actors.psql

-- ---- the DM 1.1 statements, as test helpers ----------------------------------------------------------------
:as_super
-- "New recovery codes" steps 2 and 3. Returns the rows step 3 inserted. Step 2 deletes the old set and, from the
-- deleted rows, queues the notice and writes the auth event (ADR 0045).
CREATE FUNCTION test.p4_replace(p_hash bytea, p_req text, p_codes bytea[]) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE v bigint;
BEGIN
  WITH old AS (
    DELETE FROM lfh.mfa_recovery_code c
    USING lfh.user_session s, lfh.app_user u, lfh.staff_mfa m
    WHERE s.id_hash = p_hash AND c.user_id = s.user_id AND u.id = s.user_id AND m.user_id = s.user_id
      AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
      AND s.mfa_verified_at IS NOT NULL
      AND u.status = 'active' AND u.role <> 'parent'
      AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
      AND lfh.auth_cooldown_until(u.id) IS NULL
    RETURNING c.user_id
  ), who AS (
    SELECT DISTINCT user_id FROM old
  ), notice AS (
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, status)
    SELECT 'recovery_codes_notice'::lfh.notification_kind, 'email'::lfh.notification_channel, user_id,
           'pending'::lfh.notification_status
    FROM who
    ON CONFLICT DO NOTHING
  )
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
  SELECT user_id, 'recovery_codes_replaced'::audit.auth_event_kind, user_id, p_req FROM who;

  INSERT INTO lfh.mfa_recovery_code (user_id, code_hash)
  SELECT s.user_id, h
  FROM lfh.user_session s
  JOIN lfh.app_user  u ON u.id = s.user_id
  JOIN lfh.staff_mfa m ON m.user_id = s.user_id
  CROSS JOIN unnest(p_codes) AS h
  WHERE s.id_hash = p_hash
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND s.mfa_verified_at IS NOT NULL
    AND u.status = 'active' AND u.role <> 'parent'
    AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
    AND lfh.auth_cooldown_until(u.id) IS NULL;
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;

-- Enrolment step 1 (lock and `fresh`, ADR 0044 Decision 2): 'none', 'fresh' or 'old'.
CREATE FUNCTION test.p4_enrol_lock(p_hash bytea) RETURNS text
LANGUAGE sql SET search_path = pg_catalog AS $$
  SELECT coalesce((SELECT CASE WHEN s.created_at > now() - interval '5 minutes' THEN 'fresh' ELSE 'old' END
                   FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
                   WHERE s.id_hash = p_hash
                     AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
                     AND u.status = 'active' AND u.role <> 'parent'
                     AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
                   FOR UPDATE OF u), 'none')
$$;

-- Enrolment step 2. p_rechecked = $3 (the password was re-checked in this transaction). Returns rows inserted.
CREATE FUNCTION test.p4_enrol_insert(p_hash bytea, p_secret bytea, p_rechecked boolean) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE v bigint;
BEGIN
  INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
  SELECT s.user_id, p_secret, now()
  FROM lfh.user_session s
  JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = p_hash
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active' AND u.role <> 'parent'
    AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
    AND lfh.auth_cooldown_until(u.id) IS NULL
    AND (p_rechecked OR s.created_at > now() - interval '5 minutes')
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;

-- Enrolment step 3: verify the enrolling session. Returns rows updated.
CREATE FUNCTION test.p4_enrol_verify(p_hash bytea) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE v bigint;
BEGIN
  UPDATE lfh.user_session s SET mfa_verified_at = now()
  FROM lfh.staff_mfa m
  WHERE s.id_hash = p_hash
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND m.user_id = s.user_id AND m.enrolled_at = now();
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;

-- The count of unused codes (DM 1.1): "unused/set_size", or NULL when no row.
CREATE FUNCTION test.p4_count(p_hash bytea) RETURNS text
LANGUAGE sql SET search_path = pg_catalog AS $$
  SELECT (SELECT count(c.id) FILTER (WHERE c.used_at IS NULL) || '/' || count(c.id)
          FROM lfh.user_session s
          JOIN lfh.app_user  u ON u.id = s.user_id
          JOIN lfh.staff_mfa m ON m.user_id = s.user_id
          LEFT JOIN lfh.mfa_recovery_code c ON c.user_id = s.user_id
          WHERE s.id_hash = p_hash
            AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
            AND s.mfa_verified_at IS NOT NULL
            AND u.status = 'active' AND u.role <> 'parent'
          GROUP BY s.id_hash)
$$;
CREATE FUNCTION test.p4_codes(p_tag text) RETURNS bytea[] LANGUAGE sql IMMUTABLE AS $$
  SELECT array_agg(test.h(p_tag || '-' || g) ORDER BY g) FROM generate_series(1, 10) g
$$;
CREATE FUNCTION test.p4_notices(p_email text) RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT count(*) FROM lfh.notification WHERE recipient_user_id = test.uid(p_email) AND kind = 'recovery_codes_notice'
$$;
CREATE FUNCTION test.p4_events(p_email text) RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid(p_email) AND kind = 'recovery_codes_replaced'
$$;
CREATE FUNCTION test.p4_has_code(p_email text, p_code bytea) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM lfh.mfa_recovery_code WHERE user_id = test.uid(p_email) AND code_hash = p_code AND used_at IS NULL)
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO PUBLIC;

-- ---- cast: synthetic staff, made on the owner login ----------------------------------------------------------
-- p4.t1 and p4.t2: enrolled, 10 codes each, a verified session (S-ok) and an unverified one (S-unv).
-- p4.new, p4.new2: unclaimed staff that have just set a password and signed in (no TOTP yet).
:as_owner
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
SELECT 'p4.' || n || '@example.invalid', 'therapist', 'active', 'P4 ' || n, '$argon2id$test-only$x', now(), now()
FROM unnest(ARRAY['t1', 't2', 'new', 'new2', 'old', 'cool']) AS n;
INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
SELECT id, '\x01', now() FROM lfh.app_user WHERE email IN ('p4.t1@example.invalid', 'p4.t2@example.invalid');
INSERT INTO lfh.mfa_recovery_code (user_id, code_hash)
SELECT test.uid('p4.' || n || '@example.invalid'), h
FROM unnest(ARRAY['t1', 't2']) AS n, unnest(test.p4_codes('old')) AS h;
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, device_label)
VALUES (test.h('t1-ok'),  test.uid('p4.t1@example.invalid'),  now(), now() + interval '1 hour', now() + interval '1 day', 'Synthetic Device 7731'),
       (test.h('t1-unv'), test.uid('p4.t1@example.invalid'),  now(), now() + interval '1 hour', now() + interval '1 day', NULL),
       (test.h('t2-ok'),  test.uid('p4.t2@example.invalid'),  now(), now() + interval '1 hour', now() + interval '1 day', NULL),
       (test.h('pa'),     test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day', NULL);
UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash IN (test.h('t1-ok'), test.h('t2-ok'));

-- ---- the count (ADR 0045 Decision 2; case 10) ---------------------------------------------------------------
:as_auth
SELECT test.is(test.p4_count(test.h('t1-ok')), '10/10', 'count: 10 unused of a set of 10');
SELECT test.is(test.p4_count(test.h('t2-ok')), '10/10', 'count: Therapist 2''s session reads Therapist 2''s numbers');
SELECT test.is(test.p4_count(test.h('t1-unv')), NULL::text, 'count / case 10: an unverified staff session gets no row (not zeros)');
SELECT test.is(test.p4_count(test.h('pa')), NULL::text, 'count / case 10: a parent session gets no row');
SELECT test.is(test.p4_count(test.h('nobody')), NULL::text, 'count / case 11: an unknown session gets no row');
:as_owner
UPDATE lfh.mfa_recovery_code SET used_at = now() WHERE code_hash = test.h('old-1') AND user_id = test.uid('p4.t1@example.invalid');
:as_auth
SELECT test.is(test.p4_count(test.h('t1-ok')), '9/10', 'count: one used code -> 9 of 10');
:as_parent_a
SELECT test.throws($$SELECT count(*) FROM lfh.mfa_recovery_code$$, '42501', 'count / case 13: lfh_app can''t count recovery codes (permission denied)');
:as_therapist_1
SELECT test.throws($$SELECT count(*) FROM lfh.mfa_recovery_code$$, '42501', 'count / case 13: not even a staff actor on lfh_app');

-- ---- unverified staff session: new codes do nothing (H1; case 10) -----------------------------------------
:as_auth
SELECT test.is(test.p4_replace(test.h('t1-unv'), 'req-unv', test.p4_codes('unv')), 0::bigint, 'H1: new codes with an unverified session insert 0 rows');
SELECT test.is(test.p4_notices('p4.t1@example.invalid'), 0::bigint, 'H1: and queue no notice');
SELECT test.is(test.p4_events('p4.t1@example.invalid'), 0::bigint, 'H1: and write no recovery_codes_replaced event');
SELECT test.ok(test.p4_has_code('p4.t1@example.invalid', test.h('old-2')), 'H1: the old codes are unchanged');
SELECT test.is(test.p4_replace(test.h('pa'), 'req-pa', test.p4_codes('pa')), 0::bigint, 'case 10: new codes with a parent session insert 0 rows, no notice');
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE kind = 'recovery_codes_replaced'), 0::bigint, 'nothing refused wrote an event');

-- ---- one replacement: one notice, one event, same transaction (ADR 0045) -------------------------------------
:as_auth
BEGIN;
SELECT test.is(test.p4_replace(test.h('t1-ok'), 'req-r1', test.p4_codes('r1')), 10::bigint, 'replace: step 3 inserts the 10 new codes');
ROLLBACK;
SELECT test.is(test.p4_notices('p4.t1@example.invalid'), 0::bigint, 'replace rolled back: no notice');
SELECT test.is(test.p4_events('p4.t1@example.invalid'), 0::bigint, 'replace rolled back: no event');
SELECT test.ok(test.p4_has_code('p4.t1@example.invalid', test.h('old-2')), 'replace rolled back: the old codes are still there');

BEGIN;
SELECT test.p4_replace(test.h('t1-ok'), 'req-r1', test.p4_codes('r1'));
COMMIT;
SELECT test.is(test.p4_notices('p4.t1@example.invalid'), 1::bigint, 'replace: exactly one recovery_codes_notice after commit');
SELECT test.is(test.p4_events('p4.t1@example.invalid'), 1::bigint, 'replace: exactly one recovery_codes_replaced event');
:as_super
SELECT test.ok((SELECT n.channel = 'email' AND n.status = 'pending' AND n.payload IS NULL AND n.auth_code_id IS NULL
                       AND n.created_at = (SELECT max(c.created_at) FROM lfh.mfa_recovery_code c WHERE c.user_id = n.recipient_user_id)
                FROM lfh.notification n WHERE n.recipient_user_id = test.uid('p4.t1@example.invalid') AND n.kind = 'recovery_codes_notice'),
               'replace: the notice is email, pending, no payload, no auth_code_id, created with the new set');
SELECT test.ok((SELECT e.user_id = test.uid('p4.t1@example.invalid') AND e.actor_user_id = e.user_id AND e.request_id = 'req-r1'
                       AND e.occurred_at = (SELECT n.created_at FROM lfh.notification n WHERE n.recipient_user_id = e.user_id AND n.kind = 'recovery_codes_notice')
                FROM audit.auth_event e WHERE e.kind = 'recovery_codes_replaced'),
               'replace: the event names the account as user and actor, the request ID, and the notice''s time');
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t1@example.invalid')), 10::bigint, 'replace: exactly 10 codes after');
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t1@example.invalid') AND code_hash = ANY (test.p4_codes('old'))), 0::bigint,
               'ADR 0044 Decision 3: none of the old codes is left (an old code then fails at sign-in)');
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t2@example.invalid')), 10::bigint, 'replace: Therapist 2''s codes are untouched');
:as_auth
SELECT test.is(test.p4_count(test.h('t1-ok')), '10/10', 'count: a new set -> 10 of 10 again');

BEGIN;
SELECT test.p4_replace(test.h('t1-ok'), 'req-r2', test.p4_codes('r2'));
COMMIT;
SELECT test.is(test.p4_notices('p4.t1@example.invalid'), 2::bigint, 'replace twice: two notices, one per replacement');
SELECT test.is(test.p4_events('p4.t1@example.invalid'), 2::bigint, 'replace twice: two events');

-- Case 14: no code, count, IP or device anywhere.
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification n WHERE n.kind = 'recovery_codes_notice' AND n.payload IS NOT NULL), 0::bigint,
               'case 14: the notice payload is always NULL');
SELECT test.is((SELECT array_agg(column_name::text ORDER BY column_name) FROM information_schema.columns
                WHERE table_schema = 'audit' AND table_name = 'auth_event'),
               '{actor_user_id,id,kind,occurred_at,request_id,user_id}'::text[], 'case 14: audit.auth_event has no column for an IP address');
SELECT test.is((SELECT count(*) FROM (
                  SELECT row_to_json(n)::text AS t FROM lfh.notification n WHERE n.kind = 'recovery_codes_notice'
                  UNION ALL SELECT row_to_json(e)::text FROM audit.auth_event e WHERE e.kind = 'recovery_codes_replaced'
                  UNION ALL SELECT row_to_json(c)::text FROM audit.change_log c) x
                WHERE x.t LIKE '%Synthetic Device 7731%'
                   OR EXISTS (SELECT 1 FROM unnest(test.p4_codes('r2') || test.p4_codes('old')) h WHERE position(encode(h, 'hex') IN x.t) > 0)),
               0::bigint, 'case 14: no notice, auth event or change-log row holds a code hash or the device label');

-- Five replaced events don't start a cool-down (they are not counted kinds).
:as_owner
INSERT INTO audit.auth_event (user_id, kind, actor_user_id) SELECT test.uid('p4.t2@example.invalid'), 'recovery_codes_replaced', NULL FROM generate_series(1, 5);
:as_auth
SELECT test.is(lfh.auth_cooldown_until(test.uid('p4.t2@example.invalid')), NULL::timestamptz, 'recovery_codes_replaced is not counted by auth_cooldown_until()');

-- ---- enqueued twice -> one row (§8.3, §15.9; DM 3.7 every-kind test) -----------------------------------------
:as_auth
BEGIN;
INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) VALUES (test.uid('p4.t2@example.invalid'), test.h('twice-1'));
INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending') ON CONFLICT DO NOTHING;
INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending') ON CONFLICT DO NOTHING;
SELECT test.is(test.p4_notices('p4.t2@example.invalid'), 1::bigint, 'case 12 / §8.3: the notice enqueued twice in one transaction -> one row (notification_recovery_once)');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending')$$,
                   '23505', 'without ON CONFLICT the second insert -> 23505');
ROLLBACK;

-- ---- what the database refuses (ADR 0045 backstops) --------------------------------------------------------
:as_auth
SELECT test.throws_seq(ARRAY[
  $$DELETE FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t2@example.invalid')$$,
  $$INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) SELECT test.uid('p4.t2@example.invalid'), h FROM unnest(test.p4_codes('x1')) h$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], '23514', 'guard: codes replaced without the notice or the event -> 23514 at commit');
SELECT test.throws_seq(ARRAY[
  $$DELETE FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t2@example.invalid')$$,
  $$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending')$$,
  $$INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) SELECT test.uid('p4.t2@example.invalid'), h FROM unnest(test.p4_codes('x2')) h$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], '23514', 'guard: with the notice but without the recovery_codes_replaced event -> 23514 at commit');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], '23514', 'guard: a notice with no new set -> 23514 at commit');
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t2@example.invalid')), 10::bigint, 'guard: the refused attempts left Therapist 2''s codes unchanged');
SELECT test.throws($$INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id, occurred_at) VALUES (test.uid('p4.t2@example.invalid'), 'recovery_codes_replaced', NULL, 'x', now())$$,
                   '42501', 'an auth event naming occurred_at -> permission denied');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status, created_at) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending', now())$$,
                   '42501', 'a notice naming created_at -> permission denied (the unique key can''t be chosen)');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status, payload) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending', '{"code":"000000"}')$$,
                   '23514|42501', 'case 14: a notice with a payload is refused');
:as_owner
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status, payload) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending', '{"code":"000000"}')$$,
                   '23514', 'case 14: a notice with a payload -> 23514 (notification_recovery_notice), even for the owner');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'push', test.uid('p4.t2@example.invalid'), 'pending')$$,
                   '23514', 'the notice goes by email only (notification_code_email)');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, status) VALUES ('recovery_codes_notice', 'email', test.gid('parent.a@example.invalid'), 'pending')$$,
                   '23514', 'the notice goes to an account, never a guardian record (notification_staff_or_code)');
:as_auth
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status, not_before) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending', now() + interval '1 day')$$,
                   '42501', 'policy: a notice put off (not_before in the future) -> 42501');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('parent.a@example.invalid'), 'pending')$$,
                   '42501', 'policy: a notice for a parent -> 42501');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.new@example.invalid'), 'pending')$$,
                   '42501', 'policy: a notice for a staff user with no TOTP and no verified live session -> 42501');
:as_owner
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, occurred_at)
SELECT test.uid('p4.t2@example.invalid'), 'recheck_failed', NULL, now() - make_interval(mins => n) FROM generate_series(1, 5) n;
:as_auth
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, status) VALUES ('recovery_codes_notice', 'email', test.uid('p4.t2@example.invalid'), 'pending')$$,
                   '42501', 'policy: a notice during a cool-down -> 42501');
BEGIN;
SELECT test.is(test.p4_replace(test.h('t2-ok'), 'req-cool', test.p4_codes('cool')), 0::bigint, 'cool-down: the replace statements sent anyway insert 0 rows');
COMMIT;
SELECT test.is(test.p4_notices('p4.t2@example.invalid'), 0::bigint, 'cool-down: no notice');
SELECT test.is(test.p4_events('p4.t2@example.invalid'), 5::bigint, 'cool-down: no new event (only the 5 the setup inserted)');
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t2@example.invalid') AND code_hash = ANY (test.p4_codes('old'))), 10::bigint,
               'cool-down: the old codes are unchanged');

-- admin_reset_mfa() deletes the codes on lfh_app and needs no notice (the guard acts for lfh_auth only).
:as_admin
SELECT test.is(lfh.admin_reset_mfa(test.uid('p4.t1@example.invalid')), true, 'admin_reset_mfa deletes the codes and commits');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = test.uid('p4.t1@example.invalid')), 0::bigint, 'admin_reset_mfa: no code left');
SELECT test.is(test.p4_notices('p4.t1@example.invalid'), 2::bigint, 'admin_reset_mfa queues no notice');

-- ---- first enrolment (ADR 0044 Decision 2; DM 1.1) -----------------------------------------------------------
-- p4.new: S-fresh (1 minute old) and S-other; p4.old: S-old (6 minutes old, back-dated as the owner, L3).
:as_auth
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('new-fresh'), test.uid('p4.new@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('new-other'), test.uid('p4.new@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('old-s'),     test.uid('p4.old@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('cool-s'),    test.uid('p4.cool@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
:as_owner
UPDATE lfh.user_session SET created_at = now() - interval '1 minute' WHERE id_hash IN (test.h('new-fresh'), test.h('new-other'), test.h('cool-s'));
UPDATE lfh.user_session SET created_at = now() - interval '6 minutes' WHERE id_hash = test.h('old-s');
:as_auth
SELECT test.is(test.p4_enrol_lock(test.h('new-fresh')), 'fresh', 'ADR 0044 (a): step 1 reports a 1-minute-old session as fresh');
SELECT test.is(test.p4_enrol_lock(test.h('old-s')), 'old', 'ADR 0044 (b): step 1 reports a 6-minute-old session as not fresh');
SELECT test.is(test.p4_enrol_lock(test.h('pa')), 'none', 'step 1: a parent session finds no row');

-- (b) not fresh and no password re-checked: step 2 inserts nothing.
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('old-s'), '\x02', false), 0::bigint, 'ADR 0044 (b): on an older session step 2 without the re-check -> 0 rows');
COMMIT;
SELECT test.is((SELECT count(*) FROM lfh.staff_mfa WHERE user_id = test.uid('p4.old@example.invalid')), 0::bigint, 'ADR 0044 (b): no staff_mfa row');
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('old-s'), '\x02', true), 1::bigint, 'ADR 0044 (b) control: with the re-check it enrols');
ROLLBACK;

-- (d) cool-down on a fresh session: refused.
:as_owner
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, occurred_at)
SELECT test.uid('p4.cool@example.invalid'), 'signin_failed', NULL, now() - make_interval(mins => n) FROM generate_series(1, 5) n;
:as_auth
SELECT test.ok(lfh.auth_cooldown_until(test.uid('p4.cool@example.invalid')) IS NOT NULL, 'ADR 0044 (d): the account is in a cool-down (step 1b refuses)');
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('cool-s'), '\x02', false), 0::bigint, 'ADR 0044 (d): step 2 sent anyway on a fresh session during a cool-down -> 0 rows');
COMMIT;
SELECT test.throws($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES (test.uid('p4.cool@example.invalid'), '\x01', now())$$,
                   '42501', 'ADR 0044 (d): a hand-written enrolment during the cool-down -> 42501 (staff_mfa_auth_insert)');

-- (a) fresh, no password: steps 2-4 on S-fresh; only S-fresh becomes verified; the first set queues no notice.
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('new-fresh'), '\x02', false), 1::bigint, 'ADR 0044 (a): fresh session, no re-check: step 2 inserts the staff_mfa row');
SELECT test.is(test.p4_enrol_verify(test.h('new-fresh')), 1::bigint, 'enrolment step 3 verifies the enrolling session');
SELECT test.is(test.p4_replace(test.h('new-fresh'), 'req-first', test.p4_codes('first')), 10::bigint, 'enrolment step 4: the first 10 codes');
COMMIT;
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE user_id = test.uid('p4.new@example.invalid') AND mfa_verified_at IS NOT NULL AND id_hash = test.h('new-fresh')), 1::bigint,
               'first enrolment: S-fresh is verified');
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE id_hash = test.h('new-other') AND mfa_verified_at IS NULL), 1::bigint, 'first enrolment: S-other stays unverified');
SELECT test.is(test.p4_notices('p4.new@example.invalid'), 0::bigint, 'ADR 0045: the first set at enrolment queues no notice');
SELECT test.is(test.p4_events('p4.new@example.invalid'), 0::bigint, 'ADR 0045: and writes no recovery_codes_replaced event');
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('p4.new@example.invalid') AND kind = 'recheck_failed'), 0::bigint,
               'ADR 0044 (a): no recheck_failed row');
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('new-fresh'), '\x03', true), 0::bigint, 'a second enrolment -> 0 rows (never overwrites)');
SELECT test.is(test.p4_enrol_insert(test.h('new-other'), '\x03', true), 0::bigint, 'an enrolment from the other session -> 0 rows (set-up finished elsewhere)');
COMMIT;
SELECT test.is((SELECT count(*) FROM lfh.staff_mfa WHERE user_id = test.uid('p4.new@example.invalid') AND totp_secret_enc = '\x02'), 1::bigint, 'the first secret stays');

-- After an admin MFA reset and a new enrolment, still no notice (the reset deleted the codes).
:as_owner
SELECT pg_sleep(0.01);
:as_admin
SELECT test.is(lfh.admin_reset_mfa(test.uid('p4.new@example.invalid')), true, 'admin reset of p4.new');
:as_auth
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('new-again'), test.uid('p4.new@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('new-again'), '\x04', false), 1::bigint, 'after the reset a new fresh session enrols');
SELECT test.is(test.p4_enrol_verify(test.h('new-again')), 1::bigint, 'and is verified');
SELECT test.is(test.p4_replace(test.h('new-again'), 'req-again', test.p4_codes('again')), 10::bigint, 'and gets 10 codes');
COMMIT;
SELECT test.is(test.p4_notices('p4.new@example.invalid'), 0::bigint, 'ADR 0045: no notice from the enrolment after a reset either');

-- ---- an unverified enrolling session with a wrong re-check: cool-down then nothing (DM §10) -------------------
:as_owner
UPDATE lfh.user_session SET created_at = now() - interval '6 minutes' WHERE id_hash = test.h('new-other');
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, created_at)
VALUES (test.h('new2-s'), test.uid('p4.new2@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day', now() - interval '6 minutes');
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, occurred_at)
SELECT test.uid('p4.new2@example.invalid'), 'recheck_failed', test.uid('p4.new2@example.invalid'), now() - make_interval(mins => n) FROM generate_series(1, 5) n;
:as_auth
BEGIN;
SELECT test.is(test.p4_enrol_insert(test.h('new2-s'), '\x05', true), 0::bigint, '5 wrong re-check passwords: the enrolment with the right one is refused (0 rows)');
COMMIT;
SELECT test.throws($$INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES (test.uid('p4.new2@example.invalid'), '\x01', now())$$,
                   '42501', 'and a hand-written enrolment -> 42501 (staff_mfa_auth_insert)');
