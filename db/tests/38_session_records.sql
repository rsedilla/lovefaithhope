-- Recording and correcting sessions (ADR 0053; SKILL.md §5.33, §5.5, §5.23, §4.20, §3.17; migrations 0029-0036),
-- straight against the database, bypassing the app. Cases 1, 5, 9, 13, 14 and 16 (database half). Synthetic only. IDs: ...38xx.
\ir _actors.psql

:as_super
-- A session that began p_hours_ago hours ago (negative = still to come), one hour long, booked by whoever is the actor.
CREATE FUNCTION test.session(p_appt uuid, p_hours_ago numeric, p_family text, p_guardian text, p_type text,
                             p_status text DEFAULT 'confirmed', p_therapist text DEFAULT 'therapist.1@example.invalid') RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
  VALUES (p_appt, test.btid(p_type), test.tid(p_therapist), 'face_to_face',
          test.room(CASE p_therapist WHEN 'therapist.1@example.invalid' THEN 'Room 1' ELSE 'Room 2' END),
          tstzrange(now() - p_hours_ago * interval '1 hour', now() - p_hours_ago * interval '1 hour' + interval '1 hour'), lfh.actor_id());
  INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
  VALUES (p_appt, test.cid(p_family), test.gid(p_guardian), p_status::lfh.participant_status, lfh.actor_id()) $$;
-- Moves a session into the past, as time would (tests only: no trigger runs).
CREATE FUNCTION test.ago(p_appt uuid, p_hours_ago numeric) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_slot tstzrange := tstzrange(now() - p_hours_ago * interval '1 hour', now() - p_hours_ago * interval '1 hour' + interval '1 hour');
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE lfh.appointment SET slot = v_slot WHERE id = p_appt;
  UPDATE lfh.appointment_participant SET slot = v_slot WHERE appointment_id = p_appt;
  SET LOCAL session_replication_role = origin;
