# infra: how the site runs on the VPS

Launch 1 runs three containers behind one Caddy: `web` (the static site), `api` (the request form) and the edge `caddy`. Launch 2 adds `postgres` and the one-shot `migrate` job (section 7), and the one-time step for the staff account's therapist record (section 9). The `backup` job is not built yet (`SKILL.md` §2.9, §2.18); production gets no database until it is. The rules are in `SKILL.md` §2 and the order of work is the `lfh-deploy` runbook (`.claude/skills/lfh-deploy`); this file only gives the commands.

## Files

| Repo file | On the server | What it is |
|---|---|---|
| `caddy/compose.yaml`, `caddy/Caddyfile` | `/opt/lfh/edge/` | Edge Caddy: HTTPS, headers, `/api/*` to api, the rest to web. Only service with ports. |
| `env/edge.env.example` | `/opt/lfh/edge/.env` | ACME email, staging basic-auth user and hash, `PROD_SITE`. |
| none | `/opt/lfh/edge/holding/` | The "coming soon" page, copied from the old `lfh-placeholder` container. |
| `compose.yaml` | `/opt/lfh/prod/` and `/opt/lfh/staging/` | One environment: `web`, `api`, `postgres`, and the one-shot jobs `migrate` and `db-bootstrap`. |
| `compose.staging.yaml` | `/opt/lfh/staging/` | Staging CPU and memory limits; turns on the synthetic seeds for `migrate`; pins the API's `APP_ENV` to `staging` and is the only file that passes `STAGING_MAIL_ALLOWLIST` to the API (ADR 0043 Decision 2). |
| `env/prod.env.example`, `env/staging.env.example` | `/opt/lfh/prod/.env`, `/opt/lfh/staging/.env` | Image tag and API settings. |
| `web.Dockerfile`, `api.Dockerfile`, `web/Caddyfile` | none | Image recipes. CI builds them, never the VPS or a workstation. |
| `migrate.Dockerfile`, `db/lfh-db.sh` | none | The database job image: dbmate (pinned, checksum-checked), psql 18, `db/migrations`, `db/seeds`, `bootstrap.sql`, `staff-therapist.sql`, `first-staff-account.sql` and `first-staff-account-undo.sql`. |
| `bootstrap.sql` | inside the `lfh-migrate` image | Database logins and the database, once per environment (section 7). |
| `staff-therapist.sql` | inside the `lfh-migrate` image | The one staff account's therapist record, once per environment, started by the operator from the console (section 9; ADR 0033). |
| `first-staff-account.sql`, `first-staff-account-undo.sql` | inside the `lfh-migrate` image | The first staff account, with no password and no code, and the undo for a wrong address; each started by the operator from the console (section 10; ADR 0034). |
| `deploy/lfh-staging-deploy.sh`, `.service`, `.timer` | `/usr/local/bin/lfh-staging-deploy`, `/etc/systemd/system/` | Staging updates itself (section 6). |

Every `.env` is `chmod 600`, holds the real values and is never committed (§1.11, §2.17). The examples hold placeholders only.

## Images

CI (GitHub Actions) builds `web`, `api` and `migrate` from the repo root with `infra/web.Dockerfile`, `infra/api.Dockerfile` and `infra/migrate.Dockerfile`, tags them with the **full commit SHA** and pushes them to `ghcr.io/<owner>/lfh-web`, `lfh-api` and `lfh-migrate`. Servers only pull (§2.14). Staging and production run the same images; only `.env` differs. The web image holds two builds of the site, and the web container's `LFH_ENV` picks one: `prod` serves the production build (no sample content; no account pages and none of their code in its scripts, `SKILL.md` §3.1), `staging` the staging build (`web.Dockerfile`, `web/Caddyfile`). Approval flags (`NEEDS … APPROVAL`) are not a difference between the two: they show in both until the text is approved (ADR 0029 Decision 3), and production is not released while one remains (§2.7). `IMAGE_TAG` in each `.env` is that full SHA, for all three, so the migrations a server runs always belong to the code it runs.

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
- [ ] The backup job is built and its first restore test is written in `RELEASE.md` (section 8; §2.18, §2.19). `compose.yaml` now includes `postgres`, so production cannot start without a database.
- [ ] Written approval from the clinic owner and from the project owner to go live.
- [ ] Brevo: processor agreement settled and the account owner decided (§16.2, §16.36). Until then production cannot send the request emails.
- [ ] Production answers none of the account routes (`/api/v1/auth`) while accounts are off, built and tested (`SKILL.md` §3.1, ADR 0042). Not built yet. Production always sends by SMTP, so until this is met a direct request could send a code email. The approval of the code-email wording is no longer on this list: it is on the PRD "Done when: Launch 2" list, before accounts open on production (§16.32, ADR 0042).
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

**Production: a new `compose.yaml` first** (ADR 0039). Production uses `compose.yaml` only. If `infra/compose.yaml` changed between the version production runs and the release commit, install it **before the pull** below; otherwise the new images start with the old file. The Chief AI says in the release whether it changed, and gives the release commit SHA (`<SHA>`) and the `sha256` of `compose.yaml` at it. Same rules as section 6: one box at a time, no typed domain names.

1. Download it at the release commit. Replace `<SHA>`; change nothing else:
   ```
   curl -fsSL --create-dirs -o ~/lfh-prod-install/compose-yaml "https://$(printf '%s.%s' raw.githubusercontent com)/rsedilla/lovefaithhope/<SHA>/infra/compose.yaml"
   ```
