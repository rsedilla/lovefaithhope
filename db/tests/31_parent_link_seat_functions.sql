-- The parent's two seat functions check the parent's own confirmed link to the child (migration 0017; SKILL.md
-- §4.4, §4.5, §5.24-5.26; ADR 0047 Decision 2; permission cases 4 and 15). Directly against the database: a
-- parent still named as the seat's guardian, but whose link to the child was revoked or never confirmed, gets
-- NULL from lfh.staff_proof_status() and lfh.seat_amount_due(). Shared Dyad of _paid_dyad.psql: seat A1
-- (Parent A), seat B1 (Parent B). Synthetic data and a test-only amount only (never a real fee).
\ir _actors.psql
\ir _paid_dyad.psql

-- Setup: a test-only amount on the Dyad fee line, a staff-added proof on each seat.
:as_admin
SELECT test.is(test.affected($$UPDATE lfh.fee SET amount_php = 1.00, updated_by_user_id = test.uid('admin.1@example.invalid') WHERE booking_type_id = test.btid('social_dyad')$$),
               1::bigint, 'setup: a test-only amount on the Dyad fee line');
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
    VALUES ('00000000-0000-7000-8000-000000003101', current_setting('test.seat_a')::uuid, test.uid('coordinator@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000003101', 'image/png', test.png())$$,
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
    VALUES ('00000000-0000-7000-8000-000000003102', current_setting('test.seat_b')::uuid, test.uid('coordinator@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000003102', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: the office adds a screenshot to seat A1 and to seat B1');

-- Positive controls: with a confirmed link each parent reads their own seat.
:as_parent_a
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid)::text, 'submitted', 'positive control: Parent A (confirmed link) reads the status on seat A1');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_a')::uuid), 1.00::numeric, 'positive control: Parent A (confirmed link) reads the amount due on seat A1');
:as_parent_b
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_b')::uuid)::text, 'submitted', 'positive control: Parent B reads the status on seat B1');

-- 1. The clinic revokes Parent A's link to A1. The seat still names Parent A as its guardian (history).
:as_owner
UPDATE lfh.guardian_client_link
   SET status = 'revoked', revoked_at = now(), revoked_by_user_id = test.uid('coordinator@example.invalid'), revoke_reason = 'custody_change'
 WHERE guardian_id = test.gid('parent.a@example.invalid') AND client_id = test.cid('A1');
:as_super
SELECT test.is((SELECT guardian_id FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid), test.gid('parent.a@example.invalid'),
               'the seat still names Parent A as its guardian after the revoke');
:as_parent_a
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_a')::uuid), NULL::lfh.payment_status,
               'case 15: Parent A, link to A1 revoked, asks the status of the staff proof on seat A1 -> NULL');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_a')::uuid), NULL::numeric,
               'case 15: Parent A, link to A1 revoked, asks the amount due on seat A1 -> NULL');
:as_parent_b
SELECT test.is(lfh.staff_proof_status(current_setting('test.seat_b')::uuid)::text, 'submitted', 'Parent B (link untouched) still reads the own seat');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_b')::uuid), 1.00::numeric, 'Parent B still reads the own amount due');
:as_coordinator
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_a')::uuid), 1.00::numeric, 'the office still reads the amount due on seat A1');

-- 2. A link that was never confirmed: Parent C has only a pending link to C1 (seed). The database already refuses
--    a seat for C1 naming Parent C (0005: the seat's guardian needs a confirmed link). The function check must
--    hold on its own too, so the seat is then written with triggers off, as the superuser (setup only: a state
--    the database otherwise refuses), and the office adds a proof to it.
:as_owner
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000003110', test.btid('social_dyad'), test.tid('therapist.1@example.invalid'), 'face_to_face',
        test.room('Room 1'), test.slot(5, 10), test.uid('coordinator@example.invalid'));
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000003110', test.cid('C1'), test.gid('parent.c@example.invalid'), test.uid('coordinator@example.invalid'))$$,
                   'LF022', 'case 4: a seat for C1 naming Parent C (link never confirmed) is refused');
:as_super
SET session_replication_role = replica;
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, slot, payment_required)
SELECT a.id, test.cid('C1'), test.gid('parent.c@example.invalid'), test.uid('coordinator@example.invalid'), a.slot, true
FROM lfh.appointment a WHERE a.id = '00000000-0000-7000-8000-000000003110';
SET session_replication_role = origin;
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
    VALUES ('00000000-0000-7000-8000-000000003111', test.seat('00000000-0000-7000-8000-000000003110', 'C1'), test.uid('coordinator@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000003111', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: the office adds a screenshot to the C1 seat');
:as_super
SELECT test.is((SELECT status::text FROM lfh.guardian_client_link WHERE guardian_id = test.gid('parent.c@example.invalid') AND client_id = test.cid('C1')), 'pending',
               'Parent C''s link to C1 is still pending (never confirmed)');
:as_parent_c
SELECT test.is(lfh.staff_proof_status(test.seat('00000000-0000-7000-8000-000000003110', 'C1')), NULL::lfh.payment_status,
               'case 4: Parent C, link to C1 never confirmed, asks the status of the staff proof on the C1 seat -> NULL');
SELECT test.is(lfh.seat_amount_due(test.seat('00000000-0000-7000-8000-000000003110', 'C1')), NULL::numeric,
               'case 4: Parent C, link to C1 never confirmed, asks the amount due on the C1 seat -> NULL');
:as_coordinator
SELECT test.is(lfh.seat_amount_due(test.seat('00000000-0000-7000-8000-000000003110', 'C1')), 1.00::numeric, 'positive control: the office reads the amount due on the C1 seat');
