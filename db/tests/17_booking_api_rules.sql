-- Rules the booking API (Increment 3) leaves to the database, straight against the database, the way the API
-- writes them: staff booking for a family (SKILL.md §5.14, §5.17-5.19), consent (§5.20), what a seat starts as
-- (§5.23), the caseload rule for a therapist's seat (§4.2, case 5), and the Idempotency-Key row (§11.5).
\ir _actors.psql

-- Setup (owner): a family with a child on nobody's caseload, with no step done and no consent.
:as_owner
INSERT INTO lfh.guardian (id, full_name, mobile_phone, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000001701', 'Guardian D', '+15550100017', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000001702', 'Child', 'D1', (now() AT TIME ZONE 'Asia/Manila')::date - interval '5 years',
        test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
VALUES ('00000000-0000-7000-8000-000000001701', '00000000-0000-7000-8000-000000001702', 'mother', 'confirmed',
        test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now());

-- Consent on a parent's behalf (§5.19): only the office, only as "recorded by staff", only by the signed-in user.
:as_therapist_1
SELECT test.throws($$INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
                     VALUES (test.cid('A1'), test.btid('parent_coaching'), test.gid('parent.a@example.invalid'), 'test-v1', 'recorded_by_staff', test.uid('therapist.1@example.invalid'))$$,
                   '42501', '§5.19: a therapist-role account records no consent (no insert policy)');
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000001702', test.btid('speech_therapy'), '00000000-0000-7000-8000-000000001701', 'test-v1', 'portal', test.uid('coordinator@example.invalid'))$$,
                   'LF018', '§5.19: staff cannot record a consent as if the parent gave it in the portal');
SELECT test.throws($$INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000001702', test.btid('speech_therapy'), '00000000-0000-7000-8000-000000001701', 'test-v1', 'recorded_by_staff', test.uid('admin.1@example.invalid'))$$,
                   'LF018', '§5.19: the recorder is the signed-in user');
SELECT test.throws($$INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000001702', test.btid('speech_therapy'), '00000000-0000-7000-8000-000000001701', 'never-approved', 'recorded_by_staff', test.uid('coordinator@example.invalid'))$$,
                   'LF007', '§5.20: only an approved wording version can be consented to');

-- A staff booking for the family, the way the API writes it: appointment, then the seat.
-- Rules not met (no Initial Assessment, no eligibility): refused without an override, and each names its rule.
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001711', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001711', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'confirmed', test.uid('coordinator@example.invalid'))$$],
  'LF019', '§5.17: a seat for a client without eligibility is refused without an exception (LF019)');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001711', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id, override_rules, rule_override_reason)
    VALUES ('00000000-0000-7000-8000-000000001711', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'confirmed', test.uid('coordinator@example.invalid'), '{eligibility}', 'existing_arrangement')$$],
  'LF016', '§5.17: with eligibility set aside the next unmet rule is named (LF016), so the API adds only what is unmet');
-- With both rules set aside and a reason: booked, confirmed at once (no payment needed), logged once per rule.
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001711', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, status, booked_by_user_id, override_rules, rule_override_reason)
    VALUES ('00000000-0000-7000-8000-000000001721', '00000000-0000-7000-8000-000000001711', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'confirmed', test.uid('coordinator@example.invalid'), '{eligibility,prerequisite}', 'existing_arrangement')$$],
  '§5.17: the office books it as an exception with a reason');
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000001711'), 'confirmed',
               '§5.19: a staff booking that needs no payment is confirmed with its seat');
SELECT test.is((SELECT count(*) FROM lfh.booking_override WHERE participant_id = '00000000-0000-7000-8000-000000001721'
                  AND reason = 'existing_arrangement' AND approved_by_user_id = test.uid('coordinator@example.invalid')), 2::bigint,
               '§5.17: one booking_override row per rule set aside, with who and why');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000001721' AND kind = 'booking_confirmed' AND channel = 'email'), 1::bigint,
               '§8.2: the confirmation is queued by the database in the same transaction');

-- Online without a consent: never set aside, whatever the override says (§5.18).
:as_coordinator
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001712', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(3, 11), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id, override_rules, rule_override_reason)
    VALUES ('00000000-0000-7000-8000-000000001712', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'confirmed', test.uid('coordinator@example.invalid'), '{eligibility,prerequisite,age}', 'clinic_decision')$$],
  'LF007', '§5.18: an online seat without consent is refused even with every override (LF007)');

-- A paid service booked by staff: the seat cannot start confirmed, so the API starts it pending (§5.23).
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001713', test.btid('initial_assessment'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 13), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001713', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'confirmed', test.uid('coordinator@example.invalid'))$$],
  'LF031', '§5.23: staff cannot book a paid seat as confirmed (LF031)');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001713', test.btid('initial_assessment'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 13), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001713', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'pending', test.uid('coordinator@example.invalid'))$$],
  '§5.23: the paid seat is booked pending');
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000001713'), 'pending',
               '§5.23: the session waits with its seat');

