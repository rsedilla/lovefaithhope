#!/usr/bin/env bash
# CI check that the web image's Caddyfile serves the right build for each environment (web.Dockerfile, ADR 0003,
# ADR 0020): LFH_ENV=prod serves /srv/prod (the production build), LFH_ENV=staging serves /srv/staging, and with no
# LFH_ENV nothing is served (404), so a missing setting can never show the staging build in production.
# Uses marker pages in a temporary /srv instead of the real builds. Needs docker and curl.
# Run from the repo root:  CADDY_IMAGE=caddy:2.11.9-alpine bash infra/test/web-root-check.sh
set -euo pipefail

CADDY_IMAGE="${CADDY_IMAGE:?set CADDY_IMAGE (same tag as infra/web.Dockerfile)}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
srv="$(mktemp -d)"
name="lfh-web-root-check-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$srv"' EXIT
for b in prod staging; do
  mkdir -p "$srv/$b"
  printf 'build=%s\n' "$b" > "$srv/$b/index.html"
  printf 'not found\n' > "$srv/$b/404.html"
done
# A file at the /srv top level must never be reachable through any environment's root.
printf 'top level\n' > "$srv/index.html"

fail=0
run() { # $1 = LFH_ENV value or "" for none; prints the body of / and its status
  docker rm -f "$name" >/dev/null 2>&1 || true
  local envarg=()
  [[ -n "$1" ]] && envarg=(-e "LFH_ENV=$1")
  docker run -d --name "$name" "${envarg[@]}" -p 127.0.0.1:18080:8080 \
    -v "$PWD/web/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$srv:/srv:ro" "$CADDY_IMAGE" >/dev/null
  for _ in $(seq 1 50); do curl -s -o /dev/null http://127.0.0.1:18080/ && break; sleep 0.2; done
  curl -s -w ' status=%{http_code}' http://127.0.0.1:18080/
}
expect() { if [[ "$2" == *"$3"* ]]; then printf '  ok   %s\n' "$1"; else printf '  FAIL %s (got: %s)\n' "$1" "$2"; fail=1; fi; }

out="$(run prod)";    expect "LFH_ENV=prod serves the production build" "$out" "build=prod"
out="$(run staging)"; expect "LFH_ENV=staging serves the staging build" "$out" "build=staging"
out="$(run "")";      expect "no LFH_ENV serves nothing (404)" "$out" "status=404"
[[ "$out" != *"build="* && "$out" != *"top level"* ]] && printf '  ok   no LFH_ENV shows no build\n' || { printf '  FAIL no LFH_ENV shows a page\n'; fail=1; }

(( fail == 0 )) && echo "web root check passed"
exit "$fail"
