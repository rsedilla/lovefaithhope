-- Outbox (DM 1.9, 3.7; SKILL.md §8.2-8.5, §15.9): case 12 database half (a repeated write queues one notice
-- per recipient), who may write which kind (G7, G8, M1), payload limits (F11, case 14), the failed-delivery key.
\ir _actors.psql

-- A parent's booking request enqueues through triggers: booking_received for the family and staff_new_request
-- for every active coordinator (none -> every active admin). Push only when opted in.
:as_owner
UPDATE lfh.booking_type SET rules_approved_by_user_id = test.uid('admin.1@example.invalid'), rules_approved_at = now()
WHERE code = 'initial_assessment';
INSERT INTO lfh.notification_preference (user_id, push_enabled) VALUES (test.uid('parent.a@example.invalid'), true);
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000701', test.btid('initial_assessment'), test.tid('therapist.2@example.invalid'), 'online', test.slot(2, 9), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
    VALUES ('00000000-0000-7000-8000-000000000711', '00000000-0000-7000-8000-000000000701', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), test.consent('A1', 'initial_assessment'))$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A requests an Initial Assessment');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('staff_new_request', 'email', test.uid('coordinator@example.invalid'))$$,
                   '42501', 'G8: lfh_app inserts into the outbox -> permission denied');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000000711' AND kind = 'booking_received' AND channel = 'email'), 1::bigint,
               'booking_received email queued for the family');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000000711' AND kind = 'booking_received' AND channel = 'push'), 1::bigint,
               'and a push row, because Parent A opted in');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'staff_new_request' AND appointment_id = '00000000-0000-7000-8000-000000000701'
                AND recipient_user_id = test.uid('coordinator@example.invalid')), 1::bigint, 'G7: staff_new_request for the active coordinator');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'staff_new_request' AND appointment_id = '00000000-0000-7000-8000-000000000701'
                AND recipient_user_id IN (test.uid('admin.1@example.invalid'), test.uid('admin.2@example.invalid'))), 0::bigint, 'G7: no admin copy while a coordinator is active');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM lfh.notification WHERE kind::text LIKE '%sms%'), 'SKILL.md §1.4: no SMS channel exists');

-- Case 12: the same enqueue twice queues one row (unique keys + ON CONFLICT DO NOTHING).
:as_owner
SELECT lfh.enqueue_one('booking_received', NULL, test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000000701', 1,
                       '00000000-0000-7000-8000-000000000711', NULL, NULL, NULL, now());
SELECT lfh.enqueue_one('booking_received', NULL, test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000000701', 1,
                       '00000000-0000-7000-8000-000000000711', NULL, NULL, NULL, now());
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000000711' AND kind = 'booking_received' AND channel = 'email'), 1::bigint,
               'case 12: repeating the same enqueue still leaves one row per recipient and channel');
-- Case 12: the Idempotency-Key row is unique per user and key.
:as_parent_a
SELECT test.lives($$INSERT INTO lfh.idempotency_key (user_id, key, request_hash) VALUES (test.uid('parent.a@example.invalid'), '00000000-0000-4000-8000-000000000001', test.h('req'))$$, 'case 12: first Idempotency-Key row');
SELECT test.throws($$INSERT INTO lfh.idempotency_key (user_id, key, request_hash) VALUES (test.uid('parent.a@example.invalid'), '00000000-0000-4000-8000-000000000001', test.h('req'))$$, '23505', 'case 12: the same key again -> 23505 (the API replays the stored answer)');
SELECT test.throws($$INSERT INTO lfh.idempotency_key (user_id, key, request_hash) VALUES (test.uid('parent.b@example.invalid'), '00000000-0000-4000-8000-000000000002', test.h('req'))$$, '42501', 'idempotency key for another user -> 42501');

-- Reschedule (revision +1): older pending rows cancelled, the family gets one appointment_rescheduled.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment SET slot = test.slot(2, 14) WHERE id = '00000000-0000-7000-8000-000000000701'$$, 'coordinator reschedules');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE appointment_id = '00000000-0000-7000-8000-000000000701' AND appointment_revision = 1 AND status = 'pending'), 0::bigint,
               'reschedule cancels the older revision''s pending notices');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE appointment_id = '00000000-0000-7000-8000-000000000701' AND kind = 'appointment_rescheduled' AND channel = 'email'), 1::bigint,
               'one appointment_rescheduled email for the family');

