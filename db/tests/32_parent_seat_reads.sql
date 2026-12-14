-- The parent's two seat read functions for the booking screens (migration 0018; ADR 0047 Decisions 2, 5 and 6;
-- SKILL.md §4.4, §4.16, §5.24-5.26, §8.2; permission cases 2, 4, 12 and 15, database half). Directly against the
-- database: lfh.parent_seat_proofs() gives only the seat's own parent the count (staff uploads included) and the
-- newest proof's source and status, never an image, method, reference number or uploader; everyone else gets an
-- empty set. lfh.parent_notice_queued() answers only the seat's own parent, only for the four booking email kinds
-- and only at the appointment's current revision. Shared Dyad of _paid_dyad.psql: seat A1 (Parent A), seat B1
-- (Parent B), both pending and needing payment. Synthetic data only.
\ir _actors.psql
\ir _paid_dyad.psql

-- 1. The office adds a screenshot to seat A1: Parent A reads one proof, the newest one staff-added and waiting.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000003201', current_setting('test.seat_a')::uuid, test.uid('coordinator@example.invalid'), 'gcash', 'TEST-3201')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000003201', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: a coordinator adds a screenshot to seat A1');
:as_parent_a
SELECT test.is((SELECT proofs || '/' || latest_source || '/' || latest_status FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)),
               '1/staff/submitted', 'ADR 0047 D6: Parent A reads one proof on seat A1 (staff-added), newest staff/submitted');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'case 15: Parent A still reads no payment row (not their upload)');

-- 2. The office rejects it; Parent A uploads one in the portal: two proofs, the newest the parent's own, waiting.
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000003201', 'unclear'), true, 'setup: the staff proof is rejected');
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000003202', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'TEST-3202')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000003202', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: Parent A uploads a screenshot to seat A1 in the portal');
SELECT test.is((SELECT proofs || '/' || latest_source || '/' || latest_status FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)),
               '2/portal/submitted', 'the newest proof is now the parent''s own portal upload; the count holds both');

-- 3. The office rejects the portal one and adds another: three, the newest staff-added again.
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000003202', 'amount_mismatch'), true, 'setup: the portal proof is rejected');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
    VALUES ('00000000-0000-7000-8000-000000003203', current_setting('test.seat_a')::uuid, test.uid('coordinator@example.invalid'), 'bank_transfer')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000003203', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: the coordinator adds a third screenshot');
:as_parent_a
SELECT test.is((SELECT proofs || '/' || latest_source || '/' || latest_status FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)),
               '3/staff/submitted', 'three proofs on seat A1 (the limit), the newest staff-added and waiting');
SELECT test.is((SELECT count(*) FROM lfh.payment), 1::bigint, 'Parent A still reads only the own upload row');

-- 4. Nobody else learns anything, and it looks the same as a seat that doesn't exist.
:as_parent_b
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)$$), 0::bigint,
               'case 2 / case 15: Parent B asks about Parent A''s seat in the shared Dyad -> empty');
SELECT test.is((SELECT proofs || '/' || coalesce(latest_source::text, '-') || '/' || coalesce(latest_status::text, '-') FROM lfh.parent_seat_proofs(current_setting('test.seat_b')::uuid)),
               '0/-/-', 'positive control: Parent B reads the own seat (no proof yet)');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs('00000000-0000-7000-8000-0000000032ff')$$), 0::bigint, 'an unknown seat -> the same empty set');
:as_parent_a2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)$$), 0::bigint,
               'case 15: A1''s second guardian (not the seat''s parent) -> empty');
:as_therapist_1
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)$$), 0::bigint, 'case 15: Therapist 1 -> empty');
:as_coordinator
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)$$), 0::bigint,
               'the office reads payments directly, not through the parent''s function -> empty');
:as_app_none
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)$$), 0::bigint, 'no actor -> empty');

-- 5. Notices: only the own seat, only the booking kinds, only at the current revision.
:as_parent_a
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_received'), true,
               'Parent A: the booking email for seat A1 was queued');
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_confirmed'), false, 'no confirmation queued for a pending seat');
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'reminder'), false, 'another kind -> false');
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_b')::uuid, 'booking_received'), false,
               'case 2: Parent A asks about Parent B''s seat -> false');
:as_parent_a2
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_received'), false, 'A1''s second guardian -> false');
:as_therapist_1
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_received'), false, 'Therapist 1 -> false');
:as_coordinator
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_received'), false, 'the office -> false (reads the outbox itself)');
:as_app_none
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_received'), false, 'no actor -> false');

-- The office moves the Dyad: a new revision, the changed-time email at it; the old booking email no longer counts.
:as_coordinator
SELECT test.is(test.affected($$UPDATE lfh.appointment SET slot = test.slot(3, 13) WHERE id = '00000000-0000-7000-8000-000000000a01'$$), 1::bigint,
               'setup: the coordinator moves the Dyad');
:as_parent_a
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'appointment_rescheduled'), true,
               'Parent A: the changed-time email for seat A1 was queued at the new revision');
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'booking_received'), false,
               'the booking email of the earlier revision no longer counts');
:as_parent_b
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_b')::uuid, 'appointment_rescheduled'), true, 'positive control: Parent B, own seat');

-- 6. The clinic revokes Parent A's link to A1: both functions answer as for a stranger.
:as_owner
UPDATE lfh.guardian_client_link
   SET status = 'revoked', revoked_at = now(), revoked_by_user_id = test.uid('coordinator@example.invalid'), revoke_reason = 'custody_change'
 WHERE guardian_id = test.gid('parent.a@example.invalid') AND client_id = test.cid('A1');
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.parent_seat_proofs(current_setting('test.seat_a')::uuid)$$), 0::bigint,
               'case 4 / case 15: link to A1 revoked -> empty');
SELECT test.is(lfh.parent_notice_queued(current_setting('test.seat_a')::uuid, 'appointment_rescheduled'), false, 'link to A1 revoked -> false');

-- 7. Grants: lfh_app only; the worker and the sign-in login cannot call them.
:as_super
SELECT test.ok(has_function_privilege('lfh_app', 'lfh.parent_seat_proofs(uuid)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_worker', 'lfh.parent_seat_proofs(uuid)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_auth', 'lfh.parent_seat_proofs(uuid)', 'EXECUTE')
               AND has_function_privilege('lfh_app', 'lfh.parent_notice_queued(uuid, lfh.notification_kind)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_worker', 'lfh.parent_notice_queued(uuid, lfh.notification_kind)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_auth', 'lfh.parent_notice_queued(uuid, lfh.notification_kind)', 'EXECUTE'),
               'case 13: only lfh_app may call the two functions');
