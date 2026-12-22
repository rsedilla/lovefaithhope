-- AAC screening requests (ADR 0052, ADR 0023; SKILL.md §4.2, §5.21, §5.31, §5.32, §8.9, §8.10; migrations 0025-0028),
-- straight against the database as lfh_app. Cases 1, 4, 5, 9, 13 and 14 (database half), one open request per child,
-- every step a request may take, and the emails. Synthetic children only. IDs: ...36xx.
\ir _actors.psql

:as_super
CREATE FUNCTION test.q(p_client uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM lfh.aac_screening_request WHERE client_id = p_client ORDER BY created_at DESC, id DESC LIMIT 1 $$;
CREATE FUNCTION test.qs(p_id uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT status::text FROM lfh.aac_screening_request WHERE id = p_id $$;
CREATE FUNCTION test.qv(p_id uuid) RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$
  SELECT version FROM lfh.aac_screening_request WHERE id = p_id $$;
CREATE FUNCTION test.qmails(p_id uuid, p_kind text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM lfh.notification WHERE screening_request_id = p_id AND kind::text = p_kind AND channel = 'email' $$;
-- A parent's request, as the API sends it (who it is for and the age group are the database's).
CREATE FUNCTION test.send(p_client uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods,
                                         uses_aac_tool, preferred_mode, home_languages, note)
  VALUES (p_client, lfh.actor_guardian_id(), lfh.actor_id(), '{pointing,pictures}', false, 'either', '{fil,en}',
          'Synthetic note: good days are Tuesdays.') $$;
-- A face-to-face AAC Screening for a child, made by whoever is the actor (the office in these tests).
CREATE FUNCTION test.screening(p_appt uuid, p_weeks integer, p_hour integer, p_client uuid, p_guardian uuid,
                               p_type text DEFAULT 'aac_screening') RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
  VALUES (p_appt, test.btid(p_type), test.tid('therapist.2@example.invalid'), 'face_to_face', test.room('Room 1'),
          test.slot(p_weeks, p_hour), lfh.actor_id());
  INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
  VALUES (p_appt, p_client, p_guardian, 'confirmed', lfh.actor_id()) $$;
-- The session's time passes (tests only: no trigger runs), so it can be recorded (§5.33, LF045 since 0036).
CREATE FUNCTION test.ago(p_appt uuid, p_hours_ago numeric) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_slot tstzrange := tstzrange(now() - p_hours_ago * interval '1 hour', now() - p_hours_ago * interval '1 hour' + interval '1 hour');
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE lfh.appointment SET slot = v_slot WHERE id = p_appt;
  UPDATE lfh.appointment_participant SET slot = v_slot WHERE appointment_id = p_appt;
  SET LOCAL session_replication_role = origin;
END $$;
-- A child a parent adds and asks the clinic to link (0020), with a chosen relationship and birth date.
CREATE FUNCTION test.ask(p_client uuid, p_dob date, p_rel text, p_parent text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
  VALUES (p_client, 'Kid', 'Aac' || right(p_client::text, 4), p_dob, test.uid(p_parent));
  INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
  VALUES (test.gid(p_parent), p_client, p_rel::lfh.guardian_relationship, 'pending', test.uid(p_parent)) $$;
CREATE FUNCTION test.lk2(p_client uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM lfh.guardian_client_link WHERE client_id = p_client ORDER BY created_at LIMIT 1 $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO PUBLIC;
\set ap1 '''00000000-0000-7000-8000-000000003611'''
\set ap2 '''00000000-0000-7000-8000-000000003612'''
\set ap3 '''00000000-0000-7000-8000-000000003613'''
\set ap4 '''00000000-0000-7000-8000-000000003614'''
\set k1 '''00000000-0000-7000-8000-000000003621'''
\set k2 '''00000000-0000-7000-8000-000000003622'''
\set k3 '''00000000-0000-7000-8000-000000003623'''
\set k4 '''00000000-0000-7000-8000-000000003624'''
\set k5 '''00000000-0000-7000-8000-000000003625'''
\set k6 '''00000000-0000-7000-8000-000000003626'''

-- ===== A therapist reads a request only through their own screening appointment (case 5, spec 9.5)
-- Therapist 1 has A1 on their caseload (the seeded Dyad), which 0007's policy counted.
:as_parent_a
SELECT test.lives($$SELECT test.send(test.cid('A1'))$$, 'Parent A sends an AAC screening request for A1');
:as_therapist_1
SELECT test.is(test.rows($$SELECT 1 FROM lfh.aac_screening_request$$), 0::bigint, 'case 5: a therapist with A1 on the caseload doesn''t see A1''s request');

-- ===== What the database works out, and what a parent may send (case 9)
:as_super
SELECT test.is((SELECT for_whom::text || '/' || age_group::text || '/' || status::text || '/' || version
                FROM lfh.aac_screening_request WHERE id = test.q(test.cid('A1'))), 'my_child/child/submitted/1',
               'the database works out "my child", the age group (9 years) and starts it as sent, version 1');
SELECT test.is(test.qmails(test.q(test.cid('A1')), 'staff_new_request'), 1::bigint, 'one clinic email is queued for the new request (coordinator)');
SELECT test.is(test.qmails(test.q(test.cid('A1')), 'screening_update'), 0::bigint, 'and nothing to the family');
:as_parent_a
SELECT test.throws($$SELECT test.send(test.cid('A1'))$$, '23505', 'O7: a second open request for the same child -> 23505');
:as_parent_a2
SELECT test.throws($$SELECT test.send(test.cid('A1'))$$, '23505', 'O7: the child''s other parent sends one too -> 23505');
:as_parent_b
SELECT test.throws($$SELECT test.send(test.cid('A1'))$$, '42501', 'case 1: Parent B sends a request for A1 -> 42501, not "already has one"');
SELECT test.throws($$SELECT test.send(gen_random_uuid())$$, '42501', 'case 1: the same answer for an unknown child');
SELECT test.throws($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages)
                     VALUES (test.cid('B1'), test.gid('parent.a@example.invalid'), lfh.actor_id(), '{speech}', false, 'online', '{en}')$$,
                   '42501', 'case 9: Parent B sends one in Parent A''s name -> 42501');
:as_parent_b
SELECT test.throws($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages, status)
                     VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{en}', 'scheduled')$$,
                   'LF018', 'case 9: a request that starts booked -> LF018');
SELECT test.throws(format($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages, screening_appointment_id)
                     VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{en}', %L)$$, test.dyad()),
                   'LF018', 'case 9: a request that names an appointment -> LF018');
SELECT test.throws($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages, close_reason)
                     VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{en}', 'other')$$,
                   'LF018', 'case 9: a request with a close reason -> LF018');
SELECT test.throws($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages, handled_by_user_id)
                     VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{en}', lfh.actor_id())$$,
                   'LF018', 'case 9: a request that says who handled it -> LF018');
