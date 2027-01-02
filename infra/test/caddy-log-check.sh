#!/usr/bin/env bash
# Check that the edge Caddy never writes a query string to a log (SKILL.md 1.6, 10.8, 10.9). Searches send a
# child's or parent's name as ?q= (for example GET /api/v1/staff/payments/no-proof?q=), so the access log (kept
# 14 days) and Caddy's own log (docker logs, where a failed request is written with its address) must cut the
# query string from request>uri and from the Referer header.
#
# 1. Adapts the real infra/caddy/Caddyfile and checks every logger in it (the default logger and each site's
#    access log) has the filter.
# 2. Runs Caddy with exactly those loggers in front of a dead upstream, sends a search with a synthetic name,
#    and checks neither log file holds the name while both hold the request.
#
# Needs node and curl, and either CADDY_BIN (a local caddy binary) or docker with CADDY_IMAGE.
# Run from the repo root:  CADDY_IMAGE=caddy:2.11.9-alpine bash infra/test/caddy-log-check.sh
#                     or:  CADDY_BIN=/path/to/caddy bash infra/test/caddy-log-check.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
work="$(mktemp -d)"
name="lfh-caddy-log-check-$$"
port=18091
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" >/dev/null 2>&1 || true; wait "$pid" 2>/dev/null || true; fi
  if [[ -z "${CADDY_BIN:-}" ]]; then docker rm -f "$name" >/dev/null 2>&1 || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
fail=0

# Dummy values only (as in CI); the real ones live in the server's .env.
envs=(ACME_EMAIL=ci@example.invalid STAGING_USER=ci
  'STAGING_PASS_HASH=$2a$14$abcdefghijklmnopqrstuuJ0xQ6ZQd3cK1pNfE0kz6yZy0bJb6s3a' PROD_SITE=site)
if [[ -n "${CADDY_BIN:-}" ]]; then
  env "${envs[@]}" "$CADDY_BIN" adapt --config caddy/Caddyfile --adapter caddyfile > "$work/adapted.json" 2>/dev/null
else
  CADDY_IMAGE="${CADDY_IMAGE:?set CADDY_IMAGE (same tag as infra/caddy/compose.yaml) or CADDY_BIN}"
  eargs=(); for e in "${envs[@]}"; do eargs+=(-e "$e"); done
  docker run --rm "${eargs[@]}" -v "$PWD/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$CADDY_IMAGE" \
    caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile > "$work/adapted.json" 2>/dev/null
fi