END $$;
CREATE FUNCTION test.rec(p_appt uuid, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT format('UPDATE lfh.appointment_participant SET status = %L WHERE appointment_id = %L', p_status, p_appt) $$;
CREATE FUNCTION test.apst(p_appt uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT a.status::text || '/' || (SELECT string_agg(p.status::text, ',' ORDER BY p.created_at) FROM lfh.appointment_participant p WHERE p.appointment_id = a.id)
  FROM lfh.appointment a WHERE a.id = p_appt $$;
CREATE FUNCTION test.steps(p_family text, p_type text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FILTER (WHERE to_jsonb(d) ->> 'ended_at' IS NULL) || ' live/' || count(*) || ' rows'
  FROM lfh.client_step_done d WHERE d.client_id = test.cid(p_family) AND d.booking_type_id = test.btid(p_type) $$;
CREATE FUNCTION test.rq(p_family text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT q.id FROM lfh.aac_screening_request q WHERE q.client_id = test.cid(p_family) ORDER BY q.created_at DESC, q.id DESC LIMIT 1 $$;
CREATE FUNCTION test.rv(p_family text) RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$
  SELECT version FROM lfh.aac_screening_request WHERE id = test.rq(p_family) $$;
CREATE FUNCTION test.req(p_family text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT q.status::text || '/' || coalesce(right(q.screening_appointment_id::text, 4), '-') || '/' || coalesce(right(q.previous_appointment_id::text, 4), '-')
  FROM lfh.aac_screening_request q WHERE q.id = test.rq(p_family) $$;
CREATE FUNCTION test.mails(p_appt uuid, p_kind text, p_status text DEFAULT 'pending') RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM lfh.notification WHERE appointment_id = p_appt AND kind::text LIKE p_kind AND status::text = p_status AND channel = 'email' $$;
CREATE FUNCTION test.ask_aac(p_family text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages)
  VALUES (test.cid(p_family), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'either', '{en}') $$;
-- What lfh.record_effects() says, as 'step_done/step_stays/request_if_missed/request_if_attended'.
CREATE FUNCTION test.eff(p_appt uuid, p_family text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE 'SELECT step_done || ''/'' || step_stays || ''/'' || coalesce(request_if_missed::text, ''-'') || ''/'' || request_if_attended FROM lfh.record_effects($1)'
  INTO v USING test.seat(p_appt, p_family);
  RETURN v;
EXCEPTION WHEN undefined_function THEN RETURN 'no record_effects()';
END $$;
CREATE FUNCTION test.setmail(p_guardian uuid, p_email text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE 'SELECT lfh.set_contact_email($1, $2)' INTO v USING p_guardian, p_email;
  RETURN v;
EXCEPTION WHEN undefined_function THEN RETURN 'no set_contact_email()';
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO PUBLIC;
-- More children of Parent A, with a confirmed link and nothing done yet.
INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
SELECT 'Kid', f, current_date - 365 * 8, test.uid('coordinator@example.invalid') FROM unnest(ARRAY['R1', 'R2', 'R3', 'R5']) f;
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
SELECT test.gid('parent.a@example.invalid'), test.cid(f), 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now()
FROM unnest(ARRAY['R1', 'R2', 'R3', 'R5']) f;
\set s1  '''00000000-0000-7000-8000-000000003801'''
\set s2  '''00000000-0000-7000-8000-000000003802'''
\set s3  '''00000000-0000-7000-8000-000000003803'''
\set s4  '''00000000-0000-7000-8000-000000003804'''
\set s5  '''00000000-0000-7000-8000-000000003805'''
\set s6  '''00000000-0000-7000-8000-000000003806'''
\set s7  '''00000000-0000-7000-8000-000000003807'''
\set s8  '''00000000-0000-7000-8000-000000003808'''
\set s9  '''00000000-0000-7000-8000-000000003809'''
\set x1  '''00000000-0000-7000-8000-000000003811'''
\set x2  '''00000000-0000-7000-8000-000000003812'''
\set x3  '''00000000-0000-7000-8000-000000003813'''
\set x4  '''00000000-0000-7000-8000-000000003814'''
\set x5  '''00000000-0000-7000-8000-000000003815'''
\set gn  '''00000000-0000-7000-8000-000000003851'''
\set gm  '''00000000-0000-7000-8000-000000003852'''
\set gl  '''00000000-0000-7000-8000-000000003853'''

-- ===== Never before the start (§5.33), for every login
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -1, 'A1', 'parent.a@example.invalid', 'speech_therapy')$$, :s1), 'the office books A1 one hour from now');
SELECT test.lives(format($$SELECT test.session(%L, 0.5, 'B1', 'parent.b@example.invalid', 'speech_therapy', 'confirmed', 'therapist.2@example.invalid')$$, :s2), 'and B1 in a session that is on now');
SELECT test.throws(test.rec(:s1, 'attended'), 'LF045', 'the office records a session that hasn''t started -> LF045');
:as_therapist_1
SELECT test.throws(test.rec(:s1, 'no_show'), 'LF045', 'its therapist records "didn''t attend" before the start -> LF045');
:as_owner
SELECT test.throws(test.rec(:s1, 'attended'), 'LF045', 'the owner login too -> LF045');
:as_therapist_2
SELECT test.lives(test.rec(:s2, 'attended'), 'from the start time on, its therapist can record it');
:as_super
SELECT test.is((SELECT (recorded_by_user_id = test.uid('therapist.2@example.invalid')) || '/' || (recorded_at IS NOT NULL) FROM lfh.appointment_participant WHERE appointment_id = :s2),
               'true/true', 'the database keeps who recorded it and when');

-- ===== Who may record (cases 1, 5, 9)
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, 3, 'A1', 'parent.a@example.invalid', 'speech_therapy')$$, :s3), 'a past session of A1 with Therapist 1');
:as_therapist_2
SELECT test.is(test.affected(test.rec(:s3, 'attended')), 0::bigint, 'case 5: Therapist 2 records Therapist 1''s session -> 0 rows');
:as_parent_a
SELECT test.throws(test.rec(:s3, 'attended'), 'LF018', 'case 9: a parent records their own child''s session -> LF018');
:as_parent_b
SELECT test.is(test.affected(test.rec(:s3, 'attended')), 0::bigint, 'case 1: Parent B records Parent A''s -> 0 rows');
:as_therapist_1
SELECT test.throws(format($$UPDATE lfh.appointment_participant SET recorded_by_user_id = test.uid('admin.1@example.invalid') WHERE appointment_id = %L$$, :s3), '42501',
                   'case 9: nobody writes "recorded by" -> 42501');
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'no_show', session_number = 4 WHERE appointment_id = %L$$, :s3), 'Therapist 1 records it: didn''t attend, number 4');

