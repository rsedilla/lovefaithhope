#!/usr/bin/env bash
# Tests for infra/backup/lfh-backup.sh (SKILL.md §2.18, §2.19; ADR 0058) with real PostgreSQL 18 dumps and
# restores. Synthetic data only (db/seeds). Two modes:
#
#   bash infra/backup/test/run.sh
#       Everywhere. restic is a small stand-in made below: it proves what the script does, not what restic does.
#   bash infra/backup/test/run.sh --real-restic
#       CI, inside the built lfh-migrate image: the real restic with a folder as its store, and the script, SQL and
#       PostgreSQL tools that are IN the image. Fails, never skips, when anything of the image is missing.
#
# It makes its own throwaway cluster on 127.0.0.1:$TEST_PORT and removes it. It never touches another one.
set -u

MODE=stand-in
[[ "${1:-}" == --real-restic ]] && MODE=real
[[ $# == 0 || "$MODE" == real ]] || { echo "usage: run.sh [--real-restic]" >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
TEST_PORT="${TEST_PORT:-5439}"
[[ "$TEST_PORT" != 5432 && "$TEST_PORT" != 5433 ]] || { echo "Refusing to use port $TEST_PORT" >&2; exit 2; }

pass=0; fail=0
ok()  { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }
is()  { if eval "$1"; then ok "$2"; else bad "$2 -- $(tail -n 6 <<<"$OUT")"; fi; }
pw()  { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

if [[ "$MODE" == real ]]; then
  for t in restic curl flock dbmate lfh-backup lfh-db; do
    command -v "$t" >/dev/null || { echo "FAIL: --real-restic, but $t is not in this image" >&2; exit 1; }
  done
  [[ "$(restic version)" == "restic 0.20.0 "* ]] || { echo "FAIL: restic is not the pinned 0.20.0" >&2; exit 1; }
  PG_BIN=/usr/lib/postgresql/18/bin; DBMATE=dbmate
  SCRIPT=/usr/local/bin/lfh-backup; DBSCRIPT=/usr/local/bin/lfh-db
  # What is in the image is what is in the repository, and https can be checked (Debian's list of authorities).
  for f in backup/lfh-backup.sh:/usr/local/bin/lfh-backup backup/restore-cleanup.sql:/db/restore-cleanup.sql \
           backup/restore-checks.sql:/db/restore-checks.sql backup/restore-app-check.sql:/db/restore-app-check.sql; do
    cmp -s "$REPO/infra/${f%%:*}" "${f##*:}" || { echo "FAIL: ${f##*:} in the image is not infra/${f%%:*}" >&2; exit 1; }
  done
  [[ -s /etc/ssl/certs/ca-certificates.crt ]] || { echo "FAIL: no certificate authorities in this image" >&2; exit 1; }
  [[ -d /state && -w /state ]] || { echo "FAIL: /state is not writable by $(id -un)" >&2; exit 1; }
else
  PG_BIN="${PG_BIN:-C:/Users/SOIT/lfh-tools/pgsql18/bin}"
  DBMATE="${DBMATE:-C:/Users/SOIT/lfh-tools/bin/dbmate.exe}"
  [[ "$DBMATE" == */* ]] || DBMATE="$(command -v "$DBMATE")"
  SCRIPT="$REPO/infra/backup/lfh-backup.sh"; DBSCRIPT="$REPO/infra/db/lfh-db.sh"
  export LFH_MIGRATIONS_DIR="$REPO/db/migrations" LFH_SEEDS_DIR="$REPO/db/seeds" LFH_BOOTSTRAP_SQL="$REPO/infra/bootstrap.sql" \
    LFH_RESTORE_CLEANUP_SQL="$REPO/infra/backup/restore-cleanup.sql" LFH_RESTORE_CHECKS_SQL="$REPO/infra/backup/restore-checks.sql" \
    LFH_RESTORE_APP_CHECK_SQL="$REPO/infra/backup/restore-app-check.sql" LFH_PG_BIN="$PG_BIN"
fi
"$PG_BIN/psql" --version | grep -q ' 18\.' || { echo "psql at $PG_BIN is not PostgreSQL 18" >&2; exit 2; }

LFH_CLEANUP="${LFH_RESTORE_CLEANUP_SQL:-/db/restore-cleanup.sql}"; LFH_CHECKS="${LFH_RESTORE_CHECKS_SQL:-/db/restore-checks.sql}"

T="$(mktemp -d)"; T="$(cd "$T" && { pwd -W 2>/dev/null || pwd; })"     # native Windows programs need C:/...
mkdir "$T/bin" "$T/state" "$T/work" "$T/sock"
export LFH_BACKUP_WORK_ROOT="$T/work"
# In the image the state folder is the real /state volume, so its owner and mode are tested too.
STATE="$T/state"; [[ "$MODE" == real ]] && STATE=/state
export LFH_BACKUP_STATE_DIR="$STATE"
finish() {
  "$PG_BIN/pg_ctl" -D "$T/pg" -m immediate -w stop >/dev/null 2>&1
  [[ -z "${T:-}" ]] || rm -rf -- "$T"
}
trap finish EXIT

export LFH_ENV=prod DB_HOST=127.0.0.1 DB_PORT="$TEST_PORT" DB_NAME=lfh
export POSTGRES_PASSWORD="$(pw)" DB_OWNER_PASSWORD="$(pw)" DB_APP_PASSWORD="$(pw)" DB_WORKER_PASSWORD="$(pw)" \
  DB_AUTH_PASSWORD="$(pw)" DB_BACKUP_PASSWORD="$(pw)"
STORE_MARK="storemark$RANDOM$RANDOM"; BEAT_MARK="beatmark$RANDOM$RANDOM"
export BACKUP_STORE="$T/$STORE_MARK" BACKUP_STORE_KEY_ID="keyid$(pw)" BACKUP_STORE_KEY="key$(pw)" BACKUP_PASSWORD="$(pw)" \
  BACKUP_HEARTBEAT_URL="https://monitor.invalid/$BEAT_MARK" LFH_BACKUP_TEST_FOLDER_STORE=yes
export LFH_T_LOCK=2 LFH_KILL_AFTER=5

# --- stand-ins -----------------------------------------------------------------------------------------------
# curl: records what it was asked to call, and quotes the address in its error like the real one.
export BEATS="$T/beats"; : >"$BEATS"
cat >"$T/bin/fake-curl" <<'FAKE'
#!/usr/bin/env bash
conf="$(cat)"
echo "args=$* $(grep '^url' <<<"$conf")" >>"$BEATS"
if [[ "${FAKE_CURL_RC:-0}" != 0 ]]; then echo "curl: could not reach $(grep '^url' <<<"$conf")" >&2; echo "$conf"; fi
exit "${FAKE_CURL_RC:-0}"
FAKE
export LFH_CURL="$T/bin/fake-curl"

if [[ "$MODE" == stand-in ]]; then
  cat >"$T/bin/fake-restic" <<'FAKE'
#!/usr/bin/env bash
# Just enough of restic: one folder per snapshot holding `data`, `sum` and `meta` (the JSON object). Its errors quote
# the store's address and the keys on purpose: the script must never pass them on.
R="$RESTIC_REPOSITORY"
echo "$*" >>"$FAKE_CALLS"
loud() { echo "Fatal: $1 at $R key $AWS_ACCESS_KEY_ID $AWS_SECRET_ACCESS_KEY pw $RESTIC_PASSWORD" >&2; exit "$2"; }
hash() { printf '%s' "$RESTIC_PASSWORD" | sha256sum | cut -c1-64; }
cmd="$1"; shift
[[ "${FAKE_RESTIC_FAIL:-}" != "$cmd" ]] || loud "${FAKE_RESTIC_SAYS:-something}" "${FAKE_RESTIC_RC:-1}"
if [[ "$cmd" == init ]]; then
  [[ ! -e "$R/config" ]] || loud "config already exists" 1
  mkdir -p "$R/s"; hash >"$R/config"; exit 0
fi
[[ -e "$R/config" ]] || loud "repository does not exist" 10
[[ "$(cat "$R/config")" == "$(hash)" ]] || loud "wrong password" 12
snaps() { local s=""; printf '['; for d in "$R"/s/*/; do [[ -f "$d/meta" ]] || continue; printf '%s%s' "$s" "$(cat "$d/meta")"; s=,; done; printf ']\n'; }
case "$cmd" in
  cat) echo '{"version":2}' ;;
  unlock) ;;
  backup)
    while [[ "$1" != -- ]]; do case "$1" in --host) h="$2"; shift ;; --tag) t="$2"; shift ;; --stdin-filename) f="$2"; shift ;; esac; shift; done; shift
    id="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"; d="$R/s/$(date +%s%N)-$id"; mkdir "$d"
    if ! "$@" >"$d/data" 2>"$d/err"; then sed 's/^/subprocess pg_dump: /' "$d/err" >&2; rm -r "$d"; loud "command failed: exit status 1" 1; fi
    rm "$d/err"; sha256sum <"$d/data" >"$d/sum"; n="$(wc -c <"$d/data" | tr -d ' ')"
    printf '{"time":"%s","tree":"%064d","paths":["/%s"],"hostname":"%s","username":"postgres","tags":["%s"],"program_version":"restic 0.20.0","summary":{"backup_start":"x","total_bytes_processed":%s},"id":"%s","short_id":"%s"}' \
      "$(date -u +%Y-%m-%dT%H:%M:%S.%NZ)" 0 "$f" "$h" "${t//,/\",\"}" "$n" "$id" "${id:0:8}" >"$d/meta"
    [[ -z "${FAKE_LOSE_SNAPSHOT:-}" ]] || rm -r "$d"
    printf '{"message_type":"status","percent_done":1}\n{"message_type":"summary","total_bytes_processed":%s,"snapshot_id":"%s"}\n' "$n" "$id" ;;
  snapshots) snaps ;;
  forget)   # the newest of each day, and with --keep-within 3d all of the 3 days before the newest; weeks and months only with the real restic
    from="$(ls "$R/s" | tail -n 1)"; from="${from:0:10}"; [[ " $* " != *" --keep-within 3d "* ]] || from=$(( from - 3 * 86400 ))
    prev=""; prevday=""; prevat=0
    for d in "$R"/s/*/; do [[ -d "$d" ]] || continue; d="${d%/}"; b="${d##*/}"; day="$(TZ=PHT-8 date -d "@${b:0:10}" +%F)"
      [[ "$day" != "$prevday" ]] || (( prevat >= from )) || rm -r "$prev"; prev="$d"; prevday="$day"; prevat="${b:0:10}"; done ;;
  prune) rm -rf "$R/data" ;;     # here only files that belong to no backup are in it
  check)
    n="$(find "$R/data" -type f 2>/dev/null | wc -l | tr -d ' ')"
    (( n == 0 )) || printf '%s additional files were found in the repo, which likely contain duplicate data.\n' "$n"
    [[ " $* " == *" --read-data "* ]] || exit 0
    for d in "$R"/s/*/; do [[ "$(sha256sum <"$d/data")" == "$(cat "$d/sum")" ]] || loud "pack is damaged" 1; done ;;
  dump)
    [[ "$1" == --no-lock ]] && shift
    d="$(ls -d "$R"/s/*-"$1" 2>/dev/null)" && [[ -n "$d" ]] || loud "no such snapshot" 1
    cat "$d/data"; [[ "$(sha256sum <"$d/data")" == "$(cat "$d/sum")" ]] || loud "data is damaged" 1 ;;
  *) loud "unexpected command $cmd" 99 ;;
esac
FAKE
  export LFH_RESTIC="$T/bin/fake-restic" FAKE_CALLS="$T/calls"; : >"$FAKE_CALLS"
  if ! command -v flock >/dev/null; then
    # Git Bash has no flock: this one is "taken" when a test says so. CI uses the real one.
    printf '#!/usr/bin/env bash\n[[ -z "${FAKE_LOCKED:-}" ]]\n' >"$T/bin/flock"; NO_FLOCK=1
  fi
fi
chmod +x "$T"/bin/*; export PATH="$(cd "$T/bin" && pwd):$PATH"

ALL="$T/all-output"; : >"$ALL"
run() { OUT="$(bash "$SCRIPT" "$@" 2>&1 </dev/null)"; RC=$?; printf '%s\n' "$OUT" >>"$ALL"; }
db()  { PGPASSWORD="$POSTGRES_PASSWORD" "$PG_BIN/psql" -X -At -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$TEST_PORT" -U postgres -d "${2:-lfh}" -c "$1" | tr -d '\r'; }
beats() { wc -l <"$BEATS" | tr -d ' '; }
backups() { bash "$SCRIPT" status 2>/dev/null </dev/null | grep -cE '^lfh-backup:   [0-9a-f]{8} '; }
no_leftovers() { [[ -z "$(ls -A "$T/work")" ]]; }
mark() { printf '%s %s %064d\n' "$1" "$1" 0 >"$STATE/restore-test-passed"; }

echo "set-up ($MODE restic): own cluster on port $TEST_PORT, the synthetic database"
printf '%s\n' "$POSTGRES_PASSWORD" >"$T/pwfile"
"$PG_BIN/initdb" -D "$T/pg" -U postgres --pwfile="$T/pwfile" --auth=scram-sha-256 --encoding=UTF8 --no-sync >/dev/null 2>&1 || { echo "initdb failed" >&2; exit 1; }
{ echo "listen_addresses = '127.0.0.1'"; echo "port = $TEST_PORT"; echo "unix_socket_directories = '$T/sock'"; echo "fsync = off"; } >>"$T/pg/postgresql.conf"
"$PG_BIN/pg_ctl" -D "$T/pg" -l "$T/pg.log" -w start >/dev/null 2>&1 || { echo "the test cluster did not start" >&2; exit 1; }
LFH_DBMATE="$DBMATE" LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" bootstrap >/dev/null 2>&1 \
  && LFH_ENV=staging LFH_SEED_SYNTHETIC=yes LFH_DBMATE="$DBMATE" LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" migrate >/dev/null 2>&1 \
  || { echo "the synthetic database could not be made" >&2; exit 1; }
# States an old copy must not bring back, and ones it must keep. Synthetic, no real address.
db "SET session_replication_role = replica;
DELETE FROM lfh.notification;   -- the seeds' own outbox rows, so the counts below are exact
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
  SELECT sha256(convert_to(id::text || n, 'UTF8')), id, now(), now() + interval '1 day', now() + interval '9 days'
  FROM (SELECT id FROM lfh.app_user ORDER BY email LIMIT 3) u, generate_series(1, 2) n;
INSERT INTO lfh.push_subscription (user_id, session_id_hash, endpoint, p256dh, auth_secret)
  SELECT user_id, id_hash, 'https://push.example.invalid/' || public_id, 'k', 's' FROM lfh.user_session LIMIT 2;
INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at, consumed_at)
  SELECT id, 'reset_password', sha256('synthetic'), now() + interval '15 minutes', c
  FROM (SELECT id FROM lfh.app_user ORDER BY email LIMIT 2) u, (VALUES (NULL::timestamptz), (now())) v(c);
DELETE FROM lfh.link_invite;
INSERT INTO lfh.link_invite (guardian_id, code_hash, created_at, expires_at, voided_at, consumed_at, consumed_by_user_id, created_by_user_id)
  SELECT g.id, sha256(convert_to('synthetic invite ' || v.n, 'UTF8')), now() - v.age, now() - v.age + interval '72 hours', v.voided,
         v.used, CASE WHEN v.used IS NOT NULL THEN u.id END, u.id
  FROM (SELECT id, row_number() OVER (ORDER BY id) AS i FROM lfh.guardian) g,
       (SELECT id FROM lfh.app_user ORDER BY email LIMIT 1) u,
       (VALUES (1, 1, interval '1 hour', NULL::timestamptz, NULL::timestamptz), (2, 2, interval '4 days', NULL, NULL),
               (3, 1, interval '5 hours', now() - interval '1 hour', NULL), (4, 1, interval '6 hours', NULL, now() - interval '2 hours')) v(n, i, age, voided, used)
  WHERE g.i = v.i;   -- open, open but expired, voided, used
INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload, status)
  SELECT 'reset_password_code', 'email', user_id, id, '{\"code\":\"000000\"}', 'pending' FROM lfh.auth_code WHERE consumed_at IS NULL;
INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, reminder_offset, not_before, next_attempt_at, status, sent_at, locked_at)
  SELECT 'reminder', 'email', g.id, interval '24 hours', now() + v.d, now() + v.d, v.s::lfh.notification_status, v.sent, v.l
  FROM (SELECT id FROM lfh.guardian ORDER BY id LIMIT 1) g,
       (VALUES (interval '3 days', 'pending', NULL::timestamptz, NULL::timestamptz), (interval '-1 hour', 'pending', NULL, NULL),
               (interval '-2 hours', 'sending', NULL, now()), (interval '-1 day', 'sent', now(), NULL),
               (interval '-1 day', 'failed', NULL, NULL)) v(d, s, sent, l);
INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, status)
  SELECT 'booking_confirmed', 'email', id, 'pending' FROM lfh.guardian ORDER BY id LIMIT 1;" >/dev/null || { echo "set-up rows failed" >&2; exit 1; }

# Per table: rows and a hash of every row. The tables the clean-up changes or logs to are compared on their own.
CONTENT="SELECT string_agg(t || '=' || n || ':' || h, E'\n' ORDER BY t) FROM (
  SELECT n.nspname || '.' || c.relname AS t, x.n, x.h FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
  LATERAL (SELECT (xpath('/row/n/text()', d))[1]::text AS n, (xpath('/row/h/text()', d))[1]::text AS h
    FROM query_to_xml(format('SELECT count(*) AS n, coalesce(md5(string_agg(md5(r::text), '''' ORDER BY r::text)), ''-'') AS h FROM %I.%I r',
                             n.nspname, c.relname), false, true, '') d) x
  WHERE c.relkind = 'r' AND (n.nspname IN ('lfh', 'audit') OR c.relname = 'schema_migrations')
    AND c.relname NOT IN ('user_session', 'push_subscription', 'auth_code', 'notification', 'auth_event', 'link_invite', 'change_log')) s"
BEFORE="$(db "$CONTENT")"
is '[[ "$(wc -l <<<"$BEFORE")" -gt 30 && "$(grep -c "=[1-9]" <<<"$BEFORE")" -gt 10 ]]' "the source holds more than 30 tables, more than 10 of them with rows"

echo "settings and refusals"
LFH_ENV=staging run backup nightly
is '[[ $RC != 0 && "$OUT" == *"production only"* ]]' "staging is refused"
LFH_ENV= run restore-test
is '[[ $RC != 0 && "$OUT" == *"production only"* ]]' "no LFH_ENV is refused"
for v in BACKUP_STORE BACKUP_STORE_KEY_ID BACKUP_STORE_KEY BACKUP_PASSWORD DB_BACKUP_PASSWORD DB_NAME; do
  OUT="$(export "$v="; bash "$SCRIPT" backup pre-deploy 2>&1)"; RC=$?
  is '[[ $RC != 0 && "$OUT" == *"$v is required"* ]]' "missing $v is refused by name"
  OUT="$(export "$v=CHANGE_ME"; bash "$SCRIPT" backup pre-deploy 2>&1)"; RC=$?
  is '[[ $RC != 0 && "$OUT" == *"$v still holds the placeholder"* ]]' "$v=CHANGE_ME is refused"
done
OUT="$(BACKUP_PASSWORD=short-and-odd bash "$SCRIPT" status 2>&1)"; RC=$?
is '[[ $RC != 0 && "$OUT" == *"BACKUP_PASSWORD must be"* && "$OUT" != *short-and-odd* ]]' "a weak BACKUP_PASSWORD is refused without showing it"
LFH_BACKUP_TEST_FOLDER_STORE= run status
is '[[ $RC != 0 && "$OUT" == *"BACKUP_STORE must look like"* ]]' "without the test switch, a folder is not a store"
OUT="$(DB_OWNER_PASSWORD= bash "$SCRIPT" restore 2>&1)"; RC=$?
is '[[ $RC != 0 && "$OUT" == *"DB_OWNER_PASSWORD is required"* ]]' "restore needs the owner password"
run nonsense; is '[[ $RC != 0 && "$OUT" == *usage* ]]' "an unknown command is refused"
run backup weekly; is '[[ $RC != 0 && "$OUT" == *usage* ]]' "an unknown backup label is refused"

echo "init"
run backup nightly
is '[[ $RC != 0 && "$OUT" == *"no backup store at BACKUP_STORE"* && ! -e "$BACKUP_STORE" ]]' "the nightly job never creates a store"
run init; is '[[ $RC == 0 && "$OUT" == *"set up and empty"* ]]' "init sets the store up"
run init; is '[[ $RC == 0 && "$OUT" == *"already set up; nothing changed"* ]]' "a second init changes nothing"
OUT="$(BACKUP_PASSWORD="$(pw)" bash "$SCRIPT" init 2>&1)"; RC=$?
is '[[ $RC != 0 && "$OUT" == *"does not open this store"* ]]' "init with another password is refused"
run restore-test; is '[[ $RC != 0 && "$OUT" == *"holds no backup"* && "$OUT" == *"restore test FAILED"* ]]' "a restore test of an empty store fails"

echo "backup"
OUT="$(DB_BACKUP_PASSWORD="$(pw)" bash "$SCRIPT" backup nightly 2>&1)"; RC=$?; printf '%s\n' "$OUT" >>"$ALL"
is '[[ $RC != 0 && "$OUT" == *"FAILED: the database refused the password; no backup was made"* ]]' "a dump with a wrong password fails"
db "REVOKE SELECT ON lfh.client FROM lfh_backup" >/dev/null; mark "$(date +%s)"
run backup nightly
is '[[ $RC != 0 && "$OUT" == *"may not read something"* && "$(backups)" == 0 && "$(beats)" == 0 ]]' "a dump that can't read a table fails: no backup, no heartbeat, even after a good restore test"
db "GRANT SELECT ON lfh.client TO lfh_backup" >/dev/null; rm "$STATE/restore-test-passed"
run backup nightly
is '[[ $RC == 0 && "$OUT" == *"nightly backup: done"* && "$(backups)" == 1 ]]' "a nightly backup is made, checked and listed"
is '[[ "$OUT" == *"heartbeat: NOT sent: no restore test has passed yet"* && "$(beats)" == 0 ]]' "no restore test yet: no heartbeat"
run backup pre-deploy
is '[[ $RC == 0 && "$OUT" != *heartbeat* && "$(beats)" == 0 ]]' "a pre-deploy backup is made and never calls the heartbeat"
is '[[ "$(backups)" == 2 ]]' "the pre-deploy backup does not push out the nightly one of the same day"
OUT="$(bash "$SCRIPT" status 2>&1)"; is '[[ "$OUT" == *"  pre-deploy  "* && "$OUT" == *"Manila time"* ]]' "status lists the backup's label and time"
if [[ "$MODE" == stand-in ]]; then
  is 'grep -qE "^forget .*--group-by host --keep-within 3d --keep-daily 14 --keep-weekly 8 --keep-monthly 12$" "$FAKE_CALLS"' "retention is everything of 3 days, 14 daily, 8 weekly, 12 monthly, grouped by host only"
  is '[[ "$(grep -oE "^(backup|forget|prune.*|check)" "$FAKE_CALLS" | tail -n 8 | paste -sd, -)" == "backup,forget,prune --max-unused 0,check,backup,forget,prune --max-unused 0,check" ]]' "every run then cleans up by itself, leaving no unused data, and checks after that"
  is '! grep -qF -e "$DB_BACKUP_PASSWORD" -e "$BACKUP_PASSWORD" -e "$BACKUP_STORE_KEY" "$FAKE_CALLS"' "no password or key on restic's command line"
  mark "$(date +%s)"
  FAKE_LOSE_SNAPSHOT=1 run backup nightly
  is '[[ $RC != 0 && "$OUT" == *"could not be found again"* && "$(beats)" == 0 ]]' "a backup that is not in the store afterwards is a failure"
  for step in unlock forget prune check snapshots backup; do
    FAKE_RESTIC_FAIL=$step FAKE_RESTIC_SAYS="AccessDenied" run backup nightly
    is '[[ $RC != 0 && "$OUT" == *FAILED*"refused the key"* && "$(beats)" == 0 ]]' "restic $step fails: the job fails and there is no heartbeat"
  done
  FAKE_RESTIC_FAIL=snapshots FAKE_RESTIC_RC=11 run status
  is '[[ $RC != 0 && "$OUT" == *"store is locked"* ]]' "a locked store is named as such"
  if [[ -n "${NO_FLOCK:-}" ]]; then
    FAKE_LOCKED=1 run backup nightly
    is '[[ $RC != 0 && "$OUT" == *"still running"* ]]' "a second run at the same time is refused"
  fi
  rm -f "$STATE/restore-test-passed"
fi
if command -v flock >/dev/null && [[ -z "${NO_FLOCK:-}" ]]; then
  ( flock 8; sleep 6 ) 8>"$STATE/lock" & sleep 1
  run backup nightly
  is '[[ $RC != 0 && "$OUT" == *"still running"* ]]' "a second run at the same time is refused"
  wait $!
fi

if [[ "$MODE" == stand-in ]]; then
  # Two backups in the same second: the newest is the later one, also when its ID sorts first.
  same="$T/same-second"; BACKUP_STORE="$same" bash "$SCRIPT" init >/dev/null 2>&1
  for v in "1 f" "9 0"; do
    d="$same/s/1766700000${v% *}00000000-$(printf "%064d" 0 | tr 0 "${v#* }")"; mkdir "$d"; : >"$d/data"
    printf '{"time":"2025-12-25T22:00:00.%s00000000Z","paths":["/lfh.dump"],"tags":["lfh-db","nightly"],"id":"%s"}' "${v% *}" "${d##*-}" >"$d/meta"
  done
  OUT="$(BACKUP_STORE="$same" bash "$SCRIPT" status 2>&1)"
  is '[[ "$(grep -oE "^lfh-backup:   [0-9a-f]{8}" <<<"$OUT" | tr -d "\n")" == "lfh-backup:   fffffffflfh-backup:   00000000" ]]' "two backups in one second are listed by their full time, not by ID"
fi

echo "restore test"
run restore-test
is '[[ $RC == 0 && "$OUT" == *"restore test: PASSED"* ]]' "the restore test passes"
is '[[ "$OUT" == *"6 sessions ended, 2 sign-in codes voided, 2 parent invites voided, 5 unsent emails or pushes cancelled, 1 reminders kept"* ]]' "its clean-up counts are right"
is '[[ "$OUT" =~ sees\ 0\ rows\ in\ [1-9] ]]' "the API's login sees no row without a user"
is '[[ -s "$STATE/restore-test-passed" ]] && no_leftovers' "the pass is recorded, and the throwaway database and its files are gone"
is '[[ "$OUT" != *example.invalid* && "$OUT" != *"@"* ]]' "it prints no row"

echo "heartbeat"
run backup nightly
is '[[ $RC == 0 && "$OUT" == *"heartbeat: sent"* && "$(beats)" == 1 ]]' "after a passed restore test the nightly job calls the heartbeat, once"
is 'grep -qF "$BEAT_MARK" "$BEATS" && ! grep -qE "args=.*monitor.*url" "$BEATS"' "with the address on standard input, not on the command line"
FAKE_CURL_RC=6 run backup nightly
is '[[ $RC == 0 && "$OUT" == *"heartbeat: FAILED (curl exit 6); the backup itself is safe"* ]]' "a monitor that does not answer is logged and is not a failed backup"
n="$(beats)"; cp "$STATE/restore-test-passed" "$T/marker"
mark "$(( $(date +%s) - 34 * 86400 ))"; run backup nightly
is '[[ $RC == 0 && "$(beats)" == $((n + 1)) ]]' "a restore test 34 days old is still good"
mark "$(( $(date +%s) - 36 * 86400 ))"; run backup nightly
is '[[ $RC == 0 && "$OUT" == *"more than 35 days ago"* && "$(beats)" == $((n + 1)) ]]' "36 days old: no heartbeat"
mark "$(( $(date +%s) + 86400 ))"; run backup nightly
is '[[ "$OUT" == *"NOT sent"* && "$(beats)" == $((n + 1)) ]]' "a restore test dated tomorrow does not count"
echo "yes" >"$STATE/restore-test-passed"; run backup nightly
is '[[ "$OUT" == *"cannot be read"* && "$(beats)" == $((n + 1)) ]]' "a damaged record does not count"
cp "$T/marker" "$STATE/restore-test-passed"
OUT="$(BACKUP_HEARTBEAT_URL= bash "$SCRIPT" backup nightly 2>&1)"; RC=$?
is '[[ $RC != 0 && "$OUT" == *"nightly backup: done"* && "$OUT" == *"BACKUP_HEARTBEAT_URL is not set"* ]]' "no heartbeat address: the backup is made and the job still fails, loudly"
if [[ "$MODE" == real ]]; then
  OUT="$(LFH_CURL=curl BACKUP_HEARTBEAT_URL="https://127.0.0.1:1/$BEAT_MARK" bash "$SCRIPT" backup nightly 2>&1)"; RC=$?; printf '%s\n' "$OUT" >>"$ALL"
  is '[[ $RC == 0 && "$OUT" == *"heartbeat: FAILED (curl exit 7)"* ]]' "the image's own curl runs and reports a refused connection"
fi

echo "restore"
run restore
is '[[ $RC != 0 && "$OUT" == *"REFUSED: this database is not empty"* ]]' "a restore over the filled database is refused"
is '[[ "$(db "$CONTENT")" == "$BEFORE" ]]' "and it changed nothing there"
export DB_NAME=lfh_new
run restore; is '[[ $RC != 0 && "$OUT" == *"nothing changed"* ]]' "without bootstrap (no database) nothing happens"
LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" bootstrap >/dev/null 2>&1 || bad "bootstrap of the new database"
db "CREATE TABLE public.schema_migrations (version text)" lfh_new
RESTORE_CONFIRM=restore run restore
is '[[ $RC != 0 && "$OUT" == *"REFUSED"* ]]' "a database with only schema_migrations is refused too"
db "DROP TABLE public.schema_migrations; CREATE SCHEMA audit" lfh_new
RESTORE_CONFIRM=restore run restore
is '[[ $RC != 0 && "$OUT" == *"REFUSED"* ]]' "and one with only the audit schema"
db "DROP SCHEMA audit" lfh_new
empty() { [[ "$(db "SELECT to_regnamespace('lfh') IS NULL AND to_regnamespace('audit') IS NULL AND to_regclass('public.schema_migrations') IS NULL" lfh_new)" == t ]]; }
run restore; is '[[ $RC != 0 && "$OUT" == *"no terminal to ask at; nothing changed"* ]] && empty' "no confirmation: nothing restored"
RESTORE_CONFIRM=yes run restore; is '[[ $RC != 0 && "$OUT" == *"stopped; nothing changed"* ]] && empty' "a wrong word: nothing restored"
RESTORE_CONFIRM=restore run restore 0123456789; is '[[ $RC != 0 && "$OUT" == *"matches 0 backups"* ]] && empty' "an unknown backup ID is refused"
RESTORE_CONFIRM=restore run restore 'latest;x'; is '[[ $RC != 0 && "$OUT" == *"a backup ID is"* ]] && empty' "an ID that is no ID is refused"
# A clean-up that fails must leave nothing: same transaction.
printf 'SELECT 1/0;\n' >"$T/bad.sql"
LFH_RESTORE_CLEANUP_SQL="$T/bad.sql" RESTORE_CONFIRM=restore run restore
is '[[ $RC != 0 && "$OUT" == *"database error 22012"* && "$OUT" == *"must NOT be started"* ]] && empty' "a failed clean-up keeps nothing and says the site must not start"
# No COMMIT without the clean-up and the checks, whichever file is missing, empty or cut off.
: >"$T/empty.sql"; head -n 20 "$LFH_CHECKS" >"$T/cut.sql"
no_commit() {   # $1 = clean-up file, $2 = checks file, $3 = label
  LFH_RESTORE_CLEANUP_SQL="$1" LFH_RESTORE_CHECKS_SQL="$2" RESTORE_CONFIRM=restore run restore
  is '[[ $RC != 0 && "$OUT" == *"nothing of it was kept"*"must NOT be started"* && "$OUT" != *DONE* ]] && empty' "$3: nothing is kept"
}
no_commit "$LFH_CLEANUP" "$T/none.sql" "checks file missing"
is '[[ "$OUT" == *"file is missing from this image"* ]]' "and it says so"
no_commit "$T/none.sql" "$LFH_CHECKS" "clean-up file missing"
no_commit "$T/none.sql" "$T/none.sql" "both files missing"
no_commit "$LFH_CLEANUP" "$T/empty.sql" "checks file empty"
no_commit "$LFH_CLEANUP" "$T/cut.sql" "checks file cut off"
no_commit "$T/empty.sql" "$LFH_CHECKS" "clean-up file empty"
# The second lock: a checks file that claims to be done but gives no numbers is never called restored.
printf '\\set checks_done yes\n' >"$T/liar.sql"; export DB_NAME=lfh_liar
LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" bootstrap >/dev/null 2>&1 || bad "bootstrap of lfh_liar"
LFH_RESTORE_CHECKS_SQL="$T/liar.sql" RESTORE_CONFIRM=restore run restore
is '[[ $RC != 0 && "$OUT" == *"the checks gave no numbers"* && "$OUT" != *DONE* ]]' "checks without numbers: not called restored"
export DB_NAME=lfh_new

id="$(bash "$SCRIPT" status 2>/dev/null | grep -oE '^lfh-backup:   [0-9a-f]{8}' | tail -n 1 | grep -oE '[0-9a-f]{8}$')"
ev="$(db "SELECT count(*) FROM audit.auth_event")"
# Whole rows, so an old one that changed in any column shows.
CLOSED="SELECT count(*) || ' ' || md5(string_agg(i::text, E'\n' ORDER BY i.id)) FROM lfh.link_invite i WHERE code_hash IN (sha256('synthetic invite 3'), sha256('synthetic invite 4'))"
LOGGED="SELECT count(*) || ' ' || coalesce(md5(string_agg(l::text, E'\n' ORDER BY l.id)), '-') FROM audit.change_log l WHERE NOT (table_name = 'link_invite' AND operation = 'UPDATE')"
closed="$(db "$CLOSED")"; logged="$(db "$LOGGED")"
RESTORE_CONFIRM=restore run restore "$id"
is '[[ $RC == 0 && "$OUT" == *"restore: DONE"*"email addresses, family erasures"* ]]' "a chosen backup is restored into the empty database"
AFTER="$(db "$CONTENT" lfh_new)"
is '[[ -n "$AFTER" && "$AFTER" == "$BEFORE" ]]' "every other table has the same rows as before, by count and by content"
is '[[ "$(db "SELECT (SELECT count(*) FROM lfh.user_session) || '\''/'\'' || (SELECT count(*) FROM lfh.push_subscription)" lfh_new)" == 0/0 ]]' "no session and no push subscription is left"
is '[[ "$(db "SELECT count(*) || '\''/'\'' || count(*) FILTER (WHERE consumed_at IS NULL) FROM lfh.auth_code" lfh_new)" == 4/0 ]]' "all 4 codes are still there and none can be used"
is '[[ "$closed" == "2 "* && "$(db "$CLOSED" lfh_new)" == "$closed" ]]' "a used invite and a voided one are the same in every column"
is '[[ "$(db "SELECT count(*) || '\''/'\'' || count(*) FILTER (WHERE voided_at IS NOT NULL AND consumed_at IS NULL) || '\''/'\'' || count(*) FILTER (WHERE consumed_at IS NULL AND voided_at IS NULL) FROM lfh.link_invite" lfh_new)" == 4/3/0 ]]' "all 4 invites are still there and none can be used"
is '[[ "$(db "$LOGGED" lfh_new)" == "$logged" && "$(db "SELECT count(*) || '\''/'\'' || count(*) FILTER (WHERE actor_user_id IS NULL AND actor_role = '\''migration'\'' AND db_user = '\''lfh_owner'\'' AND '\''voided_at'\'' = ANY (changed_columns)) FROM audit.change_log WHERE table_name = '\''link_invite'\'' AND operation = '\''UPDATE'\''" lfh_new)" == 2/2 ]]' "the change log has its old rows as they were, and one more for each voided invite, by no person"
is '[[ "$(db "SELECT count(*) FROM audit.change_log l, lfh.link_invite i WHERE l::text LIKE '\''%'\'' || encode(i.code_hash, '\''hex'\'') || '\''%'\''" lfh_new)" == 0 ]]' "and no invite's code hash"
is '[[ "$(db "SELECT string_agg(s, '\'','\'' ORDER BY s) FROM (SELECT status || '\''='\'' || count(*) AS s FROM lfh.notification WHERE created_at > now() - interval '\''1 day'\'' GROUP BY status) x" lfh_new)" == "cancelled=5,failed=1,pending=1,sent=1" ]]' "outbox: 5 cancelled, the reminder ahead kept, sent and failed untouched"
is '[[ "$(db "SELECT count(*) FROM lfh.notification WHERE payload IS NOT NULL" lfh_new)" == 0 ]]' "no plain code is left in the outbox"
is '[[ "$(db "SELECT count(*) FROM audit.auth_event" lfh_new)" == $((ev + 3)) && "$(db "SELECT count(*) FROM audit.auth_event WHERE kind = '\''session_revoked'\'' AND request_id = '\''restore'\'' AND actor_user_id IS NULL" lfh_new)" == 3 ]]' "one session_revoked event per account, by no person"
# Brackets and spaces aside: PostgreSQL prints a long AND or OR with fewer brackets once it has been restored
# (and a Windows checkout puts carriage returns in function bodies, which psql on Windows drops).
DEFS="SELECT md5(string_agg(translate(d, E'() \r', ''), E'\n' ORDER BY translate(d, E'() \r', ''))) FROM (SELECT tablename || policyname || coalesce(qual, '') || coalesce(with_check, '') AS d FROM pg_policies UNION ALL SELECT tgrelid::regclass || pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal UNION ALL SELECT conrelid::regclass || conname || pg_get_constraintdef(oid) || convalidated FROM pg_constraint WHERE connamespace::regnamespace::text IN ('lfh', 'audit') UNION ALL SELECT pg_get_functiondef(p.oid) || coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(proacl) a), '') FROM pg_proc p WHERE pronamespace::regnamespace::text IN ('lfh', 'audit') UNION ALL SELECT c.relname || coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(relacl) a), '') || c.relrowsecurity FROM pg_class c WHERE relnamespace::regnamespace::text IN ('lfh', 'audit') UNION ALL SELECT attrelid::regclass || attname || (SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(attacl) a) FROM pg_attribute WHERE attacl IS NOT NULL AND attrelid::regclass::text LIKE 'lfh.%') x"
is '[[ -n "$(db "$DEFS")" && "$(db "$DEFS")" == "$(db "$DEFS" lfh_new)" ]]' "policies, triggers, constraints, functions and grants are the same"
LFH_ENV=prod LFH_DBMATE="$DBMATE" LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" migrate >/dev/null 2>&1; RC=$?
is '[[ $RC == 0 ]]' "migrate runs on the restored database (the next step for the person restoring)"
export DB_NAME=lfh

echo "backups that must fail the restore test"
try_bad() {   # $1 = SQL that spoils the source, $2 = SQL that mends it, $3 = expected words, $4 = label
  WORDS="$3"   # `is` evaluates its text, where $3 is not ours
  db "SET session_replication_role = replica; $1" >/dev/null || bad "spoil: $4"
  bash "$SCRIPT" backup pre-deploy >/dev/null 2>&1 || bad "backup: $4"
  cp "$T/marker" "$STATE/restore-test-passed"
  run restore-test
  is '[[ $RC != 0 && "$OUT" == *"$WORDS"* && ! -e "$STATE/restore-test-passed" ]] && no_leftovers' "$4: fails, the last pass no longer counts, nothing is left behind"
  db "SET session_replication_role = replica; $2" >/dev/null || bad "mend: $4"
}
last="$(db "SELECT max(version) FROM public.schema_migrations")"
try_bad "ALTER TABLE lfh.client DISABLE ROW LEVEL SECURITY" "ALTER TABLE lfh.client ENABLE ROW LEVEL SECURITY" "a table has no row-level security" "a table without row-level security"
try_bad "INSERT INTO public.schema_migrations VALUES ('9999')" "DELETE FROM public.schema_migrations WHERE version = '9999'" "do not match this image" "a backup newer than the image"
try_bad "DELETE FROM public.schema_migrations WHERE version = '0005'" "INSERT INTO public.schema_migrations VALUES ('0005')" "do not match this image" "a gap in the migrations"
db "DELETE FROM public.schema_migrations WHERE version = '$last'" >/dev/null
bash "$SCRIPT" backup pre-deploy >/dev/null 2>&1; run restore-test
is '[[ $RC == 0 && "$OUT" =~ migrations\ ([0-9]+)\ of\ ([0-9]+) && $((BASH_REMATCH[1] + 1)) == "${BASH_REMATCH[2]}" ]]' "a backup of an older release passes"
db "INSERT INTO public.schema_migrations VALUES ('$last')" >/dev/null
DB_NAME=lfh_void LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" bootstrap >/dev/null 2>&1
n="$(backups)"; DB_NAME=lfh_void run backup nightly
is '[[ $RC != 0 && "$OUT" == *"holds none of our tables; no backup was made"* && "$(backups)" == "$n" ]]' "an empty database is never backed up over a good one"
# An empty dump put in the store another way: the restore test must see it.
RESTIC_REPOSITORY="$BACKUP_STORE" RESTIC_PASSWORD="$BACKUP_PASSWORD" RESTIC_CACHE_DIR="$T/cache" AWS_ACCESS_KEY_ID=x AWS_SECRET_ACCESS_KEY=x \
  PGPASSWORD="$DB_BACKUP_PASSWORD" "${LFH_RESTIC:-restic}" backup --json --host lfh-prod --tag lfh-db,nightly --stdin-filename lfh.dump --stdin-from-command -- \
  "$PG_BIN/pg_dump" -Fc -h 127.0.0.1 -p "$TEST_PORT" -U lfh_backup -d lfh_void >/dev/null 2>&1 || bad "putting an empty dump in the store"
run restore-test
is '[[ $RC != 0 && "$OUT" == *"could not be restored"* && ! -e "$STATE/restore-test-passed" ]] && no_leftovers' "a backup of an empty database fails"

echo "a stop signal"
# Reading the backup waits a while, so the signal always arrives in the middle of a restore test, however fast the
# machine is.
printf '#!/usr/bin/env bash\n[[ "$1" != dump ]] || sleep 15\nexec "%s" "$@"\n' "${LFH_RESTIC:-$(command -v restic)}" >"$T/bin/slow-restic"
chmod +x "$T/bin/slow-restic"
# The throwaway server's own log and pid file: initdb also makes a pid file, for a moment, before there is a server.
server_started() {
  started=""
  for _ in $(seq 1 600); do
    if compgen -G "$T/work/lfhb.*/pg.log" >/dev/null && compgen -G "$T/work/lfhb.*/pg/postmaster.pid" >/dev/null; then started=yes; return; fi
    sleep 0.1
  done
}
bash "$SCRIPT" backup pre-deploy >/dev/null 2>&1
LFH_RESTIC="$T/bin/slow-restic" bash "$SCRIPT" restore-test >"$T/stopped" 2>&1 & p=$!
server_started
sleep 1; pgpid="$(head -n 1 "$T"/work/lfhb.*/pg/postmaster.pid 2>/dev/null | tr -d '\r-')"   # Windows writes it as a negative number
kill -TERM "$p"; wait "$p"; RC=$?; OUT="$(cat "$T/stopped")"; cat "$T/stopped" >>"$ALL"
alive() { if [[ "$MODE" == real ]]; then kill -0 "$1" 2>/dev/null; else tasklist //FI "PID eq $1" 2>/dev/null | grep -qi postgres || kill -0 "$1" 2>/dev/null; fi; }
is '[[ $RC == 143 && -n "$pgpid" && "$OUT" == *"stopped by a signal"* ]] && no_leftovers && ! alive "$pgpid"' "TERM during a restore test: it stops, and the throwaway database and its files are gone"

echo "a restore test that never became one, and one killed hard"
cp "$T/marker" "$STATE/restore-test-passed"
OUT="$(BACKUP_PASSWORD= bash "$SCRIPT" restore-test 2>&1)"; RC=$?
is '[[ $RC != 0 && "$OUT" != *"restore test FAILED"* ]] && cmp -s "$T/marker" "$STATE/restore-test-passed"' "a missing setting: nothing was tested, the last pass stays"
if [[ -n "${NO_FLOCK:-}" ]]; then FAKE_LOCKED=1 run restore-test
else ( flock 8; sleep 6 ) 8>"$STATE/lock" & h=$!; sleep 1; run restore-test; wait "$h"; fi
is '[[ $RC != 0 && "$OUT" == *"still running"* && "$OUT" != *"restore test FAILED"* ]] && cmp -s "$T/marker" "$STATE/restore-test-passed"' "another job is running: the same"
LFH_RESTIC="$T/bin/slow-restic" bash "$SCRIPT" restore-test >"$T/killed" 2>&1 & p=$!
server_started
kill -KILL "$p"; wait "$p" 2>/dev/null; RC=$?; OUT="$(cat "$T/killed")"; cat "$T/killed" >>"$ALL"
is '[[ $RC == 137 && -n "$started" && "$OUT" != *FAILED* && "$OUT" != *"stopped by a signal"* ]]' "KILL during a restore test: it had no chance to clean up"
is '[[ ! -e "$STATE/restore-test-passed" ]]' "and the old pass is gone all the same"
# In production the container ends with it. Here its database and what still waits for it are ended by hand.
for _ in $(seq 1 60); do
  for d in "$T"/work/lfhb.*/pg; do [[ ! -d "$d" ]] || "$PG_BIN/pg_ctl" -D "$d" -m immediate -w -t 10 stop >/dev/null 2>&1; done
  rm -rf "$T"/work/lfhb.* 2>/dev/null; sleep 1
  if no_leftovers && { [[ -n "${NO_FLOCK:-}" ]] || flock -n "$STATE/lock" true; }; then break; fi
done
n="$(beats)"; run backup nightly
is '[[ $RC == 0 && "$OUT" == *"NOT sent"*"did not finish"* && "$(beats)" == "$n" ]] && no_leftovers' "the next night: a good backup, no heartbeat"

echo "a damaged store"
if [[ "$MODE" == real ]]; then
  # Overwrite every data file from start to end, at the same size. The clean-up puts pieces of several backups in one
  # file, so damage to a part of it can miss the newest backup.
  while IFS= read -r f; do
    n="$(stat -c %s "$f")"; chmod u+w "$f"; head -c "$n" /dev/urandom >"$f"
  done < <(find "$BACKUP_STORE/data" -type f)
else
  f="$(ls -d "$BACKUP_STORE"/s/*/data | tail -n 1)"; truncate -s "$(( $(stat -c %s "$f") / 2 ))" "$f"
fi
cp "$T/marker" "$STATE/restore-test-passed"
run restore-test
is '[[ $RC != 0 && "$OUT" == *"restore test FAILED"* && ! -e "$STATE/restore-test-passed" ]] && no_leftovers' "a damaged backup fails the restore test"
export DB_NAME=lfh_third
LFH_PSQL="$PG_BIN/psql" bash "$DBSCRIPT" bootstrap >/dev/null 2>&1
RESTORE_CONFIRM=restore run restore
is '[[ $RC != 0 && "$OUT" == *"must NOT be started"* && "$(db "SELECT to_regnamespace('\''lfh'\'') IS NULL" lfh_third)" == t ]]' "a real restore of it keeps nothing and says the site must not start"
export DB_NAME=lfh

