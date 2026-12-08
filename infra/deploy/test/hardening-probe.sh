#!/usr/bin/env bash
# CI only: runs inside lfh-staging-deploy.service (same User= and hardening, ExecStart
# swapped by a drop-in) to prove the commands the deploy script uses still work there
# (ADR 0020). Uses a throwaway compose project in /opt/lfh/staging on the CI runner.
set -euo pipefail
umask 077
cd /opt/lfh/staging

step() { printf 'probe: %s\n' "$*"; }

step "docker daemon reachable: $(docker version --format '{{.Server.Version}}')"
step "compose plugin: $(docker compose version --short)"

sha="$(GIT_TERMINAL_PROMPT=0 timeout 60 git -c credential.helper= ls-remote --exit-code \
  https://github.com/rsedilla/lovefaithhope.git refs/heads/main | cut -c1-40)"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
step "git ls-remote over HTTPS works"

image="$(docker compose config --images | head -n 1)"
timeout 60 docker manifest inspect "$image" >/dev/null
step "docker manifest inspect works"

docker compose pull --quiet
docker compose up -d --wait --wait-timeout 90
id="$(timeout 60 docker compose ps -a -q probe)"
[[ "$id" =~ ^[0-9a-f]+$ ]]
health="$(docker inspect --format '{{.State.Health.Status}}' "$id")"
[[ "$health" == "healthy" ]]
step "compose pull, up -d, compose ps and docker inspect work (health: $health)"
docker compose down --timeout 5 >/dev/null 2>&1

tmp="$(mktemp /opt/lfh/staging/.env.deploy.XXXXXX)"
printf 'IMAGE_TAG=%s\n' "$sha" > "$tmp"
chmod 600 "$tmp"
mv -f -- "$tmp" /opt/lfh/staging/.env
[[ "$(stat -c %a /opt/lfh/staging/.env)" == "600" ]]
step "temp file + mv in the staging folder works, mode 600"

exec 9>"$STATE_DIRECTORY/lock"
flock -n 9
printf '%s\n' "$sha" >> "$STATE_DIRECTORY/failed-shas"
step "state directory writable, flock works"

if touch "$HOME/.lfh-probe" 2>/dev/null || touch /usr/local/bin/.lfh-probe 2>/dev/null; then
  step "FAIL: ProtectSystem=strict is not in effect"
  exit 1
fi
step "home and /usr are read-only (ProtectSystem=strict in effect)"
step "ok"
