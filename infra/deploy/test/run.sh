#!/usr/bin/env bash
# Tests for infra/deploy/lfh-staging-deploy.sh with fake docker, git and curl on PATH
# (SKILL.md §2.24, ADR 0020, ADR 0049, ADR 0075). Synthetic values only. Run: bash infra/deploy/test/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../lfh-staging-deploy.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

OLD=1111111111111111111111111111111111111111
NEW=22222222222222222222222222222222abcdef01
SECRET=synthetic-secret-must-never-be-logged
# In every synthetic server file: a file's contents must never reach the log (ADR 0039, ADR 0049).
COMPOSE_MARK=synthetic-compose-text-must-never-be-logged
# The edge host names the script checks (its defaults).
STG_HOST=staging.lfhspeechtherapy.com
PROD_HOST=lfhspeechtherapy.com
WWW_HOST=www.lfhspeechtherapy.com
# The migrate job's container name: COMPOSE_PROJECT_NAME from .env + the first 12 characters of the SHA.
MIG_NAME="lfh-staging-migrate-${NEW:0:12}"

pass=0; fail=0; current=""
ok()  { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf '  FAIL %s: %s\n' "$current" "$1"; }

# --- fake tools, driven by FAKE_* variables; every call goes to $CALLS ---
BIN="$WORK/bin"; mkdir -p "$BIN"
cat > "$BIN/git" <<'EOF'
#!/usr/bin/env bash
echo "git $*" >> "$CALLS"
[[ " $* " == *" ls-remote "* ]] || exit 99
if [[ -n "${FAKE_GIT_OUTPUT+x}" ]]; then printf '%s\n' "$FAKE_GIT_OUTPUT"; else printf '%s\trefs/heads/main\n' "$FAKE_SHA"; fi
exit "${FAKE_GIT_RC:-0}"
EOF
cat > "$BIN/docker" <<'EOF'
#!/usr/bin/env bash
envtag() { grep '^IMAGE_TAG=' "$LFH_STAGING_DIR/.env" | cut -d= -f2-; }
envval() { grep "^$1=" "$LFH_STAGING_DIR/.env" | cut -d= -f2-; }
sum() { sha256sum < "$1" | cut -c1-64; }
open_site() { [[ "${FAKE_OPEN_AT:-}" != "$1" ]] || sed -i 's/^PROD_SITE=.*/PROD_SITE=site/' "$LFH_EDGE_DIR/.env"; }
# The edge folder (ADR 0049): only caddy validate (compose run) and caddy reload (compose exec).
if [[ "$1" == compose && "$PWD" == "$LFH_EDGE_DIR" ]]; then
  case "$2" in
    run)
      echo "docker compose edge-run ${*:3}" >> "$CALLS"
      mount=""; prev=""; for a in "$@"; do [[ "$prev" == -v ]] && mount="$a"; prev="$a"; done
      src="${mount%%:*}"
      echo "edge-validate src=$src mode=$(stat -c %a "$src") live=$(sum "$LFH_EDGE_DIR/Caddyfile")" >> "$CALLS"
      open_site validate
      [[ -z "${FAKE_VALIDATE_RC:-}" ]] || exit "$FAKE_VALIDATE_RC"
      # Like a caddy error that quotes the edge .env: must never reach the log.
      if grep -q INVALID-CADDY "$src"; then echo "Error: $(grep '^STAGING_PASS_HASH=' "$LFH_EDGE_DIR/.env")" >&2; exit 1; fi
      exit 0 ;;
    exec)
      n=$(( $(cat "$FAKE_EDGE_STATE/reloads") + 1 )); echo "$n" > "$FAKE_EDGE_STATE/reloads"
      echo "docker compose edge-exec ${*:3} live=$(sum "$LFH_EDGE_DIR/Caddyfile")" >> "$CALLS"
      # The edge mounts the Caddyfile as one file: a new inode never reaches it.
      if [[ "$(stat -c %i "$LFH_EDGE_DIR/Caddyfile")" != "$(cat "$FAKE_EDGE_STATE/inode")" ]]; then
        echo "edge: the mounted Caddyfile is not the file on disk (inode changed)" >> "$CALLS"; exit 1
      fi
      # Caddy refuses the new config and keeps running the old one.
      if [[ " ${FAKE_RELOAD_FAIL_ON:-} " == *" $n "* ]] || grep -q RELOAD-REFUSED "$LFH_EDGE_DIR/Caddyfile"; then
        echo "Error: $(grep '^STAGING_PASS_HASH=' "$LFH_EDGE_DIR/.env")" >&2; exit 1
      fi
      cp "$LFH_EDGE_DIR/Caddyfile" "$FAKE_EDGE_STATE/loaded"; exit 0 ;;
  esac
  echo "docker $* (edge: unexpected)" >> "$CALLS"; exit 96
fi
# Every other compose call must run in the staging folder, where compose finds .env.
if [[ "$1" == compose && "$PWD" != "$LFH_STAGING_DIR" ]]; then
  echo "docker $* (not in the staging folder: $PWD)" >> "$CALLS"; exit 97
fi
case "$1 $2" in
  "compose --project-directory")
    # docker compose --project-directory <dir> -f <a> -f <b> config -q (ADR 0049 check).
    files=(); prev=""; for a in "${@:4}"; do [[ "$prev" == -f ]] && files+=("$a"); prev="$a"; done
    echo "docker compose config project=$3 files=${files[*]} tail=${*: -2} live=$(sum "$LFH_STAGING_DIR/compose.yaml")" >> "$CALLS"
    [[ -z "${FAKE_CONFIG_RC:-}" ]] || exit "$FAKE_CONFIG_RC"
    for f in "${files[@]}"; do
      if grep -q INVALID-COMPOSE "$f"; then echo "invalid: $(envval CLINIC_INBOX)" >&2; exit 15; fi
    done
    exit 0 ;;
  "manifest inspect")
    echo "docker manifest inspect $3" >> "$CALLS"
    if [[ -n "${FAKE_REGISTRY_DENIED:-}" ]]; then echo "unauthorized: authentication required" >&2; exit 1; fi
    for m in ${FAKE_MISSING:-}; do
      if [[ "$3" == "$m" ]]; then echo "no such manifest: $3" >&2; exit 1; fi
    done
    echo '{"schemaVersion":2}'; exit 0 ;;
  "compose pull")
    echo "docker compose pull IMAGE_TAG=${IMAGE_TAG:-unset} envtag=$(envtag)" >> "$CALLS"
    echo "docker compose pull args: ${*:3}" >> "$CALLS"
    rc="${FAKE_PULL_RC:-0}"
    # Like a compose error that quotes .env text: must never reach the log.
    (( rc == 0 )) || echo "invalid value $(envval CLINIC_INBOX)" >&2
    exit "$rc" ;;
  "compose up")
    if [[ " $* " == *" postgres "* ]]; then
      # The database alone, before the dump (logged apart from the web/api "compose up").
      echo "docker compose db-up ${*:3}" >> "$CALLS"
      exit "${FAKE_DB_UP_RC:-0}"
    fi
    tag="$(envtag)"
    echo "docker compose up envtag=$tag" >> "$CALLS"
    echo "up-files envtag=$tag compose=$(sum "$LFH_STAGING_DIR/compose.yaml")" >> "$CALLS"
    # Makes the rollback unable to put compose.yaml back: its kept copy goes missing.
    if [[ -n "${FAKE_HIDE_KEPT_COMPOSE:-}" && -f "$LFH_DEPLOY_STATE_DIR/files/pending/compose.yaml" ]]; then
      mv "$LFH_DEPLOY_STATE_DIR/files/pending/compose.yaml" "$LFH_DEPLOY_STATE_DIR/hidden-compose.yaml"
    fi
    echo "Container lfh-staging-api-1 Started" >&2
    open_site up
    if [[ "$tag" == "${FAKE_UP_SLEEP_TAG:-none}" ]]; then : > "$LFH_STAGING_DIR/../up-started"; sleep 2; fi
    rc="${FAKE_UP_RC:-0}"
    [[ " ${FAKE_UP_FAIL_TAGS:-} " == *" $tag "* ]] && rc=1
    (( rc == 0 )) || echo "invalid value $(envval CLINIC_INBOX)" >&2
    exit "$rc" ;;
  "compose exec")
    echo "docker compose exec ${*:3} envtag=$(envtag)" >> "$CALLS"
    if [[ -n "${FAKE_DUMP_SLEEP:-}" ]]; then : > "$LFH_STAGING_DIR/../dump-started"; sleep 2; fi
    rc="${FAKE_DUMP_RC:-0}"
    if (( rc != 0 )); then echo "pg_dump: error: $(envval CLINIC_INBOX)" >&2; exit "$rc"; fi
    [[ -n "${FAKE_DUMP_EMPTY:-}" ]] || printf 'PGDMP-synthetic'
    exit 0 ;;
  "compose run")
    echo "docker compose run ${*:3} IMAGE_TAG=${IMAGE_TAG:-unset} envtag=$(envtag)" >> "$CALLS"
    if [[ -n "${FAKE_MIGRATE_SLEEP:-}" ]]; then : > "$LFH_STAGING_DIR/../migrate-started"; sleep 2; fi
    open_site migrate
    rc="${FAKE_MIGRATE_RC:-0}"
    # Like dbmate output that quotes a value: must never reach the log.
    (( rc == 0 )) || echo "Error: pq: $(envval CLINIC_INBOX)" >&2
    exit "$rc" ;;
  "rm -f")
    # The migrate job's container, by its fixed name (docker rm -f -- <name>).
    echo "docker rm ${*:3}" >> "$CALLS"
    exit 0 ;;
  "info "*)
    echo "docker info" >> "$CALLS"
    exit "${FAKE_INFO_RC:-0}" ;;
  "compose ps")
    echo "docker $*" >> "$CALLS"
    # Synthetic container IDs; the real ones come from the compose project in .env.
    if [[ -n "${FAKE_PS_OUTPUT+x}" ]]; then printf '%s
' "$FAKE_PS_OUTPUT"; else printf 'c0ffee0web01
c0ffee0api02
'; fi
    exit 0 ;;
  "inspect --format")
    echo "docker inspect $4" >> "$CALLS"
    tag="$(envtag)"
    case "$4" in *web*) img="$(envval WEB_IMAGE)"; name=proj-web-1 ;; *) img="$(envval API_IMAGE)"; name=proj-api-1 ;; esac
    if [[ -n "${FAKE_STUCK:-}" ]]; then echo "/$name $img:$tag running starting"
    elif [[ " ${FAKE_BAD_TAG:-} " == *" $tag "* ]]; then echo "/$name $img:$tag running unhealthy"
    else echo "/$name $img:$tag running healthy"; fi
    exit 0 ;;
esac
echo "docker $* (unexpected)" >> "$CALLS"; exit 98
EOF
# The public raw host (ADR 0039, ADR 0049): serves $FAKE_RAW_DIR/<sha>/<path> for
# <base>/<sha>/infra/<path>. And the edge on this server (curl --resolve <host>:443:<addr>): staging
# answers 401, production 200, unless the edge is down or runs a Caddyfile that breaks it.
cat > "$BIN/curl" <<'EOF'
#!/usr/bin/env bash
echo "curl $*" >> "$CALLS"
out=""; url=""; wfmt=""; resolve=""
while (( $# )); do case "$1" in -o) out="$2"; shift 2 ;; -w) wfmt="$2"; shift 2 ;; --resolve) resolve="$2"; shift 2 ;; *) url="$1"; shift ;; esac; done
code() { [[ "$wfmt" == '%{http_code}' ]] && printf '%s' "$1"; return 0; }
if [[ -n "$resolve" ]]; then
  host="${url#https://}"; host="${host%/}"
  [[ "$resolve" == "$host:443:127.0.0.1" ]] || { code 000; exit 6; }
  # The site opens while the edge is being asked (ADR 0075).
  [[ "${FAKE_OPEN_AT:-}" != ask ]] || sed -i 's/^PROD_SITE=.*/PROD_SITE=site/' "$LFH_EDGE_DIR/.env"
  if [[ -n "${FAKE_EDGE_DOWN:-}" ]]; then code 000; exit 7; fi
  if grep -q BREAKS-EDGE "$FAKE_EDGE_STATE/loaded"; then code 502; exit 0; fi
  case "$host" in staging.*) code 401 ;; www.*) code 301 ;; *) code 200 ;; esac
  exit 0
