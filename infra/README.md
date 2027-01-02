# infra: how the site runs on the VPS

Launch 1 runs three containers behind one Caddy: `web` (the static site), `api` (the request form) and the edge `caddy`. Launch 2 adds `postgres` and the one-shot `migrate` job (section 7), and the one-time step for the staff account's therapist record (section 9). Production's backups, restore test and restore are one-shot jobs too (section 8; `SKILL.md` §2.18, §2.19, ADR 0058). The rules are in `SKILL.md` §2 and the order of work is the `lfh-deploy` runbook (`.claude/skills/lfh-deploy`); this file only gives the commands.

## Files

| Repo file | On the server | What it is |
|---|---|---|
| `caddy/compose.yaml`, `caddy/Caddyfile` | `/opt/lfh/edge/` | Edge Caddy: HTTPS, headers, `/api/*` to api, the rest to web. Only service with ports. While production shows the holding page, the staging update installs the `Caddyfile` from `main` itself (section 6, ADR 0049); once the real site is open, it changes only with a planned release (section 5, ADR 0075). `compose.yaml` stays a hand install. |
| `env/edge.env.example` | `/opt/lfh/edge/.env` | ACME email, staging basic-auth user and hash, `PROD_SITE` (also tells the staging update whether it may install the `Caddyfile`, ADR 0075). |
| none | `/opt/lfh/edge/holding/` | The "coming soon" page, copied from the old `lfh-placeholder` container. |
| `compose.yaml` | `/opt/lfh/prod/` and `/opt/lfh/staging/` | One environment: `web`, `api`, `postgres`, and the one-shot jobs `migrate`, `db-bootstrap`, `backup` and `restore` (the last two run on production only). Keeps accounts off (`LFH_ACCOUNTS`, `SKILL.md` §3.1, ADR 0042). |
| `compose.staging.yaml` | `/opt/lfh/staging/` | Staging CPU and memory limits; turns on accounts (`LFH_ACCOUNTS`) and the synthetic seeds for `migrate`; pins the API's `APP_ENV` to `staging` and is the only file that passes `STAGING_MAIL_ALLOWLIST` to the API (ADR 0043 Decision 2). |
| `env/prod.env.example`, `env/staging.env.example` | `/opt/lfh/prod/.env`, `/opt/lfh/staging/.env` | Image tag, API and database settings; production's also the backup settings (section 8). |
| `web.Dockerfile`, `api.Dockerfile`, `web/Caddyfile` | none | Image recipes. CI builds them, never the VPS or a workstation. |
| `migrate.Dockerfile`, `db/lfh-db.sh` | none | The database job image: dbmate (pinned, checksum-checked), psql 18, `db/migrations`, `db/seeds`, `bootstrap.sql`, `staff-therapist.sql`, `first-staff-account.sql` and `first-staff-account-undo.sql`. |
| `backup/lfh-backup.sh`, `backup/restore-*.sql` | inside the `lfh-migrate` image, with restic (pinned, checksum-checked) | Backups, the monthly restore test and a real restore (section 8; ADR 0058). `restore-cleanup.sql` ends sessions, codes, open parent invites and unsent emails after a restore; `restore-checks.sql` and `restore-app-check.sql` check the result. |
| `backup/lfh-backup-nightly.*`, `backup/lfh-backup-restore-test.*` | `/etc/systemd/system/` | Production's nightly backup and monthly restore test timers (section 8.4). |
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
4. DNS: `lfhspeechtherapy.com`, `www` and `staging` point to the VPS (done 2026-12-07, see `STATUS.md`). IPv4 only: do not add an `AAAA` (IPv6) record before the per-IP limits are ready for it (`SKILL.md` §3.18, ADR 0069).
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
- [ ] Backups run on production: 8.1 to 8.4 are done, the first restore test passed there and is written in `RELEASE.md`, and Healthchecks.io got a heartbeat and its test alert reached both owners (section 8; §2.18, §2.19). `compose.yaml` includes `postgres`, so production cannot start without its database. Section 8 needs step 1 below first (the files and `.env`); it starts only the database, not the site. At Launch 1 this database holds no family data (accounts are off, and form requests are not stored), so the database retention periods (§16.27) gate Launch 2, not this step (PRD; ADR 0059).
- [ ] The clinic owner approved keeping visitor access logs for 14 days (§10.9, §16.27, ADR 0059). They hold IP addresses from the first day the site is open.
- [ ] The clinic owner decided how long the clinic keeps the request emails (§16.95).
- [ ] Written approval from the clinic owner and from the project owner to go live.
- [ ] The email service, Amazon SES (§2.22, ADR 0064; steps in `email-service-setup.md` at the repository root): the clinic owner opened the Amazon account and accepted its agreement (§16.36), Amazon approved production access, a real test email showed that tracking is off (§16.39), and a test notice of undelivered email reached both of the clinic owner's inboxes (§8.26, §16.99). Until then production cannot send the request emails.
- [ ] The clinic owner decided under what agreement the project owner holds the clinic's data while the server is in their account (§16.4, `clinic-questions.md` item 111).
- [ ] The request form's spam counter and double-send check forget their entries on time (one hour after the last counted request, 24 hours), as the privacy notice says. Built (`apps/api/src/common/memory-sweeper.ts`, tested in `apps/api/test/memory-sweeper.test.ts`): check that the release includes it.
- [ ] Production answers none of the account routes while accounts are off (`SKILL.md` §3.1, ADR 0042). Built and tested: `compose.yaml` fixes `LFH_ACCOUNTS` to `off`, and the API then serves only `/api/v1/health` and `/api/v1/assessment-requests` (`apps/api/test/accounts-off.test.ts`, `infra/test/compose-check.sh`). Step 3 below confirms it on the server before the site opens. The approval of the code-email wording is no longer on this list: it is on the PRD "Done when: Launch 2" list, before accounts open on production (§16.32, ADR 0042).
- [ ] Logo and PWA icons approved. The current icons are an interim crop of `logo.png`, fine for staging only (§16.33).
- [ ] The Facebook Messenger (`m.me`) link confirmed by the clinic (it carries a `NEEDS CLINIC APPROVAL` flag on the contact page).
- [ ] The server runs the staging update that leaves the edge `Caddyfile` alone once the real site is open (`SKILL.md` §2.24, §16.80, ADR 0075). An older one would keep installing it. This value must match the one from the Chief AI, read from git with `git show <SHA>:infra/deploy/lfh-staging-deploy.sh | sha256sum`; if it differs, do 6.5 first:
  ```
  sha256sum /usr/local/bin/lfh-staging-deploy
  ```
- [ ] The IPv6 check below is done: no way in over IPv6, or the per-IP limits are ready for it (`SKILL.md` §3.18, ADR 0069).
- [ ] The PRD's "Done when: Launch 1" items (`03 Release Plan (PRD).md`), in particular:
  - clinical copy approved by the SLP, and the FR-07a pages (Vision and Mission, Our Story, Learning Center, Testimonials, Join our team) marked `SLP APPROVED`;
  - the privacy notice approved by the clinic owner and published;
  - every approval flag still visible on the site accepted by the owner in writing.

**IPv6 check (`SKILL.md` §3.18, ADR 0069).** It only reads. On the server:

```
ip -6 addr show scope global
```

- Nothing printed: the server has no public IPv6 address. Write the date and "none" in `STATUS.md`.
- An `inet6` line printed: the server may have one (an address starting with `fc` or `fd` is private). Stop here and give the result to the Chief AI, who finds out from outside whether ports 80 and 443 answer on it. If they do, that way in is closed; or the per-IP limits are changed and a test from outside shows that the API gets each visitor's real address (ADR 0069 Decision 4).

The Chief AI also checks, from any computer, that the three names (`lfhspeechtherapy.com`, `www` and `staging`) still have no `AAAA` record. For each name the answer must show no IPv6 address:

```
nslookup -type=AAAA lfhspeechtherapy.com 1.1.1.1
```

Then, in quiet hours:

1. Type the production files into `/opt/lfh/prod/`, fill `.env` from `env/prod.env.example`, `chmod 600 .env`. Then do 8.1 to 8.4, if they are not done yet.
2. Start production:
   ```
   cd /opt/lfh/prod && docker compose pull && docker compose up -d
   ```
3. Check that accounts are off, while the edge still shows the holding page. Wait until `docker compose ps` shows `api` as `healthy`, then:
   ```
   cd /opt/lfh/prod && docker compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/v1/auth/session').then(r=>console.log(r.status))"
   ```
   It must print `404`. It sends no email and writes nothing. **If it prints `401`, accounts are on: stop here**, do not go on to step 4, and tell the Chief AI.
