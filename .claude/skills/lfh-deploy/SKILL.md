---
name: lfh-deploy
description: Runbook for the Love Faith Hope website's server, CI/CD, staging, releases, rollback, backups, restore tests and monitoring (Hostinger VPS in Malaysia, Docker Compose + Caddy, GitHub Actions, restic → Backblaze B2). Use in the main chat for any server setup, deploy, release, rollback, backup, restore or monitoring task. Replaces the former DevOps & Release Engineer agent (ADR 0008).
---

# lfh-deploy: server and release runbook

Run this in the **main chat**, step by step, so the owner can follow and step in. Server work needs the owner for purchases, logins, DNS and secrets. Never type a password, key or token yourself; the owner enters them (project safety rules).

**The rules are in `SKILL.md` (repo root) §2, plus §9.3, §9.8 and §10.8–10.9. The design is in ADR 0003 (hosting layout) and ADR 0004 (region).** This runbook gives the order of work. For convenience at the server it keeps a few values (retention counts, log sizes, ports) next to the § number they come from; the rule itself lives in `SKILL.md`, and if the two ever differ, `SKILL.md` wins and this file is fixed.

## 1. Server setup (once per VPS)
1. Owner buys the Hostinger KVM VPS in **Malaysia** (location can't change later) and the domain (`SKILL.md` §2.9, §16.4).
2. Harden per `SKILL.md` §2.11 (SSH and the hPanel console, ADR 0016 and 0017): non-root admin user, fail2ban, automatic security updates.
3. Docker Compose per ADR 0003: `caddy`, `web`, `api`, `postgres`; migrations, backups and restores are one-shot jobs (ADR 0058). Only `caddy` publishes ports; PostgreSQL on `internal: true` networks (§2.10).
4. PostgreSQL 18: pin an exact 18.x image tag; mount the volume at `/var/lib/postgresql`, **never** `/var/lib/postgresql/data` (§2.2, §2.12).
5. Run `infra/bootstrap.sql` once as `postgres` to create the logins `lfh_owner`, `lfh_app`, `lfh_worker`, `lfh_auth`, `lfh_backup`. Passwords come from psql variables the owner types, never from Git (§4.7, §12.10).
6. Secrets: one env file per environment on the server (for example `/opt/lfh/prod/.env`, mode 600). GitHub Actions holds **only** the SSH deploy key and the registry token (§2.17). The list of secrets is in ADR 0003 (open point: the code-hash HMAC key, §16.13).
7. Staging: a separate Compose project on the same VPS with its own database and secrets, synthetic data only, basic auth, `noindex` (§2.13).
8. DNS for email: Amazon's DKIM records, SPF, DMARC (`p=none` first) (§8.14; steps in `email-service-setup.md`).

## 2. CI (GitHub Actions)
- On every PR: lint, type check, unit, API and database tests (including the API permission test suite, §15.16), Playwright with axe, the DM §10 database checks, the precache check (§9.7, §12.11).
- Build `web` and `api` images on GitHub Actions, tagged with the commit SHA. Nothing is built on the VPS (§2.14).
- When CI is first added, make these checks **required status checks** on `main` in branch protection, in the same change (`SKILL.md` §15.17). The owner holds the admin rights to turn this on.

## 3. Release (staging on every merge; production only with QA GO + clinic approval, §2.16)
Staging updates itself (§2.24, ADR 0020) and installs its own server files: the staging `compose.yaml` and `compose.staging.yaml` and the edge `Caddyfile`, from the deployed SHA, validated first, with automatic rollback (ADR 0049). The edge `Caddyfile` only while production shows the holding page; once the real site is open it changes only with a planned release (§2.24, ADR 0075). The owner installs nothing for those files after a merge. A merge that changes `infra/deploy/` still needs the owner's hand install of the script or unit (`infra/README.md` 6.5): give the merge SHA and the `sha256` values read from git at that commit, never typed from memory. A merge that changes the edge `compose.yaml` is also a hand install. After every merge, have the owner check that staging runs the merge commit (`IMAGE_TAG`); after one that changes a server file, also the update's log line for it (`journalctl -u lfh-staging-deploy`, `installed ... (sha256 <old> -> <new>)`). Every server command goes to the owner on one line, alone in its own block, one at a time. The steps below are for production.
1. QA gives its GO at the SHA to release: the production build on a PC, and on staging what a PC can't show, with `IMAGE_TAG` at that SHA (`SKILL.md` §2.16, ADR 0074). Merge nothing to `main` during these tests: staging would move. Production only in quiet hours. Before the first switch to the real site (`PROD_SITE=site`), the server runs the update script that leaves the edge `Caddyfile` alone once the site is open (§2.24, ADR 0075; `infra/README.md` §3): give its `sha256`, read from git.
2. The pre-deploy backup (§2.15, §2.18; `infra/README.md` §5). No release without it.
3. If a compose file changed since the version production runs, the owner installs it from the release commit, checking the new and the old `sha256` you give (and the old one's first 12 characters), and the old copy stays on the server for a rollback (`infra/README.md` §5, ADR 0039). Then pull the new images by SHA tag.
4. One-shot `migrate` container as `lfh_owner` (dbmate).
5. `up -d api web`.
6. Straight after the switch, because nobody saw this build on the server before (ADR 0074), Playwright smoke checks: home, services, the request form, `/api/v1/health`, no console errors. While the production build has no account pages (§3.1, ADR 0029): `/sign-in` and `/api/v1/auth/session` answer 404. Once accounts are on in production: also sign-in, booking and the staff dashboard.
   Then, only if `infra/caddy/Caddyfile` changed since the version the edge runs: the owner installs it from the release commit (`infra/README.md` §5, ADR 0075), and the smoke checks run again, staging and `www` included. Say in every release whether it changed, and if it must go in first; if it changed, give the release commit SHA, the new and the old `sha256`, and the old one's first 12 characters, all read from git. Staging can't try this file first: both sites share it.
7. **If a smoke check fails: roll back.** If this release installed a compose file or the edge `Caddyfile`, put the old one back first (`infra/README.md` §5; the old edge files stay in `~/lfh-edge-install`, and are never written back from a missing or empty copy). Then go back to the previous SHA tag and alert. Rolling back code does not undo a migration: follow that migration's recovery note (§12.2, §12.4). Once accounts are open on production, never go back to a release from before migration 0042 (§12.4, ADR 0072 Decision 7).

## 4. Backups and restore
- Nightly `pg_dump -Fc` → restic (encrypted) → Backblaze B2; keep 14 daily, 8 weekly, 12 monthly and the last 3 days. Staging is not backed up (§2.18). A removed backup can be recovered for 14 days, and the server's key must not be able to delete for good (§2.18, ADR 0062). A person looks at the store from the Backblaze account every week: `RELEASE.md` section 4 (§2.18, ADR 0066). Set-up, timers, day-to-day commands and a real restore: `infra/README.md` section 8 (ADR 0058).
- **Monthly restore test** into a throwaway database, by timer; write the date and result in `RELEASE.md` (§2.19).
- **Real restore:** only with the owner, `RELEASE.md` section 5 beside `infra/README.md` 8.6. The site stays closed to families until what was undone since the backup is done again. With family data in the backup it stays closed completely: staff-only mode is decided but not built (`SKILL.md` §3.25, §16.94).
- Installing or changing the timer files is a hand install (`infra/README.md` 8.4): give the commit SHA and `sha256` values read from git.
- The restic password and B2 keys live in the **owner's password manager**. Lost restic password = backups can't be opened.

## 5. Monitoring
- UptimeRobot Free on `/` and `/api/v1/health` every 5 minutes; Healthchecks.io for the backup heartbeat (§2.20, ADR 0060).
- Alerts: nightly backup failed or no snapshot in 26 hours (§2.19); disk, memory, CPU; a reminder more than 30 minutes late in the outbox (§8.7).
- Logs: structured, no personal data; Docker logs rotate at 10 MB × 5; Caddy access logs kept 14 days (`NEEDS CLINIC APPROVAL`, before Launch 1) (§10.8, §10.9).
- PWA: Caddy serves `/sw.js` with `Cache-Control: no-cache`, and `no-store` on `/portal*`, `/staff*`, `/account*` (§9.3, §9.8).

## 6. Documents to keep current
- `RELEASE.md` (plain language): deploy, roll back, restore, rotate secrets, what to do if the site is down.
- Monthly cost in ₱ in `decisions/README.md` (§2.23).

## Open owner decisions this runbook depends on
Cloudflare in front (§16.5), disk encryption (§16.10). VPS term and staging were decided by ADR 0016 (§16.4); the handover date to the clinic is still open.
