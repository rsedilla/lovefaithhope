#!/usr/bin/env bash
# Checks for the password-protected copy of the live version (SKILL.md 2.13, 2.16; ADR 0073).
# A. Runs the real infra/caddy/Caddyfile over plain HTTP in front of stand-in containers, with production on the real
#    site and on the holding page: the preview asks for the password everywhere, /api/ included, and sends each request
#    to its own containers; staging and production answer as before, also while the preview's containers are missing.
# B. With real Docker Compose and throwaway containers: a preview that crashes or is unhealthy does not fail the
#    staging update's `up -d --remove-orphans`, and going back to a file without it removes it.
#
# Needs node and curl, and either docker with CADDY_IMAGE, or CADDY_BIN (a local caddy; then part B is skipped).
# Run from the repo root:  CADDY_IMAGE=caddy:2.11.9-alpine bash infra/test/preview-check.sh
#                     or:  CADDY_BIN=/path/to/caddy bash infra/test/preview-check.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
work="$(mktemp -d)"
name="lfh-preview-check-$$"
port=18092
pid=""
stop() {
  if [[ -n "$pid" ]]; then kill "$pid" >/dev/null 2>&1 || true; wait "$pid" 2>/dev/null || true; pid=""; fi
  if [[ -z "${CADDY_BIN:-}" ]]; then docker rm -f "$name" >/dev/null 2>&1 || true; fi
}
cleanup() {
  stop
  if [[ -z "${CADDY_BIN:-}" && -f "$work/up/new.yaml" ]]; then
    docker compose -p "$name" -f "$work/up/new.yaml" down -t 1 >/dev/null 2>&1 || true
  fi
  rm -rf "${work:?}"
}
trap cleanup EXIT
fail=0
expect() { if eval "$2"; then printf '  ok   %s\n' "$1"; else printf '  FAIL %s\n' "$1"; fail=1; fi; }

# A password for this check only.
user=ci; pass=preview-check-only
if [[ -n "${CADDY_BIN:-}" ]]; then
  bin="$(cd "$(dirname "$CADDY_BIN")" && pwd)/$(basename "$CADDY_BIN")"
  hash="$("$bin" hash-password --plaintext "$pass")"
else
  CADDY_IMAGE="${CADDY_IMAGE:?set CADDY_IMAGE (same tag as infra/caddy/compose.yaml) or CADDY_BIN}"
  hash="$(docker run --rm "$CADDY_IMAGE" caddy hash-password --plaintext "$pass")"
fi
hash="${hash%$'\r'}"