-- ===== A recorded session is corrected, never undone, moved or cancelled, by anyone
:as_coordinator
SELECT test.throws(format($$UPDATE lfh.appointment_participant SET status = 'confirmed', session_number = NULL WHERE appointment_id = %L$$, :s3), 'LF046', 'the office sets a recorded seat back to booked -> LF046');
SELECT test.throws(format($$UPDATE lfh.appointment_participant SET status = 'cancelled', session_number = NULL WHERE appointment_id = %L$$, :s3), 'LF046', 'the office cancels a recorded seat -> LF046');
SELECT test.throws(format($$UPDATE lfh.appointment SET slot = test.slot(3, 9) WHERE id = %L$$, :s3), 'LF046', 'the office moves a recorded session -> LF046');
SELECT test.throws(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = %L$$, :s3), 'LF046', 'the office cancels a recorded session -> LF046');
SELECT test.throws(format($$UPDATE lfh.appointment SET room_id = test.room('Room 2') WHERE id = %L$$, :s3), 'LF046', 'the office changes its room -> LF046');
:as_owner
SELECT test.throws(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = %L$$, :s3), '42501|LF046', 'the owner login cancels it -> refused');
:as_super
SELECT test.throws(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = %L$$, :s3), 'LF046', 'even the superuser cancels it -> LF046');
SELECT test.throws(format($$UPDATE lfh.appointment SET therapist_id = test.tid('therapist.2@example.invalid') WHERE id = %L$$, :s3), 'LF046', 'or changes its therapist -> LF046');
:as_parent_a
SELECT test.throws(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'parent_request' WHERE id = %L$$, :s3), 'LF006|LF046', 'the parent cancels it -> refused');
:as_therapist_1
SELECT test.lives(format($$UPDATE lfh.appointment_participant SET status = 'attended', session_number = 5 WHERE appointment_id = %L$$, :s3), 'a wrong record is corrected');
:as_super
SELECT test.is(test.apst(:s3), 'confirmed/attended', 'the corrected record stands');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'appointment_participant' AND operation = 'UPDATE'
                AND old_row ->> 'status' = 'no_show' AND old_row ->> 'session_number' = '4' AND new_row ->> 'status' = 'attended'
                AND new_row ->> 'recorded_by_user_id' = test.uid('therapist.1@example.invalid')::text), 1::bigint, 'the change log keeps the old record, and who changed it');
-- A shared session: one recorded seat blocks the whole session.
UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = test.seat(test.dyad(), 'A1');
SELECT test.ago(test.dyad(), 50);
:as_therapist_1
SELECT test.lives($$UPDATE lfh.appointment_participant SET status = 'attended' WHERE id = test.seat(test.dyad(), 'A1')$$, 'the Dyad: A1''s seat is recorded');
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = test.dyad()$$, 'LF046', 'B1''s seat isn''t, and the session still can''t be cancelled -> LF046');

-- ===== Payment first (case 16): the seed's Initial Assessment needs a payment
SELECT test.lives(format($$SELECT test.session(%L, 6, 'R1', 'parent.a@example.invalid', 'initial_assessment', 'pending')$$, :s4), 'a past assessment of R1, still waiting for payment');
SELECT test.throws(test.rec(:s4, 'attended'), 'LF031', 'case 16: the office records an unpaid seat -> LF031');
SELECT test.throws(test.rec(:s4, 'no_show'), 'LF031', 'case 16: also as "didn''t attend" -> LF031');
:as_super
SELECT test.throws(test.rec(:s4, 'attended'), 'LF031', 'case 16: every login -> LF031');
UPDATE lfh.booking_type SET requires_payment = false WHERE code = 'initial_assessment';