echo "removing old backups"
export BACKUP_STORE="$T/$STORE_MARK-2"; run init
day() { TZ=PHT-8 date -d "-$1 days" +%F; }
old_backup() {   # $1 = days ago, $2 = Manila time, $3 = label
  local at; at="$(day "$1") $2"
  if [[ "$MODE" == real ]]; then
    echo "synthetic $at" | TZ=Asia/Manila RESTIC_REPOSITORY="$BACKUP_STORE" RESTIC_PASSWORD="$BACKUP_PASSWORD" RESTIC_CACHE_DIR="$T/cache" \
      restic backup -q --stdin --stdin-filename lfh.dump --host lfh-prod --tag "lfh-db,$3" --time "$at:00" >/dev/null || bad "old backup $at"
  else
    local e id d; e="$(date -d "$at:00 +0800" +%s)"; id="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"; d="$BACKUP_STORE/s/${e}000000000-$id"
    mkdir "$d"; echo "synthetic $at" >"$d/data"; sha256sum <"$d/data" >"$d/sum"
    printf '{"time":"%s","paths":["/lfh.dump"],"tags":["lfh-db","%s"],"id":"%s"}' "$(date -u -d "@$e" +%Y-%m-%dT%H:%M:%SZ)" "$3" "$id" >"$d/meta"
  fi
}
last_day=10; [[ "$MODE" == real ]] && last_day=40     # the stand-in knows no weeks or months
for d in $(seq 1 "$last_day"); do
  l=nightly; (( d % 2 )) && l=pre-deploy
  old_backup "$d" 02:30 "$l"
