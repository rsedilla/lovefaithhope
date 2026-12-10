#!/usr/bin/env bash
# lfh-db: entry point of the one-shot database image (infra/migrate.Dockerfile).
#
#   lfh-db migrate     dbmate migrations as lfh_owner (SKILL.md §2.15, §12.1), then, on staging only,
#                      the synthetic seeds (§1.3, §12.12). The default.
#   lfh-db bootstrap   infra/bootstrap.sql as the postgres superuser, once per environment (§12.10).
#   lfh-db staff-therapist   infra/staff-therapist.sql as lfh_owner: the one staff account's therapist
#                      record (§4.23, §4.7, ADR 0033), once per environment and safe to run again. Never run by a deploy.
#   lfh-db first-staff-account        infra/first-staff-account.sql as lfh_owner: the first staff account, with no
#                      password and no code (§4.23, ADR 0034), once per environment and safe to run again.
#   lfh-db first-staff-account-undo   infra/first-staff-account-undo.sql as lfh_owner: disables every staff
#                      account nobody has claimed yet, after a wrong address (ADR 0034 Decision 5). Deletes nothing.
#                      Neither is ever run by a deploy.
#
# Run by `docker compose run --rm migrate` / `docker compose run --rm db-bootstrap` (infra/compose.yaml);
# the setup steps are started by the operator from the console, `docker compose run --rm migrate <step>`
# (infra/README.md sections 9 and 10; ADR 0033).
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
FIRST_STAFF_ACCOUNT_SQL="${LFH_FIRST_STAFF_ACCOUNT_SQL:-/db/first-staff-account.sql}"
FIRST_STAFF_ACCOUNT_UNDO_SQL="${LFH_FIRST_STAFF_ACCOUNT_UNDO_SQL:-/db/first-staff-account-undo.sql}"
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

# The environment a setup step runs in, said in words. Anything but prod or staging is refused before a
# question is asked (ADR 0034 Decision 5); the SQL files refuse it again.
setup_env() {
  case "${LFH_ENV:-}" in
    prod) printf 'production' ;;
    staging) printf 'staging' ;;
    *) die "$1: LFH_ENV is not prod or staging; nothing changed" ;;
  esac
}

# The first staff account (SKILL.md §4.23, ADR 0034): role admin, waiting for its first password, no password
# and no code. The email is asked for twice because it is never printed back. The values are asked for at the
# terminal, so they are in no file, no command line and no shell history; without a terminal (tests) they come
# from STAFF_EMAIL, STAFF_EMAIL_AGAIN and STAFF_DISPLAY_NAME. No message here, and none in the SQL file,
# repeats a value.
first_staff_account() {
  password DB_OWNER_PASSWORD
  local where email="${STAFF_EMAIL:-}" again="${STAFF_EMAIL_AGAIN:-}" name="${STAFF_DISPLAY_NAME:-}" answer out
  where="$(setup_env first-staff-account)" || exit 1
  if [[ -z "$email" && -z "$again" && -z "$name" ]]; then
    [[ -t 0 ]] || die "first-staff-account: no terminal to ask at; set STAFF_EMAIL, STAFF_EMAIL_AGAIN and STAFF_DISPLAY_NAME"
    read -r -p 'Email the staff account will sign in with: ' email
    read -r -p 'The same email again: ' again
    read -r -p 'Her name on the account: ' name
    read -r -p "Create the first staff account on $where? Type yes to go on: " answer
    [[ "$answer" == "yes" ]] || die "first-staff-account: stopped; nothing changed"
  fi
  [[ -n "$email" ]] || die "first-staff-account: the email is empty; nothing changed"
  [[ -n "$again" ]] || die "first-staff-account: the email was not given a second time; nothing changed"
  [[ -n "$name" ]] || die "first-staff-account: the display name is empty; nothing changed"
  [[ "$email" != *[[:cntrl:]]* && "$again" != *[[:cntrl:]]* && "$name" != *[[:cntrl:]]* ]] \
    || die "first-staff-account: the email or the display name holds a control character; nothing changed"
  export PGPASSWORD="$DB_OWNER_PASSWORD" PGCONNECT_TIMEOUT=10
  # psql reads the values from its environment (\getenv in the SQL file), not from -v.
  out="$(LFH_ENV="${LFH_ENV:-}" STAFF_EMAIL="$email" STAFF_EMAIL_AGAIN="$again" STAFF_DISPLAY_NAME="$name" \
    "$PSQL" -X -q -At -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "$DB_PORT" -U lfh_owner -d "$DB_NAME" -f "$FIRST_STAFF_ACCOUNT_SQL")" \
    || die "first-staff-account: refused or failed; nothing changed (the line above says why)"
  [[ "$out" == "first staff account created: yes" || "$out" == "first staff account created: no (already there)" ]] \
    || die "first-staff-account: unexpected answer from the database; check before running again"
  log "first-staff-account: $out"
}

# The undo for a wrong address (ADR 0034 Decision 5): a step of its own, with its own typed confirmation. It
# asks for no email. Without a terminal (tests) the confirmation comes from FIRST_STAFF_UNDO_CONFIRM.
first_staff_account_undo() {
  password DB_OWNER_PASSWORD
  local where confirm="${FIRST_STAFF_UNDO_CONFIRM:-}" out
  where="$(setup_env first-staff-account-undo)" || exit 1
  if [[ -z "$confirm" ]]; then
    [[ -t 0 ]] || die "first-staff-account-undo: no terminal to ask at; set FIRST_STAFF_UNDO_CONFIRM"
    read -r -p "Disable every staff account on $where that nobody has claimed yet? Type disable to go on: " confirm
  fi
  [[ "$confirm" == "disable" ]] || die "first-staff-account-undo: stopped; nothing changed"
  export PGPASSWORD="$DB_OWNER_PASSWORD" PGCONNECT_TIMEOUT=10
  out="$(LFH_ENV="${LFH_ENV:-}" FIRST_STAFF_UNDO_CONFIRM="$confirm" \
    "$PSQL" -X -q -At -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "$DB_PORT" -U lfh_owner -d "$DB_NAME" -f "$FIRST_STAFF_ACCOUNT_UNDO_SQL")" \
    || die "first-staff-account-undo: refused or failed; nothing changed (the line above says why)"
  [[ "$out" =~ ^"unclaimed staff accounts disabled: "[0-9]+$ ]] \
    || die "first-staff-account-undo: unexpected answer from the database; check before running again"
  log "first-staff-account-undo: $out"
}

case "${1:-migrate}" in
  migrate) migrate ;;
  bootstrap) bootstrap ;;
  staff-therapist) staff_therapist ;;
  first-staff-account) first_staff_account ;;
  first-staff-account-undo) first_staff_account_undo ;;
  *) die "usage: lfh-db [migrate|bootstrap|staff-therapist|first-staff-account|first-staff-account-undo]" ;;
esac
