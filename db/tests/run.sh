#!/usr/bin/env bash
# Builds a fresh test database and runs every database test (DM §10; CLAUDE.md Definition of Done).
#   bootstrap (infra/bootstrap.sql) -> dbmate up -> seeds -> test helpers = base database
#   then, per test file, a clone of the base (CREATE DATABASE ... TEMPLATE), so tests never share state and
#   no undo step is ever run (ADR 0015).
# Usage:  bash db/tests/run.sh            (all tests)
#         bash db/tests/run.sh 15         (only files whose name starts with 15)
#         REPEAT=30 bash db/tests/run.sh 21   (run the chosen files 30 times on one base, e.g. a race test)
# Settings (environment): PG_BIN (PostgreSQL 18 bin dir), PGPORT (default 5433), DBMATE (dbmate binary).
# Throwaway passwords are generated per run and never written to the repository.
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-C:/Users/SOIT/lfh-tools/pgsql18/bin}"
DBMATE="${DBMATE:-C:/Users/SOIT/lfh-tools/bin/dbmate.exe}"
PGHOST=127.0.0.1
PGPORT="${PGPORT:-5433}"
FILTER="${1:-}"
LOGDIR="${LOGDIR:-C:/Users/SOIT/lfh-tools/logs}"
BASE=lfh_t_base

if [ "$PGPORT" = "5432" ]; then
  echo "Refusing to run on port 5432 (not the project's test cluster)." >&2
  exit 2
fi
PSQL="$PG_BIN/psql.exe"; [ -x "$PSQL" ] || PSQL="$PG_BIN/psql"
"$PSQL" --version | grep -q ' 18\.' || { echo "psql at $PG_BIN is not PostgreSQL 18" >&2; exit 2; }
mkdir -p "$LOGDIR"
export PGHOST PGPORT PSQL

su_sql() { "$PSQL" -X -q -v ON_ERROR_STOP=1 -U postgres -d "${2:-postgres}" -c "$1"; }
rand() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# 0. Drop databases left by an earlier run (only our own lfh_t_* names).
for db in $("$PSQL" -X -At -U postgres -d postgres -c "SELECT datname FROM pg_database WHERE datname LIKE 'lfh\_t\_%'"); do
  su_sql "DROP DATABASE \"$db\" WITH (FORCE)" >/dev/null
done

# 1. Base database: bootstrap, migrations, seeds, helpers.
OWNER_PW="$(rand)"
"$PSQL" -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -v dbname="$BASE" \
  -v owner_pw="$OWNER_PW" -v app_pw="$(rand)" -v worker_pw="$(rand)" -v auth_pw="$(rand)" -v backup_pw="$(rand)" \
  -f "$REPO/infra/bootstrap.sql" > "$LOGDIR/bootstrap.log" 2>&1 || { cat "$LOGDIR/bootstrap.log"; echo "BUILD FAILED: bootstrap"; exit 1; }
DATABASE_URL="postgres://lfh_owner:$OWNER_PW@$PGHOST:$PGPORT/$BASE?sslmode=disable" \
  "$DBMATE" --migrations-dir "$REPO/db/migrations" --no-dump-schema up > "$LOGDIR/migrate.log" 2>&1 \
  || { cat "$LOGDIR/migrate.log"; echo "BUILD FAILED: dbmate up"; exit 1; }