-- ===== A session the clinic never confirmed (spec §9 item 8)
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, 8, 'R2', 'parent.a@example.invalid', 'initial_assessment', 'pending')$$, :s5), 'a past assessment of R2 the clinic never confirmed');
:as_super
SELECT test.is(test.apst(:s5) || ':' || test.mails(:s5, 'booking_received'), 'pending/pending:1', 'it still waits, with its "received" email not sent yet');
:as_coordinator
SELECT test.lives(test.rec(:s5, 'attended'), 'the office records it');
:as_super
SELECT test.is(test.apst(:s5), 'confirmed/attended', 'the appointment is confirmed with it');
SELECT test.is(test.mails(:s5, '%'), 0::bigint, 'no email is waiting: no late "confirmed", no reminder');
SELECT test.is(test.mails(:s5, 'booking_received', 'cancelled'), 1::bigint, 'the "received" email not sent yet is cancelled');
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, 10, 'R5', 'parent.a@example.invalid', 'initial_assessment', 'pending')$$, :s9), 'the same for R5');
SELECT test.lives(test.rec(:s9, 'no_show'), 'who didn''t attend');
:as_super
SELECT test.is(test.apst(:s9) || '/' || test.mails(:s9, '%'), 'confirmed/no_show/0', 'confirmed too, and no email');

-- ===== Undoing a step (§5.33, ADR 0053 Decisions 3 and 5)
SELECT test.is(test.steps('R2', 'initial_assessment'), '1 live/1 rows', 'attending completed R2''s assessment');
SELECT test.is(lfh.rule_prerequisite_done(test.cid('R2'), test.btid('speech_therapy')), true, 'so Speech Therapy''s first step is done');
:as_coordinator
SELECT test.is(test.eff(:s5, 'R2'), 'true/false/-/false', 'the effects say the step would go');
SELECT test.lives(test.rec(:s5, 'no_show'), 'corrected to "didn''t attend"');
:as_super
SELECT test.is(test.steps('R2', 'initial_assessment'), '0 live/1 rows', 'the step no longer counts, and its row is kept (§4.20)');
SELECT test.is(lfh.rule_prerequisite_done(test.cid('R2'), test.btid('speech_therapy')), false, 'the rule ignores an ended step');
SELECT test.is(test.mails(:s5, '%'), 0::bigint, 'a correction sends no email');
INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id) VALUES (test.cid('R2'), test.btid('speech_therapy'), 'after_initial_assessment', test.uid('admin.1@example.invalid'));
:as_coordinator
SELECT test.throws(format($$SELECT test.session(%L, -48, 'R2', 'parent.a@example.invalid', 'speech_therapy')$$, :s6), 'LF016', 'and Speech Therapy can''t be booked for R2 without an exception -> LF016');
SELECT test.lives(test.rec(:s5, 'attended'), 'corrected back to "attended"');
:as_super
SELECT test.is(test.steps('R2', 'initial_assessment'), '1 live/2 rows', 'the step is done again, in a new row');
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -48, 'R2', 'parent.a@example.invalid', 'speech_therapy', 'pending')$$, :s6), 'now Speech Therapy can be booked');
-- Another attended session supports it.
SELECT test.lives(format($$SELECT test.session(%L, 12, 'R2', 'parent.a@example.invalid', 'initial_assessment')$$, :s7), 'R2 had a second assessment');
SELECT test.lives(test.rec(:s7, 'attended'), 'attended too');
SELECT test.is(test.eff(:s5, 'R2'), 'true/true/-/false', 'the effects say the step would stay');
SELECT test.lives(test.rec(:s5, 'no_show'), 'the first is corrected to "didn''t attend"');
:as_super
SELECT test.is(test.steps('R2', 'initial_assessment'), '1 live/2 rows', 'the step stays: the other session supports it');
:as_coordinator
SELECT test.lives(test.rec(:s7, 'no_show'), 'the second is corrected too');
:as_super
SELECT test.is(test.steps('R2', 'initial_assessment'), '0 live/2 rows', 'now the step ends');
SELECT test.is(test.apst(:s6), 'pending/pending', 'the session booked meanwhile stays booked');
:as_coordinator
SELECT test.throws(test.rec(:s6, 'confirmed'), 'LF016', 'but it can''t be confirmed while the step is missing (CH-52) -> LF016');
-- Marked by hand: never undone.
SELECT test.lives(format($$SELECT test.session(%L, 14, 'A1', 'parent.a@example.invalid', 'initial_assessment')$$, :s8), 'A1''s assessment was marked by hand (seed); a session is added');
SELECT test.lives(test.rec(:s8, 'attended'), 'attended');
SELECT test.is(test.eff(:s8, 'A1'), 'true/true/-/false', 'the effects say the step would stay');
SELECT test.lives(test.rec(:s8, 'no_show'), 'and corrected');
:as_super
SELECT test.is(test.steps('A1', 'initial_assessment'), '1 live/1 rows', 'a step marked by hand stays');
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id, ended_at)
                     VALUES (test.cid('R3'), test.btid('initial_assessment'), 'marked_by_staff', lfh.actor_id(), now())$$, 'LF018', 'nobody writes an ended step -> LF018');
