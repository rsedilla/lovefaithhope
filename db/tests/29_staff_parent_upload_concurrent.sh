#!/usr/bin/env bash
# One waiting proof per seat, whoever uploads (SKILL.md §5.24; ADR 0047 Decision 3; migration 0016): the
# coordinator adds the screenshot the family sent by Messenger at the same moment as the parent uploads one in
# the portal -> exactly one is kept, the other is refused (23505 on payment_one_waiting), and the seat stays
# pending (an upload never confirms, case 16). Run concurrently: the upload guard locks appointment -> seat,
# so the second upload waits for the first to commit.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
\ir _paid_dyad.psql
SQL

SEAT="(SELECT test.seat('00000000-0000-7000-8000-000000000a01', 'A1'))"
upload() {  # $1 tag, $2 actor macro, $3 uploader email, $4 payment id
  worker "$1" "$2" 1 "test.try_seq(ARRAY[
    format('INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES (%L, %L, %L, ''gcash'')',
           '$4', $SEAT, test.uid('$3')),
    format('INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES (%L, ''image/png'', %L)', '$4', test.png()),
    'SET CONSTRAINTS ALL IMMEDIATE'])"
}
define() {
  upload staff as_coordinator coordinator@example.invalid 00000000-0000-7000-8000-000000002921
  upload parent as_parent_a parent.a@example.invalid 00000000-0000-7000-8000-000000002922
}
run_workers 2 define
check "$(count_result ok)" 1 "staff and parent upload at the same moment -> exactly one kept"
check "$(count_result '23505:payment_one_waiting')" 1 "the other gets 23505 (one proof waiting per seat)"
check "$(sql -c "SELECT count(*) FROM lfh.payment WHERE participant_id = $SEAT")" 1 "the seat has exactly one payment row"
check "$(sql -c "SELECT count(*) FROM lfh.payment_proof i JOIN lfh.payment p ON p.id = i.payment_id WHERE p.participant_id = $SEAT")" 1 \
      "and exactly one image (the refused upload left none)"
check "$(sql -c "SELECT status FROM lfh.appointment_participant WHERE id = $SEAT")" "pending" "case 16: the seat is still pending"