2. Check it. The value must match the one from the Chief AI. **If it differs, stop here.**
   ```
   sha256sum ~/lfh-prod-install/compose-yaml
   ```
3. Keep the old one, in case you need to go back:
   ```
   cp /opt/lfh/prod/compose.yaml ~/lfh-prod-install/old-compose-yaml
   ```
4. Put the new one in place:
   ```
   sudo install -o root -g root -m 644 ~/lfh-prod-install/compose-yaml /opt/lfh/prod/compose.yaml
   ```
5. Then the commands below. If you roll back (end of this section), put the old file back first:
   ```
   sudo install -o root -g root -m 644 ~/lfh-prod-install/old-compose-yaml /opt/lfh/prod/compose.yaml
   ```
6. Once the release is healthy (section 4) and no rollback is needed, remove the copies:
   ```
   rm -r ~/lfh-prod-install
   ```

```
cd /opt/lfh/staging     # or /opt/lfh/prod
# set IMAGE_TAG=<new full sha> in .env
docker compose pull && docker compose up -d
```

With the database (section 7), staging's order is: pull, database up, pre-deploy dump, `docker compose run --rm migrate`, then `up -d` (§2.15). The script in section 6 does exactly that. Production does not get the database until the backup job exists (section 8).

**Roll back** on production: if a new `compose.yaml` was installed for this release, put the old one back first (step 5 above); then set `IMAGE_TAG` back to the previous SHA and run the same two commands. On staging, the script's rollback (section 6) puts back the images only: it never touches the compose files, which the owner installs outside the run (6.4, "New compose files"). **Migrations are never rolled back**, by the script or by hand (`dbmate rollback` is not used; §12.13). The previous version keeps working on the newer schema, because every migration is expand-then-contract (§12.4). A wrong migration is fixed by a new migration. On staging, a broken database is recreated instead (section 7.6).

## 6. Staging updates itself (once)

A timer on the server checks the latest `main` commit every 3 minutes. When CI has published all three images for it, it pulls them, makes sure the database is up, writes a pre-deploy dump, runs the `migrate` job with the new image, and only then moves staging to that SHA. It waits for `web` and `api` to be healthy and rolls back the images if they are not (`SKILL.md` §2.15, §2.24, ADR 0020). It changes only `IMAGE_TAG` in `/opt/lfh/staging/.env`, and the staging database through `migrate`. Before it pulls, it checks that the server's compose files are the ones at the new SHA; it never installs them itself (ADR 0039, 6.4 "New compose files"). GitHub holds no access to the server.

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
  - `<sha>: healthy, staging updated`: the last update worked. Before it: `pre-deploy dump written` and `migrations applied`.
  - `<sha>: migrate failed; staging keeps <sha>`: the new version's migrations failed. Staging keeps its images, and the SHA is written to `failed-shas` like a failed health check. Migrations that ran before the failing one stay applied. Send the lines to the Chief AI.
  - `database not healthy`, `pre-deploy dump failed` or `migrate did not finish (exit ...: timeout or Docker problem)`: a server problem, not the new version. The script stops and removes a migrate job that ran out of time; the SHA is not written to `failed-shas`, and the next run tries again (migrations already applied stay applied). Check `docker compose ps` in `/opt/lfh/staging`.
  - `latest main <sha> failed before; staging stays on <sha>`: the newest `main` failed its health check and was rolled back. Staging keeps the older version until a new merge to `main`. This line repeats on every run while that is so, but the service itself shows success.
  - `<sha>: the server's compose files do not match <sha> (compose.yaml differs); staging stays on <sha>. Install the compose files from <sha> ...`: the newest `main` changed a compose file and the server still has the old one (ADR 0039). Nothing was changed, and the SHA is **not** written to `failed-shas`. The service shows `failed`, and the line repeats on every run until you install the files. The part in brackets names the file: `compose.yaml`, `compose.staging.yaml` or both, each `differs` or `missing`. What to do: see "New compose files" below.
  - `error: compose file check for <sha> failed: could not download ...`: GitHub could not be reached. Nothing was changed and the next run tries again. If it repeats for an hour, send the lines to the Chief AI.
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
- **Pre-deploy dumps** of the staging database (synthetic data only) are in `/var/lib/lfh-staging-deploy/dumps/`, the newest 3, one per deployed SHA (`before-<sha>.dump`). They are for the Chief AI to look into a failed migration; staging itself is recreated, not restored (section 7.6).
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
- **New compose files** (`SKILL.md` §2.24, ADR 0039). The update never installs a compose file itself: before it pulls, it compares the server's `compose.yaml` and `compose.staging.yaml` with the ones at the new SHA, and stops if one differs (the "do not match" line above). The Chief AI tells you after merging a pull request that changes one, with the merge commit SHA and the two `sha256` values. To install them:
  1. Pause the timer ("Pause" above), then check that no run is busy. This must print `inactive` (or `failed`). If it prints `activating`, a run is busy: wait a minute and run it again.
     ```
     systemctl is-active lfh-staging-deploy.service
     ```
  2. Do section 7.2 steps 1–4 with that merge commit SHA as `<SHA>` (the SHA in the log line is the same commit, or a later one; use the one the Chief AI gives you).
  3. Resume the timer ("Resume" above). The next run (within 3 minutes) deploys the SHA. To see it at once, start one now:
     ```
     sudo systemctl start lfh-staging-deploy.service
     ```
  4. Read what it did; it must end with `<sha>: healthy, staging updated`:
     ```
     sudo journalctl -u lfh-staging-deploy -n 30 --no-pager
     ```
  5. Remove the downloaded copies (the old ones are in there too; keep them until staging is healthy):
     ```
     rm -r ~/lfh-db-install
     ```
  If a later merge changes a compose file again before you install, use the newest merge commit: the update always compares with the newest `main`.
