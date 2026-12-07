#!/usr/bin/env bash
# Booking write keys with more than one seat (DM 3.1 "Concurrent booking writers"; SKILL.md §6.3, §6.11;
# cases 6 and 7; Guardian F1 of 2026-12-07). A client key is per child, not per slot, so a transaction that
# takes the keys of two children in the order B1, A1 while another takes A1, B1 deadlocks (40P01) even when the
# two appointments never overlap. The database keeps one order: lfh.lock_booking_clients() takes a set of client
# keys in ascending order, and a client key that would be taken after a higher one is refused (55000), so the
# crosswise order can't happen. Every 40P01 here is a failure. Run concurrently; trust it after REPEAT=30.
# Setup: a Dyad X of A1 and B1 with Therapist 1. In each round a coordinator sets up a second Dyad of the same
# pair with Therapist 2, writing the seats in DESCENDING key order with a pause between them, while another
# coordinator reschedules Dyad X (whose sync takes A1's and B1's keys in ascending order).
. "$(dirname "$0")/_concurrent.sh"

X=00000000-0000-7000-8000-000000002601
setup <<SQL
\ir _actors.psql
:as_owner
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
VALUES ('$X', test.btid('social_dyad'), test.tid('therapist.1@example.invalid'), 'online', test.slot(4, 9), test.uid('coordinator@example.invalid'));
BEGIN;
SELECT lfh.lock_booking_clients(ARRAY[test.cid('A1'), test.cid('B1')]);
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
SELECT '$X', test.cid(c), test.gid(g), test.uid('coordinator@example.invalid'), test.consent(c, 'social_dyad')
FROM (VALUES ('A1', 'parent.a@example.invalid'), ('B1', 'parent.b@example.invalid')) v(c, g);
COMMIT;
SQL
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE appointment_id = '$X' AND status = 'pending'")" 2 "setup: Dyad X holds A1 and B1"

# The child whose client key is higher is written first.
HIGH=$(sql -c "SELECT CASE WHEN hashtext(test.cid('A1')::text) > hashtext(test.cid('B1')::text) THEN 'A1' ELSE 'B1' END")
if [ "$HIGH" = "A1" ]; then LOW=B1; HG=parent.a@example.invalid; LG=parent.b@example.invalid
else LOW=A1; HG=parent.b@example.invalid; LG=parent.a@example.invalid; fi
echo "  # higher client key: $HIGH"

# set_up <tag> <appointment id> <slot weeks> <prelock: yes|no>
#   Therapist 2 Dyad at 11:00: [lock_booking_clients(A1, B1)] -> seat HIGH -> 0.9 s pause -> seat LOW.
set_up() {
  local pre="'SELECT 1'"
  [ "$4" = yes ] && pre="format('SELECT lfh.lock_booking_clients(ARRAY[%L, %L]::uuid[])', test.cid('A1'), test.cid('B1'))"
  worker "$1" as_coordinator 1 "test.try_seq(ARRAY[
    format('INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES (%L, %L, %L, ''online'', %L, %L)',
           '$2', test.btid('social_dyad'), test.tid('therapist.2@example.invalid'), test.slot($3, 11), test.uid('coordinator@example.invalid')),
    $pre,
    format('INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id) VALUES (%L, %L, %L, %L, %L)',
           '$2', test.cid('$HIGH'), test.gid('$HG'), test.uid('coordinator@example.invalid'), test.consent('$HIGH', 'social_dyad')),
    'SELECT pg_sleep(0.9)',
    format('INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id) VALUES (%L, %L, %L, %L, %L)',
           '$2', test.cid('$LOW'), test.gid('$LG'), test.uid('coordinator@example.invalid'), test.consent('$LOW', 'social_dyad')),
    'SET CONSTRAINTS ALL IMMEDIATE'])"
}
# move <tag> <slot weeks> <hour>: 0.3 s after the start (the set-up then holds the HIGH key), reschedule Dyad X.
move() {
  worker "$1" as_coordinator 1 "test.try_seq(ARRAY['SELECT pg_sleep(0.3)',
    format('UPDATE lfh.appointment SET slot = %L WHERE id = %L', test.slot($2, $3), '$X')])"
}
no_deadlock() { check "$(count_result '40P01:.*')" 0 "$1: no transaction ended in 40P01 (deadlock)"; }