done
old_backup 2 09:00 pre-deploy; old_backup 10 09:00 pre-deploy
is '[[ "$(backups)" == $((last_day + 2)) ]]' "$last_day old days, two of them with a second backup, are in the store"
run backup nightly; rc1=$RC; run backup pre-deploy
OUT="$(bash "$SCRIPT" status 2>&1)"; n="$(backups)"
of() { grep -cE "^lfh-backup:   [0-9a-f]{8}  $(day "$1") $2" <<<"$OUT"; }
is '[[ $rc1 == 0 && $RC == 0 && "$(tail -n 3 <<<"$OUT" | grep -cE "  (nightly|pre-deploy)  ")" == 2 && $(( $(of 0 "") + $(of 1 "") )) -ge 3 ]]' "two backups made now both stay"
is '[[ "$(of 2 02:30)" == 1 && "$(of 2 09:00)" == 1 ]]' "two of the same day, 2 days ago, both stay"
is '[[ "$(of 10 02:30)" == 0 && "$(of 10 09:00)" == 1 ]]' "of two on one day 10 days ago, only the newer one stays"
if [[ "$MODE" == real ]]; then
  # 14 days, the second ones of today and of 2 days ago, and the older weeks and months of 41 days. Two groups
  # (one per label) would keep more than 26.
  is '[[ "$n" -ge 18 && "$n" -le 24 ]]' "41 days of both labels: $n kept (3 days in full, 14 daily, then weekly and monthly)"
