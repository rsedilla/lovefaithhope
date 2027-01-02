#!/usr/bin/env bash
# CI check of the resolved compose files with the example env files (SKILL.md §2.10, §2.12, §4.7-4.9, §1.3):
# no published port in an environment, postgres only on the internal network with its volume at
# /var/lib/postgresql, the API never holds the superuser, migration or backup password, the API's
# environment is exactly its allow-list (ADR 0026 Decision 5), no service reads the whole .env, compose
# works without POSTGRES_PASSWORD after bootstrap (ADR 0026 Decision 4), the synthetic seeds are
# switched on only by the staging file, the preview copy (ADR 0073) is staging-only, serves the production
# build and has accounts off whatever .env says, the backup jobs get exactly their names and networks (ADR 0058), and accounts are off on production and on on staging whatever .env
# says (SKILL.md §3.1, ADR 0042). Needs docker compose and jq.
# Run from the repo root:  bash infra/test/compose-check.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
# The check writes infra/.env from the examples and deletes it at the end, so never over a real one.
if [[ -e .env ]]; then
  echo "infra/.env exists; move it away first (this check writes and deletes infra/.env)" >&2
  exit 2
fi
trap 'rm -f .env' EXIT
fail=0
check() { if eval "$2"; then printf '  ok   %s\n' "$1"; else printf '  FAIL %s\n' "$1"; fail=1; fi; }

# Exactly the names apps/api/src/config/config.ts reads (loadConfig), except PORT, fixed at its default
# (3000, as api.Dockerfile exposes), and the two only compose.staging.yaml passes (below). A new API setting goes here and in
# compose.yaml's api environment together, and in preview-api's (compose.staging.yaml); nothing else may reach the API (SKILL.md 4.7-4.9).
API_ENV=(APP_ENV LFH_ACCOUNTS PUBLIC_ORIGIN TRUST_PROXY_HOPS MAIL_TRANSPORT MAIL_FROM CLINIC_INBOX
  SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS FEE_LIST_JSON
  DB_HOST DB_PORT DB_NAME DB_APP_PASSWORD DB_AUTH_PASSWORD DB_WORKER_PASSWORD
  CODE_HMAC_KEY RECOVERY_HMAC_KEY TOTP_ENC_KEY
  SESSION_PARENT_IDLE_HOURS SESSION_PARENT_ABSOLUTE_HOURS SESSION_STAFF_IDLE_HOURS SESSION_STAFF_ABSOLUTE_HOURS)
api_want_prod="$(printf '%s\n' "${API_ENV[@]}" | LC_ALL=C sort | paste -sd, -)"
# Staging also gets the recipient list, from compose.staging.yaml only (ADR 0043 Decision 2); production never does.
api_want_staging="$(printf '%s\n' "${API_ENV[@]}" STAGING_MAIL_ALLOWLIST | LC_ALL=C sort | paste -sd, -)"
# The preview copy's API runs no outbox worker, so it gets the switch and not the worker password (ADR 0073 Decision 4).
api_want_preview="$(printf '%s\n' "${API_ENV[@]}" STAGING_MAIL_ALLOWLIST LFH_OUTBOX_WORKER | grep -vx DB_WORKER_PASSWORD | LC_ALL=C sort | paste -sd, -)"

# The backup jobs (SKILL.md 2.10, 2.18, 4.7-4.9; ADR 0058 Decisions 1, 2, 6): exactly these names. A test switch of
# infra/backup/lfh-backup.sh (LFH_*) must never be passed, and restore is the only one with the owner's password.
STORE_ENV=(LFH_ENV DB_NAME BACKUP_STORE BACKUP_STORE_KEY_ID BACKUP_STORE_KEY BACKUP_PASSWORD)
backup_want="$(printf '%s\n' "${STORE_ENV[@]}" DB_BACKUP_PASSWORD BACKUP_HEARTBEAT_URL | LC_ALL=C sort | paste -sd, -)"
restore_want="$(printf '%s\n' "${STORE_ENV[@]}" DB_OWNER_PASSWORD | LC_ALL=C sort | paste -sd, -)"

