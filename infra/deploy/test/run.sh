#!/usr/bin/env bash
# Tests for infra/deploy/lfh-staging-deploy.sh with fake docker and git on PATH
# (SKILL.md §2.24, ADR 0020). Synthetic values only. Run: bash infra/deploy/test/run.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../lfh-staging-deploy.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

OLD=1111111111111111111111111111111111111111
NEW=22222222222222222222222222222222abcdef01
SECRET=synthetic-secret-must-never-be-logged
# In every synthetic compose file: a compose file's contents must never reach the log (ADR 0039).
COMPOSE_MARK=synthetic-compose-text-must-never-be-logged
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
# Every compose call must run in the staging folder, where compose finds .env.
if [[ "$1" == compose && "$PWD" != "$LFH_STAGING_DIR" ]]; then
  echo "docker $* (not in the staging folder: $PWD)" >> "$CALLS"; exit 97
fi
case "$1 $2" in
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
    echo "Container lfh-staging-api-1 Started" >&2
    if [[ "$tag" == "${FAKE_UP_SLEEP_TAG:-none}" ]]; then : > "$LFH_STAGING_DIR/../up-started"; sleep 2; fi
    rc="${FAKE_UP_RC:-0}"
    [[ " ${FAKE_UP_FAIL_TAGS:-} " == *" $tag "* ]] && rc=1
    (( rc == 0 )) || echo "invalid value $(envval CLINIC_INBOX)" >&2
    exit "$rc" ;;
  "compose exec")
    echo "docker compose exec ${*:3} envtag=$(envtag)" >> "$CALLS"
    rc="${FAKE_DUMP_RC:-0}"
    if (( rc != 0 )); then echo "pg_dump: error: $(envval CLINIC_INBOX)" >&2; exit "$rc"; fi
    [[ -n "${FAKE_DUMP_EMPTY:-}" ]] || printf 'PGDMP-synthetic'
    exit 0 ;;
  "compose run")
    echo "docker compose run ${*:3} IMAGE_TAG=${IMAGE_TAG:-unset} envtag=$(envtag)" >> "$CALLS"
    if [[ -n "${FAKE_MIGRATE_SLEEP:-}" ]]; then : > "$LFH_STAGING_DIR/../migrate-started"; sleep 2; fi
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
# The public raw host (ADR 0039): serves $FAKE_RAW_DIR/<sha>/<file> for <base>/<sha>/infra/<file>.
cat > "$BIN/curl" <<'EOF'
#!/usr/bin/env bash
echo "curl $*" >> "$CALLS"
out=""; url=""; wfmt=""
while (( $# )); do case "$1" in -o) out="$2"; shift 2 ;; -w) wfmt="$2"; shift 2 ;; *) url="$1"; shift ;; esac; done
code() { [[ "$wfmt" == '%{http_code}' ]] && printf '%s' "$1"; return 0; }
file="${url##*/}"; rel="${url#"$LFH_RAW_BASE"/}"; sha="${rel%%/*}"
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
if [[ "$url" != "$LFH_RAW_BASE/$sha/infra/$file" || ! -f "$FAKE_RAW_DIR/$sha/$file" || -z "$out" ]]; then
  echo "curl: (22) The requested URL returned error: 404" >&2; code 404; exit 22
fi
cp "$FAKE_RAW_DIR/$sha/$file" "$out"
code 200
EOF
# sha256sum fails on demand (ADR 0039 "could not read"); otherwise the real one.
REAL_SHA256SUM="$(command -v sha256sum)"; export REAL_SHA256SUM
cat > "$BIN/sha256sum" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${FAKE_SHA256_RC:-}" ]]; then echo "sha256sum: read error" >&2; exit "$FAKE_SHA256_RC"; fi
exec "$REAL_SHA256SUM" "$@"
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
  unset FAKE_GIT_OUTPUT FAKE_GIT_RC FAKE_MISSING FAKE_REGISTRY_DENIED FAKE_PULL_RC FAKE_UP_RC FAKE_BAD_TAG FAKE_STUCK FAKE_PS_OUTPUT FAKE_UP_FAIL_TAGS FAKE_UP_SLEEP_TAG \
    FAKE_DB_UP_RC FAKE_DUMP_RC FAKE_DUMP_EMPTY FAKE_MIGRATE_RC FAKE_MIGRATE_SLEEP FAKE_INFO_RC FAKE_CURL_RC FAKE_CURL_FAIL_FILES FAKE_CURL_REDIRECT FAKE_SHA256_RC
  mkdir -p "$LFH_STAGING_DIR" "$LFH_DEPLOY_STATE_DIR" "$TMPDIR"; : > "$CALLS"
  # The server's compose files, and the same bytes at the new SHA on the raw host (ADR 0039).
  for f in compose.yaml compose.staging.yaml; do
    mkdir -p "$FAKE_RAW_DIR/$NEW"
    printf 'name: lfh\n# %s synthetic %s\n' "$COMPOSE_MARK" "$f" > "$LFH_STAGING_DIR/$f"
    cp "$LFH_STAGING_DIR/$f" "$FAKE_RAW_DIR/$NEW/$f"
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

# --- cases ---
setup "no change: staging already runs the latest SHA"
export FAKE_SHA="$OLD"; deploy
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
# ADR 0039: both compose files read at the new SHA, after the image checks and before the pull.
for f in compose.yaml compose.staging.yaml; do
  grep -qx "curl -q -fsS --proto =https --max-filesize 1048576 -o $TMPDIR/[^ ]* -w %{http_code} $LFH_RAW_BASE/$NEW/infra/$f" "$CALLS" \
    && ok "ADR 0039: $f fetched at the new SHA (fail on HTTP error, https only, status read)" || bad "no fetch of $f: $(grep '^curl' "$CALLS")"
done
! grep -qiE '^curl .*(-u |--user|-n |--netrc|authorization|token)' "$CALLS" && ok "ADR 0039: no credentials sent to the raw host" || bad "credentials in curl call"
mi="$(grep -n 'manifest inspect' "$CALLS" | tail -n1 | cut -d: -f1)"; c="$(line_of 'curl ')"; p="$(line_of 'pull args')"
[[ -n "$mi" && -n "$c" && -n "$p" ]] && (( mi < c && c < p )) && ok "ADR 0039: order: image checks, compose file check, pull" || bad "wrong order: manifest $mi curl $c pull $p"
[[ -z "$(ls -A "$TMPDIR")" ]] && ok "ADR 0039: downloaded copies removed" || bad "temp files left: $(ls -A "$TMPDIR")"
[[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "ADR 0039: compose file contents not logged" || bad "compose text printed"

# --- ADR 0039: the server's compose files must match those at the new SHA ---
compose_refused() {   # $1 = the expected "(...)" part of the line
  rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret
  [[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "compose file contents not logged" || bad "compose text printed"
  [[ "$OUT" == "$NEW: the server's compose files do not match $NEW ($1); staging stays on $OLD. Install the compose files from $NEW (infra/README.md 7.2); the next run deploys it" ]] \
    && ok "one line naming the file and the SHA" || bad "unexpected output: $OUT"
  ! grep -q '^docker compose exec' "$CALLS" && ok "no dump" || bad "dump attempted"
  [[ "$OUT" != *"rollback"* ]] && ok "nothing to roll back (nothing switched)" || bad "rollback ran: $OUT"
  [[ ! -e "$LFH_DEPLOY_STATE_DIR/previous-tag" ]] && ok "previous tag untouched" || bad "previous tag written"
  [[ -z "$(ls -A "$TMPDIR")" ]] && ok "downloaded copies removed" || bad "temp files left: $(ls -A "$TMPDIR")"
}

setup "ADR 0039: compose.yaml on the server differs: refuse, SHA not recorded; installing the files then deploys it"
printf 'name: lfh\n# %s older compose.yaml\n' "$COMPOSE_MARK" > "$LFH_STAGING_DIR/compose.yaml"; deploy
compose_refused "compose.yaml differs"
# The owner installs the files from the new SHA (infra/README.md 7.2); the next run deploys it.
cp "$FAKE_RAW_DIR/$NEW/compose.yaml" "$LFH_STAGING_DIR/compose.yaml"; : > "$CALLS"; deploy
rc_is 0; tag_is "$NEW"; not_failed
[[ "$OUT" == *"$NEW: healthy, staging updated"* ]] && ok "next run deploys the SHA once the files are installed" || bad "no deploy after install: $OUT"

setup "ADR 0039: compose.staging.yaml on the server differs: refuse, names that file"
printf '\n' >> "$LFH_STAGING_DIR/compose.staging.yaml"; deploy
compose_refused "compose.staging.yaml differs"

setup "ADR 0039: both compose files differ: one line naming both"
printf '\n' >> "$LFH_STAGING_DIR/compose.yaml"; printf '\n' >> "$LFH_STAGING_DIR/compose.staging.yaml"; deploy
compose_refused "compose.yaml differs, compose.staging.yaml differs"

setup "ADR 0039: compose.staging.yaml missing on the server: refuse"
rm "$LFH_STAGING_DIR/compose.staging.yaml"; deploy
compose_refused "compose.staging.yaml missing"

setup "ADR 0039: the refusal repeats on every run until the files are installed"
printf '\n' >> "$LFH_STAGING_DIR/compose.yaml"; deploy; deploy
compose_refused "compose.yaml differs"

setup "ADR 0039: compose file download fails: unit fails, not recorded, nothing pulled, retried next run"
export FAKE_CURL_RC=6; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret
[[ "$OUT" == "error: compose file check for $NEW failed: could not download compose.yaml" ]] && ok "one short line, no curl output" || bad "unexpected output: $OUT"
[[ -z "$(ls -A "$TMPDIR")" ]] && ok "downloaded copies removed" || bad "temp files left: $(ls -A "$TMPDIR")"
: > "$CALLS"; unset FAKE_CURL_RC; deploy
rc_is 0; tag_is "$NEW"

setup "ADR 0039: compose.staging.yaml not found at the SHA (HTTP error): unit fails, not recorded"
rm "$FAKE_RAW_DIR/$NEW/compose.staging.yaml"; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_secret
[[ "$OUT" == "error: compose file check for $NEW failed: could not download compose.staging.yaml" ]] && ok "names the file" || bad "unexpected output: $OUT"

setup "ADR 0039: only compose.staging.yaml fails to download: unit fails, names it, nothing pulled"
export FAKE_CURL_FAIL_FILES="compose.staging.yaml"; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret
[[ "$OUT" == "error: compose file check for $NEW failed: could not download compose.staging.yaml" ]] && ok "names the file, no curl output" || bad "unexpected output: $OUT"
[[ "$(grep -c '^curl ' "$CALLS")" == 2 ]] && ok "compose.yaml was fetched first" || bad "curl calls: $(grep '^curl' "$CALLS")"
[[ -z "$(ls -A "$TMPDIR")" ]] && ok "downloaded copies removed" || bad "temp files left: $(ls -A "$TMPDIR")"

for status in 301 302; do
  setup "ADR 0039: raw host answers $status (curl -f exits 0 without -L): a download failure, not recorded, nothing pulled"
  export FAKE_CURL_REDIRECT="$status"; deploy
  rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret
  [[ "$OUT" == "error: compose file check for $NEW failed: could not download compose.yaml" ]] && ok "refused as a download failure" || bad "unexpected output: $OUT"
  [[ "$OUT" != *"$COMPOSE_MARK"* ]] && ok "redirect body not logged" || bad "body printed"
  [[ -z "$(ls -A "$TMPDIR")" ]] && ok "downloaded copies removed" || bad "temp files left: $(ls -A "$TMPDIR")"
  : > "$CALLS"; unset FAKE_CURL_REDIRECT; deploy
  rc_is 0; tag_is "$NEW"
done

setup "ADR 0039: sha256sum fails: stops with 'could not read', not recorded, nothing pulled"
export FAKE_SHA256_RC=1; deploy
rc_is 1; env_unchanged; not_failed; no_compose; no_marker; no_secret
[[ "$OUT" == "error: compose file check for $NEW failed: could not read compose.yaml" ]] && ok "one short line, no sha256sum output" || bad "unexpected output: $OUT"

setup "ADR 0039: LFH_RAW_BASE that is not a plain https URL: refuse before any call"
for base in "http://raw.example.invalid/owner/repo" "https://user:pw@raw.example.invalid/owner/repo" \
  "https://raw.example.invalid/owner/repo?x=1" "https://raw.example.invalid/{a,b}" "https://raw.example.invalid"; do
  : > "$CALLS"; export LFH_RAW_BASE="$base"; deploy
  [[ "$RC" == 1 && "$OUT" == "error: LFH_RAW_BASE is not a plain https URL" ]] && ! grep -q . "$CALLS" \
    && ok "refused: $base" || bad "not refused: $base (exit $RC, output: $OUT)"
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
printf '%s\n' "$NEW" > "$LFH_DEPLOY_STATE_DIR/failed-shas"; deploy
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
