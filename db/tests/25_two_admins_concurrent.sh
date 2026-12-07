#!/usr/bin/env bash
# Two-admin rule under concurrency (SKILL.md §3.14; guardian finding 11, write skew): three active admins; two
# transactions at the same moment each disable a different admin -> exactly one commits, the other LF018, and
# two active admins remain. Without the lock in app_user_min_admins both would count 2 and both would pass.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
:as_owner
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
VALUES ('admin.3@example.invalid', 'admin', 'active', 'Admin Three', '$argon2id$test-only$x', now(), now());
SQL

disable() {  # $1 tag, $2 admin email
  worker "$1" as_admin 1 "test.try_seq(ARRAY[
    format('UPDATE lfh.app_user SET status = ''disabled'' WHERE id = %L', test.uid('$2')),
    'SET CONSTRAINTS ALL IMMEDIATE'])"
}
define() { disable d2 admin.2@example.invalid; disable d3 admin.3@example.invalid; }
run_workers 2 define
check "$(count_result ok)" 1 "finding 11: two admins disabled at the same moment -> exactly one change commits"
check "$(count_result 'LF018:-')" 1 "finding 11: the other gets LF018 (at least two active admins)"
check "$(sql -c "SELECT count(*) FROM lfh.app_user WHERE role = 'admin' AND status = 'active'")" 2 "finding 11: two active admins remain"
