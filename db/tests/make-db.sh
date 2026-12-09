#!/usr/bin/env bash
# Builds one throwaway database for the API and browser tests: bootstrap (infra/bootstrap.sql) -> dbmate up ->
# seeds, the same base as run.sh but without the SQL test helpers. Writes the connection settings, with
# passwords made for this run only, to the env file given as $2. Synthetic data only (SKILL.md §1.3, §12.12).
# Usage:  bash db/tests/make-db.sh lfh_api_test apps/api/dist-test/test-db.env
# Settings (environment): PG_BIN, PGPORT (default 5433), DBMATE, as in run.sh. Refuses port 5432.
set -euo pipefail

NAME="${1:?database name}"
OUT="${2:?env file to write}"
case "$NAME" in lfh_api_*|lfh_web_*) ;; *) echo "make-db: name must start with lfh_api_ or lfh_web_" >&2; exit 2 ;; esac

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-C:/Users/SOIT/lfh-tools/pgsql18/bin}"
DBMATE="${DBMATE:-C:/Users/SOIT/lfh-tools/bin/dbmate.exe}"
PGHOST=127.0.0.1
PGPORT="${PGPORT:-5433}"
LOGDIR="${LOGDIR:-$(dirname "$OUT")}"
export PGHOST PGPORT

if [ "$PGPORT" = "5432" ]; then
  echo "make-db: refusing port 5432 (not the project's test cluster)." >&2
  exit 2
fi
PSQL="$PG_BIN/psql.exe"; [ -x "$PSQL" ] || PSQL="$PG_BIN/psql"
"$PSQL" --version | grep -q ' 18\.' || { echo "make-db: psql at $PG_BIN is not PostgreSQL 18" >&2; exit 2; }
mkdir -p "$(dirname "$OUT")" "$LOGDIR"

rand() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
OWNER_PW="$(rand)"; APP_PW="$(rand)"; WORKER_PW="$(rand)"; AUTH_PW="$(rand)"; BACKUP_PW="$(rand)"

PGOPTIONS='-c client_min_messages=warning' \
  "$PSQL" -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -c "DROP DATABASE IF EXISTS \"$NAME\" WITH (FORCE)" >/dev/null
"$PSQL" -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -v dbname="$NAME" \
  -v owner_pw="$OWNER_PW" -v app_pw="$APP_PW" -v worker_pw="$WORKER_PW" -v auth_pw="$AUTH_PW" -v backup_pw="$BACKUP_PW" \
  -f "$REPO/infra/bootstrap.sql" > "$LOGDIR/make-db-bootstrap.log" 2>&1 \
  || { cat "$LOGDIR/make-db-bootstrap.log"; echo "make-db: bootstrap failed" >&2; exit 1; }
DATABASE_URL="postgres://lfh_owner:$OWNER_PW@$PGHOST:$PGPORT/$NAME?sslmode=disable" \
  "$DBMATE" --migrations-dir "$REPO/db/migrations" --no-dump-schema up > "$LOGDIR/make-db-migrate.log" 2>&1 \
  || { cat "$LOGDIR/make-db-migrate.log"; echo "make-db: dbmate up failed" >&2; exit 1; }
for f in "$REPO"/db/seeds/*.sql; do
  PGPASSWORD="$OWNER_PW" "$PSQL" -X -q -v ON_ERROR_STOP=1 -1 -U lfh_owner -d "$NAME" -f "$f" > "$LOGDIR/make-db-seed.log" 2>&1 \
    || { cat "$LOGDIR/make-db-seed.log"; echo "make-db: seed $f failed" >&2; exit 1; }
done

# The run's throwaway passwords. The file sits in a git-ignored build folder and is replaced on every run.
umask 077
cat > "$OUT" <<EOF
DB_HOST=$PGHOST
DB_PORT=$PGPORT
DB_NAME=$NAME
DB_APP_PASSWORD=$APP_PW
DB_AUTH_PASSWORD=$AUTH_PW
LFH_TEST_DB_OWNER_PASSWORD=$OWNER_PW
LFH_TEST_DB_WORKER_PASSWORD=$WORKER_PW
EOF
echo "make-db: $NAME ready (bootstrap + migrations + seeds)."