4. Open the site, one box at a time.
   - Pause the staging update, so it does not change the edge while you do:
     ```
     sudo systemctl disable --now lfh-staging-deploy.timer
     ```
     Check that no run is busy. This must print `inactive` (or `failed`); if it prints `activating`, wait a minute and run it again:
     ```
     systemctl is-active lfh-staging-deploy.service
     ```
   - Check that the edge has the `Caddyfile` of the release commit. The value must match the one from the Chief AI. **If it differs, do not open the site yet:** first do "Production: a new edge `Caddyfile`" in section 5, still on the holding page (the real-site checks there do not apply yet), then run this again.
     ```
     sha256sum /opt/lfh/edge/Caddyfile
     ```
   - In `/opt/lfh/edge/.env` change the `PROD_SITE` line to exactly `PROD_SITE=site`. This must print `1`:
     ```
     grep -cx 'PROD_SITE=site' /opt/lfh/edge/.env
     ```
     And this must print `1` too (no second line):
     ```
     grep -vE '^ *#' /opt/lfh/edge/.env | grep -c PROD_SITE
     ```
   - Check the Caddyfile with the real values before the edge uses it. `docker compose run` uses the same pinned image, `.env` and mounts as the edge, and publishes no ports:
     ```
     cd /opt/lfh/edge && docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
     ```
     It must end with `Valid configuration`. **If it fails, do not recreate the edge:** set `PROD_SITE=holding` again, resume the timer (the last box of step 5), and send the error to the Chief AI; the running edge keeps serving the holding page.
   - Only when it is valid, restart the edge with it:
     ```
     cd /opt/lfh/edge && docker compose up -d --force-recreate
     ```
5. Run the checks in section 4. **To go back to the holding page,** now or later, set `PROD_SITE=holding` and run the last command of step 4 again, straight away: nothing has to be paused first. The staging update then installs the edge `Caddyfile` from `main` again, from the next new version on. Before the site opens again, do step 4 again from its start.

   When the site is open and the checks are good, or you went back, resume the staging update:
   ```
   sudo systemctl enable --now lfh-staging-deploy.timer
   ```
6. The same day, in the clinic's UptimeRobot account (8.1): add two HTTP checks, every 5 minutes, for `https://lfhspeechtherapy.com/` and `https://lfhspeechtherapy.com/api/v1/health`. Wait until both show as up, send a test alert, and confirm that both owners got it. Until then nothing outside the server watches the site.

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

Expected: `{"status":"ok"}`. And, until Launch 2, that accounts are off (`SKILL.md` §3.1):

```
curl -s -o /dev/null -w '%{http_code}\n' https://lfhspeechtherapy.com/api/v1/auth/session
```

Expected: `404`. `401` means accounts are on.

Right after the site opens (section 3), also check "Add to Home Screen" on one Android phone and one iPhone, because staging can't show it behind its password. Open `https://lfhspeechtherapy.com`, add it to the home screen, then open it from there. Expected: the clinic's icon and name, and the site opens without the browser's address bar. If not, go back to the holding page first (section 3 step 5), then tell the Chief AI.

## 5. Release a new version

Staging gets every merge to `main`. Production only after QA GO and clinic approval, in quiet hours (§2.15, §2.16; `lfh-deploy` §3).

**Staging updates itself** once section 6 is installed: within a few minutes of CI publishing both images for a new `main` commit (§2.24). The commands below stay for production, and for staging only as a fallback. **Before changing staging by hand, pause the timer** (section 6.4, "Pause"), or the next run may move staging again to the latest `main`. Resume it when you are done.

**Production: a new `compose.yaml` first** (ADR 0039). Production uses `compose.yaml` only. If `infra/compose.yaml` changed between the version production runs and the release commit, install it **before the pull** below; otherwise the new images start with the old file. The Chief AI says in the release whether it changed, and gives the release commit SHA (`<SHA>`) and two `sha256` values: the **new** one (`compose.yaml` at that commit) and the **old** one (the file production runs now). Same rules as section 6: one box at a time, no typed domain names.

1. Download it at the release commit. Replace `<SHA>`; change nothing else:
   ```
   curl -fsSL --create-dirs -o ~/lfh-prod-install/compose-yaml "https://$(printf '%s.%s' raw.githubusercontent com)/rsedilla/lovefaithhope/<SHA>/infra/compose.yaml"
   ```
2. Check it. It must show the **new** value. **If it differs, stop here.**
   ```
   sha256sum ~/lfh-prod-install/compose-yaml
   ```
3. Look at the live file first:
   ```
   sha256sum /opt/lfh/prod/compose.yaml
   ```
   - The **old** value: go on below.
   - The **new** value: the file is already in place, from an earlier try. Go back to step 2 of the release below.
   - Anything else: stop here and tell the Chief AI.

   Keep the old file, in case you need to go back. The copy's name ends with the first 12 characters of its own `sha256`, so no later copy can overwrite it with another file. This must print `kept`:
   ```
   test -s /opt/lfh/prod/compose.yaml && cat /opt/lfh/prod/compose.yaml > ~/lfh-prod-install/compose-yaml-$(sha256sum < /opt/lfh/prod/compose.yaml | cut -c1-12) && echo kept
   ```
   Check the copies. One line must show the whole **old** value, with its first 12 characters at the end of the name. Lines from earlier releases may be there too. **If that line is not there, stop here.**
   ```
   sha256sum ~/lfh-prod-install/compose-yaml-*
   ```
4. Put the new one in place. It writes nothing if the downloaded file is missing or empty. It must print `written`:
   ```
   test -s ~/lfh-prod-install/compose-yaml && sudo install -o root -g root -m 644 ~/lfh-prod-install/compose-yaml /opt/lfh/prod/compose.yaml && echo written
   ```
   Check the live file, whatever the last command printed:
   ```
   sha256sum /opt/lfh/prod/compose.yaml
   ```
   - The **new** value: go back to step 2 of the release below. Leave the folder `~/lfh-prod-install` as it is, also after a good release: a later rollback needs the old copy.
   - The **old** value: nothing was written. Start again at step 1.
   - Anything else: do step 5, then stop and tell the Chief AI.
5. **To put the old one back,** now or later. Replace `<OLD12>` with the first 12 characters of this file's **old** value (the Chief AI gives them). It writes nothing if that copy is missing or empty. It must print `written`:
   ```
   test -s ~/lfh-prod-install/compose-yaml-<OLD12> && sudo install -o root -g root -m 644 ~/lfh-prod-install/compose-yaml-<OLD12> /opt/lfh/prod/compose.yaml && echo written
   ```
   Check the live file. It must show the whole **old** value:
   ```
   sha256sum /opt/lfh/prod/compose.yaml
   ```
   **If it did not print `written`, or the value differs, do not run any `docker compose` command in `/opt/lfh/prod`:** what is running keeps running. Tell the Chief AI. If the copy is gone or wrong, the same file comes from the repository: do steps 1, 2 and 4 with the commit SHA of the **previous** release of this file and the **old** value (the Chief AI gives both) in place of the new ones, and go on only when the live file shows the old value.

**Production: a new edge `Caddyfile`** (`SKILL.md` §2.15, ADR 0075). Once the real site is open, the staging update leaves this file alone, so it changes only here. Do this only if `infra/caddy/Caddyfile` at the release commit differs from the one the edge runs. The Chief AI says in the release whether it does, and gives the release commit SHA (`<SHA>`) and two `sha256` values: the **new** one (the file at that commit) and the **old** one (the file the edge runs now). Staging and production share this file, so **a change that only staging needs is also a production release**, with everything that asks for (§2.16).

By default it goes in **last**, once the new version is healthy (step 7 of the release below), so a fault has one clear cause. The Chief AI says so in the release if it must go in first. In quiet hours, one box at a time, no typed domain names. The staging update does not need a pause.

1. Download it at the release commit. Replace `<SHA>`; change nothing else:
   ```
   curl -fsSL --create-dirs -o ~/lfh-edge-install/new-caddyfile "https://$(printf '%s.%s' raw.githubusercontent com)/rsedilla/lovefaithhope/<SHA>/infra/caddy/Caddyfile"
   ```
2. Check it. The value must match the one from the Chief AI. **If it differs, stop here.**
   ```
   sha256sum ~/lfh-edge-install/new-caddyfile
   ```
3. Look at the live file first:
   ```
   sha256sum /opt/lfh/edge/Caddyfile
   ```
   - The **old** value: go on below.
   - The **new** value: the file is already in place, from an earlier try. Go to step 6.
   - Anything else: stop here and tell the Chief AI.

   Keep the old file, in case you need to go back. The copy's name ends with the first 12 characters of its own `sha256`, so no later copy can overwrite it with another file. This must print `kept`:
   ```
   test -s /opt/lfh/edge/Caddyfile && cat /opt/lfh/edge/Caddyfile > ~/lfh-edge-install/caddyfile-$(sha256sum < /opt/lfh/edge/Caddyfile | cut -c1-12) && echo kept
   ```
   Check the copies. One line must show the whole **old** value, with its first 12 characters at the end of the name. Lines from earlier releases may be there too. **If that line is not there, stop here.**
   ```
   sha256sum ~/lfh-edge-install/caddyfile-*
   ```
