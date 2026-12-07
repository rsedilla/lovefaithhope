-- Case 9 (what a parent may write; SKILL.md §5.15, §5.17, §11.6) and the parent booking flow: S2-S6, LF024,
-- overrides office-only (S11, LF017), straight against the database.
\ir _actors.psql

-- Setup (owner): approve the rules of two types inside this test database only (never a seed), so parents can
-- book them. Speech therapy is self-book; Initial Assessment is a paid request.
:as_owner
UPDATE lfh.booking_type SET rules_approved_by_user_id = test.uid('admin.1@example.invalid'), rules_approved_at = now()
WHERE code IN ('speech_therapy', 'initial_assessment', 'aac_intervention');

-- Parent A books speech therapy for A1, online with Therapist 1, next week Monday 10:00 (appointment + seat in one
-- transaction, the way the API does it).
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000901', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 11), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
    VALUES ('00000000-0000-7000-8000-000000000911', '00000000-0000-7000-8000-000000000901', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), test.consent('A1', 'speech_therapy'))$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A books speech therapy for A1 (appointment + seat)');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000000911'), 'pending', 'parent booking starts pending (WAITING §16.24 default)');

-- Case 9: after booking a parent may change only the slot, or cancel.
SELECT test.throws($$UPDATE lfh.appointment SET therapist_id = test.tid('therapist.2@example.invalid') WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF018', 'case 9: parent changes the therapist -> LF018');
SELECT test.throws($$UPDATE lfh.appointment SET mode = 'face_to_face', room_id = test.room('Room 1') WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF018', 'case 9: parent changes mode and room -> LF018');
SELECT test.throws($$UPDATE lfh.appointment SET override_rules = '{duration}', rule_override_reason = 'clinic_decision' WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF017', 'case 9: parent sets override_rules on the appointment -> LF017');
SELECT test.throws($$UPDATE lfh.appointment_participant SET override_rules = '{age}', rule_override_reason = 'clinic_decision' WHERE id = '00000000-0000-7000-8000-000000000911'$$, 'LF017', 'case 9: parent sets override_rules on the seat -> LF017');
SELECT test.throws($$UPDATE lfh.appointment SET status = 'confirmed' WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF018', 'case 9: parent confirms the own appointment -> LF018');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = '00000000-0000-7000-8000-000000000911'$$, 'LF018', 'case 9: parent confirms the own seat -> LF018');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE id = '00000000-0000-7000-8000-000000000911'$$, 'LF018', 'case 9: parent marks attended -> LF018');
SELECT test.throws($$UPDATE lfh.appointment_participant SET booked_by_user_id = test.uid('coordinator@example.invalid') WHERE id = '00000000-0000-7000-8000-000000000911'$$, '42501', 'case 9: parent changes booked_by -> 42501 (no column grant)');
SELECT test.throws($$UPDATE lfh.appointment SET created_by_user_id = test.uid('coordinator@example.invalid') WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF018', 'case 9: parent changes created_by -> LF018');
SELECT test.lives($$UPDATE lfh.appointment SET slot = test.slot(2, 12) WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'case 9: parent reschedules the own single-client appointment');
SELECT test.is((SELECT revision FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000901'), 2, 'reschedule bumps the revision');
SELECT test.is((SELECT slot FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000000911'), test.slot(2, 12), 'the seat slot copy follows the reschedule');
SELECT test.throws($$UPDATE lfh.appointment SET slot = test.slot(2, 18) WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF010', 'parent reschedule outside working hours -> LF010');
SELECT test.throws($$UPDATE lfh.appointment SET slot = tstzrange(now() + interval '2 hours', now() + interval '3 hours') WHERE id = '00000000-0000-7000-8000-000000000901'$$, 'LF005', 'parent reschedule inside the lead time -> refused');
-- Upper end of the window: test.slot(5, 11) is more than 28 days + 11 h ahead on every weekday and at every hour
-- (see test.slot in _helpers.sql), so it is past the seeded max_advance of 28 days. Monday 11:00 Manila, online,
-- Therapist 1, approved speech therapy: everything else a parent could book; LF005 is checked before LF010.
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES (test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(5, 11), test.uid('parent.a@example.invalid'))$$],
  'LF005', 'case 9 / booking window: a parent books more than 28 days ahead -> LF005');

-- Inserts: created_by / booked_by must be the parent; status only pending; no class or confirm fields.
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES (test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('coordinator@example.invalid'))$$],
  'LF018', 'case 9: parent inserts an appointment with created_by = someone else -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id, status)
    VALUES (test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('parent.a@example.invalid'), 'confirmed')$$],
  'LF018', 'S5 / case 9: parent inserts an appointment as confirmed -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000902', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
    VALUES ('00000000-0000-7000-8000-000000000902', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'))$$],
  'LF018', 'case 9: parent inserts a seat with booked_by = someone else -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES (test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('parent.a@example.invalid'))$$,
  'SET CONSTRAINTS ALL IMMEDIATE'],
  'LF024', 'S4: a parent appointment without a seat fails at commit (LF024)');
SELECT test.throws($$DELETE FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000000911'$$, '42501', 'S2: parent deletes a seat -> permission denied');
SELECT test.throws($$DELETE FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000901'$$, '42501', 'S2: parent deletes an appointment -> permission denied');

-- Who-may-book rules for parents.
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000903', test.btid('social_dyad'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('parent.a@example.invalid'))$$],
  'LF023', 'parent books a coordinator-only type (Dyad) -> LF023');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000904', test.btid('parent_coaching'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('parent.a@example.invalid'))$$],
  'LF023', 'parent books a type whose rules are not approved -> LF023');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000905', test.btid('aac_intervention'), test.tid('therapist.1@example.invalid'), 'online', test.slot(2, 13), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000905', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'))$$],
  'LF020', 'AAC intervention: first booking by the clinic -> LF020');

-- S3: Parent B cannot add a seat to Parent A's single-client appointment.
:as_parent_b
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                     VALUES ('00000000-0000-7000-8000-000000000901', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('parent.b@example.invalid'), test.consent('B1', 'speech_therapy'))$$,
                   '42501', 'S3 / case 1: parent joins another family appointment -> 42501');
SELECT test.is(test.affected($$UPDATE lfh.appointment SET slot = test.slot(2, 14) WHERE id = '00000000-0000-7000-8000-000000000901'$$), 0::bigint, 'case 1: Parent B reschedules Parent A appointment -> 0 rows');

-- S6: a parent may request a link only to a child they added.
:as_parent_a
SELECT test.throws($$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
                     VALUES (test.gid('parent.a@example.invalid'), test.cid('B1'), 'mother', 'pending', test.uid('parent.a@example.invalid'))$$,
                   '42501', 'S6: parent requests a link to a child they did not add -> 42501');
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000921', 'Child', 'A9', date '2020-02-02', test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
    VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000000921', 'mother', 'pending', test.uid('parent.a@example.invalid'))$$],
  'parent adds a child and requests a link to it');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET status = 'confirmed', confirmed_by_user_id = test.uid('parent.a@example.invalid'), confirmed_at = now()
                     WHERE client_id = '00000000-0000-7000-8000-000000000921'$$, 'LF018', 'case 9: parent confirms the own link request -> LF018');
SELECT test.throws($$INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                     VALUES ('Child', 'Z', date '2020-01-01', test.uid('coordinator@example.invalid'))$$, 'LF018', 'case 9: parent inserts a client created by someone else -> LF018');

-- S2: a parent cancels a seat the coordinator booked for them (the seeded Dyad seat of A1).
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id = test.seat(test.dyad(), 'A1')$$, 'S2: Parent A cancels the Dyad seat the coordinator booked');
:as_parent_a2
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id = '00000000-0000-7000-8000-000000000911'$$, 'S2: the second guardian of A1 may cancel A1''s seat');
:as_super
SELECT test.is((SELECT status::text || '/' || cancellation_reason::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000000901'),
               'cancelled/parent_request', 'cancelling the only seat cancels the single-client appointment');
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = test.dyad()), 'pending', 'cancelling one Dyad seat leaves the appointment');

