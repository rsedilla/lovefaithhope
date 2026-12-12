#!/usr/bin/env bash
# lfh-staging-deploy: move staging to the latest commit on main once CI has published
# its images, check health, roll back if unhealthy (SKILL.md §2.24, ADR 0020).
# Before the switch: a pre-deploy dump and the one-shot migrate job (§2.15, ADR 0020 Decision 5).
# A rollback puts the previous images back; it never undoes a migration (§12.4, §12.13).
#
# Installed as /usr/local/bin/lfh-staging-deploy and run by lfh-staging-deploy.timer
# as the admin user (docker group, read-only GHCR login). See infra/README.md.
#
# Touches only IMAGE_TAG in the staging .env and the staging database (migrations, seeds).
# Never production, the edge or compose files.
# Reads, besides .env: the latest SHA (git ls-remote) and both compose files at that SHA (curl),
# from the public repository with no token. If a server compose file differs from the one at
# the new SHA, the run changes nothing and fails until the owner installs the files (ADR 0039).
# Logs SHAs, steps and results only: never .env contents, tokens or docker output that
# could hold them (SKILL.md §10.6).
#
# Every path and knob below can be overridden from the environment, for the tests in
# infra/deploy/test/.
set -euo pipefail
umask 077

REPO_URL="${LFH_REPO_URL:-https://github.com/rsedilla/lovefaithhope.git}"
BRANCH_REF="${LFH_BRANCH_REF:-refs/heads/main}"
STAGING_DIR="${LFH_STAGING_DIR:-/opt/lfh/staging}"
# systemd sets STATE_DIRECTORY from StateDirectory= in the service.
STATE_DIR="${LFH_DEPLOY_STATE_DIR:-${STATE_DIRECTORY:-/var/lib/lfh-staging-deploy}}"
# The compose services whose health decides a deploy (infra/compose.yaml).
SERVICES="web api"
# The compose files the server must hold exactly as they are at the new SHA (ADR 0039), and
# where they are read: <raw base>/<sha>/infra/<file>, public, no token.
COMPOSE_FILES="compose.yaml compose.staging.yaml"
RAW_BASE="${LFH_RAW_BASE:-https://raw.githubusercontent.com/rsedilla/lovefaithhope}"
HEALTH_TIMEOUT="${LFH_HEALTH_TIMEOUT:-180}"
HEALTH_INTERVAL="${LFH_HEALTH_INTERVAL:-5}"
NET_TIMEOUT="${LFH_NET_TIMEOUT:-60}"
COMPOSE_TIMEOUT="${LFH_COMPOSE_TIMEOUT:-300}"
# The migrate job (migrations, then the staging seeds).
MIGRATE_TIMEOUT="${LFH_MIGRATE_TIMEOUT:-300}"
# Local Docker daemon calls in the health loop (compose ps, docker inspect).
DOCKER_TIMEOUT="${LFH_DOCKER_TIMEOUT:-20}"
# A call that ignores TERM at its timeout gets KILL this many seconds later, so every call
# has a hard limit of its timeout + KILL_AFTER.
KILL_AFTER="${LFH_KILL_AFTER:-10}"
# Worst case of one run, every call at its hard limit (timeout + 10 s KILL_AFTER):
#   ls-remote 70 + 3 manifest checks 210 + 2 compose file downloads 140 + pull 310
#   + database up 310 + dump 310 + clear an old migrate container 30 + migrate 310 + up 310
#   + health 275 (180 + interval 5 + one last loop: ps 30 + 2 inspects 60) = 2275 s;
#   a rollback adds up 310 + health 275 = 585 s.
#   (A failed migrate adds a container removal 30 + docker info 30, but then the run ends.)
# Total 2860 s (about 48 min), under TimeoutStartSec=50min (3000 s).
# After a stop signal only the rollback runs: 585 s (under 10 min), under
# TimeoutStopSec=12min (720 s).

ENV_FILE="$STAGING_DIR/.env"
FAILED_FILE="$STATE_DIR/failed-shas"
PREVIOUS_FILE="$STATE_DIR/previous-tag"
LOCK_FILE="$STATE_DIR/lock"
# Written when a rollback fails; holds SHAs only. Every later run stops until it is removed.
ROLLBACK_FAILED_FILE="$STATE_DIR/rollback-failed"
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
  SESSION_STAFF_ABSOLUTE_HOURS STAGING_MAIL_ALLOWLIST

log() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

# --- state kept across runs and used by the exit trap ---
TMP_FILES=()
SWITCHED_FROM=""   # set just before .env points at the new SHA; cleared when the deploy is done
NEW_SHA=""
DEPLOY_FAILED=""   # set only when compose up or the health check failed: then the SHA is recorded
                   # (a failed migrate is recorded too, but before the switch: see step 5)
INTERRUPTED=""     # set by a stop signal: roll back, but the SHA is not to blame
MIGRATE_CONTAINER="" # the migrate job's container name while it may still run; removed on exit