SELECT test.throws($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages, version)
                     VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{en}', 7)$$,
                   'LF018', 'case 9: a request with a chosen version -> LF018');
SELECT test.throws($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages)
                     VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{fil,en,nan,ceb,bik,other,und}')$$,
                   '23514', 'seven languages -> 23514');
SELECT test.lives($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages, for_whom, age_group)
                    VALUES (test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'online', '{fil,en,nan,ceb,bik,other}', 'myself', 'adult')$$,
                  'all six languages are accepted (spec §11 item 3)');
:as_super
SELECT test.is((SELECT for_whom::text || '/' || age_group::text FROM lfh.aac_screening_request WHERE id = test.q(test.cid('B1'))),
               'my_child/child', 'a parent''s "myself / adult" is replaced by what the link and birth date say');

-- ===== Who sees which request (cases 1, 4, 5)
:as_parent_a
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.aac_screening_request WHERE id = %L', test.q(test.cid('A1')))), 1::bigint, 'Parent A sees their request');
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.aac_screening_request WHERE id = %L', test.q(test.cid('B1')))), 0::bigint, 'case 1: Parent A doesn''t see Parent B''s');
:as_parent_b
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.aac_screening_request WHERE id = %L', test.q(test.cid('A1')))), 0::bigint, 'case 1: Parent B doesn''t see Parent A''s');
:as_parent_c
SELECT test.lives($$SELECT test.send(test.cid('C1'))$$, 'O4: Parent C asks for C1 while C1 waits to be linked');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.aac_screening_request$$), 1::bigint, 'case 4: Parent C sees only the request they sent');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment$$), 0::bigint, 'case 4: and nothing else about C1');
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.aac_screening_request$$), 0::bigint, 'case 5: Therapist 2 sees no request');
:as_coordinator
SELECT test.is(test.rows($$SELECT 1 FROM lfh.aac_screening_request$$), 3::bigint, 'the office sees every request');

-- ===== Nobody goes round the steps
:as_parent_a
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET note = 'changed' WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018', 'case 9: a parent changes what they sent -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'under_review' WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018', 'case 9: a parent marks it contacted -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'declined', close_reason = 'other' WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018', 'case 9: a parent closes it -> LF018');
SELECT test.is(lfh.mark_screening_contacted(test.q(test.cid('A1')), 1)::text, 'not_found', 'case 9: a parent calls the office''s "contacted" -> not_found');
SELECT test.is(lfh.close_screening_request(test.q(test.cid('A1')), 1, 'other')::text, 'not_found', 'case 9: a parent calls "close" -> not_found');
SELECT test.is(lfh.screening_may_book(test.q(test.cid('A1')), 1)::text, 'not_found', 'case 9: a parent calls "may book" -> not_found');
SELECT test.is(lfh.withdraw_screening_request(test.q(test.cid('B1')))::text, 'not_found', 'case 1: Parent A withdraws Parent B''s -> not_found');
SELECT test.is(lfh.withdraw_screening_request(gen_random_uuid())::text, 'not_found', 'case 1: the same answer as for an unknown ID');
SELECT test.throws($$SELECT lfh.lock_screening_request(gen_random_uuid(), 1)$$, '42501', 'lock_screening_request() is internal');
:as_therapist_1
SELECT test.is(lfh.mark_screening_contacted(test.q(test.cid('A1')), 1)::text, 'not_found', 'case 5: a therapist marks contacted -> not_found');
SELECT test.is(lfh.close_screening_request(test.q(test.cid('A1')), 1, 'other')::text, 'not_found', 'case 5: a therapist closes -> not_found');
SELECT test.is(lfh.schedule_screening(test.q(test.cid('A1')), 1, test.dyad())::text, 'not_found', 'case 5: a therapist books -> not_found');
:as_app_none
SELECT test.is(lfh.close_screening_request(test.q(test.cid('A1')), 1, 'other')::text, 'not_found', 'no actor -> not_found');
:as_coordinator
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET note = 'changed' WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018', 'the office changes what the family sent -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET version = 9 WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018', 'the office sets the version -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'completed' WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018|23514', 'the office marks a waiting request done -> refused');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = %L WHERE id = %L$$, test.dyad(), test.q(test.cid('A1'))),
                   'LF018', 'booked with an appointment that isn''t an AAC Screening -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET handled_by_user_id = test.uid('admin.1@example.invalid') WHERE id = %L$$, test.q(test.cid('A1'))),
                   'LF018', 'the office names another user as the one who handled it -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET previous_appointment_id = %L WHERE id = %L$$, test.dyad(), test.q(test.cid('A1'))),
                   'LF018', 'the office writes an earlier screening -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'declined' WHERE id = %L$$, test.q(test.cid('A1'))), '23514', 'closed without a reason -> 23514');

