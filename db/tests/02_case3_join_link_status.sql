-- Case 3 (Zoom link only for an own, confirmed, paid seat inside the join window; SKILL.md §7, §5.23) and
-- "appointment status follows seat status" (DM 3.2a, F4, G2), straight against the database.
\ir _actors.psql

-- Setup (owner): the Dyad becomes a paid type for NEW seats only. The seeded Dyad seats were booked before the
-- switch, so they keep payment_required = false (interim rule while WAITING §16.67 is open).
:as_owner
UPDATE lfh.booking_type SET requires_payment = true WHERE code = 'social_dyad';
SELECT test.is((SELECT bool_or(payment_required) FROM lfh.appointment_participant WHERE appointment_id = test.dyad()),
               false, 'WAITING §16.67 interim: switching requires_payment on leaves seats already booked unpaid');

-- An online Dyad with Therapist 1 starting in 10 minutes (inside the 15-minute join window).
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000000301', test.btid('social_dyad'), test.tid('therapist.1@example.invalid'), 'online',
        tstzrange(date_trunc('minute', now()) + interval '10 minutes', date_trunc('minute', now()) + interval '70 minutes'),
        test.uid('coordinator@example.invalid'));
BEGIN;   -- two seats: both client keys first, ascending (DM 3.1 lock order)
SELECT lfh.lock_booking_clients(ARRAY[test.cid('A1'), test.cid('B1')]);
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
VALUES ('00000000-0000-7000-8000-000000000301', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'social_dyad')),
       ('00000000-0000-7000-8000-000000000301', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('B1', 'social_dyad'));
COMMIT;
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant WHERE appointment_id = '00000000-0000-7000-8000-000000000301' AND payment_required),
               2::bigint, 'new Dyad seats copy requires_payment = true');
SELECT test.ok((SELECT setup_complete_at IS NOT NULL AND status = 'pending' FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000301'),
               'two live seats: appointment set up, still pending');

-- Parent A uploads a proof for the own seat (payment and image in one statement, so LF033 is satisfied).
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000901', test.seat('00000000-0000-7000-8000-000000000301', 'A1'), test.uid('parent.a@example.invalid'), 'gcash', 'TEST-0301')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000901', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads a proof for the own unpaid seat');
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000301'), NULL::text, 'case 3: no link while the own seat waits for an approved proof');

:as_coordinator
SELECT test.is(lfh.approve_payment((SELECT id FROM lfh.payment WHERE reference_no = 'TEST-0301')), true, 'coordinator approves Parent A proof');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = test.seat('00000000-0000-7000-8000-000000000301', 'A1')), 'confirmed', 'F4: approval confirms Parent A seat');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = test.seat('00000000-0000-7000-8000-000000000301', 'B1')), 'pending', 'case 16: Parent B seat in the same Dyad stays pending');
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000301'), 'confirmed', 'F4: set-up appointment follows the first confirmed seat');

:as_parent_a
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000301'), 'https://example.invalid/meet/t1', 'case 3: Parent A gets the link inside the window for the own confirmed seat');
SELECT test.is(lfh.join_link(test.dyad()), NULL::text, 'case 3: Parent A gets no link for an appointment not yet confirmed and outside the window');
:as_parent_b
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000301'), NULL::text, 'case 3 (§5.23): Parent B, unpaid seat in a confirmed Dyad -> no link');
:as_parent_c
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000301'), NULL::text, 'case 3: Parent C, not in the appointment -> no link');
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-0000000003ff'), NULL::text, 'case 3: unknown appointment id -> NULL, same as denied');
:as_therapist_1
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000301'), 'https://example.invalid/meet/t1', 'therapist gets the own appointment link');
:as_super
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE action = 'join_link' AND outcome = 'denied'
                AND actor_user_id = test.uid('parent.b@example.invalid')), 1::bigint, 'S10: the denied join_link call is logged and kept');
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE action = 'join_link' AND outcome = 'not_found'), 1::bigint, 'S10: the unknown id is logged as not_found');
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE action = 'join_link'), 7::bigint, 'S10: every join_link call wrote one access-log row');

-- Outside the window: the seeded Dyad (unpaid seats, booked before the switch) confirmed two weeks ahead.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = test.seat(test.dyad(), 'A1')$$,
                  'WAITING §16.67 interim: a seat booked before the switch confirms without payment');
:as_parent_a
SELECT test.is(lfh.join_link(test.dyad()), NULL::text, 'case 3: own confirmed seat but outside the join window -> NULL');

-- Cancel Parent B's unpaid seat after set-up: Parent A's seat and the appointment stay confirmed.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id = test.seat('00000000-0000-7000-8000-000000000301', 'B1')$$,
                  'coordinator cancels Parent B unpaid seat');
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000301'), 'confirmed', 'F4: appointment stays confirmed after the unpaid seat is cancelled');
SELECT test.lives($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = '00000000-0000-7000-8000-000000000301'$$,
                  'coordinator cancels the appointment (frees the children for the next scenario)');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = test.seat('00000000-0000-7000-8000-000000000301', 'A1')), 'cancelled', 'cancelling an appointment cancels its live seats');

-- G2: seat A confirmed before seat B is added (Therapist 2, starts in 5 minutes).
:as_owner
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000000302', test.btid('social_dyad'), test.tid('therapist.2@example.invalid'), 'online',
        tstzrange(date_trunc('minute', now()) + interval '5 minutes', date_trunc('minute', now()) + interval '65 minutes'),
        test.uid('coordinator@example.invalid'));
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
VALUES ('00000000-0000-7000-8000-000000000302', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'social_dyad'));
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000902', test.seat('00000000-0000-7000-8000-000000000302', 'A1'), test.uid('parent.a@example.invalid'), 'bank_transfer', 'TEST-0302')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000902', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'G2: Parent A uploads a proof while the Dyad has one seat');
:as_coordinator
SELECT test.is(lfh.approve_payment((SELECT id FROM lfh.payment WHERE reference_no = 'TEST-0302')), true, 'G2: approve Parent A proof');
SELECT test.ok((SELECT status = 'pending' AND setup_complete_at IS NULL FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000302'),
               'G2: seat confirmed, appointment still pending (not set up)');
SELECT test.throws($$UPDATE lfh.appointment SET status = 'confirmed' WHERE id = '00000000-0000-7000-8000-000000000302'$$, 'LF011',
                   'a Dyad with one live seat cannot be confirmed (LF011)');
:as_parent_a
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000302'), NULL::text, 'G2: no link before the appointment is set up and confirmed');
:as_coordinator
SELECT test.lives($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                    VALUES ('00000000-0000-7000-8000-000000000302', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('B1', 'social_dyad'))$$,
                  'G2: coordinator adds B1 seat as pending');
SELECT test.ok((SELECT status = 'confirmed' AND setup_complete_at IS NOT NULL FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000302'),
               'G2: the same statement set the appointment up and confirmed it');
:as_parent_a
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000302'), 'https://example.invalid/meet/t2', 'G2: Parent A now gets the link');
:as_parent_b
SELECT test.is(lfh.join_link('00000000-0000-7000-8000-000000000302'), NULL::text, 'G2: Parent B (unpaid) gets no link');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = test.seat('00000000-0000-7000-8000-000000000302', 'A1')
                AND kind = 'seat_confirmed'), 1::bigint, 'G2: confirming the appointment queues no second seat_confirmed for Parent A');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE appointment_id = '00000000-0000-7000-8000-000000000302'
                AND kind = 'class_confirmed'), 0::bigint, 'G2: no class notice for a Dyad');
