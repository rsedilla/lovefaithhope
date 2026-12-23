-- The clinic answers a waiting booking (ADR 0056; SKILL.md §5.35, §5.18, §5.23, §5.33) and a parent takes back their
-- own waiting payment screenshot (ADR 0057; SKILL.md §5.29), straight against the database, bypassing the app: the
-- write that should fail must fail. No migration came with these two: the rules were already the database's, and this
-- file pins them. Cases 9, 10, 15 and 16 (database half). Synthetic only. IDs: ...45xx.
\ir _actors.psql
\ir _paid_dyad.psql

:as_super
-- A face-to-face Speech Therapy session of A1 with Therapist 1 that begins p_hours_ago hours ago (negative = still to
-- come), one hour long, its seat waiting for the clinic, as a parent's booking does (§5.16).
CREATE FUNCTION test.waiting(p_appt uuid, p_hours_ago numeric) RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, status, created_by_user_id)
  VALUES (p_appt, test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'),
          tstzrange(now() - p_hours_ago * interval '1 hour', now() - p_hours_ago * interval '1 hour' + interval '1 hour'), 'pending', lfh.actor_id());
  INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
  VALUES (p_appt, test.cid('A1'), test.gid('parent.a@example.invalid'), 'pending', lfh.actor_id()) $$;
CREATE FUNCTION test.st(p_appt uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT a.status::text || '/' || coalesce(a.cancellation_reason::text, '-') || '/' ||
         (SELECT string_agg(p.status::text, ',' ORDER BY p.created_at) FROM lfh.appointment_participant p WHERE p.appointment_id = a.id)
  FROM lfh.appointment a WHERE a.id = p_appt $$;
CREATE FUNCTION test.queued(p_appt uuid, p_kind text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM lfh.notification WHERE appointment_id = p_appt AND kind::text = p_kind AND channel = 'email' $$;
CREATE FUNCTION test.seat_sql(p_appt uuid, p_status text) RETURNS text LANGUAGE sql AS $$
  SELECT format('UPDATE lfh.appointment_participant SET status = %L WHERE appointment_id = %L', p_status, p_appt) $$;
CREATE FUNCTION test.cancel_sql(p_appt uuid, p_reason text) RETURNS text LANGUAGE sql AS $$
  SELECT format('UPDATE lfh.appointment SET status = ''cancelled'', cancellation_reason = %L WHERE id = %L', p_reason, p_appt) $$;
\set w1 '''00000000-0000-7000-8000-000000004501'''
\set w2 '''00000000-0000-7000-8000-000000004502'''
\set w3 '''00000000-0000-7000-8000-000000004503'''
\set w4 '''00000000-0000-7000-8000-000000004504'''

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Confirming a waiting booking: the office only.
-- ---------------------------------------------------------------------------------------------------------------
:as_coordinator
SELECT test.waiting(:w1, -100);
SELECT test.waiting(:w2, -130);
:as_super
SELECT test.is(test.st(:w1), 'pending/-/pending', 'setup: a booking that waits for the clinic and needs no payment');

:as_therapist_2
SELECT test.is(test.affected(test.seat_sql(:w1, 'confirmed')), 0::bigint, 'case 10: Therapist 2 confirms it -> no row reached');
:as_therapist_1
SELECT test.throws(test.seat_sql(:w1, 'confirmed'), 'LF018', 'case 10: Therapist 1 confirms a booking in the own calendar -> LF018 (attendance only)');
:as_parent_a
SELECT test.throws(test.seat_sql(:w1, 'confirmed'), 'LF018', 'case 9: Parent A confirms the own waiting booking -> LF018');
:as_parent_b
SELECT test.is(test.affected(test.seat_sql(:w1, 'confirmed')), 0::bigint, 'case 1: Parent B confirms Parent A''s booking -> no row reached');
:as_super
SELECT test.is(test.st(:w1), 'pending/-/pending', 'nothing changed');
SELECT test.is(test.queued(:w1, 'booking_confirmed'), 0::bigint, 'and no confirmation was queued');

:as_coordinator
SELECT test.is(test.affected(test.seat_sql(:w1, 'confirmed')), 1::bigint, 'the coordinator confirms it');
:as_super
SELECT test.is(test.st(:w1), 'confirmed/-/confirmed', 'the session is confirmed with its seat');
SELECT test.is(test.queued(:w1, 'booking_confirmed'), 1::bigint, 'case 12: one confirmation email for the one recipient');
:as_admin
SELECT test.is(test.affected(test.seat_sql(:w1, 'confirmed')), 1::bigint, 'saying "confirmed" again changes no status');
:as_super
SELECT test.is(test.queued(:w1, 'booking_confirmed'), 1::bigint, 'case 12: and queues nothing more');

-- Cases 9, 16: a seat that needs payment is never confirmed by an answer, with or without an override (§5.18).
:as_coordinator
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'case 16: the coordinator confirms a seat that needs payment -> LF031');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed', override_rules = '{age,prerequisite,eligibility}',
                       rule_override_reason = 'clinic_decision' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'cases 9, 16 / §5.18: with override_rules and a reason -> still LF031');
