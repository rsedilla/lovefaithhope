#!/usr/bin/env bash
# AAC screening requests at the same moment (ADR 0052 O7, O8; design/aac-requests/spec.md AR-42, AR-73, AR-162,
# AR-163; migrations 0025-0026): two requests for the same child, closing against withdrawing, booking against
# closing, and the same booking from two tabs. Exactly one wins each time; the database decides. Every round runs
# concurrently: each worker keeps its write uncommitted for a second.
. "$(dirname "$0")/_concurrent.sh"

A=parent.a@example.invalid
answer() { echo "replace(($1)::text, 'done', 'ok')"; }
q() { sql -c "SELECT id FROM lfh.aac_screening_request WHERE client_id = test.cid('$1') ORDER BY created_at DESC, id DESC LIMIT 1"; }
st() { sql -c "SELECT status FROM lfh.aac_screening_request WHERE id = '$1'"; }
# A parent's request as the API sends it ($1 = family name of the child; run as that parent).
SEND="INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages)"
send_now() {  # $1 = actor macro, $2 = child
  sql -f - > /dev/null <<SQL
\\ir _actors.psql
:$1
$SEND VALUES (test.cid('$2'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'either', '{en}');
SQL
}
# One AAC Screening appointment with the child's seat, by the office, inside the worker's transaction.
book_sql() {  # $1 = appointment id, $2 = hour, $3 = request id
  echo "test.try_seq(ARRAY[
    \$\$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
       VALUES ('$1', test.btid('aac_screening'), test.tid('therapist.2@example.invalid'), 'face_to_face', test.room('Room 1'), test.slot(9, $2), lfh.actor_id())\$\$,
    \$\$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id)
       VALUES ('$1', test.cid('A1'), test.gid('$A'), 'confirmed', lfh.actor_id())\$\$,
    \$\$SELECT 1 / (lfh.schedule_screening('$3', 1, '$1') = 'done')::int\$\$])"
}

fresh() {  # test clone only: forget A1's requests (as postgres), then Parent A sends a new one
  sql -c "DELETE FROM lfh.aac_screening_request WHERE client_id = test.cid('A1')" > /dev/null
  send_now as_parent_a A1
}

# 1. Two requests for the same child at once: Parent A and Parent A2 (both A1's parents). O7.
round() {
  worker a  as_parent_a  1 "test.try_sql(\$\$$SEND VALUES (test.cid('A1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'either', '{en}')\$\$)"
  worker a2 as_parent_a2 1 "test.try_sql(\$\$$SEND VALUES (test.cid('A1'), lfh.actor_guardian_id(), lfh.actor_id(), '{pictures}', true, 'online', '{fil}')\$\$)"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result '23505:screening_one_open')" "1/1" "two requests for the same child at once: one is sent, the other hits screening_one_open (409 already_requested)"
check "$(sql -c "SELECT count(*) FROM lfh.aac_screening_request WHERE client_id = test.cid('A1')")" 1 "A1 has one open request"
fresh
R1=$(q A1)

# 2. Closing and withdrawing at once. O8, AR-73, AR-162.
round() {
  worker close    as_coordinator 1 "$(answer "lfh.close_screening_request('$R1', 1, 'other')")"
  worker withdraw as_parent_a    1 "$(answer "lfh.withdraw_screening_request('$R1')")"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result 'answered|withdrawn|not_found')" "1/1" "close and withdraw at once: one is done, the other hears why not"
case "$(st "$R1")" in declined|withdrawn) ok "the request ends in one state ($(st "$R1"))";; *) not_ok "the request ended as $(st "$R1")";; esac

# 3. Booking and closing at once (AR-163): a fresh request.
fresh
R2=$(q A1)
round() {
  worker book  as_coordinator 1 "$(book_sql 00000000-0000-7000-8000-000000003701 10 "$R2")"
  worker close as_admin       1 "$(answer "lfh.close_screening_request('$R2', 1, 'family_asked')")"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result 'answered|22012:-')" "1/1" "booking and closing at once: one wins, the other hears it was answered"
booked=$(sql -c "SELECT count(*) FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000003701'")
check "$(st "$R2")/$booked" "$([ "$(grep -h '^RESULT book' "$WORK/book.out" | awk '{print $3}')" = ok ] && echo scheduled/1 || echo declined/0)" \
      "the request and the appointment agree on who won (both or neither)"

# 4. The same booking from two tabs, for a fresh request: one appointment, one request link.
fresh
R3=$(q A1)
round() {
  worker tab1 as_coordinator 1 "$(book_sql 00000000-0000-7000-8000-000000003702 13 "$R3")"
  worker tab2 as_coordinator 1 "$(book_sql 00000000-0000-7000-8000-000000003703 15 "$R3")"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result '22012:-')" "1/1" "the same request booked from two tabs: one appointment is kept, the other rolled back"
check "$(sql -c "SELECT count(*) FROM lfh.appointment WHERE id IN ('00000000-0000-7000-8000-000000003702', '00000000-0000-7000-8000-000000003703')")" 1 \
      "only the winning appointment exists"
check "$(cat "$WORK"/*.out | grep -c '40P01')" 0 "no deadlock"