- **Not watched:** the uptime monitor (§2.20) watches only production. If the timer stops, staging quietly stays on an old version; the checks above show it.

### 6.5 Changing the script or the timer later

Changes to `infra/deploy/` do not install themselves (ADR 0020 Decision 3). After such a change is merged:

1. Pause the timer (6.4), then check that no run is busy. This must print `inactive` (or `failed`). If it prints `activating`, a run is busy: wait a minute and run it again.
   ```
   systemctl is-active lfh-staging-deploy.service
   ```
2. Do 6.2 again with the new merge commit SHA and its new `sha256` values.
3. Do 6.3 steps 1–3 (step 3 also when only the script changed; it is harmless), then steps 6–8. Steps 4 and 5 are optional: run them to see the new version work at once.

The database pull request (ADR 0020 Decision 5) changed the script and the service: install them with section 7, which ends with these steps.

The compose-file guard (ADR 0039) changed the script and the service (`TimeoutStartSec` 47 to 50 minutes). Until the new script is installed, the old one runs and does not check the compose files. Install it in this order:

1. Steps 1 and 2 above (pause, busy check, download and check the three files).
2. 6.3 steps 1–3 (script, service and timer files, `daemon-reload`).
3. Only if the same merge also changed a compose file: section 7.2 steps 1–4 with the same merge commit SHA.
4. 6.3 steps 6–8 (resume the timer, check it, remove the downloaded copies). Steps 4 and 5 of 6.3 are optional, as above. If you did item 3, also remove the compose downloads (the old copies are in there too) once staging is healthy (`<sha>: healthy, staging updated` in the journal):
   ```
   rm -r ~/lfh-db-install
   ```

## 7. Staging database (once)

Staging gets its own PostgreSQL (`SKILL.md` §2.9, §2.10, §2.13): a `postgres` container on a private network that only `api` and the database jobs share, with no port on the server. Its data lives in the volume `lfh-staging_pgdata`. This section sets it up, then installs the updated self-update script. **Do it before the Launch 2 API is merged**: that API stops at start-up without a database, and the self-update would roll it back and never try that commit again.

Same rules as section 6: the hPanel web console, signed in as the admin user, **one box at a time** (wait for the prompt before the next), no admin user name, server IP or typed domain names. Every secret is made on the server, straight into `.env`. It shows on screen only in 7.3 step 7, one line at a time while you copy it into the password manager, and never goes in chat or a screenshot.

The Chief AI gives you: the merge commit SHA of the database pull request (`<SHA>` below), and the `sha256` values of `compose.yaml`, `compose.staging.yaml` and the three `infra/deploy/` files at that commit.

### 7.1 Before you start

1. Staging runs that commit already (the self-update brings it within a few minutes of CI). Replace `<SHA>`; this must print `1`. If it prints `0`, wait 5 minutes and check again; still `0` after 20 minutes: stop and send `sudo journalctl -u lfh-staging-deploy -n 30 --no-pager` to the Chief AI.
   ```
   grep -c '^IMAGE_TAG=<SHA>$' /opt/lfh/staging/.env
   ```
2. Pause the self-update:
   ```
   sudo systemctl disable --now lfh-staging-deploy.timer
   ```
3. Check that no run is busy. This must print `inactive` (or `failed`); if it prints `activating`, wait a minute and run it again:
   ```
   systemctl is-active lfh-staging-deploy.service
   ```
4. None of the new settings is in `.env` yet. This must print `0`:
   ```
   grep -cE '^(MIGRATE_IMAGE|POSTGRES_PASSWORD|DB_[A-Z_]+|CODE_HMAC_KEY|RECOVERY_HMAC_KEY|TOTP_ENC_KEY)=' /opt/lfh/staging/.env
   ```

### 7.2 New compose files

1. Download both, at the fixed commit. Replace `<SHA>`; change nothing else:
   ```
   curl -fsSL --create-dirs -o ~/lfh-db-install/compose#1-yaml "https://$(printf '%s.%s' raw.githubusercontent com)/rsedilla/lovefaithhope/<SHA>/infra/compose{,.staging}.yaml"
   ```
2. Check them. It must list `compose-yaml` and `compose.staging-yaml`, each with the value from the Chief AI for `compose.yaml` and `compose.staging.yaml`. **If any differs or a file is missing, stop here.**
   ```
   sha256sum ~/lfh-db-install/*
   ```
3. Keep the old ones, in case you need to go back:
   ```
   cp /opt/lfh/staging/compose.yaml ~/lfh-db-install/old-compose-yaml
   ```
   ```
   cp /opt/lfh/staging/compose.staging.yaml ~/lfh-db-install/old-compose.staging-yaml
   ```
4. Put the new ones in place, one command each:
   ```
   sudo install -o root -g root -m 644 ~/lfh-db-install/compose-yaml /opt/lfh/staging/compose.yaml
   ```
   ```
   sudo install -o root -g root -m 644 ~/lfh-db-install/compose.staging-yaml /opt/lfh/staging/compose.staging.yaml
   ```