else
  is '[[ "$n" == 13 ]]' "nothing else was removed"
fi

if [[ "$MODE" == real ]]; then
  echo "what a removed backup leaves in the store"
  # Of two backups 10 days ago the first goes. It alone holds `gone`, stored in one file with data the second still
  # uses, and too small a part (about 2%) for restic to bother with by default.
  export BACKUP_STORE="$T/$STORE_MARK-3"; run init
  rr() { RESTIC_REPOSITORY="$1" RESTIC_PASSWORD="$BACKUP_PASSWORD" RESTIC_CACHE_DIR="$T/cache" TZ=Asia/Manila restic "${@:2}"; }
  unused() {   # $1 = store. Pieces in the store that no backup uses; "?" when they can't be counted
    local all used
    all="$(rr "$1" list blobs -q | grep -E '^(data|tree) [0-9a-f]{64}$' | sort -u | wc -l)"
    used="$(rr "$1" stats --mode raw-data --json | grep -oE '"total_blob_count":[0-9]+' | grep -oE '[0-9]+$')"
    if [[ "$all" -gt 0 && "${used:-0}" -gt 0 ]]; then echo $(( all - used )); else echo "?"; fi
  }
  left() { rr "$1" list snapshots -q | grep -cE '^[0-9a-f]{64}$'; }
  old_backup 11 02:30 nightly     # restic always keeps the oldest, so that must be another one
  mkdir "$T/files"; for i in $(seq 1 20); do head -c 200000 /dev/urandom >"$T/files/kept$i"; done
  head -c 100000 /dev/urandom >"$T/files/gone"
  rr "$BACKUP_STORE" backup -q "$T/files" --host lfh-prod --tag lfh-db,nightly --time "$(day 10) 02:30:00" >/dev/null || bad "the backup that will go"
  rm "$T/files/gone"
  rr "$BACKUP_STORE" backup -q "$T/files" --host lfh-prod --tag lfh-db,nightly --time "$(day 10) 09:00:00" >/dev/null || bad "the backup that stays"
  cp -r "$BACKUP_STORE" "$T/by-default"
  OUT="$(rr "$T/by-default" forget --host lfh-prod --tag lfh-db --group-by host --keep-daily 14 --prune 2>&1)"
  n="$(unused "$T/by-default")"
  is '[[ "$(left "$T/by-default")" == 2 && "$n" =~ ^[1-9][0-9]*$ ]]' "restic by default leaves unused data of it behind ($n pieces), so the next check can fail"
  run backup pre-deploy; n="$(unused "$BACKUP_STORE")"
  is '[[ $RC == 0 && "$(left "$BACKUP_STORE")" == 3 && "$n" == 0 ]]' "our clean-up leaves none ($n pieces)"
  # A clean-up that was cut off: backups are gone, their data is not.
  OUT="$(rr "$BACKUP_STORE" forget --host lfh-prod --tag lfh-db --group-by host --keep-last 1 2>&1)"; n="$(unused "$BACKUP_STORE")"
  is '[[ "$(left "$BACKUP_STORE")" == 1 && "$n" =~ ^[1-9][0-9]*$ ]]' "a clean-up that was cut off leaves data behind ($n pieces)"
  run backup pre-deploy; n="$(unused "$BACKUP_STORE")"
  is '[[ $RC == 0 && "$(left "$BACKUP_STORE")" == 2 && "$n" == 0 ]]' "the next run finishes it, with no backup due to go ($n pieces)"
