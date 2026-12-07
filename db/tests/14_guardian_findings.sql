-- Architecture Guardian review of migrations 0001-0007 (architecture/migrations-0001-0007-review-2026-12-06.md):
-- one block per finding, each assertion naming the exact error code that refuses.
\ir _actors.psql

-- Setup (owner): a speech therapy appointment with Therapist 2 (no seat yet) and a face-to-face one with
-- Therapist 1; a Play Group class for the waitlist tests.
:as_owner
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000001401', test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online', NULL, test.slot(3, 15), test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000001402', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 16), test.uid('coordinator@example.invalid'));
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id, status, class_capacity, class_min_to_run, class_cutoff_at)
VALUES ('00000000-0000-7000-8000-000000001403', test.btid('play_group'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'),
        test.slot(5, 9), test.uid('coordinator@example.invalid'), 'tentative', 6, 1, lower(test.slot(5, 9)) - interval '48 hours');
-- For ADR 0014 Decision 8 (therapists add seats only for their caseload): two more online appointments with
-- Therapist 2 and three face-to-face ones with Therapist 1.
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000001404', test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online', NULL, test.slot(3, 13), test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000001405', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 13), test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000001406', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(3, 14), test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000001407', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(6, 10), test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000001408', test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online', NULL, test.slot(6, 11), test.uid('coordinator@example.invalid'));

-- ===== Finding 1 (Blocker): seats start live or waitlisted; no reopening from cancelled; cancelled seats reveal nothing.
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'finding 1: Therapist 2 starts seeing no client');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('therapist.2@example.invalid'), 'cancelled')$$,
                   '42501', 'finding 1 / case 5 / Decision 8: Therapist 2 inserts a silent cancelled seat for B1 (not on the caseload) -> 42501');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('therapist.2@example.invalid'), 'attended')$$,
                   '42501', 'finding 1 / Decision 8: Therapist 2 inserts an attended seat for B1 (not on the caseload) -> 42501');
-- ADR 0014 Decision 8 / SKILL.md §4.2: adding a seat never puts a new client on a therapist's caseload.
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.2@example.invalid'), test.consent('A1', 'speech_therapy'), 'pending')$$,
                   '42501', 'Decision 8 / case 5: Therapist 2 adds a pending seat for A1 (no history with Therapist 2) to the own appointment -> 42501');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.2@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
                   '42501', 'Decision 8 / case 5: Therapist 2 adds a confirmed seat for A1 (no history with Therapist 2) -> 42501');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
                     VALUES ('00000000-0000-7000-8000-0000000014ff', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.2@example.invalid'), test.consent('A1', 'speech_therapy'), 'pending')$$,
                   '42501', 'Decision 8: the same refusal for an unknown appointment (no probe)');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'finding 1 / case 5: Therapist 2 still sees 0 clients');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001402', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('therapist.2@example.invalid'), 'pending')$$,
                   '42501', 'case 5 (write path): Therapist 2 adds a seat to Therapist 1''s appointment -> 42501');
-- For a client on the caseload, the status rule of finding 1 still answers.
:as_therapist_1
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001402', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.1@example.invalid'), 'cancelled')$$,
                   'LF018', 'finding 1: Therapist 1 inserts a cancelled seat for A1 (on the caseload) -> LF018');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001402', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.1@example.invalid'), 'attended')$$,
                   'LF018', 'finding 1: Therapist 1 inserts an attended seat for A1 (on the caseload) -> LF018');
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('C1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), 'attended')$$,
                   'LF018', 'finding 1: coordinator inserts an attended seat with no link -> LF018');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), 'no_show')$$,
                   'LF018', 'finding 1: coordinator inserts a no_show seat -> LF018');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), 'cancelled')$$,
                   'LF018', 'finding 1: coordinator inserts a cancelled seat -> LF018');
