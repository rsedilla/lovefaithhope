-- Staff add a family's payment screenshot (migration 0016; ADR 0046 Decision 3, ADR 0047 Decisions 1-3, 5;
-- SKILL.md §5.24-5.27; permission cases 13, 14, 15 and 16, database half). Directly against the database:
-- the write that should fail must fail. Shared Dyad of _paid_dyad.psql: seat A1 (Parent A), seat B1 (Parent B),
-- both pending and needing payment. Synthetic data only.
\ir _actors.psql
\ir _paid_dyad.psql

-- 1. A coordinator adds a screenshot to seat A1, as themselves. It waits; the seat is not confirmed.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000002901', current_setting('test.seat_a')::uuid, test.uid('coordinator@example.invalid'), 'gcash', 'TEST-2901')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002901', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'ADR 0046 D3: a coordinator adds a screenshot to seat A1');
:as_super
SELECT test.is((SELECT source::text || '/' || status::text FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000002901'), 'staff/submitted',
               'the database marks it staff-added and waiting');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid), 'pending',
               'case 16: a staff upload alone never confirms the seat');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE created_at >= now() - interval '1 minute'
                  AND kind IN ('booking_confirmed', 'seat_confirmed')), 0::bigint, 'case 16: and queues no confirmation');

-- case 16: with a staff-added proof waiting, nobody confirms the seat, not even with an override.
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'case 16: coordinator confirms seat A1 while the staff proof waits -> LF031');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed', override_rules = '{eligibility}',
                       rule_override_reason = 'clinic_decision' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'case 16 / §5.18: an override does not help -> LF031');
:as_owner
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'case 16 (database level): the owner login confirms it -> LF031');

-- 2. No upload-and-approve shortcut, no other uploader, no chosen source.
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, status, reviewed_by_user_id, reviewed_at)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('coordinator@example.invalid'), 'gcash', 'approved',
                             test.uid('coordinator@example.invalid'), now())$$,
                   '42501', 'case 16: a coordinator inserts an already approved proof -> 42501 (no column grant on status)');
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
                   '42501', 'the office adds a proof in Parent B''s name -> 42501 (the uploader is always the actor)');
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('admin.1@example.invalid'), 'gcash')$$,
                   '42501', 'a coordinator adds a proof in another office user''s name -> 42501');
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, source)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('coordinator@example.invalid'), 'gcash', 'portal')$$,
                   '42501', 'the office sets source itself -> 42501 (no column grant; the database decides)');
SELECT test.throws($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-0000000029ff', 'image/png', test.png())$$,
                   '42501', 'the office adds an image to a payment that is not its own waiting one -> 42501');
:as_owner
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, status, reviewed_by_user_id, reviewed_at)
    VALUES (current_setting('test.seat_b')::uuid, test.uid('coordinator@example.invalid'), 'gcash', 'approved',
            test.uid('coordinator@example.invalid'), now())$$],
  'LF034', 'case 16 (database level): even the owner login cannot insert an approved staff proof -> LF034');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, source)
    VALUES ('00000000-0000-7000-8000-000000002902', current_setting('test.seat_b')::uuid, test.uid('admin.1@example.invalid'), 'bank_transfer', 'portal')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002902', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'owner login: an admin-uploaded proof sent as source portal');
SELECT test.is((SELECT source::text FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000002902'), 'staff',
               'source follows the uploader''s role, whatever the statement sent');
SELECT test.throws($$UPDATE lfh.payment SET source = 'portal' WHERE id = '00000000-0000-7000-8000-000000002902'$$,
                   'LF034', 'source never changes, also for the owner login -> LF034');
:as_coordinator
SELECT test.throws($$UPDATE lfh.payment SET source = 'portal' WHERE id = '00000000-0000-7000-8000-000000002902'$$,
                   '42501', 'the office changes source -> 42501 (no column grant)');
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000002902', 'unclear'), true, 'setup: the admin''s proof on seat B1 is rejected');

-- 3. Case 15: a therapist never adds a proof; a parent still cannot add one to another family's seat.
:as_therapist_1
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('therapist.1@example.invalid'), 'gcash')$$,
                   '42501', 'case 15: Therapist 1 adds a proof to a seat in the own Dyad -> 42501');
