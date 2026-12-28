# ADR 0003: Hosting layout on one Hostinger VPS

- **Status:** Accepted (owner, 2026-12-02). The data model review amendment (two extra DB logins `lfh_worker`, `lfh_auth`) was approved by the owner on 2026-12-02. "Database roles" was amended by ADR 0033 (2026-12-10): `lfh_owner` also runs named, reviewed one-time setup steps. "Monitoring" was amended by ADR 0060 (2026-12-28): two free services instead of UptimeRobot Solo. "Backups and restore test" was amended by ADR 0062 (2026-12-28): a removed backup can be recovered for 14 days.
- **Date:** 2026-12-02
- **Deciders:** Project owner. DevOps & Release Engineer builds it in Phase 4.

## Context
The owner fixed Hostinger, self-hosted PostgreSQL, Docker, restic backups to Backblaze B2 and a paid external uptime monitor. Hostinger runs PostgreSQL only on a VPS, which is self-managed: we own security, updates, backups and monitoring. ADR 0001 gives us four parts: Caddy, `web` (static files), `api` (NestJS) and `postgres` (18). **Docker note for 18:** the official image's `PGDATA` is `/var/lib/postgresql/18/docker`, so mount the volume at `/var/lib/postgresql` (never `/var/lib/postgresql/data`, or data can be lost on container rebuild). Pin an exact 18.x tag; the backup container uses an 18 `pg_dump`. Traffic is small (hundreds of families). Builds run on GitHub Actions, not on the VPS.

## Options considered

**Where staging lives**
| Option | Pros | Cons | Extra cost |
|---|---|---|---|
| **A. Same VPS, fully separate Compose project** | No extra bill. Same OS and Docker as production, so tests are realistic. | A runaway staging process could slow production. A server-level mistake hits both. | ₱0 |
| B. Second small VPS (KVM 1) | Full isolation. | Second server to patch, back up and monitor. | about ₱409 to ₱679/month |

**Plan size**
| Plan (Hostinger PH) | vCPU / RAM / disk | Price/month | Fit |
|---|---|---|---|
| KVM 1 | 1 / 4 GB / 50 GB NVMe | ₱409 promo (24-month), ₱679 renewal | Works, but tight for prod + staging + two databases + images + local dumps |
| **KVM 2** | 2 / 8 GB / 100 GB NVMe | **₱529 promo (24-month, ₱12,696 upfront), ₱819 renewal** | Comfortable headroom |
| KVM 4 | 4 / 16 GB / 200 GB | ₱749 promo, ₱1,629 renewal | More than we need |

Rough memory need: Caddy ~50 MB, two web containers ~40 MB, two API processes ~250 MB each, production Postgres ~1 GB, staging Postgres ~300 MB, OS ~500 MB. About 2.5 GB at peak.

## Decision
**One Hostinger KVM 2 VPS in Malaysia (ADR 0004), Docker Compose, staging on the same VPS as a separate Compose project.**

### Layout
```
              Internet (HTTPS 443, HTTP 80 redirects to 443)
                                 |
                     +-----------+-----------+
                     |  caddy (only public    |
                     |  container, auto HTTPS,|
                     |  security headers)     |
                     +--+---------------+-----+
       <domain>         |               |        staging.<domain> (password + noindex)
            +-----------+----+     +----+--------------------+
            | prod  network  |     | staging network         |
            | web  (static)  |     | web-staging             |
            | api  (NestJS) -+--+  | api-staging -----+      |
            +----------------+  |  +------------------|------+
                                |                     |
            +-------------------v--+     +------------v---------+
            | prod-db net (internal)|    | staging-db (internal)|
            | postgres 18           |    | postgres-staging 18  |
            | backup (restic, cron) |    | synthetic data only  |
            +-----------+-----------+    +----------------------+
                        |
                        v  encrypted restic snapshots
                 Backblaze B2 (off-site)

  api  -> Brevo (email, SMTP relay), Web Push services   [outbound TLS]
  External uptime monitor -> https://<domain>/ and /api/v1/health
```
- Caddy routes `/api/*` to `api:3000`, everything else to `web:8080` (a small Caddy image holding the static export). Same for staging.
- **Staging:** own containers, own Postgres container and volume, own secrets, **synthetic data only**, HTTP basic auth, `X-Robots-Tag: noindex`. CPU and memory limits on staging containers so it can't starve production.