SELECT test.throws($$UPDATE lfh.client_step_done SET ended_at = now() WHERE client_id = test.cid('A1')$$, '42501', 'or ends one by hand -> 42501');
:as_therapist_2
SELECT test.is(test.eff(:s8, 'A1'), NULL, 'case 5: Therapist 2 asks for the effects of Therapist 1''s session -> nothing');
:as_parent_a
SELECT test.is(test.eff(:s8, 'A1'), NULL, 'a parent asks -> nothing');
SELECT test.throws(format('SELECT lfh.screening_after_missed(%L)', gen_random_uuid()), '42501', 'the helpers are internal');

-- ===== The AAC request follows the record, both ways (ADR 0053 Decision 6; AAC spec §11 item 9)
:as_parent_a
SELECT test.lives($$SELECT test.ask_aac('A1')$$, 'Parent A asks for an AAC screening for A1');
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -29, 'A1', 'parent.a@example.invalid', 'aac_screening', 'confirmed', 'therapist.2@example.invalid')$$, :x1), 'the office books it');
SELECT test.is(lfh.schedule_screening(test.rq('A1'), 1, :x1)::text, 'done', 'from the request');
:as_super
SELECT test.ago(:x1, 20);
:as_therapist_2
SELECT test.is(test.eff(:x1, 'A1'), 'false/false/-/true', 'the effects say the request would be done');
SELECT test.lives(test.rec(:x1, 'attended'), 'it was attended');
:as_super
SELECT test.is(test.req('A1'), 'completed/3811/-', 'the request is done');
:as_therapist_2
SELECT test.is(test.eff(:x1, 'A1'), 'true/false/under_review/false', 'the effects say it would wait again');
SELECT test.lives(test.rec(:x1, 'no_show'), 'corrected to "didn''t attend"');
:as_super
SELECT test.is(test.req('A1'), 'under_review/-/3811', 'done -> waiting, with the old screening kept');
SELECT test.is(test.steps('A1', 'aac_screening'), '0 live/1 rows', 'and the screening step is undone');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'screening_update'), 0::bigint, 'no request email');
:as_therapist_2
SELECT test.is(test.eff(:x1, 'A1'), 'false/false/-/true', 'the effects say attended would make it done');
SELECT test.lives(test.rec(:x1, 'attended'), 'corrected to "attended"');
:as_super
SELECT test.is(test.req('A1'), 'completed/3811/-', 'waiting -> done, with the links restored');
:as_parent_a
SELECT test.is(lfh.aac_may_ask(test.cid('A1')), false, 'a done request: the parent can''t ask again');
-- Booked again after the miss, then the first record is corrected.
:as_therapist_2
SELECT test.lives(test.rec(:x1, 'no_show'), 'missed after all');
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -30, 'A1', 'parent.a@example.invalid', 'aac_screening', 'confirmed', 'therapist.2@example.invalid')$$, :x2), 'the office books a new screening');
SELECT test.is(lfh.schedule_screening(test.rq('A1'), test.rv('A1'), :x2)::text, 'done', 'from the request');
:as_therapist_2
SELECT test.lives(test.rec(:x1, 'attended'), 'the first one was attended after all');
:as_super
SELECT test.is(test.req('A1') || '/' || test.apst(:x2), 'completed/3811/3812/confirmed/confirmed', 'done with the first; the new screening stays booked');
:as_therapist_2
SELECT test.is(test.eff(:x1, 'A1'), 'true/false/scheduled/false', 'the effects say it would be booked again');
SELECT test.lives(test.rec(:x1, 'no_show'), 'corrected once more');
:as_super
SELECT test.is(test.req('A1'), 'scheduled/3812/3811', 'the request is booked with the new screening again');
:as_therapist_2
SELECT test.lives(test.rec(:x1, 'attended'), 'and attended again');
:as_coordinator
SELECT test.lives(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = %L$$, :x2), 'the office cancels the screening it doesn''t need');
:as_super
SELECT test.is(test.req('A1'), 'completed/3811/3812', 'the request stays done');
:as_therapist_2
SELECT test.lives(test.rec(:x1, 'no_show'), 'and if the first was missed after all');
:as_super
SELECT test.is(test.req('A1'), 'under_review/-/3811', 'the request waits: the other one is cancelled');
-- Two misses, then the first is corrected: the open request was sent before it was booked.
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -31, 'A1', 'parent.a@example.invalid', 'aac_screening', 'confirmed', 'therapist.2@example.invalid')$$, :x3), 'booked a third time');
SELECT test.is(lfh.schedule_screening(test.rq('A1'), test.rv('A1'), :x3)::text, 'done', 'from the request');
:as_super
SELECT test.ago(:x3, 16);
:as_therapist_2
SELECT test.lives(test.rec(:x3, 'no_show'), 'missed again');
SELECT test.lives(test.rec(:x1, 'attended'), 'the first of the two was attended after all');
:as_super
SELECT test.is(test.req('A1'), 'completed/3811/-', 'the waiting request is done with it');
:as_therapist_2
SELECT test.lives(test.rec(:x3, 'attended'), 'and so was the second');
SELECT test.is(test.eff(:x1, 'A1'), 'true/true/completed/false', 'the effects say the request and the step would stay done');
SELECT test.lives(test.rec(:x1, 'no_show'), 'then the first wasn''t');
:as_super
SELECT test.is(test.req('A1'), 'completed/3813/3811', 'the request stays done with the other attended screening');
SELECT test.ok(test.steps('A1', 'aac_screening') LIKE '1 live/%', 'and so does the step');
:as_coordinator
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET status = 'under_review', previous_appointment_id = screening_appointment_id, screening_appointment_id = NULL WHERE id = %L$$, test.rq('A1')),
                   'LF018', 'the office can''t send a done request back while its screening stands as attended -> LF018');
