#!/usr/bin/env bash
# Ending a link while a notice about that client is being queued (ADR 0055 Decision 6; SKILL.md §8.25; migration 0040):
# whichever comes first, nothing about the client is left queued for the person whose link ended. And two ends of one
# link at once: one ends it, the other hears it already ended. Every round runs concurrently: each worker keeps its
# write uncommitted for a second, so the database decides. Synthetic only.
. "$(dirname "$0")/_concurrent.sh"

DEADLOCKS=0
answer() { echo "replace(($1)::text, 'done', 'ok')"; }
run() { rm -f "$WORK"/*.out; run_workers 2 round; DEADLOCKS=$((DEADLOCKS + $(cat "$WORK"/*.out | grep -c '40P01'))); }
took() { grep -h -E "^(START|END) $1 " "$WORK/$1.out" | awk '$1=="START"{s=$3} $1=="END"{e=$3} END{print (e-s >= 0.8) ? "waited" : "did not wait"}'; }
left_for() {  # notices still waiting for this guardian about A1
  sql -c "SELECT count(*) FROM lfh.notification n JOIN lfh.appointment_participant p ON p.id = n.participant_id
          WHERE n.recipient_guardian_id = test.gid('$1') AND p.client_id = test.cid('A1') AND n.status = 'pending'"
}

# Two online sessions for A1 with Therapist 1, confirmed: one with Parent A as the contact, one with Parent A2.
setup <<'SQL' | grep -E 'not ok' || true
\ir _actors.psql
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000004301', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000004301', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000004302', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(4, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000004302', test.cid('A1'), test.gid('parent.a2@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'two sessions for A1, one per parent');
SQL
LINK_A=$(sql -c "SELECT id FROM lfh.guardian_client_link WHERE guardian_id = test.gid('parent.a@example.invalid') AND client_id = test.cid('A1')")
LINK_A2=$(sql -c "SELECT id FROM lfh.guardian_client_link WHERE guardian_id = test.gid('parent.a2@example.invalid') AND client_id = test.cid('A1')")
LINK_B=$(sql -c "SELECT id FROM lfh.guardian_client_link WHERE guardian_id = test.gid('parent.b@example.invalid') AND client_id = test.cid('B1')")
check "$([ "$(left_for parent.a@example.invalid)" -gt 0 ] && [ "$(left_for parent.a2@example.invalid)" -gt 0 ] && echo yes)" "yes" "before: each parent has notices waiting about A1"

# 1. The session is moved (a changed-time email and a new reminder are queued for Parent A) while the link ends; the
#    move takes its lock first, so the end waits for it, then cancels what it queued.
round() {
  worker move as_coordinator 1 "test.try_sql(\$\$UPDATE lfh.appointment SET slot = test.slot(3, 11) WHERE id = '00000000-0000-7000-8000-000000004301'\$\$)"
  worker end  as_admin       1 "(SELECT $(answer "lfh.end_link('$LINK_A', 'entered_in_error')") FROM pg_sleep(0.3))"
}
run
check "$(count_result ok)/$(took end)/$(left_for parent.a@example.invalid)" "2/waited/0" \
      "a move and an end at once (the move first): both are saved, the end waits, nothing is left queued for Parent A"
check "$(sql -c "SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = test.gid('parent.a@example.invalid') AND appointment_id = '00000000-0000-7000-8000-000000004301' AND kind = 'appointment_rescheduled' AND status <> 'cancelled'")" 0 \
      "and its changed-time email is cancelled, never sent"

# 2. The other order: the link ends first, then the move queues; it waits for the end and queues nothing for Parent A2.
round() {
  worker end  as_admin       1 "$(answer "lfh.end_link('$LINK_A2', 'guardian_request')")"
  worker move as_coordinator 1 "(SELECT test.try_sql(\$\$UPDATE lfh.appointment SET slot = test.slot(4, 11) WHERE id = '00000000-0000-7000-8000-000000004302'\$\$) FROM pg_sleep(0.3))"
}
run
check "$(count_result ok)/$(took move)/$(left_for parent.a2@example.invalid)" "2/waited/0" \
      "an end and a move at once (the end first): both are saved, the move waits, nothing is queued for Parent A2"
check "$(sql -c "SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = test.gid('parent.a2@example.invalid') AND appointment_id = '00000000-0000-7000-8000-000000004302' AND kind = 'appointment_rescheduled'")" 0 \
      "no changed-time email was ever queued for Parent A2"

# 3. Two ends of one link at once (two tabs): one ends it, the other hears it already ended.
round() {
  worker one as_coordinator 1 "$(answer "lfh.end_link('$LINK_B', 'entered_in_error')")"
  worker two as_admin       1 "$(answer "lfh.end_link('$LINK_B', 'other')")"
}
run
check "$(count_result ok)/$(count_result already_ended)" "1/1" "two ends of one link at once: one ends it, the other hears it already ended"
check "$(sql -c "SELECT count(*) FROM lfh.guardian_client_link WHERE id = '$LINK_B' AND status = 'revoked'")" 1 "the link is ended once, with one reason"
check "$DEADLOCKS" 0 "no deadlock in any round"
