#!/usr/bin/env bash
# lfh-staging-deploy: move staging to the latest commit on main once CI has published
# its images, check health, roll back if unhealthy (SKILL.md §2.24, ADR 0020).
# Before the switch: a pre-deploy dump and the one-shot migrate job (§2.15, ADR 0020 Decision 5).
# A rollback puts the previous images back; it never undoes a migration (§12.4, §12.13).
#
# Installed as /usr/local/bin/lfh-staging-deploy and run by lfh-staging-deploy.timer
# as the admin user (docker group, read-only GHCR login). See infra/README.md.
#
# Touches only: IMAGE_TAG in the staging .env, the staging database (migrations, seeds), and three
# server files, each written in place (same inode, owner and mode) and only after it passed its check
# (SKILL.md §2.24, ADR 0049):
#   infra/compose.yaml          -> /opt/lfh/staging/compose.yaml          (docker compose config -q)
#   infra/compose.staging.yaml  -> /opt/lfh/staging/compose.staging.yaml  (docker compose config -q)
#   infra/caddy/Caddyfile       -> /opt/lfh/edge/Caddyfile                (caddy validate, then caddy reload)
# The Caddyfile only while production shows the holding page. Once the real site is open, or when
# PROD_SITE in the edge .env cannot be read for certain, this script never checks, writes or reloads
# the edge: that file then changes only with a planned release (ADR 0075, infra/README.md section 5).
# One exception: a run that installed the Caddyfile on the holding page and then fails puts the old
# file back and reloads the edge, even if the site was opened in between. That restores what the edge
# ran before. The pause before the opening (infra/README.md section 3 step 4) prevents it.
# Never production, any .env but staging's IMAGE_TAG line, the edge compose.yaml, or this script and
# its unit (ADR 0020 Decision 3). The edge is shared with the production holding page: it is checked
# before and after a Caddyfile change, and the old file goes back if it does not answer as before.
# Reads, besides staging's .env: PROD_SITE in the edge .env; the latest SHA (git ls-remote) and the
# three files at that SHA (curl), from the public repository with no token. The server's copies
# replaced by a run are kept in $STATE_DIR/files/pending while it runs, then in files/previous until
# the next good install.
# Logs SHAs, steps, results and sha256 sums only: never file contents, .env contents, tokens or
# docker output that could hold them (SKILL.md §10.6).
#
# Every path and knob below can be overridden from the environment, for the tests in
# infra/deploy/test/.
set -euo pipefail
umask 077

REPO_URL="${LFH_REPO_URL:-https://github.com/rsedilla/lovefaithhope.git}"
BRANCH_REF="${LFH_BRANCH_REF:-refs/heads/main}"
STAGING_DIR="${LFH_STAGING_DIR:-/opt/lfh/staging}"
# The edge Caddy's folder (infra/README.md §2): only its Caddyfile is ever written.
EDGE_DIR="${LFH_EDGE_DIR:-/opt/lfh/edge}"
# systemd sets STATE_DIRECTORY from StateDirectory= in the service.
STATE_DIR="${LFH_DEPLOY_STATE_DIR:-${STATE_DIRECTORY:-/var/lib/lfh-staging-deploy}}"
# The compose services whose health decides a deploy (infra/compose.yaml).
SERVICES="web api"
# Where the three files are read: <raw base>/<sha>/<repo path>, public, no token.
RAW_BASE="${LFH_RAW_BASE:-https://raw.githubusercontent.com/rsedilla/lovefaithhope}"
HEALTH_TIMEOUT="${LFH_HEALTH_TIMEOUT:-180}"
HEALTH_INTERVAL="${LFH_HEALTH_INTERVAL:-5}"
NET_TIMEOUT="${LFH_NET_TIMEOUT:-60}"
COMPOSE_TIMEOUT="${LFH_COMPOSE_TIMEOUT:-300}"
# The migrate job (migrations, then the staging seeds).
MIGRATE_TIMEOUT="${LFH_MIGRATE_TIMEOUT:-300}"
# Local Docker daemon calls in the health loop (compose ps, docker inspect).
DOCKER_TIMEOUT="${LFH_DOCKER_TIMEOUT:-20}"
# The file checks and the edge reload (docker compose config, caddy validate, caddy reload).
CHECK_TIMEOUT="${LFH_CHECK_TIMEOUT:-120}"
# The edge must answer these, host=status, before a Caddyfile change and after the reload, with no
# credentials sent: staging asks for its password (401), production answers 200 (the holding page;
# with the real site open the edge is not asked, ADR 0075), and www redirects to production (301,
# the Caddyfile's `redir ... permanent`). Asked of the edge on this server (curl --resolve to EDGE_ADDR) over HTTPS
# with the certificate checked, so DNS and the network outside play no part. What they cannot see:
# staging's basic auth answers before its route to the web and api containers, so a broken staging
# upstream still answers 401; the containers' own health (step 6) covers them, not the edge route.
EDGE_CHECKS="${LFH_EDGE_CHECKS:-staging.lfhspeechtherapy.com=401 lfhspeechtherapy.com=200 www.lfhspeechtherapy.com=301}"
EDGE_ADDR="${LFH_EDGE_ADDR:-127.0.0.1}"
EDGE_TRIES="${LFH_EDGE_TRIES:-3}"
EDGE_INTERVAL="${LFH_EDGE_INTERVAL:-3}"
EDGE_CURL_TIMEOUT="${LFH_EDGE_CURL_TIMEOUT:-10}"
# A call that ignores TERM at its timeout gets KILL this many seconds later, so every call
# has a hard limit of its timeout + KILL_AFTER.
KILL_AFTER="${LFH_KILL_AFTER:-10}"
# Worst case of one run, every call at its hard limit (timeout + 10 s KILL_AFTER):
#   ls-remote 70 + 3 manifest checks 210 + 3 file downloads 210
#   + compose config 130 + caddy validate 190 (clear an old container 30, run 130, remove 30)
#   + pull 310 + database up 310 + dump 310 + clear an old migrate container 30 + migrate 310
#   + edge check before 186 (3 tries x 3 hosts x 20, 2 waits x 3) + caddy reload 130 + edge check after 186
#   + up 310 + health 275 (180 + interval 5 + one last loop: ps 30 + 2 inspects 60) = 3167 s;
#   a rollback adds caddy reload 130 + edge check 186 + up 310 + health 275 = 901 s
#   (putting the three files back is local and small).
#   (A failed migrate adds a container removal 30 + docker info 30, but then the run ends.)
# Total 4068 s (about 68 min), under TimeoutStartSec=70min (4200 s).
# With the real site open (ADR 0075) a run is shorter: no validate, edge checks or reload.
# After a stop signal only the rollback and two container removals run: 961 s (about 16 min),
# under TimeoutStopSec=17min (1020 s).

