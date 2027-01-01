#!/usr/bin/env bash
# The real undo steps, 0042's to 0007's down sections, run once on this test's own clone (guardian finding 13).
# This is a test OF the undo, not a reset: the suite never resets with undo steps (ADR 0015). Checks:
#   down 0042 -> 0040's app_user_guard() is back and finish_parent_sign_up() is gone; the stricter invite functions, the
#                void-on-change trigger and the auth_code policy stay (kept on purpose), every row stays;
#   down 0041 -> nothing changes (validation only); down 0040 -> its ten functions and two triggers are gone, 0006's
#                enqueue_one(), 0014's meeting_link_for_notification(), 0025's screening_back_to_waiting() and 0037's
#                correct_client() are back; the column, its CHECKs and the stricter guards stay (kept on purpose), every
#                row stays; down 0039 -> notification_details_once is gone; down 0038 -> no-op recovery note;
#   down 0037 -> its seven functions are gone, the two stricter guards stay (kept on purpose), every row stays;
#   down 0036 -> the record rules and functions are gone, 0025's screening_transition() and 0005's
#                participant_status_sync() are back, and an ended step still doesn't count (kept on purpose);
#   down 0035 to 0030 -> the indexes go one by one, with one unique rule for steps in force at every point;
#   down 0029 -> no change: the three columns and every row stay (§12.13);
#   down 0028 -> nothing changes (validation only); down 0027 and 0026 -> screening_previous_appointment and
#                screening_one_open are gone; down 0025 -> its rules, answers and helpers are gone and 0006's
#                enqueue_screening() and 0020's withdraw_own_request() and anonymise_family() are back; every column, CHECK and row stays,
#                and a parent still can't read the clinic's close reason (the narrower policies are kept on purpose);
#   down 0024 -> link_live_pair is back (with the open-rows predicate), the CHECKs stay valid;
#   down 0023 -> link_open_pair is gone; down 0022 and 0021 -> link_identity_checked_by and link_closed_by are gone,
#                every row stays; down 0020 -> its callable functions, triggers and type are gone and 0003's
#                link_guard() and 0006's enqueue_link() are back; every column, row and answered request stays, and a
#                parent still can't read a refused child (the narrower access is kept on purpose);
#   down 0019 -> no-op recovery note, the enum values stay;
#   down 0018 -> parent_seat_proofs() and parent_notice_queued() are gone, nothing else changes;
#   down 0017 -> staff_proof_status() and seat_amount_due() without the link check again (0016's and 0007's
#                bodies), same grants; nothing else changes;
#   down 0016 -> no office upload policy, no staff_proof_status(); the `source` column, its type and every row stay
#                (SKILL.md §12.13), with 'portal' as its default again for parent uploads;
#   down 0015 -> the therapist-change trigger and its function are gone, nothing else changes;
#   down 0014 -> meeting_link_for_notification() is 0007's again (no appointment_rescheduled), the setting is off,
#                every table and row still there;
#   down 0013 -> nothing changes (validation only); down 0012 -> 0006's CHECKs and 0007's notification_auth_insert
#                policy are back, the recovery notice guard is gone, a queued recovery_codes_notice row stays (§12.13);
#   down 0011 -> notification_recovery_once gone; down 0010 -> no-op recovery note, the enum values stay;
#   down 0009 -> auth_code is back to 0007's one FOR ALL policy and table-level UPDATE grant; every table and row
#                still there (SKILL.md §12.13);
#   down 0008 -> check_invite() gone, every table and row still there (SKILL.md §12.13);
#   down 0007 -> no policy, no app/worker/auth table grant, no 0007 function; every table and row still there;
#   up 0007 to 0024 -> policies, grants and functions exactly as before, the setting on again;
#   down again to 0007, then once more -> that step (0006) refuses with its recovery note and changes nothing.
. "$(dirname "$0")/_concurrent.sh"
export DATABASE_URL="postgres://lfh_owner:${LFH_TEST_OWNER_PW}@${PGHOST}:${PGPORT}/${TESTDB}?sslmode=disable"
dm() { "$DBMATE" --migrations-dir "$MIGRATIONS_DIR" --no-dump-schema "$@"; }

SNAP="SELECT md5(string_agg(x, '|' ORDER BY x)) FROM (
  SELECT 'pol:' || polrelid::regclass || '.' || polname || ':' || polpermissive || ':' || coalesce(pg_get_expr(polqual, polrelid), '') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '') FROM pg_policy
  UNION ALL SELECT 'acl:' || c.oid::regclass || ':' || coalesce(c.relacl::text, '') FROM pg_class c WHERE c.relnamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
  UNION ALL SELECT 'col:' || a.attrelid::regclass || '.' || a.attname || ':' || a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
            WHERE c.relnamespace IN ('lfh'::regnamespace, 'audit'::regnamespace) AND a.attacl IS NOT NULL
  UNION ALL SELECT 'fn:' || p.oid::regprocedure || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') FROM pg_proc p WHERE p.pronamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
  UNION ALL SELECT 'trg:' || tgrelid::regclass || '.' || tgname FROM pg_trigger WHERE NOT tgisinternal) s(x)"