4. Make the new one readable by the edge container (it holds nothing secret, it is in the repository):
   ```
   chmod 644 ~/lfh-edge-install/new-caddyfile
   ```
   Check it with the edge's own image, `.env` and mounts. The new file is mounted beside the live one, never over it, so nothing changes yet. It must end with `Valid configuration`. **If not, stop here** and send the error to the Chief AI.
   ```
   cd /opt/lfh/edge && docker compose run --rm --no-deps -v "$HOME/lfh-edge-install/new-caddyfile:/etc/caddy/Caddyfile.candidate:ro" caddy caddy validate --config /etc/caddy/Caddyfile.candidate --adapter caddyfile
   ```
5. Write it over the live file **in place** with `cat`, never `cp`, `mv` or `install`: the edge has this one file mounted, and would keep the old one if the file were replaced. It writes nothing if the downloaded file is missing or empty. It must print `written`:
   ```
   test -s ~/lfh-edge-install/new-caddyfile && cat ~/lfh-edge-install/new-caddyfile > /opt/lfh/edge/Caddyfile && echo written
   ```
   Check the live file, whatever the last command printed:
   ```
   sha256sum /opt/lfh/edge/Caddyfile
   ```
   - The **new** value: go on.
   - The **old** value: nothing was written and the edge is as it was. Do not do step 6; start again at step 1.
   - Anything else: do step 8.
6. Make the running edge read it, without a restart. If it prints an error, the edge keeps running the old settings: do step 8.
   ```
   cd /opt/lfh/edge && docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
   Only if the Chief AI says the new file needs a new value in `/opt/lfh/edge/.env`: add that value before step 4, and use this instead of the reload, because a reload never sees a new `.env` value. The sites are down for a few seconds:
   ```
   cd /opt/lfh/edge && docker compose up -d --force-recreate
   ```
7. Right after, do all the checks in section 4, `www` (the redirect) and staging (`401`) included, and the check the Chief AI names for what this change was for. **If one fails, do step 8.** Leave the folder `~/lfh-edge-install` as it is, also when all is good: a later rollback needs the old copy. The files are small, and the next release of this file adds its own copy beside them.
8. **To put the old one back,** now or later. Replace `<OLD12>` with the first 12 characters of the **old** value (the Chief AI gives them). It writes nothing if that copy is missing or empty. It must print `written`:
   ```
   test -s ~/lfh-edge-install/caddyfile-<OLD12> && cat ~/lfh-edge-install/caddyfile-<OLD12> > /opt/lfh/edge/Caddyfile && echo written
   ```
   Check the live file. It must show the whole **old** value:
   ```
   sha256sum /opt/lfh/edge/Caddyfile
   ```
   **If it did not print `written`, or the value differs, do not reload or restart the edge:** it keeps running what it has loaded. Tell the Chief AI. If the copy is gone or wrong, the same file comes from the repository: do steps 1, 2, 4 and 5 with the commit SHA of the **previous** release of this file and the **old** value (the Chief AI gives both) in place of the new ones, and come back here only when the live file shows the old value.

   Then make the edge read it (if step 6 restarted the edge, use its second command again instead):
   ```
   cd /opt/lfh/edge && docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
   ```
   Then do the checks in section 4 again and tell the Chief AI.

**Production's release**, one box at a time:

1. The pre-deploy backup, before anything changes (§2.15, §2.18), also before the new `compose.yaml` above goes in. It must end with `pre-deploy backup: done`. **If it does not, stop: no release without it.**
   ```
   cd /opt/lfh/prod && docker compose run --rm backup backup pre-deploy
   ```
2. The new `compose.yaml`, if it changed (steps 1 to 4 of its part above). Then the new edge `Caddyfile`, **only if the Chief AI said it must go in first**: all of its part above, checks included. If its checks fail, put the old edge file back (its step 8) and, if a new `compose.yaml` went in, the old one of that too (step 5 of its part), then stop the release and tell the Chief AI. The old version is still running.
3. The new version. Replace `<SHA>` with the full 40-character SHA:
   ```
   sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<SHA>/' /opt/lfh/prod/.env
   ```
4. Pull its images, the job image included. **If it fails, stop**: do "Roll back" below and tell the Chief AI; the site still runs the old version.
   ```
   cd /opt/lfh/prod && docker compose pull && docker compose pull migrate
   ```
5. Run the migrations. This must end with `lfh-db: no seeds (not staging)`. **If it fails, stop**: do "Roll back" below, so that a new `compose.yaml` and an edge `Caddyfile` that went in first go back too, and tell the Chief AI; the site still runs the old version.
   ```
   cd /opt/lfh/prod && docker compose run --rm migrate
   ```
6. Start it, then do the checks in section 4. **If one fails, do "Roll back" below.**
   ```
   cd /opt/lfh/prod && docker compose up -d
   ```
7. The new edge `Caddyfile`, if it changed and did not go in at step 2, once those checks are good ("Production: a new edge `Caddyfile`" above).

Staging by hand, as a fallback only: set `IMAGE_TAG` in `/opt/lfh/staging/.env`, then:

```
cd /opt/lfh/staging && docker compose pull && docker compose up -d
```

With the database (section 7), staging's order is: pull, database up, pre-deploy dump, `docker compose run --rm migrate`, then `up -d` (§2.15). The script in section 6 does exactly that. Production's order is the same work by hand, with the backup first (above).

**Roll back** on production: if a new edge `Caddyfile` was installed for this release, put the old one back first (step 8 of its part above), whether it went in first or last. If it went in last, check section 4 again before you go on, because that alone may be the cure. If it went in first, the new version needs the new file, so go straight on. To put the version back: if a new `compose.yaml` was installed, put the old one back (step 5 of its part above); then set `IMAGE_TAG` back to the previous SHA, pull and `up -d` again (steps 3, 4 and 6 of the release, without `migrate`). This is also right when the new version was never started (step 4 or 5 failed): `up -d` then finds the old version running and keeps it. If this pull fails too (registry not reachable), still do `up -d`: the old images are normally still on the server. On staging, the script's rollback (section 6) puts back the previous images and any server file the same run installed (the two compose files and, while production shows the holding page, the edge `Caddyfile`; ADR 0049, ADR 0075; 6.4 "Server files"). **Migrations are never rolled back**, by the script or by hand (`dbmate rollback` is not used; §12.13). The previous version keeps working on the newer schema, because every migration is expand-then-contract (§12.4). A wrong migration is fixed by a new migration. On staging, a broken database is recreated instead (section 7.6).

**Launch 2: turning accounts on.** Nothing is typed on the server and no `.env` value does it. One reviewed pull request changes all of it, after every item on the PRD's "Done when: Launch 2" list that can be met before opening, and always the wording approvals (`SKILL.md` §16.32), the retention periods (§10.11, ADR 0059), privacy readiness (§16.38), QA's GO and the written approvals (§2.16):

- the API: `LFH_ACCOUNTS: "on"` in `compose.yaml`, and the production value in `test/compose-check.sh` (`accounts_want`);
- the website: the production build in `web.Dockerfile` with `LFH_PROD_ACCOUNTS=on` (`apps/web/scripts/build-production-check.mjs`), and the browser tests that expect no account pages there;
- CI: the `web` job in `.github/workflows/ci.yml`, whose `npm run build:all` step needs `LFH_PROD_ACCOUNTS=on` too. Without it the browser tests keep testing a production build with accounts off.

It reaches production as a release with a new `compose.yaml` (steps 1 to 4 of its part above). The check in section 4 then prints `401`. To turn accounts off again, roll back both the same way. The API then queues nothing new, but the outbox worker still sends what was already queued while its time lasts (§8.6, §8.24).

## 6. Staging updates itself (once)

A timer on the server checks the latest `main` commit every 3 minutes. When CI has published all three images for it, it pulls them, makes sure the database is up, writes a pre-deploy dump, runs the `migrate` job with the new image, and only then moves staging to that SHA. It waits for `web` and `api` to be healthy and rolls back the images if they are not (`SKILL.md` §2.15, §2.24, ADR 0020). It changes only `IMAGE_TAG` in `/opt/lfh/staging/.env`, the staging database through `migrate`, and three server files: `/opt/lfh/staging/compose.yaml`, `/opt/lfh/staging/compose.staging.yaml` and, only while production shows the holding page, `/opt/lfh/edge/Caddyfile` (ADR 0075; 6.4 "Once the real site is open"). Before it pulls, it compares them with the ones at the new SHA and checks every changed file; only if all pass does it install the changed staging compose files, keeping the old copies. A changed `Caddyfile` goes in later, only after the pull, the database, the dump and `migrate` have worked: the edge reloads it without a restart and must still answer. Anything that fails after an install puts the old files and images back (ADR 0049, 6.4 "Server files"). Never production, any other file of the edge, or its own script and unit. GitHub holds no access to the server.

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
  - `<sha>: installed /opt/lfh/staging/compose.yaml (sha256 <old> -> <new>)` (or `compose.staging.yaml`, or `/opt/lfh/edge/Caddyfile`): the newest `main` changed that file, it passed its check, and the update put it in place. One line per file. For the `Caddyfile`, the next line is `<sha>: the edge reloaded the new Caddyfile and answers`. See "Server files" below.
  - `<sha>: /opt/lfh/edge/Caddyfile left alone (the real site is open); this version's differs and needs a planned release (infra/README.md section 5): sha256 <server> on the server, <new> in this version`: staging was updated as usual, and the edge was not touched (ADR 0075). It comes once per version, at the end of its update, until the file is released. Nothing is broken; the Chief AI plans the release.
  - `... left alone (PROD_SITE could not be read for certain) ...`: the same, but the `PROD_SITE` line in `/opt/lfh/edge/.env` is not exactly `PROD_SITE=holding` or `PROD_SITE=site`, is there twice, or the file is missing or the admin user can't read it. Send the line to the Chief AI, never the file itself.
  - `... left alone (...); it could not be compared with this version's`: the edge was not touched, but GitHub did not give the file or the server's copy could not be read, so the update can't say whether it differs. The Chief AI compares it by hand.
  - `<sha>: <file> did not pass the check (...); nothing installed, staging stays on <sha>. Not recorded as failed: the next run tries again`: the file at that SHA is broken (`docker compose config` for a compose file, `caddy validate` for the `Caddyfile`). Nothing was changed, not even another file that passed. The service shows `failed` and the line repeats on every run until a new merge to `main` fixes the file. Send the lines to the Chief AI. The same ending follows `<file> missing on the server` and `<file> cannot be written in place by ...` (the one-time setup in 6.5 is missing; send the lines to the Chief AI), and `the edge does not answer as expected before the change` below.
  - `<sha>: Caddyfile not installed: the edge does not answer as expected before the change (...). Not recorded as failed: the next run tries again`: the edge already had a problem before the update touched it (check section 4). The `Caddyfile` was not installed; staging was not switched, and any staging compose file this run installed went back (`rollback:` lines).
  - `<sha>: the edge refused the new Caddyfile on reload (exit ...)`: the new file passed `caddy validate` and the edge answered before, yet the running edge refused it and kept its old configuration. The old file went back (`rollback:` lines) and the SHA is written to `failed-shas`, so the update does not reload the production edge again on every run. Send the lines to the Chief AI.
  - `<sha>: the edge does not answer as expected after the reload (lfhspeechtherapy.com 502, expected 200)`: the new `Caddyfile` loaded but staging, production or the `www` redirect stopped answering as before. The old file went back and was reloaded (`rollback:` lines), and the SHA is written to `failed-shas` like a failed health check. Send the lines to the Chief AI.
  - `error: server file check for <sha> failed: could not download ...` (or `could not read ...`): GitHub could not be reached. Nothing was changed and the next run tries again. If it repeats for an hour, send the lines to the Chief AI.
  - `could not move the kept copies from /var/lib/lfh-staging-deploy/files/pending to /var/lib/lfh-staging-deploy/files/previous`: a good run installed and checked the files, but could not move the old copies to their usual place (the line comes just before `healthy, staging updated` or `server files installed; staging already runs ...`). Staging is fine; every later run stops with the next error until you move them.
  - `error: the kept copies of the good run <sha> could not be moved to /var/lib/lfh-staging-deploy/files/previous; staging is fine: move them (infra/README.md 6.4)`: the files were installed and checked; only the old copies are in the wrong folder. Every run stops with this error until you move them: see "Server files" below.
  - `error: an earlier run stopped while server files were installed ...`: a run was killed in the middle of an install (for example the server lost power), so the three files may be new and unchecked. Every run stops with this error until you clear it: see "Server files" below.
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

  What is written to `failed-shas` and what is tried again (ADR 0026, ADR 0049):

  | What failed | Written to `failed-shas`? |
  |---|---|
  | A server file did not pass its check, is missing or cannot be written; a download failed | No: nothing installed, tried again |
  | Pull, database, dump; `migrate` timed out or hit a Docker fault; the edge did not answer before a `Caddyfile` change (checked after `migrate`, so the `Caddyfile` is not installed); a stop or reboot | No: files and images put back, tried again; migrations that ran stay applied |
  | `migrate` failed | Yes |
  | The edge refused the new `Caddyfile` on reload, or stopped answering after it | Yes: old `Caddyfile` back and reloaded |
  | `compose up` or the health check failed | Yes: files and images put back |

  Once the real site is open, the edge lines of this table no longer happen: the update does not touch the edge, and nothing about the `Caddyfile` stops staging (ADR 0075).

  A server fault (pull, database, dump, a `migrate` timeout) never touches the edge: the `Caddyfile` goes in only after those have worked.

  **A catch-up that fails records the SHA staging already runs.** When staging runs the newest `main` but its server files are not yet known to be in place (the first run of this script, 6.5), the update installs that SHA's files and, if a compose file changed, starts the same SHA again. It does this even when the newest `main` is itself in `failed-shas`. If that catch-up fails, the SHA staging runs is written to `failed-shas` too; staging keeps running it, and the files arrive with the next merge to `main`.