-- Job notices (M1): a class past its cut-off, below its minimum, two active coordinators.
:as_owner
INSERT INTO lfh.app_user (id, email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
VALUES ('00000000-0000-7000-8000-000000000702', 'coordinator.2@example.invalid', 'coordinator', 'active', 'Coordinator Two', '$argon2id$test-only$x', now(), now());
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id, status, class_capacity, class_min_to_run, class_cutoff_at)
VALUES ('00000000-0000-7000-8000-000000000703', test.btid('play_group'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'),
        tstzrange(date_trunc('hour', now()) + interval '1 day', date_trunc('hour', now()) + interval '1 day 1 hour'),
        test.uid('coordinator@example.invalid'), 'tentative', 6, 3, now() - interval '1 hour');
:as_worker
SELECT test.ok((SELECT needs_decision FROM lfh.play_group_class WHERE id = '00000000-0000-7000-8000-000000000703'), 'the worker sees the class needs a decision (play_group_class)');
INSERT INTO lfh.notification (kind, channel, recipient_user_id, appointment_id, appointment_revision)
SELECT 'staff_class_below_minimum', 'email', u.id, c.id, c.revision
FROM lfh.play_group_class c CROSS JOIN lfh.app_user u
WHERE c.needs_decision AND u.role = 'coordinator' AND u.status = 'active'
ON CONFLICT DO NOTHING;
INSERT INTO lfh.notification (kind, channel, recipient_user_id, appointment_id, appointment_revision)
SELECT 'staff_class_below_minimum', 'email', u.id, c.id, c.revision
FROM lfh.play_group_class c CROSS JOIN lfh.app_user u
WHERE c.needs_decision AND u.role = 'coordinator' AND u.status = 'active'
ON CONFLICT DO NOTHING;
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'staff_class_below_minimum'), 2::bigint, 'M1: cut-off job run twice -> one row per coordinator');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, appointment_id, appointment_revision)
                     VALUES ('staff_class_below_minimum', 'email', test.uid('coordinator@example.invalid'), '00000000-0000-7000-8000-000000000703', 7)$$,
                   '42501', 'M1: job notice with an old or wrong revision -> 42501');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('staff_class_below_minimum', 'email', test.uid('coordinator@example.invalid'))$$,
                   '42501', 'M1: job notice without its appointment key -> 42501 (notification_worker_insert)');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('staff_new_request', 'email', test.uid('coordinator@example.invalid'))$$,
                   '42501', 'G7: worker inserts staff_new_request -> 42501');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, appointment_id, appointment_revision)
                     VALUES ('booking_confirmed', 'email', test.uid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000000701', 2)$$,
                   '42501', 'G7: worker inserts a family notice -> 42501');
SELECT test.throws($$UPDATE lfh.notification SET payload = '{"code":"1"}' WHERE kind = 'staff_class_below_minimum'$$, 'LF018', 'worker writes a payload -> LF018 (may only clear it)');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'cancelled'$$, '42501', 'WAITING §16.58: worker updates seats -> permission denied');
:as_owner
UPDATE lfh.appointment SET slot = tstzrange(upper(slot), upper(slot) + interval '1 hour') WHERE id = '00000000-0000-7000-8000-000000000703';
:as_worker
INSERT INTO lfh.notification (kind, channel, recipient_user_id, appointment_id, appointment_revision)
SELECT 'staff_class_below_minimum', 'email', u.id, c.id, c.revision
FROM lfh.play_group_class c CROSS JOIN lfh.app_user u
WHERE c.needs_decision AND u.role = 'coordinator' AND u.status = 'active'
ON CONFLICT DO NOTHING;
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'staff_class_below_minimum'), 4::bigint, 'M1: after a reschedule one new row per coordinator for the new revision');

-- Failed deliveries (M1, draft 3.3 L3).
:as_owner
UPDATE lfh.notification SET status = 'failed', payload = NULL, last_error_code = 'smtp_550'
WHERE participant_id = '00000000-0000-7000-8000-000000000711' AND kind = 'booking_received' AND channel = 'email';
:as_worker
INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id)
SELECT 'staff_delivery_failed', 'email', test.uid('coordinator@example.invalid'), n.id FROM lfh.notification n
WHERE n.status = 'failed' AND n.kind <> 'staff_delivery_failed' ON CONFLICT DO NOTHING;
INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id)
SELECT 'staff_delivery_failed', 'email', test.uid('coordinator@example.invalid'), n.id FROM lfh.notification n
WHERE n.status = 'failed' AND n.kind <> 'staff_delivery_failed' ON CONFLICT DO NOTHING;
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'staff_delivery_failed'), 1::bigint, 'M1: failed-deliveries job run twice -> one row per recipient');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('staff_delivery_failed', 'email', test.uid('coordinator@example.invalid'))$$,
                   '42501', 'M1: staff_delivery_failed without failed_notification_id -> 42501 (policy)');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id)
                     SELECT 'staff_delivery_failed', 'email', test.uid('admin.1@example.invalid'), id FROM lfh.notification WHERE status = 'pending' LIMIT 1$$,
                   '23514', 'M1: pointing at a row that is not failed -> 23514');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id)
                     SELECT 'staff_delivery_failed', 'push', test.uid('admin.1@example.invalid'), id FROM lfh.notification WHERE kind = 'staff_delivery_failed' LIMIT 1$$,
                   '23514', 'M1: pointing at another staff_delivery_failed row -> 23514');
:as_super
SELECT set_config('test.sdf_id', (SELECT id::text FROM lfh.notification WHERE kind = 'staff_delivery_failed'), false);
:as_auth
SELECT test.throws(format($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id) VALUES ('staff_delivery_failed', 'email', %L, %L)$$,
                          test.uid('coordinator@example.invalid'), current_setting('test.sdf_id')),
                   '42501', 'draft 3.3 L3: lfh_auth names failed_notification_id (real row) -> permission denied');