SELECT test.lives($$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                    VALUES ('00000000-0000-7000-8000-000000001411', '00000000-0000-7000-8000-000000001401', test.cid('A1'), test.gid('parent.a@example.invalid'),
                            test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'))$$, 'coordinator books A1 with Therapist 2 (pending)');
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 1::bigint, 'Therapist 2 sees A1 through the live seat');
SELECT test.lives($$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                    VALUES ('00000000-0000-7000-8000-000000001412', '00000000-0000-7000-8000-000000001404', test.cid('A1'), test.gid('parent.a@example.invalid'),
                            test.uid('therapist.2@example.invalid'), test.consent('A1', 'speech_therapy'))$$,
                  'Decision 8 positive: A1 now has a live seat with Therapist 2, so Therapist 2 adds a next session');
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id IN ('00000000-0000-7000-8000-000000001411', '00000000-0000-7000-8000-000000001412')$$, 'coordinator cancels both seats');
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'finding 1 (§16.23 interim): a cancelled seat no longer shows A1 to Therapist 2');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE id = '00000000-0000-7000-8000-000000001411'$$,
                   'LF018', 'finding 1: Therapist 2 moves the own appointment''s cancelled seat to attended -> LF018');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'pending' WHERE id = '00000000-0000-7000-8000-000000001411'$$,
                   'LF018', 'finding 1: Therapist 2 reopens the cancelled seat as pending -> LF018');
:as_super
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000001411'), 'cancelled', 'the seat stays cancelled');
:as_therapist_2
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.2@example.invalid'), test.consent('A1', 'speech_therapy'))$$,
                   '42501', 'Decision 8: A1 has only cancelled seats with Therapist 2 -> 42501');
-- Therapist 1, own Dyad: a cancelled seat can't be moved to attended (the seat is still visible: eligibility).
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id = test.seat(test.dyad(), 'B1')$$, 'coordinator cancels B1''s Dyad seat');
:as_therapist_1
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE id = test.seat(test.dyad(), 'B1')$$,
                   'LF018', 'finding 1: Therapist 1 moves a cancelled seat to attended -> LF018');
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE id = test.seat(test.dyad(), 'B1')$$,
                   'LF018', 'finding 1: the office moves a cancelled seat to attended -> LF018 (attendance only on a live seat)');
SELECT test.is((SELECT count(*) FROM lfh.client_step_done WHERE participant_id = test.seat(test.dyad(), 'B1')), 0::bigint, 'no step_done row was written');

-- ===== ADR 0014 Decision 8 (SKILL.md §4.2), Therapist 1: caseload = a live seat with them, or eligibility they granted.
-- D1 (synthetic, Parent B's second child): no eligibility; one seat with Therapist 1, then cancelled.
:as_owner
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000001441', 'Child', 'D1', ((now() AT TIME ZONE 'Asia/Manila')::date - interval '6 years')::date, test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
VALUES (test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000001441', 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now());
:as_coordinator
SELECT test.lives($$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, override_rules, rule_override_reason)
                    VALUES ('00000000-0000-7000-8000-000000001442', '00000000-0000-7000-8000-000000001405', '00000000-0000-7000-8000-000000001441', test.gid('parent.b@example.invalid'),
                            test.uid('coordinator@example.invalid'), '{age,prerequisite,eligibility}', 'clinic_decision')$$, 'coordinator books D1 with Therapist 1');
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE id = '00000000-0000-7000-8000-000000001442'$$, 'coordinator cancels D1''s seat');
:as_therapist_1
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000001402', '00000000-0000-7000-8000-000000001441', test.gid('parent.b@example.invalid'), test.uid('therapist.1@example.invalid'))$$,
                   '42501', 'Decision 8: D1 has only a cancelled seat with Therapist 1 -> 42501');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client WHERE id = '00000000-0000-7000-8000-000000001441'$$), 0::bigint, 'Decision 8: Therapist 1 still doesn''t see D1');
SELECT test.lives($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                    VALUES ('00000000-0000-7000-8000-000000001402', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('therapist.1@example.invalid'))$$,
                  'Decision 8 positive: Therapist 1 adds a seat for A1, who has a live seat with Therapist 1');
SELECT test.lives($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                    VALUES ('00000000-0000-7000-8000-000000001406', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('therapist.1@example.invalid'))$$,
                  'Decision 8 positive: Therapist 1 adds a seat for B1 (seat cancelled, eligibility granted by Therapist 1)');
-- Revoked eligibility doesn't count for adding seats (ADR 0014 Decision 8, "granted and hasn't revoked").
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE appointment_id = '00000000-0000-7000-8000-000000001406' AND client_id = test.cid('B1')$$,
                  'coordinator cancels B1''s seat with Therapist 1 (B1 now has only cancelled seats with Therapist 1)');
