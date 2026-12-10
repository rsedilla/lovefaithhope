#!/usr/bin/env bash
# The real undo steps, 0009's, 0008's and 0007's down sections, run once on this test's own clone (guardian finding 13).
# This is a test OF the undo, not a reset: the suite never resets with undo steps (ADR 0015). Checks:
#   down 0009 -> auth_code is back to 0007's one FOR ALL policy and table-level UPDATE grant; every table and row
#                still there (SKILL.md §12.13);
#   down 0008 -> check_invite() gone, every table and row still there (SKILL.md §12.13);
#   down 0007 -> no policy, no app/worker/auth table grant, no 0007 function; every table and row still there;
#   up 0007 + 0008 + 0009 -> policies, grants and functions exactly as before;
#   down four times -> the fourth step (0006) refuses with its recovery note and changes nothing.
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

before_snap=$(sql -c "$SNAP"); before_tables=$(sql -c "$TABLES"); before_rows=$(sql -c "$ROWS")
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
check "$rc" 0 "0007, 0008 and 0009 up run again after their downs"
check "$(sql -c "$SNAP")" "$before_snap" "0007 + 0008 + 0009 up again: policies, grants, functions and triggers exactly as before"
dm down > "$WORK/down9b.out" 2>&1
dm down > "$WORK/down0b.out" 2>&1
dm down > "$WORK/down1b.out" 2>&1
dm down > "$WORK/down2.out" 2>&1; rc=$?
check "$([ "$rc" -ne 0 ] && echo refused)" "refused" "0006 down refuses (recovery note, SKILL.md §12.13)"
check "$(grep -c '0006 has no automatic undo' "$WORK/down2.out")" 1 "0006 down names its recovery note"
check "$(sql -c "SELECT count(*) FROM public.schema_migrations WHERE version = '0006'")" 1 "0006 is still recorded as applied"
check "$(sql -c "$TABLES")" "$before_tables" "after the refused undo every table is still there"
dm up > /dev/null 2>&1