echo "source"
# The production site root must be the production build (out-production -> /srv/prod), never the staging one.
check "web image copies the production build to /srv/prod" 'grep -qxF "COPY --from=build /app/out-production /srv/prod" web.Dockerfile'
check "web image copies the staging build to /srv/staging" 'grep -qxF "COPY --from=build /app/out /srv/staging" web.Dockerfile'
check "web image builds both (npm run build:all)" 'grep -qxF "RUN npm run build:all" web.Dockerfile'
check "web image copies nothing else into /srv" '[[ "$(grep -cE "^COPY .* /srv" web.Dockerfile)" == 2 ]]'
check "web Caddyfile root follows LFH_ENV, unset fails closed" '[[ "$(grep -cE "^[[:space:]]*root " web/Caddyfile)" == 1 ]] && grep -qF "root * /srv/{\$LFH_ENV:unset}" web/Caddyfile'
# Searches carry names in ?q=; the edge Caddy's two loggers (default and each site's access log) cut the
# query string. infra/test/caddy-log-check.sh proves the filter works; this only checks it is still there.
uri_filter='request>uri regexp \?.*$ ?redacted'
ref_filter='request>headers>Referer regexp \?.*$ ?redacted'
check "edge Caddyfile cuts the query string from both logs" \
  '[[ "$(grep -cF "$uri_filter" caddy/Caddyfile)" == 2 && "$(grep -cF "$ref_filter" caddy/Caddyfile)" == 2 ]]'
# config resolves env_file into environment, so this check reads the files themselves.
check "no service uses env_file (each lists its names)" '! grep -qE "^[[:space:]]*env_file:" compose.yaml compose.staging.yaml'