-- ===== Contacted, then booked (Decision 14), and the version
SELECT test.is(lfh.mark_screening_contacted(test.q(test.cid('A1')), 1)::text, 'done', 'the office marks it contacted');
SELECT test.is(lfh.mark_screening_contacted(test.q(test.cid('A1')), 1)::text, 'done', 'twice is the same as once');
:as_super
SELECT test.is((SELECT status::text || '/' || version || '/' || (handled_by_user_id = test.uid('coordinator@example.invalid'))
                FROM lfh.aac_screening_request WHERE id = test.q(test.cid('A1'))), 'under_review/1/true',
               'contacted: the version stays (the request still waits) and the coordinator is recorded');
SELECT test.is(test.qmails(test.q(test.cid('A1')), 'screening_update'), 0::bigint, 'contacted sends the family nothing');
:as_coordinator
SELECT test.lives(format($$SELECT test.screening(%L, 6, 9, test.cid('A1'), test.gid('parent.a@example.invalid'))$$, :ap1), 'the office books an AAC Screening for A1');
SELECT test.is(lfh.schedule_screening(test.q(test.cid('A1')), 2, :ap1)::text, 'answered', 'booked with an old version -> answered');
SELECT test.lives(format($$SELECT test.screening(%L, 6, 13, test.cid('B1'), test.gid('parent.b@example.invalid'))$$, :ap4), 'an AAC Screening for B1');
SELECT test.throws(format($$SELECT lfh.schedule_screening(%L, 1, %L)$$, test.q(test.cid('A1')), :ap4), 'LF018', 'A1''s request booked with B1''s appointment -> LF018');
SELECT test.is(lfh.schedule_screening(test.q(test.cid('A1')), 1, :ap1)::text, 'done', 'A1''s request is booked');
:as_super
SELECT test.is((SELECT status::text || '/' || version FROM lfh.aac_screening_request WHERE id = test.q(test.cid('A1'))), 'scheduled/2', 'booked, version 2');
SELECT test.is(test.qmails(test.q(test.cid('A1')), 'screening_update'), 0::bigint, 'booking sends no screening email (the seat''s own email does)');
:as_coordinator
SELECT test.is(lfh.close_screening_request(test.q(test.cid('A1')), 2, 'other')::text, 'answered', 'a booked request can''t be closed (cancel first, AR-128)');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET screening_appointment_id = %L WHERE id = %L$$, :ap4, test.q(test.cid('A1'))), 'LF018', 'the booked appointment is not swapped -> LF018');
:as_parent_a
SELECT test.is(lfh.withdraw_screening_request(test.q(test.cid('A1')))::text, 'answered', 'O8: a parent can''t withdraw a booked request -> answered');
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.aac_screening_request$$), 1::bigint, 'case 5: Therapist 2 now sees the request of their own screening');
SELECT test.is(test.rows($$SELECT note FROM lfh.aac_screening_request$$), 1::bigint, 'with its answers (spec AR-170)');
:as_therapist_1
SELECT test.is(test.rows($$SELECT 1 FROM lfh.aac_screening_request$$), 0::bigint, 'case 5: Therapist 1 (A1 on their caseload) still sees none');

-- ===== A cancelled screening goes back to waiting, keeping the old one (O9)
:as_parent_a
SELECT test.lives(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'parent_request' WHERE id = %L$$, :ap1),
                  'Parent A cancels the screening');
:as_super
SELECT test.is((SELECT status::text || '/' || (screening_appointment_id IS NULL) || '/' || (previous_appointment_id = :ap1::uuid) || '/' || version
                FROM lfh.aac_screening_request WHERE id = test.q(test.cid('A1'))), 'under_review/true/true/3',
               'O9: the request waits again, the old appointment kept, version 3');