SELECT test.throws($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002901', 'image/png', test.png())$$,
                   '42501', 'case 15: Therapist 1 adds an image to the staff proof -> 42501');
:as_therapist_2
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('therapist.2@example.invalid'), 'gcash')$$,
                   '42501', 'case 15: Therapist 2 adds a proof -> 42501');
:as_owner
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('therapist.1@example.invalid'), 'gcash')$$,
                   '42501', 'case 15 (database level): a therapist is never the uploader, also for the owner login -> 42501');
:as_parent_a
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method)
                     VALUES (current_setting('test.seat_b')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$,
                   '42501', 'case 15: Parent A still cannot add a proof to Parent B''s seat -> 42501');

-- 4. ADR 0047 Decision 2: the seat's parent reads only the status; nobody else reads anything.
:as_parent_a
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid)::text, 'submitted',
               'Decision 2: Parent A reads that the clinic''s screenshot on seat A1 is being checked');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000002901'$$), 0::bigint,
               'case 15 / Decision 2: Parent A cannot read the staff-added row (method, reference number)');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000002901')$$), 0::bigint,
               'case 15 / Decision 2: Parent A cannot download the staff-added image');
SELECT test.is(test.affected($$UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = '00000000-0000-7000-8000-000000002901'$$), 0::bigint,
               'Parent A cannot withdraw the staff-added proof (0 rows)');
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_b')::uuid), NULL::lfh.payment_status,
               'case 15: Parent A asks about Parent B''s seat in the shared Dyad -> NULL');
SELECT test.is(lfh.staff_proof_status('00000000-0000-7000-8000-0000000029ff'), NULL::lfh.payment_status, 'an unknown seat -> the same NULL');
:as_parent_b
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid), NULL::lfh.payment_status,
               'case 15: Parent B learns nothing of the staff proof on Parent A''s seat');
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_b')::uuid)::text, 'rejected',
               'Decision 2: Parent B reads the rejected status of the staff proof on the own seat');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'Parent B sees no payment rows (none uploaded by them)');
:as_parent_a2
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid), NULL::lfh.payment_status,
               'case 15: A1''s second guardian (not the seat''s parent) -> NULL');
:as_therapist_1
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid), NULL::lfh.payment_status, 'case 15: Therapist 1 -> NULL');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'case 15: Therapist 1 sees no payment rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000002901')$$), 0::bigint, 'case 15: Therapist 1 downloads the staff proof -> empty');
:as_coordinator
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid), NULL::lfh.payment_status,
               'the office reads payments directly, not through the parent''s function -> NULL');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000002901')$$), 1::bigint,
               'positive control: the office views the staff-added image');
:as_app_none
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid), NULL::lfh.payment_status, 'no actor -> NULL');

-- 5. ADR 0047 Decision 3: staff uploads count toward one waiting and three per seat, whoever uploads.
:as_parent_a
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$],
  '23505', 'Parent A uploads while the staff proof waits -> 23505 (one waiting per seat)');
:as_admin
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (current_setting('test.seat_a')::uuid, test.uid('admin.1@example.invalid'), 'gcash')$$],
  '23505', 'an admin adds a second waiting proof to seat A1 -> 23505');
:as_super
SELECT count(*) AS n_before FROM lfh.notification \gset
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000002901', 'unclear'), true, 'coordinator rejects the staff proof on seat A1');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification), :n_before::bigint,
               'ADR 0047 Decision 5: rejecting a staff-added proof queues no message');
:as_parent_a
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid)::text, 'rejected', 'Decision 2: Parent A reads rejected');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000002903', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002903', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads proof 2 on seat A1');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000002903', 'unclear'), true, 'coordinator rejects proof 2');
:as_admin
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no) VALUES ('00000000-0000-7000-8000-000000002904', current_setting('test.seat_a')::uuid, test.uid('admin.1@example.invalid'), 'bank_transfer', 'TEST-2904')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002904', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'an admin adds proof 3 on seat A1');
:as_parent_a
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid)::text, 'submitted', 'Decision 2: the latest staff proof is the one Parent A reads');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000002904', 'not_found'), true, 'coordinator rejects proof 3');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (current_setting('test.seat_a')::uuid, test.uid('coordinator@example.invalid'), 'gcash')$$],
  'LF030', 'ADR 0047 Decision 3: a 4th proof by the office (2 staff + 1 parent) -> LF030');