TABLES="SELECT string_agg(c.oid::regclass::text, ',' ORDER BY c.oid::regclass::text) FROM pg_class c WHERE c.relnamespace IN ('lfh'::regnamespace, 'audit'::regnamespace) AND c.relkind = 'r'"
ROWS="SELECT (SELECT count(*) FROM lfh.app_user) || '/' || (SELECT count(*) FROM lfh.appointment_participant) || '/' || (SELECT count(*) FROM audit.change_log) || '/' || (SELECT count(*) FROM lfh.guardian)"

# A recovery_codes_notice row already queued (made as the owner: no guard, no policy), to show the undo keeps it.
sql -c "INSERT INTO lfh.notification (kind, channel, recipient_user_id, status)
        SELECT 'recovery_codes_notice', 'email', id, 'pending' FROM lfh.app_user WHERE email = 'therapist.1@example.invalid'" > /dev/null
NOTICES="SELECT count(*) FROM lfh.notification WHERE kind = 'recovery_codes_notice'"
# A request the clinic did not approve, to show the undo keeps it and doesn't reopen the parent's access.
sql -f - > /dev/null <<'SQL'
\ir _actors.psql
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000003001', 'Kid', 'Undo', date '2020-02-02', test.uid('parent.a@example.invalid'));
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000003002', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003001', 'mother', 'pending', test.uid('parent.a@example.invalid'));
:as_coordinator
SELECT lfh.refuse_link_request('00000000-0000-7000-8000-000000003002', 1, 'other');
SQL
REFUSED="SELECT status || '/' || refuse_reason || '/' || (closed_by_user_id IS NOT NULL) FROM lfh.guardian_client_link WHERE id = '00000000-0000-7000-8000-000000003002'"
parent_reads() { sql -f - <<'SQL' | tail -1
\ir _actors.psql
:as_parent_a
SELECT count(*) FROM lfh.client WHERE id = '00000000-0000-7000-8000-000000003001';
SQL
}
check "$(sql -c "$REFUSED")/$(parent_reads)" "refused/other/true/0" "before the undo: a refused request, and the parent can't read the child"
before_snap=$(sql -c "$SNAP"); before_tables=$(sql -c "$TABLES"); before_rows=$(sql -c "$ROWS")
LINKFN="SELECT position('appointment_rescheduled' IN prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure('lfh.meeting_link_for_notification(uuid)')"
SETTING="SELECT email_includes_meeting_link FROM lfh.clinic_setting"
LINKACL="SELECT array_to_string(proacl, ',') FROM pg_proc WHERE oid = to_regprocedure('lfh.meeting_link_for_notification(uuid)')"
before_acl=$(sql -c "$LINKACL")
check "$(sql -c "$LINKFN")/$(sql -c "$SETTING")" "t/t" "before the undo: 0014's function and the setting on"
STAFF="SELECT (SELECT count(*) FROM pg_policy WHERE polname IN ('payment_office_insert', 'payment_proof_office_insert')) || '/' || (SELECT count(*) FROM pg_proc WHERE oid = to_regprocedure('lfh.staff_proof_status(uuid)')) || '/' || (SELECT count(*) FROM pg_attribute WHERE attrelid = 'lfh.payment'::regclass AND attname = 'source' AND NOT attisdropped)"
SRCDEF="SELECT coalesce(pg_get_expr(d.adbin, d.adrelid), 'none') FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'lfh.payment'::regclass AND a.attname = 'source'"
check "$(sql -c "$STAFF")/$(sql -c "$SRCDEF")" "2/1/1/none" "before the undo: 0016's two policies, its function and the source column (no default)"
LINKCHECK="SELECT string_agg((position('can_see_client' IN prosrc) > 0)::text, '/' ORDER BY proname) FROM pg_proc WHERE oid IN (to_regprocedure('lfh.seat_amount_due(uuid)'), to_regprocedure('lfh.staff_proof_status(uuid)'))"
FNACL="SELECT string_agg(coalesce(array_to_string(proacl, ','), ''), '|' ORDER BY proname) FROM pg_proc WHERE oid IN (to_regprocedure('lfh.seat_amount_due(uuid)'), to_regprocedure('lfh.staff_proof_status(uuid)'))"
check "$(sql -c "$LINKCHECK")" "true/true" "before the undo: 0017's link check in seat_amount_due() and staff_proof_status()"
before_fnacl=$(sql -c "$FNACL")
PSEAT="SELECT count(*) FROM pg_proc WHERE oid IN (to_regprocedure('lfh.parent_seat_proofs(uuid)'), to_regprocedure('lfh.parent_notice_queued(uuid, lfh.notification_kind)'))"
check "$(sql -c "$PSEAT")" 2 "before the undo: 0018's two parent read functions"
NEWFN="SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('child_request_wait', 'clinic_holds_client', 'confirm_link_request', 'link_request_to_client', 'refuse_link_request', 'lock_link_request', 'lock_own_request', 'withdraw_own_request', 'possible_matches', 'my_refused_requests', 'my_link_ended', 'link_request_limit', 'link_request_new_version', 'client_dob_not_future', 'client_created_now')"
PAIRS="SELECT string_agg(relname, ',' ORDER BY relname) FROM pg_class WHERE relname IN ('link_live_pair', 'link_open_pair')"
BYIDX="SELECT coalesce(string_agg(c.relname, ',' ORDER BY c.relname), '-') FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname IN ('link_closed_by', 'link_identity_checked_by') AND i.indisvalid"
UNVALID="SELECT count(*) FROM pg_constraint WHERE conrelid IN ('lfh.guardian_client_link'::regclass, 'lfh.clinic_setting'::regclass) AND NOT convalidated"
check "$(sql -c "$NEWFN")/$(sql -c "$PAIRS")/$(sql -c "$BYIDX")/$(sql -c "$UNVALID")" "15/link_open_pair/link_closed_by,link_identity_checked_by/0" \
      "before the undo: 0020's functions, 0021-0023's indexes (valid), 0024's validated CHECKs"