SELECT test.ok(EXISTS (SELECT 1 FROM audit.change_log WHERE table_name = 'aac_screening_request' AND operation = 'UPDATE'
                       AND old_row ->> 'screening_appointment_id' = :ap1), 'the change log keeps the earlier link too');
SELECT test.is(test.qmails(test.q(test.cid('A1')), 'screening_update'), 0::bigint, 'going back to waiting sends no screening email');
:as_worker
SELECT test.is(test.rows(format($$SELECT 1 FROM lfh.aac_screening_request WHERE previous_appointment_id = %L AND status IN ('submitted', 'under_review')$$, :ap1)),
               1::bigint, 'the worker can tell the cancelled appointment came from a waiting request (E67a)');
SELECT test.throws($$SELECT close_reason FROM lfh.aac_screening_request$$, '42501', 'case 13: but not the close reason');
SELECT test.throws($$SELECT note, home_languages FROM lfh.aac_screening_request$$, '42501', 'case 13: nor the answers');
:as_auth
SELECT test.throws($$SELECT id FROM lfh.aac_screening_request$$, '42501', 'case 13: lfh_auth reads nothing of it');

-- ===== Missed, then done
:as_coordinator
SELECT test.lives(format($$SELECT test.screening(%L, 7, 9, test.cid('A1'), test.gid('parent.a@example.invalid'))$$, :ap2), 'the office books A1 again');
SELECT test.is(lfh.schedule_screening(test.q(test.cid('A1')), 3, :ap2)::text, 'done', 'and links the request');
:as_super
SELECT test.ago(:ap2, 30);
:as_therapist_2
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'no_show' WHERE appointment_id = %L$$, :ap2), 'Therapist 2 records "did not attend"');
:as_super
SELECT test.is((SELECT status::text || '/' || (previous_appointment_id = :ap2::uuid) FROM lfh.aac_screening_request WHERE id = test.q(test.cid('A1'))),
               'under_review/true', 'spec §11 item 1: a missed screening sends the request back to waiting');
:as_coordinator
SELECT test.lives(format($$SELECT test.screening(%L, 8, 9, test.cid('A1'), test.gid('parent.a@example.invalid'))$$, :ap3), 'the office books A1 a third time');
SELECT test.is(lfh.schedule_screening(test.q(test.cid('A1')), 5, :ap3)::text, 'done', 'and links the request');
:as_super
SELECT test.ago(:ap3, 28);
:as_therapist_2
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE appointment_id = %L$$, :ap3), 'Therapist 2 marks it attended');
:as_super
SELECT test.is(test.qs(test.q(test.cid('A1'))), 'completed', '§5.21: attended completes the request (no result stored)');
:as_parent_a
SELECT test.is(lfh.aac_may_ask(test.cid('A1')), false, 'spec AR-56: after a done screening the parent can''t ask again here');
SELECT test.throws($$SELECT test.send(test.cid('A1'))$$, 'LF043', 'and a new request is refused -> LF043');
:as_coordinator
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'under_review' WHERE id = %L$$, test.q(test.cid('A1'))), 'LF018', 'a done request stays done -> LF018');

-- ===== Booking waits for the child link (Decision 14); closing (O11)
SELECT test.is(lfh.screening_may_book(test.q(test.cid('C1')), 1)::text, 'not_linked', 'Decision 14: C1 still waits to be linked -> not_linked');
SELECT test.lives(format($$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                           VALUES ('00000000-0000-7000-8000-000000003615', test.btid('aac_screening'), test.tid('therapist.2@example.invalid'), 'face_to_face', test.room('Room 2'), test.slot(7, 15), lfh.actor_id())$$),
                  'an AAC Screening appointment with no seat yet');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = '00000000-0000-7000-8000-000000003615' WHERE id = %L$$, test.q(test.cid('C1'))),
                   'LF018', 'an appointment without C1''s seat can''t book C1''s request, even written directly');
SELECT test.is(lfh.close_screening_request(test.q(test.cid('C1')), 1, 'not_reached')::text, 'done', 'the office closes C1''s request with a reason');
:as_super
SELECT test.is((SELECT status::text || '/' || close_reason::text || '/' || (closed_at IS NOT NULL) || '/' || version
                FROM lfh.aac_screening_request WHERE id = test.q(test.cid('C1'))), 'declined/not_reached/true/2', 'closed: reason and time kept, version 2');
SELECT test.is(test.qmails(test.q(test.cid('C1')), 'screening_update'), 1::bigint, 'O11: one nameless update email to the family');
SELECT test.ok((SELECT bool_and(payload IS NULL) FROM lfh.notification WHERE screening_request_id = test.q(test.cid('C1'))), 'case 14: the outbox holds no payload (no reason, no name)');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM audit.change_log WHERE table_name = 'aac_screening_request'
                           AND (coalesce(new_row::text, '') || coalesce(old_row::text, '')) ~ '(Synthetic note|pointing|pictures|"fil")'),
               'case 14: no answer of the family is in the change log');
SELECT test.ok(EXISTS (SELECT 1 FROM audit.change_log WHERE table_name = 'aac_screening_request' AND new_row ->> 'close_reason' = 'not_reached'),
               'the close reason is in the change log (a process fact, ADR 0023)');