- **Pre-deploy dumps** of the staging database (synthetic data only) are in `/var/lib/lfh-staging-deploy/dumps/`, the newest 3, one per deployed SHA (`before-<sha>.dump`). They are for the Chief AI to look into a failed migration; staging itself is recreated, not restored (section 7.6).
- **A failed rollback.** If putting the old version back also fails, the script writes `/var/lib/lfh-staging-deploy/rollback-failed` (it holds only the two SHAs: the new one, then the old one) and makes no more updates. The `rollback:` line before it says what failed: staging (`compose up failed`, `... is not healthy`), a server file (`could not put back ...`) or the edge (`the edge did not reload the old Caddyfile`, `the edge does not answer on the old Caddyfile`). Pause the timer and send the lines to the Chief AI; staging and the edge are fixed by hand with the commands in sections 2 and 5. If server files were installed, the run's old copies are in `/var/lib/lfh-staging-deploy/files/pending/`. To see the two SHAs:
  ```
  cat /var/lib/lfh-staging-deploy/rollback-failed
  ```
  When staging and the edge work again (section 4), clear the marker, then resume the timer:
  ```
  rm /var/lib/lfh-staging-deploy/rollback-failed
  ```
  If `files/pending` is there too, clear it as well (next bullet, last step), or the next run stops again.
- **Registry token expiry (about 2027-03-08).** When the read-only token expires, every run fails with `registry check ... failed (login expired or registry unreachable?)` and the service shows `failed`; staging stays on its current version. Make a new read-only token (`read:packages` only) and sign in again as the admin user, then the next run carries on:
  ```
  docker login "$(printf '%s.%s' ghcr io)"
  ```
  A failed pull is not written to `failed-shas`; it is tried again on the next run.