### Network rules
- Hostinger firewall and `ufw`: open only 80, 443 and SSH. SSH keys only, no root login, no passwords, fail2ban.
- **PostgreSQL is never published to the host or internet.** It sits on Docker networks marked `internal: true`. Only `caddy` publishes ports. Important: ports published by Docker bypass `ufw`, so the rule is "no `ports:` on anything except caddy", checked in review.
- Admin access to the database is through an SSH tunnel and `docker exec`, never an open port.

### Secrets
- Each environment has an env file on the server, for example `/opt/lfh/prod/.env`, mode `600`, owned by the deploy user. Never in Git.
- App secrets (DB passwords, Brevo SMTP key, Brevo webhook secret, VAPID private key, TOTP encryption key, two code HMAC keys (short-lived codes; MFA recovery codes), amended 2026-12-05 by ADR 0014) live **only on the server**. GitHub Actions holds only the SSH deploy key and the registry token.
- A master copy of every secret, the restic password and the B2 keys is kept in the owner's password manager. If the restic password is lost, the backups can't be opened.

### Database roles (detail by database-engineer)
| Role | Used by | Can |
|---|---|---|
| `postgres` (superuser) | initial setup only | everything; password in password manager, not in the app env |
| `lfh_owner` | dbmate migrations during deploy | owns the schema; runs DDL |
| `lfh_app` | the API | read/write data only; no DDL; not owner; no `BYPASSRLS`, so row-level security applies |
| `lfh_backup` | nightly backup job | read-only with `BYPASSRLS` (needed for complete dumps) |
| `lfh_readonly` (optional) | reports | read selected views |

**Amended 2026-12-02 (data model review):**
| Role | Used by | Can |
|---|---|---|
| `lfh_worker` | outbox worker, nightly jobs, and reading the fee list for the public request confirmation (ADR 0014 Decision 7), in the API process (own small pool) | only the tables and policies jobs need (`TO lfh_worker`); runs `lfh.run_retention()`; no DDL, no `BYPASSRLS` |
| `lfh_auth` | sign-in, sign-up, codes, session lookup, the signed-in user's own credential changes, and sign-out / sign out everywhere / "your sessions" for every user, all found through the session hash (ADR 0014) (own small pool) | auth tables, `audit.auth_event`, and INSERT on `lfh.notification` for code and change-of-email emails (ADR 0014); **no grant on child, family, appointment, consent, screening, meeting-link or payment tables**; no DDL, no `BYPASSRLS` |
- These replace the draft idea of "pseudo-roles" set through `app.role`, which any API code could have claimed. Two more passwords go in the server env file and the owner's password manager. There is no extra cost.
- **Bootstrap (once, as `postgres`):** a reviewed `infra/bootstrap.sql` creates the logins, makes `lfh_owner` the database owner (not superuser), gives `lfh_backup` `BYPASSRLS`, creates `btree_gist`, revokes `TEMP` and `CREATE` on schema `public` from `PUBLIC`, and sets `log_statement = 'ddl'`. After that the superuser is not used by any running service. `lfh_readonly` and the `reports` views are deferred until someone needs reports.