fi
file="${url##*/}"; rel="${url#"$LFH_RAW_BASE"/}"; sha="${rel%%/*}"; path="${rel#*/}"
if [[ -n "${FAKE_CURL_RC:-}" || " ${FAKE_CURL_FAIL_FILES:-} " == *" $file "* ]]; then
  # Like an error that quotes something private: must never reach the log.
  echo "curl: (6) could not resolve $(grep '^CLINIC_INBOX=' "$LFH_STAGING_DIR/.env")" >&2
  code 000; exit "${FAKE_CURL_RC:-6}"
fi
if [[ -n "${FAKE_CURL_REDIRECT:-}" ]]; then
  # Without -L, curl -f exits 0 on a 3xx and writes the redirect page as the body.
  printf '<html>%s Moved %s</html>\n' "$FAKE_CURL_REDIRECT" "$COMPOSE_MARK" > "$out"
  code "$FAKE_CURL_REDIRECT"; exit 0
fi
if [[ "$url" != "$LFH_RAW_BASE/$sha/$path" || "$path" != infra/* || ! -f "$FAKE_RAW_DIR/$sha/${path#infra/}" || -z "$out" ]]; then
  echo "curl: (22) The requested URL returned error: 404" >&2; code 404; exit 22
fi
cp "$FAKE_RAW_DIR/$sha/${path#infra/}" "$out"
code 200
EOF
# sha256sum fails on demand (ADR 0039 "could not read"); otherwise the real one.
REAL_SHA256SUM="$(command -v sha256sum)"; export REAL_SHA256SUM
cat > "$BIN/sha256sum" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${FAKE_SHA256_RC:-}" ]]; then echo "sha256sum: read error" >&2; exit "$FAKE_SHA256_RC"; fi
exec "$REAL_SHA256SUM" "$@"
EOF
# mv fails on demand for the move of the kept copies (files/pending -> files/previous); otherwise the real one.
REAL_MV="$(command -v mv)"; export REAL_MV
cat > "$BIN/mv" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${FAKE_MV_PENDING_FAIL:-}" && " $* " == *"/files/pending "* ]]; then echo "mv: cannot move" >&2; exit 1; fi
exec "$REAL_MV" "$@"
EOF
REAL_FLOCK=""
if command -v flock >/dev/null; then
  REAL_FLOCK="$(command -v flock)"
else
  # Git Bash has no flock; the lock itself is tested only where a real one exists (CI).
  printf '#!/usr/bin/env bash\nexit 0\n' > "$BIN/flock"
fi
chmod +x "$BIN"/*

# Does this filesystem keep Unix modes? (Not on Windows/NTFS under Git Bash.)
probe="$WORK/probe"; : > "$probe"; chmod 600 "$probe"
MODES=0; [[ "$(stat -c %a "$probe")" == "600" ]] && MODES=1

# --- one case = fresh staging + state dirs ---
setup() {
  current="$1"
  printf '%s\n' "$current"
  CASE="$WORK/case-$((pass + fail))-$RANDOM"
  export LFH_STAGING_DIR="$CASE/staging" LFH_DEPLOY_STATE_DIR="$CASE/state"
  export CALLS="$CASE/calls" LFH_HEALTH_TIMEOUT=2 LFH_HEALTH_INTERVAL=0.2
  export LFH_REPO_URL="https://example.invalid/repo.git" PATH="$BIN:$PATH"
  export FAKE_SHA="$NEW"
  export LFH_RAW_BASE="https://raw.example.invalid/owner/repo" FAKE_RAW_DIR="$CASE/raw" TMPDIR="$CASE/tmp"
  export LFH_EDGE_DIR="$CASE/edge" FAKE_EDGE_STATE="$CASE/edge-state" LFH_EDGE_TRIES=2 LFH_EDGE_INTERVAL=0.1
  unset FAKE_GIT_OUTPUT FAKE_GIT_RC FAKE_MISSING FAKE_REGISTRY_DENIED FAKE_PULL_RC FAKE_UP_RC FAKE_BAD_TAG FAKE_STUCK FAKE_PS_OUTPUT FAKE_UP_FAIL_TAGS FAKE_UP_SLEEP_TAG \
    FAKE_DB_UP_RC FAKE_DUMP_RC FAKE_DUMP_EMPTY FAKE_MIGRATE_RC FAKE_MIGRATE_SLEEP FAKE_INFO_RC FAKE_CURL_RC FAKE_CURL_FAIL_FILES FAKE_CURL_REDIRECT FAKE_SHA256_RC \
    FAKE_CONFIG_RC FAKE_VALIDATE_RC FAKE_RELOAD_FAIL_ON FAKE_EDGE_DOWN FAKE_DUMP_SLEEP FAKE_HIDE_KEPT_COMPOSE FAKE_MV_PENDING_FAIL FAKE_OPEN_AT
  mkdir -p "$LFH_STAGING_DIR" "$LFH_DEPLOY_STATE_DIR" "$TMPDIR" "$LFH_EDGE_DIR/holding" "$FAKE_EDGE_STATE" "$CASE/prod" \
    "$FAKE_RAW_DIR/$NEW/caddy"; : > "$CALLS"
  # The server's three files (ADR 0049), and the same bytes at the new SHA on the raw host.
  for f in compose.yaml compose.staging.yaml; do
    printf 'name: lfh\n# %s synthetic %s\n' "$COMPOSE_MARK" "$f" > "$LFH_STAGING_DIR/$f"
    cp "$LFH_STAGING_DIR/$f" "$FAKE_RAW_DIR/$NEW/$f"
  done
  printf '# %s synthetic Caddyfile\nstaging.example.invalid {\n}\n' "$COMPOSE_MARK" > "$LFH_EDGE_DIR/Caddyfile"
  cp "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile"
  # The rest of the edge, and a production folder: never touched.
  printf 'services: {}\n# synthetic edge compose\n' > "$LFH_EDGE_DIR/compose.yaml"
  printf 'ACME_EMAIL=ops@example.invalid\nSTAGING_PASS_HASH=%s\n' "$SECRET" > "$LFH_EDGE_DIR/.env"
  printf '<p>synthetic holding page</p>\n' > "$LFH_EDGE_DIR/holding/index.html"
  printf 'name: lfh\n# synthetic production compose\n' > "$CASE/prod/compose.yaml"
  printf 'IMAGE_TAG=%s\nCLINIC_INBOX=%s\n' "$OLD" "$SECRET" > "$CASE/prod/.env"
  # The running edge: the Caddyfile it loaded, the inode it mounted, its reloads.
  cp "$LFH_EDGE_DIR/Caddyfile" "$FAKE_EDGE_STATE/loaded"; stat -c %i "$LFH_EDGE_DIR/Caddyfile" > "$FAKE_EDGE_STATE/inode"
  echo 0 > "$FAKE_EDGE_STATE/reloads"
  for f in "$LFH_STAGING_DIR/compose.yaml" "$LFH_STAGING_DIR/compose.staging.yaml" "$LFH_EDGE_DIR/Caddyfile"; do
    cp "$f" "$CASE/before.${f##*/}"; stat -c '%i %a %U' "$f" > "$CASE/stat.${f##*/}"
  done
  cat > "$LFH_STAGING_DIR/.env" <<EOF
COMPOSE_PROJECT_NAME=lfh-staging
COMPOSE_FILE=compose.yaml:compose.staging.yaml
WEB_IMAGE=ghcr.io/example/lfh-web
API_IMAGE=ghcr.io/example/lfh-api
MIGRATE_IMAGE=ghcr.io/example/lfh-migrate
IMAGE_TAG=$OLD
DB_NAME=lfh
DB_OWNER_PASSWORD=$SECRET
CLINIC_INBOX=$SECRET
EOF
  chmod 600 "$LFH_STAGING_DIR/.env"
  cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"
  others > "$CASE/others.before"
}
# Every file in the staging, edge and production folders except the three the update installs and
# staging's .env (checked on its own): path, sha256, mode. New or removed files show too.
others() {
  (cd "$CASE" && find staging edge prod -type f ! -path staging/.env ! -path staging/compose.yaml \
    ! -path staging/compose.staging.yaml ! -path edge/Caddyfile -print | LC_ALL=C sort | while read -r f; do
      printf '%s %s %s\n' "$f" "$(sha256sum < "$f" | cut -c1-64)" "$(stat -c %a "$f")"; done)
}
deploy() { set +e; OUT="$(bash "$SCRIPT" 2>&1)"; RC=$?; set -e; }

tag_is()       { grep -qx "IMAGE_TAG=$1" "$LFH_STAGING_DIR/.env" && ok "IMAGE_TAG is ${1:0:7}" || bad "IMAGE_TAG is not ${1:0:7}"; }
rc_is()        { [[ "$RC" == "$1" ]] && ok "exit $1" || bad "exit $RC, expected $1 (output: $OUT)"; }
env_unchanged(){ cmp -s "$CASE/env.before" "$LFH_STAGING_DIR/.env" && ok ".env unchanged" || bad ".env changed"; }
no_compose()   { ! grep -q 'docker compose' "$CALLS" && ok "no compose call" || bad "compose was called"; }
no_docker()    { ! grep -q '^docker' "$CALLS" && ok "no docker call" || bad "docker was called"; }
quiet()        { [[ -z "$OUT" ]] && ok "no output" || bad "unexpected output: $OUT"; }
no_migrate()   { ! grep -q '^docker compose run' "$CALLS" && ok "no migrate run" || bad "migrate was run"; }
no_app_up()    { ! grep -q '^docker compose up ' "$CALLS" && ok "web/api not restarted" || bad "web/api compose up was called"; }
is_failed()    { grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" 2>/dev/null && ok "SHA recorded as failed" || bad "SHA not recorded"; }
line_of()      { grep -n -m1 -F -- "$1" "$CALLS" | cut -d: -f1; }
no_marker()    { [[ ! -e "$LFH_DEPLOY_STATE_DIR/rollback-failed" ]] && ok "no rollback-failed marker" || bad "rollback-failed marker written"; }
not_failed()   { ! grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" 2>/dev/null && ok "SHA not recorded as failed" || bad "SHA recorded as failed"; }
no_secret()    { [[ "$OUT" != *"$SECRET"* ]] && ok "no .env value in output" || bad ".env value printed"; }
mode_600()     {
  if (( MODES )); then [[ "$(stat -c %a "$LFH_STAGING_DIR/.env")" == "600" ]] && ok ".env mode 600" || bad ".env mode is $(stat -c %a "$LFH_STAGING_DIR/.env")"
  else ok ".env mode (skipped: this filesystem keeps no Unix modes)"; fi
}

cands_gone()   {
  if ls -d "$LFH_DEPLOY_STATE_DIR"/.new.* >/dev/null 2>&1 || [[ -n "$(ls -A "$TMPDIR")" ]]; then bad "downloaded copies left"; else ok "downloaded copies removed"; fi
}
others_same()  { others | cmp -s - "$CASE/others.before" && ok "nothing else in the staging, edge or production folders changed" || bad "other files changed: $(others | diff "$CASE/others.before" - || true)"; }
file_is()      { cmp -s "$1" "$2" && ok "${1##*/} holds $3" || bad "${1##*/} does not hold $3"; }
same_inode()   {
  local now; now="$(stat -c '%i %a %U' "$1")"
  [[ "$now" == "$(cat "$CASE/stat.${1##*/}")" ]] && ok "${1##*/}: same inode, mode and owner (written in place)" || bad "${1##*/}: was $(cat "$CASE/stat.${1##*/}"), now $now"
}
no_pending()   { [[ ! -e "$LFH_DEPLOY_STATE_DIR/files/pending" ]] && ok "no pending copies left" || bad "pending copies left"; }
no_edge()      { ! grep -q '^docker compose edge-' "$CALLS" && ok "no edge call" || bad "edge called: $(grep edge- "$CALLS")"; }
no_pull()      { ! grep -q '^docker compose pull' "$CALLS" && ok "nothing pulled" || bad "pulled"; }
no_unexpected(){ ! grep -q 'unexpected' "$CALLS" && ok "no unexpected docker call" || bad "unexpected call: $(grep unexpected "$CALLS")"; }
reloads_are()  { [[ "$(cat "$FAKE_EDGE_STATE/reloads")" == "$1" ]] && ok "edge reloaded $1 time(s)" || bad "edge reloaded $(cat "$FAKE_EDGE_STATE/reloads") times, expected $1"; }
loaded_is()    { cmp -s "$FAKE_EDGE_STATE/loaded" "$1" && ok "the edge runs $2" || bad "the edge does not run $2"; }

# --- cases ---
setup "no change: staging already runs the latest SHA (and its files are known to be installed)"
export FAKE_SHA="$OLD"; printf '%s\n' "$OLD" > "$LFH_DEPLOY_STATE_DIR/files-sha"; deploy
rc_is 0; quiet; env_unchanged; no_docker

setup "image missing: api not published yet, no deploy"
export FAKE_MISSING="ghcr.io/example/lfh-api:$NEW"; deploy
rc_is 0; env_unchanged; no_compose; not_failed
[[ "$OUT" == *"lfh-api not published yet"* ]] && ok "says not published" || bad "no 'not published' line: $OUT"

setup "registry login expired: unit fails, no deploy"
export FAKE_REGISTRY_DENIED=1; deploy
rc_is 1; env_unchanged; no_compose; not_failed; no_secret

setup "success: .env updated, mode kept, previous tag kept"
deploy
rc_is 0; tag_is "$NEW"; mode_600; no_secret
diff <(grep -v '^IMAGE_TAG=' "$CASE/env.before") <(grep -v '^IMAGE_TAG=' "$LFH_STAGING_DIR/.env") >/dev/null \
  && ok "other .env lines untouched" || bad "other .env lines changed"
grep -qx "$OLD" "$LFH_DEPLOY_STATE_DIR/previous-tag" && ok "previous tag kept" || bad "previous tag not kept"
grep -qx "docker compose pull IMAGE_TAG=$NEW envtag=$OLD" "$CALLS" && ok "pulled new images before switching .env" || bad "pull not done as expected: $(cat "$CALLS")"
grep -qx "docker compose up envtag=$NEW" "$CALLS" && ok "started the new SHA" || bad "compose up not called with the new SHA"
[[ "$OUT" == *"$NEW: healthy, staging updated"* ]] && ok "logs the result" || bad "no result line: $OUT"
ls "$LFH_STAGING_DIR"/.env.deploy.* >/dev/null 2>&1 && bad "temp file left behind" || ok "no temp file left"
grep -qx "docker compose ps -a -q web api" "$CALLS" && ok "containers found through compose ps (web, api)" || bad "compose ps not used: $(cat "$CALLS")"
grep -qx "docker inspect c0ffee0web01" "$CALLS" && grep -qx "docker inspect c0ffee0api02" "$CALLS"   && ok "health read from the IDs compose returned" || bad "inspect not called with the compose IDs"
! grep -q 'not in the staging folder' "$CALLS" && ok "every compose call ran in the staging folder" || bad "compose ran elsewhere"
grep -qx "docker compose pull args: --quiet postgres web api migrate" "$CALLS" && ok "pulled every image, the migrate job's too" || bad "pull did not name every service: $(grep 'pull args' "$CALLS")"
grep -qx "docker compose db-up -d --wait postgres" "$CALLS" && ok "database started and waited for before the dump" || bad "no database up: $(cat "$CALLS")"
grep -qx "docker compose exec -T postgres pg_dump -Fc -U lfh_backup -d lfh envtag=$OLD" "$CALLS" && ok "dump as lfh_backup of DB_NAME, before the switch" || bad "dump not as expected: $(grep exec "$CALLS")"
[[ "$(cat "$LFH_DEPLOY_STATE_DIR/dumps/before-$NEW.dump" 2>/dev/null)" == "PGDMP-synthetic" ]] && ok "dump written to the state folder" || bad "dump file missing"
ls "$LFH_DEPLOY_STATE_DIR"/dumps/.dump.* >/dev/null 2>&1 && bad "temp dump left behind" || ok "no temp dump left"
grep -qx "docker compose run --rm --no-deps -T --name $MIG_NAME migrate IMAGE_TAG=$NEW envtag=$OLD" "$CALLS" && ok "migrate ran with the new image, under its fixed name, before .env changed" || bad "migrate not as expected: $(grep run "$CALLS")"
r="$(line_of "docker rm -- $MIG_NAME")"; m="$(line_of 'compose run')"
[[ -n "$r" && -n "$m" ]] && (( r < m )) && ok "a leftover migrate container is removed before the run" || bad "no removal before migrate: $(cat "$CALLS")"
[[ "$(grep -c '^docker rm ' "$CALLS")" == 1 ]] && ok "no removal after a good migrate" || bad "unexpected removals: $(grep '^docker rm' "$CALLS")"
p="$(line_of 'pull args')"; d="$(line_of 'db-up')"; x="$(line_of 'compose exec')"; m="$(line_of 'compose run')"; u="$(line_of "compose up envtag=$NEW")"
[[ -n "$p" && -n "$d" && -n "$x" && -n "$m" && -n "$u" ]] && (( p < d && d < x && x < m && m < u )) && ok "order: pull, database, dump, migrate, then switch and up" || bad "wrong order: pull $p db $d dump $x migrate $m up $u"
[[ "$OUT" == *"$NEW: pre-deploy dump written"* && "$OUT" == *"$NEW: migrations applied"* ]] && ok "logs dump and migrate" || bad "no dump/migrate lines: $OUT"
# ADR 0049: the three server files read at the new SHA, after the image checks and before the pull.
for f in infra/compose.yaml infra/compose.staging.yaml infra/caddy/Caddyfile; do
  grep -qx "curl -q -fsS --proto =https --max-filesize 1048576 -o $LFH_DEPLOY_STATE_DIR/.new.[^ ]*/${f##*/} -w %{http_code} $LFH_RAW_BASE/$NEW/$f" "$CALLS" \
    && ok "$f fetched at the new SHA into the state folder (fail on HTTP error, https only, status read)" || bad "no fetch of $f: $(grep '^curl' "$CALLS")"
done
! grep -qiE '^curl .*(-u |--user|-n |--netrc|authorization|token)' "$CALLS" && ok "no credentials sent to the raw host" || bad "credentials in curl call"
mi="$(grep -n 'manifest inspect' "$CALLS" | tail -n1 | cut -d: -f1)"; c="$(line_of 'curl ')"; p="$(line_of 'pull args')"
[[ -n "$mi" && -n "$c" && -n "$p" ]] && (( mi < c && c < p )) && ok "order: image checks, server file check, pull" || bad "wrong order: manifest $mi curl $c pull $p"
cands_gone
[[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "file contents not logged" || bad "file text printed"
no_edge; no_pending; others_same; no_unexpected
! grep -q '^docker compose config' "$CALLS" && ok "no file differs: no check run" || bad "a check ran"
[[ "$OUT" != *"installed"* ]] && ok "no file differs: nothing installed" || bad "installed: $OUT"
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "the SHA's files are recorded as on the server" || bad "files-sha not written"
! grep -q '/opt/lfh/prod' "$SCRIPT" && ok "the script never names the production folder" || bad "the script names /opt/lfh/prod"

# --- ADR 0049: changed server files are checked, installed in place, and put back on failure ---
change_raw() {   # $1 = file under the SHA (compose.yaml, compose.staging.yaml, caddy/Caddyfile), $2 = a line to add
  printf '# %s\n' "$2" >> "$FAKE_RAW_DIR/$NEW/$1"
}

setup "ADR 0049: compose.yaml differs and is valid: checked on the downloaded copies, installed in place, old kept, then deployed"
change_raw compose.yaml "newer synthetic compose.yaml"; deploy
rc_is 0; tag_is "$NEW"; no_secret; no_marker; no_pending; others_same; no_edge; no_unexpected; cands_gone
file_is "$LFH_STAGING_DIR/compose.yaml" "$FAKE_RAW_DIR/$NEW/compose.yaml" "the file at the new SHA"
same_inode "$LFH_STAGING_DIR/compose.yaml"
file_is "$LFH_STAGING_DIR/compose.staging.yaml" "$CASE/before.compose.staging.yaml" "its old bytes (it did not differ)"
file_is "$LFH_DEPLOY_STATE_DIR/files/previous/compose.yaml" "$CASE/before.compose.yaml" "the server's old copy, kept after the good run"
[[ ! -e "$LFH_DEPLOY_STATE_DIR/files/previous/compose.staging.yaml" ]] && ok "only the replaced file is kept" || bad "an unchanged file was kept"
old_s="$(sha256sum < "$CASE/before.compose.yaml" | cut -c1-64)"; new_s="$(sha256sum < "$FAKE_RAW_DIR/$NEW/compose.yaml" | cut -c1-64)"
[[ "$OUT" == *"$NEW: installed $LFH_STAGING_DIR/compose.yaml (sha256 $old_s -> $new_s)"* ]] && ok "one line with both sums" || bad "no install line: $OUT"
[[ "$(grep -c 'installed ' <<<"$OUT")" == 1 ]] && ok "one line per installed file" || bad "install lines: $OUT"
[[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "file contents not logged" || bad "file text printed"
grep -qx "docker compose config project=$LFH_STAGING_DIR files=$LFH_DEPLOY_STATE_DIR/.new.[^ ]*/compose.yaml $LFH_DEPLOY_STATE_DIR/.new.[^ ]*/compose.staging.yaml tail=config -q live=$old_s" "$CALLS" \
  && ok "checked: both downloaded copies, with the staging folder (its .env), before the install" || bad "config check not as expected: $(grep 'compose config' "$CALLS")"
k="$(line_of 'compose config')"; p="$(line_of 'pull args')"
[[ -n "$k" && -n "$p" ]] && (( k < p )) && ok "order: check and install before the pull" || bad "wrong order: config $k pull $p"
grep -qx "up-files envtag=$NEW compose=$new_s" "$CALLS" && ok "the new SHA started with the new compose.yaml" || bad "up not with the new file: $(grep up-files "$CALLS")"
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "files-sha written" || bad "files-sha not written"

setup "ADR 0049: Caddyfile differs and is valid: caddy validate in the edge, edge checked before, installed in place, reloaded, checked after"
change_raw caddy/Caddyfile "newer synthetic Caddyfile"; deploy
rc_is 0; tag_is "$NEW"; no_secret; no_marker; no_pending; others_same; no_unexpected; cands_gone
file_is "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile" "the file at the new SHA"
same_inode "$LFH_EDGE_DIR/Caddyfile"
loaded_is "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile" "the new Caddyfile"; reloads_are 1
file_is "$LFH_DEPLOY_STATE_DIR/files/previous/Caddyfile" "$CASE/before.Caddyfile" "the server's old copy, kept"
old_c="$(sha256sum < "$CASE/before.Caddyfile" | cut -c1-64)"; new_c="$(sha256sum < "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile" | cut -c1-64)"
[[ "$OUT" == *"$NEW: installed $LFH_EDGE_DIR/Caddyfile (sha256 $old_c -> $new_c)"* ]] && ok "one line with both sums" || bad "no install line: $OUT"
[[ "$OUT" == *"$NEW: the edge reloaded the new Caddyfile and answers"* ]] && ok "says the edge answers" || bad "no edge line: $OUT"
grep -qx "docker compose edge-run --rm --no-deps -T --name lfh-edge-validate-${NEW:0:12} -v $LFH_DEPLOY_STATE_DIR/.new.[^ ]*/Caddyfile:/etc/caddy/Caddyfile.candidate:ro caddy caddy validate --config /etc/caddy/Caddyfile.candidate --adapter caddyfile" "$CALLS" \
  && ok "caddy validate in the edge folder (its image, .env, mounts), on the downloaded copy beside the live one" || bad "validate not as expected: $(grep edge-run "$CALLS")"
grep -q "^edge-validate .* live=$old_c$" "$CALLS" && ok "validated before the install" || bad "validated after the install"
if (( MODES )); then
  grep -q '^edge-validate .* mode=644 ' "$CALLS" && ok "candidate readable by the edge's root without capabilities (644)" || bad "candidate mode: $(grep edge-validate "$CALLS")"
fi
grep -qx "docker compose edge-exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile live=$new_c" "$CALLS" \
  && ok "caddy reload in the running edge (no restart), after the install" || bad "reload not as expected: $(grep edge-exec "$CALLS")"
for h in "$STG_HOST" "$PROD_HOST" "$WWW_HOST"; do
  [[ "$(grep -c "^curl .*--resolve $h:443:127.0.0.1 https://$h/$" "$CALLS")" == 2 ]] && ok "edge asked for $h on this server, before and after" || bad "checks of $h: $(grep -- '--resolve' "$CALLS")"
done
v="$(line_of 'edge-run')"; p="$(line_of 'pull args')"; x="$(line_of 'compose exec -T postgres')"; m="$(line_of 'compose run')"
b="$(line_of '--resolve')"; r="$(line_of 'edge-exec')"; u="$(line_of "compose up envtag=$NEW")"
[[ -n "$v" && -n "$p" && -n "$x" && -n "$m" && -n "$b" && -n "$r" && -n "$u" ]] && (( v < p && p < x && x < m && m < b && b < r && r < u )) \
  && ok "order: validate, then pull, dump and migrate, then edge check, install and reload, then the switch" || bad "wrong order: validate $v pull $p dump $x migrate $m check $b reload $r up $u"
! grep -q '^docker compose config' "$CALLS" && ok "staging files unchanged: no compose check" || bad "compose check ran"

setup "ADR 0049: both compose files and the Caddyfile differ: all three installed, one line each"
change_raw compose.yaml "c1"; change_raw compose.staging.yaml "c2"; change_raw caddy/Caddyfile "c3"; deploy
rc_is 0; tag_is "$NEW"; others_same; no_pending
[[ "$(grep -c 'installed ' <<<"$OUT")" == 3 ]] && ok "three install lines" || bad "install lines: $OUT"
for f in compose.yaml compose.staging.yaml Caddyfile; do
  [[ -f "$LFH_DEPLOY_STATE_DIR/files/previous/$f" ]] && ok "old $f kept" || bad "old $f not kept"
done

invalid_refused() {   # $1 = the expected line
  rc_is 1; env_unchanged; not_failed; no_marker; no_pending; no_secret; others_same; cands_gone
  [[ "$OUT" == "$1" ]] && ok "one line naming the file" || bad "unexpected output: $OUT"
  local f changed=""
  for f in "$LFH_STAGING_DIR/compose.yaml" "$LFH_STAGING_DIR/compose.staging.yaml" "$LFH_EDGE_DIR/Caddyfile"; do
    cmp -s "$f" "$CASE/before.${f##*/}" || changed="$changed ${f##*/}"
  done
  [[ -z "$changed" ]] && ok "no file installed" || bad "changed:$changed"
  ! grep -qE '^docker compose (pull|db-up|exec|run|up)' "$CALLS" && ok "nothing pulled, dumped, migrated or started" || bad "deploy steps ran: $(cat "$CALLS")"
  ! grep -q '^docker compose edge-exec' "$CALLS" && ok "no edge reload" || bad "edge reloaded"
  [[ ! -e "$LFH_DEPLOY_STATE_DIR/previous-tag" && ! -e "$LFH_DEPLOY_STATE_DIR/files-sha" ]] && ok "no state written" || bad "state written"
}
refused_line() { printf '%s' "$NEW: $1; nothing installed, staging stays on $OLD. Not recorded as failed: the next run tries again"; }

setup "ADR 0049: compose.staging.yaml at the SHA fails docker compose config: nothing installed (not the valid Caddyfile either), not recorded"
change_raw compose.staging.yaml "INVALID-COMPOSE"; change_raw caddy/Caddyfile "a valid change"; deploy
invalid_refused "$(refused_line "compose.staging.yaml did not pass the check (docker compose config)")"
# A later run with a fixed file at the SHA installs it and deploys.
printf 'name: lfh\n# fixed\n' > "$FAKE_RAW_DIR/$NEW/compose.staging.yaml"; : > "$CALLS"; deploy
rc_is 0; tag_is "$NEW"
file_is "$LFH_STAGING_DIR/compose.staging.yaml" "$FAKE_RAW_DIR/$NEW/compose.staging.yaml" "the fixed file"

setup "ADR 0049: both compose files differ and the check fails: the line names both"
change_raw compose.yaml "INVALID-COMPOSE"; change_raw compose.staging.yaml "x"; deploy
invalid_refused "$(refused_line "compose.yaml and compose.staging.yaml did not pass the check (docker compose config)")"

setup "ADR 0049: Caddyfile at the SHA fails caddy validate: nothing installed (not the valid compose.yaml either), not recorded"
change_raw compose.yaml "a valid change"; change_raw caddy/Caddyfile "INVALID-CADDY"; deploy
invalid_refused "$(refused_line "Caddyfile did not pass the check (caddy validate, exit 1)")"
[[ "$(grep -c "^docker rm -- lfh-edge-validate-${NEW:0:12}$" "$CALLS")" == 2 ]] && ok "validate container cleared before and removed after" || bad "removals: $(grep '^docker rm' "$CALLS")"

setup "ADR 0049: the edge does not answer before a Caddyfile change: Caddyfile not installed, staging not switched, not recorded (a server problem)"
change_raw caddy/Caddyfile "a valid change"; export FAKE_EDGE_DOWN=1; deploy
rc_is 1; env_unchanged; not_failed; no_marker; no_pending; no_secret; others_same; no_app_up; cands_gone
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes (not installed)"
reloads_are 0
[[ "$OUT" == *"$NEW: Caddyfile not installed: the edge does not answer as expected before the change ($STG_HOST 000, expected 401, $PROD_HOST 000, expected 200, $WWW_HOST 000, expected 301). Not recorded as failed: the next run tries again"* ]] \
  && ok "one line naming the file and what the edge answered" || bad "unexpected output: $OUT"
[[ "$OUT" != *"rollback"* ]] && ok "nothing to roll back" || bad "rollback ran: $OUT"

setup "ADR 0049: Caddyfile missing on the server: not created, nothing installed, not recorded"
rm -f -- "${LFH_EDGE_DIR:?}/Caddyfile"; others > "$CASE/others.before"; deploy
rc_is 1; env_unchanged; not_failed; no_marker; no_pending
[[ ! -e "$LFH_EDGE_DIR/Caddyfile" ]] && ok "not created" || bad "Caddyfile created"
[[ "$OUT" == "$(refused_line "Caddyfile missing on the server (infra/README.md 6.5)")" ]] && ok "one line naming the file" || bad "unexpected output: $OUT"

setup "ADR 0049: compose.staging.yaml missing on the server: refuse"
rm -f -- "${LFH_STAGING_DIR:?}/compose.staging.yaml"; deploy
rc_is 1; env_unchanged; not_failed; no_compose
[[ "$OUT" == "$(refused_line "compose.staging.yaml missing on the server (infra/README.md 6.5)")" ]] && ok "one line naming the file" || bad "unexpected output: $OUT"

if (( MODES )) && [[ "$(id -u)" != 0 ]]; then
  setup "ADR 0049: a changed file the update may not write: nothing installed, not recorded"
  change_raw compose.yaml "x"; chmod 444 "$LFH_STAGING_DIR/compose.yaml"; deploy
  rc_is 1; env_unchanged; not_failed; no_pending
  [[ "$OUT" == "$(refused_line "compose.yaml cannot be written in place by $(id -un) (infra/README.md 6.5)")" ]] && ok "one line naming the file" || bad "unexpected output: $OUT"
  ! grep -q '^docker compose' "$CALLS" && ok "no check or deploy step ran" || bad "compose called"
else
  printf 'write-permission test skipped: this filesystem keeps no Unix modes (CI runs it)\n'
fi

setup "ADR 0049: the edge refuses the new Caddyfile on reload (after validate passed and the edge answered): old file back and reloaded, SHA recorded, not switched"
change_raw caddy/Caddyfile "RELOAD-REFUSED"; deploy
rc_is 1; env_unchanged; is_failed; no_marker; no_pending; no_secret; others_same; no_app_up
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes again"
same_inode "$LFH_EDGE_DIR/Caddyfile"; loaded_is "$CASE/before.Caddyfile" "the old Caddyfile"; reloads_are 2
[[ "$OUT" == *"$NEW: the edge refused the new Caddyfile on reload (exit 1); it keeps running the old one"* ]] && ok "says the reload failed" || bad "no reload line: $OUT"
[[ "$OUT" == *"rollback: putting back the server files kept before the install (Caddyfile)"* && "$OUT" == *"rollback: the edge runs the old Caddyfile and answers"* ]] \
  && ok "puts the old file back and checks the edge" || bad "no rollback lines: $OUT"
[[ ! -e "$LFH_DEPLOY_STATE_DIR/files/previous" ]] && ok "no kept copies after a failed run" || bad "previous written"
printf '%s\n' "$OLD" > "$LFH_DEPLOY_STATE_DIR/files-sha"; : > "$CALLS"; deploy
rc_is 0; env_unchanged
[[ "$OUT" == "latest main $NEW failed before; staging stays on $OLD" ]] && reloads_are 2 && ok "not tried again: the production edge is not reloaded every run" || bad "retried: $OUT"

setup "ADR 0049: the edge stops answering after the reload: old Caddyfile back and reloaded, SHA recorded"
change_raw caddy/Caddyfile "BREAKS-EDGE"; deploy
rc_is 1; env_unchanged; is_failed; no_marker; no_pending; others_same; no_app_up
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes again"
same_inode "$LFH_EDGE_DIR/Caddyfile"; loaded_is "$CASE/before.Caddyfile" "the old Caddyfile"; reloads_are 2
[[ "$OUT" == *"$NEW: the edge does not answer as expected after the reload ($STG_HOST 502, expected 401, $PROD_HOST 502, expected 200, $WWW_HOST 502, expected 301)"* ]] && ok "names the host and status" || bad "no line: $OUT"

setup "ADR 0049: the new SHA is unhealthy after files were installed: compose file and Caddyfile back, edge reloaded, old images, SHA recorded"
stg_old="$(sha256sum < "$LFH_STAGING_DIR/compose.yaml" | cut -c1-64)"
change_raw compose.yaml "c1"; change_raw caddy/Caddyfile "c3"; export FAKE_BAD_TAG="$NEW"; deploy
rc_is 1; tag_is "$OLD"; is_failed; no_marker; no_pending; others_same; no_secret
for f in "$LFH_STAGING_DIR/compose.yaml" "$LFH_EDGE_DIR/Caddyfile"; do
  file_is "$f" "$CASE/before.${f##*/}" "its old bytes again"; same_inode "$f"
done
loaded_is "$CASE/before.Caddyfile" "the old Caddyfile"; reloads_are 2
grep -qx "up-files envtag=$OLD compose=$stg_old" "$CALLS" && ok "the old images started with the old compose.yaml" || bad "rollback up: $(grep up-files "$CALLS")"
[[ "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "rollback checked healthy" || bad "no rollback health line: $OUT"
[[ ! -e "$LFH_DEPLOY_STATE_DIR/files-sha" && ! -e "$LFH_DEPLOY_STATE_DIR/files/previous" ]] && ok "files-sha and kept copies not written" || bad "written after a failed run"

setup "ADR 0049: pull fails after compose.yaml was installed: file back, staging brought back in line, not recorded"
stg_old="$(sha256sum < "$LFH_STAGING_DIR/compose.yaml" | cut -c1-64)"
change_raw compose.yaml "c1"; export FAKE_PULL_RC=1; deploy
rc_is 1; tag_is "$OLD"; not_failed; no_marker; no_pending; no_secret
file_is "$LFH_STAGING_DIR/compose.yaml" "$CASE/before.compose.yaml" "its old bytes again"
grep -qx "up-files envtag=$OLD compose=$stg_old" "$CALLS" && ok "staging started again on the old file" || bad "no up with the old file: $(grep up-files "$CALLS")"
[[ "$OUT" == *"stopped by an error: rolling back; $NEW is not recorded as failed"* ]] && ok "says not recorded" || bad "no line: $OUT"

setup "ADR 0049: migrate fails after compose.yaml was installed: file back, SHA recorded once"
change_raw compose.yaml "c1"; export FAKE_MIGRATE_RC=1; deploy
rc_is 1; tag_is "$OLD"; is_failed; no_marker; no_pending
[[ "$(grep -c "^$NEW$" "$LFH_DEPLOY_STATE_DIR/failed-shas")" == 1 ]] && ok "recorded once" || bad "recorded $(grep -c "^$NEW$" "$LFH_DEPLOY_STATE_DIR/failed-shas") times"
file_is "$LFH_STAGING_DIR/compose.yaml" "$CASE/before.compose.yaml" "its old bytes again"

setup "ADR 0049: stop signal mid-switch after files were installed: files back, old images, not recorded"
change_raw compose.yaml "c1"; change_raw caddy/Caddyfile "c3"; export FAKE_UP_SLEEP_TAG="$NEW"
set +e
bash "$SCRIPT" > "$CASE/out" 2>&1 & runpid=$!
for _ in $(seq 1 100); do [[ -e "$CASE/up-started" ]] && break; sleep 0.1; done
kill -TERM "$runpid"; wait "$runpid"; RC=$?
set -e
OUT="$(cat "$CASE/out")"
[[ "$RC" != 0 ]] && ok "exit non-zero ($RC)" || bad "exit 0 after a stop"
tag_is "$OLD"; not_failed; no_marker; no_pending
file_is "$LFH_STAGING_DIR/compose.yaml" "$CASE/before.compose.yaml" "its old bytes again"
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes again"
loaded_is "$CASE/before.Caddyfile" "the old Caddyfile"

setup "ADR 0049: the old Caddyfile cannot be reloaded in the rollback: marker written, old files kept for the owner, later runs refuse"
change_raw caddy/Caddyfile "BREAKS-EDGE"; export FAKE_RELOAD_FAIL_ON=2; deploy
rc_is 1; is_failed
grep -qx "$NEW $OLD" "$LFH_DEPLOY_STATE_DIR/rollback-failed" 2>/dev/null && ok "marker holds the two SHAs" || bad "marker missing or wrong"
[[ "$OUT" == *"rollback: the edge did not reload the old Caddyfile (exit 1); staging needs a look"* ]] && ok "logs the failed rollback" || bad "no line: $OUT"
file_is "$LFH_DEPLOY_STATE_DIR/files/pending/Caddyfile" "$CASE/before.Caddyfile" "the old copy, kept for the owner"
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes again (written before the reload)"
: > "$CALLS"; deploy
rc_is 1; no_docker
[[ "$OUT" == *"failed earlier; fix staging by hand"* ]] && ok "next run refuses" || bad "unexpected output: $OUT"

setup "ADR 0049: a run was killed while files were installed (pending copies left): later runs refuse until they are removed"
mkdir -p "$LFH_DEPLOY_STATE_DIR/files/pending"; deploy
rc_is 1; env_unchanged; no_docker
[[ "$OUT" == "error: an earlier run stopped while server files were installed; check staging and the edge (the old files are in $LFH_DEPLOY_STATE_DIR/files/pending), then remove $LFH_DEPLOY_STATE_DIR/files/pending" ]] \
  && ok "says what to check and what to remove" || bad "unexpected output: $OUT"
[[ ! -e "$LFH_DEPLOY_STATE_DIR/files/pending/.good-run" ]] && ok "no good-run marker (not a good run)" || bad "good-run marker present"
! grep -q '^git' "$CALLS" && ok "stops before looking for a new version" || bad "git called"

# ADR 0049 Decision 8: the first run of the new script installs the files of the SHA staging runs already.
same_sha() { export FAKE_SHA="$OLD"; mkdir -p "$FAKE_RAW_DIR/$OLD"; cp -r "$FAKE_RAW_DIR/$NEW/." "$FAKE_RAW_DIR/$OLD/"; }

setup "ADR 0049: staging runs the latest SHA, files not yet confirmed, none differs: recorded, no deploy, quiet"
same_sha; deploy
rc_is 0; quiet; env_unchanged; no_compose; no_edge
grep -qx "$OLD" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "files-sha written" || bad "files-sha not written"
: > "$CALLS"; deploy
rc_is 0; quiet; no_docker
! grep -q '^curl' "$CALLS" && ok "next run reads nothing" || bad "next run downloaded again"

setup "ADR 0049: staging runs the latest SHA and its Caddyfile differs (the PR #47 case): installed and reloaded, no deploy"
same_sha; printf '# newer\n' >> "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile"; deploy
rc_is 0; env_unchanged; not_failed; no_pending; no_pull; no_app_up; others_same
file_is "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile" "the file at the SHA"
loaded_is "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile" "the new Caddyfile"
[[ "$OUT" == *"$OLD: server files installed; staging already runs $OLD" ]] && ok "says so" || bad "unexpected output: $OUT"
grep -qx "$OLD" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "files-sha written" || bad "files-sha not written"
file_is "$LFH_DEPLOY_STATE_DIR/files/previous/Caddyfile" "$CASE/before.Caddyfile" "the server's old copy, kept"

setup "ADR 0049: staging runs the latest SHA and its compose.yaml differs: installed, then the same SHA started again to apply it"
same_sha; printf '# newer\n' >> "$FAKE_RAW_DIR/$OLD/compose.yaml"; deploy
rc_is 0; tag_is "$OLD"; not_failed; no_pending
new_o="$(sha256sum < "$FAKE_RAW_DIR/$OLD/compose.yaml" | cut -c1-64)"
grep -qx "up-files envtag=$OLD compose=$new_o" "$CALLS" && ok "started with the new compose.yaml" || bad "no up with the new file: $(grep up-files "$CALLS")"
[[ "$OUT" == *"$OLD: healthy, staging updated"* ]] && ok "healthy" || bad "unexpected output: $OUT"

setup "ADR 0049: pull fails while a Caddyfile change waits: the edge is never touched, kept copies removed, not recorded"
change_raw caddy/Caddyfile "a valid change"; export FAKE_PULL_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_marker; no_pending; no_secret; others_same
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes (never installed)"
reloads_are 0
! grep -q -- '--resolve' "$CALLS" && ok "the edge was not even asked" || bad "edge checked: $(grep -- '--resolve' "$CALLS")"
[[ "$OUT" != *"rollback"* ]] && ok "nothing to roll back" || bad "rollback ran: $OUT"

for fault in "FAKE_DB_UP_RC=1" "FAKE_DUMP_RC=1" "FAKE_MIGRATE_RC=124"; do
  setup "ADR 0049: server fault ($fault) while a Caddyfile change waits: the edge is never touched, not recorded"
  change_raw caddy/Caddyfile "a valid change"; export "${fault?}"; deploy
  rc_is 1; env_unchanged; not_failed; no_marker; no_pending
  file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes (never installed)"
  reloads_are 0
done

setup "ADR 0049: migrate fails while a Caddyfile change waits: SHA recorded, the edge never touched"
change_raw caddy/Caddyfile "a valid change"; export FAKE_MIGRATE_RC=1; deploy
rc_is 1; env_unchanged; is_failed; no_marker; no_pending
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes (never installed)"
reloads_are 0

setup "ADR 0049: stop signal before the first install (during the dump, only the Caddyfile changed): no false pending alarm, nothing touched"
change_raw caddy/Caddyfile "a valid change"; export FAKE_DUMP_SLEEP=1
set +e
bash "$SCRIPT" > "$CASE/out" 2>&1 & runpid=$!
for _ in $(seq 1 100); do [[ -e "$CASE/dump-started" ]] && break; sleep 0.1; done
kill -TERM "$runpid"; wait "$runpid"; RC=$?
set -e
OUT="$(cat "$CASE/out")"
[[ -e "$CASE/dump-started" ]] && ok "signal sent during the dump" || bad "dump never started"
[[ "$RC" != 0 ]] && ok "exit non-zero ($RC)" || bad "exit 0 after a stop"
env_unchanged; not_failed; no_marker; no_pending
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes"
reloads_are 0
unset FAKE_DUMP_SLEEP; : > "$CALLS"; deploy
rc_is 0; tag_is "$NEW"
file_is "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile" "the new file on the next run"

setup "ADR 0049: a compose file cannot be put back in the rollback: the Caddyfile is still put back and reloaded, staging not started on mixed files, marker written"
change_raw compose.yaml "c1"; change_raw caddy/Caddyfile "c3"; export FAKE_BAD_TAG="$NEW" FAKE_HIDE_KEPT_COMPOSE=1; deploy
rc_is 1; is_failed
grep -qx "$NEW $OLD" "$LFH_DEPLOY_STATE_DIR/rollback-failed" 2>/dev/null && ok "marker holds the two SHAs" || bad "marker missing or wrong"
[[ "$OUT" == *"rollback: could not put back compose.yaml; staging needs a look"* ]] && ok "names the file it could not put back" || bad "no line: $OUT"
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes again"
loaded_is "$CASE/before.Caddyfile" "the old Caddyfile"; reloads_are 2
[[ "$OUT" == *"rollback: the edge runs the old Caddyfile and answers"* ]] && ok "edge checked after the put-back" || bad "no edge line: $OUT"
! grep -q "^docker compose up envtag=$OLD" "$CALLS" && ok "staging not started on a mix of old and new files" || bad "compose up ran"

setup "ADR 0049: newest main failed before, but the running SHA's files are owed: the catch-up still runs for the running SHA"
same_sha; export FAKE_SHA="$NEW"; printf '# newer\n' >> "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile"
printf '%s\n' "$NEW" > "$LFH_DEPLOY_STATE_DIR/failed-shas"; deploy
rc_is 0; env_unchanged; no_pending
[[ "$OUT" == "latest main $NEW failed before; staging stays on $OLD"* && "$OUT" == *"$OLD: server files installed; staging already runs $OLD" ]] \
  && ok "says the newest failed, then installs the running SHA's files" || bad "unexpected output: $OUT"
file_is "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile" "the running SHA's file"
grep -q "^curl .*$LFH_RAW_BASE/$OLD/infra/caddy/Caddyfile$" "$CALLS" && ! grep -q "^curl .*$LFH_RAW_BASE/$NEW/" "$CALLS" \
  && ok "files read at the running SHA, never at the failed one" || bad "curl: $(grep '^curl' "$CALLS")"
grep -qx "$OLD" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "files-sha written for the running SHA" || bad "files-sha not written"
: > "$CALLS"; deploy
rc_is 0; no_docker
[[ "$OUT" == "latest main $NEW failed before; staging stays on $OLD" ]] && ok "next run: one line, nothing else" || bad "unexpected output: $OUT"

setup "ADR 0049: newest main and the running SHA's catch-up both failed: one line, nothing tried"
same_sha; export FAKE_SHA="$NEW"; printf '%s\n%s\n' "$NEW" "$OLD" > "$LFH_DEPLOY_STATE_DIR/failed-shas"; deploy
rc_is 0; env_unchanged; no_docker
[[ "$OUT" == "latest main $NEW failed before; staging stays on $OLD" ]] && ok "one line" || bad "unexpected output: $OUT"

setup "ADR 0049: a catch-up redeploy of the running SHA keeps previous-tag as the tag that ran before"
same_sha; printf '# newer\n' >> "$FAKE_RAW_DIR/$OLD/compose.yaml"
printf '%s\n' 3333333333333333333333333333333333333333 > "$LFH_DEPLOY_STATE_DIR/previous-tag"; deploy
rc_is 0; tag_is "$OLD"
grep -qx 3333333333333333333333333333333333333333 "$LFH_DEPLOY_STATE_DIR/previous-tag" && ok "previous-tag kept" || bad "previous-tag is $(cat "$LFH_DEPLOY_STATE_DIR/previous-tag")"

setup "ADR 0049: a good run whose kept copies cannot be moved to previous/: pending/ kept with the old copies, the next run refuses"
change_raw compose.yaml "c1"; export FAKE_MV_PENDING_FAIL=1; deploy
rc_is 0; tag_is "$NEW"; not_failed; no_marker
[[ "$OUT" == *"could not move the kept copies from $LFH_DEPLOY_STATE_DIR/files/pending to $LFH_DEPLOY_STATE_DIR/files/previous"* ]] && ok "says the move failed" || bad "no line: $OUT"
file_is "$LFH_DEPLOY_STATE_DIR/files/pending/compose.yaml" "$CASE/before.compose.yaml" "the old copy, not removed by the exit trap"
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/files/pending/.good-run" 2>/dev/null && ok "pending/ says it holds the old copies of the good run $NEW" || bad "no good-run marker in pending/"
unset FAKE_MV_PENDING_FAIL; : > "$CALLS"; deploy
rc_is 1; no_docker
[[ "$OUT" == "error: the kept copies of the good run $NEW could not be moved to $LFH_DEPLOY_STATE_DIR/files/previous; staging is fine: move them (infra/README.md 6.4)" ]] \
  && ok "next run refuses and says the files were installed and checked" || bad "unexpected output: $OUT"
# The owner's fix (infra/README.md): move pending/ to previous/. The next run then deploys a newer SHA.
"$REAL_MV" -- "$LFH_DEPLOY_STATE_DIR/files/pending" "$LFH_DEPLOY_STATE_DIR/files/previous"
NEWER=3333333333333333333333333333333333333333; mkdir -p "$FAKE_RAW_DIR/$NEWER"; cp -r "$FAKE_RAW_DIR/$NEW/." "$FAKE_RAW_DIR/$NEWER/"
printf '# c2\n' >> "$FAKE_RAW_DIR/$NEWER/compose.yaml"; export FAKE_SHA="$NEWER"; : > "$CALLS"; deploy
rc_is 0; tag_is "$NEWER"; no_pending
file_is "$LFH_STAGING_DIR/compose.yaml" "$FAKE_RAW_DIR/$NEWER/compose.yaml" "the file at the newer SHA"
file_is "$LFH_DEPLOY_STATE_DIR/files/previous/compose.yaml" "$FAKE_RAW_DIR/$NEW/compose.yaml" "the copy from before this run"

# --- ADR 0075: once the real site is open (or PROD_SITE is in doubt), the edge Caddyfile is left alone ---
edge_env() {   # the edge .env, with $1 as its PROD_SITE part (printf text; may be empty)
  printf "ACME_EMAIL=ops@example.invalid\nSTAGING_PASS_HASH=%s\n$1" "$SECRET" > "$LFH_EDGE_DIR/.env"
  others > "$CASE/others.before"
}
sum_of() { sha256sum < "$1" | cut -c1-64; }
# The one line for a Caddyfile that differs: $1 = the SHA, $2 = why.
left_line() {
  printf '%s' "$1: $LFH_EDGE_DIR/Caddyfile left alone ($2); this version's differs and needs a planned release (infra/README.md section 5): sha256 $(sum_of "$CASE/before.Caddyfile") on the server, $(sum_of "$FAKE_RAW_DIR/$1/caddy/Caddyfile") in this version"
}
OPEN="the real site is open"; DOUBT="PROD_SITE could not be read for certain"
says_left_once() { [[ "$(grep -cxF -- "$(left_line "$1" "$2")" <<<"$OUT")" == 1 && "$(grep -c 'left alone' <<<"$OUT")" == 1 ]] && ok "one line: left alone ($2), both sums" || bad "no single line: $OUT"; }
edge_untouched() {
  file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes"; same_inode "$LFH_EDGE_DIR/Caddyfile"
  reloads_are 0; no_edge
  ! grep -q -- '--resolve' "$CALLS" && ok "the edge was not asked" || bad "edge asked"
}
# A good deploy that left the edge alone. No .env value or file text in the log, nothing else changed.
left_alone_deployed() { rc_is 0; tag_is "$NEW"; edge_untouched; no_pending; no_marker; not_failed; no_secret; others_same; cands_gone; }

setup "ADR 0075: real site open, Caddyfile differs: staging deploys, the edge is untouched, one line; the next run is silent"
edge_env 'PROD_SITE=site\n'; change_raw caddy/Caddyfile "newer"; deploy
left_alone_deployed; says_left_once "$NEW" "$OPEN"
[[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "file contents not logged" || bad "file text printed"
[[ ! -e "$LFH_DEPLOY_STATE_DIR/files/previous" ]] && ok "no copy kept" || bad "a copy was kept"
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "the SHA is recorded (no endless catch-up)" || bad "files-sha not written"
: > "$CALLS"; deploy
rc_is 0; quiet; no_docker

setup "ADR 0075: real site open, same Caddyfile: no extra line"
edge_env 'PROD_SITE=site\n'; deploy
left_alone_deployed
[[ "$OUT" != *Caddyfile* ]] && ok "the log does not name the Caddyfile" || bad "extra line: $OUT"

setup "ADR 0075: real site open, compose.yaml and Caddyfile differ: compose.yaml installed, the edge untouched"
edge_env 'PROD_SITE=site\n'; change_raw compose.yaml "c1"; change_raw caddy/Caddyfile "c3"; deploy
left_alone_deployed; says_left_once "$NEW" "$OPEN"
file_is "$LFH_STAGING_DIR/compose.yaml" "$FAKE_RAW_DIR/$NEW/compose.yaml" "the file at the new SHA"
[[ "$(ls "$LFH_DEPLOY_STATE_DIR/files/previous")" == compose.yaml ]] && ok "only compose.yaml kept" || bad "kept: $(ls "$LFH_DEPLOY_STATE_DIR/files/previous")"

setup "ADR 0075: real site open, catch-up with only the Caddyfile different: one line, recorded, no deploy; the next run is silent"
edge_env 'PROD_SITE=site\n'; same_sha; printf '# newer\n' >> "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile"; deploy
rc_is 0; env_unchanged; no_compose; edge_untouched; no_pending; others_same
[[ "$OUT" == "$(left_line "$OLD" "$OPEN")" ]] && ok "only the one line" || bad "unexpected output: $OUT"
: > "$CALLS"; deploy
rc_is 0; quiet; no_docker

setup "ADR 0075: real site open, catch-up with compose.yaml and the Caddyfile different: compose.yaml applied, the edge untouched"
edge_env 'PROD_SITE=site\n'; same_sha; printf '# newer\n' | tee -a "$FAKE_RAW_DIR/$OLD/compose.yaml" >> "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile"; deploy
rc_is 0; tag_is "$OLD"; edge_untouched; no_pending; others_same; says_left_once "$OLD" "$OPEN"
file_is "$LFH_STAGING_DIR/compose.yaml" "$FAKE_RAW_DIR/$OLD/compose.yaml" "the file at the SHA"

setup "ADR 0075: real site open, an invalid Caddyfile at the SHA: not checked, staging deploys"
edge_env 'PROD_SITE=site\n'; change_raw caddy/Caddyfile "INVALID-CADDY"; deploy
left_alone_deployed; says_left_once "$NEW" "$OPEN"

could_not_compare() {
  [[ "$(grep -c 'left alone' <<<"$OUT")" == 1 && "$OUT" == *"$NEW: $LFH_EDGE_DIR/Caddyfile left alone ($OPEN); it could not be compared with this version's"* ]] \
    && ok "one line: could not be compared" || bad "no line: $OUT"
}
setup "ADR 0075: real site open, the Caddyfile does not download: staging deploys, one line"
edge_env 'PROD_SITE=site\n'; export FAKE_CURL_FAIL_FILES="Caddyfile"; deploy
left_alone_deployed; could_not_compare

setup "ADR 0075: real site open, the Caddyfile is missing on the server: staging deploys, one line, not created"
edge_env 'PROD_SITE=site\n'; rm -f -- "${LFH_EDGE_DIR:?}/Caddyfile"; deploy
rc_is 0; tag_is "$NEW"; no_edge; no_pending; no_secret; could_not_compare
[[ ! -e "$LFH_EDGE_DIR/Caddyfile" ]] && ok "not created" || bad "created"
[[ "$OUT" != *"No such file"* ]] && ok "no shell error in the log" || bad "shell error: $OUT"

if (( MODES )) && [[ "$(id -u)" != 0 ]]; then
  setup "ADR 0075: real site open, the Caddyfile is not writable: staging deploys"
  edge_env 'PROD_SITE=site\n'; change_raw caddy/Caddyfile "x"; chmod 444 "$LFH_EDGE_DIR/Caddyfile"; deploy
  rc_is 0; tag_is "$NEW"; no_edge; no_pending; says_left_once "$NEW" "$OPEN"
  setup "ADR 0075: the edge .env cannot be read: the edge is left alone, staging deploys"
  edge_env 'PROD_SITE=holding\n'; change_raw caddy/Caddyfile "x"; chmod 000 "$LFH_EDGE_DIR/.env"; deploy
  rc_is 0; tag_is "$NEW"; edge_untouched; no_pending; says_left_once "$NEW" "$DOUBT"
else
  printf 'not-writable and unreadable tests skipped: this filesystem keeps no Unix modes (CI runs them)\n'
fi

setup "ADR 0075: the edge .env is missing: the edge is left alone, staging deploys"
rm -f -- "${LFH_EDGE_DIR:?}/.env"; others > "$CASE/others.before"; change_raw caddy/Caddyfile "x"; deploy
left_alone_deployed; says_left_once "$NEW" "$DOUBT"

setup "ADR 0075: real site open, the new SHA is unhealthy: staging rolls back, the edge is never touched"
edge_env 'PROD_SITE=site\n'; change_raw compose.yaml "c1"; change_raw caddy/Caddyfile "c3"; export FAKE_BAD_TAG="$NEW"; deploy
rc_is 1; tag_is "$OLD"; is_failed; no_marker; no_pending; no_secret; others_same; edge_untouched
file_is "$LFH_STAGING_DIR/compose.yaml" "$CASE/before.compose.yaml" "its old bytes again"
[[ "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "rollback checked healthy" || bad "no rollback health line: $OUT"

# Anything but one clear line is a doubt: left alone. None of these values may reach the log.
for form in 'PROD_SITE=\n' 'PROD_SITE=""\n' 'PROD_SITE=Holding\n' 'PROD_SITE=holdings\n' 'PROD_SITE=zz-unknown\n' \
  'PROD_SITE=holding\nPROD_SITE=site\n' 'PROD_SITE=holding\nPROD_SITE=holding\n' 'export PROD_SITE=holding\n' ' PROD_SITE=holding\n' \
  'PROD_SITE =holding\n' 'PROD_SITE= holding\n' 'PROD_SITE=holding # note\n' 'PROD_SITE: site\n' 'PROD_SITE\n' \
  "PROD_SITE='holding\"\\\\n" 'PROD_SITE="holding\n' '\357\273\277PROD_SITE=site\n'; do
  setup "ADR 0075: doubtful line left alone: $form"
  edge_env "$form"; change_raw caddy/Caddyfile "x"; deploy
  left_alone_deployed; says_left_once "$NEW" "$DOUBT"
  [[ "$OUT" != *zz-unknown* ]] && ok "the value is not logged" || bad "value logged"
done
for form in 'PROD_SITE="site"\n' 'PROD_SITE=site\r\n'; do
  setup "ADR 0075: the real site is open: $form"
  edge_env "$form"; change_raw caddy/Caddyfile "x"; deploy
  left_alone_deployed; says_left_once "$NEW" "$OPEN"
done

# The holding page, in every form read for certain: installed as before.
for form in 'PROD_SITE=holding\n' 'PROD_SITE=holding' 'PROD_SITE="holding"\n' "PROD_SITE='holding'\\n" 'PROD_SITE=holding\r\n' \
  'PROD_SITE=holding  \n' '# PROD_SITE=site later\nPROD_SITE=holding\n' '# no PROD_SITE line\n'; do
  setup "ADR 0075: holding page on, the Caddyfile still installs itself: $form"
  edge_env "$form"; change_raw caddy/Caddyfile "x"; deploy
  rc_is 0; tag_is "$NEW"; no_pending; others_same; reloads_are 1
  file_is "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile" "the file at the new SHA"
  [[ "$OUT" != *"left alone"* ]] && ok "not left alone" || bad "left alone: $OUT"
done

# The switch turns to the real site during the run, after the file passed its check.
will_open() {   # $1 = when; the edge .env ends as PROD_SITE=site, by the test's own hand
  edge_env 'PROD_SITE=site\n'; sed -i 's/^PROD_SITE=.*/PROD_SITE=holding/' "$LFH_EDGE_DIR/.env"; export FAKE_OPEN_AT="$1"
}
skipped_edge() {
  file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes"; same_inode "$LFH_EDGE_DIR/Caddyfile"; reloads_are 0
  grep -q '^edge-validate' "$CALLS" && ok "it was checked at first (the page was still the holding page)" || bad "no validate"
  no_pending; no_marker; no_secret; others_same
}
for at in migrate ask; do
  setup "ADR 0075: the real site opens during the run ($at), only the Caddyfile differs: edge skipped, staging deploys, no pending copy"
  will_open "$at"; change_raw caddy/Caddyfile "x"; deploy
  rc_is 0; tag_is "$NEW"; skipped_edge; says_left_once "$NEW" "$OPEN"
  if [[ "$at" == migrate ]]; then
    ! grep -q -- '--resolve' "$CALLS" && ok "the edge was not even asked once the site is open" || bad "edge asked"
  fi
  [[ ! -e "$LFH_DEPLOY_STATE_DIR/files/previous" ]] && ok "no copy kept of a file that was not replaced" || bad "kept"
  : > "$CALLS"; deploy
  rc_is 0; quiet; no_docker
done

setup "ADR 0075: the real site opens while the edge does not answer: skipped, not a failed run"
will_open ask; export FAKE_EDGE_DOWN=1; change_raw caddy/Caddyfile "x"; deploy
rc_is 0; tag_is "$NEW"; skipped_edge; says_left_once "$NEW" "$OPEN"

setup "ADR 0075: the real site opens during the run, compose.yaml differs too: compose.yaml stays, only its old copy is kept"
will_open migrate; change_raw compose.yaml "c1"; change_raw caddy/Caddyfile "c3"; deploy
rc_is 0; tag_is "$NEW"; skipped_edge; says_left_once "$NEW" "$OPEN"
file_is "$LFH_STAGING_DIR/compose.yaml" "$FAKE_RAW_DIR/$NEW/compose.yaml" "the file at the new SHA"
[[ "$(ls "$LFH_DEPLOY_STATE_DIR/files/previous")" == compose.yaml ]] && ok "only compose.yaml kept" || bad "kept: $(ls "$LFH_DEPLOY_STATE_DIR/files/previous")"

for extra in "" compose.yaml; do
  setup "ADR 0075: the real site opens during the run, then the new SHA is unhealthy (also changed: ${extra:-nothing}): rolled back without the edge"
  will_open migrate; [[ -z "$extra" ]] || change_raw "$extra" "c1"; change_raw caddy/Caddyfile "c3"; export FAKE_BAD_TAG="$NEW"; deploy
  rc_is 1; tag_is "$OLD"; is_failed; skipped_edge
  file_is "$LFH_STAGING_DIR/compose.yaml" "$CASE/before.compose.yaml" "its old bytes"
  [[ "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "rollback checked healthy" || bad "no rollback health line: $OUT"
done

setup "ADR 0075: the real site opens during a catch-up with only the Caddyfile: skipped, recorded, nothing said to be installed"
will_open validate; same_sha; printf '# newer\n' >> "$FAKE_RAW_DIR/$OLD/caddy/Caddyfile"; deploy
rc_is 0; env_unchanged; no_pull; no_app_up; skipped_edge
[[ "$OUT" == "$(left_line "$OLD" "$OPEN")" ]] && ok "only the one line" || bad "unexpected output: $OUT"
grep -qx "$OLD" "$LFH_DEPLOY_STATE_DIR/files-sha" && ok "files-sha written" || bad "files-sha not written"

# The one exception (infra/README.md 6.4): the rollback restores the file the edge ran before.
setup "ADR 0075: the real site opens after this run installed the Caddyfile, then the new SHA is unhealthy: old file back, edge reloaded, old images"
will_open up; change_raw caddy/Caddyfile "c3"; export FAKE_BAD_TAG="$NEW"; deploy
rc_is 1; tag_is "$OLD"; is_failed; no_marker; no_pending; no_secret; others_same
grep -qx 'PROD_SITE=site' "$LFH_EDGE_DIR/.env" && ok "the site was opened during the run" || bad "the site was not opened"
[[ "$OUT" == *"$NEW: installed $LFH_EDGE_DIR/Caddyfile "* ]] && ok "the new file had been installed" || bad "not installed: $OUT"
file_is "$LFH_EDGE_DIR/Caddyfile" "$CASE/before.Caddyfile" "its old bytes again"; same_inode "$LFH_EDGE_DIR/Caddyfile"
loaded_is "$CASE/before.Caddyfile" "the old Caddyfile"; reloads_are 2
[[ "$OUT" == *"rollback: the edge runs the old Caddyfile and answers"* && "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "edge and old images checked" || bad "no rollback lines: $OUT"

setup "ADR 0075: back to the holding page: nothing for the same SHA, installed with the next new one"
edge_env 'PROD_SITE=site\n'; change_raw caddy/Caddyfile "x"; deploy
rc_is 0; edge_untouched
edge_env 'PROD_SITE=holding\n'; : > "$CALLS"; deploy
rc_is 0; quiet; edge_untouched
NEXT=4444444444444444444444444444444444444444; cp -r "$FAKE_RAW_DIR/$NEW" "$FAKE_RAW_DIR/$NEXT"; export FAKE_SHA="$NEXT"; deploy
rc_is 0; tag_is "$NEXT"; reloads_are 1; no_pending; others_same
file_is "$LFH_EDGE_DIR/Caddyfile" "$FAKE_RAW_DIR/$NEXT/caddy/Caddyfile" "the file at the next SHA"

# --- download and read failures: nothing changes, retried next run ---
setup "server file download fails: unit fails, not recorded, nothing pulled, retried next run"
export FAKE_CURL_RC=6; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret; cands_gone
[[ "$OUT" == "error: server file check for $NEW failed: could not download compose.yaml" ]] && ok "one short line, no curl output" || bad "unexpected output: $OUT"
: > "$CALLS"; unset FAKE_CURL_RC; deploy
rc_is 0; tag_is "$NEW"

setup "compose.staging.yaml not found at the SHA (HTTP error): unit fails, not recorded"
rm -f -- "${FAKE_RAW_DIR:?}/${NEW:?}/compose.staging.yaml"; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_secret
[[ "$OUT" == "error: server file check for $NEW failed: could not download compose.staging.yaml" ]] && ok "names the file" || bad "unexpected output: $OUT"

setup "only the Caddyfile fails to download: unit fails, names it, nothing installed or pulled"
change_raw compose.yaml "x"; export FAKE_CURL_FAIL_FILES="Caddyfile"; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret; cands_gone
[[ "$OUT" == "error: server file check for $NEW failed: could not download Caddyfile" ]] && ok "names the file, no curl output" || bad "unexpected output: $OUT"
[[ "$(grep -c '^curl ' "$CALLS")" == 3 ]] && ok "the compose files were fetched first" || bad "curl calls: $(grep '^curl' "$CALLS")"
file_is "$LFH_STAGING_DIR/compose.yaml" "$CASE/before.compose.yaml" "its old bytes (nothing installed)"

setup "an empty file at the SHA counts as a failed download"
: > "$FAKE_RAW_DIR/$NEW/caddy/Caddyfile"; deploy
rc_is 1; env_unchanged; not_failed; no_compose
[[ "$OUT" == "error: server file check for $NEW failed: could not download Caddyfile" ]] && ok "refused" || bad "unexpected output: $OUT"

for status in 301 302; do
  setup "raw host answers $status (curl -f exits 0 without -L): a download failure, not recorded, nothing pulled"
  export FAKE_CURL_REDIRECT="$status"; deploy
  rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret; cands_gone
  [[ "$OUT" == "error: server file check for $NEW failed: could not download compose.yaml" ]] && ok "refused as a download failure" || bad "unexpected output: $OUT"
  [[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "redirect body not logged" || bad "body printed"
  : > "$CALLS"; unset FAKE_CURL_REDIRECT; deploy
  rc_is 0; tag_is "$NEW"
done

setup "sha256sum fails: stops with 'could not read', not recorded, nothing pulled"
export FAKE_SHA256_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret
[[ "$OUT" == "error: server file check for $NEW failed: could not read compose.yaml" ]] && ok "one short line, no sha256sum output" || bad "unexpected output: $OUT"

setup "LFH_RAW_BASE that is not a plain https URL: refuse before any call"
for base in "http://raw.example.invalid/owner/repo" "https://user:pw@raw.example.invalid/owner/repo" \
  "https://raw.example.invalid/owner/repo?x=1" "https://raw.example.invalid/{a,b}" "https://raw.example.invalid"; do
  : > "$CALLS"; export LFH_RAW_BASE="$base"; deploy
  [[ "$RC" == 1 && "$OUT" == "error: LFH_RAW_BASE is not a plain https URL" ]] && ! grep -q . "$CALLS" \
    && ok "refused: $base" || bad "not refused: $base (exit $RC, output: $OUT)"
done
export LFH_RAW_BASE="https://raw.example.invalid/owner/repo"

setup "edge check settings that are not host=status, an IPv4 address or a small number: refuse before any call"
for setting in "LFH_EDGE_CHECKS=x;y=200" "LFH_EDGE_CHECKS=host=2000" "LFH_EDGE_ADDR=example.invalid" "LFH_EDGE_TRIES=0"; do
  : > "$CALLS"
  set +e; OUT="$(env "$setting" bash "$SCRIPT" 2>&1)"; RC=$?; set -e
  [[ "$RC" == 1 && "$OUT" == error:* ]] && ! grep -q . "$CALLS" && ok "refused: $setting" || bad "not refused: $setting (exit $RC, output: $OUT)"
done

setup "unhealthy: rollback and SHA recorded"
export FAKE_BAD_TAG="$NEW"; deploy
rc_is 1; tag_is "$OLD"; mode_600; no_secret; no_marker
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" && ok "SHA recorded as failed" || bad "SHA not recorded"
[[ "$(grep -c 'docker compose up' "$CALLS")" == 2 ]] && ok "compose up twice (deploy + rollback)" || bad "expected 2 compose up calls"
grep -qx "docker compose up envtag=$OLD" "$CALLS" && ok "rollback started the old SHA" || bad "rollback did not start the old SHA"
[[ "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "rollback checked healthy" || bad "no rollback health line: $OUT"
[[ "$(grep -c '^docker compose run' "$CALLS")" == 1 ]] && ok "rollback never runs migrate again (no undo of migrations)" || bad "migrate ran more than once"
[[ "$OUT" == *"images only; the database keeps the new migrations"* ]] && ok "rollback says the database is not rolled back" || bad "no images-only line: $OUT"

setup "unhealthy container named in the log by its compose name"
export FAKE_BAD_TAG="$NEW"; deploy
[[ "$OUT" == *"health: proj-web-1 is running/unhealthy"* ]] && ok "names the container" || bad "no container name: $OUT"

setup "a service has no container: not healthy, rollback"
export FAKE_PS_OUTPUT="c0ffee0web01"; deploy
rc_is 1; tag_is "$OLD"
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" && ok "SHA recorded as failed" || bad "SHA not recorded"
[[ "$OUT" == *"not healthy after"* ]] && ok "times out instead of passing with one container" || bad "no timeout line: $OUT"

setup "compose ps returns junk: not trusted, rollback"
export FAKE_PS_OUTPUT="$(printf 'c0ffee0web01
$(touch pwned)')"; deploy
rc_is 1; tag_is "$OLD"

setup "health timeout: still starting after the limit, rollback"
export FAKE_STUCK=1; deploy
rc_is 1; tag_is "$OLD"
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" && ok "SHA recorded as failed" || bad "SHA not recorded"

setup "compose up fails: rollback and SHA recorded, compose output never logged"
export FAKE_UP_FAIL_TAGS="$NEW"; deploy
rc_is 1; tag_is "$OLD"; no_secret; no_marker
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" && ok "SHA recorded as failed" || bad "SHA not recorded"
[[ "$OUT" == *"compose up failed (exit 1)"* ]] && ok "logs only the step and exit status" || bad "no step line: $OUT"

setup "stop signal mid-switch: rollback, SHA not recorded"
export FAKE_UP_SLEEP_TAG="$NEW"
set +e
bash "$SCRIPT" > "$CASE/out" 2>&1 & runpid=$!
for _ in $(seq 1 100); do [[ -e "$CASE/up-started" ]] && break; sleep 0.1; done
kill -TERM "$runpid"; wait "$runpid"; RC=$?
set -e
OUT="$(cat "$CASE/out")"
[[ -e "$CASE/up-started" ]] && ok "signal sent while compose up ran" || bad "compose up never started"
[[ "$RC" != 0 ]] && ok "exit non-zero ($RC)" || bad "exit 0 after a stop"
tag_is "$OLD"; mode_600; not_failed; no_marker; no_secret
[[ "$OUT" == *"interrupted: rolling back"* ]] && ok "logs interrupted" || bad "no interrupted line: $OUT"
[[ "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "rollback checked healthy" || bad "no rollback health line: $OUT"

setup "migrate image not published yet: no deploy"
export FAKE_MISSING="ghcr.io/example/lfh-migrate:$NEW"; deploy
rc_is 0; env_unchanged; no_compose; not_failed
[[ "$OUT" == *"lfh-migrate not published yet"* ]] && ok "says not published" || bad "no 'not published' line: $OUT"

setup "migrate fails: no switch, SHA recorded, output never logged"
export FAKE_MIGRATE_RC=1; deploy
rc_is 1; env_unchanged; is_failed; no_app_up; no_secret; no_marker
[[ "$OUT" == *"compose run failed (exit 1)"* && "$OUT" == *"$NEW: migrate failed; staging keeps $OLD"* ]] && ok "logs the step and that staging keeps the old SHA" || bad "no migrate failure lines: $OUT"
[[ "$OUT" != *"rollback"* ]] && ok "nothing to roll back (images never switched)" || bad "rollback ran: $OUT"
grep -qx "docker info" "$CALLS" && ok "asked the daemon before blaming the SHA" || bad "docker info not called"
[[ "$(grep -c "^docker rm -- $MIG_NAME$" "$CALLS")" == 2 ]] && ok "migrate container removed before and after" || bad "removals: $(grep '^docker rm' "$CALLS")"
printf '%s\n' "$OLD" > "$LFH_DEPLOY_STATE_DIR/files-sha"   # nothing owed for the running SHA
cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; : > "$CALLS"; unset FAKE_MIGRATE_RC; deploy
rc_is 0; env_unchanged; no_docker
[[ "$OUT" == "latest main $NEW failed before; staging stays on $OLD" ]] && ok "next run does not retry it" || bad "unexpected output: $OUT"

for code in 124 137; do
  setup "migrate client ends with $code (timeout or kill): container removed, SHA retried later"
  export FAKE_MIGRATE_RC="$code"; deploy
  rc_is 1; env_unchanged; not_failed; no_app_up; no_secret; no_marker
  [[ "$(grep -c "^docker rm -- $MIG_NAME$" "$CALLS")" == 2 ]] && ok "migrate container stopped and removed after the client" || bad "removals: $(grep '^docker rm' "$CALLS")"
  r="$(grep -n "^docker rm -- $MIG_NAME$" "$CALLS" | tail -n1 | cut -d: -f1)"; m="$(line_of 'compose run')"
  (( r > m )) && ok "removed after the run, not only before" || bad "no removal after the run"
  [[ "$OUT" == *"$NEW: migrate did not finish (exit $code: timeout or Docker problem); staging keeps $OLD, will retry"* ]] && ok "says it will retry" || bad "no retry line: $OUT"
  [[ "$OUT" != *"recorded"* ]] && ok "not recorded as failed" || bad "recorded: $OUT"
  : > "$CALLS"; unset FAKE_MIGRATE_RC; deploy
  rc_is 0; tag_is "$NEW"
  grep -q '^docker compose run' "$CALLS" && ok "next run tries the SHA again" || bad "next run did not migrate"
done

setup "migrate fails and the Docker daemon does not answer: SHA retried later"
export FAKE_MIGRATE_RC=1 FAKE_INFO_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_app_up; no_marker
[[ "$OUT" == *"migrate did not finish (exit 1: timeout or Docker problem)"*"will retry"* ]] && ok "treated as a server fault" || bad "no server-fault line: $OUT"

setup "migrate exits 125 (Docker error): SHA retried later"
export FAKE_MIGRATE_RC=125; deploy
rc_is 1; env_unchanged; not_failed; no_app_up

setup "COMPOSE_PROJECT_NAME in .env looks wrong: refuse before any compose call"
sed -i 's/^COMPOSE_PROJECT_NAME=.*/COMPOSE_PROJECT_NAME=Bad Name;x/' "$LFH_STAGING_DIR/.env"; cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; deploy
rc_is 1; env_unchanged; no_compose; not_failed

setup "database does not come up: staging unchanged, SHA retried later"
export FAKE_DB_UP_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_migrate; no_app_up; no_marker
! grep -q '^docker compose exec' "$CALLS" && ok "no dump attempted" || bad "dump attempted"
[[ "$OUT" == *"database not healthy; staging unchanged, will retry"* ]] && ok "says why" || bad "no line: $OUT"

setup "dump fails: no migrate, staging unchanged, SHA retried later"
export FAKE_DUMP_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_migrate; no_app_up; no_secret; no_marker
[[ "$OUT" == *"pre-deploy dump failed (exit 1)"* ]] && ok "logs only the exit status" || bad "no dump line: $OUT"
if [[ -e "$LFH_DEPLOY_STATE_DIR/dumps/before-$NEW.dump" ]] || ls "$LFH_DEPLOY_STATE_DIR"/dumps/.dump.* >/dev/null 2>&1; then bad "a dump file was kept"; else ok "no dump file kept"; fi

setup "empty dump counts as failed: no migrate"
export FAKE_DUMP_EMPTY=1; deploy
rc_is 1; env_unchanged; not_failed; no_migrate; no_app_up
[[ ! -e "$LFH_DEPLOY_STATE_DIR/dumps/before-$NEW.dump" ]] && ok "empty dump not kept" || bad "empty dump kept"

setup "only the newest dumps are kept"
mkdir -p "$LFH_DEPLOY_STATE_DIR/dumps"
for i in 1 2 3 4; do printf 'old' > "$LFH_DEPLOY_STATE_DIR/dumps/before-old$i.dump"; touch -d "2026-01-0$i" "$LFH_DEPLOY_STATE_DIR/dumps/before-old$i.dump"; done
deploy
rc_is 0
kept="$(cd "$LFH_DEPLOY_STATE_DIR/dumps" && ls -1 before-*.dump | sort | tr '\n' ' ')"
[[ "$kept" == "before-$NEW.dump before-old3.dump before-old4.dump " ]] && ok "three newest kept" || bad "kept: $kept"

setup "DB_NAME in .env looks wrong: refuse before any compose call"
sed -i 's/^DB_NAME=.*/DB_NAME=lfh;drop/' "$LFH_STAGING_DIR/.env"; cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; deploy
rc_is 1; env_unchanged; no_compose; not_failed

setup "MIGRATE_IMAGE missing from .env: refuse, no deploy"
sed -i '/^MIGRATE_IMAGE=/d' "$LFH_STAGING_DIR/.env"; cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; deploy
rc_is 1; env_unchanged; no_compose

setup "stop signal during migrate: no switch, SHA not recorded"
export FAKE_MIGRATE_SLEEP=1
set +e
bash "$SCRIPT" > "$CASE/out" 2>&1 & runpid=$!
for _ in $(seq 1 100); do [[ -e "$CASE/migrate-started" ]] && break; sleep 0.1; done
kill -TERM "$runpid"; wait "$runpid"; RC=$?
set -e
OUT="$(cat "$CASE/out")"
[[ -e "$CASE/migrate-started" ]] && ok "signal sent while migrate ran" || bad "migrate never started"
[[ "$RC" != 0 ]] && ok "exit non-zero ($RC)" || bad "exit 0 after a stop"
env_unchanged; not_failed; no_app_up; no_marker
[[ "$(grep -c "^docker rm -- $MIG_NAME$" "$CALLS")" == 2 ]] && ok "the exit trap removes the migrate container" || bad "removals: $(grep '^docker rm' "$CALLS")"

setup "rollback compose up fails: marker written, later runs refuse"
export FAKE_UP_RC=1; deploy
rc_is 1; no_secret
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" && ok "SHA recorded as failed" || bad "SHA not recorded"
grep -qx "$NEW $OLD" "$LFH_DEPLOY_STATE_DIR/rollback-failed" 2>/dev/null && ok "marker holds the two SHAs" || bad "marker missing or wrong"
[[ "$OUT" == *"rollback: compose up failed; staging needs a look"* ]] && ok "logs the failed rollback" || bad "no failed-rollback line: $OUT"
export FAKE_UP_RC=0 FAKE_SHA=3333333333333333333333333333333333333333
cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; : > "$CALLS"; deploy
rc_is 1; env_unchanged; no_docker
[[ "$OUT" == *"failed earlier; fix staging by hand, then remove"*"rollback-failed"* ]] && ok "next run says why and what to remove" || bad "no marker line: $OUT"
! grep -q '^git' "$CALLS" && ok "next run stops before looking for a new version" || bad "git called despite marker"

setup "rollback to an unhealthy old tag: marker written, later runs refuse"
export FAKE_BAD_TAG="$NEW $OLD"; deploy
rc_is 1; tag_is "$OLD"
grep -qx "$NEW $OLD" "$LFH_DEPLOY_STATE_DIR/rollback-failed" 2>/dev/null && ok "marker holds the two SHAs" || bad "marker missing or wrong"
[[ "$OUT" == *"rollback: $OLD is not healthy; staging needs a look"* ]] && ok "logs the unhealthy rollback" || bad "no line: $OUT"
cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; : > "$CALLS"; deploy
rc_is 1; env_unchanged; no_docker

setup "marker with unexpected text: refused, text not echoed"
printf '%s\n' "$SECRET" > "$LFH_DEPLOY_STATE_DIR/rollback-failed"; deploy
rc_is 1; env_unchanged; no_docker; no_secret

setup "pull fails: staging unchanged, SHA retried later"
export FAKE_PULL_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_secret; no_marker
! grep -q 'docker compose up' "$CALLS" && ok "no compose up" || bad "compose up was called"

setup "failed SHA not retried, but said on every run"
printf '%s\n' "$NEW" > "$LFH_DEPLOY_STATE_DIR/failed-shas"; printf '%s\n' "$OLD" > "$LFH_DEPLOY_STATE_DIR/files-sha"; deploy
rc_is 0; env_unchanged; no_docker
[[ "$OUT" == "latest main $NEW failed before; staging stays on $OLD" ]] && ok "one line saying so" || bad "unexpected output: $OUT"

for bad_out in \
  "$(printf '%s\trefs/heads/main' "${NEW^^}")" \
  "$(printf '%s\trefs/heads/main' "${NEW:0:39}")" \
  "$(printf '%s\trefs/heads/main' "${NEW}0")" \
  "$(printf '%s\trefs/heads/main\n%s\trefs/heads/main' "$NEW" "$OLD")" \
  "$(printf '%s\trefs/heads/other' "$NEW")" \
  "$(printf '$(touch pwned)\trefs/heads/main')" \
  ""; do
  setup "bad SHA from git rejected: '${bad_out//$'\n'/\\n}'"
  export FAKE_GIT_OUTPUT="$bad_out"; deploy
  rc_is 1; env_unchanged; no_docker
done
[[ ! -e pwned && ! -e "$HERE/pwned" ]] && ok "git output never executed" || bad "git output was executed"

setup "git fails: no deploy"
export FAKE_GIT_RC=2 FAKE_GIT_OUTPUT=""; deploy
rc_is 1; env_unchanged; no_docker

setup "current IMAGE_TAG not a full SHA: refuse"
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=latest/" "$LFH_STAGING_DIR/.env"; cp "$LFH_STAGING_DIR/.env" "$CASE/env.before"; deploy
rc_is 1; env_unchanged; no_docker

if [[ -n "$REAL_FLOCK" ]]; then
  setup "another run holds the lock: skip"
  "$REAL_FLOCK" "$LFH_DEPLOY_STATE_DIR/lock" sleep 3 & holder=$!
  sleep 0.5; deploy; wait "$holder"
  rc_is 0; env_unchanged; no_docker
else
  printf 'lock test skipped: no flock here (CI runs it)\n'
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
(( fail == 0 ))