-- Staff may book outside the working hours and the booking window (§5.14): 19:00, eight weeks ahead.
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001714', test.btid('initial_assessment'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(8, 19), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001714', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'pending', test.uid('coordinator@example.invalid'))$$],
  '§5.14: staff book outside the working hours and beyond the window');

-- A guardian who is not linked to the client: never set aside (§5.18).
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001715', test.btid('initial_assessment'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 15), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id, override_rules, rule_override_reason)
    VALUES ('00000000-0000-7000-8000-000000001715', '00000000-0000-7000-8000-000000001702', test.gid('parent.b@example.invalid'), 'pending', test.uid('coordinator@example.invalid'), '{eligibility,prerequisite,age}', 'clinic_decision')$$],
  'LF022', '§5.18: a seat for a guardian who is not linked to the client is refused (LF022)');

-- Case 5 (§4.2): a therapist adds a seat only for a client on their caseload; Child D1 is on nobody's, and the
-- refusal is the row-level-security error whatever else is wrong with the booking.
:as_therapist_2
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001716', test.btid('initial_assessment'), test.tid('therapist.2@example.invalid'), 'face_to_face', test.room('Room 1'), test.slot(3, 10), test.uid('therapist.2@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001716', '00000000-0000-7000-8000-000000001702', '00000000-0000-7000-8000-000000001701', 'pending', test.uid('therapist.2@example.invalid'))$$],
  '42501', 'case 5: Therapist 2 adds a seat for a client not on their caseload -> 42501');
SELECT test.is((SELECT count(*) FROM lfh.client WHERE id = '00000000-0000-7000-8000-000000001702'), 0::bigint,
               'case 5: the client is still invisible to Therapist 2 afterwards');
SELECT test.throws($$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                     VALUES (test.btid('initial_assessment'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'), test.slot(3, 10), test.uid('therapist.2@example.invalid'))$$,
                   '42501', 'case 5: Therapist 2 cannot write a session into Therapist 1''s calendar');
SELECT test.is(test.affected($$UPDATE lfh.appointment SET slot = test.slot(3, 16) WHERE id = '00000000-0000-7000-8000-000000001711'$$), 0::bigint,
               'case 5: Therapist 2 moves nothing in Therapist 1''s calendar');
SELECT test.is(test.affected($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = '00000000-0000-7000-8000-000000001711'$$), 0::bigint,
               'case 5: Therapist 2 cancels nothing in Therapist 1''s calendar');

-- Therapist 1 moves and cancels a session in the own calendar; the database cancels its seat and stamps who.
:as_therapist_1
SELECT test.is(test.affected($$UPDATE lfh.appointment SET slot = test.slot(3, 16) WHERE id = '00000000-0000-7000-8000-000000001711'$$), 1::bigint,
               'a therapist moves a session in the own calendar');
SELECT test.is((SELECT revision FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000001711'), 2, 'the move raises the revision (§8.4)');
SELECT test.is(test.affected($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'therapist_unavailable' WHERE id = '00000000-0000-7000-8000-000000001711'$$), 1::bigint,
               'a therapist cancels a session in the own calendar');
:as_super
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000001721'), 'cancelled',
               'cancelling the session cancels its seat');
SELECT test.is((SELECT cancelled_by_user_id FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000001711'), test.uid('therapist.1@example.invalid'),
               'the database stamps who cancelled');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000001721' AND kind = 'appointment_cancelled' AND channel = 'email'), 1::bigint,
               'the family is told once');

-- Idempotency-Key rows (§11.5): own rows only, also to read or finish.
:as_coordinator
SELECT test.lives($$INSERT INTO lfh.idempotency_key (user_id, key, request_hash) VALUES (test.uid('coordinator@example.invalid'), '00000000-0000-4000-8000-000000001701', test.h('booking'))$$,
                  'case 12: the coordinator''s key row');
:as_admin
SELECT test.is((SELECT count(*) FROM lfh.idempotency_key WHERE key = '00000000-0000-4000-8000-000000001701'), 0::bigint,
               'case 12: another user cannot see the key row');
SELECT test.is(test.affected($$UPDATE lfh.idempotency_key SET state = 'done', response_status = 201 WHERE key = '00000000-0000-4000-8000-000000001701'$$), 0::bigint,
               'case 12: another user cannot finish it');
SELECT test.lives($$INSERT INTO lfh.idempotency_key (user_id, key, request_hash) VALUES (test.uid('admin.1@example.invalid'), '00000000-0000-4000-8000-000000001701', test.h('other'))$$,
                  'case 12: the same key value is a different key for another user');
SELECT test.throws($$UPDATE lfh.idempotency_key SET state = 'done' WHERE key = '00000000-0000-4000-8000-000000001701'$$, '23514',
                   'case 12: a key is done only with its status');
