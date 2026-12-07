#!/usr/bin/env bash
# Case 7 (CLAUDE.md; SKILL.md §6.3, interim while §16.25 is open): the same child cannot be booked into two
# overlapping appointments, also when the two requests arrive at the same moment (23P01 on
# participant_client_no_overlap). Run concurrently. The refused side must always get 23P01, never 40P01
# (deadlock): the client write key (DM 3.1, 0005 participant_lock_keys) queues clashing writers first.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
:as_owner
UPDATE lfh.booking_type SET rules_approved_by_user_id = test.uid('admin.1@example.invalid'), rules_approved_at = now()
WHERE code = 'initial_assessment';
-- Two speech therapy appointments (Therapist 1 and 2) that overlap by 30 minutes, for the staff variant.
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000002101', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(4, 14), test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000002102', test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online',
   tstzrange(lower(test.slot(4, 14)) + interval '30 minutes', upper(test.slot(4, 14)) + interval '30 minutes'), test.uid('coordinator@example.invalid')),
  -- For 7c: A1 holds a seat with Therapist 1 and one with Therapist 2, at different times.
  ('00000000-0000-7000-8000-000000002121', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(5, 9),  test.uid('coordinator@example.invalid')),
  ('00000000-0000-7000-8000-000000002122', test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), 'online', test.slot(5, 11), test.uid('coordinator@example.invalid'));
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id) VALUES
  ('00000000-0000-7000-8000-000000002121', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy')),
  ('00000000-0000-7000-8000-000000002122', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'));
SQL

# 7a. A1's two guardians (Parent A and Parent A2) each request an Initial Assessment for A1, with different
#     therapists, overlapping times, at the same moment.
book() {  # $1 tag, $2 actor, $3 parent email, $4 therapist email, $5 start offset minutes, $6 appointment id
  worker "$1" "$2" 1 "test.try_seq(ARRAY[
    format('INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES (%L, %L, %L, ''online'', %L, %L)',
           '$6', test.btid('initial_assessment'), test.tid('$4'),
           tstzrange(lower(test.slot(3, 11)) + interval '$5 minutes', upper(test.slot(3, 11)) + interval '$5 minutes'), test.uid('$3')),
    format('INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id) VALUES (%L, %L, %L, %L, %L)',
           '$6', test.cid('A1'), test.gid('$3'), test.uid('$3'), test.consent('A1', 'initial_assessment')),
    'SET CONSTRAINTS ALL IMMEDIATE'])"
}
define_7a() {
  book guardian_a  as_parent_a  parent.a@example.invalid  therapist.1@example.invalid 0  00000000-0000-7000-8000-000000002111
  book guardian_a2 as_parent_a2 parent.a2@example.invalid therapist.2@example.invalid 30 00000000-0000-7000-8000-000000002112
}
run_workers 2 define_7a
check "$(count_result ok)" 1 "case 7: A1's two guardians book overlapping sessions at the same moment -> exactly one succeeds"
check "$(count_result '23P01:participant_client_no_overlap')" 1 "case 7: the other gets 23P01 participant_client_no_overlap"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE client_id = test.cid('A1') AND slot && tstzrange(lower(test.slot(3, 11)), upper(test.slot(3, 11)) + interval '30 minutes') AND status <> 'cancelled'")" 1 \
      "case 7: A1 holds one live seat in that time"

# 7b. Staff variant: the coordinator adds A1 to two existing overlapping appointments at the same moment.
rm -f "$WORK"/*.out
seat() {  # $1 tag, $2 appointment id
  worker "$1" as_coordinator 1 "test.try_sql(format('INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id) VALUES (%L, %L, %L, %L, %L)',
           '$2', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy')))"
}
define_7b() { seat s1 00000000-0000-7000-8000-000000002101; seat s2 00000000-0000-7000-8000-000000002102; }
run_workers 2 define_7b
check "$(count_result ok)" 1 "case 7: coordinator seats A1 in two overlapping appointments at once -> exactly one succeeds"
check "$(count_result '23P01:participant_client_no_overlap')" 1 "case 7: the other gets 23P01 participant_client_no_overlap"

# 7c. Reschedule: the coordinator moves both of A1's appointments (different therapists) onto overlapping times at
#     the same moment. The slot copy moves to the seats inside each UPDATE (appointment_sync).
rm -f "$WORK"/*.out
move() {  # $1 tag, $2 appointment id, $3 start offset in minutes
  worker "$1" as_coordinator 1 "test.try_sql(format('UPDATE lfh.appointment SET slot = %L WHERE id = %L',
           tstzrange(lower(test.slot(5, 14)) + interval '$3 minutes', upper(test.slot(5, 14)) + interval '$3 minutes'), '$2'))"
}
define_7c() { move m1 00000000-0000-7000-8000-000000002121 0; move m2 00000000-0000-7000-8000-000000002122 30; }
run_workers 2 define_7c
check "$(count_result ok)" 1 "case 7: two reschedules that would overlap A1's seats at once -> exactly one succeeds"
check "$(count_result '23P01:participant_client_no_overlap')" 1 "case 7: the other gets 23P01 participant_client_no_overlap (never 40P01)"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE client_id = test.cid('A1') AND slot && tstzrange(lower(test.slot(5, 14)), upper(test.slot(5, 14)) + interval '30 minutes') AND status <> 'cancelled'")" 1       "case 7: A1 holds one live seat in the new time"