# AAC screening requests (0025-0028): a request the clinic closed with a reason, to show the undo keeps it.
sql -f - > /dev/null <<'SQL'
\ir _actors.psql
:as_parent_b
INSERT INTO lfh.aac_screening_request (id, client_id, guardian_id, submitted_by_user_id, communication_methods, uses_aac_tool, preferred_mode, home_languages)
VALUES ('00000000-0000-7000-8000-000000003003', test.cid('B1'), lfh.actor_guardian_id(), lfh.actor_id(), '{speech}', false, 'either', '{en}');
:as_coordinator
SELECT lfh.close_screening_request('00000000-0000-7000-8000-000000003003', 1, 'not_reached');
SQL
CLOSED="SELECT status || '/' || close_reason || '/' || (closed_at IS NOT NULL) || '/' || version FROM lfh.aac_screening_request WHERE id = '00000000-0000-7000-8000-000000003003'"
parent_b_reasons() { sql -f - <<'SQL' | tail -1
\ir _actors.psql
:as_parent_b
SELECT count(*) FROM lfh.aac_screening_request WHERE close_reason IS NOT NULL;
SQL
}
AACFN="SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('aac_may_ask', 'screening_insert_rules', 'screening_transition', 'screening_answers_fixed', 'screening_back_to_waiting', 'lock_screening_request', 'screening_may_book', 'schedule_screening', 'mark_screening_contacted', 'close_screening_request', 'withdraw_screening_request', 'guardian_sees_client', 'screening_seat')"
AACIDX="SELECT coalesce(string_agg(c.relname, ',' ORDER BY c.relname), '-') FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname IN ('screening_one_open', 'screening_previous_appointment') AND i.indisvalid"
AACCOLS="SELECT count(*) FROM pg_attribute WHERE attrelid = 'lfh.aac_screening_request'::regclass AND attname IN ('version', 'close_reason', 'closed_at', 'previous_appointment_id') AND NOT attisdropped"
AACUNVALID="SELECT count(*) FROM pg_constraint WHERE conrelid IN ('lfh.aac_screening_request'::regclass, 'lfh.clinic_setting'::regclass) AND NOT convalidated"
check "$(sql -c "$CLOSED")/$(parent_b_reasons)" "declined/not_reached/true/2/0" "before the undo: a closed AAC request, and the parent can't read its reason"
check "$(sql -c "$AACFN")/$(sql -c "$AACIDX")/$(sql -c "$AACCOLS")/$(sql -c "$AACUNVALID")" "13/screening_one_open,screening_previous_appointment/4/0" \
      "before the undo: 0025's functions, 0026-0027's indexes (valid), the four columns, 0028's validated CHECKs"
# Records (0029-0036): a step that was ended and done again, to show the undo keeps both rows and counts neither.
sql -f - > /dev/null <<'SQL'
UPDATE lfh.client_step_done SET ended_at = now() WHERE client_id = test.cid('A1');
INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id, ended_at)
SELECT client_id, booking_type_id, source, marked_by_user_id, now() FROM lfh.client_step_done WHERE client_id = test.cid('A1');
SQL
RECFN="SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('participant_record_rules', 'appointment_recorded_guard', 'attended_elsewhere', 'screening_after_missed', 'screening_reopened_by', 'screening_follow_record', 'record_effects', 'set_contact_email')"
STEPIDX="SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname IN ('step_live', 'step_client', 'step_participant', 'step_client_type', 'step_participant_key', 'participant_recorded_by') AND i.indisvalid"
RECCOLS="SELECT count(*) FROM pg_attribute WHERE attname IN ('recorded_at', 'recorded_by_user_id', 'ended_at') AND attrelid IN ('lfh.client_step_done'::regclass, 'lfh.appointment_participant'::regclass) AND NOT attisdropped"
A1STEP="SELECT (SELECT count(*) FROM lfh.client_step_done WHERE client_id = test.cid('A1')) || '/' || lfh.rule_prerequisite_done(test.cid('A1'), test.btid('speech_therapy'))"
check "$(sql -c "$RECFN")/$(sql -c "$STEPIDX")/$(sql -c "$RECCOLS")/$(sql -c "$A1STEP")" "8/participant_recorded_by,step_client,step_live,step_participant/3/2/false" \
      "before the undo: 0036's functions, 0030-0035's indexes, 0029's columns, and A1's ended steps don't count"