for envname in prod staging; do
  cp "env/$envname.env.example" .env
  files=(-f compose.yaml); [[ "$envname" == staging ]] && files+=(-f compose.staging.yaml)
  # --profile jobs so the one-shot jobs are in the output too.
  json="$(docker compose "${files[@]}" --profile jobs config --format json)"
  q() { jq -r "$1" <<<"$json"; }
  echo "$envname"
  check "no service publishes a port" '[[ "$(q "[.services[] | select(.ports != null and (.ports|length) > 0)] | length")" == 0 ]]'
  check "postgres is only on the db network" '[[ "$(q ".services.postgres.networks | keys | join(\",\")")" == db ]]'
  check "the db network is internal" '[[ "$(q ".networks.db.internal")" == true ]]'
  check "postgres volume at /var/lib/postgresql" '[[ "$(q ".services.postgres.volumes[] | select(.type == \"volume\") | .target")" == /var/lib/postgresql ]]'
  check "postgres image is the exact 18.x tag" '[[ "$(q ".services.postgres.image")" =~ ^postgres:18\.[0-9]+$ ]]'
  # One web image, two builds (web.Dockerfile, web/Caddyfile): prod must serve /srv/prod, the production build.
  check "web gets only LFH_ENV" '[[ "$(q ".services.web.environment | keys | join(\",\")")" == LFH_ENV ]]'
  check "web serves the $envname build" '[[ "$(q ".services.web.environment.LFH_ENV")" == "$envname" ]]'
  check "web is not on the db network" '[[ "$(q ".services.web.networks | has(\"db\")")" == false ]]'
  for v in POSTGRES_PASSWORD DB_OWNER_PASSWORD DB_BACKUP_PASSWORD; do
    check "api holds no $v" '[[ -z "$(q ".services.api.environment.$v // empty")" ]]'
  done
  api_want="$api_want_prod"; [[ "$envname" == staging ]] && api_want="$api_want_staging"
  check "api environment is exactly the allow-list" '[[ "$(q ".services.api.environment | keys | join(\",\")")" == "$api_want" ]]'
  # The outbox worker runs inside the API on lfh_worker (ADR 0038 Decision 1; SKILL.md 4.7).
  check "api holds the worker password for the outbox worker" '[[ "$(q ".services.api.environment.DB_WORKER_PASSWORD")" == CHANGE_ME ]]'
  check "api keeps its own login passwords" '[[ "$(q ".services.api.environment.DB_APP_PASSWORD")" == CHANGE_ME ]]'
  check "migrate gets the owner password only" '[[ "$(q ".services.migrate.environment | keys | map(select(test(\"PASSWORD\"))) | join(\",\")")" == DB_OWNER_PASSWORD ]]'
  check "backup environment is exactly its list" '[[ "$(q ".services.backup.environment | keys | join(\",\")")" == "$backup_want" ]]'
  check "restore environment is exactly its list" '[[ "$(q ".services.restore.environment | keys | join(\",\")")" == "$restore_want" ]]'
  check "only db-bootstrap, migrate and restore hold the owner password" \
    '[[ "$(q "[.services | to_entries[] | select(.value.environment.DB_OWNER_PASSWORD != null) | .key] | sort | join(\",\")")" == db-bootstrap,migrate,restore ]]'
  check "only the backup jobs hold a BACKUP_ setting" \
    '[[ "$(q "[.services | to_entries[] | select((.value.environment // {}) | keys | any(startswith(\"BACKUP_\"))) | .key] | sort | join(\",\")")" == backup,restore ]]'
  check "only the backup jobs are on the backup-out network" \
    '[[ "$(q "[.services | to_entries[] | select(.value.networks | has(\"backup-out\")) | .key] | sort | join(\",\")")" == backup,restore ]]'
  for s in backup restore; do
    check "$s: db and backup-out networks only" '[[ "$(q ".services.$s.networks | keys | join(\",\")")" == backup-out,db ]]'
    check "$s: read-only, no capabilities, no new privileges, never started by up" \
      '[[ "$(q ".services.$s | [.read_only, .cap_drop[0], .security_opt[0], .profiles[0]] | join(\",\")")" == "true,ALL,no-new-privileges:true,jobs" ]]'
    check "$s: one named volume, on /state" '[[ "$(q "[.services.$s.volumes[] | .type + \":\" + .source + \":\" + .target] | join(\",\")")" == volume:backup-state:/state ]]'
    check "$s runs lfh-backup" '[[ "$(q ".services.$s.entrypoint | join(\" \")")" == /usr/local/bin/lfh-backup ]]'
  done
  check "backup never starts another service (the restore test must not touch the database)" '[[ "$(q ".services.backup.depends_on // {} | length")" == 0 ]]'
  want=""; [[ "$envname" == staging ]] && want=yes
  check "seeds switched on only for staging" '[[ "$(q ".services.migrate.environment.LFH_SEED_SYNTHETIC // empty")" == "$want" ]]'
  if [[ "$envname" == staging ]]; then
    # The API's fail-closed check for the recipient list keys on APP_ENV=staging (ADR 0043 Decision 2), so
    # compose.staging.yaml pins it. Proved with a wrong value in .env: the staging file's value must win.
    check "staging api has APP_ENV=staging" '[[ "$(q ".services.api.environment.APP_ENV")" == staging ]]'
    sed 's/^APP_ENV=.*/APP_ENV=production/' "env/$envname.env.example" > .env
    check "staging api keeps APP_ENV=staging when .env says production" \
      '[[ "$(docker compose "${files[@]}" config --format json | jq -r ".services.api.environment.APP_ENV")" == staging ]]'
    # The preview copy (SKILL.md 2.13, 2.16; ADR 0073).
    check "preview-web gets only LFH_ENV, fixed to prod (the production build)" \
      '[[ "$(q ".services[\"preview-web\"].environment | tojson")" == "{\"LFH_ENV\":\"prod\"}" ]]'
    check "preview-api environment is exactly its allow-list (no worker password)" '[[ "$(q ".services[\"preview-api\"].environment | keys | join(\",\")")" == "$api_want_preview" ]]'
    check "preview-api has staging's values, but for accounts, its address and the outbox worker" \
      '[[ "$(q "[.services.api, .services[\"preview-api\"]] | map(.environment | del(.LFH_ACCOUNTS, .PUBLIC_ORIGIN, .LFH_OUTBOX_WORKER, .DB_WORKER_PASSWORD)) | .[0] == .[1]")" == true ]]'
    for s in web api; do
      check "preview-$s: same image, hardening and logs as staging's $s" \
        '[[ "$(q "[.services.$s, .services[\"preview-$s\"]] | map({image, restart, read_only, cap_drop, security_opt, tmpfs, logging}) | .[0] == .[1] and .[0].read_only")" == true ]]'
    done
    check "preview limits: 0.25 CPU each, memory as on staging" \
      '[[ "$(q "[.services[\"preview-web\", \"preview-api\"].deploy.resources.limits.cpus | tostring] | join(\",\")")" == 0.25,0.25 && "$(q "[.services | (.web, .[\"preview-web\"], .api, .[\"preview-api\"]) | .deploy.resources.limits.memory] | .[0] != null and .[0] == .[1] and .[2] != null and .[2] == .[3]")" == true ]]'
    check "only the preview has a CPU priority, the lowest (others keep the default, 1024)" \
      '[[ "$(q "[.services | to_entries[] | select(.value.cpu_shares != null) | .key + \"=\" + (.value.cpu_shares | tostring)] | sort | join(\",\")")" == preview-api=128,preview-web=128 ]]'
    check "preview networks: web on edge, api on edge and db" \
      '[[ "$(q "[.services[\"preview-web\", \"preview-api\"].networks | keys | join(\"+\")] | join(\",\")")" == edge,db+edge ]]'
    # A shared name would send staging's visitors to the preview, or the other way round.
    check "each name on the edge network belongs to one service" \
      '[[ "$(q "[.services | to_entries[] | .key as \$k | (.value.networks.edge.aliases // [])[] | \$k + \"=\" + .] | sort | join(\",\")")" == api=staging-api,preview-api=preview-api,preview-web=preview-web,web=staging-web ]]'
    check "no service depends on the preview (its fault never stops staging)" \
      '[[ "$(q "[.services[] | (.depends_on // {}) | keys[] | select(startswith(\"preview\"))] | length")" == 0 ]]'
    { sed -e 's/^APP_ENV=.*/APP_ENV=production/' -e 's|^PUBLIC_ORIGIN=.*|PUBLIC_ORIGIN=https://other.example.invalid|' "env/$envname.env.example"; printf '\nLFH_ACCOUNTS=on\nLFH_OUTBOX_WORKER=on\n'; } > .env
    check "preview-api stays staging, accounts and outbox worker off, at its own address, whatever .env says" \
      '[[ "$(docker compose "${files[@]}" config --format json | jq -r ".services[\"preview-api\"].environment | [.APP_ENV, .LFH_ACCOUNTS, .LFH_OUTBOX_WORKER, .PUBLIC_ORIGIN] | join(\",\")")" == staging,off,off,https://preview.lfhspeechtherapy.com ]]'
  else
    check "production has no preview service" '[[ "$(q "[.services | keys[] | select(startswith(\"preview\"))] | length")" == 0 ]]'
    check "production api APP_ENV comes from .env (production)" '[[ "$(q ".services.api.environment.APP_ENV")" == production ]]'
  fi
  # Accounts (SKILL.md 3.1; ADR 0042 Decision 2): fixed by the compose files. The opposite value in .env must
  # change nothing: production stays off, staging stays on. Launch 2 changes accounts_want for prod.
  accounts_want=off; accounts_env=on
  [[ "$envname" == staging ]] && { accounts_want=on; accounts_env=off; }
  check "api has accounts $accounts_want" '[[ "$(q ".services.api.environment.LFH_ACCOUNTS")" == "$accounts_want" ]]'
  { cat "env/$envname.env.example"; printf '\nLFH_ACCOUNTS=%s\n' "$accounts_env"; } > .env
  check "api keeps accounts $accounts_want when .env says $accounts_env" \
    '[[ "$(docker compose "${files[@]}" config --format json | jq -r ".services.api.environment.LFH_ACCOUNTS")" == "$accounts_want" ]]'
  # After bootstrap the owner may remove the superuser password from .env (infra/README.md 7.3).
  grep -v '^POSTGRES_PASSWORD=' "env/$envname.env.example" > .env
  check "compose works without POSTGRES_PASSWORD in .env" 'docker compose "${files[@]}" --profile jobs config -q >/dev/null 2>&1'
  # Staging installs compose.yaml by itself and its .env has no BACKUP_ name (SKILL.md 2.24; ADR 0058 Decision 3).
  grep -vE '^BACKUP_' "env/$envname.env.example" > .env
  check "compose works without any BACKUP_ setting in .env" 'docker compose "${files[@]}" --profile jobs config -q >/dev/null 2>&1'
done
check "staging's example has no BACKUP_ setting (staging is not backed up, 2.18)" '! grep -qE "^#? ?BACKUP_" env/staging.env.example'

(( fail == 0 )) && echo "compose check passed"
exit "$fail"
