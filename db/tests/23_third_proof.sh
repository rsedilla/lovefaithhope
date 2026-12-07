#!/usr/bin/env bash
# Upload limit under concurrency (SKILL.md §5.24; DM 1.6a, WAITING §16.68 interim): a seat with two proofs
# already (one rejected, one withdrawn) gets two uploads at the same moment -> exactly one is kept, the other
# LF030. The upload guard locks appointment -> seat, so the second upload counts after the first commits.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
\ir _paid_dyad.psql
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000002301', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002301', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: proof 1');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000002301', 'unclear'), true, 'setup: proof 1 rejected');
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ('00000000-0000-7000-8000-000000002302', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000002302', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'setup: proof 2');
SELECT test.is(test.affected($$UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = '00000000-0000-7000-8000-000000002302'$$), 1::bigint, 'setup: proof 2 withdrawn');
SQL

upload() {  # $1 tag, $2 payment id
  worker "$1" as_parent_a 1 "test.try_seq(ARRAY[
    format('INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES (%L, %L, %L, ''gcash'')',
           '$2', (SELECT test.seat('00000000-0000-7000-8000-000000000a01', 'A1')), test.uid('parent.a@example.invalid')),
    format('INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES (%L, ''image/png'', %L)', '$2', test.png()),
    'SET CONSTRAINTS ALL IMMEDIATE'])"
}
define() { upload u1 00000000-0000-7000-8000-000000002303; upload u2 00000000-0000-7000-8000-000000002304; }
run_workers 2 define
check "$(count_result ok)" 1 "upload limit: two 3rd proofs at the same moment -> exactly one kept"
check "$(count_result 'LF030:-')" 1 "upload limit: the other gets LF030 (three proofs already sent)"
check "$(sql -c "SELECT count(*) FROM lfh.payment WHERE participant_id = test.seat('00000000-0000-7000-8000-000000000a01', 'A1')")" 3 \
      "upload limit: the seat has exactly three payment rows"
check "$(sql -c "SELECT count(*) FROM lfh.payment_proof i JOIN lfh.payment p ON p.id = i.payment_id WHERE p.participant_id = test.seat('00000000-0000-7000-8000-000000000a01', 'A1')")" 3 \
      "upload limit: and exactly three images (the refused upload left no image)"