- **Server files** (`SKILL.md` §2.24, ADR 0049). The update installs `/opt/lfh/staging/compose.yaml`, `/opt/lfh/staging/compose.staging.yaml` and `/opt/lfh/edge/Caddyfile` itself, from the SHA it deploys (the `Caddyfile` only while production shows the holding page, next point); you do nothing for them after a merge. Before it pulls, it downloads the three files at the new SHA from the public repository and compares their `sha256` with the server's. Only a file that differs is checked (`docker compose config` with the staging `.env`; `caddy validate` with the edge's own image, `.env` and mounts) and, if every check passes, written in place, keeping its owner and mode. The staging compose files go in before the pull. A `Caddyfile` change goes in only after the pull, the database, the dump and `migrate` have worked, and is checked twice: the edge must answer as expected before the change, and again after `caddy reload`, which changes the running edge without a restart. The edge checks send no password and ask the edge on the server itself: staging must ask for its password (`401`), production must answer (`200`), and `www` must redirect to production (`301`). They cannot see a broken route from the edge to staging's containers, because staging's password prompt answers first; the containers' own health check covers the containers, not that route. If anything after an install fails, the old files go back (and the edge reloads them) together with the old images. The update also checks the files once when staging already runs the newest `main`, so a file changed by a merge that staging took before this version of the script was installed still arrives.
  - **Once the real site is open** (ADR 0075). The update reads `PROD_SITE` in `/opt/lfh/edge/.env` on every run with something to do, and again just before it would write the `Caddyfile`. It goes on only if that clearly says the holding page: one line `PROD_SITE=holding`, or no such line. Otherwise it does not check, write or reload the edge; staging's own files and images go on as usual, and a `Caddyfile` that differs gives one log line (above). The file then changes only by section 5. After a return to the holding page, the update installs it again from the next new version on.
    One exception: if a run installed the `Caddyfile` while the holding page was on, the site is opened before that run ends, and the run then fails, its rollback still puts the old file back and reloads the edge. That restores the file the edge ran before. The pause in section 3 step 4 prevents it.
  - **The old copies.** While a run installs files, the server's old copies are in `/var/lib/lfh-staging-deploy/files/pending/`. After a good run they move to `/var/lib/lfh-staging-deploy/files/previous/`, where they stay until the next good run that installs a file. The folder may also hold a hidden `.good-run` file (the SHA of the run that kept the copies); it is not a server file, never put it back. To list them:
    ```
    ls -l /var/lib/lfh-staging-deploy/files/previous/
    ```
  - **To put an old file back by hand** (only if the Chief AI asks: the update does it itself after a failure). Pause the timer ("Pause" above) and check that no run is busy (`systemctl is-active lfh-staging-deploy.service` must print `inactive` or `failed`), then write the copy over the file **in place** with `cat`, never `cp` or `install` (they change the file, and the edge would keep the old one). For the `Caddyfile`, only while production shows the holding page (once the real site is open, this copy may be much older than the file the site runs: use section 5 instead). It writes nothing if the copy is missing or empty. It must print `written`; **if not, stop: do not reload the edge**, and tell the Chief AI.
    ```
    test -s /var/lib/lfh-staging-deploy/files/previous/Caddyfile && cat /var/lib/lfh-staging-deploy/files/previous/Caddyfile > /opt/lfh/edge/Caddyfile && echo written
    ```
    Then make the running edge read it:
    ```
    cd /opt/lfh/edge && docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
    ```
    For a staging compose file (here `compose.yaml`), write it back. It must print `written`; **if not, stop: do not start staging**, and tell the Chief AI.
    ```
    test -s /var/lib/lfh-staging-deploy/files/previous/compose.yaml && cat /var/lib/lfh-staging-deploy/files/previous/compose.yaml > /opt/lfh/staging/compose.yaml && echo written
    ```
    Then start staging on it:
    ```
    cd /opt/lfh/staging && docker compose up -d --remove-orphans
    ```
    The next merge to `main` installs that commit's file again if it differs from the server's, so keep the timer paused until the Chief AI says a fix is merged.
  - **A run that refuses because of `files/pending/`.** Each such run prints one `error:` line, which says which of the two cases it is. To see the latest one:
    ```
    sudo journalctl -u lfh-staging-deploy -n 20 --no-pager
    ```
    - **"the kept copies of the good run ... could not be moved".** The files were installed and checked; `files/pending/` holds the old copies of that good run. Move them to `files/previous/` instead of deleting them. Pause the timer ("Pause" above). Then remove the older copies, if that folder is there:
      ```
      rm -r /var/lib/lfh-staging-deploy/files/previous
      ```
      Then move the kept copies into its place (if the command above said the folder does not exist, that is fine):
      ```
      mv /var/lib/lfh-staging-deploy/files/pending /var/lib/lfh-staging-deploy/files/previous
      ```
      Then resume the timer.
    - **"an earlier run stopped while server files were installed".** A run was killed during an install. Pause the timer, then check staging and the edge (section 4). If both work, the files are fine; if not, put the old copies from `files/pending/` back as above (with `pending` in the path instead of `previous`). Then remove the folder and resume the timer:
      ```
      rm -r /var/lib/lfh-staging-deploy/files/pending
      ```
  - **Production** still installs its own `compose.yaml` by hand with each release (section 5). The edge `compose.yaml` and every `.env` are never installed by the update.
  - **A merge that needs a new `.env` value** (a compose file or the `Caddyfile` that reads a name the server's staging or edge `.env` does not have yet): the update would install the file the moment the merge reaches `main`. So, before that pull request is merged: pause the timer ("Pause" above), add the value to `/opt/lfh/staging/.env` or `/opt/lfh/edge/.env`, and let the merge happen. Once the real site is open, an edge value belongs to the planned release instead (section 5), with no pause. Until then, for an edge value, once the new `Caddyfile` is in place, recreate the edge by hand (`cd /opt/lfh/edge && docker compose up -d --force-recreate`, after the check in section 3 step 4), because `caddy reload` keeps the old container's environment and never sees a new `.env` value. Then resume the timer. The Chief AI says in the pull request when this applies.
- **Not watched:** the monitors (§2.20) watch only production. If the timer stops, staging quietly stays on an old version; the checks above show it.

### 6.5 Changing the script or the timer later

Changes to `infra/deploy/` do not install themselves (ADR 0020 Decision 3). After such a change is merged:

1. Pause the timer (6.4), then check that no run is busy. This must print `inactive` (or `failed`). If it prints `activating`, a run is busy: wait a minute and run it again.
   ```
   systemctl is-active lfh-staging-deploy.service
   ```
2. Do 6.2 again with the new merge commit SHA and its new `sha256` values.
3. Do 6.3 steps 1–3 (step 3 also when only the script changed; it is harmless), then steps 6–8. Steps 4 and 5 are optional: run them to see the new version work at once.

The update that leaves the edge `Caddyfile` alone once the real site is open (ADR 0075) changed only the script: these three steps are all it needs, and no file changes owner or mode. It must be in place before the site opens (section 3 checks it).

The database pull request (ADR 0020 Decision 5) changed the script and the service: install them with section 7, which ends with these steps.

#### Once: the update that installs the server files (ADR 0049)

This version of the script installs the two staging compose files and the edge `Caddyfile` itself (6.4 "Server files"). It also replaces the compose-file guard of ADR 0039, which was never installed. It needs the files once: written by the admin user, mode 644. After this, you install none of the three by hand again (the `Caddyfile`: until the real site opens, ADR 0075); **do not install the `Caddyfile` of PR #47 by hand**: the first run below installs it. The Chief AI gives you the merge commit SHA, the three `sha256` values for `infra/deploy/`, and the `sha256` of `infra/caddy/Caddyfile` at that commit.

1. Pause the timer:
   ```
   sudo systemctl disable --now lfh-staging-deploy.timer
   ```
2. Check that no run is busy. This must print `inactive` (or `failed`); if it prints `activating`, wait a minute and run it again:
   ```
   systemctl is-active lfh-staging-deploy.service
   ```
3. Do 6.2 with that merge commit SHA and the three `infra/deploy/` values (download, check, `User=` line).
4. Give the three files to the admin user, one command each. Their group stays as it is (step 7 may also give the edge `.env` to the admin user):
   ```
   sudo chown "$(id -un)" /opt/lfh/staging/compose.yaml
   ```
   ```
   sudo chown "$(id -un)" /opt/lfh/staging/compose.staging.yaml
   ```
   ```
   sudo chown "$(id -un)" /opt/lfh/edge/Caddyfile
   ```
5. The `Caddyfile` must be readable by everyone (the edge container reads it as a user with no special rights once the file is not root's; it holds nothing secret, it is in the repository):
   ```
   sudo chmod 644 /opt/lfh/edge/Caddyfile
   ```
6. Check. This must print `writable`:
   ```
   test -w /opt/lfh/staging/compose.yaml -a -w /opt/lfh/staging/compose.staging.yaml -a -w /opt/lfh/edge/Caddyfile && echo writable
   ```
   And this must print `644` three times:
   ```
   stat -c '%a %n' /opt/lfh/staging/compose.yaml /opt/lfh/staging/compose.staging.yaml /opt/lfh/edge/Caddyfile
   ```
   Only if `compose.yaml` shows another number:
   ```
   sudo chmod 644 /opt/lfh/staging/compose.yaml
   ```
   Only if `compose.staging.yaml` shows another number:
   ```
   sudo chmod 644 /opt/lfh/staging/compose.staging.yaml
   ```
   Then run the `stat` command again.
7. The update reads the edge's `.env`: `caddy validate` checks a new `Caddyfile` with the edge's own `.env`, so the admin user must be able to read it. This must print `readable`:
   ```
   test -r /opt/lfh/edge/.env && echo readable
   ```
   If it prints nothing, give it to the admin user (it stays mode 600), then check again:
   ```
   sudo chown "$(id -un)" /opt/lfh/edge/.env
   ```
8. Do 6.3 steps 1–3 (script, service and timer files, `daemon-reload`).
9. Do 6.3 step 4 (run it once now) and step 5 (read the log). This first run installs the `Caddyfile` of PR #47. Good lines:
   - `<sha>: installed /opt/lfh/edge/Caddyfile (sha256 <old> -> <new>)`: `<new>` must be the `Caddyfile` value from the Chief AI;
   - `<sha>: the edge reloaded the new Caddyfile and answers`;
   - then `<sha>: server files installed; staging already runs <sha>` or `<sha>: healthy, staging updated`.

   Anything with `error:`, `did not pass`, `cannot be written`, `missing on the server` or `rollback:` means it did not work: send the lines to the Chief AI and do not go on (the timer stays paused). Then check the sites (section 4).
10. Do 6.3 steps 6–8 (resume the timer, check it, remove the downloaded copies).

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

**Since ADR 0049 the staging update installs both compose files itself** from the `main` commit it deploys (6.4 "Server files"): after a merge that changes one, you do nothing. Production keeps its hand install with each release (section 5). The steps below are only for setting up staging from scratch, with the timer paused; they leave the files owned by the admin user, as the update needs (6.5).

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
   sudo install -o "$(id -un)" -g root -m 644 ~/lfh-db-install/compose-yaml /opt/lfh/staging/compose.yaml
   ```
   ```
   sudo install -o "$(id -un)" -g root -m 644 ~/lfh-db-install/compose.staging-yaml /opt/lfh/staging/compose.staging.yaml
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

## 8. Production database and backups

Production is backed up every night into Backblaze B2, encrypted on the server by restic before anything leaves it (`SKILL.md` §2.18, §2.19; ADR 0003, ADR 0058). Staging is never backed up: the job refuses to run there. Four jobs, all from the `lfh-migrate` image, none running in between:

| Job | When | What it does |
|---|---|---|
| `backup nightly` | every night at 02:30 Manila time, by a timer | Dumps the database into the store, removes old backups (keeps every one of the last 3 days, then 14 daily, 8 weekly, 12 monthly) and all their data, checks the store, then calls the heartbeat address at Healthchecks.io. |
| `backup pre-deploy` | before each release, by hand (section 5) | The same, without the heartbeat. |
| `restore-test` | the 1st of every month at 04:30, by a timer, and by hand | Restores the newest backup into a throwaway database inside its own container, checks it, and reads the whole store. Never touches the live database. |
| `restore` | only by a person, 8.6 | Puts a backup into an **empty** production database. Refuses any other. |

The heartbeat goes out only after a good night **and** a restore test that passed in the last 35 days. A restore test takes the last pass away as soon as it starts, and only one that finishes writes a new one, so a test that fails, is stopped or is cut off by a crash stops the heartbeat from the next night on. A restore test that could not begin (another job was still running, a setting is missing) tested nothing: the last pass stays valid for its 35 days. No heartbeat for 26 hours is the alert.

Same rules as section 6: the hPanel web console, signed in as the admin user, **one box at a time**. No secret goes in chat or a screenshot. Do 8.1 to 8.4 in order, before section 3 step 2.

### 8.1 Accounts (project owner)

- **Backblaze B2:** when creating the account, choose the region **EU Central** (§2.18). Backblaze sets it at sign-up and it can't be changed after. Then a private bucket used for nothing else; its **Endpoint** names the region (`s3.<region>.backblazeb2.com`). If that is a US or Canada region, stop: the account is in the wrong one. Then the server's application key, limited to that bucket, which **must not be able to delete files for good** (§2.18, ADR 0062 Decision 4): it holds only `listBuckets`, `readBuckets`, `listFiles`, `readFiles` and `writeFiles`. **Do not make a "Read and Write" key on Backblaze's page:** the page does not say whether that one can delete for good. The steps are in `backblaze-setup.md` (repository root), part 2: a draft, not tried on a real account yet, so do them with the Chief AI. Never put the account's master key on the server. Turn on two-step sign-in for the account. Note three things: the bucket's **Endpoint**, the **keyID** and the **applicationKey** (Backblaze shows it once). Put them in the password manager.
- **The bucket's lifecycle setting.** Through this address Backblaze only hides a file that restic removes. Choose **"Keep prior versions for this number of days"** and enter **14** (§2.18, ADR 0062): a removed backup can be recovered for 14 days, then it is deleted for good. Not "Keep all versions" (Backblaze's default): nothing would ever be deleted, and an erased family's data would stay for good.
- **The key and the setting are tested later,** in 8.3 step 9, once the backups run.
- **Healthchecks.io (free, Hobbyist plan), for the backup heartbeat:** an account the clinic owns, with one check: period 1 day, grace time 2 hours, so it alerts after 26 hours without a call (§2.19, §2.20). Add the clinic owner's and the project owner's email addresses for its alerts. Put the check's address in the password manager. It is a secret: whoever has it can hide a failed backup.
- **UptimeRobot (Free plan), for the site:** an account the clinic owns, with a mailbox kept only for alerts that both owners can read, or a rule that forwards only UptimeRobot's emails to both (this plan has no extra seats for alerts). **Never share or forward the clinic inbox that receives family requests.** The checks themselves are added on the day the site opens (section 3 step 6).
- **Test alert:** it must reach both owners: from Healthchecks.io before production starts, and from UptimeRobot on the day it starts (ADR 0060 Decision 5).

### 8.2 Settings in `.env`

`/opt/lfh/prod/.env` is already filled from `env/prod.env.example` (section 3 step 1).

1. Remove the placeholder lines that the next steps write again:
   ```
   sed -i -E '/^(MIGRATE_IMAGE|POSTGRES_PASSWORD|DB_[A-Z_]+|CODE_HMAC_KEY|RECOVERY_HMAC_KEY|TOTP_ENC_KEY)=.*(CHANGE_ME|OWNER)/d; /^DB_PORT=/d; /^BACKUP_[A-Z_]+=.*CHANGE_ME/d' /opt/lfh/prod/.env
   ```
2. Do 7.3 steps 1 to 6 with `/opt/lfh/prod` in place of `/opt/lfh/staging` in every box. In step 5, `CHANGE_ME` may still be counted for settings that are not about the database (mail); every other number must match.
3. The password that encrypts the backups, made on the server:
   ```
   printf 'BACKUP_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> /opt/lfh/prod/.env
   ```
4. The store's address. It asks, you paste `s3:https://<Endpoint>/<bucket name>` and press Enter. Paste it, do not type it: the console changes typed web addresses.
   ```
   read -r -p 'Store address: ' v; printf 'BACKUP_STORE=%s\n' "$v" >> /opt/lfh/prod/.env; unset v
   ```
5. The keyID, then the applicationKey, then the heartbeat address, one box each. Nothing shows while you paste, and nothing stays in the shell history:
   ```
   read -rs -p 'keyID: ' v; printf 'BACKUP_STORE_KEY_ID=%s\n' "$v" >> /opt/lfh/prod/.env; unset v; echo
   ```
   ```
   read -rs -p 'applicationKey: ' v; printf 'BACKUP_STORE_KEY=%s\n' "$v" >> /opt/lfh/prod/.env; unset v; echo
   ```
   ```
   read -rs -p 'Heartbeat address: ' v; printf 'BACKUP_HEARTBEAT_URL=%s\n' "$v" >> /opt/lfh/prod/.env; unset v; echo
   ```
6. Check, without showing a value. These must print `5`, `1`, `1` and `600`:
   ```
   grep -cE '^BACKUP_(STORE|STORE_KEY_ID|STORE_KEY|PASSWORD|HEARTBEAT_URL)=.+' /opt/lfh/prod/.env
   ```
   ```
   grep -cE '^BACKUP_STORE=s3:https://[A-Za-z0-9.-]+/[A-Za-z0-9._-]+$' /opt/lfh/prod/.env
   ```
   ```
   grep -cE '^BACKUP_HEARTBEAT_URL=https://[^ ]+$' /opt/lfh/prod/.env
   ```
   ```
   stat -c %a /opt/lfh/prod/.env
   ```
   A wrong number: remove that setting's line and do its box again (here `BACKUP_STORE`; change the name for another):
   ```
   sed -i '/^BACKUP_STORE=/d' /opt/lfh/prod/.env
   ```
7. **Copy every new secret into the password manager (required):** 7.3 step 7 with `/opt/lfh/prod`, entries named `LFH production NAME`, and also this one:
   ```
   grep '^BACKUP_PASSWORD=' /opt/lfh/prod/.env
   ```
   ```
   clear
   ```
   **Without `BACKUP_PASSWORD` no backup can ever be opened, and nobody can make it again.** If the server is lost, the password manager is the only copy. A restored database also needs the same `TOTP_ENC_KEY`, `CODE_HMAC_KEY` and `RECOVERY_HMAC_KEY`, or the authenticator codes and recovery codes stop working.

### 8.3 Database, store, first backup, first restore test

1. Pull the images:
   ```
   cd /opt/lfh/prod && docker compose pull && docker compose pull postgres migrate
   ```
2. Start the database. This must end with `database ok`:
   ```
   cd /opt/lfh/prod && docker compose up -d --wait postgres && echo "database ok"
   ```
3. Create the logins and the database. This must end with `lfh-db: bootstrap done: logins and database lfh created`:
   ```
   cd /opt/lfh/prod && docker compose run --rm db-bootstrap
   ```
4. Run the migrations. This must end with `lfh-db: no seeds (not staging)`:
   ```
   cd /opt/lfh/prod && docker compose run --rm migrate
   ```
5. Set up the backup store, once. This must print `lfh-backup: init: the backup store is set up and empty`. If it says `already set up`, a store with this password is there, and nothing changed:
   ```
   cd /opt/lfh/prod && docker compose run --rm backup init
   ```
6. The first backup. This must print `nightly backup: done`, then `heartbeat: NOT sent: no restore test has passed yet`, which is right at this point:
   ```
   cd /opt/lfh/prod && docker compose run --rm backup backup nightly
   ```
7. The first restore test. The last line must say `restore test: PASSED`. **Write that line in `RELEASE.md`** (section 3 asks for it):
   ```
   cd /opt/lfh/prod && docker compose run --rm backup restore-test
   ```
8. A second backup, to test the heartbeat. It must end with `heartbeat: sent`, and Healthchecks.io must show the call:
   ```
   cd /opt/lfh/prod && docker compose run --rm backup backup nightly
   ```
9. **Test the Backblaze key, together with the Chief AI** (ADR 0062 Decision 6). The steps are in `backblaze-setup.md` (repository root), part 3: a draft, not tried on a real account yet. With this key: a backup is really removed, the store still passes its check and no data file that no backup uses is left (the job says `old data files could not be removed` when one is); deleting a file for good is refused; changing the bucket's setting is refused. From the Backblaze account: a removed file is recovered. Write the result in `RELEASE.md` section 8. **If one of these goes wrong, no family's data goes into the backups,** and the project owner decides what to do. The other conditions are in `SKILL.md` §16.93.
10. Optional: 7.4 step 8 with `/opt/lfh/prod` (take the superuser password out of `.env`).

### 8.4 Turn on the timers

The files come from the repository at one fixed commit. The Chief AI gives you the commit SHA and the four `sha256` values.

1. Download the four files. Replace `<SHA>`; change nothing else:
   ```
   curl -fsSL --create-dirs -o ~/lfh-backup-install/#1-#2 "https://$(printf '%s.%s' raw.githubusercontent com)/rsedilla/lovefaithhope/<SHA>/infra/backup/lfh-backup-{nightly,restore-test}.{service,timer}"
   ```
2. Check them. It must list `nightly-service`, `nightly-timer`, `restore-test-service` and `restore-test-timer`, each with the Chief AI's value. **If any differs or is missing, stop here.**
   ```
   sha256sum ~/lfh-backup-install/*
   ```
3. Put the admin user's name in the two service files (your copies only):
   ```
   sed -i "s/^User=LFH_ADMIN_USER$/User=$(id -un)/" ~/lfh-backup-install/nightly-service ~/lfh-backup-install/restore-test-service
   ```
4. Install them, one command each:
   ```
   sudo install -o root -g root -m 644 ~/lfh-backup-install/nightly-service /etc/systemd/system/lfh-backup-nightly.service
   ```
   ```
   sudo install -o root -g root -m 644 ~/lfh-backup-install/nightly-timer /etc/systemd/system/lfh-backup-nightly.timer
   ```
   ```
   sudo install -o root -g root -m 644 ~/lfh-backup-install/restore-test-service /etc/systemd/system/lfh-backup-restore-test.service
   ```
   ```
   sudo install -o root -g root -m 644 ~/lfh-backup-install/restore-test-timer /etc/systemd/system/lfh-backup-restore-test.timer
   ```
5. Tell systemd about them:
   ```
   sudo systemctl daemon-reload
   ```
6. Run the nightly service once by hand, so the service itself is tested. It returns when the backup is done:
   ```
   sudo systemctl start lfh-backup-nightly.service
   ```
7. Read what it did. It must end with `heartbeat: sent`:
   ```
   sudo journalctl -u lfh-backup-nightly -n 20 --no-pager
   ```
8. Turn on both timers:
   ```
   sudo systemctl enable --now lfh-backup-nightly.timer lfh-backup-restore-test.timer
   ```
9. Check. Both must show a time under `NEXT`:
   ```
   systemctl list-timers 'lfh-backup-*' --no-pager
   ```
10. Remove the downloaded copies:
    ```
    rm -r ~/lfh-backup-install
    ```

These files do not install themselves: after a change to them, do this section again.

### 8.5 Day to day

- **List the backups and the last restore test:**
  ```
  cd /opt/lfh/prod && docker compose run --rm backup status
  ```
- **What the last nights did:**
  ```
  sudo journalctl -u lfh-backup-nightly -n 40 --no-pager
  ```
- **What the last restore test did.** Write its last line in `RELEASE.md` each month (§2.19):
  ```
  sudo journalctl -u lfh-backup-restore-test -n 40 --no-pager
  ```
- **Every Monday, look at the store from the Backblaze account** (not through this server): `RELEASE.md` section 4 (§2.18, ADR 0066).
- **A restore test now:**
  ```
  sudo systemctl start lfh-backup-restore-test.service
  ```

The jobs never print a password, a key, an address or a row, so their lines may be sent to the Chief AI. When the monitor alerts, read the nightly log first:

| The line says | What it means |
|---|---|
| `heartbeat: NOT sent: ...` | The backup is fine. The reason follows: no restore test yet, one that failed or did not finish, one older than 35 days, or no usable `BACKUP_HEARTBEAT_URL`. |
| `heartbeat: FAILED (curl exit ...)` | The backup is fine; the monitor did not answer. |
| `... the dump failed ...`, `the database could not be reached`, `the database refused the password` | No backup was made. Check `docker compose ps` in `/opt/lfh/prod`. |
| `the database holds none of our tables` | The database is empty, so nothing was backed up over the good backups. |
| `the store refused the key`, `the store could not be reached`, `BACKUP_PASSWORD does not open this store`, `there is no backup store at BACKUP_STORE` | Backblaze, the network or a changed `.env`. Never run `init` to make this go away. If the backups themselves seem to be gone, tell the Chief AI the same day: removed ones can be recovered for only 14 days (§2.18). |
| `old data files could not be removed from the store` | The new backup is made and the store is checked, but data that should be gone is still there. The next run tries again. Send the lines to the Chief AI the same day. Before a release: run the backup again; no release until it ends with `pre-deploy backup: done`. |
| `the data of removed backups could not be cleaned up` | The new backup is made and was found in the store, but the store was not checked in this run. Do the same as in the line above. |
| `the store is locked by a run that did not end cleanly` | Run it again 30 minutes later. |
| `another backup, restore test or restore is still running` | Wait for it, then run the job again by hand. If it was the monthly restore test, the next one is a month away. |
| `CHECK OF THE STORE FAILED`, `the store is damaged`, `restore test FAILED` | The backups may not be usable. Tell the Chief AI the same day. |

**A stopped or killed service** never leaves its job running: the service stops and removes its container by name when it ends in any way. A job started by hand in a console that dropped may still be running; this lists it (nothing printed = none):

```
docker ps --filter label=com.docker.compose.project=lfh-prod --filter label=com.docker.compose.oneoff=True
```

### 8.6 A real restore

Only when production's data is lost or wrong, together with the Chief AI, and following `RELEASE.md`. **Everything saved after the backup's time is lost.** The restore goes into a new, empty database next to the old one, so nothing is deleted and a failed restore can simply be done again.

1. Pause the timers:
   ```
   sudo systemctl disable --now lfh-backup-nightly.timer lfh-backup-restore-test.timer
   ```
2. Stop the site's API, so nothing writes any more:
   ```
   cd /opt/lfh/prod && docker compose stop api
   ```
   **On a new server** there is nothing to stop. Do sections 1 to 3 step 1 for production, fill `.env` **from the password manager** (never new passwords or keys: the old `BACKUP_PASSWORD` opens the backups), do 8.3 steps 1 and 2, then go to step 5 here. Do not run `init`: the store with the backups is already there. Steps 11 and 12 have one extra part for a new server.
3. If the database still works, take a last backup of what is there (it can be left out if it fails):
   ```
   cd /opt/lfh/prod && docker compose run --rm backup backup pre-deploy
   ```
   Every backup of the last 3 days is kept, so this one does not push out last night's good one. But it becomes the newest: if the data in it is wrong, choose an older one by its ID in step 6.
4. Give the new database its own name. This changes one line of `.env`. The old database stays on the server, untouched:
   ```
   sed -i "s/^DB_NAME=.*/DB_NAME=lfh_$(date +%Y%m%d_%H%M)/" /opt/lfh/prod/.env
   ```
5. Create it. `POSTGRES_PASSWORD` must be in `.env`; if it was taken out, put the line back from the password manager first. This must end with `bootstrap done`:
   ```
   cd /opt/lfh/prod && docker compose run --rm db-bootstrap
   ```
6. See the backups, newest last, and choose:
   ```
   cd /opt/lfh/prod && docker compose run --rm backup status
   ```
7. Restore the newest one:
   ```
   cd /opt/lfh/prod && docker compose run --rm restore
   ```
   Or another one, by the 8 characters `status` shows for it:
   ```
   cd /opt/lfh/prod && docker compose run --rm restore restore <ID>
   ```
   It shows the backup's date and asks. Type `restore`. It must end with `restore: DONE`. Write the backup's time down: step 9 needs it.

   The same step also signs everybody out, makes every unused emailed code and every open parent invite useless, and cancels the emails that were waiting, so nobody gets one twice. Reminders still ahead stay. A family that was still waiting to use its invite needs a new one.

   **If it says FAILED, the site must not be started.** Nothing of the restore was kept. Fix the cause it names and do step 7 again. If it then says the database is not empty, start again at step 4 (a new name).
8. Bring it up to the version production runs:
   ```
   cd /opt/lfh/prod && docker compose run --rm migrate
   ```
9. **Before the site opens**, do again what was changed or undone since the backup's time. The full list, and what to do about each, is in `RELEASE.md` section 5. What comes back, the most dangerous first:
   - **old email addresses**: a changed address goes back to the old one, and that mailbox would get sign-in codes and Zoom links;
   - erased families, and ended parent links;
   - accounts and roles: accounts that were turned off, old passwords, used recovery codes.

   **If accounts have ever been on in production, or the backup may hold any family's data, stop here: do not do step 10**, even if accounts are off now (the mail worker runs either way). Go on only with the Chief AI. Putting these right needs the running site, and starting it also lets families in and starts the emails; for some of them no way exists yet. A staff-only mode is decided but not built (`SKILL.md` §3.25, §16.94, ADR 0061), and must be ready before Launch 2. Only if accounts have never been on does the database hold no family data; then nothing on the list applies, and you go on.
10. Start the site, then do the checks in section 4:
    ```
    cd /opt/lfh/prod && docker compose up -d
    ```
11. **On a new server only,** first a restore test: this server has no record of one, and without it no heartbeat goes out. It must end with `restore test: PASSED`; write that line in `RELEASE.md`:
    ```
    cd /opt/lfh/prod && docker compose run --rm backup restore-test
    ```
    Then, on any server, make a backup of the restored database. It must end with `heartbeat: sent`:
    ```
    cd /opt/lfh/prod && docker compose run --rm backup backup nightly
    ```
12. **On a new server,** the timers are not installed yet: do 8.4 instead, which also turns them on. Otherwise, turn them on again:
    ```
    sudo systemctl enable --now lfh-backup-nightly.timer lfh-backup-restore-test.timer
    ```

The old database still holds everything it held. It is never removed as part of a restore: the project owner decides the date it goes, and it is written in `RELEASE.md` "Real restores". **While it exists, a family that is erased after the restore must be erased in the old database too.** No tested way to do that exists yet (§16.94), so if a family asks, tell the Chief AI and the project owner; removing the old database settles it.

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
- **The first code cannot arrive yet.** The outbox worker that sends code emails is built (ADR 0038), but it runs only with `MAIL_TRANSPORT=smtp`, which needs the clinic's Amazon account and the sending-domain records (ADR 0064, `email-service-setup.md`). The screens for the first password and the authenticator app are built (PR #42). On staging it also waits for the three conditions of ADR 0043 (`SKILL.md` §2.13, listed under "Notes" below): until they are all true, staging keeps `MAIL_TRANSPORT=memory` and sends nothing. Until then the account can be created but not used.
- **On production, accounts must be on first** (section 5, "Launch 2: turning accounts on"; the check in section 4 prints `401`). While they are off, "Forgot your password?" does not exist there and she cannot claim the account.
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

- Logs: Docker logs rotate at 10 MB x 5 files per container. Caddy access logs (they hold IP addresses) are in the `lfh_caddy_logs` volume: a new file every 24 hours, and rolled files older than 14 days are deleted. The 14 days are `NEEDS CLINIC APPROVAL`, before Launch 1 (§10.9, §16.27, ADR 0059). Caddy rolls on the first request after the 24 hours, so an entry can live up to about a day longer; the uptime monitor (§2.20) keeps requests coming. Both Caddy logs (the access log and Caddy's own log in `docker logs`) cut the query string from the request address and the Referer header, because a search sends a name as `?q=` (`infra/test/caddy-log-check.sh`). The API logs no names, emails or phone numbers (§10.8).
- Staging uses `MAIL_TRANSPORT=memory`, so it sends no email: code emails stay queued and the API logs `outbox.not_started` once at start-up. It keeps `memory` and sends nothing until all three ADR 0043 conditions are true (`SKILL.md` §2.13):
  - the clinic owner has agreed to staging using the clinic's Amazon account. Open again: the agreement of 2026-12-12 was for Brevo, and it is asked again (`clinic-questions.md` item 110, ADR 0064);
  - the clinic's Amazon account, its sending-domain records and a staging-only SMTP key exist (ADR 0064; steps in `email-service-setup.md`);
  - the recipient list that limits staging to the test address (`STAGING_MAIL_ALLOWLIST`, next point) is built and tested.

  The staging SMTP key is separate from production's, so it can be revoked without touching production. It is typed only on the server, like every secret (`SKILL.md` §2.17).
- The staging recipient list, `STAGING_MAIL_ALLOWLIST` (ADR 0043 Decision 2, `SKILL.md` §2.13). In the staging `.env`, a comma-separated list of the addresses staging may email: the project owner's test address, and `CLINIC_INBOX` too if staging should receive the form emails. At most 10 addresses, each one plain address; spaces around them are ignored and case does not matter. Never a clinic, family or other real person's address, and never written in the repository (the example file has `CHANGE_ME@example.invalid`).
  - **It fails closed.** With `APP_ENV=staging` and `MAIL_TRANSPORT=smtp`, the API refuses to start if the list is missing, empty or has an entry that is not one address (`STAGING_MAIL_ALLOWLIST is required ...` or `... entry N must be one plain email address` in `docker compose logs api`; the message never shows the value). With `memory` it is not required, since nothing is sent.
  - **Production refuses it.** With `APP_ENV=production` the API does not start if the setting is present at all, even empty. Only `compose.staging.yaml` passes it to the API, so the production `.env` never needs it.
  - **What happens to other email.** A code email to an address not on the list is never handed to the mail server: its outbox row ends `cancelled` with its code cleared, and the log has `outbox.cancelled` with `"reason":"not_on_staging_list"` and no address. Every other send (the assessment request form's emails, which do not use the outbox) goes through the same check: it is not sent, and the log has `mail.not_sent` with the same reason. A form whose clinic email is refused answers "Your request wasn't sent", so put `CLINIC_INBOX` on the list to test the form.
  - After changing the list: `docker compose up -d api` in `/opt/lfh/staging`, so the API reads it again. `compose.staging.yaml` gained the line that passes it; the server must hold that version (on staging the update installs it, ADR 0049), or the API never sees the list and, with `smtp`, refuses to start.
- In the staging `.env`, `CLINIC_INBOX` is a test address the project owner owns, never the clinic's inbox. It is the Reply-To of staging email (`SKILL.md` §2.13, ADR 0043).
- Code emails (ADR 0038, `SKILL.md` §8.24). With `MAIL_TRANSPORT=smtp` the API runs the outbox worker on the `lfh_worker` login, so `.env` must hold `DB_WORKER_PASSWORD` (the API refuses to start without it) as well as the four `SMTP_` values. The worker sends six kinds (`CODE_EMAIL_KINDS` in `apps/api/src/notifications/code-emails.ts`): the four code emails (`verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`) and two notices with no code (`change_email_notice`, and `recovery_codes_notice` from ADR 0045). It looks for queued rows of these kinds every 10 seconds. A code email is sent only while its code still works (15 minutes) and only if the account still fits it; otherwise the row ends as `cancelled` or `failed` with the code cleared. So on the day `memory` is switched to `smtp`, older queued code emails are ended, not sent late. A notice is tried for up to 24 hours (§8.6) and is never replaced by a newer row; `recovery_codes_notice` is sent to any account that is not erased. Every other kind of email stays queued until build plan row 7.
- Watching these emails: the API log has one line per email (`outbox.sent`, `outbox.retry`, `outbox.failed`, `outbox.cancelled`) with the outbox row ID, the kind and a short error code such as `smtp_550`, never an address, a code or the mail server's reply text (§10.8). Every 5 minutes `outbox.stats` gives the counts since start-up (sent, failed, retries, cancelled) and how many email rows of those six kinds are still `pending` or `sending` and how old the oldest of them is (§8.7). Other kinds are not counted. There is no screen for failed emails yet (build plan row 7).
- The fee list (`FEE_LIST_JSON`) stays empty until the clinic owner approves the amounts (§14.5, §16.64).
- The CSP is sent by the edge Caddy. Each page also carries a stricter CSP meta tag, with hashes of its own inline scripts, written at build time (`apps/web/scripts/csp.mjs`).
- Staging answers `/robots.txt` with `Disallow: /` and sends `X-Robots-Tag: noindex, nofollow`.
