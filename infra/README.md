# infra: how the site runs on the VPS

Launch 1 runs three containers behind one Caddy: `web` (the static site), `api` (the request form) and the edge `caddy`. PostgreSQL and the backup job come with Launch 2, with the first migration the API uses (`SKILL.md` §2.9, §8.16). The rules are in `SKILL.md` §2 and the order of work is the `lfh-deploy` runbook (`.claude/skills/lfh-deploy`); this file only gives the commands.

## Files

| Repo file | On the server | What it is |
|---|---|---|
| `caddy/compose.yaml`, `caddy/Caddyfile` | `/opt/lfh/edge/` | Edge Caddy: HTTPS, headers, `/api/*` to api, the rest to web. Only service with ports. |
| `env/edge.env.example` | `/opt/lfh/edge/.env` | ACME email, staging basic-auth user and hash, `PROD_SITE`. |
| none | `/opt/lfh/edge/holding/` | The "coming soon" page, copied from the old `lfh-placeholder` container. |
| `compose.yaml` | `/opt/lfh/prod/` and `/opt/lfh/staging/` | One environment: `web` + `api`. |
| `compose.staging.yaml` | `/opt/lfh/staging/` | Staging CPU and memory limits. |
| `env/prod.env.example`, `env/staging.env.example` | `/opt/lfh/prod/.env`, `/opt/lfh/staging/.env` | Image tag and API settings. |
| `web.Dockerfile`, `api.Dockerfile`, `web/Caddyfile` | none | Image recipes. CI builds them, never the VPS or a workstation. |
| `bootstrap.sql` | none yet | Database logins, for Launch 2. |

Every `.env` is `chmod 600`, holds the real values and is never committed (§1.11, §2.17). The examples hold placeholders only.

## Images

CI (GitHub Actions) builds `web` and `api` from the repo root with `infra/web.Dockerfile` and `infra/api.Dockerfile`, tags them with the **full commit SHA** and pushes them to `ghcr.io/<owner>/lfh-web` and `ghcr.io/<owner>/lfh-api`. Servers only pull (§2.14). Staging and production run the same images; only `.env` differs. `IMAGE_TAG` in each `.env` is that full SHA.

## 1. First setup on the server: staging only (once)

Production keeps showing the "coming soon" page. Only staging gets the new site.

1. Make the folders and the two networks:
   ```
   sudo mkdir -p /opt/lfh/edge/holding /opt/lfh/prod /opt/lfh/staging
   docker network create lfh_prod_edge
   docker network create lfh_staging_edge
   ```
2. Type the edge and staging files into their folders (table above). Fill each `.env` from its example, then `chmod 600 .env`. In `/opt/lfh/edge/.env` keep `PROD_SITE=holding`.
3. Make the staging password hash and put it in `/opt/lfh/edge/.env`, in single quotes:
   ```
   docker run --rm -it caddy:2.11.9-alpine caddy hash-password
   ```
4. DNS: `lfhspeechtherapy.com`, `www` and `staging` point to the VPS (done 2026-12-07, see `STATUS.md`).
5. Log in to the registry once: `docker login ghcr.io`.
6. Start staging:
   ```
   cd /opt/lfh/staging && docker compose pull && docker compose up -d
   ```

## 2. Move the "coming soon" page to the edge Caddy (once)

Only one container can hold ports 80 and 443, so the edge Caddy takes over from `lfh-placeholder`. It keeps serving the same page on production (`PROD_SITE=holding`) and adds staging. It reuses the placeholder's certificate volumes, so certificates are not issued again.

1. Check the placeholder's volumes and where its page lives:
   ```
   docker inspect lfh-placeholder --format '{{json .Mounts}}'
   docker inspect lfh-placeholder --format '{{json .Config.Cmd}}'
   docker volume inspect lfh_caddy_data lfh_caddy_config
   ```
   The mounts must show `lfh_caddy_data` on `/data` and `lfh_caddy_config` on `/config`, and both volumes must exist. **If the names differ, stop** and change the volume names in `caddy/compose.yaml` first; otherwise the certificates are lost.
