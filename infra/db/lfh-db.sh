#!/usr/bin/env bash
# lfh-db: entry point of the one-shot database image (infra/migrate.Dockerfile).
#
#   lfh-db migrate     dbmate migrations as lfh_owner (SKILL.md §2.15, §12.1), then, on staging only,
#                      the synthetic seeds (§1.3, §12.12). The default.
#   lfh-db bootstrap   infra/bootstrap.sql as the postgres superuser, once per environment (§12.10).
#   lfh-db staff-therapist   infra/staff-therapist.sql as lfh_owner: the one staff account's therapist
#                      record (§4.23, §4.7, ADR 0033), once per environment and safe to run again. Never run by a deploy.
#
# Run by `docker compose run --rm migrate` / `docker compose run --rm db-bootstrap` (infra/compose.yaml);
# the third is started by the operator from the console, `docker compose run --rm migrate staff-therapist`
# (infra/README.md section 9; ADR 0033).
# Settings come only from the environment that compose passes from the server .env (§1.11, §2.17).
# Messages name a variable, never its value. Passwords never go on a command line except psql's -v for
# bootstrap.sql (inside this short-lived container only); dbmate reads its URL from DATABASE_URL.
#
# Every path below can be overridden from the environment, for the local check in infra/db/test/.
set -euo pipefail
umask 077

MIGRATIONS_DIR="${LFH_MIGRATIONS_DIR:-/db/migrations}"
SEEDS_DIR="${LFH_SEEDS_DIR:-/db/seeds}"
BOOTSTRAP_SQL="${LFH_BOOTSTRAP_SQL:-/db/bootstrap.sql}"
STAFF_THERAPIST_SQL="${LFH_STAFF_THERAPIST_SQL:-/db/staff-therapist.sql}"
DBMATE="${LFH_DBMATE:-dbmate}"
PSQL="${LFH_PSQL:-psql}"

die() { printf 'lfh-db: %s\n' "$*" >&2; exit 1; }
log() { printf 'lfh-db: %s\n' "$*"; }

need() {
  local name="$1"
  [[ -n "${!name:-}" ]] || die "$name is required"
  [[ "${!name}" != CHANGE_ME* ]] || die "$name still holds the placeholder from the example file"
}

# Passwords go into a URL (dbmate) and into psql variables, so they are limited to letters and digits,
# at least 32 of them. `openssl rand -hex 32` (infra/README.md section 7) makes 64.
password() {
  local name="$1"
  need "$name"
  [[ "${!name}" =~ ^[A-Za-z0-9]{32,}$ ]] || die "$name must be at least 32 letters or digits (openssl rand -hex 32)"
}