before_snap=$(sql -c "$SNAP"); before_rows=$(sql -c "$ROWS")
ACCFN="SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('link_ended', 'notification_link_ended', 'my_details', 'change_own_name', 'change_own_phone', 'phone_changed_by_parent', 'correct_link_relationship', 'end_link', 'link_end_effects', 'enqueue_details_changed')"
ACCTRG="SELECT count(*) FROM pg_trigger WHERE tgname IN ('link_end_effects', 'enqueue_details_changed')"
ACCOLD="SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('enqueue_one', 'meeting_link_for_notification', 'screening_back_to_waiting', 'correct_client') AND position('0040' IN prosrc) > 0) || '/' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('guardian_guard', 'app_user_guard') AND position('0040' IN prosrc) > 0)"
ACCKEEP="SELECT (SELECT count(*) FROM pg_attribute WHERE attrelid = 'lfh.guardian'::regclass AND attname = 'phone_changed_by_parent_at' AND NOT attisdropped) || '/' || (SELECT count(*) FROM pg_constraint WHERE conname = 'notification_details_notice')"
ACCIDX="SELECT count(*) FROM pg_index WHERE indexrelid = to_regclass('lfh.notification_details_once') AND indisvalid AND indisunique"
check "$(sql -c "$ACCFN")/$(sql -c "$ACCTRG")/$(sql -c "$ACCOLD")/$(sql -c "$ACCKEEP")/$(sql -c "$ACCIDX")" "10/2/4/2/1/1/1" "before the undo: 0038-0041's functions, triggers, column, CHECK and index"
GUARD40="SELECT position('0040' IN prosrc) > 0 AND position('0042' IN prosrc) = 0 FROM pg_proc WHERE oid = 'lfh.app_user_guard()'::regprocedure"
V42="SELECT (SELECT count(*) FROM pg_proc WHERE oid = to_regprocedure('lfh.finish_parent_sign_up(uuid, text, text)')) || '/' || (SELECT count(*) FROM pg_trigger WHERE tgname = 'void_invite_on_email_change') || '/' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('create_invite', 'check_invite', 'consume_invite') AND position('0042' IN prosrc) > 0)"
VERIFYPOL="SELECT pg_get_expr(polwithcheck, polrelid) LIKE '%verify_email%' FROM pg_policy WHERE polname = 'auth_code_auth_insert'"
check "$(sql -c "$V42")/$(sql -c "$GUARD40")/$(sql -c "$VERIFYPOL")" "1/1/2/f/t" "before the undo: 0042's functions, trigger, guard and policy"
dm down > "$WORK/down42.out" 2>&1; rc=$?
check "$rc/$(sql -c "$V42")/$(sql -c "$GUARD40")/$(sql -c "$VERIFYPOL")/$(sql -c "$TABLES")/$(sql -c "$ROWS")" "0/0/1/2/t/t/$before_tables/$before_rows" \
      "0042 down runs: 0040's guard is back and finish_parent_sign_up() is gone; the invite rules, the policy, every table and row stay"
full_snap=$before_snap; before_snap=$(sql -c "$SNAP")
dm down > "$WORK/down41.out" 2>&1; rc=$?
check "$rc/$(sql -c "$SNAP")" "0/$before_snap" "0041 down runs and changes no policy, grant, function or trigger"
dm down > "$WORK/down40.out" 2>&1; rc=$?
check "$rc/$(sql -c "$ACCFN")/$(sql -c "$ACCTRG")/$(sql -c "$ACCOLD")/$(sql -c "$ACCKEEP")/$(sql -c "$TABLES")/$(sql -c "$ROWS")" "0/0/0/0/2/1/1/$before_tables/$before_rows" \
      "0040 down runs: its functions and triggers are gone, the earlier bodies are back; the column, the CHECK, the stricter guards, every table and row stay"
