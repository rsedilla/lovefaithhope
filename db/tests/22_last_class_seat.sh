#!/usr/bin/env bash
# Capacity under concurrency (SKILL.md §6.15; DM 3.2): two requests for the last seat of a class at the same
# moment -> exactly one seat, the other LF001 "appointment is full". The capacity trigger locks the appointment
# row, so the second request counts after the first commits.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
:as_owner
-- A Play Group class with one seat left (capacity 1, test value). Face to face, Room 1, Therapist 1.
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id, status,
                             class_capacity, class_min_to_run, class_cutoff_at)
VALUES ('00000000-0000-7000-8000-000000002201', test.btid('play_group'), test.tid('therapist.1@example.invalid'), 'face_to_face',
        test.room('Room 1'), test.slot(4, 9), test.uid('coordinator@example.invalid'), 'tentative', 1, 1,
        lower(test.slot(4, 9)) - interval '48 hours');
SQL

# A1 and B1 are older than the Play Group age band and not granted it: the coordinator overrides age and
# eligibility (overridable rules, logged), which has nothing to do with capacity (never overridable).
seat() {  # $1 tag, $2 child, $3 guardian email
  worker "$1" as_coordinator 1 "test.try_sql(format('INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, override_rules, rule_override_reason) VALUES (%L, %L, %L, %L, ''{age,eligibility}'', ''clinic_decision'')',
           '00000000-0000-7000-8000-000000002201', test.cid('$2'), test.gid('$3'), test.uid('coordinator@example.invalid')))"
}
define() { seat a1 A1 parent.a@example.invalid; seat b1 B1 parent.b@example.invalid; }
run_workers 2 define
check "$(count_result ok)" 1 "capacity: two requests for the last class seat at the same moment -> exactly one seat"
check "$(count_result 'LF001:-')" 1 "capacity: the other gets LF001 (appointment is full)"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE appointment_id = '00000000-0000-7000-8000-000000002201' AND status IN ('pending', 'confirmed')")" 1 \
      "capacity: the class holds exactly its capacity"
