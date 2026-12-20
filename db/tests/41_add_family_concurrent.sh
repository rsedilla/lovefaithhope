#!/usr/bin/env bash
# The same family saved twice at the same moment, and other writes that meet (ADR 0054 Decisions 2, 3 and 5; migration
# 0037): exactly one is saved and the other hears why. Every round runs concurrently: each worker keeps its write
# uncommitted for a second, so the database decides. Synthetic only.
. "$(dirname "$0")/_concurrent.sh"

DEADLOCKS=0
answer() { echo "replace(($1)::text, 'done', 'ok')"; }
# add <guardian SQL> <name> <email SQL> <phone SQL> <client SQL> <given SQL> <family SQL> <birth date SQL>
add() { answer "(SELECT answer FROM lfh.add_family($1, $2, $3, $4, $5, $6, $7, $8, 'mother', true, NULL))"; }
guardians() { sql -c "SELECT count(*) FROM lfh.guardian WHERE full_name LIKE '$1%'"; }
clients() { sql -c "SELECT count(*) FROM lfh.client WHERE lower(family_name) LIKE '$1%'"; }
run() { rm -f "$WORK"/*.out; run_workers 2 round; DEADLOCKS=$((DEADLOCKS + $(cat "$WORK"/*.out | grep -c '40P01'))); }

# 1. The whole family from two tabs.
round() {
  worker tab1 as_coordinator 1 "$(add NULL "'Race Uno'" "'race1@example.test'" "'+639170000101'" NULL "'Kid'" "'Uno'" "'2019-01-01'")"
  worker tab2 as_admin       1 "$(add NULL "'Race Uno'" "'race1@example.test'" "'+639170000101'" NULL "'Kid'" "'Uno'" "'2019-01-01'")"
}
run
check "$(count_result ok)/$(count_result match_found)/$(guardians 'Race Uno')/$(clients uno)" "1/1/1/1" "the same family twice at once: one is saved, the other finds it"

# 2. Only the child is the same, typed another way.
round() {
  worker one as_coordinator 1 "$(add NULL "'Race Dos A'" NULL "'+639170000102'" NULL "'Kid'" "'Dos'" "'2019-01-01'")"
  worker two as_admin       1 "$(add NULL "'Race Dos B'" NULL "'+639170000103'" NULL "'KID '" "'dos'" "'2019-01-01'")"
}
run
check "$(count_result ok)/$(count_result match_found)/$(guardians 'Race Dos')/$(clients dos)" "1/1/1/1" "the same child with two contacts at once: one is saved"

# 3. Only the phone is the same; then only the email.
round() {
  worker one as_coordinator 1 "$(add NULL "'Race Tres A'" "'tres.a@example.test'" "'+639170000104'" NULL "'Kid'" "'Tresa'" "'2019-01-01'")"
  worker two as_admin       1 "$(add NULL "'Race Tres B'" "'tres.b@example.test'" "'+639170000104'" NULL "'Kid'" "'Tresb'" "'2019-01-01'")"
}
run
check "$(count_result ok)/$(count_result match_found)/$(guardians 'Race Tres')/$(clients tres)" "1/1/1/1" "the same phone at once: one is saved"
round() {
  worker one as_coordinator 1 "$(add NULL "'Race Cuatro A'" "'cuatro@example.test'" NULL NULL "'Kid'" "'Cuatroa'" "'2019-01-01'")"
  worker two as_admin       1 "$(add NULL "'Race Cuatro B'" "'cuatro@example.test'" "'+639170000105'" NULL "'Kid'" "'Cuatrob'" "'2019-01-01'")"
}
run
check "$(count_result ok)/$(count_result match_found)/$(guardians 'Race Cuatro')/$(clients cuatro)" "1/1/1/1" "the same email at once: one is saved"

# 4. A new contact and one on record, with the same child.
sql -c "INSERT INTO lfh.guardian (full_name, contact_email, created_by_user_id) SELECT 'Race Known', 'known@example.test', id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'" > /dev/null
KNOWN="test.known()"
sql -c "CREATE FUNCTION test.known() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS \$\$ SELECT id FROM lfh.guardian WHERE contact_email = 'known@example.test' \$\$" > /dev/null
round() {
  worker one as_coordinator 1 "$(add NULL "'Race Cinco'" "'cinco@example.test'" "'+639170000106'" NULL "'Kid'" "'Cinco'" "'2019-01-01'")"
  worker two as_admin       1 "$(add "$KNOWN" NULL NULL NULL NULL "'Kid'" "'Cinco'" "'2019-01-01'")"
}
run
check "$(count_result ok)/$(count_result match_found)/$(clients cinco)" "1/1/1" "a new contact and a known one with the same child at once: one child"

# 5. The same two people linked from two tabs.
round() {
  worker one as_coordinator 1 "$(add "$KNOWN" NULL NULL NULL "test.cid('A1')" NULL NULL NULL)"
  worker two as_admin       1 "$(add "$KNOWN" NULL NULL NULL "test.cid('A1')" NULL NULL NULL)"
}
run
check "$(count_result ok)/$(count_result already_linked)" "1/1" "the same link twice at once: one is made"

# 6. A parent's request confirmed while the office adds the same child. The office saw the request and said it is
# another child, but not the record the confirm makes of it.
sql -f - > /dev/null <<'SQL'
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004101', 'Kid', 'Seis', date '2019-01-01', test.uid('parent.a@example.invalid'));
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004102', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000004101', 'mother', 'pending', test.uid('parent.a@example.invalid'));
SQL
round() {
  worker confirm as_coordinator 1 "$(answer "lfh.confirm_link_request('00000000-0000-7000-8000-000000004102', 1, NULL)")"
  worker add     as_admin       1 "$(answer "(SELECT answer FROM lfh.add_family(NULL, 'Race Seis', NULL, '+639170000107', NULL, 'Kid', 'Seis', '2019-01-01', 'mother', false, ARRAY['00000000-0000-7000-8000-000000004102']::uuid[]))")"
}
run
check "$(count_result ok)/$(count_result match_found)" "1/1" "a request confirmed and the same child added at once: the second one finds the first"

# 7. Two corrections from the same page.
V=$(sql -c "SELECT lfh.row_version(updated_at) FROM lfh.client WHERE id = test.cid('B1')")
round() {
  worker one as_coordinator 1 "$(answer "lfh.correct_client(test.cid('B1'), '$V', 'One', 'B1', '2018-01-01')")"
  worker two as_admin       1 "$(answer "lfh.correct_client(test.cid('B1'), '$V', 'Two', 'B1', '2018-02-02')")"
}
run
check "$(count_result ok)/$(count_result changed)" "1/1" "two corrections of one client at once: one is saved, the other hears it changed"
V=$(sql -c "SELECT lfh.row_version(updated_at) FROM lfh.guardian WHERE id = $KNOWN")
round() {
  worker one as_coordinator 1 "$(answer "lfh.correct_contact($KNOWN, '$V', 'Race Known One', NULL)")"
  worker two as_admin       1 "$(answer "lfh.correct_contact($KNOWN, '$V', 'Race Known Two', NULL)")"
}
run
check "$(count_result ok)/$(count_result changed)" "1/1" "two corrections of one contact at once: one is saved, the other hears it changed"
check "$DEADLOCKS" 0 "no deadlock in any round"