dm down > "$WORK/down39.out" 2>&1; rc=$?
check "$rc/$(sql -c "$ACCIDX")" "0/0" "0039 down runs: notification_details_once is gone"
dm down > "$WORK/down38.out" 2>&1; rc=$?
check "$rc/$(sql -c "$TABLES")/$(sql -c "$ROWS")" "0/$before_tables/$before_rows" "0038 down runs (recovery note): nothing changes"
FAMFN="SELECT count(*) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('add_family', 'correct_client', 'correct_contact', 'family_matches', 'guardian_has_email', 'row_version', 'sessions_outside_age')"
GUARDS="SELECT string_agg(proname, ',' ORDER BY proname) FROM pg_proc WHERE pronamespace = 'lfh'::regnamespace AND proname IN ('guardian_guard', 'link_guard') AND position('0037' IN prosrc) > 0"
check "$(sql -c "$FAMFN")/$(sql -c "$GUARDS")" "7/guardian_guard,link_guard" "before the undo: 0037's functions and guards"
dm down > "$WORK/down37.out" 2>&1; rc=$?
check "$rc/$(sql -c "$FAMFN")/$(sql -c "$GUARDS")/$(sql -c "$TABLES")/$(sql -c "$ROWS")" "0/0/guardian_guard,link_guard/$before_tables/$before_rows" "0037 down runs: its functions are gone, the stricter guards, every table and row stay"
dm down > "$WORK/down36.out" 2>&1; rc=$?
check "$rc/$(sql -c "$RECFN")/$(sql -c "$A1STEP")" "0/0/2/false" "0036 down runs: its functions are gone, both step rows stay, and an ended step still doesn't count"
# The functions it puts back, word for word: the text of the earlier migration against the database.
for f in participant_status_sync:0005_appointments_payments appointment_seat_checks:0005_appointments_payments screening_transition:0025_aac_screening_requests join_link:0007_access; do
  sql -c "SELECT prosrc FROM pg_proc WHERE oid = 'lfh.${f%%:*}'::regproc" | tr -d '\r' | grep -v '^$' > "$WORK/fn.db"
  awk -v n="FUNCTION lfh.${f%%:*}(" 'index($0, n) && /^CREATE/ {f=1} f{print} f&&/^END \$\$;/{exit}' "$MIGRATIONS_DIR/${f##*:}.sql" | tr -d '\r' | sed -e '1,2d' -e 's/^END \$\$;$/END /' | grep -v '^$' > "$WORK/fn.file"
  check "$(wc -l < "$WORK/fn.file" | awk '{print ($1 > 15)}')/$(diff "$WORK/fn.file" "$WORK/fn.db" > /dev/null && echo same)" "1/same" "0036 down: ${f%%:*}() is ${f##*:}'s again, word for word"
done
for v in 35 34 33 32 31 30; do
  dm down > "$WORK/down$v.out" 2>&1; rc=$?
  case $v in
    35) want="step_client,step_live,step_participant";;
    34) want="step_client,step_live,step_participant,step_participant_key";;
    33) want="step_client,step_client_type,step_live,step_participant,step_participant_key";;
    32) want="step_client,step_client_type,step_live,step_participant_key";;
    31) want="step_client_type,step_live,step_participant_key";;
    30) want="step_client_type,step_participant_key";;
  esac
  check "$rc/$(sql -c "$STEPIDX")" "0/$want" "00$v down runs; a unique rule for steps in force still stands"