cleanup() {
  local rc=$?
  trap '' TERM INT   # let the rollback finish
  # A stop during migrate: the job container would keep running without its client.
  [[ -z "$MIGRATE_CONTAINER" ]] || remove_container "$MIGRATE_CONTAINER"
  if [[ -n "$SWITCHED_FROM" ]]; then
    # Reached only through a failure or a stop after .env was switched: put the old version back.
    rollback || true
    rc=1
  fi
  local f
  for f in "${TMP_FILES[@]+"${TMP_FILES[@]}"}"; do rm -f -- "$f"; done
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

# Put the previous tag back. Safe to run whether or not .env was already switched.
# Returns 1 and writes $ROLLBACK_FAILED_FILE if staging could not be brought back.
rollback() {
  local old="$SWITCHED_FROM" why=""
  SWITCHED_FROM=""
  if [[ -n "$DEPLOY_FAILED" ]]; then
    record_failed "$NEW_SHA"
  elif [[ -n "$INTERRUPTED" ]]; then
    log "interrupted: rolling back; $NEW_SHA is not recorded as failed and will be tried again"
  else
    log "stopped by an error: rolling back; $NEW_SHA is not recorded as failed"
  fi
  log "rollback: restoring $old (images only; the database keeps the new migrations)"
  if ! write_tag "$old"; then
    why="could not write .env"
  elif ! compose up -d --remove-orphans; then
    why="compose up failed"
  elif ! wait_healthy "$old"; then
    why="$old is not healthy"
  fi
  if [[ -z "$why" ]]; then
    log "rollback: $old is healthy"
    return 0
  fi
  log "rollback: $why; staging needs a look. No more updates until $ROLLBACK_FAILED_FILE is removed"
  write_state "$ROLLBACK_FAILED_FILE" "$NEW_SHA $old" || log "rollback: could not write $ROLLBACK_FAILED_FILE"
  return 1
}

# --- preflight ---
command -v flock >/dev/null || die "flock not found"
command -v docker >/dev/null || die "docker not found"
command -v curl >/dev/null || die "curl not found"
command -v sha256sum >/dev/null || die "sha256sum not found"
[[ "$RAW_BASE" =~ $RAW_BASE_RE ]] || die "LFH_RAW_BASE is not a plain https URL"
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

# 1. Latest commit on main, from the public repository (no token, never prompts).
ls_out="$(GIT_TERMINAL_PROMPT=0 timeout -k "$KILL_AFTER" "$NET_TIMEOUT" \
  git -c credential.helper= ls-remote --exit-code "$REPO_URL" "$BRANCH_REF" 2>/dev/null)" \
  || die "git ls-remote failed"
mapfile -t ls_lines <<<"$ls_out"
[[ ${#ls_lines[@]} -eq 1 ]] || die "git ls-remote returned ${#ls_lines[@]} lines, expected 1"
read -r sha ref <<<"${ls_lines[0]}"
[[ "$ref" == "$BRANCH_REF" ]] || die "git ls-remote returned an unexpected ref"
[[ "$sha" =~ $SHA_RE ]] || die "latest $BRANCH_REF is not a 40-character lower-case SHA"

# 2. Nothing to do if staging runs it already, or if it failed before.
current="$(env_value IMAGE_TAG)"
[[ "$current" =~ $SHA_RE ]] || die "current IMAGE_TAG is not a full SHA; fix .env by hand"
[[ "$sha" == "$current" ]] && exit 0
if [[ -f "$FAILED_FILE" ]] && grep -qxF "$sha" "$FAILED_FILE"; then
  log "latest main $sha failed before; staging stays on $current"
  exit 0
fi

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

# 3b. The server's compose files must be the ones at the new SHA (SKILL.md §2.24, ADR 0039). The
#     update never installs them: the owner does, by hand (infra/README.md 7.2). A difference
#     changes nothing and ends as a failed run, but the SHA is not to blame and is not recorded:
#     once the files are installed, the next run deploys it. A failed download is retried too.
#     Neither curl's output nor the files' contents are ever logged.
file_sum() { sha256sum < "$1" 2>/dev/null | cut -d' ' -f1; }
declare -A remote_copy=()
# shellcheck disable=SC2086  # COMPOSE_FILES is a fixed list of words
for file in $COMPOSE_FILES; do
  tmp="$(mktemp)"
  TMP_FILES+=("$tmp")
  # Only a 200 counts: without -L a redirect (3xx) exits 0 with a body that is not the file.
  # The body goes to the temp file; stdout holds only the status code; stderr is dropped.
  http_code="$(timeout -k "$KILL_AFTER" "$NET_TIMEOUT" curl -q -fsS --proto =https --max-filesize 1048576 \
    -o "$tmp" -w '%{http_code}' "$RAW_BASE/$sha/infra/$file" 2>/dev/null)" || http_code=""
  [[ "$http_code" == "200" ]] || die "compose file check for $sha failed: could not download $file"
  remote_copy[$file]="$tmp"
done
differs=""
for file in $COMPOSE_FILES; do
  if [[ ! -f "$STAGING_DIR/$file" ]]; then
    differs="${differs:+$differs, }$file missing"
  else
    # A failed sha256sum leaves a sum empty, and the check below stops the run, so two empty
    # strings are never compared as equal.
    server_sum="$(file_sum "$STAGING_DIR/$file")" || server_sum=""
    sha_sum="$(file_sum "${remote_copy[$file]}")" || sha_sum=""
    [[ "$server_sum" =~ ^[0-9a-f]{64}$ && "$sha_sum" =~ ^[0-9a-f]{64}$ ]] \
      || die "compose file check for $sha failed: could not read $file"
    [[ "$server_sum" == "$sha_sum" ]] || differs="${differs:+$differs, }$file differs"
  fi
done
if [[ -n "$differs" ]]; then
  log "$sha: the server's compose files do not match $sha ($differs); staging stays on $current." \
    "Install the compose files from $sha (infra/README.md 7.2); the next run deploys it"
  exit 1
fi

# 4. Pull the new images first (no change to staging yet). The migrate job has a profile,
#    so every service is named.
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
  record_failed "$sha"
  exit 1
fi
MIGRATE_CONTAINER=""
log "$sha: migrations applied"

write_state "$PREVIOUS_FILE" "$current"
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
log "$sha: healthy, staging updated"