# 26a. No pre-lock, no time overlap. Without the ordering rule this deadlocks: the set-up holds HIGH and waits for
#      LOW, the reschedule holds LOW and waits for HIGH. With it, the set-up's LOW seat is refused (55000, its
#      whole set-up rolled back) and the reschedule goes through.
define_26a() { set_up s 00000000-0000-7000-8000-000000002611 5 no; move m 5 14; }
run_workers 2 define_26a
no_deadlock "26a seats written in descending key order"
check "$(results | sort | tr '\n' ' ')" "55000:- ok " "26a: the out-of-order seat is refused with 55000, the reschedule succeeds"
check "$(sql -c "SELECT count(*) FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000002611'")" 0 "26a: the refused set-up left no appointment behind"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE appointment_id = '$X' AND slot = test.slot(5, 14)")" 2 "26a: Dyad X and both seat slot copies moved"

# 26b. The documented pattern: lock_booking_clients(A1, B1) first, then the seats in any order. The reschedule
#      moves Dyad X onto the set-up's time (different therapists, same children): exactly one succeeds, the
#      other gets 23P01 on participant_client_no_overlap.
rm -f "$WORK"/*.out
define_26b() { set_up s 00000000-0000-7000-8000-000000002621 6 yes; move m 6 11; }
run_workers 2 define_26b
no_deadlock "26b pre-locked set-up against an overlapping reschedule"
check "$(count_result ok)" 1 "26b: exactly one of the two writes succeeds"
check "$(count_result '23P01:participant_client_no_overlap')" 1 "26b: the other gets 23P01 participant_client_no_overlap (API: 409 child_already_booked)"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE client_id IN (test.cid('A1'), test.cid('B1')) AND slot && test.slot(6, 11) AND status <> 'cancelled'")" 2 \
      "26b: A1 and B1 each hold one live seat at that time"

# 26c. Pre-locked set-up, no time overlap: both succeed; the reschedule waits for the set-up's commit.
rm -f "$WORK"/*.out
define_26c() { set_up s 00000000-0000-7000-8000-000000002631 7 yes; move m 7 14; }
run_workers 2 define_26c
no_deadlock "26c pre-locked set-up against a reschedule at another time"
check "$(count_result ok)" 2 "26c: both the set-up and the reschedule succeed"
check "$(sql -c "SELECT count(*) FROM lfh.appointment_participant WHERE appointment_id = '00000000-0000-7000-8000-000000002631' AND status = 'pending'")" 2 "26c: the new Dyad holds both seats"

# 26d. The rule itself, one transaction, no concurrency: a client key below one already held is refused, from a
#      seat insert and from lock_booking_clients(); re-taking a held key is fine; therapist and room keys are not
#      taken after a client key.
sql -f - 2>&1 <<SQL | grep -E 'ok - '
\ir _actors.psql
:as_coordinator
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('lfh.booking_key.client'), greatest(hashtext(test.cid('A1')::text), hashtext(test.cid('B1')::text)));
SELECT test.throws(format('SELECT lfh.lock_booking_clients(ARRAY[%L]::uuid[])', test.cid('$LOW')), '55000',
                   '26d: lock_booking_clients refuses a client key below one already held');
SELECT test.lives(format('SELECT lfh.lock_booking_clients(ARRAY[%L, %L]::uuid[])', test.cid('$HIGH'), test.cid('$HIGH')),
                  '26d: re-taking a client key already held is fine');
SELECT test.throws(format('INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id) VALUES (%L, %L, ''online'', %L, %L)',
                          test.btid('speech_therapy'), test.tid('therapist.2@example.invalid'), test.slot(8, 9), test.uid('coordinator@example.invalid')), '55000',
                   '26d: no therapist key is taken while a client key is held');
ROLLBACK;
-- F3 (defence in depth): a live seat whose client changes takes the new client's key. No login has UPDATE on
-- client_id (4.6), so this runs as the owner; holding the HIGH key, moving the HIGH child's seat to the LOW child
-- must reach the key (55000) rather than skip it.
:as_owner
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('lfh.booking_key.client'), hashtext(test.cid('$HIGH')::text));
SELECT test.throws(format('UPDATE lfh.appointment_participant SET client_id = %L WHERE appointment_id = %L AND client_id = %L',
                          test.cid('$LOW'), '$X', test.cid('$HIGH')), '55000',
                   '26d: a live seat whose client changes takes the new client key (F3)');
ROLLBACK;
SQL
