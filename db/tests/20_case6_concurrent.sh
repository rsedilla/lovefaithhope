#!/usr/bin/env bash
# Case 6 (CLAUDE.md; SKILL.md §6.1-6.3, §6.15): two bookings for the same therapist and time sent at the same
# moment -> exactly one succeeds, the other is refused by the database (23P01 on appointment_therapist_no_overlap,
# which the API maps to 409 slot_taken). Run concurrently; also the room rule and two reschedules at once.
# The refused side must always get 23P01, never 40P01 (deadlock): the booking write keys (DM 3.1, 0005
# appointment_lock_keys) queue clashing writers before their exclusion check.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
:as_owner
UPDATE lfh.booking_type SET rules_approved_by_user_id = test.uid('admin.1@example.invalid'), rules_approved_at = now()
WHERE code = 'initial_assessment';
SQL

# 6a. Parent A (child A1) and Parent B (child B1) request an Initial Assessment with Therapist 2, same slot.
book() {  # $1 tag, $2 actor, $3 parent email, $4 child, $5 appointment id
  worker "$1" "$2" 1 "test.try_seq(ARRAY[
    format('INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES (%L, %L, %L, ''online'', %L, %L)',
           '$5', test.btid('initial_assessment'), test.tid('therapist.2@example.invalid'), test.slot(3, 9), test.uid('$3')),
    format('INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id) VALUES (%L, %L, %L, %L, %L)',
           '$5', test.cid('$4'), test.gid('$3'), test.uid('$3'), test.consent('$4', 'initial_assessment')),
    'SET CONSTRAINTS ALL IMMEDIATE'])"
}
define_6a() {
  book parent_a as_parent_a parent.a@example.invalid A1 00000000-0000-7000-8000-000000002001
  book parent_b as_parent_b parent.b@example.invalid B1 00000000-0000-7000-8000-000000002002
}
run_workers 2 define_6a
check "$(count_result ok)" 1 "case 6: two parents book Therapist 2 at the same moment -> exactly one succeeds"
check "$(count_result '23P01:appointment_therapist_no_overlap')" 1 "case 6: the other gets 23P01 appointment_therapist_no_overlap (API: 409 slot_taken)"
check "$(sql -c "SELECT count(*) FROM lfh.appointment WHERE therapist_id = test.tid('therapist.2@example.invalid') AND slot && test.slot(3, 9) AND status <> 'cancelled'")" 1 \
      "case 6: one live appointment for Therapist 2 in that slot"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant s JOIN lfh.appointment a ON a.id = s.appointment_id WHERE a.slot && test.slot(3, 9)")" 1 \
      "case 6: the refused booking left no seat behind"

# 6b. Four coordinator requests for Therapist 1, same overlapping hour (different start minutes).
rm -f "$WORK"/*.out
coord() {  # $1 tag, $2 start offset in minutes
  worker "$1" as_coordinator 1 "test.try_sql(format('INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES (%L, %L, ''online'', %L, %L)',
           test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'),
           tstzrange(lower(test.slot(3, 13)) + interval '$2 minutes', lower(test.slot(3, 13)) + interval '$2 minutes' + interval '1 hour'),
           test.uid('coordinator@example.invalid')))"
}
define_6b() { coord c1 0; coord c2 15; coord c3 30; coord c4 45; }
run_workers 4 define_6b
check "$(count_result ok)" 1 "case 6: four overlapping requests for Therapist 1 at once -> exactly one succeeds"
check "$(count_result '23P01:appointment_therapist_no_overlap')" 3 "case 6: the other three get 23P01 appointment_therapist_no_overlap"

# 6c. Room: Therapist 1 and Therapist 2, face to face in Room 1 at the same time.
rm -f "$WORK"/*.out
room() {  # $1 tag, $2 therapist email
  worker "$1" as_coordinator 1 "test.try_sql(format('INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id) VALUES (%L, %L, ''face_to_face'', %L, %L, %L)',
           test.btid('speech_therapy'), test.tid('$2'), test.room('Room 1'), test.slot(4, 10), test.uid('coordinator@example.invalid')))"
}
define_6c() { room r1 therapist.1@example.invalid; room r2 therapist.2@example.invalid; }
run_workers 2 define_6c
check "$(count_result ok)" 1 "SKILL.md §6.2: two therapists take Room 1 at the same moment -> exactly one succeeds"
check "$(count_result '23P01:appointment_room_no_overlap')" 1 "SKILL.md §6.2: the other gets 23P01 appointment_room_no_overlap"

# 6d. Reschedule: two existing Therapist 1 appointments moved onto overlapping times at the same moment.
rm -f "$WORK"/*.out
sql -c "SET SESSION AUTHORIZATION lfh_owner;
        INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES
          ('00000000-0000-7000-8000-000000002041', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(5, 9),  test.uid('coordinator@example.invalid')),
          ('00000000-0000-7000-8000-000000002042', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(5, 11), test.uid('coordinator@example.invalid'));" >/dev/null
move() {  # $1 tag, $2 appointment id, $3 start offset in minutes
  worker "$1" as_coordinator 1 "test.try_sql(format('UPDATE lfh.appointment SET slot = %L WHERE id = %L',
           tstzrange(lower(test.slot(5, 14)) + interval '$3 minutes', upper(test.slot(5, 14)) + interval '$3 minutes'), '$2'))"
}
define_6d() { move m1 00000000-0000-7000-8000-000000002041 0; move m2 00000000-0000-7000-8000-000000002042 30; }
run_workers 2 define_6d
check "$(count_result ok)" 1 "case 6: two reschedules onto overlapping Therapist 1 times at once -> exactly one succeeds"
check "$(count_result '23P01:appointment_therapist_no_overlap')" 1 "case 6: the other gets 23P01 appointment_therapist_no_overlap (never 40P01)"
check "$(sql -c "SELECT count(*) FROM lfh.appointment WHERE therapist_id = test.tid('therapist.1@example.invalid') AND slot && tstzrange(lower(test.slot(5, 14)), upper(test.slot(5, 14)) + interval '30 minutes') AND status <> 'cancelled'")" 1       "case 6: one live Therapist 1 appointment in the new time"