:as_therapist_1
SELECT test.is(test.affected($$UPDATE lfh.client_eligibility SET revoked_by_user_id = test.uid('therapist.1@example.invalid'), revoked_at = now()
                               WHERE client_id = test.cid('B1') AND revoked_at IS NULL$$), 2::bigint, 'Therapist 1 revokes B1''s eligibility (Dyad and speech therapy)');
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000001407', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('therapist.1@example.invalid'))$$,
                   '42501', 'Decision 8: B1 has only a cancelled seat and a revoked eligibility with Therapist 1 -> 42501');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client WHERE id = test.cid('B1')$$), 1::bigint,
               'visibility unchanged (WAITING §16.23): Therapist 1 still sees B1 through the eligibility granted earlier');
-- Restore B1's eligibility for the finding 13 setup below (new grants; the revoked rows stay as history).
:as_therapist_1
SELECT test.is(test.affected($$INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
                               SELECT test.cid('B1'), b.id, 'after_initial_assessment', test.uid('therapist.1@example.invalid')
                               FROM lfh.booking_type b WHERE b.code IN ('social_dyad', 'speech_therapy')$$), 2::bigint,
               'Therapist 1 grants B1''s eligibility again');

-- ===== Finding 2 (High): the seat's slot copy always comes from the appointment.
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment_participant SET slot = test.slot(9, 9) WHERE id = test.seat(test.dyad(), 'A1')$$,
                   '42501', 'finding 2: the office rewrites a seat''s slot copy -> 42501 (no column grant)');
:as_owner
UPDATE lfh.appointment_participant SET slot = test.slot(9, 9) WHERE id = test.seat(test.dyad(), 'A1');
:as_super
SELECT test.ok((SELECT p.slot = a.slot FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id WHERE p.id = test.seat(test.dyad(), 'A1')),
               'finding 2 (database level): even the owner login''s slot write is replaced by the appointment''s slot');
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment SET slot = test.slot(2, 11) WHERE id = test.dyad()$$, 'coordinator reschedules the Dyad');
:as_super
SELECT test.ok((SELECT bool_and(p.slot = test.slot(2, 11)) FROM lfh.appointment_participant p WHERE p.appointment_id = test.dyad()),
               'a reschedule still updates every seat copy');

-- ===== Finding 3 (High) and case 9: a waitlist only for classes; a parent never changes a Dyad or class.
:as_owner
UPDATE lfh.booking_type SET rules_approved_by_user_id = test.uid('admin.1@example.invalid'), rules_approved_at = now() WHERE code IN ('initial_assessment', 'speech_therapy');
:as_parent_a
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001421', test.btid('initial_assessment'), test.tid('therapist.2@example.invalid'), 'online', test.slot(3, 9), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000001421', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), test.consent('A1', 'initial_assessment'), 'waitlisted')$$],
  'LF018', 'finding 3 / case 9: a parent inserts a waitlisted seat in a non-class appointment -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000001422', test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online', test.slot(3, 11), test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000001422', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$],
  'LF018', 'case 9 (WAITING §16.24 interim): a parent books a self-book type as confirmed while bookings start pending -> LF018');
SELECT test.throws($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'parent_request' WHERE id = test.dyad()$$,
                   'LF018', 'case 9 (§5.15): Parent A cancels the whole shared Dyad -> LF018');
SELECT test.throws($$UPDATE lfh.appointment SET slot = test.slot(3, 10) WHERE id = test.dyad()$$,
                   'LF018', 'case 9 (§5.15): Parent A reschedules the shared Dyad -> LF018');
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
                     VALUES ('00000000-0000-7000-8000-000000001401', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('B1', 'speech_therapy'), 'waitlisted')$$,
                   'LF018', 'finding 3: the office inserts a waitlisted seat in a non-class appointment -> LF018');
SELECT test.lives($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, status, override_rules, rule_override_reason)
                    VALUES ('00000000-0000-7000-8000-000000001403', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), 'waitlisted',
                            '{age,eligibility}', 'clinic_decision')$$, 'positive control: a class takes a waitlisted seat');