DB_HOST="${DB_HOST:-postgres}"
DB_PORT="${DB_PORT:-5432}"
need DB_NAME
[[ "$DB_NAME" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || die "DB_NAME must be lower-case letters, digits and _"
[[ "$DB_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || die "DB_HOST looks wrong"
[[ "$DB_PORT" =~ ^[0-9]{1,5}$ ]] || die "DB_PORT must be a number"

bootstrap() {
  # Compose passes it as optional (ADR 0026 Decision 4): after bootstrap the owner may remove it from .env.
  [[ -n "${POSTGRES_PASSWORD:-}" ]] || die "POSTGRES_PASSWORD is required for bootstrap and is not in .env; put the line back from the password manager, or make a new one for an empty database volume (infra/README.md 7.6)"
  password POSTGRES_PASSWORD
  local v
  for v in DB_OWNER_PASSWORD DB_APP_PASSWORD DB_WORKER_PASSWORD DB_AUTH_PASSWORD DB_BACKUP_PASSWORD; do password "$v"; done
  export PGPASSWORD="$POSTGRES_PASSWORD" PGCONNECT_TIMEOUT=10
  # Wait for the server (compose already waits for the healthcheck; this covers a manual run).
  local i
  for i in $(seq 1 30); do
    "$PSQL" -X -q -h "$DB_HOST" -p "$DB_PORT" -U postgres -d postgres -c 'SELECT 1' >/dev/null 2>&1 && break
    (( i == 30 )) && die "database server not reachable at $DB_HOST:$DB_PORT"
    sleep 2
  done
  # Once per environment: a second run would fail half-way at CREATE DATABASE, so refuse up front.
  local exists
  exists="$(printf '%s\n' "SELECT count(*) FROM pg_database WHERE datname = :'dbname';" \
    | "$PSQL" -X -At -h "$DB_HOST" -p "$DB_PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -v dbname="$DB_NAME" -f -)"
  [[ "$exists" == "0" ]] || die "database $DB_NAME already exists; bootstrap runs only once (SKILL.md §12.10)"
  "$PSQL" -X -q -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "$DB_PORT" -U postgres -d postgres \
    -v dbname="$DB_NAME" \
    -v owner_pw="$DB_OWNER_PASSWORD" -v app_pw="$DB_APP_PASSWORD" -v worker_pw="$DB_WORKER_PASSWORD" \
    -v auth_pw="$DB_AUTH_PASSWORD" -v backup_pw="$DB_BACKUP_PASSWORD" \
    -f "$BOOTSTRAP_SQL" >/dev/null
  log "bootstrap done: logins and database $DB_NAME created"
}

migrate() {
  password DB_OWNER_PASSWORD
  export DATABASE_URL="postgres://lfh_owner:${DB_OWNER_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}?sslmode=disable"
  # --migration-lock: a second migrate (a run still busy after a stop) waits instead of clashing.
  # `migrate`, not `up`: lfh_owner has NOCREATEDB; bootstrap made the database.
  "$DBMATE" --migrations-dir "$MIGRATIONS_DIR" --no-dump-schema --wait --wait-timeout 60s \
    --migration-lock migrate
  log "migrations applied"

  # Seeds: staging only, and only when both the env (LFH_ENV=staging) and compose.staging.yaml
  # (LFH_SEED_SYNTHETIC=yes) say so. Production never gets them (SKILL.md §1.3, §12.12).
  if [[ "${LFH_ENV:-}" == "staging" && "${LFH_SEED_SYNTHETIC:-}" == "yes" ]]; then
    # Each seed file runs once, in order, recorded in its own table (seed_migrations), so a later
    # deploy never inserts the cast again.
    "$DBMATE" --migrations-dir "$SEEDS_DIR" --migrations-table seed_migrations --no-dump-schema \
      --migration-lock migrate
    log "synthetic seeds applied (staging)"
  else
    log "no seeds (not staging)"
  fi
}

# The email and the display name are asked for at the terminal, so they are in no file, no command line
# and no shell history. Without a terminal (tests, a scripted run) they come from STAFF_EMAIL and
# STAFF_DISPLAY_NAME. No message here, and none in staff-therapist.sql, repeats either value.
staff_therapist() {
  password DB_OWNER_PASSWORD
  local email="${STAFF_EMAIL:-}" name="${STAFF_DISPLAY_NAME:-}" answer out
  if [[ -z "$email" && -z "$name" ]]; then
    [[ -t 0 ]] || die "staff-therapist: no terminal to ask at; set STAFF_EMAIL and STAFF_DISPLAY_NAME"
    read -r -p 'Email of the staff account: ' email
    read -r -p 'Name that families will see: ' name
    read -r -p 'Give this account its therapist record? Type yes to go on: ' answer
    [[ "$answer" == "yes" ]] || die "staff-therapist: stopped; nothing changed"
  fi
  [[ -n "$email" ]] || die "staff-therapist: the email is empty; nothing changed"
  [[ -n "$name" ]] || die "staff-therapist: the display name is empty; nothing changed"
  [[ "$email" != *[[:cntrl:]]* && "$name" != *[[:cntrl:]]* ]] \
    || die "staff-therapist: the email or the display name holds a control character; nothing changed"
  export PGPASSWORD="$DB_OWNER_PASSWORD" PGCONNECT_TIMEOUT=10
  # psql reads the two values from its environment (\getenv in the SQL file), not from -v.
  out="$(STAFF_EMAIL="$email" STAFF_DISPLAY_NAME="$name" \
    "$PSQL" -X -q -At -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "$DB_PORT" -U lfh_owner -d "$DB_NAME" -f "$STAFF_THERAPIST_SQL")" \
    || die "staff-therapist: refused or failed; nothing changed (the line above says why)"
  [[ "$out" == "therapist record created: "* && "$out" != *$'\n'* ]] \
    || die "staff-therapist: unexpected answer from the database; check before running again"
  log "staff-therapist: $out"
  [[ "$out" != *"in total: 0" ]] || log "staff-therapist: no booking type to link yet; run this again once booking types exist"
}

case "${1:-migrate}" in
  migrate) migrate ;;
  bootstrap) bootstrap ;;
  staff-therapist) staff_therapist ;;
  *) die "usage: lfh-db [migrate|bootstrap|staff-therapist]" ;;
esac
