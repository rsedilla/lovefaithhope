#!/usr/bin/env bash
# Cool-down under concurrent guesses (ADR 0015 Decision 2; SKILL.md §3.18; DM 1.1 "Second factor at sign-in",
# §10 "Concurrent guesses"): 10 wrong second-factor codes from 10 connections at the same moment, no earlier
# failures -> exactly 5 mfa_failed rows, one lockout_started, and the other 5 attempts stop at step 2 with a
# cooldown_refused row. Each worker runs the DM's lfh_auth transaction: lock the account row (FOR UPDATE OF u),
# read auth_cooldown_until() in a separate statement, then log. The code check itself is the auth module's job;
# here every code is wrong.
. "$(dirname "$0")/_concurrent.sh"

setup <<'SQL'
\ir _actors.psql
:as_owner
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('t1-session'), test.uid('therapist.1@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
SQL

# The worker body is psql (needs \gset / \if), so it doesn't use worker(); same barrier and output format.
guess() {  # $1 tag
  sql -f - > "$WORK/$1.out" 2>&1 <<SQL &
\\ir _actors.psql
:as_auth
BEGIN;
SELECT pg_advisory_xact_lock_shared(42);
SELECT 'START $1 ' || extract(epoch FROM clock_timestamp());
SET LOCAL lock_timeout = '20s';
-- 1. Lock the account row of the session's user.
SELECT u.id AS uid FROM lfh.user_session s
JOIN lfh.app_user  u ON u.id = s.user_id
JOIN lfh.staff_mfa m ON m.user_id = u.id
WHERE s.id_hash = test.h('t1-session')
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND u.status = 'active' AND u.role <> 'parent'
FOR UPDATE OF u \\gset
-- 2. Read the cool-down in a separate statement.
SELECT lfh.auth_cooldown_until(:'uid') IS NOT NULL AS cooling \\gset
\\if :cooling
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id) VALUES (:'uid', 'cooldown_refused', :'uid');
  SELECT 'RESULT $1 refused';
\\else
  -- 4a. Wrong code: log it, then check whether this failure started the cool-down.
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id) VALUES (:'uid', 'mfa_failed', :'uid');
  SELECT lfh.auth_cooldown_until(:'uid') IS NOT NULL AS started \\gset
  \\if :started
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id) VALUES (:'uid', 'lockout_started', :'uid');
  \\endif
  SELECT 'RESULT $1 failed';
\\endif
SELECT 'END $1 ' || extract(epoch FROM clock_timestamp());
SELECT pg_sleep(0.3);
COMMIT;
SQL
  PIDS="$PIDS $!"
}
define() { local i; for i in $(seq 1 10); do guess "g$i"; done; }
run_workers 10 define >/dev/null   # the overlap line assumes 1 s holds; this test checks the order instead
cat "$WORK"/*.out | grep -E '^RESULT|ERROR' | sed 's/^/  # /'
check "$(cat "$WORK"/*.out | grep -c '^START ')" 10 "cool-down: 10 attempts started together"
check "$(count_result failed)" 5 "cool-down: 10 concurrent wrong codes -> exactly 5 are checked and logged"
check "$(count_result refused)" 5 "cool-down: the other 5 are refused at step 2 without checking the code"
check "$(sql -c "SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('therapist.1@example.invalid') AND kind = 'mfa_failed'")" 5 \
      "cool-down: exactly 5 mfa_failed rows"
check "$(sql -c "SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('therapist.1@example.invalid') AND kind = 'lockout_started'")" 1 \
      "cool-down: exactly one lockout_started row"
check "$(sql -c "SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('therapist.1@example.invalid') AND kind = 'cooldown_refused'")" 5 \
      "cool-down: 5 cooldown_refused rows (they never count toward the cool-down)"
