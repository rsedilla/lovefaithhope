-- Case 3 (SKILL.md §7.4): the edges of the join window, to the microsecond, straight against the database.
-- now() stands still inside a transaction, so each check moves the session to an exact distance from now() and asks
-- in the same transaction: open from "start - join_window_before" (included) until the end (not included).
-- This file passes at any hour of the day. Synthetic data only.
\ir _actors.psql

-- Moves the session, as the superuser, to start at now() + :starts for an hour; then asks as Parent A.
\set edge 'BEGIN; RESET SESSION AUTHORIZATION; SELECT test.no_actor(); UPDATE lfh.appointment SET slot = tstzrange(now() + :starts, now() + :starts + interval ''1 hour'') WHERE id = ''00000000-0000-7000-8000-000000003301''; SET SESSION AUTHORIZATION lfh_app; SELECT test.actor(''parent.a@example.invalid''); SELECT test.is(lfh.join_link(''00000000-0000-7000-8000-000000003301'') IS NOT NULL, :gets, :label); COMMIT;'

:as_owner
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000003301', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online',
        tstzrange(now() + interval '5 minutes', now() + interval '65 minutes'), test.uid('coordinator@example.invalid'));
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
VALUES ('00000000-0000-7000-8000-000000003301', test.cid('A1'), test.gid('parent.a@example.invalid'),
        test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'));
UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = '00000000-0000-7000-8000-000000003301';

-- The window as the clinic set it (seed), then the same edges after the setting changed (§5.11).
\set starts '(SELECT join_window_before FROM lfh.clinic_setting) + interval ''1 microsecond'''
\set gets false
\set label '''case 3: a microsecond before the window opens -> no link'''
:edge
\set starts '(SELECT join_window_before FROM lfh.clinic_setting)'
\set gets true
\set label '''case 3: exactly when the window opens -> link'''
:edge
\set starts 'interval ''0'''
\set gets true
\set label '''case 3: exactly at the start -> link'''
:edge
\set starts 'interval ''-1 hour'' + interval ''1 microsecond'''
\set gets true
\set label '''case 3: a microsecond before the end -> link'''
:edge
\set starts 'interval ''-1 hour'''
\set gets false
\set label '''case 3: exactly at the end -> no link'''
:edge

:as_super
UPDATE lfh.clinic_setting SET join_window_before = interval '0';
\set starts 'interval ''1 microsecond'''
\set gets false
\set label '''case 3: window 0, a microsecond before the start -> no link'''
:edge
\set starts 'interval ''0'''
\set gets true
\set label '''case 3: window 0, at the start -> link'''
:edge

-- Recorded while the session runs (0036): either answer keeps the link until the end, and only the family's own. A recorded
-- session can't move (LF046), so the test sets its time and status past the triggers. Nothing here is kept.
:as_super
CREATE FUNCTION test.runs(p_start interval, p_status text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_slot tstzrange := tstzrange(now() + p_start, now() + p_start + interval '1 hour');
BEGIN
  UPDATE lfh.clinic_setting SET join_window_before = interval '15 minutes';
  SET LOCAL session_replication_role = replica;
  UPDATE lfh.appointment SET slot = v_slot WHERE id = '00000000-0000-7000-8000-000000003301';
  UPDATE lfh.appointment_participant
  SET slot = v_slot, status = p_status::lfh.participant_status, cancelled_at = CASE WHEN p_status = 'cancelled' THEN now() END
  WHERE appointment_id = '00000000-0000-7000-8000-000000003301';
  SET LOCAL session_replication_role = origin;
END $$;
\set seat 'BEGIN; RESET SESSION AUTHORIZATION; SELECT test.no_actor(); SELECT test.runs(:starts, :status); SET SESSION AUTHORIZATION lfh_app; SELECT test.actor(:family); SELECT test.is(lfh.join_link(''00000000-0000-7000-8000-000000003301'') IS NOT NULL, :gets, :label); ROLLBACK;'

\set status '''attended'''
\set family '''parent.a@example.invalid'''
\set starts '''-30 minutes'''
\set gets true
\set label '''case 3: recorded "attended" while it runs -> still the link'''
:seat
\set starts '''-1 hour 1 microsecond'''
\set label '''case 3: recorded "attended", a microsecond before the end -> link'''
:seat
\set starts '''-1 hour'''
\set gets false
\set label '''case 3: recorded "attended", at the end -> no link'''
:seat
\set status '''no_show'''
\set label '''case 3: recorded "didn''''t attend", at the end -> no link'''
:seat
\set starts '''-1 hour 1 microsecond'''
\set gets true
\set label '''case 3: recorded "didn''''t attend", a microsecond before the end -> link'''
:seat
\set starts '''-30 minutes'''
\set label '''case 3: recorded "didn''''t attend" while it runs -> still the link'''
:seat
\set gets false
\set starts '''-30 minutes'''
\set family '''parent.b@example.invalid'''
\set label '''case 3: another family, while it runs and is recorded -> no link'''
:seat
\set family '''parent.a@example.invalid'''
\set status '''cancelled'''
\set label '''case 3: a cancelled seat while it runs -> no link'''
:seat

:as_super
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE action = 'join_link' AND appointment_id = '00000000-0000-7000-8000-000000003301'),
               7::bigint, 'every one of the 7 calls wrote its access-log row (§7.5)');
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE action = 'join_link' AND appointment_id = '00000000-0000-7000-8000-000000003301'
                AND outcome = 'denied'), 3::bigint, 'the 3 refused ones as denied');
