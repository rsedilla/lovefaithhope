#!/usr/bin/env bash
# Recording a session at the same moment as something else (ADR 0053; SKILL.md §5.33; migration 0036): against a move,
# against a cancellation, and two corrections of one child's two assessments. Every round runs concurrently: each worker
# keeps its write uncommitted for a second.
. "$(dirname "$0")/_concurrent.sh"

sql -f - > /dev/null <<'SQL'
UPDATE lfh.booking_type SET requires_payment = false WHERE code = 'initial_assessment';
CREATE FUNCTION test.session(p_appt uuid, p_hours_ago numeric, p_type text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
  VALUES (p_appt, test.btid(p_type), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'),
          tstzrange(now() - p_hours_ago * interval '1 hour', now() - p_hours_ago * interval '1 hour' + interval '1 hour'), test.uid('coordinator@example.invalid'));
  INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
  VALUES (p_appt, test.cid('A1'), test.gid('parent.a@example.invalid'), 'confirmed', test.uid('coordinator@example.invalid')) $$;
-- This clone only: A1's assessment was marked by hand in the seed; here sessions complete it.
DELETE FROM lfh.client_step_done WHERE client_id = test.cid('A1');
SELECT test.session('00000000-0000-7000-8000-000000003901', 3, 'initial_assessment');
SELECT test.session('00000000-0000-7000-8000-000000003902', 5, 'initial_assessment');
SELECT test.session('00000000-0000-7000-8000-000000003903', 7, 'initial_assessment');
SELECT test.session('00000000-0000-7000-8000-000000003904', 9, 'initial_assessment');
SQL
S=00000000-0000-7000-8000-00000000390
# As the API writes a record: the appointment row first, then the seat.
rec() { echo "test.try_seq(ARRAY[\$\$SELECT 1 FROM lfh.appointment WHERE id = '$S$1' FOR UPDATE\$\$, \$\$UPDATE lfh.appointment_participant SET status = '$2' WHERE appointment_id = '$S$1'\$\$])"; }
state() { sql -c "SELECT a.status || '/' || p.status || '/' || (lower(a.slot) > now()) FROM lfh.appointment a JOIN lfh.appointment_participant p ON p.appointment_id = a.id WHERE a.id = '$S$1'"; }
clear_out() { rm -f "${WORK:?}"/*.out; }

# 1. Recording and moving.
round() {
  worker rec  as_therapist_1 1 "$(rec 1 no_show)"
  worker move as_coordinator 1 "test.try_sql(\$\$UPDATE lfh.appointment SET slot = test.slot(3, 9) WHERE id = '${S}1'\$\$)"
}
clear_out
run_workers 2 round
check "$(count_result ok)/$(count_result 'LF045:-|LF046:-')" "1/1" "record and move at once: one wins; the other hears LF045 (moved to a later time) or LF046 (recorded)"
case "$(state 1)" in confirmed/no_show/false|confirmed/confirmed/true) ok "the session is recorded at its old time, or moved and not recorded ($(state 1))";; *) not_ok "the session ended as $(state 1)";; esac

# 2. Recording and cancelling.
round() {
  worker rec    as_therapist_1 1 "$(rec 2 no_show)"
  worker cancel as_coordinator 1 "test.try_sql(\$\$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = '${S}2'\$\$)"
}
clear_out
run_workers 2 round
check "$(count_result ok)/$(count_result 'LF018:-|LF046:-')" "1/1" "record and cancel at once: one wins; the other is refused"
case "$(state 2)" in confirmed/no_show/false|cancelled/cancelled/false) ok "never an attended or missed seat on a cancelled session ($(state 2))";; *) not_ok "the session ended as $(state 2)";; esac

# 3. Two attended assessments of one child, both corrected at once: each alone would keep the step because of the other.
STEP="SELECT count(*) FILTER (WHERE to_jsonb(d) ->> 'ended_at' IS NULL) || '/' || count(*) FROM lfh.client_step_done d WHERE d.client_id = test.cid('A1') AND d.booking_type_id = test.btid('initial_assessment')"
sql -c "UPDATE lfh.appointment_participant SET status = 'attended' WHERE appointment_id IN ('${S}3', '${S}4')" > /dev/null
check "$(sql -c "$STEP")" "1/1" "before: one step in force, supported by two sessions"
round() {
  worker one as_coordinator 1 "$(rec 3 no_show)"
  worker two as_admin       1 "$(rec 4 no_show)"
}
clear_out
run_workers 2 round
check "$(count_result ok)" 2 "both corrections are saved"
check "$(sql -c "$STEP")" "0/1" "and the step no longer counts: the second correction saw the first"

# 4. And both back to attended at once: one step in force, not two.
round() {
  worker one as_coordinator 1 "$(rec 3 attended)"
  worker two as_admin       1 "$(rec 4 attended)"
}
clear_out
run_workers 2 round
check "$(count_result ok)/$(sql -c "$STEP")" "2/1/2" "both corrected back at once: saved, and one step is in force"
check "$(cat "$WORK"/*.out | grep -c '40P01')" 0 "no deadlock"
