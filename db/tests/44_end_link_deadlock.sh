#!/usr/bin/env bash
# The one interleaving of a move and an end of a link that can deadlock (migration 0040 header "Lock order"; Guardian
# run 1, finding 5): the move has cancelled an older notice of Parent A's (row lock) when end_link() takes the link
# FOR UPDATE; the end's link_end_effects() then waits for that notice row, and the move's enqueue_one() waits for the
# link (FOR SHARE). PostgreSQL rolls one of them back with 40P01. This test proves it fails safe: one is saved, the
# other is rolled back whole, nothing about A1 is left queued for Parent A, and the one try more that the API makes
# (idempotentWrite(), DM 3.2a) then succeeds. Synthetic only.
#
# To make the interleaving certain, a test-only trigger (this clone only) sleeps once inside the move, after its first
# notice cancel, while the move holds that row: the window that is a few microseconds wide in real use.
. "$(dirname "$0")/_concurrent.sh"

APPT=00000000-0000-7000-8000-000000004401
left_for_a() {  # notices still waiting for Parent A about A1
  sql -c "SELECT count(*) FROM lfh.notification n JOIN lfh.appointment_participant p ON p.id = n.participant_id
          WHERE n.recipient_guardian_id = test.gid('parent.a@example.invalid') AND p.client_id = test.cid('A1') AND n.status = 'pending'"
}
link_state() { sql -c "SELECT status FROM lfh.guardian_client_link WHERE id = '$LINK_A'"; }
moved()      { sql -c "SELECT (slot = test.slot(3, 11))::text FROM lfh.appointment WHERE id = '$APPT'"; }

# One online session for A1 with Therapist 1, Parent A the contact, confirmed (reminders queued).
setup <<'SQL' | grep -E 'not ok' || true
\ir _actors.psql
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000004401', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000004401', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'a session for A1 with Parent A');
:as_super
-- Test-only: sleep once, inside a transaction that set lfh_test.slow_cancel, when a pending notice is cancelled.
CREATE FUNCTION test.slow_cancel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('lfh_test.slow_cancel', true) = 'on' THEN
    PERFORM set_config('lfh_test.slow_cancel', 'off', true);
    PERFORM pg_sleep(0.6);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER test_slow_cancel BEFORE UPDATE OF status ON lfh.notification
  FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status = 'cancelled') EXECUTE FUNCTION test.slow_cancel();
SQL
LINK_A=$(sql -c "SELECT id FROM lfh.guardian_client_link WHERE guardian_id = test.gid('parent.a@example.invalid') AND client_id = test.cid('A1')")
check "$([ "$(left_for_a)" -gt 0 ] && echo yes)" "yes" "before: Parent A has notices waiting about A1"

# The move starts first and pauses holding a cancelled notice; the end comes in during the pause.
round() {
  worker move as_coordinator 1 "test.try_seq(ARRAY[\$\$SELECT set_config('lfh_test.slow_cancel', 'on', true)\$\$, \$\$UPDATE lfh.appointment SET slot = test.slot(3, 11) WHERE id = '$APPT'\$\$])"
  worker end  as_admin       1 "(SELECT test.try_sql(\$\$SELECT lfh.end_link('$LINK_A', 'entered_in_error')\$\$) FROM pg_sleep(0.3))"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result '40P01:-')" "1/1" \
      "a move and an end in the deadlocking order: exactly one is saved, the other is rolled back with 40P01"
WHO=$(cat "$WORK"/*.out | grep -h '^RESULT ' | awk '$3 ~ /^40P01/ {print $2}')

# Whichever lost, what is saved keeps the rule, and nothing is half-done.
if [ "$WHO" = "end" ]; then
  check "$(link_state)/$(moved)" "confirmed/true" "the end was rolled back whole: the link is still confirmed, the move is saved"
else
  check "$(link_state)/$(moved)/$(left_for_a)" "revoked/false/0" \
        "the move was rolled back whole: the session did not move, the link ended, nothing is queued for Parent A"
fi

# The API's one try more (idempotentWrite(), DM 3.2a), now alone: it succeeds, and the end of the link still stops
# every notice about A1 for Parent A.
if [ "$WHO" = "end" ]; then
  again=$(setup <<SQL
\\ir _actors.psql
:as_admin
SELECT 'AGAIN ' || lfh.end_link('$LINK_A', 'entered_in_error');
SQL
)
else
  again=$(setup <<SQL
\\ir _actors.psql
:as_coordinator
SELECT 'AGAIN ' || test.try_sql(\$\$UPDATE lfh.appointment SET slot = test.slot(3, 11) WHERE id = '$APPT'\$\$);
SQL
)
fi
check "$(echo "$again" | grep -o -E 'AGAIN (done|ok)' | head -1)" "AGAIN $([ "$WHO" = "end" ] && echo done || echo ok)" \
      "the one try more succeeds"
check "$(link_state)/$(moved)/$(left_for_a)" "revoked/true/0" \
      "after it: the session moved, the link ended, and nothing about A1 is queued for Parent A"
check "$(sql -c "SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = test.gid('parent.a@example.invalid') AND appointment_id = '$APPT' AND kind = 'appointment_rescheduled' AND status <> 'cancelled'")" 0 \
      "no changed-time email for Parent A will go"

sql -c "DROP TRIGGER test_slow_cancel ON lfh.notification; DROP FUNCTION test.slow_cancel()" >/dev/null
