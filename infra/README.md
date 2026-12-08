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
| `deploy/lfh-staging-deploy.sh`, `.service`, `.timer` | `/usr/local/bin/lfh-staging-deploy`, `/etc/systemd/system/` | Staging updates itself (section 6). |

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

**Staging updates itself** once section 6 is installed: within a few minutes of CI publishing both images for a new `main` commit (§2.24). The commands below stay for production, and for staging only as a fallback. **Before changing staging by hand, pause the timer** (section 6.4, "Pause"), or the next run may move staging again to the latest `main`. Resume it when you are done.

```
cd /opt/lfh/staging     # or /opt/lfh/prod
# set IMAGE_TAG=<new full sha> in .env
docker compose pull && docker compose up -d
```

**Roll back:** set `IMAGE_TAG` back to the previous SHA and run the same two commands. From Launch 2, the pre-deploy dump and the `migrate` step come first (§2.15).

## 6. Staging updates itself (once)

A timer on the server checks the latest `main` commit every 3 minutes. When CI has published both images for it, it moves staging to that SHA, waits for both containers to be healthy and rolls back if they are not (`SKILL.md` §2.24, ADR 0020). It changes only `IMAGE_TAG` in `/opt/lfh/staging/.env`. GitHub holds no access to the server.

Do this at the hPanel web console, signed in as the admin user (not root).

- **One command at a time.** Paste or type one box, press Enter, wait for the prompt to come back (and for the sudo password prompt, if any), then do the next box. Pasting several lines at once mixes them up after a password prompt.
- Never type the admin user's name, the server IP or a domain name. The commands use `$(id -un)` for the user and build web addresses with `printf`, because the console changes typed domains. For the same reason the downloaded files are saved as `deploy-sh`, `deploy-service` and `deploy-timer` (a name ending in `.sh` looks like a domain to the console).

### 6.1 Check first

1. Staging's `IMAGE_TAG` appears exactly once and is a full SHA. Both commands must print `1`:
   ```
   grep -c '^IMAGE_TAG=' /opt/lfh/staging/.env
   ```
   ```
   grep -cE '^IMAGE_TAG=[0-9a-f]{40}$' /opt/lfh/staging/.env
   ```
   If not, set `IMAGE_TAG=<full 40-character SHA>` in that file (one line, no quotes), then check again.
2. The admin user is in the `docker` group. This must print `docker`:
   ```
   id -nG | grep -ow docker
   ```
3. The registry login works (section 1 step 5). This must print `registry ok`:
   ```
   docker manifest inspect "$(grep '^WEB_IMAGE=' /opt/lfh/staging/.env | cut -d= -f2-):$(grep '^IMAGE_TAG=' /opt/lfh/staging/.env | cut -d= -f2-)" > /dev/null && echo "registry ok"
   ```
   If it says `unauthorized` or `denied`, sign in to the registry again with the read-only token (user name: the GitHub account; password: the token):
   ```
   docker login "$(printf '%s.%s' ghcr io)"
   ```
4. The staging folder and its `.env` are writable by the admin user. This must print `writable`:
   ```
   test -w /opt/lfh/staging -a -w /opt/lfh/staging/.env && echo writable
   ```
   If it prints nothing, give both to the admin user (the `.env` stays mode 600), then check again:
   ```
   sudo chown "$(id -un):" /opt/lfh/staging /opt/lfh/staging/.env
   ```

### 6.2 Download the three files

The files come straight from the repository on GitHub, at one fixed commit, so nothing is typed by hand. The Chief AI gives you the commit SHA (the merge commit of the pull request that changed `infra/deploy/`) and the three `sha256` values for it, worked out from the repository with `git show <SHA>:infra/deploy/<file> | sha256sum`.

1. Download them into a folder in your home. Replace `<SHA>` with the full 40-character commit SHA; change nothing else:
   ```
   curl -fsSL --create-dirs -o ~/lfh-deploy-install/deploy-#1 "https://$(printf '%s.%s' raw.githubusercontent com)/rsedilla/lovefaithhope/<SHA>/infra/deploy/lfh-staging-deploy.{sh,service,timer}"
   ```
2. Check them. It must list three files, `deploy-service`, `deploy-sh` and `deploy-timer`, and each value must match the one from the Chief AI for `lfh-staging-deploy.service`, `.sh` and `.timer`. **If any differs or a file is missing, stop here.**
   ```
   sha256sum ~/lfh-deploy-install/*
   ```
3. Put the admin user's name in the service file (in your copy only; the repository keeps the placeholder `LFH_ADMIN_USER`):
   ```
   sed -i "s/^User=LFH_ADMIN_USER$/User=$(id -un)/" ~/lfh-deploy-install/deploy-service
   ```
   Check it. This must print one line, `User=` followed by the name you signed in with:
   ```
   grep '^User=' ~/lfh-deploy-install/deploy-service
   ```

### 6.3 Install and start

1. The script, owned by root, mode 755:
   ```
   sudo install -o root -g root -m 755 ~/lfh-deploy-install/deploy-sh /usr/local/bin/lfh-staging-deploy
   ```
2. The two systemd files, one command each:
   ```
   sudo install -o root -g root -m 644 ~/lfh-deploy-install/deploy-service /etc/systemd/system/lfh-staging-deploy.service
   ```
   ```
   sudo install -o root -g root -m 644 ~/lfh-deploy-install/deploy-timer /etc/systemd/system/lfh-staging-deploy.timer
   ```
3. Tell systemd about them:
   ```
   sudo systemctl daemon-reload
   ```
4. Run it once by hand. If a new version is waiting, this takes a few minutes:
   ```
   sudo systemctl start lfh-staging-deploy.service
   ```