-- Overrides are office-only and logged once (S11).
:as_therapist_1
SELECT test.throws($$UPDATE lfh.appointment_participant SET override_rules = '{age}', rule_override_reason = 'clinic_decision' WHERE id = test.seat(test.dyad(), 'B1')$$, 'LF017', 'S11: therapist sets override_rules -> LF017');
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                     SELECT a.id, test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), NULL
                     FROM (SELECT '00000000-0000-7000-8000-000000000999'::uuid AS id) a$$, '23503', 'seat for an unknown appointment -> 23503');
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id, class_capacity, class_min_to_run, class_cutoff_at)
VALUES ('00000000-0000-7000-8000-000000000931', test.btid('play_group'), test.tid('therapist.2@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 9),
        test.uid('coordinator@example.invalid'), 6, 3, lower(test.slot(3, 9)) - interval '48 hours');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000000931', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'))$$,
                   'LF019', 'play group seat for a 9-year-old without override -> LF019 (eligibility, checked before age)');
SELECT test.lives($$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, override_rules, rule_override_reason)
                    VALUES ('00000000-0000-7000-8000-000000000932', '00000000-0000-7000-8000-000000000931', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), '{age,eligibility}', 'clinic_decision')$$,
                  'S11: coordinator overrides age and eligibility');
SELECT test.is((SELECT count(*) FROM lfh.booking_override WHERE participant_id = '00000000-0000-7000-8000-000000000932'), 2::bigint, 'S11: one override row per rule used');
:as_admin
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = '00000000-0000-7000-8000-000000000932'$$, 'S11: a second office user confirms the seat later');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.booking_override WHERE participant_id = '00000000-0000-7000-8000-000000000932'), 2::bigint, 'S11: still one row per rule after the later confirm');
SELECT test.is((SELECT approved_by_user_id FROM lfh.booking_override WHERE participant_id = '00000000-0000-7000-8000-000000000932' LIMIT 1),
               test.uid('coordinator@example.invalid'), 'S11: the override is credited to the office user who set it');
-- AAC Intervention before a completed screening -> LF016 (prerequisite), even for the coordinator without override.
:as_coordinator
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000941', test.btid('aac_intervention'), test.tid('therapist.2@example.invalid'), 'online', test.slot(2, 15), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000941', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'))$$],
  'LF016', 'AAC Intervention before a completed AAC screening -> LF016');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000942', test.btid('aac_intervention'), test.tid('therapist.2@example.invalid'), 'face_to_face', test.room('Room 1'), test.slot(2, 15), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000000942', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'))$$],
  'LF016', 'AAC Intervention (face to face) before a completed AAC screening -> LF016');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES (test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online', test.slot(2, 16, 45), test.uid('coordinator@example.invalid'))$$],
  'LF015', 'a 45-minute slot for a 60-minute type without override -> LF015');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES (test.btid('play_group'), test.tid('therapist.2@example.invalid'), 'online', NULL, test.slot(2, 16), test.uid('coordinator@example.invalid'))$$],
  'LF013', 'Play Group online -> LF013 (mode not allowed for the type)');