:as_admin
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = current_setting('test.seat_a')::uuid$$,
                   'LF031', 'case 16: the admin confirms it -> LF031');

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Declining: the session is cancelled as clinic_declined, by the office.
-- ---------------------------------------------------------------------------------------------------------------
:as_parent_a
SELECT test.throws(test.cancel_sql(:w2, 'clinic_declined'), 'LF018', 'case 9: Parent A cancels the own booking "as the clinic" -> LF018 (a parent''s reason is parent_request)');
:as_therapist_2
SELECT test.is(test.affected(test.cancel_sql(:w2, 'clinic_declined')), 0::bigint, 'case 5: Therapist 2 declines it -> no row reached');
:as_super
SELECT test.is(test.st(:w2), 'pending/-/pending', 'nothing changed');
:as_coordinator
SELECT test.is(test.affected(test.cancel_sql(:w2, 'clinic_declined')), 1::bigint, 'the coordinator declines it');
:as_super
SELECT test.is(test.st(:w2), 'cancelled/clinic_declined/cancelled', 'cancelled with its seat, reason clinic_declined');
SELECT test.is(test.queued(:w2, 'appointment_cancelled'), 1::bigint, 'one cancellation email for the one recipient');
SELECT test.is(test.queued(:w2, 'booking_confirmed'), 0::bigint, 'and never a confirmation');
:as_coordinator
SELECT test.throws(format('UPDATE lfh.appointment_participant SET status = ''confirmed'', cancelled_at = NULL WHERE appointment_id = %L', :w2),
                   'LF018', 'a declined booking can''t be confirmed afterwards -> LF018 (the session is closed)');

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Nobody answered before its time (§5.35 with §5.33): it can be recorded, or cancelled.
-- ---------------------------------------------------------------------------------------------------------------
:as_coordinator
SELECT test.waiting(:w3, 5);
SELECT test.waiting(:w4, 8);
SELECT test.is(test.affected(test.seat_sql(:w3, 'attended')), 1::bigint, '(a) an ended, never-confirmed session can be recorded as attended');
:as_super
SELECT test.is(test.st(:w3), 'confirmed/-/attended', '(a) recording confirms the session');
SELECT test.is(test.queued(:w3, 'booking_confirmed') + test.queued(:w3, 'seat_confirmed'), 0::bigint, '(a) and queues no confirmation email');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE appointment_id = :w3 AND status = 'pending' AND kind <> 'booking_received'), 0::bigint,
               '(a) nothing else waits to be sent because of the record');
:as_coordinator
SELECT test.is(test.affected(test.cancel_sql(:w4, 'other')), 1::bigint, '(b) an ended, never-confirmed session can be cancelled by the office');
:as_super
SELECT test.is(test.st(:w4), 'cancelled/other/cancelled', '(b) cancelled with its seat');
SELECT test.is(test.queued(:w4, 'appointment_cancelled'), 1::bigint, '(b) the family gets the cancellation email');

-- ---------------------------------------------------------------------------------------------------------------
-- 4. A parent takes back their own waiting screenshot, and nothing else (§5.29).
-- ---------------------------------------------------------------------------------------------------------------
\set own   '''00000000-0000-7000-8000-000000004511'''
\set staff '''00000000-0000-7000-8000-000000004512'''
\set paid  '''00000000-0000-7000-8000-000000004513'''
\set no    '''00000000-0000-7000-8000-000000004514'''
\set wd 'UPDATE lfh.payment SET status = ''withdrawn'', withdrawn_at = now() WHERE id = '
:as_parent_a
SELECT test.lives_seq(ARRAY[
  format($$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
           VALUES (%L, current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'TEST-4511')$$, :own),
  format($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES (%L, 'image/png', test.png())$$, :own),
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: Parent A sends a screenshot for the own seat; it waits');

:as_parent_b
SELECT test.is(test.affected(:'wd' || quote_literal(:own)), 0::bigint, 'case 15: Parent B removes Parent A''s screenshot in the shared session -> no row reached');
:as_therapist_1
SELECT test.is(test.affected(:'wd' || quote_literal(:own)), 0::bigint, 'case 15: Therapist 1 removes it -> no row reached');
:as_therapist_2
SELECT test.is(test.affected(:'wd' || quote_literal(:own)), 0::bigint, 'case 15: Therapist 2 removes it -> no row reached');
:as_super
SELECT test.is((SELECT status::text FROM lfh.payment WHERE id = :own), 'submitted', 'it still waits');

:as_parent_a
SELECT test.throws(format('UPDATE lfh.payment SET status = ''approved'' WHERE id = %L', :own), 'LF034', 'case 16: Parent A approves the own screenshot -> LF034');
SELECT test.throws(format('UPDATE lfh.payment SET status = ''rejected'' WHERE id = %L', :own), 'LF034', 'case 16: Parent A rejects it -> LF034');
SELECT test.throws(format('UPDATE lfh.payment SET status = ''withdrawn'', reviewed_at = now() WHERE id = %L', :own), '42501',
                   'case 16: Parent A withdraws and touches a review column -> 42501 (no column grant)');
:as_super
SELECT set_config('test.notes_before', (SELECT count(*)::text FROM lfh.notification), false);
:as_parent_a
SELECT test.is(test.affected(:'wd' || quote_literal(:own)), 1::bigint, 'Parent A removes the own waiting screenshot');
:as_super
SELECT test.is((SELECT status::text FROM lfh.payment WHERE id = :own), 'withdrawn', 'it is withdrawn');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid), 'pending',
               'case 16: removing neither confirms nor cancels the seat');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_b')::uuid), 'pending',
               'case 16: nor the other seat of the shared session');