5. Read what it did:
   ```
   sudo journalctl -u lfh-staging-deploy -n 30 --no-pager
   ```
   Good results: no lines from the script (staging already runs the latest `main`), `... not published yet` (CI is still running), or `<sha>: healthy, staging updated`. An `error:` line, a `rollback:` line or `... failed before; staging stays on ...` means it did not work: send the lines to the Chief AI and do not go on.
6. Turn on the timer (it also starts after a reboot):
   ```
   sudo systemctl enable --now lfh-staging-deploy.timer
   ```
7. Check that the timer is waiting. It must show a time under `NEXT`:
   ```
   systemctl list-timers lfh-staging-deploy.timer --no-pager
   ```
8. Remove the downloaded copies:
   ```
   rm -r ~/lfh-deploy-install
   ```

Run the script only through systemd (`systemctl start`), not by typing `lfh-staging-deploy`: the service gives it its state folder and its limits.

### 6.4 Day to day

- **What staging runs now:**
  ```
  grep ^IMAGE_TAG= /opt/lfh/staging/.env
  ```
- **Is it working?** Read the last lines of its log. Each run that finds nothing new writes nothing; look for these lines:
  ```
  sudo journalctl -u lfh-staging-deploy -n 30 --no-pager
  ```
  - `<sha>: healthy, staging updated`: the last update worked.
  - `latest main <sha> failed before; staging stays on <sha>`: the newest `main` failed its health check and was rolled back. Staging keeps the older version until a new merge to `main`. This line repeats on every run while that is so, but the service itself shows success.
  - `error: rollback from ... failed earlier`: a rollback failed and **staging may be down** (see "A failed rollback" below). Every run stops with this error until you clear it.
  - `systemctl status lfh-staging-deploy.service --no-pager` shows `failed` only for the last run (a failed update, a failed rollback, an expired registry token).
- **Pause** (before any change to staging by hand, section 5):
  ```
  sudo systemctl disable --now lfh-staging-deploy.timer
  ```
  **Resume:**
  ```
  sudo systemctl enable --now lfh-staging-deploy.timer
  ```
- **A version that failed** its health check is rolled back, written to `/var/lib/lfh-staging-deploy/failed-shas` and never tried again. Usually the fix is a new merge to `main`, which gets a new SHA and is deployed as normal. A stop or reboot in the middle of an update also rolls back, but does not count as a failure: that SHA is tried again. The folder belongs to the admin user, so these commands need no `sudo`. To see the list:
  ```
  cat /var/lib/lfh-staging-deploy/failed-shas
  ```
  To let one SHA be tried again (for example after a fault on the server, not in the code), replace `<SHA>` with it:
  ```
  sed -i '/^<SHA>$/d' /var/lib/lfh-staging-deploy/failed-shas
  ```
  The tag that ran before the last update is in `/var/lib/lfh-staging-deploy/previous-tag`.
- **A failed rollback.** If putting the old version back also fails, the script writes `/var/lib/lfh-staging-deploy/rollback-failed` (it holds only the two SHAs: the new one, then the old one) and makes no more updates. Pause the timer, look at staging (`docker compose ps` in `/opt/lfh/staging`), and fix it by hand with the commands in section 5. To see the two SHAs:
  ```
  cat /var/lib/lfh-staging-deploy/rollback-failed
  ```
  When staging works again, clear the marker, then resume the timer:
  ```
  rm /var/lib/lfh-staging-deploy/rollback-failed
  ```
- **Registry token expiry (about 2027-03-08).** When the read-only token expires, every run fails with `registry check ... failed (login expired or registry unreachable?)` and the service shows `failed`; staging stays on its current version. Make a new read-only token (`read:packages` only) and sign in again as the admin user, then the next run carries on:
  ```
  docker login "$(printf '%s.%s' ghcr io)"
  ```
  A failed pull is not written to `failed-shas`; it is tried again on the next run.
- **Not watched:** the uptime monitor (§2.20) watches only production. If the timer stops, staging quietly stays on an old version; the checks above show it.

### 6.5 Changing the script or the timer later

Changes to `infra/deploy/` do not install themselves (ADR 0020 Decision 3). After such a change is merged:

1. Pause the timer (6.4), then check that no run is busy. This must print `inactive` (or `failed`). If it prints `activating`, a run is busy: wait a minute and run it again.
   ```
   systemctl is-active lfh-staging-deploy.service
   ```
2. Do 6.2 again with the new merge commit SHA and its new `sha256` values.
3. Do 6.3 steps 1–3 (step 3 also when only the script changed; it is harmless), then steps 6–8. Steps 4 and 5 are optional: run them to see the new version work at once.

When the database arrives (Launch 2), the script also runs the `migrate` step; that change comes with the database pull request (ADR 0020 Decision 5) and is installed the same way.

## Notes

- Logs: Docker logs rotate at 10 MB x 5 files per container. Caddy access logs (they hold IP addresses) are in the `lfh_caddy_logs` volume: a new file every 24 hours, and rolled files older than 14 days are deleted. The 14 days are `NEEDS CLINIC APPROVAL` (§10.9, §16.27). Caddy rolls on the first request after the 24 hours, so an entry can live up to about a day longer; the uptime monitor (§2.20) keeps requests coming. The API logs no names, emails or phone numbers (§10.8).
- Staging uses `MAIL_TRANSPORT=memory`, so it sends no email. To test real delivery, use `smtp` with a test inbox, never the clinic inbox.
- The fee list (`FEE_LIST_JSON`) stays empty until the clinic owner approves the amounts (§14.5, §16.64).
- The CSP is sent by the edge Caddy. Each page also carries a stricter CSP meta tag, with hashes of its own inline scripts, written at build time (`apps/web/scripts/csp.mjs`).
- Staging answers `/robots.txt` with `Disallow: /` and sends `X-Robots-Tag: noindex, nofollow`.
