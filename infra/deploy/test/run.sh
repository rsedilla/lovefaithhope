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
    rc="${FAKE_PULL_RC:-0}"
    # Like a compose error that quotes .env text: must never reach the log.
    (( rc == 0 )) || echo "invalid value $(envval CLINIC_INBOX)" >&2
    exit "$rc" ;;
  "compose up")
    tag="$(envtag)"
    echo "docker compose up envtag=$tag" >> "$CALLS"
    echo "Container lfh-staging-api-1 Started" >&2
    if [[ "$tag" == "${FAKE_UP_SLEEP_TAG:-none}" ]]; then : > "$LFH_STAGING_DIR/../up-started"; sleep 2; fi
    rc="${FAKE_UP_RC:-0}"
    [[ " ${FAKE_UP_FAIL_TAGS:-} " == *" $tag "* ]] && rc=1
    (( rc == 0 )) || echo "invalid value $(envval CLINIC_INBOX)" >&2
    exit "$rc" ;;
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
  unset FAKE_GIT_OUTPUT FAKE_GIT_RC FAKE_MISSING FAKE_REGISTRY_DENIED FAKE_PULL_RC FAKE_UP_RC FAKE_BAD_TAG FAKE_STUCK FAKE_PS_OUTPUT FAKE_UP_FAIL_TAGS FAKE_UP_SLEEP_TAG
  mkdir -p "$LFH_STAGING_DIR" "$LFH_DEPLOY_STATE_DIR"; : > "$CALLS"
  cat > "$LFH_STAGING_DIR/.env" <<EOF
COMPOSE_PROJECT_NAME=lfh-staging
COMPOSE_FILE=compose.yaml:compose.staging.yaml
WEB_IMAGE=ghcr.io/example/lfh-web
API_IMAGE=ghcr.io/example/lfh-api
IMAGE_TAG=$OLD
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

setup "unhealthy: rollback and SHA recorded"
export FAKE_BAD_TAG="$NEW"; deploy
rc_is 1; tag_is "$OLD"; mode_600; no_secret; no_marker
grep -qx "$NEW" "$LFH_DEPLOY_STATE_DIR/failed-shas" && ok "SHA recorded as failed" || bad "SHA not recorded"
[[ "$(grep -c 'docker compose up' "$CALLS")" == 2 ]] && ok "compose up twice (deploy + rollback)" || bad "expected 2 compose up calls"
grep -qx "docker compose up envtag=$OLD" "$CALLS" && ok "rollback started the old SHA" || bad "rollback did not start the old SHA"
[[ "$OUT" == *"rollback: $OLD is healthy"* ]] && ok "rollback checked healthy" || bad "no rollback health line: $OUT"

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
