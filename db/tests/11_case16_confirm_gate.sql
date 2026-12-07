-- Case 16 and the confirm gate (DM 3.11; SKILL.md §5.18, §5.23, §5.25): a seat that needs payment confirms only
-- after an approved proof, for every login and role, never by an override; a parent never approves, rejects or
-- changes a reviewed proof; Parent A's approved proof does not confirm Parent B's seat; upload limits.
\ir _actors.psql
\ir _paid_dyad.psql

-- 1. Nobody confirms an unpaid seat: not staff with overrides, not a therapist, not the owner login.
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF031', 'case 16: coordinator confirms an unpaid seat -> LF031');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed', override_rules = '{age,prerequisite,eligibility}',
                       rule_override_reason = 'clinic_decision' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF031', 'case 16 / §5.18: coordinator with override_rules and a reason -> still LF031');
:as_admin
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed', override_rules = '{eligibility}',
                       rule_override_reason = 'clinic_decision' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF031', 'case 16 / §5.18: admin with override_rules and a reason -> LF031');
:as_therapist_1
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF018', 'case 16: Therapist 1 confirms an unpaid seat in the own Dyad -> LF018 (attendance only)');
:as_parent_b
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF018', 'case 16: Parent B confirms the own seat that needs payment -> LF018');
:as_owner
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF031', 'case 16 (database level): the owner login confirms an unpaid seat -> LF031');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF031', 'case 16 (database level): the owner login marks an unpaid seat attended -> LF031');
SELECT test.throws($$UPDATE lfh.appointment_participant SET payment_required = false WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF034', 'WAITING §16.67: payment_required is fixed at booking, also for the owner login -> LF034');
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment_participant SET payment_required = false WHERE id = current_setting('test.seat_b')::uuid$$,
                   '42501', 'coordinator switches payment_required off -> 42501 (no column grant; the owner-login test above shows the LF034 trigger)');

-- 2. A seat inserted as confirmed: the parent may not set the status; the owner hits the gate.
:as_owner
UPDATE lfh.booking_type SET rules_approved_by_user_id = test.uid('admin.1@example.invalid'), rules_approved_at = now() WHERE code = 'initial_assessment';
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000000c02', test.btid('initial_assessment'), test.tid('therapist.2@example.invalid'), 'online', test.slot(4, 9), test.uid('coordinator@example.invalid'));
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
                     VALUES ('00000000-0000-7000-8000-000000000c02', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('B1', 'initial_assessment'), 'confirmed')$$,
                   'LF031', 'case 16 (database level): the owner inserts a confirmed paid seat -> LF031');
:as_parent_a
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000c01', test.btid('initial_assessment'), test.tid('therapist.2@example.invalid'), 'online', test.slot(2, 9), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000000c01', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), test.consent('A1', 'initial_assessment'), 'confirmed')$$],
  'LF031', 'case 9 / 16: Parent A books a paid Initial Assessment as already confirmed -> LF031 (the payment gate refuses before the parent start-status rule; the unpaid case is LF018 in 14)');

-- 3. A parent never reviews a proof.
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000c11', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'TEST-C11')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000c11', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads a proof');
SELECT test.is(lfh.approve_payment('00000000-0000-7000-8000-000000000c11'), false, 'case 16: Parent A calls approve_payment() -> false, nothing changes');
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000000c11', 'unclear'), false, 'case 16: Parent A calls reject_payment() -> false');
SELECT test.throws($$UPDATE lfh.payment SET status = 'approved' WHERE id = '00000000-0000-7000-8000-000000000c11'$$,
                   'LF034', 'case 16: Parent A sets the own proof to approved -> LF034');
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, status, reviewed_by_user_id, reviewed_at)
                     VALUES (current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'approved', test.uid('parent.a@example.invalid'), now())$$,
                   '42501', 'case 16: Parent A inserts an already approved payment -> 42501 (no column grant on status)');