SELECT test.throws(format($$UPDATE lfh.aac_screening_request SET screening_appointment_id = %L, previous_appointment_id = screening_appointment_id WHERE id = %L$$, :x1, test.rq('A1')),
                   'LF018', 'or swap its screening for a missed one -> LF018');
-- An erased guardian: the request doesn't wait for anybody (ADR 0052 Decision 15).
:as_super
UPDATE lfh.guardian SET anonymised_at = now() WHERE id = test.gid('parent.a@example.invalid');
:as_therapist_2
SELECT test.lives(test.rec(:x3, 'no_show'), 'the guardian was erased, and A1''s attended screening is corrected');
:as_super
SELECT test.is(test.req('A1'), 'withdrawn/-/3813', 'the request ends as withdrawn instead of waiting, the old screening kept');
:as_therapist_2
SELECT test.lives(test.rec(:x3, 'attended'), 'corrected back');
:as_super
SELECT test.is(test.req('A1'), 'withdrawn/-/3813', 'a withdrawn request stays withdrawn');
UPDATE lfh.guardian SET anonymised_at = NULL WHERE id = test.gid('parent.a@example.invalid');
-- A closed request doesn't move.
:as_parent_b
SELECT test.lives($$SELECT test.ask_aac('B1')$$, 'Parent B asks for B1');
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -32, 'B1', 'parent.b@example.invalid', 'aac_screening')$$, :x4), 'B1''s screening is booked');
SELECT test.is(lfh.schedule_screening(test.rq('B1'), 1, :x4)::text, 'done', 'from the request');
:as_super
SELECT test.ago(:x4, 24);
:as_therapist_1
SELECT test.lives(test.rec(:x4, 'no_show'), 'missed');
:as_coordinator
SELECT test.is(lfh.close_screening_request(test.rq('B1'), test.rv('B1'), 'family_asked')::text, 'done', 'and the office closes the request');
:as_therapist_1
SELECT test.is(test.eff(:x4, 'B1'), 'false/false/-/false', 'the effects say no request moves');
SELECT test.lives(test.rec(:x4, 'attended'), 'corrected to "attended"');
:as_super
SELECT test.is(test.req('B1') || ' ' || test.steps('B1', 'aac_screening'), 'declined/-/3814 1 live/1 rows', 'the closed request stays closed; the step counts');
-- Another request is open when the old one would wait again: one open request per child.
:as_parent_a
SELECT test.lives($$SELECT test.ask_aac('R3')$$, 'Parent A asks for R3');
:as_coordinator
SELECT test.lives(format($$SELECT test.session(%L, -33, 'R3', 'parent.a@example.invalid', 'aac_screening')$$, :x5), 'R3''s screening is booked');
SELECT test.is(lfh.schedule_screening(test.rq('R3'), 1, :x5)::text, 'done', 'from the request');
:as_super
SELECT test.ago(:x5, 28);
:as_therapist_1
SELECT test.lives(test.rec(:x5, 'attended'), 'attended');
:as_super
INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods, uses_aac_tool, preferred_mode, home_languages)
VALUES (test.cid('R3'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), 'my_child', 'child', '{speech}', false, 'either', '{en}');
:as_therapist_1
SELECT test.is(test.eff(:x5, 'R3'), 'true/false/withdrawn/false', 'the effects say the old request would end');
SELECT test.lives(test.rec(:x5, 'no_show'), 'corrected while R3 has another open request');
:as_super
SELECT test.is((SELECT string_agg(status::text, '/' ORDER BY created_at, id) FROM lfh.aac_screening_request WHERE client_id = test.cid('R3')), 'withdrawn/submitted',
               'the old one ends as withdrawn, and the open one is untouched');

