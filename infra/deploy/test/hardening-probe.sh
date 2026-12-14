#!/usr/bin/env bash
# CI only: runs inside lfh-staging-deploy.service (same User= and hardening, ExecStart
# swapped by a drop-in) to prove the commands the deploy script uses still work there
# (ADR 0020, ADR 0049). Uses a throwaway compose project in /opt/lfh/staging on the CI runner, and
# needs these files there, set up by CI as on the server (infra/README.md 6.5): /opt/lfh/staging/compose.yaml
# and compose.staging.yaml and /opt/lfh/edge/Caddyfile owned by the unit's user, /opt/lfh/edge/compose.yaml
# owned by root. What it cannot prove on CI: caddy reload and the edge checks (no edge runs there).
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

# The compose file check (ADR 0039): curl to the public raw host into a temp file, then sha256sum.
raw="$(mktemp)"
code="$(timeout 60 curl -q -fsS --proto =https --max-filesize 1048576 -o "$raw" -w '%{http_code}' \
  "https://raw.githubusercontent.com/rsedilla/lovefaithhope/$sha/infra/compose.yaml")"
[[ "$code" == "200" && -s "$raw" && "$(sha256sum < "$raw" | cut -d' ' -f1)" =~ ^[0-9a-f]{64}$ ]]
rm -f -- "$raw"
step "curl of a compose file at the latest SHA into a temp file, and sha256sum, work"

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
# The database steps: the dump (compose exec, output into the state folder) and the migrate job (compose run).
mkdir -p "$STATE_DIRECTORY/dumps"
docker compose exec -T probe cat /etc/hostname > "$STATE_DIRECTORY/dumps/probe.dump"
[[ -s "$STATE_DIRECTORY/dumps/probe.dump" ]]
docker compose run --rm --no-deps -T probe true
step "compose exec into the state folder and compose run --rm work"
docker compose down --timeout 5 >/dev/null 2>&1

# ADR 0049: caddy validate gets the downloaded Caddyfile from the state folder as a bind mount, so the
# Docker daemon (outside this unit's private /tmp) must see that path; and the staging compose check
# reads downloaded copies from the state folder with the staging folder as the project folder.
cand="$STATE_DIRECTORY/probe-candidate"
printf 'probe-candidate\n' > "$cand"
chmod 644 "$cand"
[[ "$(docker compose run --rm --no-deps -T -v "$cand:/probe-candidate:ro" probe cat /probe-candidate)" == probe-candidate ]]
cp /opt/lfh/staging/compose.yaml "$STATE_DIRECTORY/probe-compose.yaml"
docker compose --project-directory /opt/lfh/staging -f "$STATE_DIRECTORY/probe-compose.yaml" config -q
rm -f -- "$cand" "$STATE_DIRECTORY/probe-compose.yaml"
step "compose run with a state-folder file mounted, and compose config on a state-folder copy, work"

# ADR 0049: the three server files are writable in place (same inode); the rest of the edge folder is not.
in_place() {
  local f="$1" keep ino
  ino="$(stat -c %i "$f")"
  keep="$(mktemp "$STATE_DIRECTORY/.probe.XXXXXX")"
  cat -- "$f" > "$keep"
  printf '# probe\n' >> "$f"
  cat -- "$keep" > "$f"
  rm -f -- "$keep"
  [[ "$(stat -c %i "$f")" == "$ino" ]]
}
for f in /opt/lfh/staging/compose.yaml /opt/lfh/staging/compose.staging.yaml /opt/lfh/edge/Caddyfile; do
  in_place "$f"
  step "$f is writable in place (same inode)"
done
if [[ -w /opt/lfh/edge/compose.yaml ]] || printf '' >> /opt/lfh/edge/compose.yaml 2>/dev/null; then
  step "FAIL: /opt/lfh/edge/compose.yaml is writable"
  exit 1
fi
step "/opt/lfh/edge/compose.yaml is not writable"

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

# The registry login must stay readable under ProtectHome=read-only. CI puts a dummy
# config.json there before this probe, so the docker calls above already read it.
[[ -r "$HOME/.docker/config.json" ]]
step "~/.docker/config.json readable (HOME=$HOME)"

# Each path on its own: it must be on a read-only mount and refuse a new file. A failure
# names the path and its mount, so the log explains itself.
writable=0
for path in "$HOME" "$HOME/.docker" /usr/local/bin /etc /opt/lfh /opt/lfh/edge; do
  mnt="$(findmnt -no TARGET,OPTIONS -T "$path" 2>/dev/null || echo "? ?")"
  read -r target opts <<<"$mnt"
  probe_file="$path/.lfh-probe-$$"
  if touch "$probe_file" 2>/dev/null; then
    rm -f -- "$probe_file"
    step "FAIL: $path is writable (mount $target: $opts)"
    writable=1
  elif [[ ",$opts," != *",ro,"* ]]; then
    step "FAIL: $path refused the file but its mount is not read-only (mount $target: $opts)"
    writable=1
  else
    step "$path is read-only (mount $target: ro)"
  fi
done
(( writable == 0 )) || exit 1
step "ok"
