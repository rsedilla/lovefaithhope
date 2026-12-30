#!/usr/bin/env bash
# lfh-backup: production's backups, the restore test and a real restore (SKILL.md §2.18, §2.19, ADR 0003,
# ADR 0058). Runs inside the lfh-migrate image as the one-shot `backup` and `restore` services of
# infra/compose.yaml. Commands for people: infra/README.md section 8.
#
#   lfh-backup init                 once: set up the empty backup store
#   lfh-backup backup nightly       dump -> store, remove old backups, check the store, then the heartbeat
#   lfh-backup backup pre-deploy    the same without the heartbeat (§2.15)
#   lfh-backup restore-test         restore the newest backup into a throwaway PostgreSQL in this container
#   lfh-backup status               list the backups and the last restore test
#   lfh-backup restore [id]         put a backup (default: the newest) into the EMPTY live database
#
# Production only (LFH_ENV=prod). Settings come only from the environment compose passes (§1.11, §2.17).
#
# Logs hold steps, counts, sizes and times only (ADR 0058 Decision 10; SKILL.md §1.11, §10.8). What restic,
# curl and the PostgreSQL tools print is never shown: it can hold the store's address, a key or a row. It goes
# to a private file, and `why_store` / `why_db` turn it into one of a few fixed sentences.
#
# Every path, tool and limit below can be overridden from the environment, for infra/backup/test/.
# infra/test/compose-check.sh proves compose passes none of those names.
set -euo pipefail
umask 077

STATE_DIR="${LFH_BACKUP_STATE_DIR:-/state}"
WORK_ROOT="${LFH_BACKUP_WORK_ROOT:-/tmp}"
MIGRATIONS_DIR="${LFH_MIGRATIONS_DIR:-/db/migrations}"
BOOTSTRAP_SQL="${LFH_BOOTSTRAP_SQL:-/db/bootstrap.sql}"
CLEANUP_SQL="${LFH_RESTORE_CLEANUP_SQL:-/db/restore-cleanup.sql}"
CHECKS_SQL="${LFH_RESTORE_CHECKS_SQL:-/db/restore-checks.sql}"
APP_CHECK_SQL="${LFH_RESTORE_APP_CHECK_SQL:-/db/restore-app-check.sql}"
PG_BIN="${LFH_PG_BIN:-/usr/lib/postgresql/18/bin}"
RESTIC="${LFH_RESTIC:-restic}"
CURL="${LFH_CURL:-curl}"

# Hard limits in seconds. A call that ignores TERM gets KILL after KILL_AFTER more, so each call ends within
# its limit + 10. Worst cases, every call at its hard limit:
#   nightly       lock 600 + database 260 + unlock 130 + dump 3610 + list 130 + forget 130 + prune 1810
#                 + check 1810 + list 130 + heartbeat 70 = 8680 s (145 min)  < TimeoutStartSec=170min
#   restore-test  lock 600 + unlock 130 + list 130 + initdb 130 + start 130 + bootstrap 130 + contents 610
#                 + restore 5410 + app check 310 + stop 40 + check with all data 7210 = 14830 s (248 min)
#                 < TimeoutStartSec=290min
KILL_AFTER="${LFH_KILL_AFTER:-10}"
T_LOCK="${LFH_T_LOCK:-600}"
T_SHORT="${LFH_T_SHORT:-120}"
T_DUMP="${LFH_T_DUMP:-3600}"
T_FORGET="${LFH_T_FORGET:-120}"
T_PRUNE="${LFH_T_PRUNE:-1800}"
T_CHECK="${LFH_T_CHECK:-1800}"
T_CHECK_DATA="${LFH_T_CHECK_DATA:-7200}"
T_CONTENTS="${LFH_T_CONTENTS:-600}"
T_RESTORE="${LFH_T_RESTORE:-5400}"
T_APP_CHECK="${LFH_T_APP_CHECK:-300}"
T_HEARTBEAT="${LFH_T_HEARTBEAT:-60}"

# One identity for every backup, whatever container made it, so nothing can split the retention groups.
STORE_HOST=lfh-prod
STORE_TAG=lfh-db
DUMP_FILE=lfh.dump
RESTORE_TEST_MAX_AGE=$(( 35 * 86400 ))
SNAPSHOT_MAX_AGE=$(( 2 * 3600 ))          # a backup made by this run
CLOCK_SLACK=300
MARKER="$STATE_DIR/restore-test-passed"
THROWAWAY_PORT=54399                       # only names the socket file; nothing listens on a network

# The log, for the traps: a signal can arrive while a command's own output is sent to a file.
exec 8>&2
log() { printf 'lfh-backup: %s\n' "$*"; }
die() { printf 'lfh-backup: %s\n' "$*" >&2; exit 1; }

