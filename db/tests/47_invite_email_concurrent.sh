#!/usr/bin/env bash
# Two writes at the same moment around migration 0042 (ADR 0071, ADR 0072; DM 4.7): a new code against an email change,
# a code being used against an email change, and the same emailed code used from two tabs. Whoever is first, no live code
# is left for an address that is no longer on record, nothing deadlocks, and one password is saved.
. "$(dirname "$0")/_concurrent.sh"
gid() { echo "00000000-0000-7000-8000-0000000047$1"; }
contact() { sql -c "INSERT INTO lfh.guardian (id, full_name, contact_email, created_by_user_id)
                    VALUES ('$(gid "$1")', 'Synthetic Contact $1', '$2', test.uid('admin.1@example.invalid'))" > /dev/null; }
parent() { sql -c "INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
                   VALUES ('$1', 'parent', 'active', 'Synthetic Parent', '\$argon2id\$x', now(), now())" > /dev/null; }
live() { sql -c "SELECT count(*) FROM lfh.link_invite WHERE guardian_id = '$(gid "$1")' AND consumed_at IS NULL AND voided_at IS NULL"; }
email() { sql -c "SELECT coalesce(contact_email, '-') || '/' || (user_id IS NOT NULL) FROM lfh.guardian WHERE id = '$(gid "$1")'"; }
errors() { cat "$WORK"/*.out | grep -c ERROR; }
end_of() { grep -h "^END $1 " "$WORK/$1.out" | awk '{print $3}'; }
# worker() knows only the seed actors: this one signs in as any parent account. $1 tag, $2 email, $3 expression.
as_parent() {
  sql -f - > "$WORK/$1.out" 2>&1 <<SQL &
SET SESSION AUTHORIZATION lfh_app; SELECT test.actor('$2');
BEGIN;
SELECT pg_advisory_xact_lock_shared(42);
SELECT 'START $1 ' || extract(epoch FROM clock_timestamp());
SELECT 'RESULT $1 ' || ($3);
SELECT 'END $1 ' || extract(epoch FROM clock_timestamp());
SELECT pg_sleep(1);
COMMIT;
SQL
  PIDS="$PIDS $!"
}
# In part 1 both writes succeed, so run_workers' own proof (a refused worker waited) does not cover them: the second one
# must have waited for the first one's uncommitted write.
waited() { awk -v a="$(end_of "$1")" -v b="$(end_of "$2")" 'BEGIN{d = a - b; if (d < 0) d = -d; print (d >= 0.8) ? "waited" : "did not wait"}'; }

# 1. The office makes a code while the office changes the email. Both are done, one after the other. The code survives
#    only if it was made after the change, so a live code always belongs to the address on record. Round 12 gives the code
#    a head start and round 13 the change, so both orders are played every time.
after() { echo "CASE WHEN pg_sleep($1) IS NOT NULL THEN $2 END"; }   # the same expression, started a moment later
for r in 11 12 13; do
  contact "$r" "old.$r@example.invalid"
  round() {
    worker make   as_coordinator 1 "$(after "$([ "$r" = 13 ] && echo 0.2 || echo 0)" "CASE WHEN lfh.create_invite('$(gid "$r")', test.h('made-$r'), now() + interval '1 day') IS NOT NULL THEN 'ok' ELSE 'refused' END")"
    worker change as_admin       1 "$(after "$([ "$r" = 12 ] && echo 0.2 || echo 0)" "replace(lfh.set_contact_email('$(gid "$r")', 'new.$r@example.invalid'), 'done', 'ok')")"
  }
  rm -f "${WORK:?}"/*.out
  run_workers 2 round
  made_last=$(awk -v m="$(end_of make)" -v c="$(end_of change)" 'BEGIN{print (m > c) ? 1 : 0}')
  check "$(count_result ok)/$(errors)/$(waited make change)/$(email "$r")/$(live "$r")" "2/0/waited/new.$r@example.invalid/false/$made_last" \
        "a new code and an email change at once ($r): a code made first is voided, one made after is live"
done

# 2. A parent uses the code while the office changes the email. One of them wins, no deadlock. The same head starts.
for r in 21 22 23; do
  contact "$r" "use.$r@example.invalid"; parent "use.$r@example.invalid"
  sql -c "INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id)
          VALUES ('$(gid "$r")', test.h('use-$r'), now() + interval '1 day', test.uid('admin.1@example.invalid'))" > /dev/null
  round() {
    as_parent use "use.$r@example.invalid" "$(after "$([ "$r" = 23 ] && echo 0.2 || echo 0)" "replace(lfh.consume_invite(test.h('use-$r'))::text, 'linked', 'ok')")"
    worker change as_admin 1 "$(after "$([ "$r" = 22 ] && echo 0.2 || echo 0)" "replace(lfh.set_contact_email('$(gid "$r")', 'new.$r@example.invalid'), 'done', 'ok')")"
  }
  rm -f "${WORK:?}"/*.out
  run_workers 2 round
  check "$(count_result ok)/$(count_result 'invalid|has_account')/$(errors)/$(live "$r")" "1/1/0/0" "a code used and an email change at once ($r): one wins, the other hears why"
  check "$(email "$r" | grep -cE "^(-/true|new.$r@example.invalid/false)$")" 1 "... and the record is linked, or has the new email, never both ($r)"
done

# 3. The same emailed code from two tabs, with two passwords.
sql -f - > /dev/null <<'SQL'
INSERT INTO lfh.app_user (id, email, role, status, display_name)
VALUES ('00000000-0000-7000-8000-000000004731', 'tabs@example.invalid', 'parent', 'pending_verification', 'Not given yet');
INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, expires_at)
VALUES ('00000000-0000-7000-8000-000000004732', '00000000-0000-7000-8000-000000004731', 'verify_email', test.h('tabs'), now() + interval '15 minutes');
SQL
round() {
  for t in one two; do
    worker "$t" as_auth 1 "CASE WHEN lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004732', '\$argon2id\$$t', 'Tab $t') THEN 'ok' ELSE 'refused' END"
  done
}
rm -f "${WORK:?}"/*.out
run_workers 2 round
winner=$(grep -h '^RESULT' "$WORK"/*.out | awk '$3=="ok"{print $2}')
check "$(count_result ok)/$(count_result refused)/$(errors)" "1/1/0" "the same emailed code from two tabs: one saves"
check "$(sql -c "SELECT password_hash || '/' || display_name FROM lfh.app_user WHERE email = 'tabs@example.invalid'")" "\$argon2id\$$winner/Tab $winner" \
      "and the password and the name are both the winner's"
