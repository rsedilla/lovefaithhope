-- Case 14 (SKILL.md §7.8, §7.11, §10.6, §10.8, §5.27), database half: no audit or outbox row holds a full Zoom
-- link, a password, a code, a session ID, a name, an email, a phone number, a payment image, its file name or a
-- payment reference number. audit.auth_event has no IP address column. API log checks belong to the API suite.
\ir _actors.psql
\ir _paid_dyad.psql

-- Payments: a rejected proof, a second proof approved. Reference numbers TEST-0001 / TEST-0002.
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000a11', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'TEST-0001')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000a11', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads proof 1');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000000a11', 'unclear'), true, 'coordinator rejects proof 1');
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000a12', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'bank_transfer', 'TEST-0002')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000a12', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads proof 2');
:as_coordinator
SELECT test.is(lfh.approve_payment('00000000-0000-7000-8000-000000000a12'), true, 'coordinator approves proof 2');
SELECT test.is((SELECT count(*) FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000a12')), 1::bigint, 'coordinator views the image (access-logged)');

-- Zoom link change: the change log keeps host + fingerprint only.
SELECT test.is(test.affected($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/meet/t1-new?pwd=SECRETPWD', updated_by_user_id = test.uid('coordinator@example.invalid') WHERE therapist_id = test.tid('therapist.1@example.invalid')$$),
               1::bigint, 'coordinator changes Therapist 1''s Zoom link');

-- AAC screening answers (owner insert, so the trigger logs them like any other insert).
:as_owner
INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods,
                                       uses_aac_tool, aac_tool_name, preferred_mode, home_languages, note)
VALUES (test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), 'my_child', 'child', '{gestures,pictures}',
        true, 'TESTTOOLNAME', 'online', '{Filipino,English}', 'TESTNOTESECRET');
-- Guardian contact change, name change.
:as_parent_a
-- (ADR 0055: through change_own_name() and change_own_phone(), after lfh_auth's password re-check of this request.)
SELECT current_setting('app.request_id') AS rid \gset
:as_auth
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
VALUES (test.uid('parent.a@example.invalid'), 'phone_recheck_passed', test.uid('parent.a@example.invalid'), :'rid');
:as_parent_a
SELECT set_config('app.request_id', :'rid', false) IS NOT NULL AS same_request \gset
SELECT test.is(lfh.change_own_phone('+15550109999') || '/' || lfh.change_own_name('TESTNEWNAME'), 'done/done',
               'Parent A changes the own phone and name');

-- Sign-in side: password change, session, codes.
:as_auth
UPDATE lfh.app_user SET password_hash = '$argon2id$TESTHASHSECRET', password_changed_at = now() WHERE id = test.uid('parent.c@example.invalid');
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('TESTSESSION'), test.uid('parent.c@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
INSERT INTO lfh.app_user (email, role, status, display_name) VALUES ('parent.waiting@example.invalid', 'parent', 'pending_verification', 'Synthetic Waiting Parent');
INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, expires_at)
VALUES ('00000000-0000-7000-8000-000000000a21', test.uid('parent.waiting@example.invalid'), 'verify_email', test.h('TESTCODE'), now() + interval '15 minutes');
INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload)
VALUES ('verify_email_code', 'email', test.uid('parent.waiting@example.invalid'), '00000000-0000-7000-8000-000000000a21', '{"code":"918273"}');
INSERT INTO audit.auth_event (user_id, kind, actor_user_id) VALUES (test.uid('parent.c@example.invalid'), 'signin_ok', test.uid('parent.c@example.invalid'));

-- The worker sends the code: a sent row must drop its payload.
:as_worker
SELECT test.throws($$UPDATE lfh.notification SET status = 'sent', sent_at = now() WHERE auth_code_id = '00000000-0000-7000-8000-000000000a21'$$,
                   '23514', 'case 14: a sent code notice that keeps its payload -> 23514');
SELECT test.is(test.affected($$UPDATE lfh.notification SET status = 'sent', sent_at = now(), payload = NULL WHERE auth_code_id = '00000000-0000-7000-8000-000000000a21'$$),
               1::bigint, 'the worker marks it sent and clears the code');

-- Checks over every audit row and every outbox row.
:as_super
CREATE TEMP TABLE all_logs AS
  SELECT 'change_log' AS src, to_jsonb(c)::text AS body FROM audit.change_log c
  UNION ALL SELECT 'access_log', to_jsonb(a)::text FROM audit.access_log a
  UNION ALL SELECT 'auth_event', to_jsonb(e)::text FROM audit.auth_event e
  UNION ALL SELECT 'outbox', to_jsonb(n)::text FROM lfh.notification n;
-- A body without what holds digits by chance: UUIDs, full dates and times, 64- and 32-digit hex values, link fingerprints
-- and transaction numbers. Each pattern takes exactly that value, so digits glued to one stay (holdsCode() in
-- apps/api/test/helpers.ts has the same list).
CREATE FUNCTION pg_temp.without_random(p_body text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(p_body,
    '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', '#', 'gi'),
    '\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::\d{2})?)', '#', 'g'),
    '(?<![0-9a-f])(?:[0-9a-f]{64}|[0-9a-f]{32})(?![0-9a-f])', '#', 'gi'),
    '"sha256_12": ?"[0-9a-f]{12}"', '#', 'g'),
    '"txid": ?"?\d+"?', '#', 'g') $$;