# start <holding|site> <yes|no: are the preview's containers there>. Each start has its own folder in $work.
start() {
  local envs=(ACME_EMAIL=ci@example.invalid STAGING_USER="$user" STAGING_PASS_HASH="$hash" PROD_SITE="$1") e eargs=()
  stop
  run="$work/$1"
  mkdir -p "$run/holding"
  printf 'holding page\n' > "$run/holding/index.html"
  if [[ -n "${CADDY_BIN:-}" ]]; then
    env "${envs[@]}" "$bin" adapt --config caddy/Caddyfile --adapter caddyfile > "$run/adapted.json" 2>/dev/null
  else
    for e in "${envs[@]}"; do eargs+=(-e "$e"); done
    docker run --rm "${eargs[@]}" -v "$PWD/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$CADDY_IMAGE" \
      caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile > "$run/adapted.json" 2>/dev/null
  fi
  # Only the surroundings change: plain HTTP on one port, logs and the holding page in the run's folder, and the
  # containers' names replaced by stand-ins that answer with their own name.
  node - "$run/adapted.json" "$run/test.json" "$port" "$2" <<'NODE'
const fs = require('fs');
const [, , from, to, port, previewUp] = process.argv;
const names = ['prod-web:8080', 'prod-api:3000', 'staging-web:8080', 'staging-api:3000', 'preview-web:8080', 'preview-api:3000'];
let text = fs.readFileSync(from, 'utf8').replaceAll('"/srv/holding"', '"holding"').replaceAll('"/var/log/caddy/', '"');
const servers = {};
names.forEach((n, i) => {
  if (n.startsWith('preview') && previewUp !== 'yes') return;
  const dial = `127.0.0.1:${Number(port) + 1 + i}`;
  text = text.replaceAll(`"dial":"${n}"`, `"dial":"${dial}"`);
  servers[n.split(':')[0]] = { listen: [dial], automatic_https: { disable: true },
    routes: [{ handle: [{ handler: 'static_response', status_code: 200, body: `from ${n.split(':')[0]}` }] }] };
});
const config = JSON.parse(text);
const edge = Object.values(config.apps.http.servers);
if (edge.length !== 1) throw new Error(`expected one edge server, found ${edge.length}`);
edge[0].listen = [`:${port}`];
edge[0].automatic_https = { disable: true };
delete config.apps.tls;
config.admin = { disabled: true };
config.apps.http.servers = { edge: edge[0], ...servers };
fs.writeFileSync(to, JSON.stringify(config));
NODE
  if [[ -n "${CADDY_BIN:-}" ]]; then
    (cd "$run" && exec "$bin" run --config test.json > stdout.txt 2> stderr.txt) &
    pid=$!
  else
    # As this user, so the log files can be read and removed here (see caddy-log-check.sh).
    docker run -d --name "$name" --user "$(id -u):$(id -g)" -p "127.0.0.1:$port:$port" -w /work -v "$run:/work" \
      -e XDG_CONFIG_HOME=/work/config -e XDG_DATA_HOME=/work/data "$CADDY_IMAGE" \
      caddy run --config /work/test.json >/dev/null
  fi
  for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$port/" && return 0; sleep 0.2; done
  echo "  FAIL the test Caddy did not start"; exit 1
}
# ask <host> <path> [curl arguments]: status, headers and body, with no carriage returns.
ask() { curl -s -i -H "Host: $1" "${@:3}" "http://127.0.0.1:$port$2" | tr -d '\r'; }
status() { ask "$@" | sed -n '1s/^HTTP[^ ]* \([0-9]*\).*/\1/p'; }
P=preview.lfhspeechtherapy.com; S=staging.lfhspeechtherapy.com; M=lfhspeechtherapy.com
auth=(-u "$user:$pass")
robots=$'User-agent: *\nDisallow: /'

echo "A. the edge, production on the real site"
start site yes
for path in / /contact /api/v1/health /api/v1/auth/session /robots.txt; do
  expect "preview $path asks for the password" '[[ "$(status "$P" "$path")" == 401 ]]'
done
expect "preview /api/ refuses a wrong password" '[[ "$(status "$P" /api/v1/health -u "$user:wrong")" == 401 ]]'
expect "preview / goes to preview-web" '[[ "$(ask "$P" / "${auth[@]}")" == *"from preview-web" ]]'
expect "preview /api/ goes to preview-api" '[[ "$(ask "$P" /api/v1/health "${auth[@]}")" == *"from preview-api" ]]'
expect "preview is noindex, with and without the password" \
  '[[ "$( { ask "$P" /; ask "$P" / "${auth[@]}"; } | grep -ci "^x-robots-tag: noindex, nofollow")" == 2 ]]'
expect "preview robots.txt refuses everything" '[[ "$(ask "$P" /robots.txt "${auth[@]}")" == *"$robots" ]]'
expect "preview sends the security headers" '[[ "$(ask "$P" / "${auth[@]}" | grep -ciE "^(content-security-policy|strict-transport-security):")" == 2 ]]'
expect "staging still asks for the password" '[[ "$(status "$S" /)$(status "$S" /api/v1/health)" == 401401 ]]'
expect "staging goes to its own containers" '[[ "$(ask "$S" / "${auth[@]}")$(ask "$S" /api/v1/health "${auth[@]}")" == *"from staging-web"*"from staging-api" ]]'
expect "production asks for no password and goes to its own containers" \
  '[[ "$(status "$M" /)" == 200 && "$(ask "$M" /)$(ask "$M" /api/v1/health)" == *"from prod-web"*"from prod-api" ]]'