:as_parent_a
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$],
  'LF030', 'ADR 0047 Decision 3: and a 4th by Parent A -> LF030');

-- 6. A staff-added proof is approved only in the separate step, and confirms only its own seat.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000002905', current_setting('test.seat_b')::uuid, test.uid('coordinator@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002905', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator adds a proof on seat B1');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_b')::uuid), 'pending', 'case 16: seat B1 still pending after the upload');
SELECT test.is(lfh.approve_payment('00000000-0000-7000-8000-000000002905'), true, 'the separate approve step on the staff proof');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_b')::uuid), 'confirmed', 'seat B1 confirmed by the approval');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid), 'pending',
               'case 16: a staff proof approved on Parent B''s seat does not confirm Parent A''s seat');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'case 16: and staff still cannot confirm seat A1');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (current_setting('test.seat_b')::uuid, test.uid('coordinator@example.invalid'), 'gcash')$$],
  'LF032', 'a seat already paid takes no more proofs -> LF032');
:as_parent_b
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_b')::uuid)::text, 'approved', 'Decision 2: Parent B reads approved');
SELECT test.is(test.affected($$UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = '00000000-0000-7000-8000-000000002905'$$), 0::bigint,
               'case 16: Parent B cannot change the staff-added approved proof (0 rows)');

-- 7. A cancelled session takes no proof (LF032), whoever adds it.
:as_owner
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000002910', test.btid('social_dyad'), test.tid('therapist.2@example.invalid'), 'online',
        test.slot(5, 10), test.uid('coordinator@example.invalid'));
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
VALUES ('00000000-0000-7000-8000-000000002910', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'social_dyad'));
UPDATE lfh.appointment SET status = 'cancelled', cancelled_by_user_id = test.uid('coordinator@example.invalid'), cancelled_at = now(),
       cancellation_reason = 'other' WHERE id = '00000000-0000-7000-8000-000000002910';
:as_coordinator
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (test.seat('00000000-0000-7000-8000-000000002910', 'A1'), test.uid('coordinator@example.invalid'), 'gcash')$$],
  'LF032', 'a cancelled session takes no staff proof -> LF032');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-0000000029ff', test.uid('coordinator@example.invalid'), 'gcash')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'],
  '23503', 'an unknown seat -> 23503 (no such seat)');

-- 8. Case 13: the sign-in and worker logins read nothing of it.
:as_auth
SELECT test.throws($$SELECT lfh.staff_proof_status(gen_random_uuid())$$, '42501', 'case 13: lfh_auth calls staff_proof_status() -> permission denied');
SELECT test.throws($$SELECT source FROM lfh.payment$$, '42501', 'case 13: lfh_auth reads payments -> permission denied');
:as_worker
SELECT test.throws($$SELECT lfh.staff_proof_status(gen_random_uuid())$$, '42501', 'case 13: lfh_worker calls staff_proof_status() -> permission denied');
SELECT test.throws($$SELECT source FROM lfh.payment$$, '42501', 'case 13: lfh_worker reads payments -> permission denied');

-- 9. Case 14: the change log keeps who added it and the source, never the reference number or the image.
:as_super
SELECT test.ok((SELECT new_row ->> 'source' = 'staff' AND new_row ->> 'uploaded_by_user_id' = test.uid('coordinator@example.invalid')::text
                       AND new_row ->> 'reference_no' = '[redacted]'
                FROM audit.change_log WHERE table_name = 'payment' AND operation = 'INSERT' AND new_row ->> 'id' = '00000000-0000-7000-8000-000000002901'),
               'case 14: the change log has the staff insert with its source and uploader, reference_no [redacted]');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE (coalesce(new_row::text, '') || coalesce(old_row::text, '')) LIKE '%TEST-29%'), 0::bigint,
               'case 14: no reference number in any change-log row');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'payment_proof'), 0::bigint, 'case 14: no image in the change log');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE coalesce(payload::text, '') LIKE '%TEST-29%'), 0::bigint, 'case 14: no reference number in the outbox');