ENV_FILE="$STAGING_DIR/.env"
FAILED_FILE="$STATE_DIR/failed-shas"
PREVIOUS_FILE="$STATE_DIR/previous-tag"
LOCK_FILE="$STATE_DIR/lock"
# Written when a rollback fails; holds SHAs only. Every later run stops until it is removed.
ROLLBACK_FAILED_FILE="$STATE_DIR/rollback-failed"
# The server files (ADR 0049). The order is the install order: staging's two, then the edge's.
FILE_NAMES=(compose.yaml compose.staging.yaml Caddyfile)
declare -A FILE_REPO=(
  [compose.yaml]=infra/compose.yaml
  [compose.staging.yaml]=infra/compose.staging.yaml
  [Caddyfile]=infra/caddy/Caddyfile
)
declare -A FILE_SERVER=(
  [compose.yaml]="$STAGING_DIR/compose.yaml"
  [compose.staging.yaml]="$STAGING_DIR/compose.staging.yaml"
  [Caddyfile]="$EDGE_DIR/Caddyfile"
)
# The server's copies a run replaces, kept while it runs (pending), then until the next good
# install (previous). A pending folder left at the start of a run means a run was killed while
# files were installed: every later run stops until someone has looked (infra/README.md 6.4).
FILES_DIR="$STATE_DIR/files"
PENDING_DIR="$FILES_DIR/pending"
KEPT_DIR="$FILES_DIR/previous"
GOOD_RUN_MARK=".good-run" # in $PENDING_DIR: the SHA of the good run whose old copies these are
# The SHA whose three files are known to be on the server (written after a good run). Until it
# names the SHA staging runs, a run checks the files even when there is no new SHA (ADR 0049
# Decision 8: the first run of this script installs the files of the SHA staging already runs).
FILES_SHA_FILE="$STATE_DIR/files-sha"
# The only forms of the PROD_SITE line that are read for certain: no blank around "=", optional
# matching quotes, blanks or a CR at the end.
PROD_SITE_RE=$'^PROD_SITE=(["\']?)(holding|site)(["\']?)[[:blank:]]*\r?$'
EDGE_CHECK_RE='^[a-z0-9.-]+=[0-9]{3}$'
IPV4_RE='^[0-9]{1,3}(\.[0-9]{1,3}){3}$'
# Pre-deploy dumps of the staging database (synthetic data only), newest DUMP_KEEP kept.
DUMP_DIR="$STATE_DIR/dumps"
DUMP_KEEP="${LFH_DUMP_KEEP:-3}"
DB_NAME_RE='^[a-z_][a-z0-9_]{0,62}$'
PROJECT_RE='^[a-z0-9][a-z0-9_-]{0,62}$'
SHA_RE='^[0-9a-f]{40}$'
# An https URL of host and plain path segments only: nothing that curl or a shell would read
# as anything else (no user:password@, port, query, glob or space).
RAW_BASE_RE='^https://[a-z0-9.-]+(/[A-Za-z0-9._-]+)+$'
IMAGE_RE='^[a-z0-9][a-z0-9./_-]*$'

# Values in the caller's environment would override .env inside docker compose.
# Every name infra/compose.yaml and compose.staging.yaml read from .env, the api allow-list included.
unset IMAGE_TAG WEB_IMAGE API_IMAGE MIGRATE_IMAGE COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES \
  LFH_ENV DB_NAME POSTGRES_PASSWORD DB_OWNER_PASSWORD DB_APP_PASSWORD DB_WORKER_PASSWORD DB_AUTH_PASSWORD \
  DB_BACKUP_PASSWORD APP_ENV PUBLIC_ORIGIN TRUST_PROXY_HOPS MAIL_TRANSPORT MAIL_FROM CLINIC_INBOX \
  SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS FEE_LIST_JSON DB_HOST DB_PORT CODE_HMAC_KEY RECOVERY_HMAC_KEY \
  TOTP_ENC_KEY SESSION_PARENT_IDLE_HOURS SESSION_PARENT_ABSOLUTE_HOURS SESSION_STAFF_IDLE_HOURS \
  SESSION_STAFF_ABSOLUTE_HOURS STAGING_MAIL_ALLOWLIST \
  ACME_EMAIL STAGING_USER STAGING_PASS_HASH PROD_SITE
# (The last line: the names the edge's .env holds, infra/env/edge.env.example.)

log() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

# --- state kept across runs and used by the exit trap ---
TMP_FILES=()
TMP_DIRS=()
SWITCHED_FROM=""   # set just before .env points at the new SHA; cleared when the deploy is done
NEW_SHA=""
DEPLOY_FAILED=""   # set when the SHA is to blame (compose up, health, a refused edge reload, the edge
                   # check after the reload, or migrate after a file install): the rollback records it
                   # (a failed migrate with no file installed is recorded at once: see step 5)
INTERRUPTED=""     # set by a stop signal: roll back, but the SHA is not to blame
MIGRATE_CONTAINER="" # the migrate job's container name while it may still run; removed on exit
VALIDATE_CONTAINER="" # the same for the caddy validate job (step 3b)
INSTALLED=()       # server files this run wrote (names from FILE_NAMES); put back by the rollback
STAGING_FILES_INSTALLED="" # set when a staging compose file was written: the rollback then also
                           # brings staging's containers back in line with the old files
