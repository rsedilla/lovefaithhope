#!/usr/bin/env bash
# Tests for infra/db/lfh-db.sh (the migrate image's entry point) against a real PostgreSQL 18:
# bootstrap, migrations, staging seeds once, no seeds outside staging, the pre-deploy dump's grants,
# refusals (also bootstrap without the superuser password, ADR 0026 Decision 4), and the one-time setup
# steps: staff-therapist (infra/README.md section 9), first-staff-account and first-staff-account-undo
# (section 10, ADR 0034). Synthetic data only.
#
# Runs the script itself with local psql and dbmate in place of the image's, against the project's
# test cluster (db/tests/run.sh settings: PG_BIN, PGPORT, DBMATE). Every database it makes is called
# lfh_t_infra_* and is dropped at the end. Passwords are random per run and never written anywhere.
#   bash infra/db/test/run.sh
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
SCRIPT="$REPO/infra/db/lfh-db.sh"
PG_BIN="${PG_BIN:-C:/Users/SOIT/lfh-tools/pgsql18/bin}"
DBMATE="${DBMATE:-C:/Users/SOIT/lfh-tools/bin/dbmate.exe}"
PGPORT="${PGPORT:-5433}"
[[ "$PGPORT" != "5432" ]] || { echo "Refusing to run on port 5432 (not the project's test cluster)." >&2; exit 2; }
PSQL="$PG_BIN/psql.exe"; [[ -x "$PSQL" ]] || PSQL="$PG_BIN/psql"
"$PSQL" --version | grep -q ' 18\.' || { echo "psql at $PG_BIN is not PostgreSQL 18" >&2; exit 2; }
[[ "$DBMATE" == */* ]] || DBMATE="$(command -v "$DBMATE")"

pass=0; fail=0; skipped=0; skip_notes=""
ok()  { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }
# A check that could not run here. Counted and listed again in the summary: a skip is never a pass.
skip() { skipped=$((skipped + 1)); skip_notes="$skip_notes"$'\n'"  SKIPPED $1"; printf '  SKIP %s\n' "$1"; }
pw()  { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
su()  { "$PSQL" -X -At -q -h 127.0.0.1 -p "$PGPORT" -U postgres -d "${2:-postgres}" -c "$1"; }

STAGE="lfh_t_infra_stage_$RANDOM"
PROD="lfh_t_infra_prod_$RANDOM"
cleanup() { for d in "$STAGE" "$PROD"; do su "DROP DATABASE IF EXISTS $d WITH (FORCE)" >/dev/null 2>&1; done; }
trap cleanup EXIT

# The environment compose would pass, with this run's random passwords. Roles are cluster-wide, so the
# bootstrap of the second database sets them again; the runner's own roles get new random passwords too,
# exactly as db/tests/run.sh does on every run.
export DB_HOST=127.0.0.1 DB_PORT="$PGPORT"
export POSTGRES_PASSWORD="$(pw)" DB_OWNER_PASSWORD="$(pw)" DB_APP_PASSWORD="$(pw)" DB_WORKER_PASSWORD="$(pw)" \
  DB_AUTH_PASSWORD="$(pw)" DB_BACKUP_PASSWORD="$(pw)"
export LFH_MIGRATIONS_DIR="$REPO/db/migrations" LFH_SEEDS_DIR="$REPO/db/seeds" \
  LFH_BOOTSTRAP_SQL="$REPO/infra/bootstrap.sql" LFH_STAFF_THERAPIST_SQL="$REPO/infra/staff-therapist.sql" \
  LFH_FIRST_STAFF_ACCOUNT_SQL="$REPO/infra/first-staff-account.sql" \
  LFH_FIRST_STAFF_ACCOUNT_UNDO_SQL="$REPO/infra/first-staff-account-undo.sql" \
  LFH_DBMATE="$DBMATE" LFH_PSQL="$PSQL"
run() { OUT="$(bash "$SCRIPT" "$@" 2>&1)"; RC=$?; }
secret_free() {
  local v
  for v in POSTGRES_PASSWORD DB_OWNER_PASSWORD DB_APP_PASSWORD DB_WORKER_PASSWORD DB_AUTH_PASSWORD DB_BACKUP_PASSWORD; do
    [[ "$OUT" != *"${!v}"* ]] || { bad "$1: output holds $v"; return; }
  done
  ok "$1: no password in the output"
}
users() { su "SELECT count(*) FROM lfh.app_user" "$1"; }

echo "staging: bootstrap, migrate, seeds"
DB_NAME="$STAGE" run bootstrap
[[ $RC == 0 ]] && ok "bootstrap succeeds" || bad "bootstrap failed: $OUT"
secret_free "bootstrap"
[[ "$(su "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'lfh_backup'")" == t ]] && ok "lfh_backup bypasses RLS (bootstrap ran)" || bad "bootstrap roles missing"
[[ "$(su "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = '$STAGE'")" == lfh_owner ]] && ok "database owned by lfh_owner" || bad "database owner wrong"

LFH_ENV=staging LFH_SEED_SYNTHETIC=yes DB_NAME="$STAGE" run migrate
[[ $RC == 0 ]] && ok "migrate succeeds" || bad "migrate failed: $OUT"
secret_free "migrate"
n_mig="$(ls "$REPO"/db/migrations/*.sql | wc -l | tr -d ' ')"
[[ "$(su "SELECT count(*) FROM public.schema_migrations" "$STAGE")" == "$n_mig" ]] && ok "all $n_mig migrations recorded" || bad "migrations not all applied"
n_seed="$(ls "$REPO"/db/seeds/*.sql | wc -l | tr -d ' ')"
[[ "$(su "SELECT count(*) FROM public.seed_migrations" "$STAGE")" == "$n_seed" ]] && ok "all $n_seed seed files recorded" || bad "seeds not recorded"
[[ "$(users "$STAGE")" == 9 ]] && ok "synthetic cast present (9 accounts)" || bad "cast missing: $(users "$STAGE")"
[[ "$(su "SELECT count(*) FROM lfh.app_user WHERE email NOT LIKE '%@example.invalid'" "$STAGE")" == 0 ]] && ok "every seeded email is @example.invalid" || bad "a seeded email is not synthetic"
[[ "$OUT" == *"synthetic seeds applied (staging)"* ]] && ok "says seeds applied" || bad "no seeds line: $OUT"

LFH_ENV=staging LFH_SEED_SYNTHETIC=yes DB_NAME="$STAGE" run migrate
[[ $RC == 0 ]] && ok "second migrate succeeds (next deploy)" || bad "second migrate failed: $OUT"
[[ "$(users "$STAGE")" == 9 ]] && ok "seeds not inserted twice" || bad "seeds ran twice: $(users "$STAGE")"

# Pre-deploy dump. On the server, infra/deploy/lfh-staging-deploy.sh runs
#   docker compose exec -T postgres pg_dump -Fc -U lfh_backup -d <db>
# inside the database container, over its own Unix socket, which the postgres image trusts (local
# connections, no password). `docker exec` is the allowed admin path (SKILL.md 2.10): only the admin
# user (docker group) can use it, and the socket is never reachable from another container.
# This test connects over TCP with lfh_backup's password instead, because the local test cluster has no
# such socket. It still proves what matters for the dump: pg_dump runs as lfh_backup either way, and
# pg_dump stops at the first table, sequence or row it cannot read, so a good dump here means
# lfh_backup's grants and BYPASSRLS cover every object. The two paths differ only in how the login is
# authenticated, not in what it may read. The exact socket command is checked by the fake-docker test
# (infra/deploy/test/run.sh, "dump as lfh_backup of DB_NAME").
PG_DUMP="$PG_BIN/pg_dump.exe"; [[ -x "$PG_DUMP" ]] || PG_DUMP="$PG_BIN/pg_dump"
dumpfile="$(mktemp)"
if PGPASSWORD="$DB_BACKUP_PASSWORD" "$PG_DUMP" -Fc -h 127.0.0.1 -p "$PGPORT" -U lfh_backup -d "$STAGE" > "$dumpfile" 2>/dev/null    && [[ "$(head -c 5 "$dumpfile")" == PGDMP ]]; then ok "pre-deploy dump as lfh_backup reads every table"; else bad "pg_dump as lfh_backup failed"; fi
rm -f "$dumpfile"

DB_NAME="$STAGE" run bootstrap
[[ $RC != 0 && "$OUT" == *"already exists; bootstrap runs only once"* ]] && ok "second bootstrap refused" || bad "second bootstrap not refused: $OUT"

echo "production: no seeds"
DB_NAME="$PROD" run bootstrap
[[ $RC == 0 ]] && ok "bootstrap succeeds" || bad "bootstrap failed: $OUT"
LFH_ENV=prod LFH_SEED_SYNTHETIC=yes DB_NAME="$PROD" run migrate
[[ $RC == 0 ]] && ok "migrate succeeds" || bad "migrate failed: $OUT"
[[ "$(users "$PROD")" == 0 && "$OUT" == *"no seeds (not staging)"* ]] && ok "LFH_ENV=prod: no seeds even with LFH_SEED_SYNTHETIC=yes" || bad "production got seeds"
LFH_ENV=staging DB_NAME="$PROD" run migrate
[[ "$(users "$PROD")" == 0 ]] && ok "LFH_ENV=staging without compose.staging.yaml's flag: no seeds" || bad "seeded without the flag"
[[ "$(su "SELECT to_regclass('public.seed_migrations') IS NULL" "$PROD")" == t ]] && ok "no seed table outside staging" || bad "seed table made"

# The one-time staff-therapist step (SKILL.md 4.23): what the owner sees. The rows themselves are checked in
# db/tests/18_staff_therapist_setup.sql. No terminal here, so the two values come from the environment.
echo "staff-therapist"
therapists() { su "SELECT count(*) FROM lfh.therapist" "$1"; }
quiet() {  # $1 = label: the output repeats neither value, nor a password
  [[ "$OUT" != *example.invalid* && "${OUT,,}" != *"test therapist"* ]] && ok "$1: no email or name in the output" || bad "$1: output holds the email or the name: $OUT"
}
before="$(therapists "$STAGE")"
STAFF_EMAIL=admin.1@example.invalid STAFF_DISPLAY_NAME='Test Therapist' DB_NAME="$STAGE" run staff-therapist
[[ $RC == 0 && "$OUT" =~ ^"lfh-db: staff-therapist: therapist record created: yes; services linked now: "([1-9][0-9]*)"; services linked in total: "([1-9][0-9]*)$ && "${BASH_REMATCH[1]}" == "${BASH_REMATCH[2]}" ]] && ok "first run creates the record and says so in one line" || bad "first run: $OUT"
quiet "first run"; secret_free "staff-therapist"
[[ "$(therapists "$STAGE")" == $((before + 1)) ]] && ok "one therapist row added" || bad "therapist rows: $(therapists "$STAGE")"
STAFF_EMAIL=admin.1@example.invalid STAFF_DISPLAY_NAME='Test Therapist' DB_NAME="$STAGE" run staff-therapist
[[ $RC == 0 && "$OUT" =~ ^"lfh-db: staff-therapist: therapist record created: no (already there); services linked now: 0; services linked in total: "[1-9][0-9]*$ ]] && ok "second run changes nothing and says so" || bad "second run: $OUT"
[[ "$(therapists "$STAGE")" == $((before + 1)) ]] && ok "no second therapist row" || bad "therapist rows after the second run: $(therapists "$STAGE")"
STAFF_EMAIL=nobody@example.invalid STAFF_DISPLAY_NAME='Test Therapist' DB_NAME="$STAGE" run staff-therapist
[[ $RC != 0 && "$OUT" == *"no account has that email; nothing changed"*"lfh-db: staff-therapist: refused or failed; nothing changed"* ]] && ok "missing account refused, non-zero exit" || bad "missing account: $OUT"
quiet "missing account"
STAFF_EMAIL=parent.a@example.invalid STAFF_DISPLAY_NAME='Test Therapist' DB_NAME="$STAGE" run staff-therapist
[[ $RC != 0 && "$OUT" == *"that account is a parent account, not staff; nothing changed"* ]] && ok "parent account refused, non-zero exit" || bad "parent account: $OUT"
quiet "parent account"
[[ "$(therapists "$STAGE")" == $((before + 1)) ]] && ok "the refusals added no therapist row" || bad "a refusal added a row"
STAFF_EMAIL=coordinator@example.invalid STAFF_DISPLAY_NAME='Test Therapist' DB_NAME="$STAGE" run staff-therapist
[[ $RC != 0 && "$OUT" == *"that account is not an admin account; nothing changed"* ]] && ok "staff account that is not an admin refused (SKILL.md 4.23)" || bad "coordinator account: $OUT"
[[ "$(therapists "$STAGE")" == $((before + 1)) ]] && ok "that refusal added no therapist row" || bad "the coordinator refusal added a row"
STAFF_EMAIL=admin.1@example.invalid DB_NAME="$STAGE" run staff-therapist
[[ $RC != 0 && "$OUT" == *"the display name is empty; nothing changed"* ]] && ok "a missing display name is refused" || bad "missing display name: $OUT"
OUT="$(DB_NAME="$STAGE" bash "$SCRIPT" staff-therapist 2>&1 </dev/null)"; RC=$?
[[ $RC != 0 && "$OUT" == *"no terminal to ask at; set STAFF_EMAIL and STAFF_DISPLAY_NAME"* ]] && ok "no values and no terminal: refused, nothing asked" || bad "no terminal: $OUT"
# A database with no accounts and no booking types (production before the first account exists).
STAFF_EMAIL=admin.1@example.invalid STAFF_DISPLAY_NAME='Test Therapist' DB_NAME="$PROD" run staff-therapist
[[ $RC != 0 && "$OUT" == *"no account has that email; nothing changed"* && "$(therapists "$PROD")" == 0 ]] && ok "empty database: refused, nothing created" || bad "empty database: $OUT"
# The default command is still migrate, and it never runs this step.
LFH_ENV=prod DB_NAME="$PROD" STAFF_EMAIL=admin.1@example.invalid STAFF_DISPLAY_NAME='Test Therapist' run
[[ $RC == 0 && "$OUT" == *"migrations applied"* && "$OUT" != *staff-therapist* ]] && ok "the default (migrate) does not run it, even with the two values set" || bad "default command: $OUT"

# The first staff account and its undo (SKILL.md 4.23, ADR 0034): what the owner sees, and the production
# rules, which need a database with no staff account ($PROD). The rows and the staging rules are checked in
# db/tests/19b_first_staff_account_setup.sql. No terminal here, so the values come from the environment.
echo "first-staff-account (production rules)"
FIRST=owner.first@example.invalid; WRONG=owner.wrong@example.invalid; THIRD=owner.third@example.invalid
quiet2() {  # $1 = label: the output repeats no email and no name
  [[ "$OUT" != *example.invalid* && "${OUT,,}" != *"test owner"* && "$OUT" != *"@"* ]] && ok "$1: no email or name in the output" || bad "$1: output holds the email or the name: $OUT"
}
status_of() { su "SELECT coalesce((SELECT status::text FROM lfh.app_user WHERE email = '$2'), 'none')" "$1"; }
codes_and_mail() { su "SELECT (SELECT count(*) FROM lfh.auth_code) + (SELECT count(*) FROM lfh.notification) + (SELECT count(*) FROM lfh.user_session)" "$1"; }
fsa() {  # $1 = LFH_ENV, $2 = database, $3 = email, $4 = email again
  LFH_ENV="$1" DB_NAME="$2" STAFF_EMAIL="$3" STAFF_EMAIL_AGAIN="$4" STAFF_DISPLAY_NAME='Test Owner' run first-staff-account
}
undo() {  # $1 = LFH_ENV, $2 = database, $3 = the typed confirmation
  LFH_ENV="$1" DB_NAME="$2" FIRST_STAFF_UNDO_CONFIRM="$3" run first-staff-account-undo
}

fsa "" "$PROD" "$FIRST" "$FIRST"
[[ $RC != 0 && "$OUT" == *"LFH_ENV is not prod or staging; nothing changed"* && "$(users "$PROD")" == 0 ]] && ok "no environment: refused, nothing created" || bad "no environment: $OUT"
fsa production "$PROD" "$FIRST" "$FIRST"
[[ $RC != 0 && "$OUT" == *"LFH_ENV is not prod or staging; nothing changed"* && "$(users "$PROD")" == 0 ]] && ok "unknown environment name: refused, nothing created" || bad "unknown environment: $OUT"
fsa prod "$PROD" "$FIRST" "$WRONG"
[[ $RC != 0 && "$OUT" == *"the two emails are not the same; nothing changed"*"lfh-db: first-staff-account: refused or failed; nothing changed"* && "$(users "$PROD")" == 0 ]] && ok "email typed twice, not the same: refused, nothing created" || bad "typed-twice mismatch: $OUT"
quiet2 "typed-twice mismatch"
fsa prod "$PROD" "$FIRST" ""
[[ $RC != 0 && "$OUT" == *"the email was not given a second time; nothing changed"* && "$(users "$PROD")" == 0 ]] && ok "email given once only: refused" || bad "email once: $OUT"
LFH_ENV=prod DB_NAME="$PROD" STAFF_EMAIL="$FIRST" STAFF_EMAIL_AGAIN="$FIRST" run first-staff-account
[[ $RC != 0 && "$OUT" == *"the display name is empty; nothing changed"* && "$(users "$PROD")" == 0 ]] && ok "a missing display name is refused" || bad "missing display name: $OUT"
fsa prod "$PROD" "not-an-email" "not-an-email"
[[ $RC != 0 && "$OUT" == *"does not look like an email address; nothing changed"* && "$OUT" != *not-an-email* && "$(users "$PROD")" == 0 ]] && ok "a value that is no email is refused, and not repeated" || bad "bad email: $OUT"
OUT="$(LFH_ENV=prod DB_NAME="$PROD" bash "$SCRIPT" first-staff-account 2>&1 </dev/null)"; RC=$?
[[ $RC != 0 && "$OUT" == *"no terminal to ask at; set STAFF_EMAIL, STAFF_EMAIL_AGAIN and STAFF_DISPLAY_NAME"* ]] && ok "no values and no terminal: refused, nothing asked" || bad "no terminal: $OUT"

fsa prod "$PROD" " Owner.First@Example.Invalid " "$FIRST"
[[ $RC == 0 && "$OUT" == "lfh-db: first-staff-account: first staff account created: yes" ]] && ok "first run on an empty production database creates the account and says so in one line" || bad "first run: $OUT"
quiet2 "first run"; secret_free "first-staff-account"
[[ "$(su "SELECT count(*) FROM lfh.app_user WHERE email = '$FIRST' AND role = 'admin' AND status = 'pending_verification' AND password_hash IS NULL AND email_verified_at IS NULL AND display_name = 'Test Owner'" "$PROD")" == 1 && "$(users "$PROD")" == 1 ]] \
  && ok "one account: admin, waiting for its first password, no password" || bad "the created row is wrong"
[[ "$(codes_and_mail "$PROD")" == 0 ]] && ok "no code, no queued email and no session written (ADR 0034 Decision 2)" || bad "the step wrote a code, an email or a session"
fsa prod "$PROD" "$FIRST" "$FIRST"
[[ $RC == 0 && "$OUT" == "lfh-db: first-staff-account: first staff account created: no (already there)" && "$(users "$PROD")" == 1 ]] && ok "second run changes nothing and says so" || bad "second run: $OUT"
quiet2 "second run"
fsa prod "$PROD" "$WRONG" "$WRONG"
[[ $RC != 0 && "$OUT" == *"a staff account already exists; nothing changed"* && "$(users "$PROD")" == 1 ]] && ok "production: a second staff account with another email is refused" || bad "second account on production: $OUT"
quiet2 "second account refused"
# The next step of the runbook finds the account this one made.
LFH_ENV=prod DB_NAME="$PROD" STAFF_EMAIL="$FIRST" STAFF_DISPLAY_NAME='Test Therapist' run staff-therapist
[[ $RC == 0 && "$OUT" == *"therapist record created: yes"* ]] && ok "staff-therapist then accepts the new account" || bad "staff-therapist after first-staff-account: $OUT"
# The default command is still migrate, and it runs neither step.
LFH_ENV=prod DB_NAME="$PROD" STAFF_EMAIL="$WRONG" STAFF_EMAIL_AGAIN="$WRONG" STAFF_DISPLAY_NAME='Test Owner' FIRST_STAFF_UNDO_CONFIRM=disable run
[[ $RC == 0 && "$OUT" == *"migrations applied"* && "$OUT" != *first-staff-account* && "$(users "$PROD")" == 1 && "$(status_of "$PROD" "$FIRST")" == pending_verification ]] \
  && ok "the default (migrate) runs neither step, even with every value set" || bad "default command: $OUT"

echo "first-staff-account-undo"
OUT="$(LFH_ENV=prod DB_NAME="$PROD" bash "$SCRIPT" first-staff-account-undo 2>&1 </dev/null)"; RC=$?
[[ $RC != 0 && "$OUT" == *"no terminal to ask at; set FIRST_STAFF_UNDO_CONFIRM"* ]] && ok "no confirmation and no terminal: refused, nothing asked" || bad "undo, no terminal: $OUT"
undo prod "$PROD" yes
[[ $RC != 0 && "$OUT" == *"first-staff-account-undo: stopped; nothing changed"* && "$(status_of "$PROD" "$FIRST")" == pending_verification ]] && ok "a wrong confirmation word stops it, nothing changed" || bad "undo, wrong word: $OUT"
undo "" "$PROD" disable
[[ $RC != 0 && "$OUT" == *"LFH_ENV is not prod or staging; nothing changed"* && "$(status_of "$PROD" "$FIRST")" == pending_verification ]] && ok "undo with no environment: refused" || bad "undo, no environment: $OUT"
undo prod "$PROD" disable
[[ $RC == 0 && "$OUT" == "lfh-db: first-staff-account-undo: unclaimed staff accounts disabled: 1" ]] && ok "the undo disables the unclaimed account and says so in one line" || bad "undo: $OUT"
quiet2 "undo"; secret_free "first-staff-account-undo"
[[ "$(status_of "$PROD" "$FIRST")" == disabled && "$(users "$PROD")" == 1 ]] && ok "the account is disabled and its row is kept (SKILL.md 12.13)" || bad "undo result: $(status_of "$PROD" "$FIRST"), $(users "$PROD") rows"
undo prod "$PROD" disable
[[ $RC == 0 && "$OUT" == "lfh-db: first-staff-account-undo: unclaimed staff accounts disabled: 0" ]] && ok "a second undo finds nothing and says so" || bad "second undo: $OUT"
fsa prod "$PROD" "$FIRST" "$FIRST"
[[ $RC != 0 && "$OUT" == *"that email is already in use by another account; nothing changed"* && "$(status_of "$PROD" "$FIRST")" == disabled ]] && ok "the create step never switches the disabled account back on" || bad "create on the disabled address: $OUT"
fsa prod "$PROD" "$WRONG" "$WRONG"
[[ $RC == 0 && "$OUT" == *"first staff account created: yes" && "$(users "$PROD")" == 2 ]] && ok "production: after the undo, a run with another address creates the account (a never-claimed disabled one does not count)" || bad "corrected run: $OUT"
# She sets her first password: the account is claimed. Set here as the superuser, in place of the later screen.
su "UPDATE lfh.app_user SET password_hash = '\$argon2id\$test-only\$not-a-real-hash', password_changed_at = now(), email_verified_at = now(), status = 'active' WHERE email = '$WRONG'" "$PROD" >/dev/null
undo prod "$PROD" disable
[[ $RC == 0 && "$OUT" == *"unclaimed staff accounts disabled: 0" && "$(status_of "$PROD" "$WRONG")" == active ]] && ok "the undo never touches a claimed account" || bad "undo on a claimed account: $OUT / $(status_of "$PROD" "$WRONG")"
fsa prod "$PROD" "$THIRD" "$THIRD"
[[ $RC != 0 && "$OUT" == *"a staff account already exists; nothing changed"* && "$(users "$PROD")" == 2 ]] && ok "production: a claimed staff account blocks a second one" || bad "second account after a claim: $OUT"
# A disabled account that had a password still counts as a staff account; an erased one does not.
# The database does not let the last active admin be disabled or removed (SKILL.md 3.14), so this test puts
# the row in those states as the superuser with triggers off: set-up of a state, not a path anyone has.
su "SET session_replication_role = replica; UPDATE lfh.app_user SET status = 'disabled' WHERE email = '$WRONG'" "$PROD" >/dev/null
[[ "$(status_of "$PROD" "$WRONG")" == disabled ]] && ok "setup: the claimed account is now disabled" || bad "setup: could not disable the claimed account"
fsa prod "$PROD" "$THIRD" "$THIRD"
[[ $RC != 0 && "$OUT" == *"a staff account already exists; nothing changed"* && "$(users "$PROD")" == 2 ]] && ok "production: a disabled account that was claimed still blocks a second one" || bad "second account, claimed one disabled: $OUT"
su "SET session_replication_role = replica; UPDATE lfh.app_user SET status = 'erased', erased_at = now() WHERE email = '$WRONG'" "$PROD" >/dev/null
[[ "$(status_of "$PROD" "$WRONG")" == erased ]] && ok "setup: that account is now erased" || bad "setup: could not mark the account erased"
fsa prod "$PROD" "$THIRD" "$THIRD"
[[ $RC == 0 && "$OUT" == *"first staff account created: yes" && "$(users "$PROD")" == 3 ]] && ok "production: erased and never-claimed disabled accounts do not block a new one" || bad "after erased: $OUT"
[[ "$(codes_and_mail "$PROD")" == 0 ]] && ok "after every run: still no code, no queued email, no session" || bad "a step wrote a code, an email or a session"

echo "first-staff-account (staging rules)"
fsa staging "$STAGE" "$FIRST" "$FIRST"
[[ $RC == 0 && "$OUT" == *"first staff account created: yes" && "$(users "$STAGE")" == 10 ]] && ok "staging: created although the seeded staff accounts exist" || bad "staging create: $OUT"
fsa staging "$STAGE" parent.a@example.invalid parent.a@example.invalid
[[ $RC != 0 && "$OUT" == *"that email is already in use by another account; nothing changed"* && "$(users "$STAGE")" == 10 ]] && ok "staging: an email in use is refused" || bad "staging, email in use: $OUT"
quiet2 "staging, email in use"
undo staging "$STAGE" disable
[[ $RC == 0 && "$OUT" == *"unclaimed staff accounts disabled: 1" && "$(su "SELECT count(*) FROM lfh.app_user WHERE status = 'active'" "$STAGE")" == 9 ]] && ok "staging: the undo disables only the unclaimed account; the 9 seeded accounts stay active" || bad "staging undo: $OUT"

# ADR 0033 Decision 2: the typed values are in no file, so not in the database server's log either. PostgreSQL
# writes the text of a statement that fails to its log (log_min_error_statement), so the statement that carries
# the values must hold them as bind parameters, never as literals. Here that very statement is made to fail:
# each file is run as lfh_app, which may not create a temporary table, so the transaction is already aborted
# when the INSERT of the values arrives, and the server logs that INSERT. The log must show the statement
# and must not show the values. Needs the path of the server's log file in LFH_TEST_PG_LOG; there is no default.
# Without it the two checks are skipped, loudly: counted and named in the summary.
echo "setup steps: typed values and the server log"
PG_LOG="${LFH_TEST_PG_LOG:-}"
if [[ -z "$PG_LOG" ]]; then
  skip "server-log check (2 checks): LFH_TEST_PG_LOG is not set, so nothing here proved that a failing INSERT keeps the typed values out of the server log"
elif [[ ! -r "$PG_LOG" ]]; then
  bad "LFH_TEST_PG_LOG is set but that file cannot be read"
else
  MARK="logleak$RANDOM$RANDOM"
  log_from=$(($(wc -l < "$PG_LOG") + 1))
  for f in "$LFH_FIRST_STAFF_ACCOUNT_SQL" "$LFH_STAFF_THERAPIST_SQL" "$LFH_FIRST_STAFF_ACCOUNT_UNDO_SQL"; do
    PGPASSWORD="$DB_APP_PASSWORD" LFH_ENV=staging STAFF_EMAIL="$MARK.mail@example.invalid" STAFF_EMAIL_AGAIN="$MARK.again@example.invalid" \
      STAFF_DISPLAY_NAME="$MARK Name" FIRST_STAFF_UNDO_CONFIRM="$MARK typed" "$PSQL" -X -q -At -h 127.0.0.1 -p "$PGPORT" -U lfh_app -d "$STAGE" -f "$f" >/dev/null 2>&1
  done
  sleep 1
  new_log="$(tail -n +"$log_from" "$PG_LOG")"
  [[ "$new_log" == *"INSERT INTO pg_temp.first_staff_account_run"* && "$new_log" == *"INSERT INTO pg_temp.staff_therapist_run"* \
     && "$new_log" == *"INSERT INTO pg_temp.first_staff_account_undo_run"* ]] \
    && ok "the failing INSERT of the typed values was written to the server log (all three steps)" || bad "the failing INSERT is not in the server log; the check below proves nothing"
  [[ "$new_log" != *"$MARK"* ]] && ok "the server log holds none of the typed values (bind parameters, not literals)" || bad "the server log holds a typed value"
fi

echo "refusals"
DB_NAME="$STAGE" DB_OWNER_PASSWORD=CHANGE_ME run migrate
[[ $RC != 0 && "$OUT" == *"DB_OWNER_PASSWORD still holds the placeholder"* ]] && ok "placeholder password refused" || bad "placeholder accepted: $OUT"
DB_NAME="$STAGE" DB_OWNER_PASSWORD='short%40pw' run migrate
[[ $RC != 0 && "$OUT" == *"DB_OWNER_PASSWORD must be at least 32 letters or digits"* && "$OUT" != *"short%40pw"* ]] && ok "bad password refused without echoing it" || bad "bad password: $OUT"
DB_NAME='lfh;drop' run migrate
[[ $RC != 0 && "$OUT" == *"DB_NAME must be"* ]] && ok "bad DB_NAME refused" || bad "bad DB_NAME: $OUT"
DB_NAME="$STAGE" run nonsense
[[ $RC != 0 && "$OUT" == *"usage"* ]] && ok "unknown command refused" || bad "unknown command: $OUT"
( unset DB_NAME; OUT="$(bash "$SCRIPT" migrate 2>&1)"; [[ "$OUT" == *"DB_NAME is required"* ]] ) && ok "missing DB_NAME refused" || bad "missing DB_NAME accepted"
# ADR 0026 Decision 4: compose passes POSTGRES_PASSWORD as optional, so bootstrap must say what is missing.
NEWDB="lfh_t_infra_nopw_$RANDOM"
DB_NAME="$NEWDB" POSTGRES_PASSWORD="" run bootstrap
[[ $RC != 0 && "$OUT" == *"POSTGRES_PASSWORD is required for bootstrap"*"password manager"* ]] && ok "bootstrap without POSTGRES_PASSWORD refused with a clear message" || bad "bootstrap without POSTGRES_PASSWORD: $OUT"
[[ "$(su "SELECT count(*) FROM pg_database WHERE datname = '$NEWDB'")" == 0 ]] && ok "nothing created without it" || bad "database created without POSTGRES_PASSWORD"
LFH_ENV=staging LFH_SEED_SYNTHETIC=yes DB_NAME="$STAGE" POSTGRES_PASSWORD="" run migrate
[[ $RC == 0 ]] && ok "migrate does not need POSTGRES_PASSWORD" || bad "migrate needed POSTGRES_PASSWORD: $OUT"

printf '\n%d passed, %d failed, %d skipped\n' "$pass" "$fail" "$skipped"
[[ "$skipped" == 0 ]] || printf 'NOT RUN:%s\n' "$skip_notes"
(( fail == 0 ))