for f in "$REPO"/db/seeds/*.sql; do
  "$PSQL" -X -q -v ON_ERROR_STOP=1 -1 -U lfh_owner -d "$BASE" -f "$f" > "$LOGDIR/seed.log" 2>&1 \
    || { cat "$LOGDIR/seed.log"; echo "BUILD FAILED: seed $f"; exit 1; }
done
"$PSQL" -X -q -v ON_ERROR_STOP=1 -U postgres -d "$BASE" -f "$HERE/_helpers.sql" > "$LOGDIR/helpers.log" 2>&1 \
  || { cat "$LOGDIR/helpers.log"; echo "BUILD FAILED: helpers"; exit 1; }
echo "Base database built: bootstrap + $(grep -c '^Applied' "$LOGDIR/migrate.log") migrations + seeds + helpers."

# A clone per test. Database-level privileges are not copied by TEMPLATE, so they are set again (bootstrap).
clone() {
  su_sql "CREATE DATABASE \"$1\" OWNER lfh_owner TEMPLATE \"$BASE\"" >/dev/null
  su_sql "REVOKE CONNECT, TEMPORARY ON DATABASE \"$1\" FROM PUBLIC; GRANT CONNECT ON DATABASE \"$1\" TO lfh_owner, lfh_app, lfh_worker, lfh_auth, lfh_backup" >/dev/null
}

TOTAL_OK=0; TOTAL_FAIL=0; FAILED_FILES=""
report() {  # $1 = test name, $2 = log file, $3 = exit code
  local ok fail
  ok=$(grep -c 'NOTICE:  ok - ' "$2"); fail=$(grep -c 'not ok - ' "$2")
  if [ "$3" -ne 0 ]; then fail=$((fail + 1)); echo "  ERROR: $1 stopped early (exit $3), see $2"; grep -m3 'ERROR' "$2" | sed 's/^/    /'; fi
  TOTAL_OK=$((TOTAL_OK + ok)); TOTAL_FAIL=$((TOTAL_FAIL + fail))
  printf '%-44s ok %3d   not ok %3d\n' "$1" "$ok" "$fail"
  grep 'not ok - ' "$2" | sed 's/^.*not ok - /    not ok - /'
  [ "$fail" -eq 0 ] || FAILED_FILES="$FAILED_FILES $1"
}

N=0
REPEAT="${REPEAT:-1}"
FILES=()
for r in $(seq 1 "$REPEAT"); do FILES+=("$HERE"/[0-9]*.sql "$HERE"/[0-9]*.sh); done
for f in "${FILES[@]}"; do
  [ -e "$f" ] || continue
  name="$(basename "$f")"
  case "$name" in "$FILTER"*) ;; *) continue ;; esac
  N=$((N + 1)); db="lfh_t_$N"; log="$LOGDIR/${name%.*}.log"
  [ "$REPEAT" -gt 1 ] && log="$LOGDIR/${name%.*}.$N.log"   # keep each round's log
  clone "$db"
  if [ "${name##*.}" = "sql" ]; then
    (cd "$HERE" && "$PSQL" -X -q -v ON_ERROR_STOP=1 -U postgres -d "$db" -f "$name") > "$log" 2>&1; rc=$?
  else
    # .sh tests get the clone name; the undo test also needs dbmate and this run's throwaway owner password.
    TESTDB="$db" DBMATE="$DBMATE" MIGRATIONS_DIR="$REPO/db/migrations" LFH_TEST_OWNER_PW="$OWNER_PW"       bash "$f" > "$log" 2>&1; rc=$?
  fi
  report "$name" "$log" "$rc"
  su_sql "DROP DATABASE \"$db\" WITH (FORCE)" >/dev/null
done

# File check (DM §10, ADR 0009 / 0015 follow-ups): no DROP TABLE or DROP COLUMN in any up or down section.
DROPS=$(grep -n -i -E 'DROP[[:space:]]+(TABLE|COLUMN)|DROP[[:space:]]+SCHEMA' "$REPO"/db/migrations/*.sql "$REPO"/infra/bootstrap.sql || true)
if [ -z "$DROPS" ]; then
  echo "file check: no DROP TABLE / DROP COLUMN / DROP SCHEMA in migrations    ok"; TOTAL_OK=$((TOTAL_OK + 1))
else
  echo "file check: DROP of a table, column or schema found    not ok"; echo "$DROPS" | sed 's/^/    /'; TOTAL_FAIL=$((TOTAL_FAIL + 1))
fi

su_sql "DROP DATABASE \"$BASE\" WITH (FORCE)" >/dev/null
echo "----"
echo "files: $N   ok: $TOTAL_OK   not ok: $TOTAL_FAIL"
[ "$TOTAL_FAIL" -eq 0 ] || { echo "FAILED:$FAILED_FILES"; exit 1; }