:as_parent_b
SELECT test.throws($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'parent_request' WHERE id = '00000000-0000-7000-8000-000000001403'$$,
                   'LF018', 'case 9 (§5.15): Parent B cancels the whole class -> LF018');

-- ===== Finding 5 (Medium): column grants on client and links.
:as_coordinator
SELECT test.throws($$UPDATE lfh.client SET created_by_user_id = test.uid('parent.c@example.invalid') WHERE id = test.cid('A1')$$,
                   '42501', 'finding 5: the office sets a client''s creator -> 42501');
SELECT test.throws($$UPDATE lfh.client SET anonymised_at = now() WHERE id = test.cid('A1')$$, '42501', 'finding 5: the office sets anonymised_at -> 42501');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET guardian_id = test.gid('parent.c@example.invalid') WHERE client_id = test.cid('B1')$$,
                   '42501', 'finding 5: the office re-points a link to another guardian -> 42501');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET client_id = test.cid('A1') WHERE client_id = test.cid('B1')$$,
                   '42501', 'finding 5: the office re-points a link to another client -> 42501');
SELECT test.is(test.affected($$UPDATE lfh.client SET preferred_name = 'Bee' WHERE id = test.cid('B1')$$), 1::bigint, 'positive control: the office edits a name');

-- ===== Finding 7 (Medium): account deletion unlinks the guardian; a guardian without a phone works too.
:as_owner
INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, appointment_id, appointment_revision)
VALUES ('booking_received', 'email', test.gid('parent.c@example.invalid'), test.dyad(), (SELECT revision FROM lfh.appointment WHERE id = test.dyad()));
UPDATE lfh.app_user SET last_signin_at = now() WHERE email = 'parent.c@example.invalid';
:as_super
SELECT set_config('test.gc', test.gid('parent.c@example.invalid')::text, false), set_config('test.uc', test.uid('parent.c@example.invalid')::text, false);
SELECT test.ok((SELECT mobile_phone IS NULL AND contact_email IS NULL FROM lfh.guardian WHERE id = current_setting('test.gc')::uuid), 'sanity: guardian C has no phone and no contact email');
:as_parent_c
SELECT test.is(lfh.delete_own_account(), true, 'finding 7: Parent C (no phone) deletes the own account');
:as_super
SELECT test.ok((SELECT user_id IS NULL AND account_deleted_at IS NOT NULL AND anonymised_at IS NULL FROM lfh.guardian WHERE id = current_setting('test.gc')::uuid),
               'finding 7 / DM 6.2: guardian unlinked (user_id NULL) and stamped account_deleted_at');
SELECT test.ok((SELECT status = 'erased' AND last_signin_at IS NULL AND email_verified_at IS NULL AND password_hash IS NULL FROM lfh.app_user WHERE id = current_setting('test.uc')::uuid),
               'finding 7: last_signin_at and email_verified_at cleared on the erased login');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = current_setting('test.gc')::uuid AND status = 'pending'), 0::bigint,
               'finding 7: the guardian''s pending notices are cancelled');
:as_coordinator
SELECT test.is(test.affected(format($$UPDATE lfh.guardian SET contact_email = 'parent.c.new@example.invalid' WHERE id = %L$$, current_setting('test.gc'))), 1::bigint,
               'finding 7: the office can record a new contact email for the unlinked guardian');

-- ===== Finding 10 (Low): meeting links answer like RLS before any definer check.
:as_therapist_2
SELECT test.throws($$INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id) VALUES ('00000000-0000-7000-8000-000000001402', 'https://example.invalid/x', test.uid('therapist.2@example.invalid'))$$,
                   '42501', 'finding 10: Therapist 2, override for Therapist 1''s face-to-face appointment -> 42501 (not LF002)');
SELECT test.throws(format($$INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id) VALUES (%L, 'https://example.invalid/x', test.uid('therapist.2@example.invalid'))$$, test.dyad()),
                   '42501', 'finding 10: Therapist 2, override for Therapist 1''s online appointment -> 42501');
SELECT test.throws($$INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id) VALUES ('00000000-0000-7000-8000-0000000014ff', 'https://example.invalid/x', test.uid('therapist.2@example.invalid'))$$,
                   '42501', 'finding 10: Therapist 2, override for an unknown appointment -> the same 42501');
