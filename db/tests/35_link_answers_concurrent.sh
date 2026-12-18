#!/usr/bin/env bash
# Two answers at once, an answer and a withdrawal at once, an answer and an edit at once: exactly one wins and the
# other is told so (ADR 0051; design/staff-dashboard/child-links-spec.md CL-66 to CL-69; migration 0020). Also two
# requests sent at once at the daily limit, and two confirms of the same new child at once. Every round runs
# concurrently: each worker keeps its write uncommitted for a second, so the database decides.
. "$(dirname "$0")/_concurrent.sh"

# One waiting request per round. $1 = last two digits of the client ID, $2 = family name, $3 = parent email.
request() {
  sql -f - > /dev/null <<SQL
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('$(cid "$1")', 'Kid', '$2', date '2020-02-02', test.uid('$3'));
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
VALUES ('$(lid "$1")', test.gid('$3'), '$(cid "$1")', 'mother', 'pending', test.uid('$3'));
SQL
}
cid() { echo "00000000-0000-7000-8000-0000000035$1"; }
lid() { echo "00000000-0000-7000-8000-0000000036$1"; }
state() { sql -c "SELECT status FROM lfh.guardian_client_link WHERE id = '$(lid "$1")'"; }
answer() { echo "replace(($1)::text, 'done', 'ok')"; }
A=parent.a@example.invalid

# 1. Confirm and don't approve, at the same moment.
request 01 Uno $A
round() {
  worker confirm as_coordinator 1 "$(answer "lfh.confirm_link_request('$(lid 01)', 1, NULL)")"
  worker refuse  as_admin       1 "$(answer "lfh.refuse_link_request('$(lid 01)', 1, 'other')")"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result answered)" "1/1" "two answers at once: one is done, the other hears it was answered"
check "$(sql -c "SELECT count(*) FROM lfh.notification WHERE link_id = '$(lid 01)' AND channel = 'email'")" 1 "and one email is queued"

# 2. A direct link twice (two tabs).
request 02 Dos $A
round() {
  worker tab1 as_coordinator 1 "$(answer "lfh.link_request_to_client('$(lid 02)', 1, test.cid('B1'), true)")"
  worker tab2 as_coordinator 1 "$(answer "lfh.link_request_to_client('$(lid 02)', 1, test.cid('B1'), true)")"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result answered)" "1/1" "the same direct link from two tabs: one is done"
check "$(sql -c "SELECT count(*) FROM lfh.guardian_client_link WHERE client_id = test.cid('B1') AND guardian_id = test.gid('$A')")" 1 "the parent is linked once"

# 3. A direct link and a withdrawal.
request 03 Tres $A
round() {
  worker link     as_coordinator 1 "$(answer "lfh.link_request_to_client('$(lid 03)', 1, '00000000-0000-7000-8000-000000003590', true)")"
  worker withdraw as_parent_a    1 "$(answer "lfh.withdraw_own_request('$(cid 03)')")"
}
sql -c "INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
        VALUES ('00000000-0000-7000-8000-000000003590', 'Kid', 'Held', date '2020-02-02', test.uid('coordinator@example.invalid'))" > /dev/null
rm -f "$WORK"/*.out
run_workers 2 round
linked=$(sql -c "SELECT count(*) FROM lfh.guardian_client_link WHERE client_id = '00000000-0000-7000-8000-000000003590'")
check "$(count_result ok)/$(count_result 'answered|withdrawn')" "1/1" "an answer and a withdrawal at once: one is done, the other hears why not"
check "$(state 03)/$linked" "$([ "$(grep -h '^RESULT link' "$WORK/link.out" | awk '{print $3}')" = ok ] && echo duplicate/1 || echo withdrawn/0)" \
      "the request and the link agree on who won (both or neither)"

# 4. Don't approve and an edit. Whoever is first, the clinic's answer is never applied to details it didn't see.
request 04 Cuatro $A
round() {
  worker refuse as_coordinator 1 "$(answer "lfh.refuse_link_request('$(lid 04)', 1, 'other')")"
  worker edit   as_parent_a    1 "test.try_sql(\$\$UPDATE lfh.client SET given_name = 'Kidd' WHERE id = '$(cid 04)'\$\$)"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result 'changed|LF042:-')" "1/1" "an answer and an edit at once: the answer is refused as changed, or the edit as answered"
check "$(sql -c "SELECT c.given_name || '/' || l.status FROM lfh.client c JOIN lfh.guardian_client_link l ON l.client_id = c.id WHERE c.id = '$(cid 04)'" | grep -cE '^(Kid/refused|Kidd/pending)$')" 1 \
      "never the new details with the old answer"

# 5. Two parents sent the same new child; both are confirmed as new at once.
request 05 Cinco $A
request 06 Cinco parent.b@example.invalid
round() {
  worker first  as_coordinator 1 "$(answer "lfh.confirm_link_request('$(lid 05)', 1, NULL)")"
  worker second as_admin       1 "$(answer "lfh.confirm_link_request('$(lid 06)', 1, NULL)")"
}
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result match_found)" "1/1" "the same child confirmed twice at once: the second one finds the first one's record (CL-69)"

# 6. Two requests at once when only one more is allowed today.
n=$(sql -c "SELECT count(*) + 1 FROM lfh.guardian_client_link WHERE requested_by_user_id = test.uid('$A') AND identity_checked_at IS NULL")
sql -c "UPDATE lfh.clinic_setting SET link_requests_per_day = $n" > /dev/null
send() {  # $1 tag, $2 client suffix
  worker "$1" as_parent_a 1 "test.try_seq(ARRAY[
    \$\$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('$(cid "$2")', 'Kid', '$1', date '2020-02-02', test.uid('$A'))\$\$,
    \$\$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id) VALUES (test.gid('$A'), '$(cid "$2")', 'mother', 'pending', test.uid('$A'))\$\$])"
}
round() { send one 07; send two 08; }
rm -f "$WORK"/*.out
run_workers 2 round
check "$(count_result ok)/$(count_result 'LF041:-')" "1/1" "two requests at once at the limit: one is sent, the other gets LF041"
check "$(cat "$WORK"/*.out | grep -c '40P01')" 0 "no deadlock"