done
dm down > "$WORK/down29.out" 2>&1; rc=$?
check "$rc/$(sql -c "$RECCOLS")/$(sql -c "$TABLES")/$(sql -c "$ROWS")" "0/3/$before_tables/$before_rows" "0029 down runs: the columns, every table and row stay"
dm down > "$WORK/down28.out" 2>&1; rc=$?
check "$rc/$(sql -c "$AACUNVALID")" "0/0" "0028 down runs; the CHECKs stay valid"
dm down > "$WORK/down27.out" 2>&1; rc=$?
check "$rc/$(sql -c "$AACIDX")" "0/screening_one_open" "0027 down runs: screening_previous_appointment is gone"
dm down > "$WORK/down26.out" 2>&1; rc=$?
check "$rc/$(sql -c "$AACIDX")" "0/-" "0026 down runs: screening_one_open is gone"
dm down > "$WORK/down25.out" 2>&1; rc=$?
check "$rc" 0 "0025 down runs"
check "$(sql -c "$AACFN")/$(sql -c "$AACCOLS")" "0/4" "0025 down: its functions are gone, its four columns stay (history, §12.13)"
check "$(sql -c "$CLOSED")/$(parent_b_reasons)" "declined/not_reached/true/2/0" "0025 down: the closed request is kept, and the parent still can't read the reason"
check "$(sql -c "SELECT has_column_privilege('lfh_worker', 'lfh.aac_screening_request', 'previous_appointment_id', 'SELECT')")" "f" "0025 down: the worker's column grant is gone"
check "$(sql -c "SELECT position('aac_screening_request' IN prosrc) FROM pg_proc WHERE oid = to_regprocedure('lfh.withdraw_own_request(uuid)')")" 0 "0025 down: 0020's withdraw_own_request() is back"
# 0020's anonymise_family(), word for word: its text in the migration file against what the down left in the database.
sql -c "SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('lfh.anonymise_family(uuid, uuid)')" | tr -d '\r' | grep -v '^$' > "$WORK/erase.db"
awk '/^CREATE OR REPLACE FUNCTION lfh.anonymise_family/{f=1} f{print} f&&/^END \$\$;/{exit}' "$MIGRATIONS_DIR/0020_child_link_requests.sql" | tr -d '\r' | sed -e '1,2d' -e 's/^END \$\$;$/END /' | grep -v '^$' > "$WORK/erase.file"
check "$(wc -l < "$WORK/erase.file" | awk '{print ($1 > 80)}')/$(diff "$WORK/erase.file" "$WORK/erase.db" > /dev/null && echo same)" "1/same" "0025 down: 0020's anonymise_family() is back, word for word"
dm down > "$WORK/down24.out" 2>&1; rc=$?
check "$rc" 0 "0024 down runs"
check "$(sql -c "$PAIRS")" "link_live_pair,link_open_pair" "0024 down: link_live_pair is back, so one rule always stands"
check "$(sql -c "$UNVALID")" 0 "0024 down: the CHECKs stay valid"
dm down > "$WORK/down23.out" 2>&1; rc=$?
check "$rc" 0 "0023 down runs"
check "$(sql -c "$PAIRS")" "link_live_pair" "0023 down: link_open_pair is gone"
dm down > "$WORK/down22.out" 2>&1; rc=$?
check "$rc" 0 "0022 down runs"
check "$(sql -c "$BYIDX")" "link_closed_by" "0022 down: link_identity_checked_by is gone"
dm down > "$WORK/down21.out" 2>&1; rc=$?
check "$rc" 0 "0021 down runs"
check "$(sql -c "$BYIDX")/$(sql -c "$TABLES")/$(sql -c "$ROWS")" "-/$before_tables/$before_rows" "0021 down: link_closed_by is gone, every table and row stays"
dm down > "$WORK/down20.out" 2>&1; rc=$?
check "$rc" 0 "0020 down runs"
check "$(sql -c "$NEWFN")/$(sql -c "SELECT count(*) FROM pg_type WHERE typname = 'link_answer'")" "0/0" "0020 down: its functions, triggers and type are gone"
check "$(sql -c "$REFUSED")/$(parent_reads)" "refused/other/true/0" "0020 down: the answered request stays, and the parent still can't read the child"
dm down > "$WORK/down19.out" 2>&1; rc=$?
check "$rc" 0 "0019 down runs (recovery note, no change)"
check "$(sql -c "SELECT count(*) FROM pg_enum WHERE enumlabel IN ('refused', 'withdrawn', 'duplicate', 'link_request_update') AND enumtypid IN ('lfh.link_status'::regtype, 'lfh.notification_kind'::regtype)")" 4 "0019 down: the enum values stay"
check "$(sql -c "$TABLES")/$(sql -c "$ROWS")" "$before_tables/$before_rows" "0024-0019 down: every table and row is still there"
dm down > "$WORK/down18.out" 2>&1; rc=$?
check "$rc" 0 "0018 down runs"
check "$(sql -c "$PSEAT")" 0 "0018 down: both parent read functions are gone"
check "$(sql -c "$LINKCHECK")/$(sql -c "$FNACL")" "true/true/$before_fnacl" "0018 down: 0017's functions and grants are untouched"
check "$(sql -c "$TABLES")/$(sql -c "$ROWS")" "$before_tables/$before_rows" "0018 down: every table and row is still there"
dm down > "$WORK/down17.out" 2>&1; rc=$?
check "$rc" 0 "0017 down runs"
check "$(sql -c "$LINKCHECK")" "false/false" "0017 down: both functions have their earlier bodies (no link check)"
check "$(sql -c "$FNACL")" "$before_fnacl" "0017 down: both functions keep their grants"
check "$(sql -c "$TABLES")/$(sql -c "$ROWS")" "$before_tables/$before_rows" "0017 down: every table and row is still there"
dm down > "$WORK/down16.out" 2>&1; rc=$?
check "$rc" 0 "0016 down runs"
check "$(sql -c "$STAFF")" "0/0/1" "0016 down: the office upload policies and staff_proof_status() are gone, the source column stays (history)"
check "$(sql -c "$SRCDEF")" "'portal'::lfh.payment_source" "0016 down: parent uploads get 'portal' again by default"
check "$(sql -c "SELECT position('is_office' IN prosrc) FROM pg_proc WHERE oid = 'lfh.payment_insert_scope()'::regprocedure")" 0 "0016 down: 0005's scope trigger (parents only) is back"
check "$(sql -c "$TABLES")/$(sql -c "$ROWS")" "$before_tables/$before_rows" "0016 down: every table and row is still there"
TLINK="SELECT (SELECT count(*) FROM pg_trigger WHERE tgname = 'appointment_therapist_link') || '/' || (SELECT count(*) FROM pg_proc WHERE oid = to_regprocedure('lfh.appointment_therapist_link()'))"
check "$(sql -c "$TLINK")" "1/1" "before the undo: 0015's trigger and function"
dm down > "$WORK/down15.out" 2>&1; rc=$?
check "$rc" 0 "0015 down runs"
check "$(sql -c "$TLINK")" "0/0" "0015 down: the trigger and its function are gone"
check "$(sql -c "$TABLES")/$(sql -c "$ROWS")" "$before_tables/$before_rows" "0015 down: every table and row is still there"
dm down > "$WORK/down14.out" 2>&1; rc=$?
check "$rc" 0 "0014 down runs"
check "$(sql -c "$LINKFN")/$(sql -c "$SETTING")" "f/f" "0014 down: 0007's function body (no appointment_rescheduled) and the setting off"
check "$(sql -c "$LINKACL")" "$before_acl" "0014 down: the function keeps its EXECUTE grant (lfh_worker only)"
check "$(sql -c "$TABLES")" "$before_tables" "0014 down: every table is still there (no history dropped)"
# 0014's down changes the setting, so the change log gains exactly one row (history kept, §12.13); nothing else.
IFS=/ read -r u p c g <<< "$before_rows"
check "$(sql -c "$ROWS")" "$u/$p/$((c + 1))/$g" "0014 down: every row is still there, plus one change-log row for the setting"
before_rows=$(sql -c "$ROWS")
after14_snap=$(sql -c "$SNAP")
dm down > "$WORK/down13.out" 2>&1; rc=$?
check "$rc" 0 "0013 down runs"
check "$(sql -c "$SNAP")" "$after14_snap" "0013 down changes no policy, grant, function or trigger"
dm down > "$WORK/down12.out" 2>&1; rc=$?
check "$rc" 0 "0012 down runs"
check "$(sql -c "SELECT count(*) FROM pg_proc WHERE oid = to_regprocedure('lfh.recovery_codes_notice_guard()')")" 0 "0012 down: the guard function is gone"
check "$(sql -c "SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'recovery_codes_notice_on_%'")" 0 "0012 down: both guard triggers are gone"
check "$(sql -c "SELECT count(*) FROM pg_constraint WHERE conname = 'notification_recovery_notice'")" 0 "0012 down: notification_recovery_notice is gone"
check "$(sql -c "SELECT position('recovery_codes_notice' IN string_agg(pg_get_constraintdef(oid), '|')) FROM pg_constraint WHERE conname IN ('notification_staff_or_code', 'notification_code_email')")" 0 \
      "0012 down: 0006's two CHECKs are back without the kind"
