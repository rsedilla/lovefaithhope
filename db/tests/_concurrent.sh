# Shared helpers for the concurrency tests (sourced by db/tests/2*.sh; CLAUDE.md cases 6 and 7 "must run
# concurrently"). Each worker is its own psql process and transaction:
#   BEGIN -> wait at a barrier (shared advisory lock 42) -> its statements -> pg_sleep(hold) -> COMMIT
# A controller holds advisory lock 42 until every worker is waiting on it, then releases it, so all workers
# start together and every write is still uncommitted while the others run theirs. The database decides.
# The barrier is the one-key advisory lock 42 (classid 0, objsubid 1); the booking write keys (DM 3.1) use the
# two-key form (objsubid 2), so the barrier's pg_locks counts never include them.
# Environment from run.sh: PSQL, PGHOST, PGPORT, TESTDB.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="${LOGDIR:-C:/Users/SOIT/lfh-tools/logs}/conc_${TESTDB}"
rm -rf "$WORK"; mkdir -p "$WORK"

sql() { (cd "$HERE" && "$PSQL" -X -q -At -v ON_ERROR_STOP=1 -U postgres -d "$TESTDB" "$@"); }

# setup: run a psql script (stdin) once, before the workers. Its NOTICE lines (ok / not ok) are kept.
setup() { sql -f - 2>&1; }

# worker <tag> <actor-macro> <hold-seconds> <sql-expression returning text>
# Prints "RESULT <tag> <value>" into $WORK/<tag>.out. The expression usually is test.try_sql(...) / try_seq(...).
worker() {
  local tag="$1" actor="$2" hold="$3" expr="$4"
  sql -f - > "$WORK/$tag.out" 2>&1 <<SQL &
\\ir _actors.psql
:$actor
BEGIN;
SELECT pg_advisory_xact_lock_shared(42);
SELECT 'START $tag ' || extract(epoch FROM clock_timestamp());
SELECT 'RESULT $tag ' || ($expr);
SELECT 'END $tag ' || extract(epoch FROM clock_timestamp());
SELECT pg_sleep($hold);
COMMIT;
SQL
  PIDS="$PIDS $!"
}

# run_workers <n> <define-workers-function>: start the barrier, the workers, release, wait.
run_workers() {
  local n="$1" define="$2"
  PIDS=""
  sql -c "DO \$\$ BEGIN
            PERFORM pg_advisory_lock(42);
            FOR i IN 1..600 LOOP
              EXIT WHEN (SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid = 42 AND objsubid = 1 AND NOT granted) >= $n;
              PERFORM pg_sleep(0.05);
            END LOOP;
            PERFORM pg_sleep(0.2);
            PERFORM pg_advisory_unlock(42);
          END \$\$;" > "$WORK/controller.out" 2>&1 &
  local ctl=$!
  local i
  for i in $(seq 1 100); do
    [ "$(sql -c "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid = 42 AND objsubid = 1 AND granted")" -ge 1 ] && break
    sleep 0.1
  done
  "$define"
  wait $ctl
  local p; for p in $PIDS; do wait "$p"; done
  cat "$WORK"/*.out | grep -E 'RESULT|ERROR' | sed 's/^/  # /'
  # Proof of overlap: every worker passed the barrier within 0.5 s, and every refused worker was blocked by
  # another worker's uncommitted write (its statement took >= 0.8 s; each worker holds its write for 1 s).
  local stats
  stats=$(cat "$WORK"/*.out | grep -h -E '^(START|END|RESULT) ' | awk -v n="$n" '
    $1=="START"{s[$2]=$3} $1=="END"{e[$2]=$3} $1=="RESULT"{r[$2]=$3}
    END{ c=0; mn=""; mx=""; bad=0; nref=0
         for (t in s){ c++; if(mn==""||s[t]<mn)mn=s[t]; if(mx==""||s[t]>mx)mx=s[t]
                       if (r[t]!="ok"){ nref++; if (e[t]-s[t] < 0.8) bad++ } }
         printf "%d %.3f %d %d", c, mx-mn, nref, bad }')
  set -- $stats
  if [ "$1" -eq "$n" ] && awk -v s="$2" 'BEGIN{exit !(s < 0.5)}' && [ "$4" -eq 0 ]; then
    ok "concurrency: $n workers started together (spread $2 s); all $3 refused ones waited on an uncommitted write"
  else
    not_ok "concurrency: no proven overlap (started $1 of $n, spread $2 s, refused $3, refused without waiting $4)"
  fi
}

results() { cat "$WORK"/*.out | grep -h '^RESULT ' | awk '{print $3}'; }
count_result() { results | grep -c -E "^($1)\$"; }

ok()     { echo "NOTICE:  ok - $1"; }
not_ok() { echo "NOTICE:  not ok - $1"; }
check()  { if [ "$1" = "$2" ]; then ok "$3"; else not_ok "$3 (got $1, want $2)"; fi; }