:as_coordinator
SELECT test.is(lfh.close_screening_request(test.q(test.cid('C1')), 2, 'other')::text, 'answered', 'closing twice -> answered');
:as_parent_c
SELECT test.is(lfh.aac_may_ask(test.cid('C1')), false, 'O10: while "Closed" shows, the child can''t get a new request');
SELECT test.throws($$SELECT test.send(test.cid('C1'))$$, 'LF043', 'and a new request is refused -> LF043');
SELECT test.is(test.rows($$SELECT close_reason FROM lfh.aac_screening_request WHERE close_reason IS NOT NULL$$), 0::bigint,
               '§5.31: the parent can''t read the closed row that holds the reason, in the database too');
SELECT test.is((SELECT string_agg(client_id::text, ',') FROM lfh.my_closed_screenings()), (SELECT test.cid('C1')::text),
               'my_closed_screenings(): the parent learns only that C1''s request is closed, and until when it shows');
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.my_closed_screenings()$$), 0::bigint, 'case 1: Parent A learns nothing about C1''s');
:as_super
SET session_replication_role = replica;            -- move the closing back past the setting, triggers off
UPDATE lfh.aac_screening_request SET closed_at = now() - interval '31 days' WHERE id = test.q(test.cid('C1'));
SET session_replication_role = origin;
:as_parent_c
SELECT test.is(lfh.aac_may_ask(test.cid('C1')), true, 'O10: once "Closed" stops showing (31 days), the parent may ask again');

-- ===== Withdraw (O8) and the child request (Decision 13)
:as_parent_a
SELECT test.is(lfh.withdraw_screening_request(test.q(test.cid('B1')))::text, 'not_found', 'case 1: Parent A withdraws B1''s request -> not_found');
:as_parent_b
SELECT test.is(lfh.withdraw_screening_request(test.q(test.cid('B1')))::text, 'done', 'O8: Parent B withdraws a waiting request');
SELECT test.is(lfh.withdraw_screening_request(test.q(test.cid('B1')))::text, 'not_found', 'a withdrawn one is "not found" afterwards');
SELECT test.is(lfh.aac_may_ask(test.cid('B1')), true, 'spec AR-59: the "Ask" link comes back at once');
:as_coordinator
SELECT test.is(lfh.close_screening_request(test.q(test.cid('B1')), 1, 'other')::text, 'withdrawn', 'AR-162: the office hears it was withdrawn');
SELECT test.is(lfh.schedule_screening(test.q(test.cid('B1')), 1, :ap4)::text, 'withdrawn', 'and can''t book it');
:as_super
SELECT test.is(test.qmails(test.q(test.cid('B1')), 'screening_update'), 0::bigint, 'withdrawing sends no email');

:as_parent_a
SELECT test.lives(format($$SELECT test.ask(%L, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '5 years')::date, 'father', 'parent.a@example.invalid')$$, :k1),
                  'Parent A adds a child (waiting to be linked)');
SELECT test.lives(format($$SELECT test.send(%L)$$, :k1), 'and asks for an AAC screening for that child');
SELECT test.is(lfh.withdraw_own_request(:k1)::text, 'done', 'then withdraws the child request');
:as_super
SELECT test.is(test.qs(test.q(:k1)), 'withdrawn', 'Decision 13: the screening request is withdrawn with it');
SELECT test.is(test.qmails(test.q(:k1), 'screening_update'), 0::bigint, 'with no email');

-- Closed after the child request was not approved: the parent can't see the child, so no email (spec AR-E1, AR-107).
:as_parent_a
SELECT test.lives(format($$SELECT test.ask(%L, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '15 years')::date, 'grandparent', 'parent.a@example.invalid')$$, :k2),
                  'Parent A adds a grandchild (waiting)');
SELECT test.lives(format($$SELECT test.send(%L)$$, :k2), 'and asks for a screening');
:as_super
SELECT test.is((SELECT for_whom::text || '/' || age_group::text FROM lfh.aac_screening_request WHERE id = test.q(:k2)), 'family_member/teen',
               'a grandparent asks for a "family member"; 15 years is a teen (setting, default 13)');
:as_coordinator
SELECT test.is(lfh.refuse_link_request(test.lk2(:k2), 1, 'other')::text, 'done', 'the office doesn''t approve the child request');
SELECT test.is(lfh.close_screening_request(test.q(:k2), 1, 'family_asked')::text, 'done', 'then closes the screening request');
:as_super
SELECT test.is(test.qmails(test.q(:k2), 'screening_update'), 0::bigint, 'no email: the parent no longer sees that child');
:as_parent_a
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.aac_screening_request WHERE id = %L', test.q(:k2))), 0::bigint, '§16.86 default: the parent no longer sees the request');
SELECT test.is(lfh.withdraw_screening_request(test.q(:k2))::text, 'not_found', 'nor can they withdraw anything about it');

-- The portal form is for a child (O3), and age groups. Nobody can ask for a 'self' link any more (0037), so the row is a
-- fixture written by the superuser.
:as_super
SELECT test.lives(format($$SELECT test.ask(%L, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '40 years')::date, 'self', 'parent.a@example.invalid')$$, :k3),
                  'fixture: Parent A''s waiting link to themselves (relationship self)');