-- ===== The email of a parent with no account (ADR 0025)
INSERT INTO lfh.guardian (id, full_name, contact_email, created_by_user_id)
VALUES (:gn, 'Parent N (synthetic)', 'old.n@example.invalid', test.uid('coordinator@example.invalid')),
       (:gm, 'Parent M (synthetic)', 'shared.m@example.invalid', test.uid('coordinator@example.invalid')),
       (:gl, 'Parent L (synthetic)', 'shared.m@example.invalid', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.email_delivery_issue (email, issue, first_seen_at, last_seen_at)
VALUES ('old.n@example.invalid', 'hard_bounce', now(), now()), ('shared.m@example.invalid', 'hard_bounce', now(), now());
:as_parent_a
SELECT test.is(test.setmail(:gn, 'new.n@example.invalid'), 'not_found', 'a parent changes a guardian''s email -> not_found');
:as_therapist_1
SELECT test.is(test.setmail(:gn, 'new.n@example.invalid'), 'not_found', 'a therapist too -> not_found');
:as_coordinator
SELECT test.is(test.setmail(gen_random_uuid(), 'new.n@example.invalid'), 'not_found', 'an unknown guardian -> not_found');
SELECT test.is(test.setmail(test.gid('parent.b@example.invalid'), 'new.n@example.invalid'), 'has_account', 'ADR 0025: a parent with an account -> has_account');
SELECT test.is(test.setmail(:gn, 'old.n@example.invalid'), 'same', 'the same address -> same');
SELECT test.throws(format($$SELECT lfh.set_contact_email(%L, 'New.N@example.invalid')$$, :gn), '23514', 'capitals are refused by the table (the API lowers them)');
SELECT test.is(test.setmail(:gn, 'new.n@example.invalid'), 'done', 'the office changes it');
SELECT test.is(test.setmail(:gm, 'new.m@example.invalid'), 'done', 'and one whose old address another family still uses');
:as_super
SELECT test.is((SELECT string_agg(email, ',' ORDER BY email) FROM lfh.email_delivery_issue WHERE email IN ('old.n@example.invalid', 'shared.m@example.invalid')), 'shared.m@example.invalid',
               'the old address leaves the undelivered list, unless another family still uses it');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'guardian' AND (coalesce(old_row::text, '') || coalesce(new_row::text, '')) LIKE '%example.invalid%'), 0::bigint, 'case 14: the change log holds no address');
SELECT test.ok(EXISTS (SELECT 1 FROM audit.change_log WHERE table_name = 'guardian' AND operation = 'UPDATE' AND 'contact_email' = ANY (changed_columns) AND actor_user_id = test.uid('coordinator@example.invalid')), 'but that the office changed it is there');

-- ===== Case 13: the other logins
:as_worker
SELECT test.throws($$SELECT recorded_by_user_id FROM lfh.appointment_participant$$, '42501', 'case 13: the worker doesn''t read who recorded a session');
SELECT test.throws($$SELECT * FROM lfh.record_effects(gen_random_uuid())$$, '42501', 'case 13: nor the effects');
:as_auth
SELECT test.throws($$SELECT lfh.set_contact_email(gen_random_uuid(), 'x@example.invalid')$$, '42501', 'case 13: lfh_auth can''t change a contact email');