check "$(sql -c "SELECT position('recovery_codes_notice' IN e) = 0 AND e LIKE '%(auth_code_id IS NOT NULL) AND%' FROM (SELECT pg_get_expr(polwithcheck, polrelid) e FROM pg_policy WHERE polname = 'notification_auth_insert') x")" "t" \
      "0012 down: 0007's notification_auth_insert policy is back"
check "$(sql -c "$NOTICES")" 1 "0012 down: the queued recovery_codes_notice row is still there (history)"
dm down > "$WORK/down11.out" 2>&1; rc=$?
check "$rc" 0 "0011 down runs"
check "$(sql -c "SELECT count(*) FROM pg_class WHERE relname = 'notification_recovery_once'")" 0 "0011 down: the unique index is gone"
dm down > "$WORK/down10.out" 2>&1; rc=$?
check "$rc" 0 "0010 down runs (recovery note, no change)"
check "$(sql -c "SELECT count(*) FROM pg_enum WHERE enumlabel IN ('recovery_codes_notice', 'recovery_codes_replaced')")" 2 "0010 down: the enum values stay, unused"
check "$(sql -c "$TABLES")" "$before_tables" "0013-0010 down: every table is still there (no history dropped)"
check "$(sql -c "$ROWS")" "$before_rows" "0013-0010 down: every row is still there"
dm down > "$WORK/down9.out" 2>&1; rc=$?
check "$rc" 0 "0009 down runs"
check "$(sql -c "SELECT string_agg(polname || ':' || polcmd::text, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'lfh.auth_code'::regclass AND polname <> 'require_actor'")" "auth_code_auth:*" \
      "0009 down: auth_code has 0007's one FOR ALL policy again"
check "$(sql -c "SELECT has_table_privilege('lfh_auth', 'lfh.auth_code', 'UPDATE')")" "t" "0009 down: lfh_auth has 0007's table-level UPDATE on auth_code again"
check "$(sql -c "SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'lfh.auth_code'::regclass AND a.attacl IS NOT NULL")" 0 "0009 down: no column grant left on auth_code"
check "$(sql -c "$TABLES")" "$before_tables" "0009 down: every table is still there (no history dropped)"
check "$(sql -c "$ROWS")" "$before_rows" "0009 down: every row is still there"
dm down > "$WORK/down0.out" 2>&1; rc=$?
check "$rc" 0 "0008 down runs"
check "$(sql -c "SELECT count(*) FROM pg_proc WHERE oid = to_regprocedure('lfh.check_invite(bytea, text)')")" 0 "0008 down: check_invite is gone"
check "$(sql -c "SELECT count(*) FROM pg_proc WHERE oid = to_regprocedure('lfh.consume_invite(bytea)')")" 1 "0008 down: 0007's consume_invite is still there"
check "$(sql -c "$TABLES")" "$before_tables" "0008 down: every table is still there (no history dropped)"
check "$(sql -c "$ROWS")" "$before_rows" "0008 down: every row is still there"
dm down > "$WORK/down1.out" 2>&1; rc=$?
check "$rc" 0 "0007 down runs"
check "$(sql -c "SELECT count(*) FROM pg_policy")" 0 "0007 down: no policy left"
check "$(sql -c "SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a WHERE c.relnamespace = 'lfh'::regnamespace AND pg_get_userbyid(a.grantee) IN ('lfh_app', 'lfh_worker', 'lfh_auth')")" 0 \
      "0007 down: no table grant left for lfh_app, lfh_worker or lfh_auth"
check "$(sql -c "SELECT count(*) FROM pg_proc WHERE oid IN (SELECT to_regprocedure(f) FROM unnest(ARRAY['lfh.join_link(uuid)', 'lfh.run_retention()', 'lfh.can_see_client(uuid)', 'lfh.approve_payment(uuid)']) f)")" 0 \
      "0007 down: its functions are gone"
check "$(sql -c "$TABLES")" "$before_tables" "0007 down: every table is still there (no history dropped)"
check "$(sql -c "$ROWS")" "$before_rows" "0007 down: every row is still there"
check "$(sql -c "SELECT has_table_privilege('lfh_backup', 'lfh.client', 'SELECT')")" "t" "0007 down: lfh_backup keeps its SELECT"
dm up > "$WORK/up.out" 2>&1; rc=$?
check "$rc" 0 "0007 to 0042 up run again after their downs"
check "$(sql -c "$SNAP")" "$full_snap" "0007 to 0042 up again: policies, grants, functions and triggers exactly as before"
check "$(sql -c "$FAMFN")/$(sql -c "$GUARDS")" "7/guardian_guard,link_guard" "0037 up again: its functions and guards"
check "$(sql -c "$ACCFN")/$(sql -c "$ACCTRG")/$(sql -c "$ACCOLD")/$(sql -c "$ACCKEEP")/$(sql -c "$ACCIDX")" "10/2/4/2/1/1/1" "0038 to 0041 up again: the functions, triggers, column, CHECK and index"
check "$(sql -c "$RECFN")/$(sql -c "$STEPIDX")/$(sql -c "$A1STEP")" "8/participant_recorded_by,step_client,step_live,step_participant/2/false" "0029 to 0036 up again: the functions and the indexes, and the ended steps still don't count"
check "$(sql -c "$AACFN")/$(sql -c "$AACIDX")/$(sql -c "$AACUNVALID")" "13/screening_one_open,screening_previous_appointment/0" "0025 to 0028 up again: the functions, the indexes (valid), every CHECK validated"
check "$(sql -c "$NEWFN")/$(sql -c "$PAIRS")/$(sql -c "$BYIDX")/$(sql -c "$UNVALID")" "15/link_open_pair/link_closed_by,link_identity_checked_by/0" \
      "0020 to 0024 up again: the functions, the indexes (valid) and every CHECK validated"
check "$(sql -c "$REFUSED")/$(parent_reads)" "refused/other/true/0" "up again: the answered request is as it was"
check "$(sql -c "$PSEAT")" 2 "0018 up again: both parent read functions"
check "$(sql -c "$LINKCHECK")" "true/true" "0017 up again: the link check is back in both functions"
check "$(sql -c "$LINKFN")/$(sql -c "$SETTING")" "t/t" "0014 up again: its function and the setting on"
check "$(sql -c "$TLINK")" "1/1" "0015 up again: its trigger and function"
check "$(sql -c "$STAFF")/$(sql -c "$SRCDEF")" "2/1/1/none" "0016 up again: its policies and function, and the source column without a default"
check "$(sql -c "SELECT count(*) FROM pg_constraint WHERE conrelid = 'lfh.notification'::regclass AND NOT convalidated")" 0 "0013 up again: every notification CHECK is validated"
check "$(sql -c "SELECT count(*) FROM pg_index WHERE indexrelid = 'lfh.notification_recovery_once'::regclass AND indisvalid AND indisunique")" 1 "0011 up again: the unique index is valid"
for v in 42 41 40 39 38 37 36 35 34 33 32 31 30 29 28 27 26 25 24 23 22 21 20 19 18 17 16 15 14 13 12 11 10; do dm down > "$WORK/down${v}b.out" 2>&1; done
dm down > "$WORK/down9b.out" 2>&1
dm down > "$WORK/down0b.out" 2>&1
dm down > "$WORK/down1b.out" 2>&1
dm down > "$WORK/down2.out" 2>&1; rc=$?
check "$([ "$rc" -ne 0 ] && echo refused)" "refused" "0006 down refuses (recovery note, SKILL.md §12.13)"
check "$(grep -c '0006 has no automatic undo' "$WORK/down2.out")" 1 "0006 down names its recovery note"
check "$(sql -c "SELECT count(*) FROM public.schema_migrations WHERE version = '0006'")" 1 "0006 is still recorded as applied"
check "$(sql -c "$TABLES")" "$before_tables" "after the refused undo every table is still there"
dm up > /dev/null 2>&1