:as_parent_a
SELECT test.is(lfh.aac_may_ask(:k3), false, 'O3: no request for oneself in the portal');
SELECT test.throws(format($$SELECT test.send(%L)$$, :k3), 'LF043', 'and it is refused -> LF043');
-- A client of 18 or over never gets a request here (ADR 0052 Decision 3, §5.32), whatever the relationship.
SELECT test.lives(format($$SELECT test.ask(%L, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '18 years')::date, 'mother', 'parent.a@example.invalid')$$, :k4),
                  'Parent A adds a son or daughter who is 18 today (Manila)');
SELECT test.is(lfh.aac_may_ask(:k4), false, 'Decision 3: 18 today can''t get a request');
SELECT test.throws(format($$SELECT test.send(%L)$$, :k4), 'LF043', 'Decision 3: and it is refused -> LF043');
SELECT test.lives(format($$SELECT test.ask(%L, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '18 years' + interval '1 day')::date, 'mother', 'parent.a@example.invalid')$$, :k6),
                  'and one who is 18 tomorrow');
SELECT test.is(lfh.aac_may_ask(:k6), true, 'Decision 3: 18 tomorrow may still get one');
SELECT test.lives(format($$SELECT test.send(%L)$$, :k6), 'Decision 3: and it is sent');
:as_super
SELECT test.is((SELECT age_group::text FROM lfh.aac_screening_request WHERE id = test.q(:k6)), 'teen', '17 is a teen');
UPDATE lfh.client SET date_of_birth = date_of_birth - 1 WHERE id = :k6;      -- the birthday passes
:as_coordinator
SELECT test.is(lfh.mark_screening_contacted(test.q(:k6), 1)::text, 'done', 'an open request whose child turns 18 stays open and can be answered');
:as_parent_a
SELECT test.is(lfh.aac_may_ask(:k6), false, 'and no new one is offered');
SELECT test.is(lfh.withdraw_screening_request(test.q(:k6))::text, 'done', 'the parent can still withdraw it');
SELECT test.throws(format($$SELECT test.send(%L)$$, :k6), 'LF043', 'and can''t send another -> LF043');
:as_super
UPDATE lfh.clinic_setting SET aac_teen_from_age = 16;
:as_parent_a
SELECT test.lives(format($$SELECT test.ask(%L, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '15 years')::date, 'mother', 'parent.a@example.invalid')$$, :k5),
                  'with "teen" moved to 16 by the clinic');
SELECT test.lives(format($$SELECT test.send(%L)$$, :k5), 'a 15-year-old''s request');
:as_super
SELECT test.is((SELECT age_group::text FROM lfh.aac_screening_request WHERE id = test.q(:k5)), 'child', '§5.11: the age group follows the setting, not a constant');
SELECT test.throws($$UPDATE lfh.clinic_setting SET aac_teen_from_age = 18$$, '23514', 'the setting stays under 18 -> 23514');

-- ===== A live seat whose child link has ended can't book a request (Decision 14, LF044), even written directly
\set n1 '''00000000-0000-7000-8000-000000003631'''
\set n2 '''00000000-0000-7000-8000-000000003632'''
\set n3 '''00000000-0000-7000-8000-000000003633'''
\set n4 '''00000000-0000-7000-8000-000000003634'''
\set n5 '''00000000-0000-7000-8000-000000003635'''
\set n6 '''00000000-0000-7000-8000-000000003636'''
\set bp1 '''00000000-0000-7000-8000-000000003641'''
\set bp3 '''00000000-0000-7000-8000-000000003643'''
\set bp4 '''00000000-0000-7000-8000-000000003644'''
\set bp5 '''00000000-0000-7000-8000-000000003645'''
:as_super
CREATE FUNCTION test.linked(p_client uuid, p_parent text, p_ended boolean DEFAULT false) RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
  VALUES (p_client, 'Kid', 'Aac' || right(p_client::text, 4), ((now() AT TIME ZONE 'Asia/Manila')::date - interval '6 years')::date,
          test.uid('coordinator@example.invalid')) ON CONFLICT (id) DO NOTHING;
  INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at,
                                        revoked_by_user_id, revoked_at, revoke_reason)
  SELECT test.gid(p_parent), p_client, 'mother', CASE WHEN p_ended THEN 'revoked' ELSE 'confirmed' END::lfh.link_status, c.id, c.id, now(),
         CASE WHEN p_ended THEN c.id END, CASE WHEN p_ended THEN now() END,
         CASE WHEN p_ended THEN 'guardian_request'::lfh.link_revoke_reason END
  FROM lfh.app_user c WHERE c.id = test.uid('coordinator@example.invalid') $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO PUBLIC;
SET session_replication_role = replica;
SELECT test.linked(:n5, 'parent.b@example.invalid');
SET session_replication_role = origin;
:as_parent_b
SELECT test.lives(format($$SELECT test.send(%L)$$, :n5), 'Parent B asks for a linked child');
:as_coordinator
SELECT test.lives(format($$SELECT test.screening(%L, 9, 9, %L, test.gid('parent.b@example.invalid'))$$, :bp5, :n5), 'the office books that child''s screening');
:as_super
SET session_replication_role = replica;            -- the link ends and the seat stays (as when the office keeps the visit)
UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('coordinator@example.invalid'), revoked_at = now(),
       revoke_reason = 'guardian_request' WHERE client_id = :n5;