2. Copy the page into `/opt/lfh/edge/holding/`. If the mounts show a folder from the server, copy that folder; if the page is inside the container, copy it out (use the path the mounts or command show; `/srv` is Caddy's usual one):
   ```
   docker cp lfh-placeholder:/srv/. /opt/lfh/edge/holding/
   ls /opt/lfh/edge/holding
   ```
3. Check the Caddyfile with the real values (it must end with `Valid configuration`; if not, stop here, the placeholder keeps running):
   ```
   cd /opt/lfh/edge
   docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
   Then swap the containers:
   ```
   docker stop lfh-placeholder
   cd /opt/lfh/edge && docker compose up -d
   ```
   The site is down for a few seconds. If the edge Caddy does not start, check `docker compose logs caddy`. To go back: `docker compose down` in `/opt/lfh/edge`, then `docker start lfh-placeholder`.
4. Run the checks in section 4. When production shows the same page as before and staging asks for its password, remove the old container: `docker rm lfh-placeholder`.

## 3. Production: start the site (gated)

**Do not start this section until every item below is done and written down** (`SKILL.md` §2.16; `lfh-deploy` §3). Each item is a decision for the person named in `SKILL.md`; this list does not settle any of them.

- [ ] QA GO from the QA & Privacy Reviewer for this exact image SHA.
- [ ] Written approval from the clinic owner and from the project owner to go live.
- [ ] Brevo: processor agreement settled and the account owner decided (§16.2, §16.36). Until then production cannot send the request emails.
- [ ] Logo and PWA icons approved. The current icons are an interim crop of `logo.png`, fine for staging only (§16.33).
- [ ] The Facebook Messenger (`m.me`) link confirmed by the clinic (it carries a `NEEDS CLINIC APPROVAL` flag on the contact page).
- [ ] The PRD's "Done when: Launch 1" items (`03 Release Plan (PRD).md`), in particular:
  - clinical copy approved by the SLP, and the FR-07a pages (Vision and Mission, Our Story, Learning Center, Testimonials, Join our team) marked `SLP APPROVED`;
  - the privacy notice published after counsel's review;
  - every approval flag still visible on the site accepted by the owner in writing.

Then, in quiet hours:

1. Type the production files into `/opt/lfh/prod/`, fill `.env` from `env/prod.env.example`, `chmod 600 .env`.
2. Start production:
   ```
   cd /opt/lfh/prod && docker compose pull && docker compose up -d
   ```
3. In `/opt/lfh/edge/.env` set `PROD_SITE=site`. Check the Caddyfile with the real values before the edge uses it. `docker compose run` uses the same pinned image, `.env` and mounts as the edge, and publishes no ports:
   ```
   cd /opt/lfh/edge
   docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
   It must end with `Valid configuration`. **If it fails, do not recreate the edge:** set `PROD_SITE=holding` again, and send the error to the Chief AI; the running edge keeps serving the holding page. Only when it is valid, reload the edge:
   ```
   docker compose up -d --force-recreate
   ```
4. Run the checks in section 4. To go back to the holding page, set `PROD_SITE=holding` and run the same command.

## 4. Check

```
curl -sI https://lfhspeechtherapy.com/ | head -n 1
curl -sI https://www.lfhspeechtherapy.com/ | grep -i location
curl -sI https://staging.lfhspeechtherapy.com/ | head -n 1
```

Expected: `200`, a redirect to the main domain, and `401` for staging without the password. Then open staging in a browser with the password and send one test request (synthetic data only, §1.3). Once production runs the site (section 3), also:

```
curl -s https://lfhspeechtherapy.com/api/v1/health
```

Expected: `{"status":"ok"}`.

## 5. Release a new version

Staging gets every merge to `main`. Production only after QA GO and clinic approval, in quiet hours (§2.15, §2.16; `lfh-deploy` §3).

```
cd /opt/lfh/staging     # or /opt/lfh/prod
# set IMAGE_TAG=<new full sha> in .env
docker compose pull && docker compose up -d
```

**Roll back:** set `IMAGE_TAG` back to the previous SHA and run the same two commands. From Launch 2, the pre-deploy dump and the `migrate` step come first (§2.15).

## Notes

- Logs: Docker logs rotate at 10 MB x 5 files per container. Caddy access logs (they hold IP addresses) are in the `lfh_caddy_logs` volume: a new file every 24 hours, and rolled files older than 14 days are deleted. The 14 days are `NEEDS CLINIC APPROVAL` (§10.9, §16.27). Caddy rolls on the first request after the 24 hours, so an entry can live up to about a day longer; the uptime monitor (§2.20) keeps requests coming. The API logs no names, emails or phone numbers (§10.8).
- Staging uses `MAIL_TRANSPORT=memory`, so it sends no email. To test real delivery, use `smtp` with a test inbox, never the clinic inbox.
- The fee list (`FEE_LIST_JSON`) stays empty until the clinic owner approves the amounts (§14.5, §16.64).
- The CSP is sent by the edge Caddy. Each page also carries a stricter CSP meta tag, with hashes of its own inline scripts, written at build time (`apps/web/scripts/csp.mjs`).
- Staging answers `/robots.txt` with `Disallow: /` and sends `X-Robots-Tag: noindex, nofollow`.