SELECT test.ok((SELECT count(*) FROM all_logs WHERE src = 'change_log') > 20, 'sanity: the change log has rows to check');
SELECT test.is((SELECT count(*) FROM all_logs WHERE body LIKE '%TEST-000%'), 0::bigint, 'case 14: no payment reference number in any log or outbox row');
SELECT test.is((SELECT count(*) FROM all_logs WHERE body ILIKE '%89504e47%' OR body LIKE '%iVBORw0KGgo%' OR body ILIKE '%image/png%'),
               0::bigint, 'case 14: no payment image bytes (hex or base64) and no image type in any log or outbox row');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'payment_proof'), 0::bigint, 'DM 1.11: payment_proof is not change-logged');
SELECT test.ok((SELECT bool_and(coalesce(new_row ->> 'reference_no', '[redacted]') = '[redacted]' AND coalesce(old_row ->> 'reference_no', '[redacted]') = '[redacted]')
                FROM audit.change_log WHERE table_name = 'payment'), 'SKILL.md §5.27: reference_no is [redacted] in every payment change-log row');
SELECT test.ok((SELECT count(*) FROM audit.change_log WHERE table_name = 'payment') >= 4, 'sanity: payment inserts and reviews are change-logged');
SELECT test.is((SELECT count(*) FROM all_logs WHERE body LIKE '%/meet/%' OR body LIKE '%SECRETPWD%'), 0::bigint,
               'case 14: no full Zoom link (path or password) in any log or outbox row');
SELECT test.ok((SELECT bool_and(jsonb_typeof(new_row -> 'url') = 'object'
                                AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(new_row -> 'url') k) = '{host,sha256_12}'
                                AND new_row #>> '{url,host}' = 'example.invalid')
                FROM audit.change_log WHERE table_name = 'meeting_link' AND new_row IS NOT NULL),
               'SKILL.md §7.11: meeting_link change-log rows keep only host + a 12-character fingerprint');
SELECT test.ok((SELECT count(*) FROM audit.change_log WHERE table_name = 'meeting_link' AND operation = 'UPDATE'
                AND new_row #>> '{url,sha256_12}' IS DISTINCT FROM old_row #>> '{url,sha256_12}') = 1, 'the fingerprint shows the link changed');
SELECT test.is((SELECT count(*) FROM all_logs WHERE body LIKE '%TESTNOTESECRET%' OR body LIKE '%TESTTOOLNAME%' OR body LIKE '%gestures%'), 0::bigint,
               'screening answers are not in the change log');
SELECT test.is((SELECT count(*) FROM all_logs WHERE src <> 'outbox' AND (body LIKE '%@example.invalid%' OR body LIKE '%+1555%' OR body LIKE '%TESTNEWNAME%')),
               0::bigint, 'case 14: no email, phone number or name in any audit row');
SELECT test.is((SELECT count(*) FROM all_logs WHERE body LIKE '%argon2id%' OR body LIKE '%TESTHASHSECRET%'), 0::bigint, 'case 14: no password hash in any log');
SELECT test.is((SELECT count(*) FROM all_logs WHERE body LIKE '%' || encode(test.h('TESTSESSION'), 'hex') || '%'
                                                 OR body LIKE '%' || encode(test.h('TESTCODE'), 'hex') || '%'
                                                 OR strpos(pg_temp.without_random(body), '918273') > 0), 0::bigint,
               'case 14: no session id hash, code hash or sent code in any log or outbox row');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name IN ('user_session', 'auth_code', 'mfa_recovery_code', 'idempotency_key', 'notification')),
               0::bigint, 'sessions, codes, recovery codes, idempotency keys and the outbox are not change-logged');
SELECT test.ok((SELECT bool_and(coalesce(new_row ->> 'password_hash', '[redacted]') = '[redacted]') FROM audit.change_log WHERE table_name = 'app_user'),
               'password_hash is [redacted] in app_user change-log rows');
SELECT test.is((SELECT count(*) FROM information_schema.columns
                WHERE table_schema = 'audit' AND (data_type IN ('inet', 'cidr') OR column_name ~* '(^|_)(ip|ip_address|user_agent|cookie|session)($|_)')),
               0::bigint, 'case 14: no IP, user-agent, cookie or session column in any audit table');
SELECT test.is((SELECT count(*) FROM information_schema.columns WHERE table_schema = 'audit' AND table_name = 'auth_event'
                AND column_name NOT IN ('id', 'occurred_at', 'user_id', 'kind', 'actor_user_id', 'request_id')), 0::bigint,
               'audit.auth_event has exactly the DM columns (no IP address)');
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE resource = 'payment_proof' AND payment_id = '00000000-0000-7000-8000-000000000a12' AND outcome = 'allowed'),
               1::bigint, 'the image view wrote one access-log row with the payment id only');