SET session_replication_role = origin;
SELECT test.is(lfh.screening_seat(:bp5, :n5, test.gid('parent.b@example.invalid')), 'confirmed', 'the seat is live');
:as_coordinator
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = %L WHERE id = %L$$, :bp5, test.q(:n5)),
                   'LF044', 'Decision 14: a live seat whose link has ended -> LF044');

-- ===== Erasure (§10.11, Decision 15): Parent A is erased. n1 and n2 are shared with Parent A2; n3 and n4 are A's only.
--   n1 booked, the seat moves to A2       n2 waiting          n3 booked, still to come (erasure cancels it)
--   n4 booked, its time has started       n6 shared, waiting, and A's link to it has already ended
--   n7 and n8 shared and booked, the seats move to A2; after the erasure n7 is cancelled and n8 is missed
\set n7 '''00000000-0000-7000-8000-000000003657'''
\set n8 '''00000000-0000-7000-8000-000000003658'''
\set bp7 '''00000000-0000-7000-8000-000000003667'''
\set bp8 '''00000000-0000-7000-8000-000000003668'''
:as_super
SET session_replication_role = replica;
SELECT test.linked(c, 'parent.a@example.invalid') FROM unnest(ARRAY[:n1, :n2, :n3, :n4, :n6, :n7, :n8]::uuid[]) c;
SELECT test.linked(c, 'parent.a2@example.invalid') FROM unnest(ARRAY[:n1, :n2, :n6, :n7, :n8]::uuid[]) c;
SET session_replication_role = origin;
:as_parent_a
SELECT test.lives(format($$SELECT test.send(c) FROM unnest(%L::uuid[]) c$$, ARRAY[:n1, :n2, :n3, :n4, :n6, :n7, :n8]), 'Parent A asks for seven children');
:as_coordinator
SELECT test.lives(format($$SELECT test.screening(%L, 9, 11, %L, test.gid('parent.a@example.invalid'))$$, :bp1, :n1), 'the office books n1');
SELECT test.lives(format($$SELECT test.screening(%L, 9, 13, %L, test.gid('parent.a@example.invalid'))$$, :bp3, :n3), 'and n3');
SELECT test.lives(format($$SELECT test.screening(%L, 9, 15, %L, test.gid('parent.a@example.invalid'))$$, :bp4, :n4), 'and n4');
SELECT test.is(lfh.schedule_screening(test.q(:n1), 1, :bp1)::text || lfh.schedule_screening(test.q(:n3), 1, :bp3)::text
               || lfh.schedule_screening(test.q(:n4), 1, :bp4)::text, 'donedonedone', 'their requests are booked');
SELECT test.lives(format($$SELECT test.screening(%L, 10, 11, %L, test.gid('parent.a@example.invalid'))$$, :bp7, :n7), 'and n7');
SELECT test.lives(format($$SELECT test.screening(%L, 10, 13, %L, test.gid('parent.a@example.invalid'))$$, :bp8, :n8), 'and n8');
SELECT test.is(lfh.schedule_screening(test.q(:n7), 1, :bp7)::text || lfh.schedule_screening(test.q(:n8), 1, :bp8)::text, 'donedone', 'their requests are booked too');
:as_super
SET session_replication_role = replica;
UPDATE lfh.appointment SET slot = tstzrange(now() - interval '10 minutes', now() + interval '35 minutes') WHERE id = :bp4;
UPDATE lfh.appointment_participant SET slot = tstzrange(now() - interval '10 minutes', now() + interval '35 minutes') WHERE appointment_id = :bp4;
UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('coordinator@example.invalid'), revoked_at = now(),
       revoke_reason = 'guardian_request' WHERE client_id = :n6 AND guardian_id = test.gid('parent.a@example.invalid');
SET session_replication_role = origin;
:as_parent_a2
SELECT test.is(lfh.aac_may_ask(:n2), false, 'before the erasure: Parent A2 can''t ask while Parent A''s request for n2 waits');
:as_super
CREATE TABLE test.aac_gone AS SELECT test.gid('parent.a@example.invalid') AS gid;
GRANT SELECT ON test.aac_gone TO PUBLIC;
CREATE TABLE test.aac_mails AS SELECT count(*) AS n FROM lfh.notification WHERE kind = 'screening_update';
INSERT INTO lfh.privacy_request (id, kind, guardian_id, received_at, identity_checked_by_user_id, status)
VALUES ('00000000-0000-7000-8000-000000003651', 'erasure', test.gid('parent.a@example.invalid'), now(), test.uid('admin.1@example.invalid'), 'in_progress');
:as_admin
SELECT test.is(lfh.anonymise_family(test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003651'), true, 'the erasure runs with booked and waiting requests');
:as_super
SELECT test.is(test.qs(test.q(:n2)), 'withdrawn', 'Decision 15: the erased guardian''s waiting request is withdrawn');
SELECT test.is(test.qs(test.q(:n6)), 'withdrawn', 'Decision 15: also one whose child link had already ended');
SELECT test.is(test.qs(test.q(:n3)), 'withdrawn', 'Decision 15: and one that waits again because the erasure cancelled its screening');
SELECT test.is(test.qs(test.q(:n1)) || '/' || test.qs(test.q(:n4)), 'scheduled/scheduled', 'booked requests stay with their appointment');
SELECT test.is((SELECT count(*) FROM lfh.aac_screening_request q, test.aac_gone g WHERE q.guardian_id = g.gid AND q.status IN ('submitted', 'under_review')),
               0::bigint, 'none of the erased guardian''s requests is left on the clinic''s list');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'screening_update'), (SELECT n FROM test.aac_mails), 'and no email is queued about them');