# --- settings -------------------------------------------------------------------------------------------------
# Messages name a setting, never its value.
need() {
  local name="$1"
  [[ -n "${!name:-}" ]] || die "$name is required and is not in .env (infra/README.md section 8)"
  [[ "${!name}" != *CHANGE_ME* ]] || die "$name still holds the placeholder from the example file"
}
password() {
  local name="$1"
  need "$name"
  [[ "${!name}" =~ ^[A-Za-z0-9]{32,}$ ]] || die "$name must be at least 32 letters or digits (openssl rand -hex 32)"
}
key() {
  local name="$1"
  need "$name"
  [[ "${!name}" =~ ^[A-Za-z0-9/+=_-]{8,}$ ]] || die "$name does not look like a key"
}

store_settings() {
  need BACKUP_STORE; key BACKUP_STORE_KEY_ID; key BACKUP_STORE_KEY; password BACKUP_PASSWORD
  # A folder is accepted only by the tests: compose never passes LFH_BACKUP_TEST_FOLDER_STORE.
  if [[ "${LFH_BACKUP_TEST_FOLDER_STORE:-}" != yes ]]; then
    [[ "$BACKUP_STORE" =~ ^s3:https://[A-Za-z0-9.-]+/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ ]] \
      || die "BACKUP_STORE must look like s3:https://<endpoint>/<bucket>"
  fi
  # restic reads these from its environment, never from a command line.
  export RESTIC_REPOSITORY="$BACKUP_STORE" RESTIC_PASSWORD="$BACKUP_PASSWORD" \
    AWS_ACCESS_KEY_ID="$BACKUP_STORE_KEY_ID" AWS_SECRET_ACCESS_KEY="$BACKUP_STORE_KEY"
}

db_settings() {
  DB_HOST="${DB_HOST:-postgres}"; DB_PORT="${DB_PORT:-5432}"
  need DB_NAME
  [[ "$DB_NAME" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || die "DB_NAME must be lower-case letters, digits and _"
  [[ "$DB_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || die "DB_HOST looks wrong"
  [[ "$DB_PORT" =~ ^[0-9]{1,5}$ ]] || die "DB_PORT must be a number"
}

# --- running things ------------------------------------------------------------------------------------------
WORK=""
CHILD=""
CLUSTER=""        # the throwaway cluster's data folder while it may be running
TESTING=""        # set while a restore test runs
STARTED=$SECONDS

# Runs a command with a hard limit. In the background with `wait`, so a stop signal is acted on at once
# instead of after the command ends. `timeout` passes a signal on to everything the command started.
bounded() {
  local limit="$1" rc=0
  shift
  timeout -k "$KILL_AFTER" "$limit" "$@" <&0 &
  CHILD=$!
  wait "$CHILD" || rc=$?
  CHILD=""
  return "$rc"
}

stop_cluster() {
  [[ -n "$CLUSTER" ]] || return 0
  timeout -k "$KILL_AFTER" 30 "$PG_BIN/pg_ctl" -D "$CLUSTER" -m immediate -w -t 20 stop >/dev/null 2>&1 || true
  CLUSTER=""
}

cleanup() {
  local rc=$?
  trap '' TERM INT HUP
  if [[ -n "$CHILD" ]]; then
    kill -TERM "$CHILD" 2>/dev/null || true
    wait "$CHILD" 2>/dev/null || true
  fi
  stop_cluster
  if [[ -n "$WORK" ]]; then
    rm -rf -- "$WORK" || printf 'lfh-backup: could not remove the work folder; it goes with the container\n' >&8
  fi
  if [[ -n "$TESTING" ]]; then
    printf 'lfh-backup: restore test FAILED; no heartbeat is sent until one passes\n' >&8
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'printf "lfh-backup: stopped by a signal\n" >&8; exit 143' TERM INT HUP

begin() {
  WORK="$(mktemp -d "$WORK_ROOT/lfhb.XXXXXX")" || die "no work folder: $WORK_ROOT is not writable"
  export RESTIC_CACHE_DIR="$WORK/cache" TMPDIR="$WORK"
  # Days in the retention rule are Manila days.
  export TZ=Asia/Manila
}

# One run at a time: backup, restore test and restore share the state volume, so also this lock.
lock() {
  [[ -d "$STATE_DIR" && -w "$STATE_DIR" ]] || die "the state folder $STATE_DIR is missing or not writable"
  exec 9>"$STATE_DIR/lock"
  bounded "$(( T_LOCK + 5 ))" flock -w "$T_LOCK" 9 || die "another backup, restore test or restore is still running; try again when it is done"
}

# --- fixed sentences instead of tool output ------------------------------------------------------------------
said() { grep -qiE -- "$1" "$2" 2>/dev/null; }

why_store() {   # $1 = exit code, $2 = the file with what restic said
  case "$1" in
    10) echo "there is no backup store at BACKUP_STORE (not set up yet, or the address is wrong)"; return ;;
    11) echo "the store is locked by a run that did not end cleanly; the lock can be cleared 30 minutes after it"; return ;;
    12) echo "BACKUP_PASSWORD does not open this store"; return ;;
    124|137) echo "it took too long and was stopped"; return ;;
  esac
  if said 'access ?denied|InvalidAccessKeyId|SignatureDoesNotMatch|not entitled|unauthorized|forbidden' "$2"; then
    echo "the store refused the key (BACKUP_STORE_KEY_ID, BACKUP_STORE_KEY)"
  elif said 'no such host|dial tcp|connection refused|network is unreachable|i/o timeout|TLS handshake|x509' "$2"; then
    echo "the store could not be reached"
  elif said 'no space left' "$2"; then echo "no space left"
  else echo "exit $1"
  fi
}

why_db() {      # $1 = exit code, $2 = the file with what the PostgreSQL tool said
  local state
  if said 'password authentication failed' "$2"; then echo "the database refused the password"
  elif said 'lock timeout|lock_not_available' "$2"; then echo "a table stayed locked (a migration running?)"
  elif said 'permission denied' "$2"; then echo "the login may not read something in the database"
  elif said 'could not connect|connection to server|could not translate host' "$2"; then echo "the database could not be reached"
  elif said 'No space left|could not extend file' "$2"; then echo "no space left"
  elif state="$(grep -oE '(ERROR|FATAL|PANIC): +[0-9A-Z]{5}$' "$2" 2>/dev/null | head -n 1)" && [[ -n "$state" ]]; then
    echo "database error ${state##* }"
  elif [[ "$1" == 124 || "$1" == 137 ]]; then echo "it took too long and was stopped"
  else echo "exit $1"
  fi
}

# restic, quietly. $1 = limit, $2 = the step's name for the log, the rest = arguments. Output in $WORK/out.
store() {
  local limit="$1" step="$2" rc=0
  shift 2
  bounded "$limit" "$RESTIC" "$@" >"$WORK/out" 2>"$WORK/err" || rc=$?
  (( rc == 0 )) || printf 'lfh-backup: %s: FAILED: %s\n' "$step" "$(why_store "$rc" "$WORK/err")" >&2
  return "$rc"
}

when() { TZ=PHT-8 date -d "@$1" '+%Y-%m-%d %H:%M Manila time'; }
size() { if (( $1 >= 1048576 )); then echo "$(( $1 / 1048576 )) MB"; else echo "$(( ($1 + 1023) / 1024 )) KB"; fi; }

# Fills $WORK/list with one line per backup of ours, oldest first: "<epoch> <64-hex id> <label> <bytes>".
# restic prints one JSON array; each object starts with its "time" (doc/075_scripting.rst).
list_backups() {
  local line at id label bytes epoch
  store "$T_SHORT" "list the backups" snapshots --json --no-lock --host "$STORE_HOST" --tag "$STORE_TAG" || return 1
  : >"$WORK/unsorted"
  while IFS= read -r line || [[ -n "$line" ]]; do     # the last line has no newline
    [[ "$line" =~ ^\{\"time\":\"([0-9T:.Z+-]+)\" ]] || continue
    at="${BASH_REMATCH[1]}"
    [[ "$line" == *"/$DUMP_FILE\""* && "$line" =~ \"id\":\"([0-9a-f]{64})\" ]] || continue
    id="${BASH_REMATCH[1]}"
    label=other
    [[ "$line" =~ \"(nightly|pre-deploy)\" ]] && label="${BASH_REMATCH[1]}"
    bytes=0
    [[ "$line" =~ \"total_bytes_processed\":([0-9]+) ]] && bytes="${BASH_REMATCH[1]}"
    epoch="$(date -d "$at" '+%s %N' 2>/dev/null)" || continue      # seconds, then the fraction, for the sort only
    printf '%s %s %s %s\n' "$epoch" "$id" "$label" "$bytes" >>"$WORK/unsorted"
  done < <(tr -d '\r\n' <"$WORK/out" | sed 's/{"time":/\n&/g')
  # By the full time: two backups in one second must still have a right "newest", never the higher ID.
  sort -k1,1n -k2,2n "$WORK/unsorted" | cut -d' ' -f1,3- >"$WORK/list"
}

# --- init ----------------------------------------------------------------------------------------------------
cmd_init() {
  store_settings; begin; lock
  local rc=0
  bounded "$T_SHORT" "$RESTIC" cat config >"$WORK/out" 2>"$WORK/err" || rc=$?
  if (( rc == 0 )); then log "init: the backup store is already set up; nothing changed"; return 0; fi
  # Only "there is no store" goes on. A wrong password or an unreachable store must not start a new one.
  (( rc == 10 )) || die "init: nothing changed: $(why_store "$rc" "$WORK/err")"
  store "$T_SHORT" "init" init || die "init: the backup store was not set up"
  log "init: the backup store is set up and empty"
}

# --- backup --------------------------------------------------------------------------------------------------
verify_newest() {   # $1 = the ID this run made: it is in the store, the newest, and fresh
  local epoch id label bytes age
  list_backups || return 1
  read -r epoch id label bytes < <(tail -n 1 "$WORK/list") || { log "the store lists no backup" >&2; return 1; }
  age=$(( $(date +%s) - epoch ))
  [[ "$id" == "$1" ]] || { log "the newest backup in the store is not the one just made" >&2; return 1; }
  (( age >= -CLOCK_SLACK && age <= SNAPSHOT_MAX_AGE )) || { log "the newest backup has a wrong time" >&2; return 1; }
}

restore_test_fresh() {   # says why not, in $REASON
  local tested snap id age
  REASON="no restore test has passed yet, or the last one did not finish (run restore-test)"
  [[ -f "$MARKER" ]] || return 1
  read -r tested snap id <"$MARKER" || true
  REASON="the record of the last restore test cannot be read (run restore-test)"
  [[ "${tested:-}" =~ ^[0-9]{1,12}$ && "${snap:-}" =~ ^[0-9]{1,12}$ && "${id:-}" =~ ^[0-9a-f]{64}$ ]] || return 1
  age=$(( $(date +%s) - tested ))
  REASON="the last restore test passed more than 35 days ago (run restore-test)"
  (( age >= -CLOCK_SLACK && age <= RESTORE_TEST_MAX_AGE )) || return 1
}

# Failing to reach the monitor is a failed step, not a failed backup: the monitor then alerts by itself.
heartbeat() {
  local rc=0
  if ! restore_test_fresh; then log "heartbeat: NOT sent: $REASON"; return 0; fi
  if [[ -z "${BACKUP_HEARTBEAT_URL:-}" || "$BACKUP_HEARTBEAT_URL" == *CHANGE_ME* ]]; then
    printf 'lfh-backup: heartbeat: NOT sent: BACKUP_HEARTBEAT_URL is not set; the backup is safe but nobody is alerted when backups stop\n' >&2
    return 1
  fi
  if [[ ! "$BACKUP_HEARTBEAT_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/[A-Za-z0-9._~/?=\&%-]*$ ]]; then
    printf 'lfh-backup: heartbeat: NOT sent: BACKUP_HEARTBEAT_URL is not a plain https address\n' >&2
    return 1
  fi
  # The address goes in on standard input, so it is on no command line. The call carries no data.
  bounded "$T_HEARTBEAT" "$CURL" -q --config - >/dev/null 2>&1 <<CONF || rc=$?
url = "$BACKUP_HEARTBEAT_URL"
fail
silent
proto = "=https"
max-time = 15
retry = 2
output = "/dev/null"
CONF
  if (( rc == 0 )); then log "heartbeat: sent"; else log "heartbeat: FAILED (curl exit $rc); the backup itself is safe"; fi
}

cmd_backup() {
  local label="${1:-}" rc=0 id bytes
  [[ "$label" == nightly || "$label" == pre-deploy ]] || die "usage: lfh-backup backup nightly|pre-deploy"
  store_settings; db_settings; password DB_BACKUP_PASSWORD
  begin; lock
  local i
  for (( i = 1; ; i++ )); do
    "$PG_BIN/pg_isready" -q -t 3 -h "$DB_HOST" -p "$DB_PORT" -d "$DB_NAME" -U lfh_backup >/dev/null 2>&1 && break
    (( i < T_SHORT / 5 )) || die "$label backup: FAILED: the database could not be reached; no backup was made"
    bounded 5 sleep 2 || true
  done
  # An empty database (a new server, or half-way through a restore) must never become the newest backup.
  PGPASSWORD="$DB_BACKUP_PASSWORD" PGCONNECT_TIMEOUT=10 bounded "$T_SHORT" "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 \
    -h "$DB_HOST" -p "$DB_PORT" -U lfh_backup -d "$DB_NAME" \
    -c "SELECT to_regclass('lfh.app_user') IS NOT NULL AND to_regclass('public.schema_migrations') IS NOT NULL" \
    >"$WORK/out" 2>"$WORK/err" || rc=$?
  (( rc == 0 )) || die "$label backup: FAILED: $(why_db "$rc" "$WORK/err"); no backup was made"
  [[ "$(tr -d '\r\n' <"$WORK/out")" == t ]] || die "$label backup: FAILED: the database holds none of our tables; no backup was made"
  # A run that was killed leaves a lock behind; this removes only stale ones.
  store "$T_SHORT" "clear old locks" unlock || die "$label backup: FAILED; no backup was made"

  # The dump streams into restic (no plain copy on the disk), and a failed pg_dump makes no snapshot.
  # --compress=0: restic compresses and deduplicates; a compressed dump would change everywhere every night.
  PGPASSWORD="$DB_BACKUP_PASSWORD" PGCONNECT_TIMEOUT=10 bounded "$T_DUMP" "$RESTIC" backup --json \
    --host "$STORE_HOST" --tag "$STORE_TAG,$label" --stdin-filename "$DUMP_FILE" --stdin-from-command -- \
    "$PG_BIN/pg_dump" -Fc --compress=0 --no-password --lock-wait-timeout=60s \
    -h "$DB_HOST" -p "$DB_PORT" -U lfh_backup -d "$DB_NAME" >"$WORK/out" 2>"$WORK/err" || rc=$?
  if (( rc != 0 )); then
    if said 'command failed|pg_dump' "$WORK/err"; then
      die "$label backup: FAILED: the dump failed: $(why_db "$rc" "$WORK/err"); no backup was made"
    fi
    die "$label backup: FAILED: $(why_store "$rc" "$WORK/err"); no backup was made"
  fi
  id="$(grep -F '"message_type":"summary"' "$WORK/out" | grep -oE '"snapshot_id":"[0-9a-f]{64}"' | grep -oE '[0-9a-f]{64}' | tail -n 1)" || true
  bytes="$(grep -F '"message_type":"summary"' "$WORK/out" | grep -oE '"total_bytes_processed":[0-9]+' | grep -oE '[0-9]+$' | tail -n 1)" || true
  [[ -n "$id" ]] || die "$label backup: FAILED: the store gave no backup ID"
  (( ${bytes:-0} > 0 )) || die "$label backup: FAILED: the dump was empty"
  verify_newest "$id" || die "$label backup: FAILED: the backup just made could not be found again"
  log "$label backup: made ${id:0:8}, $(size "$bytes") before compression"

  # One rule for both labels (§2.18). Grouped by host only, so a label or a file name can't split the groups.
  # A backup stays when any one rule keeps it. --keep-within counts back from the newest backup: every backup of
  # those 3 days stays, so a pre-deploy one, or one of a database that holds wrong data, never pushes out that
  # day's good nightly one. Older days keep only their newest.
  store "$T_FORGET" "remove old backups" forget --host "$STORE_HOST" --tag "$STORE_TAG" --group-by host \
    --keep-within 3d --keep-daily 14 --keep-weekly 8 --keep-monthly 12 \
    || die "$label backup: the new backup ${id:0:8} is safe, but removing old ones failed"
  # Then the data only removed backups used (§10.15, ADR 0066). Its own step in every run: `forget --prune` cleans up
  # only when it removed a backup, so a clean-up that was cut off would wait for the next removal. --max-unused 0:
  # restic by default leaves up to 5% unused data. The store still keeps what is deleted here about 14 days (§2.18).
  store "$T_PRUNE" "clean up the store" prune --max-unused 0 \
    || die "$label backup: the new backup ${id:0:8} is safe, but the data of removed backups could not be cleaned up"
  store "$T_CHECK" "check the store" check \
    || die "$label backup: the backup ${id:0:8} was made, but the CHECK OF THE STORE FAILED; tell the Chief AI today"
  # restic's prune ends well also when the store refused to delete a data file, and its check then only mentions
  # "<n> additional files were found in the repo". There is no exit code for it, so this reads the words of the pinned
  # restic (0.20.0); test/run.sh with the real restic fails when an upgrade changes them. After a good prune there are
  # none, also after a backup that was cut off: prune deletes those files too.
  local leftover=""
  if said 'additional files were found' "$WORK/out" || said 'additional files were found' "$WORK/err"; then leftover=yes; fi
  verify_newest "$id" || die "$label backup: FAILED: the backup just made is not in the store after the clean-up"
  [[ -z "$leftover" ]] || die "$label backup: the new backup ${id:0:8} is safe, but old data files could not be removed from the store"
  log "$label backup: done; the store is checked and holds $(wc -l <"$WORK/list" | tr -d ' ') backups ($(( SECONDS - STARTED )) s)"
  if [[ "$label" == nightly ]]; then heartbeat || exit 1; fi
}

# --- restore -------------------------------------------------------------------------------------------------
choose_backup() {   # $1 = "latest" or the start of an ID. Sets SNAP_ID and SNAP_AT.
  local want="$1" epoch id label bytes n=0
  SNAP_ID=""
  list_backups || die "the backups could not be listed"
  [[ -s "$WORK/list" ]] || die "the store holds no backup"
  if [[ "$want" == latest ]]; then
    read -r SNAP_AT SNAP_ID label bytes < <(tail -n 1 "$WORK/list")
    return 0
  fi
  [[ "$want" =~ ^[0-9a-f]{8,64}$ ]] || die "a backup ID is 8 or more of the letters a-f and digits (see: status)"
  while read -r epoch id label bytes; do
    if [[ "$id" == "$want"* ]]; then SNAP_ID="$id"; SNAP_AT="$epoch"; n=$(( n + 1 )); fi
  done <"$WORK/list"
  (( n == 1 )) || die "that ID matches $n backups; see: status"
}

# The one restore, used by `restore` and `restore-test` alike. Runs in a child bash under `timeout`.
# Everything is one transaction: the backup, the clean-up after a restore (ADR 0058 Decision 7) and the checks.
# COMMIT is sent only when restic and pg_restore both ended well and the clean-up and checks files were read to
# their end, and psql runs it only when the last statement of restore-checks.sql set `checks_done`. So a cut-off
# backup, or a missing, cut-off or empty file, leaves nothing behind, and the site can never see restored
# sessions, codes or unsent emails before they were cleaned up.
apply_backup() {
  set -o pipefail
  {
    printf 'BEGIN;\n'
    if "$RESTIC" dump --no-lock "$SNAP_ID" "/$DUMP_FILE" 2>"$WORK/err.store" \
      | "$PG_BIN/pg_restore" --exit-on-error -L "$WORK/contents" -f - 2>"$WORK/err.pgrestore"; then
      cat -- "$CLEANUP_SQL" "$CHECKS_SQL" 2>"$WORK/err.files" \
        && printf '\n\\if :{?checks_done}\nCOMMIT;\n\\echo lfh-restore: committed=yes\n\\endif\n'
    fi
  } | "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -v image_versions="$IMAGE_VERSIONS" \
      -U lfh_owner -f - >"$WORK/out" 2>"$WORK/err"
}
export -f apply_backup

fact() { grep -E "^lfh-restore: $1=" "$WORK/out" | tail -n 1 | cut -d= -f2- | tr -d '\r'; }

# Restores SNAP_ID through PGHOST, PGPORT, PGDATABASE and PGPASSWORD, as lfh_owner. Prints counts only.
restore_backup() {
  local rc=0
  # The backup's list of contents, without the extension: lfh_owner can't create it, and bootstrap.sql has.
  bounded "$T_CONTENTS" bash -c 'set -o pipefail; "$1" dump --no-lock "$2" "$3" 2>"$4/err.store" | "$5/pg_restore" -l >"$4/toc" 2>"$4/err"; exit "${PIPESTATUS[1]}"' \
    _ "$RESTIC" "$SNAP_ID" "/$DUMP_FILE" "$WORK" "$PG_BIN" || rc=$?
  if (( rc != 0 )) || [[ ! -s "$WORK/toc" ]]; then
    printf 'lfh-backup: this backup cannot be read as a database dump\n' >&2
    return 1
  fi
  tr -d '\r' <"$WORK/toc" \
    | sed -E 's/^[0-9]+; [0-9]+ [0-9]+ (EXTENSION - btree_gist|COMMENT - EXTENSION btree_gist)( |$)/;&/' >"$WORK/contents"
  IMAGE_VERSIONS="$(cd "$MIGRATIONS_DIR" && ls -- *.sql | sed -E 's/^([0-9]+)_.*/\1/' | LC_ALL=C sort | paste -sd, -)"
  [[ "$IMAGE_VERSIONS" =~ ^[0-9]+(,[0-9]+)*$ ]] || { log "no migration files in this image" >&2; return 1; }
  export WORK RESTIC PG_BIN SNAP_ID DUMP_FILE IMAGE_VERSIONS CLEANUP_SQL CHECKS_SQL
  bounded "$T_RESTORE" bash -c apply_backup || rc=$?
  if (( rc != 0 )) || [[ "$(fact committed)" != yes ]]; then
    local why; why="$(fact failed)"
    if [[ ! -r "$CLEANUP_SQL" || ! -r "$CHECKS_SQL" ]]; then why="the clean-up or checks file is missing from this image"; fi
    if [[ -z "$why" && -s "$WORK/err" ]]; then why="$(why_db "$rc" "$WORK/err")"; fi
    [[ -n "$why" ]] || why="the backup is damaged or could not be read to its end"
    printf 'lfh-backup: the restore FAILED and nothing of it was kept: %s\n' "$why" >&2
    return 1
  fi
  # The checks' own numbers, or it is not called restored. COMMIT above already depends on them; this is the second lock.
  if [[ ! "$(fact tables)" =~ ^[1-9][0-9]*$ || ! "$(fact rows)" =~ ^[0-9]+$ || ! "$(fact migrations)" =~ ^[1-9][0-9]*\ of\ [1-9][0-9]*$ ]]; then
    printf 'lfh-backup: the restore FAILED: the checks gave no numbers. The database holds an unchecked copy: do not use it\n' >&2
    return 1
  fi
  log "restored: $(fact tables) tables, $(fact rows) rows; migrations $(fact migrations)"
  log "clean-up: $(fact sessions_ended) sessions ended, $(fact codes_voided) sign-in codes voided, $(fact invites_voided) parent invites voided, $(fact outbox_cancelled) unsent emails or pushes cancelled, $(fact reminders_kept) reminders kept"
}

cmd_restore_test() {
  store_settings; db_settings
  begin; lock
  # From here on this is a test, and only one that finishes writes a pass. The last pass goes first, so a run that is
  # killed with no chance to clean up (out of memory, a server crash) leaves none either. A run that ended before
  # this line (a missing setting, another job still running) tested nothing: the last pass stays, until its 35 days.
  TESTING=1
  rm -f -- "$MARKER" || die "restore test: the record of the last pass could not be removed"
  local pw sock pg_owner_pw pg_app_pw rc=0
  random() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
  store "$T_SHORT" "clear old locks" unlock || die "restore test: could not start"
  choose_backup latest
  log "restore test: backup ${SNAP_ID:0:8} of $(when "$SNAP_AT")"

  # A throwaway cluster: a socket in the private work folder, no network port, passwords nobody ever sees.
  pw="$(random)"; pg_owner_pw="$(random)"; pg_app_pw="$(random)"
  sock="$WORK/s"; mkdir "$sock"
  printf '%s\n' "$pw" >"$WORK/pw"
  bounded "$T_SHORT" "$PG_BIN/initdb" -D "$WORK/pg" -U postgres --pwfile="$WORK/pw" --auth=scram-sha-256 \
    --encoding=UTF8 --no-sync >"$WORK/out" 2>"$WORK/err" || die "restore test: the throwaway database could not be made"
  # Nothing here needs to survive a crash; small, because it lives in memory (tmpfs) with the container.
  cat >>"$WORK/pg/postgresql.conf" <<CONF
listen_addresses = ''
unix_socket_directories = '$sock'
port = $THROWAWAY_PORT
fsync = off
synchronous_commit = off
full_page_writes = off
wal_level = minimal
max_wal_senders = 0
min_wal_size = '32MB'
max_wal_size = '128MB'
max_connections = 10
max_parallel_maintenance_workers = 0
CONF
  CLUSTER="$WORK/pg"
  bounded "$T_SHORT" "$PG_BIN/pg_ctl" -D "$CLUSTER" -l "$WORK/pg.log" -w -t 100 start >/dev/null 2>&1 8>&- 9>&- \
    || die "restore test: the throwaway database did not start"
  export PGHOST="$sock" PGPORT="$THROWAWAY_PORT" PGCONNECT_TIMEOUT=10
  PGPASSWORD="$pw" bounded "$T_SHORT" "$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres \
    -v dbname="$DB_NAME" -v owner_pw="$pg_owner_pw" -v app_pw="$pg_app_pw" -v worker_pw="$(random)" \
    -v auth_pw="$(random)" -v backup_pw="$(random)" -f "$BOOTSTRAP_SQL" >"$WORK/out" 2>"$WORK/err" \
    || die "restore test: bootstrap.sql failed on the throwaway database: $(why_db 1 "$WORK/err")"

  export PGDATABASE="$DB_NAME"
  PGPASSWORD="$pg_owner_pw" restore_backup || die "restore test: the backup ${SNAP_ID:0:8} could not be restored"

  # Signed in as the API's login with no user set, no table shows a row (SKILL.md §4.6).
  PGPASSWORD="$pg_app_pw" bounded "$T_APP_CHECK" "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate \
    -U lfh_app -f "$APP_CHECK_SQL" >"$WORK/out" 2>"$WORK/err" || rc=$?
  (( rc == 0 )) || die "restore test: the row-level security check could not run: $(why_db "$rc" "$WORK/err")"
  [[ "$(fact app_tables)" =~ ^[1-9][0-9]*$ && "$(fact app_rows)" == 0 ]] \
    || die "restore test: the API's login sees rows with no signed-in user"
  log "row-level security: the API's login sees 0 rows in $(fact app_tables) tables with no signed-in user"
  stop_cluster

  store "$T_CHECK_DATA" "check the store, reading all data" check --read-data || die "restore test: the store is damaged"
  log "store: every stored piece was read and is intact"
  printf '%s %s %s\n' "$(date +%s)" "$SNAP_AT" "$SNAP_ID" >"$MARKER.new"
  mv -f -- "$MARKER.new" "$MARKER"
  TESTING=""
  log "restore test: PASSED on $(when "$(date +%s)") with the backup of $(when "$SNAP_AT") ($(( SECONDS - STARTED )) s). Write this line in RELEASE.md"
}

NOT_STARTED="The site must NOT be started. Unless the line above says otherwise, nothing was kept and the database is as empty as before: fix the cause and run restore again. If restore says the database is not empty, start again with a new database name (infra/README.md 8.6)"

cmd_restore() {
  local want="${1:-latest}" confirm="${RESTORE_CONFIRM:-}" state rc=0
  store_settings; db_settings; password DB_OWNER_PASSWORD
  begin; lock
  export PGHOST="$DB_HOST" PGPORT="$DB_PORT" PGDATABASE="$DB_NAME" PGCONNECT_TIMEOUT=10
  # Never over a database that holds anything of ours.
  PGPASSWORD="$DB_OWNER_PASSWORD" bounded "$T_SHORT" "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -U lfh_owner -c \
    "SELECT CASE WHEN to_regnamespace('lfh') IS NOT NULL OR to_regnamespace('audit') IS NOT NULL
                   OR to_regclass('public.schema_migrations') IS NOT NULL THEN 'filled'
                 WHEN NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN 'no-bootstrap'
                 ELSE 'empty' END" >"$WORK/out" 2>"$WORK/err" || rc=$?
  (( rc == 0 )) || die "restore: nothing changed: $(why_db "$rc" "$WORK/err"). On a new server run db-bootstrap first (infra/README.md 8.6)"
  state="$(tr -d '\r\n' <"$WORK/out")"
  case "$state" in
    empty) ;;
    filled) die "restore: REFUSED: this database is not empty; a restore never overwrites one. Nothing changed" ;;
    *) die "restore: nothing changed: run db-bootstrap first (infra/README.md 8.6)" ;;
  esac
  choose_backup "$want"
  log "restore: backup ${SNAP_ID:0:8} of $(when "$SNAP_AT"). Everything saved after that time is not in it"
  if [[ -z "$confirm" ]]; then
    [[ -t 0 ]] || die "restore: no terminal to ask at; nothing changed (tests set RESTORE_CONFIRM)"
    read -r -p "Put this backup into the empty production database? Type restore to go on: " confirm || true
  fi
  [[ "$confirm" == restore ]] || die "restore: stopped; nothing changed"
  if ! PGPASSWORD="$DB_OWNER_PASSWORD" restore_backup; then
    die "restore: FAILED. $NOT_STARTED"
  fi
  log "restore: DONE ($(( SECONDS - STARTED )) s). Before the site starts: run migrate, then do again what was changed or undone since $(when "$SNAP_AT"): email addresses, family erasures, ended parent links and the rest (RELEASE.md section 5)"
}

# --- status --------------------------------------------------------------------------------------------------
cmd_status() {
  local epoch id label bytes tested snap
  store_settings; begin
  list_backups || die "status: the backups could not be listed"
  log "status: $(wc -l <"$WORK/list" | tr -d ' ') backups in the store, newest last"
  while read -r epoch id label bytes; do
    log "  ${id:0:8}  $(when "$epoch")  $label  $(size "$bytes")"
  done <"$WORK/list"
  if restore_test_fresh; then
    read -r tested snap id <"$MARKER"
    log "status: last restore test passed on $(when "$tested") with the backup of $(when "$snap")"
  else
    log "status: $REASON; no heartbeat is sent until one passes"
  fi
}

[[ "${LFH_ENV:-}" == prod ]] || die "refused: backups run on production only (LFH_ENV is not prod; SKILL.md §2.18)"
case "${1:-}" in
  init) cmd_init ;;
  backup) cmd_backup "${2:-}" ;;
  restore-test) cmd_restore_test ;;
  status) cmd_status ;;
  restore) cmd_restore "${2:-latest}" ;;
  *) die "usage: lfh-backup init | backup nightly|pre-deploy | restore-test | status | restore [backup id]" ;;
esac