ROLLBACK_TAG=""    # the tag staging ran when the files were installed
PENDING_CREATED="" # set when this run made $PENDING_DIR (the old copies of the files it will install)
EDGE_WHY=""        # why the edge Caddyfile is left alone (fixed words, never the .env's text)
EDGE_LEFT=""       # the log line for a Caddyfile that was left alone and differs; finish_files logs it
EDGE_BAD=""        # what the last edge check saw, for the log (hosts and status codes only)

cleanup() {
  local rc=$?
  trap '' TERM INT   # let the rollback finish
  # A stop during migrate or caddy validate: the job container would keep running without its client.
  [[ -z "$MIGRATE_CONTAINER" ]] || remove_container "$MIGRATE_CONTAINER"
  [[ -z "$VALIDATE_CONTAINER" ]] || remove_container "$VALIDATE_CONTAINER"
  # Copies kept for an install that never happened (a failure or stop before the first write, for
  # example during the pull while only the Caddyfile waits): nothing to put back, and a pending
  # folder left behind would stop every later run with a false alarm.
  if [[ -n "$PENDING_CREATED" && ${#INSTALLED[@]} -eq 0 && -z "$SWITCHED_FROM" ]]; then
    rm -rf -- "$PENDING_DIR" || log "could not remove $PENDING_DIR"
  fi
  if [[ -n "$SWITCHED_FROM" || ${#INSTALLED[@]} -gt 0 ]]; then
    # Reached only through a failure or a stop after a file was installed or .env was switched:
    # put the old files and the old version back.
    rollback || true
    rc=1
  fi
  local f
  for f in "${TMP_FILES[@]+"${TMP_FILES[@]}"}"; do rm -f -- "$f"; done
  for f in "${TMP_DIRS[@]+"${TMP_DIRS[@]}"}"; do rm -rf -- "$f"; done
  exit "$rc"
}
trap cleanup EXIT
trap 'INTERRUPTED=1; exit 143' TERM INT   # a stop or timeout still rolls back in cleanup

# Read KEY=value from .env without sourcing it. Requires exactly one line for the key.
env_value() {
  local key="$1" count value
  count="$(grep -c -E "^${key}=" "$ENV_FILE" || true)"
  [[ "$count" == "1" ]] || die "$key must appear exactly once in the staging .env (found $count)"
  value="$(grep -E "^${key}=" "$ENV_FILE" | cut -d= -f2-)"
  value="${value%$'\r'}"
  value="${value#[\"\']}"; value="${value%[\"\']}"
  printf '%s' "$value"
}

# Replace IMAGE_TAG in .env atomically: temp file in the same directory, mode 600, then mv.
write_tag() {
  local tag="$1" tmp
  [[ "$tag" =~ $SHA_RE ]] || die "refusing to write a tag that is not a full SHA"
  # Each step returns on error: the rollback calls this where set -e does not apply.
  tmp="$(mktemp "$STAGING_DIR/.env.deploy.XXXXXX")" || return 1
  TMP_FILES+=("$tmp")
  awk -v t="$tag" 'index($0, "IMAGE_TAG=") == 1 { print "IMAGE_TAG=" t; next } { print }' \
    "$ENV_FILE" > "$tmp" || return 1
  chmod 600 "$tmp" || return 1
  mv -f -- "$tmp" "$ENV_FILE" || return 1
}

# Write a small state file atomically.
write_state() {
  local file="$1" value="$2" tmp
  tmp="$(mktemp "$STATE_DIR/.state.XXXXXX")" || return 1
  TMP_FILES+=("$tmp")
  printf '%s\n' "$value" > "$tmp" || return 1
  mv -f -- "$tmp" "$file" || return 1
}

# Run docker compose in the staging folder. Its output is never shown: compose errors can
# quote .env text, and the migrate job's output can name database objects (SKILL.md §10.6).
# On failure only the step and the exit status are logged.
# The exit status is also kept in COMPOSE_RC (124 = timed out, 137 = killed after the timeout).
COMPOSE_RC=0
compose_t() {
  local limit="$1" rc=0
  shift
  (cd "$STAGING_DIR" && timeout -k "$KILL_AFTER" "$limit" docker compose "$@" >/dev/null 2>&1) || rc=$?
  COMPOSE_RC=$rc
  (( rc == 0 )) && return 0
  log "compose $1 failed (exit $rc)" >&2
  return 1
}
compose() { compose_t "$COMPOSE_TIMEOUT" "$@"; }

# Stop and remove a container by name. Quiet, and fine if it is already gone.
remove_container() {
  timeout -k "$KILL_AFTER" "$DOCKER_TIMEOUT" docker rm -f -- "$1" >/dev/null 2>&1 || true
}

# Remember a SHA that failed, so it is not tried again.
record_failed() {
  if ! grep -qxF "$1" "$FAILED_FILE" 2>/dev/null; then
    printf '%s\n' "$1" >> "$FAILED_FILE"
  fi
  log "recorded $1 as failed; it will not be retried"
}

# Pre-deploy dump (SKILL.md §2.15) as lfh_backup, the read-only login that sees every row (§4.8),
# through the database container's own socket. Written to a temp file, then renamed; only the
# newest $DUMP_KEEP are kept. Returns 1 on any failure or an empty dump.
dump_db() {
  local db="$1" out="$2" tmp rc=0
  local -a old
  mkdir -p -- "$DUMP_DIR" || return 1
  tmp="$(mktemp "$DUMP_DIR/.dump.XXXXXX")" || return 1
  TMP_FILES+=("$tmp")
  (cd "$STAGING_DIR" && timeout -k "$KILL_AFTER" "$COMPOSE_TIMEOUT" \
    docker compose exec -T postgres pg_dump -Fc -U lfh_backup -d "$db" >"$tmp" 2>/dev/null) || rc=$?
  if (( rc != 0 )) || [[ ! -s "$tmp" ]]; then
    log "pre-deploy dump failed (exit $rc)" >&2
    return 1
  fi
  mv -f -- "$tmp" "$out" || return 1
  mapfile -t old < <(ls -1t -- "$DUMP_DIR"/before-*.dump 2>/dev/null | tail -n +"$(( DUMP_KEEP + 1 ))")
  (( ${#old[@]} == 0 )) || rm -f -- "${old[@]}"
}

# IDs of the staging containers of $SERVICES, from compose itself (so names never drift
# from COMPOSE_PROJECT_NAME). -a keeps exited containers in the list. Empty on error.
container_ids() {
  # shellcheck disable=SC2086  # SERVICES is a fixed list of words
  (cd "$STAGING_DIR" && timeout -k "$KILL_AFTER" "$DOCKER_TIMEOUT" docker compose ps -a -q $SERVICES 2>/dev/null) || true
}

# Wait until one container per service runs the expected tag and reports healthy.
wait_healthy() {
  local tag="$1" deadline id name line image state status all_ok want
  local -a svc ids
  read -r -a svc <<<"$SERVICES"; want=${#svc[@]}
  deadline=$(( SECONDS + HEALTH_TIMEOUT ))
  while :; do
    all_ok=1
    mapfile -t ids < <(container_ids | grep -E '^[0-9A-Za-z_.-]+$' || true)
    (( ${#ids[@]} == want )) || all_ok=0
    for id in "${ids[@]+"${ids[@]}"}"; do
      line="$(timeout -k "$KILL_AFTER" "$DOCKER_TIMEOUT" docker inspect --format '{{.Name}} {{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null || echo "- - missing -")"
      read -r name image state status <<<"$line"
      name="${name#/}"
      if [[ "$image" != *":$tag" ]]; then
        all_ok=0
      elif [[ "$state" == "exited" || "$state" == "dead" || "$status" == "unhealthy" ]]; then
        log "health: $name is $state/$status"
        return 1
      elif [[ "$status" != "healthy" ]]; then
        all_ok=0
      fi
    done
    (( all_ok )) && return 0
    if (( SECONDS >= deadline )); then
      log "health: not healthy after ${HEALTH_TIMEOUT}s"
      return 1
    fi
    sleep "$HEALTH_INTERVAL"
  done
}

# sha256 of a file, or nothing.
file_sum() { sha256sum < "$1" 2>/dev/null | cut -d' ' -f1; }

# Write $1's bytes into the existing file $2 in place: same inode, owner and mode. The edge mounts
# its Caddyfile as a single file, so a new inode (rename) would never reach the running edge.
# Then read it back. Returns 1 on any failure.
write_in_place() {
  local src="$1" dst="$2" want got
  want="$(file_sum "$src")" || return 1
  [[ "$want" =~ ^[0-9a-f]{64}$ && -f "$dst" ]] || return 1
  cat -- "$src" > "$dst" || return 1
  got="$(file_sum "$dst")" || return 1
  [[ "$got" == "$want" ]]
}

# Run docker compose in the edge folder, so it uses the edge's own compose.yaml, .env, image and
# mounts. Quiet: its errors can quote the edge .env (SKILL.md §10.6). Status in EDGE_RC.
EDGE_RC=0
edge_compose() {
  local limit="$1" rc=0
  shift
  (cd "$EDGE_DIR" && timeout -k "$KILL_AFTER" "$limit" docker compose "$@" >/dev/null 2>&1) || rc=$?
  EDGE_RC=$rc
  (( rc == 0 ))
}

# May this script install the edge Caddyfile (ADR 0075)? Only while the edge .env clearly says the
# holding page: one PROD_SITE line with "holding", or none (the Caddyfile's default). Anything else
# is a no: "site", another value, two lines, an odd form, an .env that cannot be read. Comment lines
# do not count. The file is never sourced and its text never logged.
edge_follows_main() {
  local lines rc=0
  EDGE_WHY="PROD_SITE could not be read for certain"
  lines="$(LC_ALL=C grep -E '^[[:space:]]*(PROD_SITE|[^#[:space:]].*PROD_SITE)' "$EDGE_DIR/.env" 2>/dev/null)" || rc=$?
  (( rc == 1 )) && return 0   # read, and no such line
  (( rc == 0 )) || return 1
  # Two lines never match: a newline is not a blank.
  [[ "$lines" =~ $PROD_SITE_RE && "${BASH_REMATCH[1]}" == "${BASH_REMATCH[3]}" ]] || return 1
  [[ "${BASH_REMATCH[2]}" == holding ]] && return 0
  EDGE_WHY="the real site is open"
  return 1
}

# Make the running edge load /etc/caddy/Caddyfile again, without a restart. Caddy keeps its
# running configuration when the new one fails to load.
edge_reload() {
  edge_compose "$CHECK_TIMEOUT" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
}

# Does the edge answer every EDGE_CHECKS entry with its status? A few tries, a short wait between.
# Only the status codes are read; no body, header or curl message is kept or logged.
edge_answers() {
  local try=1 entry host want got bad
  while :; do
    bad=""
    for entry in $EDGE_CHECKS; do
      host="${entry%=*}"; want="${entry#*=}"
      got="$(timeout -k "$KILL_AFTER" "$EDGE_CURL_TIMEOUT" curl -q -sS -o /dev/null -w '%{http_code}' \
        --proto =https --max-time "$EDGE_CURL_TIMEOUT" --resolve "$host:443:$EDGE_ADDR" "https://$host/" 2>/dev/null)" || true
      [[ "$got" =~ ^[0-9]{3}$ ]] || got=000
      [[ "$got" == "$want" ]] || bad="${bad:+$bad, }$host $got, expected $want"
    done
    [[ -z "$bad" ]] && return 0
    if (( try >= EDGE_TRIES )); then
      EDGE_BAD="$bad"
      return 1
    fi
    try=$(( try + 1 ))
    sleep "$EDGE_INTERVAL"
  done
}

# After a good run: the copies kept while it ran become the ones kept until the next good install,
# and the files of $1 are known to be on the server. Never fails the run: a deploy that is healthy
# stays (a pending folder that could not be moved stops the next run, which says so).
finish_files() {
  # The install happened and is good: from here the exit trap must never remove $PENDING_DIR
  # (if the move below fails, it holds the only old copies).
  INSTALLED=(); STAGING_FILES_INSTALLED=""; PENDING_CREATED=""
  if [[ -d "$PENDING_DIR" ]]; then
    # Say in the folder itself that these copies belong to a good run, so that if the move fails
    # the next run can tell this case from a run killed mid-install (it moves along with the copies).
    printf '%s\n' "$1" > "$PENDING_DIR/$GOOD_RUN_MARK" \
      || log "could not write $PENDING_DIR/$GOOD_RUN_MARK"
    { rm -rf -- "$KEPT_DIR" && mv -- "$PENDING_DIR" "$KEPT_DIR"; } \
      || log "could not move the kept copies from $PENDING_DIR to $KEPT_DIR"
  fi
  # Here, so it is said once per SHA and not again by every retry.
  [[ -z "$EDGE_LEFT" ]] || log "$1: $EDGE_LEFT"
  write_state "$FILES_SHA_FILE" "$1" || log "could not write $FILES_SHA_FILE; the next run checks the files again"
}

# Put back the server files this run installed, and the previous tag. Safe to run whether or not
# anything was installed or switched. Returns 1 and writes $ROLLBACK_FAILED_FILE if staging or the
# edge could not be brought back.
rollback() {
  local old="${SWITCHED_FROM:-$ROLLBACK_TAG}" why="" name images=""
  local -a files=("${INSTALLED[@]+"${INSTALLED[@]}"}")
  # Images go back after a switch; staging's containers are also brought in line with the old
  # compose files when one was installed (the database may already run under the new one).
  [[ -n "$SWITCHED_FROM" || -n "$STAGING_FILES_INSTALLED" ]] && images=1
  SWITCHED_FROM=""; INSTALLED=(); STAGING_FILES_INSTALLED=""
  if [[ -n "$DEPLOY_FAILED" ]]; then
    record_failed "$NEW_SHA"
  elif [[ -n "$INTERRUPTED" ]]; then
    log "interrupted: rolling back; $NEW_SHA is not recorded as failed and will be tried again"
  else
    log "stopped by an error: rolling back; $NEW_SHA is not recorded as failed"
  fi
  if (( ${#files[@]} )); then
    log "rollback: putting back the server files kept before the install (${files[*]})"
    # Every file is tried, each on its own: a staging file that cannot be put back must not
    # leave the edge on a new Caddyfile, nor the other way round.
    for name in "${files[@]}"; do
      if ! write_in_place "$PENDING_DIR/$name" "${FILE_SERVER[$name]}"; then
        why="${why:+$why; }could not put back $name"
        # Never start staging on a mix of old and new compose files.
        [[ "$name" == Caddyfile ]] || images=""
      elif [[ "$name" == Caddyfile ]]; then
        if ! edge_reload; then
          why="${why:+$why; }the edge did not reload the old Caddyfile (exit $EDGE_RC)"
        elif ! edge_answers; then
          why="${why:+$why; }the edge does not answer on the old Caddyfile ($EDGE_BAD)"
        else
          log "rollback: the edge runs the old Caddyfile and answers"
        fi
      fi
    done
  fi
  if [[ -n "$images" ]]; then
    log "rollback: restoring $old (images only; the database keeps the new migrations)"
    if ! write_tag "$old"; then
      why="${why:+$why; }could not write .env"
    elif ! compose up -d --remove-orphans; then
      why="${why:+$why; }compose up failed"
    elif ! wait_healthy "$old"; then
      why="${why:+$why; }$old is not healthy"
    else
      log "rollback: $old is healthy"
    fi
  fi
  if [[ -z "$why" ]]; then
    PENDING_CREATED=""
    rm -rf -- "$PENDING_DIR" || log "rollback: could not remove $PENDING_DIR"
    return 0
  fi
  log "rollback: $why; staging needs a look. No more updates until $ROLLBACK_FAILED_FILE is removed"
  (( ${#files[@]} == 0 )) || log "rollback: the server's old files are in $PENDING_DIR"
  write_state "$ROLLBACK_FAILED_FILE" "$NEW_SHA $old" || log "rollback: could not write $ROLLBACK_FAILED_FILE"
  return 1
}

# --- preflight ---
command -v flock >/dev/null || die "flock not found"
command -v docker >/dev/null || die "docker not found"
command -v curl >/dev/null || die "curl not found"
command -v sha256sum >/dev/null || die "sha256sum not found"
[[ "$RAW_BASE" =~ $RAW_BASE_RE ]] || die "LFH_RAW_BASE is not a plain https URL"
for entry in $EDGE_CHECKS; do
  [[ "$entry" =~ $EDGE_CHECK_RE ]] || die "LFH_EDGE_CHECKS must be host=status entries"
done
[[ -n "$EDGE_CHECKS" ]] || die "LFH_EDGE_CHECKS is empty"
[[ "$EDGE_ADDR" =~ $IPV4_RE ]] || die "LFH_EDGE_ADDR is not an IPv4 address"
[[ "$EDGE_TRIES" =~ ^[1-9][0-9]?$ ]] || die "LFH_EDGE_TRIES is not a small number"
[[ -f "$ENV_FILE" ]] || die "staging .env not found"
[[ -w "$ENV_FILE" && -w "$STAGING_DIR" ]] || die "staging folder or .env not writable by $(id -un)"
mkdir -p -- "$STATE_DIR"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "another run is in progress"
  exit 0
fi

# A rollback failed earlier: staging may be broken. Refuse until someone has looked.
if [[ -e "$ROLLBACK_FAILED_FILE" ]]; then
  read -r bad_sha bad_old _ < "$ROLLBACK_FAILED_FILE" || true
  [[ "${bad_sha:-}" =~ $SHA_RE ]] || bad_sha="?"
  [[ "${bad_old:-}" =~ $SHA_RE ]] || bad_old="?"
  die "rollback from $bad_sha to $bad_old failed earlier; fix staging by hand, then remove $ROLLBACK_FAILED_FILE"
fi
# Old copies left behind. Either a good run could not move them (it wrote $GOOD_RUN_MARK first:
# the files were installed and checked), or a run was killed (no exit trap) while server files
# were installed: they may be new and unchecked.
if [[ -e "$PENDING_DIR" ]]; then
  if [[ -f "$PENDING_DIR/$GOOD_RUN_MARK" ]]; then
    good_sha=""
    read -r good_sha _ < "$PENDING_DIR/$GOOD_RUN_MARK" || true
    [[ "${good_sha:-}" =~ $SHA_RE ]] || good_sha="?"
    die "the kept copies of the good run $good_sha could not be moved to $KEPT_DIR; staging is fine: move them (infra/README.md 6.4)"
  fi
  die "an earlier run stopped while server files were installed; check staging and the edge (the old files are in $PENDING_DIR), then remove $PENDING_DIR"
fi

# 1. Latest commit on main, from the public repository (no token, never prompts).
ls_out="$(GIT_TERMINAL_PROMPT=0 timeout -k "$KILL_AFTER" "$NET_TIMEOUT" \
  git -c credential.helper= ls-remote --exit-code "$REPO_URL" "$BRANCH_REF" 2>/dev/null)" \
  || die "git ls-remote failed"
mapfile -t ls_lines <<<"$ls_out"
[[ ${#ls_lines[@]} -eq 1 ]] || die "git ls-remote returned ${#ls_lines[@]} lines, expected 1"
read -r sha ref <<<"${ls_lines[0]}"
[[ "$ref" == "$BRANCH_REF" ]] || die "git ls-remote returned an unexpected ref"
[[ "$sha" =~ $SHA_RE ]] || die "latest $BRANCH_REF is not a 40-character lower-case SHA"

# 2. Nothing to do if staging runs it already with its server files, or if it failed before.
current="$(env_value IMAGE_TAG)"
[[ "$current" =~ $SHA_RE ]] || die "current IMAGE_TAG is not a full SHA; fix .env by hand"
files_sha=""
[[ ! -f "$FILES_SHA_FILE" ]] || read -r files_sha _ < "$FILES_SHA_FILE" || true
[[ "$sha" == "$current" && "$files_sha" == "$sha" ]] && exit 0
is_failed() { [[ -f "$FAILED_FILE" ]] && grep -qxF "$1" "$FAILED_FILE"; }
if is_failed "$sha"; then
  log "latest main $sha failed before; staging stays on $current"
  # The files of the SHA staging runs are still owed (the catch-up of ADR 0049 Decision 8): check
  # them for that SHA instead, unless they are known to be on the server or that catch-up failed too.
  [[ "$files_sha" == "$current" ]] && exit 0
  is_failed "$current" && exit 0
  sha="$current"
fi
NEW_SHA="$sha"

# 3. All three images must exist (CI may still be running, or may have failed).
web_image="$(env_value WEB_IMAGE)"
api_image="$(env_value API_IMAGE)"
migrate_image="$(env_value MIGRATE_IMAGE)"
[[ "$web_image" =~ $IMAGE_RE && "$api_image" =~ $IMAGE_RE && "$migrate_image" =~ $IMAGE_RE ]] \
  || die "WEB_IMAGE, API_IMAGE or MIGRATE_IMAGE in .env looks wrong"
db_name="$(env_value DB_NAME)"
[[ "$db_name" =~ $DB_NAME_RE ]] || die "DB_NAME in .env looks wrong"
project="$(env_value COMPOSE_PROJECT_NAME)"
[[ "$project" =~ $PROJECT_RE ]] || die "COMPOSE_PROJECT_NAME in .env looks wrong"
for image in "$web_image" "$api_image" "$migrate_image"; do
  if ! out="$(timeout -k "$KILL_AFTER" "$NET_TIMEOUT" docker manifest inspect "$image:$sha" 2>&1 >/dev/null)"; then
    if grep -qiE 'no such manifest|manifest unknown|not found' <<<"$out"; then
      log "$sha: ${image##*/} not published yet"
      exit 0
    fi
    # Anything else (expired token, network) must show as a failed unit, not as "waiting".
    die "$sha: registry check for ${image##*/} failed (login expired or registry unreachable?)"
  fi
done

# 3b. The three server files (SKILL.md §2.24, ADR 0049; ADR 0039 Decision 2 is the fallback).
#     Read at the new SHA, compared by sha256, and only a file that differs is checked and installed:
#       - every file check runs here, before anything is installed: staging's compose files with
#         `docker compose config -q` and the staging .env, on the downloaded copies; the Caddyfile with
#         `caddy validate` in the edge's own image, .env and mounts, on the downloaded copy;
#       - a file that fails its check, cannot be written, or is missing on the server: nothing is
#         installed, one line names it, the run fails and the SHA is not recorded (it is tried again);
#       - a failed download or read: the same (retried next run);
#       - then the server's copies of every changed file go to $PENDING_DIR, and the staging compose
#         files are written in place, each logged with both sums, before the pull;
#       - the Caddyfile is written only in step 5b, once the pull, database, dump and migrate have
#         succeeded, so a server fault in those steps never touches the edge (it serves production
#         too). There the edge must answer as expected before the change, then it reloads (no restart)
#         and must answer as before.
#     From the first write on, any failure or stop puts back the old files and the old images
#     (rollback).
#     With the real site open, or PROD_SITE in doubt (ADR 0075), the Caddyfile is only compared, for
#     one log line: whatever is wrong with it never holds staging back.
#     Who is to blame for the edge: it answered before the change, and the new file passed
#     caddy validate, so a reload Caddy refuses or an edge that stops answering is the SHA's (recorded:
#     no loop reloading the production edge every run); an edge that does not answer before the change
#     is the server's (nothing installed on the edge, not recorded). Neither curl's output nor any
#     file's contents are logged.
CAND_DIR="$(mktemp -d "$STATE_DIR/.new.XXXXXX")"   # in the state folder, so the Docker daemon sees it
TMP_DIRS+=("$CAND_DIR")
# Download one server file at the new SHA into $CAND_DIR.
download() {
  local name="$1" http_code
  # Only a 200 counts: without -L a redirect (3xx) exits 0 with a body that is not the file.
  # The body goes to the candidate file; stdout holds only the status code; stderr is dropped.
  http_code="$(timeout -k "$KILL_AFTER" "$NET_TIMEOUT" curl -q -fsS --proto =https --max-filesize 1048576 \
    -o "$CAND_DIR/$name" -w '%{http_code}' "$RAW_BASE/$sha/${FILE_REPO[$name]}" 2>/dev/null)" || http_code=""
  [[ "$http_code" == "200" && -s "$CAND_DIR/$name" ]]
}
# The log line for a Caddyfile left alone, from the server's sha256 and the one at the SHA. Nothing
# to say when they are the same.
leave_edge() {
  local old="$1" new="$2"
  EDGE_LEFT="$EDGE_DIR/Caddyfile left alone ($EDGE_WHY)"
  if [[ ! "$old" =~ ^[0-9a-f]{64}$ || ! "$new" =~ ^[0-9a-f]{64}$ ]]; then
    EDGE_LEFT="$EDGE_LEFT; it could not be compared with this version's"
  elif [[ "$old" == "$new" ]]; then
    EDGE_LEFT=""
  else
    EDGE_LEFT="$EDGE_LEFT; this version's differs and needs a planned release (infra/README.md section 5): sha256 $old on the server, $new in this version"
  fi
}

if ! edge_follows_main; then
  FILE_NAMES=(compose.yaml compose.staging.yaml)
  left_old="$(file_sum "$EDGE_DIR/Caddyfile" 2>/dev/null)" || left_old=""
  left_new=""
  if download Caddyfile; then left_new="$(file_sum "$CAND_DIR/Caddyfile")" || left_new=""; fi
  leave_edge "$left_old" "$left_new"
fi
for name in "${FILE_NAMES[@]}"; do
  download "$name" || die "server file check for $sha failed: could not download $name"
done

refuse() {
  log "$sha: $*; nothing installed, staging stays on $current. Not recorded as failed: the next run tries again"
  exit 1
}
declare -A old_sum=() new_sum=()
changed=(); missing=""
for name in "${FILE_NAMES[@]}"; do
  live="${FILE_SERVER[$name]}"
  if [[ ! -f "$live" ]]; then
    missing="${missing:+$missing, }$name"
    continue
  fi
  # A failed sha256sum leaves a sum empty, and the check below stops the run, so two empty
  # strings are never compared as equal.
  old_sum[$name]="$(file_sum "$live")" || old_sum[$name]=""
  new_sum[$name]="$(file_sum "$CAND_DIR/$name")" || new_sum[$name]=""
  [[ "${old_sum[$name]}" =~ ^[0-9a-f]{64}$ && "${new_sum[$name]}" =~ ^[0-9a-f]{64}$ ]] \
    || die "server file check for $sha failed: could not read $name"
  [[ "${old_sum[$name]}" == "${new_sum[$name]}" ]] || changed+=("$name")
done
# Installed in place only: a missing file is not created (the owner sets the three up once, README 6.5).
[[ -z "$missing" ]] && (( ${#changed[@]} == 0 )) && [[ "$sha" == "$current" ]] && { finish_files "$sha"; exit 0; }
[[ -z "$missing" ]] || refuse "$missing missing on the server (infra/README.md 6.5)"

staging_changed=""; edge_changed=""
for name in "${changed[@]+"${changed[@]}"}"; do
  if [[ "$name" == Caddyfile ]]; then edge_changed=1; else staging_changed="${staging_changed:+$staging_changed and }$name"; fi
  [[ -w "${FILE_SERVER[$name]}" ]] || refuse "$name cannot be written in place by $(id -un) (infra/README.md 6.5)"
done
if [[ -n "$staging_changed" ]]; then
  # Both downloaded copies, with the staging .env and the staging folder as the project folder.
  if ! (cd "$STAGING_DIR" && timeout -k "$KILL_AFTER" "$CHECK_TIMEOUT" docker compose --project-directory "$STAGING_DIR" \
      -f "$CAND_DIR/compose.yaml" -f "$CAND_DIR/compose.staging.yaml" config -q >/dev/null 2>&1); then
    refuse "$staging_changed did not pass the check (docker compose config)"
  fi
fi
if [[ -n "$edge_changed" ]]; then
  # The edge container runs as root with no capabilities, so it reads only a world-readable file
  # (the Caddyfile is public, in the repository). Mounted next to the live one, never over it.
  chmod 644 "$CAND_DIR/Caddyfile"
  VALIDATE_CONTAINER="lfh-edge-validate-${sha:0:12}"
  remove_container "$VALIDATE_CONTAINER"
  if ! edge_compose "$CHECK_TIMEOUT" run --rm --no-deps -T --name "$VALIDATE_CONTAINER" \
      -v "$CAND_DIR/Caddyfile:/etc/caddy/Caddyfile.candidate:ro" caddy \
      caddy validate --config /etc/caddy/Caddyfile.candidate --adapter caddyfile; then
    remove_container "$VALIDATE_CONTAINER"
    VALIDATE_CONTAINER=""
    refuse "Caddyfile did not pass the check (caddy validate, exit $EDGE_RC)"
  fi
  VALIDATE_CONTAINER=""
fi

# Write one checked file in place, logged with both sums. Listed as installed before the write, so a
# file left half-written is put back too.
install_file() {
  local name="$1"
  INSTALLED+=("$name")
  [[ "$name" == Caddyfile ]] || STAGING_FILES_INSTALLED=1
  if ! write_in_place "$CAND_DIR/$name" "${FILE_SERVER[$name]}"; then
    log "$sha: could not write $name"
    exit 1
  fi
  log "$sha: installed ${FILE_SERVER[$name]} (sha256 ${old_sum[$name]} -> ${new_sum[$name]})"
}

# The site was opened while this run was busy: leave the edge as it is. The copy kept for an install
# that will not happen goes, so no pending folder stays behind for it.
skip_edge() {
  leave_edge "${old_sum[Caddyfile]}" "${new_sum[Caddyfile]}"
  edge_changed=""
  rm -f -- "$PENDING_DIR/Caddyfile" || log "could not remove $PENDING_DIR/Caddyfile"
  # Only an empty folder goes: it still holds the old copy of any staging file this run installed.
  if rmdir -- "$PENDING_DIR" 2>/dev/null; then PENDING_CREATED=""; fi
}

# 5b (or at once, when staging already runs the SHA and no compose file changed): the edge Caddyfile.
install_edge() {
  local answers=1
  # Minutes have passed since 3b, and the edge check below can take minutes too: PROD_SITE is read
  # again before both (ADR 0075).
  edge_follows_main || { skip_edge; return 0; }
  # Before the change the edge must answer as expected; otherwise a failure after the reload could
  # not be told from a server problem. Nothing is written to the edge if it does not.
  edge_answers || answers=""
  edge_follows_main || { skip_edge; return 0; }
  if [[ -z "$answers" ]]; then
    log "$sha: Caddyfile not installed: the edge does not answer as expected before the change ($EDGE_BAD). Not recorded as failed: the next run tries again"
    exit 1   # the exit trap puts back any staging file this run installed
  fi
  install_file Caddyfile
  if ! edge_reload; then
    log "$sha: the edge refused the new Caddyfile on reload (exit $EDGE_RC); it keeps running the old one"
    DEPLOY_FAILED=1
    exit 1   # the exit trap puts the old file back, reloads, and records the SHA
  fi
  if ! edge_answers; then
    log "$sha: the edge does not answer as expected after the reload ($EDGE_BAD)"
    DEPLOY_FAILED=1
    exit 1   # the exit trap puts the old file back, reloads, and records the SHA
  fi
  log "$sha: the edge reloaded the new Caddyfile and answers"
}

if (( ${#changed[@]} )); then
  ROLLBACK_TAG="$current"
  mkdir -p -- "$FILES_DIR" && mkdir -- "$PENDING_DIR" || die "could not make $PENDING_DIR; nothing installed"
  PENDING_CREATED=1
  for name in "${changed[@]}"; do
    cat -- "${FILE_SERVER[$name]}" > "$PENDING_DIR/$name" || die "could not keep a copy of $name; nothing installed"
  done
  for name in "${changed[@]}"; do
    [[ "$name" == Caddyfile ]] || install_file "$name"
  done
fi
# Staging runs this SHA already and its compose files did not change: only the edge, if anything.
if [[ "$sha" == "$current" && -z "$STAGING_FILES_INSTALLED" ]]; then
  [[ -z "$edge_changed" ]] || install_edge
  finish_files "$sha"
  [[ -z "$edge_changed" ]] || log "$sha: server files installed; staging already runs $sha"
  exit 0
fi

# 4. Pull the new images first (no change to staging's images yet). The migrate job has a profile,
#    so every service is named. A failed pull puts back any staging file installed in 3b (exit trap).
log "$sha: images found, deploying (was $current)"
if ! (export IMAGE_TAG="$sha"; compose pull --quiet postgres web api migrate); then
  die "$sha: pull failed; staging unchanged, will retry"
fi
log "$sha: pulled"

# 5. Database first (SKILL.md §2.15): running and healthy, a pre-deploy dump, then the new
#    migrations with the new migrate image, all before .env changes. A database or dump
#    problem is the server's, not the SHA's: staging stays as it is and the SHA is tried
#    again. A failed migrate is the SHA's: it is recorded and staging keeps its images. A migrate
#    that timed out, was killed or hit a Docker error is the server's: tried again next run.
#    In each case, staging files installed in step 3b are put back by the exit trap, and the edge
#    has not been touched yet (ADR 0049).
#    Nothing here rolls a migration back (§12.13).
if ! compose up -d --wait postgres; then
  die "$sha: database not healthy; staging unchanged, will retry"
fi
if ! dump_db "$db_name" "$DUMP_DIR/before-$sha.dump"; then
  die "$sha: pre-deploy dump failed; staging unchanged, will retry"
fi
log "$sha: pre-deploy dump written"
# The job container gets a fixed name for this SHA, so it can be stopped when the client times out
# or is stopped (the container would otherwise keep running). A leftover of an earlier, killed run
# is removed first.
MIGRATE_CONTAINER="${project}-migrate-${sha:0:12}"
remove_container "$MIGRATE_CONTAINER"
migrate_rc=0
(export IMAGE_TAG="$sha"; compose_t "$MIGRATE_TIMEOUT" run --rm --no-deps -T --name "$MIGRATE_CONTAINER" migrate \
  || exit "$COMPOSE_RC") || migrate_rc=$?
if (( migrate_rc != 0 )); then
  remove_container "$MIGRATE_CONTAINER"
  MIGRATE_CONTAINER=""
  # 124/137: the timeout ended or killed the client. 125: Docker's own error. Or the daemon does not
  # answer. None of these says the migrations are wrong: the server's fault, so the SHA is tried again.
  if (( migrate_rc == 124 || migrate_rc == 137 || migrate_rc == 125 )) \
    || ! timeout -k "$KILL_AFTER" "$DOCKER_TIMEOUT" docker info >/dev/null 2>&1; then
    log "$sha: migrate did not finish (exit $migrate_rc: timeout or Docker problem); staging keeps $current, will retry"
    exit 1
  fi
  log "$sha: migrate failed; staging keeps $current"
  if (( ${#INSTALLED[@]} )); then
    DEPLOY_FAILED=1   # the exit trap puts the files back and records the SHA
  else
    record_failed "$sha"
  fi
  exit 1
fi
MIGRATE_CONTAINER=""
log "$sha: migrations applied"

# 5b. The edge Caddyfile, now that the pull, database, dump and migrate have succeeded (see 3b).
#     Nothing to do while it is left alone (ADR 0075).
[[ -z "$edge_changed" ]] || install_edge

# The tag that ran before. A catch-up on the SHA staging already runs (3b) keeps the one before it.
[[ "$sha" == "$current" ]] || write_state "$PREVIOUS_FILE" "$current"
# Set before the switch, so a stop right after the mv still rolls back (rollback is idempotent).
NEW_SHA="$sha"
SWITCHED_FROM="$current"
write_tag "$sha"
log "$sha: IMAGE_TAG updated (previous kept in state)"

if ! compose up -d --remove-orphans; then
  log "$sha: compose up failed"
  DEPLOY_FAILED=1
  exit 1   # the exit trap rolls back and records the SHA
fi
log "$sha: started, waiting for health (up to ${HEALTH_TIMEOUT}s)"

# 6. Healthy, or 7. roll back (through the exit trap).
if ! wait_healthy "$sha"; then
  DEPLOY_FAILED=1
  exit 1
fi
SWITCHED_FROM=""
finish_files "$sha"
log "$sha: healthy, staging updated"