fi

echo "old data files the store did not delete"
# This restic leaves a data file behind after its clean-up, one no backup uses and no index names, and says nothing: as
# the real one does when the store refuses to delete. The real one's own check must then say the words the job looks for.
printf '#!/usr/bin/env bash\n"%s" "$@"; rc=$?\n[[ "$1" != prune ]] || { mkdir -p "$RESTIC_REPOSITORY/data/ab"; echo synthetic >"$RESTIC_REPOSITORY/data/ab/ab%062d"; }\nexit "$rc"\n' \
  "${LFH_RESTIC:-$(command -v restic)}" 0 >"$T/bin/leaky-restic"
chmod +x "$T/bin/leaky-restic"
export BACKUP_STORE="$T/$STORE_MARK-4"; run init; mark "$(date +%s)"; n="$(beats)"
orphan="$BACKUP_STORE/data/ab/ab$(printf '%062d' 0)"
for l in pre-deploy nightly; do
  LFH_RESTIC="$T/bin/leaky-restic" run backup "$l"
  is '[[ $RC != 0 && -e "$orphan" && "$OUT" =~ "lfh-backup: $l backup: the new backup "[0-9a-f]{8}" is safe, but old data files could not be removed from the store"$ && "$(beats)" == "$n" ]]' "a file is left after a $l backup: the job fails and says so, with no heartbeat"
done
run backup nightly
is '[[ $RC == 0 && ! -e "$orphan" && "$(backups)" == 3 && "$(beats)" == $((n + 1)) ]]' "the next run removes it, with no backup due to go, and is good again"

echo "nothing secret in any output"
for v in DB_OWNER_PASSWORD DB_APP_PASSWORD DB_BACKUP_PASSWORD POSTGRES_PASSWORD BACKUP_STORE_KEY_ID BACKUP_STORE_KEY BACKUP_PASSWORD STORE_MARK BEAT_MARK; do
  OUT="$v"; is '! grep -qF -- "${!v}" "$ALL"' "no $v in $(wc -l <"$ALL" | tr -d ' ') lines of output"
done
OUT=""; is '! grep -qiE "example\.invalid|monitor\.invalid|INSERT INTO|COPY " "$ALL"' "no row, address or SQL either"

printf '\n%d passed, %d failed (%s restic)\n' "$pass" "$fail" "$MODE"
(( fail == 0 ))