# Step 1 and the test config. Paths in the test config are relative: Caddy runs with the work folder as its
# current folder (locally) or /work (in docker).
node - "$work/adapted.json" "$work/test.json" "$port" <<'NODE'
const fs = require('fs');
const [, , adaptedPath, outPath, port] = process.argv;
const logs = JSON.parse(fs.readFileSync(adaptedPath, 'utf8')).logging?.logs ?? {};
const want = { filter: 'regexp', regexp: '\\?.*$', value: '?redacted' };
const same = (f) => f && f.filter === want.filter && f.regexp === want.regexp && f.value === want.value;
let bad = 0;
const names = Object.keys(logs);
const access = names.filter((n) => n !== 'default');
if (!names.includes('default')) { console.log('  FAIL the default logger is configured'); bad = 1; }
// One access log per site, each kept 14 days (SKILL.md 10.9).
const files = access.map((n) => logs[n].writer?.filename).sort().join(' ');
const filesOk = files === ['preview', 'prod', 'staging'].map((s) => `/var/log/caddy/${s}.log`).join(' ');
console.log(`  ${filesOk ? 'ok  ' : 'FAIL'} production, staging and the preview each have their own access log${filesOk ? '' : ` (found: ${files})`}`);
const kept = access.every((n) => logs[n].writer?.roll_keep_days === 14);
console.log(`  ${kept ? 'ok  ' : 'FAIL'} every access log is kept 14 days`);
if (!filesOk || !kept) bad = 1;
for (const n of names) {
  const enc = logs[n].encoder ?? {};
  const ok = enc.format === 'filter' && enc.wrap?.format === 'json'
    && same(enc.fields?.['request>uri']) && same(enc.fields?.['request>headers>Referer']);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} logger ${n} cuts the query string from the address and the Referer`);
  if (!ok) bad = 1;
}
if (bad) process.exit(1);
const accessName = access[access.length - 1];
const test = {
  admin: { disabled: true },
  logging: { logs: {
    default: { ...logs.default, writer: { output: 'file', filename: 'caddy.log' }, exclude: [`http.log.access.${accessName}`] },
    [accessName]: { ...logs[accessName], writer: { output: 'file', filename: 'access.log' } },
  } },
  apps: { http: { servers: { check: {
    listen: [`:${port}`],
    automatic_https: { disable: true },
    logs: { default_logger_name: accessName },
    routes: [
      { match: [{ path: ['/api/*'] }], handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: '127.0.0.1:9' }] }], terminal: true },
      { handle: [{ handler: 'static_response', status_code: 200, body: 'ok' }] },
    ],
  } } } },
};
fs.writeFileSync(outPath, JSON.stringify(test));
NODE

# Step 2. A synthetic name only (SKILL.md 1.3).
if [[ -n "${CADDY_BIN:-}" ]]; then
  bin="$(cd "$(dirname "$CADDY_BIN")" && pwd)/$(basename "$CADDY_BIN")"
  (cd "$work" && exec "$bin" run --config test.json > stdout.txt 2> stderr.txt) &
  pid=$!
else
  # As this user, not root, so the log files Caddy creates (owner-only) can be read here. The image keeps Caddy's
  # config and data folders at /config and /data (owned by root); XDG_CONFIG_HOME and XDG_DATA_HOME move them into
  # the work folder, which this user owns (https://caddyserver.com/docs/conventions#file-locations).
  docker run -d --name "$name" --user "$(id -u):$(id -g)" -p "127.0.0.1:$port:$port" -w /work -v "$work:/work" \
    -e XDG_CONFIG_HOME=/work/config -e XDG_DATA_HOME=/work/data "$CADDY_IMAGE" \
    caddy run --config /work/test.json >/dev/null
fi
for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 0.2; done
name_q='Zelda%20Testchild'
curl -s -o /dev/null -H "Referer: http://127.0.0.1:$port/staff/payments?q=$name_q" \
  "http://127.0.0.1:$port/api/v1/staff/payments/no-proof?q=$name_q&limit=5"
curl -s -o /dev/null "http://127.0.0.1:$port/staff/booking?q=$name_q"
# Caddy writes the entries as the requests end; give the files a moment. Both must exist and be readable by
# this user, or every check below would read nothing: stop here and say why.
ready=0
for _ in $(seq 1 25); do
  if [[ -r "$work/access.log" && -r "$work/caddy.log" ]] && grep -q 'staff/booking' "$work/access.log" 2>/dev/null; then
    ready=1
    break
  fi
  sleep 0.2
done
if (( ready == 0 )); then
  for f in access.log caddy.log; do
    if [[ ! -e "$work/$f" ]]; then printf '  FAIL %s was never written\n' "$f"
    elif [[ ! -r "$work/$f" ]]; then printf '  FAIL %s exists but this user cannot read it\n' "$f"
    fi
  done
  echo "  FAIL the logs never became readable with both requests in them"
  exit 1
fi
sleep 0.5

expect() { if eval "$2"; then printf '  ok   %s\n' "$1"; else printf '  FAIL %s\n' "$1"; fail=1; fi; }
# The negative check: true only for a file this user can read that holds no name and no query value. A missing
# or unreadable file is a failure, never a pass.
holds_no_name() { [[ -r "$1" ]] && ! grep -qiE "zelda|testchild|limit=5" "$1"; }
expect "the access log holds both requests" '[[ "$(grep -c "handled request" "$work/access.log")" -ge 2 ]]'
expect "the access log holds the address without its query string" 'grep -qF "\"uri\":\"/api/v1/staff/payments/no-proof?redacted\"" "$work/access.log"'
expect "the access log holds the Referer without its query string" 'grep -qF "/staff/payments?redacted" "$work/access.log"'
expect "the failed request is in the default log, without its query string" 'grep -qF "\"uri\":\"/api/v1/staff/payments/no-proof?redacted\"" "$work/caddy.log"'
for f in access.log caddy.log; do
  expect "$f holds no name and no query value" 'holds_no_name "$work/$f"'
done
# The negative check itself: a missing file and an unreadable file must fail it.
expect "the negative check fails for a missing file" '! holds_no_name "$work/missing.log"'
cp "$work/access.log" "$work/unreadable.log"
chmod 000 "$work/unreadable.log"
if [[ -r "$work/unreadable.log" ]]; then
  echo "  skip the negative check on an unreadable file (this user can still read a mode-000 file, e.g. root or Windows)"
else
  expect "the negative check fails for an unreadable file" '! holds_no_name "$work/unreadable.log"'
fi
chmod 600 "$work/unreadable.log"

(( fail == 0 )) && echo "caddy log check passed"
exit "$fail"