expect "production is not noindex" '! ask "$M" / | grep -qi "^x-robots-tag:"'
expect "production robots.txt comes from its own site" '[[ "$(ask "$M" /robots.txt)" == *"from prod-web" ]]'
expect "www redirects to production" '[[ "$(status "www.$M" /)" == 301 ]]'
ask "$P" "/contact?q=Zelda%20Testchild" "${auth[@]}" >/dev/null
sleep 1
expect "preview has its own access log, without the query string" \
  'grep -qF "/contact?redacted" "$run/preview.log" && ! grep -qi zelda "$run/preview.log"'
expect "the other access logs hold nothing of the preview" '[[ -r "$run/prod.log" && -r "$run/staging.log" ]] && ! grep -qF "$P" "$run/prod.log" "$run/staging.log"'

echo "A. the edge, production on the holding page, the preview's containers missing"
start holding no
expect "the holding page answers, with no password" '[[ "$(ask "$M" /)" == *" 200 "*"holding page" ]]'
expect "staging works" '[[ "$(ask "$S" / "${auth[@]}")" == *"from staging-web" ]]'
expect "the preview still asks for the password" '[[ "$(status "$P" /)" == 401 ]]'
expect "with it, only the preview fails (502)" '[[ "$(status "$P" / "${auth[@]}")" == 502 ]]'
stop

if [[ -n "${CADDY_BIN:-}" ]]; then
  echo "B. skipped: needs docker (CI runs it)"
else
  echo "B. docker compose with a broken preview"
  mkdir "$work/up"
  cat > "$work/up/old.yaml" <<YAML
services:
  db: &good
    image: $CADDY_IMAGE
    command: [sleep, "600"]
    init: true
    healthcheck: { test: ["CMD", "true"], interval: 1s }
  web:
    <<: *good
    depends_on: { db: { condition: service_healthy } }
YAML
  { cat "$work/up/old.yaml"; cat <<YAML
  preview-web:
    image: $CADDY_IMAGE
    command: ["false"]
    restart: unless-stopped
  preview-api:
    <<: *good
    healthcheck: { test: ["CMD", "false"], interval: 1s, retries: 1 }
    cpu_shares: 128
    deploy: { resources: { limits: { cpus: "0.25", memory: 64M } } }
    depends_on: { db: { condition: service_healthy } }
YAML
  } > "$work/up/new.yaml"
  up() { timeout 120 docker compose -p "$name" -f "$work/up/$1.yaml" up -d --remove-orphans >/dev/null 2>&1; }
  health() { docker inspect --format '{{.State.Health.Status}}' "$(docker compose -p "$name" -f "$work/up/new.yaml" ps -a -q "$1")"; }
  services() { docker ps -a --filter "label=com.docker.compose.project=$name" --format '{{.Label "com.docker.compose.service"}}' | sort | paste -sd, -; }
  expect "up succeeds while the preview crashes" 'up new'
  for _ in $(seq 1 30); do [[ "$(health preview-api)" == unhealthy && "$(health web)" == healthy ]] && break; sleep 1; done
  expect "the preview is unhealthy, web is healthy" '[[ "$(health preview-api),$(health web)" == unhealthy,healthy ]]'
  expect "the CPU priority and the limits both reach the container" \
    '[[ "$(docker inspect --format "{{.HostConfig.CpuShares}} {{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}" "$(docker compose -p "$name" -f "$work/up/new.yaml" ps -a -q preview-api)")" == "128 250000000 67108864" ]]'
  expect "up succeeds again with the preview already broken" 'up new'
  expect "the older file without the preview starts" 'up old'
  expect "and the preview's containers are gone" '[[ "$(services)" == db,web ]]'
fi

(( fail == 0 )) && echo "preview check passed"
exit "$fail"