### 7.3 New settings in `.env`

Each command adds one line to the end of `/opt/lfh/staging/.env` and prints nothing. The file keeps its mode 600.

1. The database job image, named like the web image:
   ```
   printf 'MIGRATE_IMAGE=%s\n' "$(grep '^WEB_IMAGE=' /opt/lfh/staging/.env | cut -d= -f2- | sed 's/lfh-web$/lfh-migrate/')" >> /opt/lfh/staging/.env
   ```
2. Where the API finds the database:
   ```
   printf 'DB_HOST=postgres\nDB_PORT=5432\nDB_NAME=lfh\n' >> /opt/lfh/staging/.env
   ```
3. The six database passwords, made on the server (64 random hex characters each), one command each:
   ```
   printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'DB_OWNER_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'DB_APP_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'DB_WORKER_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'DB_AUTH_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'DB_BACKUP_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
4. The three API keys for sign-in (`SKILL.md` §3; 32 random bytes each, base64), one command each:
   ```
   printf 'CODE_HMAC_KEY=%s\n' "$(openssl rand -base64 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'RECOVERY_HMAC_KEY=%s\n' "$(openssl rand -base64 32)" >> /opt/lfh/staging/.env
   ```
   ```
   printf 'TOTP_ENC_KEY=%s\n' "$(openssl rand -base64 32)" >> /opt/lfh/staging/.env
   ```
5. Check, without showing a value. Each command prints one number; they must be `6`, `3`, `1` and `0`:
   ```
   grep -cE '^(POSTGRES_PASSWORD|DB_OWNER_PASSWORD|DB_APP_PASSWORD|DB_WORKER_PASSWORD|DB_AUTH_PASSWORD|DB_BACKUP_PASSWORD)=[0-9a-f]{64}$' /opt/lfh/staging/.env
   ```
   ```
   grep -cE '^(CODE_HMAC_KEY|RECOVERY_HMAC_KEY|TOTP_ENC_KEY)=[A-Za-z0-9+/]{43}=$' /opt/lfh/staging/.env
   ```
   ```
   grep -cE '^MIGRATE_IMAGE=.*/lfh-migrate$' /opt/lfh/staging/.env
   ```
   ```
   grep -c CHANGE_ME /opt/lfh/staging/.env
   ```
   If a number is wrong, stop and tell the Chief AI which one (never the file's contents).
6. The mode is still 600. This must print `600`:
   ```
   stat -c %a /opt/lfh/staging/.env
   ```

7. **Copy every new secret into the password manager (required).** ADR 0003 keeps the master copy of every secret there, and after bootstrap the superuser password may live only there (7.4 step 8). Each command prints one line, `NAME=value`; copy the value into an entry named `LFH staging NAME`, then run the next. Never `cat` the whole file, never in chat or a screenshot. One command each:
   ```
   grep '^POSTGRES_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   grep '^DB_OWNER_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   grep '^DB_APP_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   grep '^DB_WORKER_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   grep '^DB_AUTH_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   grep '^DB_BACKUP_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   grep '^CODE_HMAC_KEY=' /opt/lfh/staging/.env
   ```
   ```
   grep '^RECOVERY_HMAC_KEY=' /opt/lfh/staging/.env
   ```
   ```
   grep '^TOTP_ENC_KEY=' /opt/lfh/staging/.env
   ```
   Then clear the screen:
   ```
   clear
   ```
   Section 7.6 (recreating the database) uses the same passwords again; only the superuser password is made new there, if you removed it.

### 7.4 Start the database

Every command starts with `cd /opt/lfh/staging &&`, so each box works on its own.

1. Compose reads the new files. This must print `compose ok`:
   ```
   cd /opt/lfh/staging && docker compose config -q && echo "compose ok"
   ```
2. Pull the database image and the job image:
   ```
   cd /opt/lfh/staging && docker compose pull postgres migrate
   ```
3. Start the database and wait until it is healthy (up to a minute). This must end with `database ok`:
   ```
   cd /opt/lfh/staging && docker compose up -d --wait postgres && echo "database ok"
   ```
4. Create the logins and the database (once only; a second run refuses). This must end with `lfh-db: bootstrap done: logins and database lfh created`:
   ```
   cd /opt/lfh/staging && docker compose run --rm db-bootstrap
   ```
5. Run the migrations and the synthetic staging seeds. This must end with `lfh-db: migrations applied` and `lfh-db: synthetic seeds applied (staging)`:
   ```
   cd /opt/lfh/staging && docker compose run --rm migrate
   ```
6. Restart `api` on the new settings (it joins the database network):
   ```
   cd /opt/lfh/staging && docker compose up -d
   ```
7. Check. Wait a minute, then this must show `postgres`, `api` and `web`, each `Up ... (healthy)`:
   ```
   cd /opt/lfh/staging && docker compose ps --format '{{.Service}} {{.Status}}'
   ```
   If not, stop and send that output to the Chief AI. To go back: put the old compose files back (copy `~/lfh-db-install/old-compose-yaml` and `old-compose.staging-yaml` over the new ones with the commands in 7.2 step 4), then `cd /opt/lfh/staging && docker compose up -d --remove-orphans`.
8. Optional (ADR 0026 Decision 4): remove the superuser password from `.env`. Do this only if 7.3 step 7 put `POSTGRES_PASSWORD` in the password manager. Nothing running needs it: the database only reads it on an empty volume, the self-update's dump runs inside the database container over its own socket (`docker exec`, the allowed admin path, `SKILL.md` §2.10), and `migrate` signs in as `lfh_owner`. Remove the line:
   ```
   sed -i '/^POSTGRES_PASSWORD=/d' /opt/lfh/staging/.env
   ```
   Check. These must print `0`, then `600`, then `compose ok`:
   ```
   grep -c '^POSTGRES_PASSWORD=' /opt/lfh/staging/.env
   ```
   ```
   stat -c %a /opt/lfh/staging/.env
   ```
   ```
   cd /opt/lfh/staging && docker compose config -q && echo "compose ok"
   ```

### 7.5 Install the updated self-update

The script now runs the dump and `migrate` before each switch, so it must be installed again.

1. Do section 6.2 with the same `<SHA>` and the three `infra/deploy/` values from the Chief AI.
2. Do section 6.3 steps 1–8. Step 5 should show no lines from the script (staging already runs the latest `main`) or `<sha>: healthy, staging updated`.
3. Remove the downloaded compose files:
   ```
   rm -r ~/lfh-db-install
   ```

### 7.6 Recreate staging's database

Staging has no backups (`SKILL.md` §2.18). If its database breaks (for example a migration that went wrong half-way), it is recreated with the synthetic seeds (ADR 0020 Decision 5). **Only in `/opt/lfh/staging`; the volume name must say `lfh-staging`. Never on production.**

1. Pause the self-update and check no run is busy (7.1 steps 2–3).
2. Stop staging:
   ```
   cd /opt/lfh/staging && docker compose down
   ```
3. Delete staging's database volume:
   ```
   docker volume rm lfh-staging_pgdata
   ```
4. If you removed the superuser password (7.4 step 8), the new empty volume needs one. This prints `1` if the line is still there; then skip to step 5:
   ```
   grep -c '^POSTGRES_PASSWORD=' /opt/lfh/staging/.env
   ```
   If it printed `0`, make a new one (the old superuser went with the old volume):
   ```
   printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/staging/.env
   ```
   Replace the `LFH staging POSTGRES_PASSWORD` entry in the password manager with the new value (this prints the line; then `clear`):
   ```
   grep '^POSTGRES_PASSWORD=' /opt/lfh/staging/.env
   ```
5. Do 7.4 steps 3–7. All other passwords in `.env` are used again: bootstrap gives the logins the same ones. Afterwards you may do 7.4 step 8 again.
6. If the self-update recorded the SHA as failed, let it try again (section 6.4, "A version that failed"), then resume the timer:
   ```
   sudo systemctl enable --now lfh-staging-deploy.timer
   ```

## 8. Production database and backups (not yet)

Production gets its database only after the backup job exists, because production data needs the nightly encrypted backup, the extra dump before each deploy and the monthly restore test (`SKILL.md` §2.18, §2.19), and none of that is built yet. When it is, production uses section 7 with `/opt/lfh/prod`: its own passwords (and a master copy in the password manager), no seeds (they run only with `LFH_ENV=staging` and `compose.staging.yaml`), and deploys by hand in quiet hours (section 5).

## 9. The staff account's therapist record (once per environment)

Launch 2 has one staff account, and it needs a `therapist` record to be on the calendar (`SKILL.md` §4.1, §4.23). Until it has one, Availability, My calendar and Book for a family show "This page is for a therapist's own schedule". No screen creates the record, so this step does, once on staging and once on production. It is a named one-time setup step, run through the database job as `lfh_owner` (`SKILL.md` §4.7, ADR 0033); nothing is typed into a database prompt.

**Before you run it:**

- The staff account already exists and its role is `admin` (`SKILL.md` §4.23); section 10 creates it. This step creates no account and sets no password.
- Staging runs an image that has the step. If the command below answers `usage: lfh-db [migrate|bootstrap]`, staging is on an older image: wait for the self-update (section 6) and try again.

Same rules as section 6: the hPanel web console, signed in as the admin user, one box at a time.

1. Run it (on production: `/opt/lfh/prod`, in quiet hours). **Keep `--rm`**: while the step runs, Docker's log of that one container holds what you type at the questions, and `--rm` deletes the container and its log when the step ends.
   ```
   cd /opt/lfh/staging && docker compose run --rm migrate staff-therapist
   ```
2. It asks three things. Type each answer and press Enter:
   - `Email of the staff account:` the email she signs in with.
   - `Name that families will see:` the name shown to parents on a booking (`SKILL.md` §4.22).
   - `Give this account its therapist record? Type yes to go on:` type `yes`. Anything else stops with `stopped; nothing changed`.

   The two values go straight to the database. They are in no file in the repository or the server folders, no command line and no shell history, and the step never prints them back. The only copy outside the database is that container's log, which lives until the container is removed (step 4). If the console changes the email as you type it, stop (type `no` at the third question) and tell the Chief AI.
3. Read the last line. Good results:
   - `lfh-db: staff-therapist: therapist record created: yes; services linked now: 5; services linked in total: 5` (the numbers depend on the booking types in that database): done.
   - `... created: no (already there); services linked now: 0; ...`: it was done before, and nothing changed. Running it twice is safe.
   - An extra line `no booking type to link yet; run this again once booking types exist`: the record was made, but the database has no booking types (a new production database). Run the same command again after they are entered.
4. Check that no job container of **this environment** is left. A container stays behind only if the console dropped or the browser tab closed in the middle of the step. The commands name the Compose project (`COMPOSE_PROJECT_NAME` in that environment's `.env`), so they never match the other environment's jobs. On staging this must print nothing:
   ```
   docker ps -aq --filter label=com.docker.compose.project=lfh-staging --filter label=com.docker.compose.oneoff=True --filter label=com.docker.compose.service=migrate
   ```
   On production, use `lfh-prod` in place of `lfh-staging`, here and in the next command.

   If it prints an ID on staging, first check that the self-update is not busy with its own `migrate` (section 7.1 step 3 must print `inactive` or `failed`); production has no self-update. Then remove the leftover, which also deletes its log, and run the check again:
   ```
   docker ps -aq --filter label=com.docker.compose.project=lfh-staging --filter label=com.docker.compose.oneoff=True --filter label=com.docker.compose.service=migrate | xargs -r docker rm -f
   ```
   Then run step 1 again if the step did not reach its last line; a second run is safe.
5. Write the date, the environment and the step name (`staff-therapist`) in `RELEASE.md` (ADR 0033 Decision 2 and 3).
6. She then signs in, sets her weekly hours and her meeting link on Availability. This step sets neither.

**What it does.** For that one admin account: one `lfh.therapist` row, and one `lfh.therapist_booking_type` row for every active booking type that seats one client and is not a class (`SKILL.md` §5.30). It never changes a row that is already there: not the display name, and not a service link that was switched off. A later run only adds links for booking types added since. The change log records each new row (§10.2), labelled with the job's login.

**Refusals.** Each ends with `lfh-db: staff-therapist: refused or failed; nothing changed`, and the line above it says why. Nothing is saved in any of these cases:

| The line says | What to do |
|---|---|
| `no account has that email` | Check the email for a typing mistake, or create the account first. |
| `that account is disabled or erased` | Tell the Chief AI. |
| `that account is a parent account, not staff` | Wrong account. A parent account never gets a therapist record. |
| `that account is not an admin account` | Wrong account. Only the one staff account, an admin, gets its record this way (`SKILL.md` §4.23). |
| `more than one account has that email` | Tell the Chief AI (the database should not allow this). |
| `the display name must be 1 to 120 characters` | Run it again with a shorter name. |
| `no terminal to ask at; set STAFF_EMAIL and STAFF_DISPLAY_NAME` | Run it from the console, not from a script. |

**Without a terminal** (tests, CI), the two values come from the job's environment instead: `STAFF_EMAIL` and `STAFF_DISPLAY_NAME`. Do not use that on the server: a value typed on a command line stays in the shell history.

**Undo.** There is no undo command, and the record is not deleted by hand: appointments, weekly hours and the change log point to it. A record nobody uses does nothing on its own.

- Staging, wrong account or wrong name: recreate the database (7.6) and run the step again.
- Production: tell the Chief AI. The fix is a reviewed change, never a hand edit of the database.

## 10. The first staff account (once per environment)

Launch 2 has one staff account: the clinic owner's, with role `admin` (`SKILL.md` §4.23). Only an admin can create a staff account in the app, and a new database has no admin, so this step creates that one account. It is a named one-time setup step, run through the database job as `lfh_owner` (`SKILL.md` §4.7, ADR 0033, ADR 0034); nothing is typed into a database prompt. Section 9 (her therapist record) comes after it.

**What it does not do.** It sets no password and it creates, shows and stores no code. She sets her first password herself, with a 6-digit code that goes only to her email: she opens the site, chooses "Forgot your password?" and types her email (`SKILL.md` §3.15, ADR 0035). Nobody at the server ever sees a code.

**Before you run it:**

- **Staging: a test inbox, never hers.** On staging, type a dedicated test email address the project owner owns (not a personal address), never the clinic owner's or any other real person's, and a made-up display name. Her address is typed only on production (`SKILL.md` §2.13, ADR 0041).
- **The first code cannot arrive yet.** The outbox worker that sends code emails is built (ADR 0038), but it runs only with `MAIL_TRANSPORT=smtp`, which needs the clinic's Brevo account and the sending-domain records (ADR 0037), and the screens for the first password and the authenticator app are not built. On staging it also waits for the three conditions of ADR 0043 (`SKILL.md` §2.13, listed under "Notes" below): until they are all true, staging keeps `MAIL_TRANSPORT=memory` and sends nothing. Until then the account can be created but not used.
- Production: you have her email address exactly, from her, in writing. Staging: you have the project owner's dedicated test address. The step never shows what you typed, so it asks for the email twice.
- The environment runs an image that has the step. If the command below answers `usage: lfh-db [migrate|bootstrap|staff-therapist]`, it is on an older image.

Same rules as section 6: the hPanel web console, signed in as the admin user, one box at a time.

1. Run it. **Keep `--rm`**: while the step runs, Docker's log of that one container holds what you type at the questions, and `--rm` deletes the container and its log when the step ends.

   Staging:
   ```
   cd /opt/lfh/staging && docker compose run --rm migrate first-staff-account
   ```
   Production, in quiet hours:
   ```
   cd /opt/lfh/prod && docker compose run --rm migrate first-staff-account
   ```
2. It asks four things. Type each answer and press Enter:
   - `Email the staff account will sign in with:` her email (production) or the project owner's dedicated test address (staging).
   - `The same email again:` the same email, typed again, not pasted from the line above.
   - `Her name on the account:` her name (production) or a made-up name (staging), 1 to 120 characters.
   - `Create the first staff account on production? Type yes to go on:` check that it names the environment you mean, then type `yes`. Anything else stops with `stopped; nothing changed`.

   The values go straight to the database. They are in no file in the repository or the server folders, no command line and no shell history, and the step never prints them back. The only copy outside the database is that container's log, which lives until the container is removed (step 4).
3. Read the last line. Good results:
   - `lfh-db: first-staff-account: first staff account created: yes`: done.
   - `lfh-db: first-staff-account: first staff account created: no (already there)`: an account with that email, still waiting for its first password, was already there, and nothing changed. Running it twice is safe.
4. Check that no job container of this environment is left, exactly as in section 9 step 4.
5. Write the date, the environment and the step name (`first-staff-account`) in `RELEASE.md` (ADR 0033 Decision 2 and 3). Do not write the email there.
6. Then run section 9 (`staff-therapist`) for the same email.

**What it does.** One `lfh.app_user` row: role `admin`, status `pending_verification`, the email (stored trimmed, in lower case) and the name, no password. Nothing else: no code, no session, no therapist record. The change log records the new row (§10.2), labelled with the job's login.

**Refusals.** Each ends with `lfh-db: first-staff-account: refused or failed; nothing changed`, and the line above it says why. Nothing is saved in any of these cases:

| The line says | What to do |
|---|---|
| `LFH_ENV is not prod or staging` | The environment's `.env` has no `LFH_ENV`, or another value. Tell the Chief AI; do not set it by hand on the command line. |
| `the two emails are not the same` | A typing mistake in one of them. Run it again. |
| `the email is empty`, `the email was not given a second time`, `the display name is empty` or `holds a control character` (these end with `nothing changed` only) | An answer was left empty, or the console added a stray key. Run it again. |
| `that does not look like an email address` | Run it again with the full address. |
| `the display name must be 1 to 120 characters` | Run it again with a shorter name. |
| `that email is already in use by another account` | The email belongs to an account that is not a waiting admin account: a parent, a staff account that already has a password, or one that was disabled (also by the undo below). The step never switches an account back on. Tell the Chief AI. |
| `a staff account already exists` | Production only: there is already a staff account, whatever its email. Production has one (`SKILL.md` §4.23). If it was made with a wrong address and nobody has set its password, use the undo below first. Otherwise tell the Chief AI. |
| `no terminal to ask at; set STAFF_EMAIL, STAFF_EMAIL_AGAIN and STAFF_DISPLAY_NAME` | Run it from the console, not from a script. |

On production an account does not count as "a staff account already exists" when it is erased, or when it is disabled and never had a password. On staging the seeded staff accounts are synthetic and cannot sign in, so only an email in use is refused.

**Without a terminal** (tests, CI), the values come from the job's environment instead: `STAFF_EMAIL`, `STAFF_EMAIL_AGAIN` and `STAFF_DISPLAY_NAME`. Do not use that on the server: a value typed on a command line stays in the shell history.

### 10.1 Undo: a wrong address

If the account was created with a wrong email, somebody else could receive its first code. The undo is a separate step. It asks for no email: it disables **every** staff account that nobody has claimed yet (still waiting for its first password, none set), so none of them can be claimed. On production that is at most one account. It never touches an account that has a password, a parent account, or one already disabled or erased, and it deletes nothing: the row stays (`SKILL.md` §12.13).

1. Run it. Keep `--rm`.

   Staging:
   ```
   cd /opt/lfh/staging && docker compose run --rm migrate first-staff-account-undo
   ```
   Production:
   ```
   cd /opt/lfh/prod && docker compose run --rm migrate first-staff-account-undo
   ```
2. It asks one thing: `Disable every staff account on production that nobody has claimed yet? Type disable to go on:` (on staging it names staging). Check the environment it names, then type `disable`. Anything else stops with `lfh-db: first-staff-account-undo: stopped; nothing changed`.
3. Read the last line:
   - `lfh-db: first-staff-account-undo: unclaimed staff accounts disabled: 1`: done.
   - `... disabled: 0`: there was nothing to disable (it was done before, or she has already set her password). Running it twice is safe.
4. Check that no job container is left (section 9 step 4), and write the date, the environment and the step name (`first-staff-account-undo`) in `RELEASE.md`.
5. Run `first-staff-account` again with the right email. The wrong address stays taken by its disabled account, so the same wrong address cannot be used again.

A refusal ends with `lfh-db: first-staff-account-undo: refused or failed; nothing changed` or `stopped; nothing changed`. `LFH_ENV is not prod or staging` and `no terminal to ask at; set FIRST_STAFF_UNDO_CONFIRM` mean the same as above. Without a terminal (tests), the confirmation comes from `FIRST_STAFF_UNDO_CONFIRM=disable`.

**What the undo cannot do.** It does not take back a code email that was already sent to the wrong address; that code is useless once the account is disabled, because no first password can be set on a disabled account. A code email that is still queued for the disabled account is not sent: the undo does not remove the row, but the outbox worker checks the account just before sending, sends nothing to a disabled account and ends the row with its code cleared (`SKILL.md` §8.24, ADR 0038). Where no worker runs (`MAIL_TRANSPORT=memory`) the row stays queued, and the code in it is dead for the same reason. It is not a way to remove an account that has a password: that is a reviewed change, never a hand edit of the database. There is no undo of the undo: a disabled account is not switched back on by any step here.

## Notes

- Logs: Docker logs rotate at 10 MB x 5 files per container. Caddy access logs (they hold IP addresses) are in the `lfh_caddy_logs` volume: a new file every 24 hours, and rolled files older than 14 days are deleted. The 14 days are `NEEDS CLINIC APPROVAL` (§10.9, §16.27). Caddy rolls on the first request after the 24 hours, so an entry can live up to about a day longer; the uptime monitor (§2.20) keeps requests coming. Both Caddy logs (the access log and Caddy's own log in `docker logs`) cut the query string from the request address and the Referer header, because a search sends a name as `?q=` (`infra/test/caddy-log-check.sh`). The API logs no names, emails or phone numbers (§10.8).
- Staging uses `MAIL_TRANSPORT=memory`, so it sends no email: code emails stay queued and the API logs `outbox.not_started` once at start-up. It keeps `memory` and sends nothing until all three ADR 0043 conditions are true (`SKILL.md` §2.13):
  - the clinic owner has agreed (done 2026-12-12, ADR 0043 history);
  - the clinic's Brevo account, its sending-domain records and a staging-only SMTP key exist (ADR 0037);
  - the recipient list that limits staging to the test address (`STAGING_MAIL_ALLOWLIST`, next point) is built and tested.

  The staging SMTP key is separate from production's, so it can be revoked without touching production. It is typed only on the server, like every secret (`SKILL.md` §2.17).
- The staging recipient list, `STAGING_MAIL_ALLOWLIST` (ADR 0043 Decision 2, `SKILL.md` §2.13). In the staging `.env`, a comma-separated list of the addresses staging may email: the project owner's test address, and `CLINIC_INBOX` too if staging should receive the form emails. At most 10 addresses, each one plain address; spaces around them are ignored and case does not matter. Never a clinic, family or other real person's address, and never written in the repository (the example file has `CHANGE_ME@example.invalid`).
  - **It fails closed.** With `APP_ENV=staging` and `MAIL_TRANSPORT=smtp`, the API refuses to start if the list is missing, empty or has an entry that is not one address (`STAGING_MAIL_ALLOWLIST is required ...` or `... entry N must be one plain email address` in `docker compose logs api`; the message never shows the value). With `memory` it is not required, since nothing is sent.
  - **Production refuses it.** With `APP_ENV=production` the API does not start if the setting is present at all, even empty. Only `compose.staging.yaml` passes it to the API, so the production `.env` never needs it.
  - **What happens to other email.** A code email to an address not on the list is never handed to the mail server: its outbox row ends `cancelled` with its code cleared, and the log has `outbox.cancelled` with `"reason":"not_on_staging_list"` and no address. Every other send (the assessment request form's emails, which do not use the outbox) goes through the same check: it is not sent, and the log has `mail.not_sent` with the same reason. A form whose clinic email is refused answers "Your request wasn't sent", so put `CLINIC_INBOX` on the list to test the form.
  - After changing the list: `docker compose up -d api` in `/opt/lfh/staging`, so the API reads it again. `compose.staging.yaml` gained the line that passes it; install the release's copy on the server first (ADR 0039), or the API never sees the list and, with `smtp`, refuses to start.
- In the staging `.env`, `CLINIC_INBOX` is a test address the project owner owns, never the clinic's inbox. It is the Reply-To of staging email (`SKILL.md` §2.13, ADR 0043).
- Code emails (ADR 0038, `SKILL.md` §8.24). With `MAIL_TRANSPORT=smtp` the API runs the outbox worker on the `lfh_worker` login, so `.env` must hold `DB_WORKER_PASSWORD` (the API refuses to start without it) as well as the four `SMTP_` values. The worker sends six kinds (`CODE_EMAIL_KINDS` in `apps/api/src/notifications/code-emails.ts`): the four code emails (`verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`) and two notices with no code (`change_email_notice`, and `recovery_codes_notice` from ADR 0045). It looks for queued rows of these kinds every 10 seconds. A code email is sent only while its code still works (15 minutes) and only if the account still fits it; otherwise the row ends as `cancelled` or `failed` with the code cleared. So on the day `memory` is switched to `smtp`, older queued code emails are ended, not sent late. A notice is tried for up to 24 hours (§8.6) and is never replaced by a newer row; `recovery_codes_notice` is sent to any account that is not erased. Every other kind of email stays queued until build plan row 7.
- Watching these emails: the API log has one line per email (`outbox.sent`, `outbox.retry`, `outbox.failed`, `outbox.cancelled`) with the outbox row ID, the kind and a short error code such as `smtp_550`, never an address, a code or the mail server's reply text (§10.8). Every 5 minutes `outbox.stats` gives the counts since start-up (sent, failed, retries, cancelled) and how many email rows of those six kinds are still `pending` or `sending` and how old the oldest of them is (§8.7). Other kinds are not counted. There is no screen for failed emails yet (build plan row 7).
- The fee list (`FEE_LIST_JSON`) stays empty until the clinic owner approves the amounts (§14.5, §16.64).
- The CSP is sent by the edge Caddy. Each page also carries a stricter CSP meta tag, with hashes of its own inline scripts, written at build time (`apps/web/scripts/csp.mjs`).
- Staging answers `/robots.txt` with `Disallow: /` and sends `X-Robots-Tag: noindex, nofollow`.