SELECT test.is((SELECT count(*)::text FROM lfh.notification), current_setting('test.notes_before'), 'ADR 0057: nobody is emailed or notified');
SELECT test.is((SELECT count(*) FROM lfh.payment_proof WHERE payment_id = :own AND image IS NOT NULL), 1::bigint, '§16.91: the picture is kept as before');
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.table_name = 'payment' AND c.row_id = :own
                  AND (to_jsonb(c)::text LIKE '%TEST-4511%' OR to_jsonb(c)::text LIKE '%image/png%')), 0::bigint,
               'case 14: the change log holds no reference number or picture for it');
:as_parent_a
SELECT test.throws(:'wd' || quote_literal(:own), 'LF034', 'a removed screenshot is final -> LF034');
SELECT test.throws(format('UPDATE lfh.payment SET status = ''submitted'', withdrawn_at = NULL WHERE id = %L', :own), 'LF034', 'and can''t be put back -> LF034');

-- One the clinic added to Parent A's own seat (ADR 0047): never the parent's to remove.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  format($$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
           VALUES (%L, current_setting('test.seat_a')::uuid, test.uid('coordinator@example.invalid'), 'gcash')$$, :staff),
  format($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES (%L, 'image/png', test.png())$$, :staff),
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: the coordinator adds a screenshot to seat A1');
:as_parent_a
SELECT test.is(test.affected(:'wd' || quote_literal(:staff)), 0::bigint, 'case 15: Parent A removes the clinic-added screenshot on the own seat -> no row reached');
:as_coordinator
SELECT test.is(test.affected(:'wd' || quote_literal(:staff)), 0::bigint, 'the office doesn''t withdraw for a family on this login: no row reached (it rejects instead)');
:as_super
SELECT test.is((SELECT status::text FROM lfh.payment WHERE id = :staff), 'submitted', 'the clinic-added one still waits');
:as_coordinator
SELECT test.is(lfh.reject_payment(:staff, 'unclear'), true, 'setup: it is not accepted');

-- A decided one: not accepted, then approved.
:as_parent_a
SELECT test.lives_seq(ARRAY[
  format($$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
           VALUES (%L, current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$, :paid),
  format($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES (%L, 'image/png', test.png())$$, :paid),
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: Parent A sends the third screenshot of the seat');
:as_coordinator
SELECT test.is(lfh.approve_payment(:paid), true, 'setup: the coordinator approves it');
:as_parent_a
SELECT test.throws(:'wd' || quote_literal(:paid), 'LF034', 'case 16: Parent A removes an approved screenshot -> LF034');
:as_super
SELECT test.is((SELECT status::text FROM lfh.payment WHERE id = :paid), 'approved', 'it stays approved');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid), 'confirmed', 'and the seat stays confirmed');

:as_parent_b
SELECT test.lives_seq(ARRAY[
  format($$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
           VALUES (%L, current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash')$$, :no),
  format($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES (%L, 'image/png', test.png())$$, :no),
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: Parent B sends a screenshot for the own seat');
:as_coordinator
SELECT test.is(lfh.reject_payment(:no, 'unclear'), true, 'setup: it is not accepted');
:as_parent_b
SELECT test.throws(:'wd' || quote_literal(:no), 'LF034', 'case 16: Parent B removes a not-accepted screenshot -> LF034');
:as_parent_a
SELECT test.is(test.affected(:'wd' || quote_literal(:no)), 0::bigint, 'case 15: and Parent A reaches no row of Parent B''s');
:as_super
SELECT test.is((SELECT status::text FROM lfh.payment WHERE id = :no), 'rejected', 'it stays not accepted');