:as_therapist_1
SELECT test.is(lfh.approve_payment('00000000-0000-7000-8000-000000000c11'), false, 'Therapist 1 calls approve_payment() -> false');
:as_super
SELECT test.is((SELECT status::text FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000000c11'), 'submitted', 'the proof is still waiting');

-- 4. Stale consent wording: approving confirms the seat, the online consent check fails, everything rolls back.
:as_owner
INSERT INTO lfh.telepractice_consent_text (version, body, approved_by_user_id, approved_at)
VALUES ('test-v2', 'Synthetic consent wording, version 2 (test only).', test.uid('admin.1@example.invalid'), now());
UPDATE lfh.clinic_setting SET current_consent_version = 'test-v2';
:as_coordinator
SELECT test.throws($$SELECT lfh.approve_payment('00000000-0000-7000-8000-000000000c11')$$, 'LF007', 'approve with a stale consent version -> LF007');
:as_super
SELECT test.ok((SELECT p.status = 'submitted' AND s.status = 'pending' FROM lfh.payment p JOIN lfh.appointment_participant s ON s.id = p.participant_id
                WHERE p.id = '00000000-0000-7000-8000-000000000c11'), 'LF007 rolled back the approval and the seat stays pending');
:as_owner
UPDATE lfh.clinic_setting SET current_consent_version = 'test-v1';

-- 5. Approval confirms only the payer's seat (shared Dyad).
:as_coordinator
SELECT test.is(lfh.approve_payment('00000000-0000-7000-8000-000000000c11'), true, 'coordinator approves Parent A''s proof');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid), 'confirmed', 'seat A1 confirmed');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_b')::uuid), 'pending', 'case 16: seat B1 in the same Dyad stays pending');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_b')::uuid$$,
                   'LF031', 'case 16: Parent A''s approved proof does not let staff confirm Parent B''s seat');
SELECT test.throws($$SELECT lfh.approve_payment('00000000-0000-7000-8000-000000000c11')$$, 'LF032', 'approving an approved proof again -> LF032');

-- 6. Final states never change.
:as_parent_a
SELECT test.throws($$UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = '00000000-0000-7000-8000-000000000c11'$$,
                   'LF034', 'case 16: Parent A withdraws an approved proof -> LF034');
SELECT test.throws($$DELETE FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000000c11'$$, '42501', 'case 16: Parent A deletes an approved proof -> permission denied');
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id = test.seat(test.dyad(), 'A1')$$,
                  'positive control: Parent A may still cancel an own seat (the seeded unpaid Dyad seat)');
:as_owner
SELECT test.throws($$UPDATE lfh.payment SET status = 'rejected', reject_reason = 'unclear' WHERE id = '00000000-0000-7000-8000-000000000c11'$$,
                   'LF034', 'case 16 (database level): owner turns an approved proof into rejected -> LF034');
SELECT test.throws($$UPDATE lfh.payment SET method = 'bank_transfer' WHERE id = '00000000-0000-7000-8000-000000000c11'$$,
                   'LF034', 'owner changes the method of a payment -> LF034');
SELECT test.throws($$UPDATE lfh.payment_proof SET content_type = 'image/png' WHERE payment_id = '00000000-0000-7000-8000-000000000c11'$$,
                   'LF034', 'owner replaces a payment image -> LF034');

-- 7. Upload limits on Parent B's seat: one waiting proof, an image at commit, a real image, at most three.
:as_parent_b
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c21', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000c21', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent B uploads proof 1');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c22', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$],
  '23505', 'a second waiting proof for one seat -> 23505');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000000c21', 'unclear'), true, 'coordinator rejects proof 1');
:as_parent_b
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c22', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'],
  'LF033', 'a payment without its image at commit -> LF033');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c22', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000c22', 'image/png', '\x00010203'::bytea)$$],
  '23514', 'an image that is not a PNG/JPEG/WebP -> 23514');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c22', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000c22', 'application/pdf', test.png())$$],
  '23514', 'a content type outside the list -> 23514');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c22', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000c22', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent B uploads proof 2');
SELECT test.is(test.affected($$UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = '00000000-0000-7000-8000-000000000c22'$$), 1::bigint,
               'Parent B withdraws the waiting proof 2 (allowed)');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c23', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000c23', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent B uploads proof 3');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000000c23', 'amount_mismatch'), true, 'coordinator rejects proof 3');
:as_parent_b
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000000c24', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$],
  'LF030', 'WAITING §16.68 interim: a 4th proof for one seat (a withdrawn one counts) -> LF030');
:as_owner
SELECT test.throws($$UPDATE lfh.payment SET reject_reason = 'not_found' WHERE id = '00000000-0000-7000-8000-000000000c23'$$,
                   'LF034', 'a rejected proof''s reason never changes -> LF034');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.payment WHERE participant_id = current_setting('test.seat_b')::uuid), 3::bigint, 'exactly three payments kept for seat B1');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_b')::uuid), 'pending', 'seat B1 is still pending');
-- No override value names payment (SKILL.md §5.18, ADR 0012 Decision 2).
SELECT test.ok(NOT EXISTS (SELECT 1 FROM unnest(enum_range(NULL::lfh.override_rule)) v WHERE v::text ILIKE '%pay%'),
               'SKILL.md §5.18: lfh.override_rule has no payment value');