SELECT test.is((SELECT coalesce(note, '-') || '/' || home_languages::text FROM lfh.aac_screening_request WHERE id = test.q(:n3)), '-/{und}',
               'the answers about a child nobody else has are cleared, as before');
SELECT test.ok((SELECT p.guardian_id <> g.gid FROM lfh.appointment_participant p, test.aac_gone g WHERE p.appointment_id = :bp1), 'n1''s seat moved to the other parent');
:as_parent_a2
SELECT test.is(lfh.aac_may_ask(:n2), true, 'Decision 15: the other linked parent can now ask');
SELECT test.lives(format($$SELECT test.send(%L)$$, :n2), 'Decision 15: and the request is sent');
:as_super
SELECT test.ago(:bp1, 26), test.ago(:bp4, 24);
:as_therapist_2
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE appointment_id = %L$$, :bp1),
                  'after the erasure, shared child: the therapist marks the screening attended');
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE appointment_id = %L$$, :bp4),
                  'after the erasure, only child of that family: marked attended too');
:as_super
SELECT test.is(test.qs(test.q(:n1)) || '/' || test.qs(test.q(:n4)), 'completed/completed', 'and both requests are done');
-- Decision 15, extended: a booked request of an erased guardian ends as withdrawn when its screening is cancelled or missed.
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant p, test.aac_gone g WHERE p.appointment_id IN (:bp7, :bp8) AND p.guardian_id <> g.gid),
               2::bigint, 'n7''s and n8''s seats moved to the other parent');
SELECT test.is(test.qs(test.q(:n7)) || '/' || test.qs(test.q(:n8)), 'scheduled/scheduled', 'and their requests are still booked');
CREATE TABLE test.aac_gone_mails AS SELECT count(*) AS n FROM lfh.notification m, test.aac_gone g WHERE m.recipient_guardian_id = g.gid;
SET session_replication_role = replica;
UPDATE lfh.appointment SET slot = tstzrange(now() - interval '70 minutes', now() - interval '25 minutes') WHERE id = :bp8;
UPDATE lfh.appointment_participant SET slot = tstzrange(now() - interval '70 minutes', now() - interval '25 minutes') WHERE appointment_id = :bp8;
SET session_replication_role = origin;
:as_coordinator
SELECT test.lives(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'parent_request' WHERE id = %L$$, :bp7), '(a) the office cancels n7''s screening');
:as_therapist_2
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'no_show' WHERE appointment_id = %L$$, :bp8), '(b) the therapist records n8 as missed');
:as_super
SELECT test.is((SELECT q.status::text || '/' || (q.previous_appointment_id = :bp7) || '/' || (q.screening_appointment_id IS NULL)
                FROM lfh.aac_screening_request q WHERE q.id = test.q(:n7)), 'withdrawn/true/true',
               'Decision 15: (a) cancelled: the erased guardian''s request is withdrawn, the old appointment kept');
SELECT test.is((SELECT q.status::text || '/' || (q.previous_appointment_id = :bp8) || '/' || (q.screening_appointment_id IS NULL)
                FROM lfh.aac_screening_request q WHERE q.id = test.q(:n8)), 'withdrawn/true/true',
               'Decision 15: (b) missed: the same');
SELECT test.is((SELECT count(*) FROM lfh.notification m, test.aac_gone g WHERE m.recipient_guardian_id = g.gid), (SELECT n FROM test.aac_gone_mails),
               'nothing is queued for the erased guardian');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'screening_update'), (SELECT n FROM test.aac_mails), 'and no request email for anybody');
:as_parent_a2
SELECT test.is(lfh.aac_may_ask(:n7)::text || '/' || lfh.aac_may_ask(:n8)::text, 'true/true', 'Decision 15: the other parent can ask for both');
SELECT test.lives(format($$SELECT test.send(c) FROM unnest(%L::uuid[]) c$$, ARRAY[:n7, :n8]), 'Decision 15: and both requests are sent');
:as_super
-- "Goes back to waiting" needs a cancelled or missed seat: no seat at all is refused too, not let through as NULL.
SET session_replication_role = replica;
UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = '00000000-0000-7000-8000-000000003615' WHERE id = test.q(:n5);
SET session_replication_role = origin;
:as_coordinator
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'under_review', screening_appointment_id = NULL,
                                   previous_appointment_id = '00000000-0000-7000-8000-000000003615' WHERE id = %L$$, test.q(:n5)),
                   'LF018', 'a booked request whose appointment has no seat for the child doesn''t go back to waiting -> LF018');