### Backups and restore test
- Nightly `pg_dump -Fc` by the `backup` container, sent to **restic** (encrypts on the server before upload) and stored in **Backblaze B2**. Technical retention: 14 daily, 8 weekly, 12 monthly snapshots.
- Extra dump before every production deploy. Hostinger's free weekly VPS backup stays on as a second copy.
- **Monthly restore test** into a scratch container: restore, run row counts and a smoke query, record date and result in `RELEASE.md`. Alert if the nightly job fails or no snapshot appears in 26 hours.
- Staging is not backed up (synthetic data).
- **NEEDS CLINIC / COUNSEL REVIEW:** a deleted family's data stays inside old encrypted backups until those snapshots expire (up to 12 months with the retention above). The privacy notice and retention rules must allow for this, or the retention must be shorter.

### Logs
- Docker `json-file` logs with rotation (10 MB x 5 files per container).
- API logs are structured JSON (for example `nestjs-pino`) with a request ID. **No personal data in logs:** log user UUIDs, never names, emails, phone numbers, Zoom links, cookies or request bodies.
- Caddy access logs contain IP addresses (personal data). Keep 14 days (`NEEDS CLINIC APPROVAL`).
- No outside error-tracking service at launch (it would be one more processor). Revisit with an ADR if needed.

### Updates and rollback
1. GitHub Actions: lint, tests, build `web` and `api` images tagged with the **commit SHA**, push to a private GitHub Container Registry.
2. Deploy over SSH (quiet hours): pre-deploy dump, pull images, run the one-shot `migrate` container (dbmate as `lfh_owner`), `docker compose up -d api web`, smoke checks.
3. If smoke checks fail: switch the tag back to the previous SHA and `up -d` again, then alert. Rolling back code does not undo a migration, so migrations follow expand-then-contract: the previous release must still work on the new schema.
4. Staging gets every merge to `main`; production only after QA GO and clinic approval. **Amended 2026-12-08 (ADR 0020):** staging is not deployed over SSH. A timer on the server pulls each new `main` version itself, checks health and rolls back on failure. GitHub holds no server access.
5. Maintenance: OS security updates automatic; rebuild images monthly for base-image patches; PostgreSQL 18 minor updates quarterly after a backup (read each release's REINDEX notes); major upgrade planned before 18's end of support (Nov 2030).

### Monitoring
- **UptimeRobot Solo** (paid, outside the VPS) checks `/` and `/api/v1/health` every minute. Alerts to the clinic owner and the owner. **Amended 2026-12-28 (ADR 0060):** UptimeRobot Free, every 5 minutes, and Healthchecks.io for the backup heartbeat.
- Disk, memory and backup-job alerts from a small script or the monitor's heartbeat check.

## Consequences
**Good:** One server, one bill, one place to look. Only Caddy faces the internet. Clear rollback by image tag. Off-site encrypted backups with a tested restore.

**Bad:** Single point of failure: if the VPS is down, the site is down (accepted for a clinic this size; the monitor tells us fast). Staging shares hardware with production. We do our own patching. The 24-month promo needs ₱12,696 upfront and renews higher.

## Cost (₱ per month, estimates, checked 2026-12-02)
| Item | Launch 1 | Launch 2 | Source / note |
|---|---|---|---|
| Hostinger KVM 2 (Malaysia) | ₱529 | ₱529 | Promo on 24-month term; ₱819 after renewal. VAT treatment not shown (**unverified**) |
| Domain `.com` | ₱85 | ₱85 | ₱1,019/yr renewal (first-year promo ₱389). `.ph` not priced (**unverified**) |
| UptimeRobot Solo | ₱630 | ₱630 | US$10/month monthly (US$9 annual) at ₱63/US$ |
| Backblaze B2 | ₱0 | ₱0 | First 10 GB free; our encrypted dumps should stay under that |
| Email: Brevo (ADR 0005) | ₱0 | about ₱567 | Free plan in Launch 1; Starter (from US$9) recommended for Launch 2, ₱0 if the owner keeps Free |
| **Total** | **about ₱1,250** | **about ₱1,810** | about ₱2,100 after the VPS renews at ₱819 (₱1,250 / ₱1,540 if Brevo stays Free) |

Decided 2026-12-11 (ADR 0037): Brevo stays on the Free plan for Launch 2, so the Launch 2 figures are the "if Brevo stays Free" ones: about ₱1,250, and about ₱1,540 after the VPS renews.

Decided 2026-12-28 (ADR 0060): free monitors instead of UptimeRobot Solo, ₱630 less in every total: about ₱610, and about ₱900 after the VPS renews.

Exchange rate: ₱63 per US$ is a planning figure from October 2026 forecasts (**unverified**; check BSP rate before budgeting). Not included: VAT where prices exclude it, a domain mailbox (owner choice), optional Hostinger daily-backup add-on (not needed).

## Follow-ups / open questions
- ~~**Owner:** approve KVM 2 on a 24-month term (₱12,696 upfront), or KVM 1 to save ₱120/month?~~ Decided 2026-12-07 (ADR 0016): KVM 2 on a **12-month** term, in the owner's account until handover. The 24-month figures in the Cost table are the original estimate.
- ~~**Owner:** staging on the same VPS (recommended) or a second VPS?~~ Decided 2026-12-07 (ADR 0016): same VPS.
- **Owner:** optional Cloudflare in front for DNS/DDoS (it would see traffic to public pages; needs its own ADR).
- DevOps: write `RELEASE.md` (deploy, rollback, restore, secret rotation, "site is down") and the monthly cost table.
- Recheck all prices on the day of purchase.

## Sources (checked 2026-12-02)
- Hostinger PH VPS plans and prices: https://www.hostinger.com/ph/vps-hosting
- Hostinger PH domain prices: https://www.hostinger.com/ph/domain-name-search
- Backblaze B2 pricing: https://www.backblaze.com/cloud-storage/pricing
- UptimeRobot pricing: https://uptimerobot.com/pricing/
- Docker and ufw (published ports bypass host firewall rules): https://docs.docker.com/engine/network/packet-filtering-firewalls/
- restic encryption design: https://restic.readthedocs.io/en/stable/100_references.html
- Exchange-rate forecasts (planning only): https://primexbt.com/market-research/usd-php-forecast/ ; official rates: https://www.bsp.gov.ph/statistics/external/day99_data.aspx
- Brevo plans: see ADR 0005 sources (https://help.brevo.com/hc/en-us/articles/208589409)

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-02 | First draft (Proposed) | System Architect |
| 2026-12-02 | Owner removed SMS, chose Brevo: outbound services, secrets list and cost table updated | Owner / System Architect |
| 2026-12-02 | Database roles: added `lfh_worker` and `lfh_auth` logins (instead of pseudo-roles via `app.role`), bootstrap script steps, `lfh_readonly` deferred. Accepted from data model review (`db/data-model-review.md`) | System Architect |
| 2026-12-07 | VPS bought on a 12-month term, staging on the same VPS, owner's account until handover: follow-ups marked decided (ADR 0016) | Owner / Chief AI |
| 2026-12-10 | Status note: "Database roles" amended by ADR 0033 (`lfh_owner` also runs named one-time setup steps) | Owner / Chief AI |
| 2026-12-11 | Cost note: Brevo stays Free for Launch 2 (ADR 0037) | Owner / Chief AI |
| 2026-12-26 | Status note: how the backup, restore test and restore run is in ADR 0058 (one-shot jobs with a timer, not a container that always runs; every backup of the last 3 days is kept too) | Chief AI |
| 2026-12-26 | Note: the 14 days for the visitor access logs need the clinic and counsel, before Launch 1 (ADR 0059) | Chief AI |
| 2026-12-28 | Status and cost notes: Monitoring amended by ADR 0060 (two free services) | Project owner / Chief AI |
| 2026-12-28 | Status note: Backups amended by ADR 0062 (a removed backup can be recovered for 14 days, so erased data can stay about 14 days longer than the 12 months) | Project owner / Chief AI |