:as_therapist_1
SELECT test.throws($$INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id) VALUES ('00000000-0000-7000-8000-000000001402', 'https://example.invalid/x', test.uid('therapist.1@example.invalid'))$$,
                   'LF002', 'positive control: Therapist 1, own face-to-face appointment -> LF002 (the check still runs)');

-- ===== Finding 12 (Low): nobody changes the own therapist is_active.
:as_owner
INSERT INTO lfh.therapist (user_id, display_name) VALUES (test.uid('coordinator@example.invalid'), 'Coordinator (also a therapist, test)');
:as_coordinator
SELECT test.throws($$UPDATE lfh.therapist SET is_active = false WHERE user_id = test.uid('coordinator@example.invalid')$$,
                   'LF018', 'finding 12 (§4.19): a coordinator with a therapist row changes the own is_active -> LF018');
:as_admin
SELECT test.is(test.affected($$UPDATE lfh.therapist SET is_active = false WHERE user_id = test.uid('coordinator@example.invalid')$$), 1::bigint,
               'positive control: an admin changes another person''s is_active');

-- ===== Finding 13 (Low): the Zoom link for an email follows the notice's own seat.
:as_owner
UPDATE lfh.clinic_setting SET email_includes_meeting_link = true;
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = test.seat(test.dyad(), 'A1')$$, 'coordinator confirms A1''s Dyad seat');
:as_owner
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
VALUES (test.dyad(), test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('B1', 'social_dyad'));
SELECT set_config('test.seat_b2', (SELECT id::text FROM lfh.appointment_participant WHERE appointment_id = test.dyad() AND client_id = test.cid('B1') AND status = 'pending'), false);
INSERT INTO lfh.notification (id, kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id, status, reminder_offset) VALUES
  ('00000000-0000-7000-8000-000000001431', 'reminder', 'email', test.gid('parent.a@example.invalid'), test.dyad(), (SELECT revision FROM lfh.appointment WHERE id = test.dyad()), test.seat(test.dyad(), 'A1'), 'sending', interval '7 days'),
  ('00000000-0000-7000-8000-000000001432', 'booking_confirmed', 'email', test.gid('parent.b@example.invalid'), test.dyad(), (SELECT revision FROM lfh.appointment WHERE id = test.dyad()), current_setting('test.seat_b2')::uuid, 'sending', NULL);
:as_worker
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000001431'), 'https://example.invalid/meet/t1',
               'finding 13: a reminder for a confirmed seat carries the link (when the owner turned it on)');
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000001432'), NULL::text,
               'finding 13 (§7.14): a notice for a seat that is not confirmed gets no link, although the appointment is confirmed');

-- ===== ADR 0014 Decision 8, second layer alone (database level): with the insert policy widened back to "own
-- appointment" and the invoker guard off (this file's own clone), the definer rules trigger still refuses with
-- the RLS error, before any other rule answers: the guardian below is not linked to A1, so a later rule would
-- give LF022.
:as_super
DROP POLICY participant_therapist_insert ON lfh.appointment_participant;
CREATE POLICY participant_therapist_insert ON lfh.appointment_participant FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist'
              AND EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = appointment_participant.appointment_id
                          AND a.therapist_id = (SELECT lfh.actor_therapist_id())));
ALTER TABLE lfh.appointment_participant DISABLE TRIGGER a_guard_participant;
:as_therapist_2
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                     VALUES ('00000000-0000-7000-8000-000000001408', test.cid('A1'), test.gid('parent.b@example.invalid'), test.uid('therapist.2@example.invalid'), test.consent('A1', 'speech_therapy'))$$,
                   '42501', 'Decision 8 (second layer): the definer rules trigger alone refuses Therapist 2 with 42501, not LF022');
:as_therapist_1
SELECT test.throws($$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                     VALUES ('00000000-0000-7000-8000-000000001407', test.cid('A1'), test.gid('parent.b@example.invalid'), test.uid('therapist.1@example.invalid'))$$,
                   'LF022', 'control: for a client on the caseload the same insert reaches the link rule (LF022), so the layer above is what refused');