SELECT test.throws(format($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id) VALUES ('staff_delivery_failed', 'email', %L, gen_random_uuid())$$,
                          test.uid('coordinator@example.invalid')),
                   '42501', 'draft 3.3 L3: lfh_auth names failed_notification_id (random id) -> permission denied');
-- A test-only login (created here, dropped below; never in infra/bootstrap.sql) with INSERT on the columns and no
-- policy: the BEFORE trigger refuses without a lookup, so a real failed row and a random id answer the same.
:as_super
CREATE ROLE lfh_t_probe NOLOGIN;
GRANT USAGE ON SCHEMA lfh TO lfh_t_probe;
GRANT INSERT (kind, channel, recipient_user_id, failed_notification_id) ON lfh.notification TO lfh_t_probe;
SELECT set_config('test.failed_id', (SELECT id::text FROM lfh.notification WHERE status = 'failed' AND kind <> 'staff_delivery_failed' LIMIT 1), false);
SET SESSION AUTHORIZATION lfh_t_probe;
SELECT test.throws(format($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id) VALUES ('staff_delivery_failed', 'email', %L, %L)$$,
                          test.uid('coordinator@example.invalid'), current_setting('test.failed_id')),
                   '23514', 'draft 3.3 L3: other login, real failed row -> 23514 without lookup');
SELECT test.throws(format($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, failed_notification_id) VALUES ('staff_delivery_failed', 'email', %L, gen_random_uuid())$$,
                          test.uid('coordinator@example.invalid')),
                   '23514', 'draft 3.3 L3: other login, random id -> the same 23514');
RESET SESSION AUTHORIZATION;
REVOKE ALL ON lfh.notification FROM lfh_t_probe;
REVOKE USAGE ON SCHEMA lfh FROM lfh_t_probe;
DROP ROLE lfh_t_probe;

-- lfh_auth: code and change-of-email kinds only, each keyed by its auth_code (F6, G8).
:as_auth
INSERT INTO lfh.app_user (email, role, status, display_name) VALUES ('parent.waiting@example.invalid', 'parent', 'pending_verification', 'Synthetic Waiting Parent');
INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, new_email, expires_at)
VALUES ('00000000-0000-7000-8000-000000000721', test.uid('parent.b@example.invalid'), 'change_email', test.h('code'), 'parent.b.new@example.invalid', now() + interval '15 minutes'),
       ('00000000-0000-7000-8000-000000000722', test.uid('parent.waiting@example.invalid'), 'verify_email', test.h('code2'), NULL, now() + interval '15 minutes');
SELECT test.lives($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload)
                    VALUES ('verify_email_code', 'email', test.uid('parent.waiting@example.invalid'), '00000000-0000-7000-8000-000000000722', '{"code":"123456"}')$$,
                  'G8: lfh_auth queues a verification code');
SELECT test.lives($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload)
                    VALUES ('change_email_code', 'email', test.uid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000000721', '{"code":"654321","to":"parent.b.new@example.invalid"}')$$,
                  'F6: change_email_code for the new address');
SELECT test.lives($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload)
                    VALUES ('change_email_notice', 'email', test.uid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000000721', '{"to":"parent.b.new@example.invalid"}')$$,
                  'F6: and change_email_notice for the same auth_code');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload)
                     VALUES ('verify_email_code', 'email', test.uid('parent.waiting@example.invalid'), '00000000-0000-7000-8000-000000000722', '{"code":"123456"}')$$,
                   '23505', 'the same code notice twice -> 23505 (one per auth_code, kind and channel)');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('staff_new_request', 'email', test.uid('coordinator@example.invalid'))$$,
                   '42501', 'G8: lfh_auth inserts staff_new_request -> 42501');
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id) VALUES ('booking_confirmed', 'email', test.uid('parent.c@example.invalid'), '00000000-0000-7000-8000-000000000722')$$,
                   '42501', 'G8: lfh_auth inserts a family notice -> 42501');
SELECT test.throws($$SELECT 1 FROM lfh.notification$$, '42501', 'G8: lfh_auth reads the outbox -> permission denied');
-- F11 / case 14: no key but code and to, for any login.
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload)
                     VALUES ('reset_password_code', 'email', test.uid('parent.c@example.invalid'), '00000000-0000-7000-8000-000000000722', '{"code":"000000","amount":"1"}')$$,
                   '23514', 'F11: payload with an extra key (lfh_auth) -> 23514');
:as_owner
SELECT test.throws($$INSERT INTO lfh.notification (kind, channel, recipient_user_id, payload) VALUES ('verify_email_code', 'email', test.uid('parent.waiting@example.invalid'), '{"code":"000000","url":"https://x"}')$$,
                   '23514', 'F11: payload with an extra key (owner) -> 23514');
:as_coordinator
SELECT test.throws($$SELECT payload FROM lfh.notification$$, '42501', 'office cannot read outbox payloads (codes) -> permission denied');
SELECT test.ok(test.rows($$SELECT 1 FROM lfh.notification WHERE status = 'failed'$$) >= 1, 'office reads failed deliveries');
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.notification$$), 0::bigint, 'parents read no outbox rows');
