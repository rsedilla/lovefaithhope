# SKILL.md: Love Faith Hope website rule book

**Status:** Version 1, approved by the owner 2026-12-03 (ADR 0009). Open points stay in §16 until decided.

## Purpose
This is the single list of binding rules for the Love Faith Hope Speech Therapy website, booking system, parent portal and staff dashboard.
Every agent follows it. The Architecture Guardian reviews every PR against it.
Each rule is short, checkable, and ends with its source in brackets. This file adds no new decisions.

## Order of precedence
1. Owner and clinic decisions (project owner; clinic owner / licensed SLP for clinical and policy points).
2. **This file (SKILL.md).**
3. ADRs in `decisions/`, `db/data-model.md`, `03 Release Plan (PRD).md`.
4. Agent files in `.claude/agents/`.

If an agent instruction conflicts with this file, this file wins. If this file conflicts with an owner or clinic decision, the decision wins and this file is fixed.

CLAUDE.md holds the process rules (review, Definition of Done, API permission test suite, branches); this file holds the product rules. Where they overlap, this file wins. [ADR 0009]

## How this file changes
- A new decision updates its ADR **and** this file in the same change (same PR).
- Never restate a rule in another file. Cite it instead, for example `SKILL.md §4.6`.
- Rule numbers are never reused. A removed rule keeps its number with the word "Removed" and the reason.
- If the sources are silent or disagree, the point goes to §16 (Stop Conditions), not into a rule.

## Source abbreviations
Brief = `00 Project Brief.md` · PRD = `03 Release Plan (PRD).md` · ADR 000N = `decisions/YYYY-MM-DD-000N-*.md` (headings or numbered items) · DM = `db/data-model.md` draft 3 (section numbers) · Review = `db/data-model-review.md` · BR = `clinical/booking-rules.md` · Brand = `design/brand/brand.md` · SLP-check = `.claude/skills/slp-content-check/SKILL.md` · agent:name = `.claude/agents/<name>.md` · agent@phase0:name = that agent file as it was at tag `phase0-agents` (commit ce9143f), before ADR 0008 merged the team (read with `git show phase0-agents:.claude/agents/<name>.md`) · skill:name = `.claude/skills/<name>/SKILL.md`.

---

## §1 Non-negotiable principles

- **1.1** A parent sees only the children linked to them by a **confirmed** link, checked by the API on every request and again by PostgreSQL row-level security. [ADR 0002 Linking, Enforcement; PRD FR-20]
- **1.2** Children's health information is sensitive personal information under the Data Privacy Act. Collect only what each step needs. [CLAUDE.md Data rules; Brief Website scope; PRD §6 Privacy]
- **1.3** Previews, tests, seeds and mockups use synthetic data only, never real families or staff. The one exception is the clinic owner's own published page content (§14.18). [CLAUDE.md Data rules; DM §10 item 8; agent@phase0:ui-ux-content-designer; ADR 0030]
- **1.4** There is no SMS anywhere. Channels are email to every parent (always) plus Web Push for parents who opt in. [ADR 0005 Context; Brief Teleconsult; PRD FR-36]
- **1.5** Teleconsult is link only: no Zoom API, no integration, no session recording. [Brief Teleconsult; ADR 0001 §2; PRD §7]
- **1.6** Nothing personal is stored on the phone: no personal data in service-worker caches or browser storage. [ADR 0006 What is NEVER cached; Brief PWA]
- **1.7** No colour or label judges a child. Status always shows an icon plus a word. [ADR 0001 §5; PRD §6]
- **1.8** Never invent fees, credentials, clinical claims, outcomes or reviews. Final approval belongs to the project owner and the clinic owner / licensed SLP. [CLAUDE.md; agent:chief-ai Chain of command]
- **1.9** Legal and clinical points are marked `NEEDS CLINIC APPROVAL`, `NEEDS SLP APPROVAL` or `NEEDS COUNSEL REVIEW`. Agents never decide them. [decisions/README How to use; agent@phase0:system-architect Rules]
- **1.10** Use boring, proven tools a small team can run. A new service or library needs an ADR. [agent@phase0:system-architect Rules; agent@phase0:full-stack-developer Stack]
- **1.11** No secrets in the repo. Configuration comes from environment variables on the server. The server's address is never written in the repo either; it lives in the owner's password manager. [ADR 0003 Secrets; ADR 0016 Decision 5]
- **1.12** Every hard-to-reverse choice has an ADR. A decision is never edited away; a change gets a new ADR that says "Supersedes ####". [PRD §6 Maintainability; decisions/README How to use]

## §2 Platform and stack

- **2.1** API: NestJS + TypeScript, REST under `/api/v1`, built and deployed as its own image. [ADR 0001 §2, §4.2]
- **2.2** Database: self-hosted PostgreSQL 18 with an exact 18.x image tag pinned. No ORM and no query builder. [ADR 0001 §2, §3d; ADR 0003 Context]
- **2.3** Web: Next.js + TypeScript with static export (`output: 'export'`). No API routes, server actions, middleware or server cookies. [ADR 0001 §4.1; agent@phase0:full-stack-developer Stack]
- **2.4** Portal and staff pages are static shells that fetch data from `/api/v1` after sign-in. IDs travel in a query string or client state (for example `/portal/appointment?id=<uuid>`), never inside an HTML file. [ADR 0001 §4.1]
- **2.5** Public content (services, team, fees, FAQ, articles) lives in the repo and is published by a rebuild. [ADR 0001 §4.1]
- **2.6** Web and API share one origin. Caddy sends `/api/*` to `api` and everything else to `web`. No `api.` subdomain and no CORS. [ADR 0001 §3b, §4.2; ADR 0003 Layout]
- **2.7** One Git repo: `apps/web`, `apps/api`, `db/migrations`, `infra/`. Three images: `web` (static files in a small Caddy image), `api`, and `migrate` (dbmate, psql, migrations and seeds; run only as a one-shot job). The `web` image holds two builds of the site, staging and production; the web container's `LFH_ENV` picks one, and a missing or unknown value serves nothing. Sample content, and account pages before accounts launch (§3.1), exist only in the staging build; approval flags (§14.1) show in both, and production is not released while any approval flag remains. [ADR 0001 §4.7; ADR 0026; ADR 0029]
- **2.8** Styling: Tailwind CSS v4. Brand tokens are defined once in `@theme`; components contain no raw hex values. [ADR 0001 §2, §5]
- **2.9** Hosting: one Hostinger KVM 2 VPS in the Malaysia (Kuala Lumpur) data center, running Docker Compose with `caddy`, `web`, `api`, `postgres` and `backup`. The OS is Ubuntu 24.04 LTS; moving to a newer release needs an ADR. [ADR 0003 Decision; ADR 0004 Decision; ADR 0016 Decision 1]
- **2.10** Only `caddy` has a `ports:` entry. PostgreSQL sits on `internal: true` networks and is never published. Admin access is by SSH tunnel and `docker exec`. [ADR 0003 Network rules]
- **2.11** Firewall opens only 80, 443 and SSH. SSH uses keys with a passphrase only, no root login, no passwords, with fail2ban. The hPanel web console (not SSH) is a second allowed way in. Root and the admin user each have a password for it, kept only in the owner's password manager. The Hostinger account behind it keeps two-step sign-in on. If two-step sign-in is ever off, both console passwords are locked until it is back on. Both console passwords are changed at the handover to the clinic. The admin user may use sudo without a password and is in the `docker` group. The CI deploy user, when added, has its own key, no sudo and no `docker` group. [ADR 0003 Network rules; ADR 0016 Decision 4; ADR 0017]
- **2.12** The PostgreSQL volume is mounted at `/var/lib/postgresql`, never `/var/lib/postgresql/data`. [ADR 0003 Context; agent@phase0:devops-release-engineer]
- **2.13** Staging is a separate Compose project on the same VPS with its own database and secrets, synthetic data only, HTTP basic auth, `X-Robots-Tag: noindex`, and CPU/memory limits. A staging staff account uses a dedicated test email address the project owner owns (not a personal address), never a clinic, family or other real person's address; the clinic owner's address is used only on production. Neither is written in the repository. Staging may send email through the clinic's Brevo account (the clinic owner agreed 2026-12-12), with its own SMTP key, a sender name that says it is staging and the sender address `staging@lfhspeechtherapy.com`, and only to the addresses on its recipient list (the test address; every email the API sends, outbox or direct); with `smtp` and no list, the API does not start, production refuses the list even when empty, and its `Reply-To` is a test address. It keeps `MAIL_TRANSPORT=memory` until the clinic's Brevo account, its sending-domain records and the staging SMTP key exist, and that list is built and tested. [ADR 0003 Layout; ADR 0041; ADR 0043]
- **2.14** CI on GitHub Actions runs lint and tests and builds the `web`, `api` and `migrate` images tagged with the commit SHA. Nothing is built on the VPS. [ADR 0003 Updates and rollback; ADR 0026]
- **2.15** Deploy order: pre-deploy dump, any changed compose file installed by hand from the release commit (ADR 0039), pull images, one-shot `migrate` container as `lfh_owner`, `up -d api web`, smoke checks. A failed smoke check rolls back to the previous SHA tag. Production deploys run in quiet hours. Staging pulls first, then dumps and migrates, so a failed pull leaves staging as it was (§2.24). A rollback restores the previous images and, on production, any compose file installed for the release (staging's automatic rollback restores the images and any server file the run installed, §2.24); a migration is never rolled back (§12.13). [ADR 0003 Updates and rollback; ADR 0020; ADR 0026; ADR 0039; ADR 0049]
- **2.16** Staging gets every merge to `main`. Production gets a release only after QA GO and clinic approval. QA GO is given on the production build (§2.7), which CI also builds and tests on every commit (§15.17); how QA opens it on the server is open, §16.73. [ADR 0003 Updates and rollback; agent:chief-ai; ADR 0029]
- **2.17** Each environment has one env file on the server (for example `/opt/lfh/prod/.env`, mode 600). GitHub Actions holds only the SSH deploy key and the registry token. [ADR 0003 Secrets]
- **2.18** Backups: nightly `pg_dump -Fc`, encrypted by restic on the server, stored in Backblaze B2; 14 daily, 8 weekly, 12 monthly. Extra dump before each production deploy. Staging is not backed up. [ADR 0003 Backups]
- **2.19** A restore test runs monthly and its date and result go in `RELEASE.md`. An alert fires if the nightly job fails or no snapshot appears in 26 hours. [ADR 0003 Backups]
- **2.20** A paid external monitor checks `/` and `/api/v1/health` every minute. [ADR 0003 Monitoring]
- **2.21** No outside error-tracking service at launch; adding one needs an ADR. [ADR 0003 Logs]
- **2.22** Email goes through Brevo's SMTP relay with `nodemailer` behind a small `Mailer` interface. Brevo marketing features are never used for families. The Brevo account is the clinic's, created by the clinic owner herself, with two-step sign-in on, on the Free plan for Launch 2 (a change of plan edits this rule and amends ADR 0037). [ADR 0005 §1, §2; ADR 0037]
- **2.23** Every ADR has a Cost section in ₱. The current monthly estimate is kept in `decisions/README.md`. [decisions/README Estimated monthly cost, How to use]
- **2.24** Staging updates itself:
  - A timer on the server checks the latest commit on `main`. When all three of its images exist, it moves staging to that SHA: pull, pre-deploy dump, `migrate`, switch. It checks health and rolls back the images if a check fails. A failed `migrate` means no switch.
  - GitHub gets no key or access to the server.
  - The update touches only the staging images, the `IMAGE_TAG` line of the staging `.env`, the staging database and three named files: the staging `compose.yaml` and `compose.staging.yaml`, and the edge `Caddyfile`. Never production, any other `.env` line or file, the edge `compose.yaml` or its own script and unit (ADR 0049).
  - Before it pulls, the update compares those three files with the ones at the new SHA (public repository, no token). A file that differs is checked first (`docker compose config -q`; `caddy validate` with the edge's own image and mounts), and only a valid one is installed, in place, keeping the old copy. Staging compose files go in before the pull; the edge `Caddyfile` only after the pull, the database start, the pre-deploy dump and `migrate` succeeded (at once when staging already runs the SHA and only the `Caddyfile` changed), so a server fault never touches the edge. The edge reloads without a restart, and staging and the production holding page must still answer. If a file fails its check, nothing changes: one log line names the file, the run fails, and the SHA is not recorded as failed. If anything after the install fails, the old files and the previous images go back. A run with no new SHA still checks the files once for the SHA staging runs, if it has not yet confirmed them (ADR 0039 Decision 2, ADR 0049).
  - A SHA that failed is not retried. A timeout or Docker fault in `migrate` counts as a server fault and is retried (ADR 0026).
  - Production never deploys itself (§2.15, §2.16).
  
  [ADR 0020; ADR 0026; ADR 0039; ADR 0049]

## §3 Accounts and sign-in

- **3.1** Launch 1 has no logins. Accounts start in Launch 2. While accounts are off on production, the API serves only the health check and the request form (`/api/v1/health`, `/api/v1/assessment-requests`). Every other route, the account, staff and portal routes included, answers exactly as an unknown route, so the API queues no code email and does not show that accounts exist. (If accounts are turned off after being on, a message already queued still ends by its own rules, §8.6 and §8.24.) Accounts are on only where `LFH_ACCOUNTS` is `on`: staging now, production from Launch 2. [ADR 0002 Applies from; ADR 0042]
- **3.2** Everyone signs in with email + password. An account sees nothing until its email is verified. [ADR 0002 Sign-in]
- **3.3** Passwords: at least 15 characters, no forced symbols or expiry, paste and password managers allowed, checked against a bundled breached-password list. Owner question open, see §16.3. [ADR 0002 Sign-in, Follow-ups]
- **3.4** Passwords are hashed with Argon2id (m = 19 MiB, t = 2, p = 1) via the `argon2` package. A password is never stored or logged in plain text. [ADR 0002 Sign-in]
- **3.5** Verification and reset use a 6-digit code typed into the app, sent only by Brevo email. The email holds the code only, no link. [ADR 0002 Sign-in; ADR 0005 §6]
- **3.6** Codes are stored as HMAC-SHA-256 with a server-side key, are valid 15 minutes, are single use and allow 5 tries. [ADR 0002 Sign-in; DM 1.1]
- **3.7** Sessions are server-side: a random 256-bit ID in the cookie `__Host-lfh_session` (`HttpOnly; Secure; SameSite=Strict; Path=/`). Only its SHA-256 hash is stored. No JWT and no token in browser storage. [ADR 0002 Sessions; DM 1.1]
- **3.8** The session row holds no role. The role is read from `app_user` on every request. [ADR 0002 Sessions (amended); DM 1.1]
- **3.9** Session lifetimes are settings: parents 30 days idle / 90 days absolute, staff 12 hours idle / 7 days absolute. Owner question open, see §16.3. [ADR 0002 Sessions; DM 1.1]
- **3.10** A new session ID is issued at sign-in and after a password or role change. Sign-out deletes the session row. Users can see and end their other sessions. [ADR 0002 Sessions]
- **3.11** A database trigger (SECURITY DEFINER) deletes all of a user's sessions, and so their push subscriptions, when role, status or password changes. [ADR 0002 Sessions (amended); DM 1.1 trigger (a)]
- **3.12** The API rejects a state-changing request whose `Origin` is not our domain or whose body is not `application/json`. [ADR 0002 Sessions]
- **3.13** Therapists, coordinators and admins must use TOTP. Secrets are encrypted with a server env key; 10 recovery codes are stored hashed. A staff session is unusable until its second factor is done. The setup QR code is drawn in the browser (`qrcode.react`, used for nothing else); the secret never goes to an outside service, the page address (path or query string, §2.4) or browser storage, and the setup key is shown as text beside it. No `otpauth://` "open in my authenticator app" link is offered until one is tested on the clinic owner's phone and decided again. At first set-up the current password is re-checked unless the session began with a password sign-in less than 5 minutes earlier; every other re-check always asks. A signed-in staff user can make new recovery codes (password re-checked); the old ones stop working at once. Making new codes (not the first set) emails the account a notice that holds no code; "Sign-in settings" shows how many unused codes are left, never the codes. Making new codes takes no `Idempotency-Key`: each request is a new replacement with its own notice, because the codes can't be shown again. [ADR 0002 Staff second factor; DM 1.1; ADR 0036; ADR 0044; ADR 0045]
- **3.14** While there is one admin (§4.23), a database trigger stops the last active admin from being removed or disabled. Once a second admin exists (the multi-therapist feature), there are always at least two active admin accounts. [ADR 0002 Staff second factor; DM 1.1 trigger (b); ADR 0018; ADR 0022]
- **3.15** "Forgot password" always answers "If an account exists, we sent a code". The same request is the only way a staff account with no password yet asks for its first `set_password` code (§4.23), and the answer stays the same in every case, an account over its send limit included (§3.18). Saving a password with a code (a first password or a reset) never signs in: the user then signs in with it. [ADR 0002 Account recovery; ADR 0035; ADR 0044]
- **3.16** Staff password reset also needs the TOTP code. A lost staff phone is handled with a recovery code first. If those are gone too, the phone is reset by another admin, or, while there is one admin, by a server-only command run by whoever holds the server (no API route reaches it; how it reaches the database and is audited is open, §16.71); either way after an identity check, and logged (the server reset also in `RELEASE.md`). The reset ends all that person's sessions and voids their recovery codes in the same step, so a session on the lost phone can't enrol a new TOTP. [ADR 0002 Account recovery; ADR 0014 Decision 6; ADR 0022]
- **3.17** Changing the account email needs the current password and sends a notice to the old address. For a guardian with no portal account, coordinators and admins may change the contact email, and the change is logged; a guardian with an account changes their own. [ADR 0002 Account recovery; DM 1.2; ADR 0025]
- **3.18** Limits: per account, 5 failures in 15 minutes give a 15-minute cool-down, counted from `audit.auth_event`; failed sign-ins, wrong TOTP codes, wrong recovery codes and a wrong current password in a signed-in re-check all count (a wrong first code while enrolling a new TOTP secret does not), and during the cool-down the second-factor step refuses every code; per IP, 20 attempts per 15 minutes; codes, 5 sends per hour per account. [ADR 0002 Rate limiting (amended); ADR 0015 Decision 2; DM 1.11]
- **3.19** Password hashes, code hashes and TOTP secrets are read and written only through the `lfh_auth` login. `lfh_app` has no grant on them; the only exceptions are definer functions: `create_invite()` writes invite code hashes, `consume_invite()` reads them, and the admin MFA reset clears TOTP rows. One more, granted to `lfh_auth` only, checks an invite code at sign-up without using it up and answers only yes or no (ADR 0027). `lfh_auth` also runs the signed-in user's own credential changes, and finds that user only through the current session hash, never a user ID from the request. Code hashes are HMAC-SHA-256 with two server-side keys, one for short-lived codes and one for MFA recovery codes. [ADR 0014; DM 1.1 Credential rule]
- **3.20** Parent sign-up needs a valid clinic invite code; there is no open sign-up. The API checks the code before making the account, and uses it up once the email is verified. A wrong code gets one answer whatever the reason (§3.15). A parent sees only what they submitted until a coordinator confirms the parent-child link, or until they redeem a coordinator's invite code. [ADR 0002 Linking; DM 1.2; ADR 0027]
- **3.21** Invite codes: 10 characters (50 bits), stored as HMAC, valid at most 72 hours, voided after 5 failures, 5 failures per account per 24 hours, and the account email must match when the clinic recorded one. [DM 1.2, 4.7]
- **3.22** A parent may request a link only for a child they added. A child the clinic already holds is linked by invite when the family has no account, and by a coordinator or admin directly when the parent has one and has sent a request; they first confirm that they checked the parent's identity and relationship to the child, and that is recorded with the link (`NEEDS CLINIC APPROVAL`, §16.84). When a parent adds a child, a name-plus-birth-date check flags a likely match to coordinators and admins only (the clinic owner in Launch 2, §4.23), never parents or therapists; the parent's answer is the same as for no match. A request a coordinator or admin does not approve is stored as `refused`, distinct from `revoked` (a confirmed link later ended). [DM 4.5; ADR 0023; ADR 0051]
- **3.23** A parent may edit or withdraw a request only while it waits. Their access to the child's details ends when the request is refused, withdrawn or closed as a duplicate, in the database as well as the API. A request closed as a duplicate shows as linked, never as "Not approved". A refused request shows "Not approved" for a limited time (a setting, default 30 days) and sends one email that names no child and gives no answer. Requests per account are limited (a setting, default 10 in 24 hours). [ADR 0051]

## §4 Roles and access

- **4.1** There are four roles on `app_user.role`: `parent`, `therapist`, `coordinator`, `admin`. Being on the calendar is a separate `therapist` row. [DM 1.1; ADR 0002 Roles]
- **4.2** What each role may do follows the ADR 0002 roles table. In short: parent, confirmed-linked children only; therapist, own schedule and caseload; coordinator, all clients and link confirmation; admin, also staff accounts, roles and clinic settings. A therapist may add a seat to their own appointment only for a client already on their caseload (a live seat with them, or eligibility they granted and haven't revoked); adding a seat never puts a new client on a caseload. [ADR 0002 Roles; ADR 0014 Decision 8]
- **4.3** A global NestJS guard loads the session and every route is deny-by-default. A route without `@Roles(...)` or `@Public()` fails a startup check and a test. [ADR 0002 Enforcement 1]
- **4.4** The service layer checks ownership with scoped queries. For parents, "not allowed" and "not found" both return 404, including RLS `42501`, `LF001` and `LF021` on another family's row. [ADR 0002 Enforcement 1; DM 3.9; Review N1]
- **4.5** Tests prove that changing an ID in a URL or request body never reveals another family's data. [ADR 0002 Enforcement 4; agent@phase0:full-stack-developer Rule 1]
- **4.6** Row-level security is enabled on every table in schemas `lfh` and `audit`, with a restrictive `require_actor` policy, so a request with no known user sees nothing. [ADR 0002 Enforcement (amended); DM 4.4]
- **4.7** Database logins: `lfh_owner` (migrations, and named, reviewed one-time setup steps run through the database job under the conditions of ADR 0033; nothing else, and never by hand), `lfh_app` (API requests of an active signed-in user), `lfh_worker` (outbox, Brevo webhook, nightly jobs, and reading the fee list for the public request confirmation, ADR 0014 Decision 7), `lfh_auth` (sign-in, sign-up, codes, sessions including sign-out, and the signed-in user's own credential changes, ADR 0014), `lfh_backup` (read-only dumps). [ADR 0003 Database roles (amended); ADR 0033; DM 4.1]
- **4.8** All logins are `NOSUPERUSER NOCREATEDB NOCREATEROLE`. Only `lfh_backup` has `BYPASSRLS`. The `postgres` superuser runs only `infra/bootstrap.sql`. [DM 3.0, 4.1; ADR 0003 Database roles]
- **4.9** Each login has its own small `pg` pool and env password. The worker and auth pools are injected only into the worker and auth modules. [ADR 0001 §4.4 (amended); DM 3.9]
- **4.10** `lfh_auth` has no grant on child, guardian, link, appointment, consent, screening or meeting-link tables. `lfh_worker` has none on `client`, `meeting_link`, screening form answers, consent or eligibility. [DM 4.1]
- **4.11** Every `lfh_app` transaction that touches personal data starts with `set_config('app.user_id', …, true)`, `set_config('app.role', …, true)` and `set_config('app.request_id', …, true)`. [ADR 0001 §4.4; DM §0 Actor context]
- **4.12** `app.role` carries only a human role. The database derives the role from the active `app_user` row and raises `LF902` if `app.role` differs. [ADR 0001 §4.4 (amended); DM 4.2]
- **4.13** There are no other `app.*` settings, and the actor is never passed as a function parameter. [DM §0 Actor context, 4.3]
- **4.14** Every view in `lfh` is `WITH (security_invoker = true)`. No materialized views in `lfh` or `audit`. A CI query enforces both. [ADR 0002 Enforcement (amended); DM 4.4]
- **4.15** Every function sets `search_path = pg_catalog, lfh, pg_temp`. `EXECUTE` is revoked from `PUBLIC` by default and granted function by function. CI checks both. [DM §0 Functions, 4.7]
- **4.16** A SECURITY DEFINER function the API can call is owned by `lfh_owner`, checks the actor first, and returns nothing (NULL, false or an empty set) when not allowed. It is created, revoked from `PUBLIC` and granted in one migration transaction. [ADR 0002 Enforcement (amended); DM 4.7]
- **4.17** Trigger functions, `lfh.check_override`, `lfh.rule_*` and `audit.*` helpers have no `EXECUTE` grant for any login. [DM 4.7]
- **4.18** Integrity triggers that read other families' rows are SECURITY DEFINER. Column-guard triggers are SECURITY INVOKER on purpose. [DM 3.2, 3.6]
- **4.19** `app_user`, `guardian` and `therapist` never get a table-level UPDATE grant. No one changes their own role, status, user link or `is_active`. CI compares grants with the expected list. [ADR 0002 Enforcement (amended); DM 4.6]
- **4.20** `lfh_app` has no DELETE on history tables (appointments, participants, consents, eligibility, steps, links, overrides, clients, guardians, users). Rows change by status; removal happens only in `run_retention()` or `anonymise_family()`. [DM 4.5]
- **4.21** Table policies follow the matrix in DM 4.5. A new table gets RLS enabled in the migration that creates it and a row in that matrix. [DM 4.5, §10]
- **4.22** Parents receive the therapist's `display_name` only, never staff user IDs. [DM 3.9; Review N12]
- **4.23** Launch 2 has **one staff account**: the clinic owner, with role `admin` and a `therapist` row (§4.1). No coordinator or second therapist account is created. No screen for them, and no therapist picker, is built until the multi-therapist feature, a separate paid change with its own ADR. The database and API keep all four roles, their checks (§4.2–4.21) and every API permission test case unchanged. A coordinator-only rule still applies to the API, and the owner uses it through her admin role. On a real database that account is created by a named one-time setup step (§4.7), with no password; its first password is set with a `set_password` code sent only by Brevo email, like the verification and reset codes (§3.5, §16.15), and the setup step never creates or shows a code. A mistyped address must not leave an admin account someone else can claim (ADR 0034 Decision 5). She asks for that first code through "Forgot password" (§3.15). [ADR 0018; ADR 0034; ADR 0035]

## §5 Booking rules

### 5A. Clinical rule values: pointers only

**`NEEDS SLP APPROVAL — not binding until approved`.** The values live in `clinical/booking-rules.md`. Do not copy them into code, tests or this file. Build with the suggested defaults as editable data (§5B).

- **5.1** Booking types (7) and how they map to the 5 public services. [BR §1; DM 1.3]
- **5.2** Ages, online/face-to-face, who may book, what must be done first, caregiver attendance. [BR §1A]
- **5.3** Session lengths, group sizes, lead times, cancel/reschedule windows. [BR §1B]
- **5.4** Rules for every type: age on the session date, instant vs pending confirmation, no-show, room. [BR §1C]
- **5.5** Initial Assessment as the first visit and what it unlocks. [BR §2]
- **5.6** Dyad pairing, privacy and one-family-cancels handling. [BR §3]
- **5.7** Play Group classes, cut-off, under-minimum handling, waitlist. [BR §4]
- **5.8** AAC screening request form, gate and safety wording. [BR §5]
- **5.9** Online-session rules and telepractice consent outline. [BR §6]
- **5.10** Open questions for the SLP, S1 to S24 (S11–S24 from the clinic owner's input); S2 and S12 (session length) are answered. [BR §7; ADR 0010; ADR 0032]

### 5B. Binding mechanics (structure only, no values)

- **5.11** Rule values are rows in `lfh.booking_type`, editable by an admin. No number from BR is hard-coded in a constraint, trigger or TypeScript. [DM header "Rule values are data", 1.3]
- **5.12** Parents cannot book a type until its `rules_approved_at` is set. [DM 1.3]
- **5.13** The API gets bookable types and free slots from `lfh.bookable_types()` and `lfh.free_slots()` and does not re-implement the rules in TypeScript. Triggers are the race-proof backstop. [DM 4.9; Review A6]
- **5.14** The booking window and working-hours checks apply to parents only. Staff can book outside them. [DM 3.3, 3.9]
- **5.15** A parent may reschedule or cancel only a single-client appointment, and only before the cancel window or class cut-off (`LF006`). A parent never changes a whole Dyad or class. [DM 3.6; PRD FR-27]
- **5.16** Parent bookings start `pending` while `clinic_setting.parent_bookings_start_pending` is true (default). See §16.24. [DM 1.3, 3.6; BR §1C]
- **5.17** Only a coordinator or admin may override a rule. The override is stored in `override_rules` with a `rule_override_reason` and logged once in `booking_override`. [DM 3.5; PRD FR-30]
- **5.18** Never overridable: the exclusion constraints, capacity, consent, the guardian-client link, distinct Dyad families, and an approved payment proof on a seat that needs payment (§5.23). [DM 3.5; ADR 0012 Decision 2]
- **5.19** A booking on a parent's behalf records `booked_by_user_id`, `consent_method = 'recorded_by_staff'` when online, and the change log. [DM 3.5; PRD FR-30]
- **5.20** An online seat needs an in-force telepractice consent at the current wording version. If no approved version is current, online booking is closed. [DM 1.3, 1.8, 3.4; PRD FR-26]
- **5.21** AAC screening stores no pass/fail outcome. The gate for AAC Intervention is "screening completed". [DM 1.7; Review §9 table]
- **5.22** The website takes no payment; fees are paid to the clinic outside the site (GCash, bank transfer). The Join link follows §7.4 (confirmed appointments only). [ADR 0010 Decision A5, B; ADR 0011; PRD §7]
- **5.23** Payment is tied to the client's seat (participant), not the appointment. Whether a seat needs payment is the setting `requires_payment` on `lfh.booking_type` (§5.11); default on for the Initial Assessment only until BR S19/S23 are answered. A seat that needs payment stays `pending` until a payment proof is approved, whatever §16.24 decides for other bookings, enforced by a database trigger (§15.1). Payment is online only (GCash or bank transfer, also for face-to-face visits); there is no cash path and no override (§5.18): no `override_rules` value, reason or role confirms an unpaid seat. A free service is a booking type with `requires_payment` off; there is no per-seat waiver. The approval list shows the soonest appointment first. Proposed, waiting for the clinic owner (§16.58): a seat still `pending` at the start time is cancelled automatically; until she confirms, nothing is cancelled automatically and staff cancel by hand. Because approving confirms the seat (§5.25), a seat still `pending` is never a paid one. [ADR 0011 Decisions 3-4; ADR 0012 Decisions 2-3]
- **5.24** Payment proof: the client uploads a GCash or bank-transfer screenshot in the portal, or a coordinator or admin uploads, to that family's seat, the screenshot the family sent by message or email (a family the clinic booked may have no account; ADR 0046 Decision 3; the upload records which staff user made it, never confirms the seat by itself, and is never made by a therapist), with the method and an optional reference number (no amount field). It is sent as base64 inside JSON (§3.12, §11.1 unchanged) on an upload route with its own body limit, with `Idempotency-Key` and a per-account rate limit. The decoded file must be PNG, JPEG or WebP by its first bytes, at most 5 MB, at most 3 per seat whoever uploads them (ADR 0047 Decision 3; a count shown to the parent includes staff uploads, Decision 6), and only one waiting for review at a time (ADR 0014 Decision 7). Staff add one from a "No proof yet" list or the session panel (ADR 0047 Decision 1). Blocks that carry personal data are removed before storing (JPEG APP1 and APP13; PNG `tEXt`, `zTXt`, `iTXt`, `eXIf`; WebP `EXIF`, `XMP`); colour blocks (JPEG APP2, APP14) are kept. It is stored in PostgreSQL with row-level security; no other file storage. [ADR 0011 Decision 1; ADR 0046 Decision 3; ADR 0047]
- **5.25** Only a coordinator or admin approves or rejects a proof (reason from a list, with `Idempotency-Key`). Approving confirms that seat in the same transaction (confirmation sent, Join link as §7.4 allows), and a refused confirm rolls the approval back; rejecting leaves the seat `pending`. A staff-added proof shows the reviewer who added it, with a note to check the clinic's own GCash or bank history; its rejection sends the family no message, and staff tell them directly (ADR 0047 Decisions 4, 5). A parent can never approve, change or delete an approved proof, nor see another family's proof, also in a shared Dyad or class. [ADR 0011 Decisions 3, 5; ADR 0012 Decision 4]
- **5.26** A proof image is served only through `/api/v1`, only to the uploading parent and coordinators/admins (never therapists). For a proof staff added, the seat's parent sees only that the clinic received it and is checking it: never its image, method or reference number (ADR 0047 Decision 2), with the checked `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: no-store`. Never a public URL, never kept on the device (§1.6, §9.6, §9.9). Every view writes an `audit.access_log` row (§10.5). [ADR 0011 Decisions 2, 5; ADR 0047 Decision 2]
- **5.27** Image bytes, file names and payment reference numbers never appear in API logs, change-log values, the outbox payload, email or push. The image is deleted by `lfh.run_retention()` after a set period (§16.59); the payment record (method, reference, status, who approved, when) stays. `lfh.anonymise_family()` removes images and reference numbers (§10.14). [ADR 0011 Decisions 6-7; §10.8, §10.11]
- **5.28** A client's program has a set number of sessions: a setting value (§5.11), default 24 (BR F3). The therapist records each session (number, date, attended or not), and the portal shows "session N of [program length]". Details: §16.46. [ADR 0011 Decision 8]
- **5.29** `payment` and `payment_proof` are history tables: `lfh_app` has no DELETE (§4.20); a parent withdraws an unapproved proof by status. `lfh_auth` and `lfh_worker` have no grant on them (§4.10). [ADR 0011 Decision 2]
- **5.30** Every session is **one patient: one client per appointment**. Launch 1 and Launch 2 offer no Dyad and no Play Group: no page, form choice, screen or booking flow creates a second seat. Session length follows `clinical/booking-rules.md` (§5.3; settled for every booking type by ADR 0032), not this rule. The database and API keep their multi-seat rules (§5.6, §5.7, §6.8, §7.14, §8.12) and every API permission test case unchanged, for a separate paid group feature later. Waits on the clinic owner's confirmation (§16.70). [ADR 0019]
- **5.31** Closing an AAC request without booking needs one reason from a short list (`NEEDS SLP APPROVAL`). The parent sees only a neutral closing message, never the reason. [ADR 0023]
- **5.32** An AAC screening request is made in the portal for a child only (under 18; no birth date on file counts as a child); for an adult, the family messages, calls or uses the public form, and the clinic books (§16.35, §16.45). The office books the screening appointment from the request; the parent does not book it. At most one open request per child, enforced in the database. A parent withdraws only while the request waits; once booked, they cancel the appointment. A cancelled or missed screening appointment sends the request back to waiting, keeping its history. The office books only for a child whose link is confirmed, and withdrawing a waiting child request withdraws that child's open screening request too. Erasing a guardian's data withdraws that guardian's own waiting screening requests; a booked one stays with its appointment, and is withdrawn instead of waiting again if that appointment is cancelled or missed. "Closed" shows on the child's card for the same setting as "Not approved" (§3.23, default 30 days). A closed request gets a nameless "there is an update" email (§8.9, §8.10). [ADR 0052]
- **5.33** Attendance ("Attended" or "Didn't attend") is recorded from the session's start time, never before, enforced in the database. A wrong record can be corrected; the change log keeps the old one, and no email is sent. When an Initial Assessment or AAC Screening is corrected to "Didn't attend", it stops counting as done (the old row is kept, §4.20) unless another attended session supports it or staff marked the step by hand; an AAC request follows the correction. Later booked sessions are listed and stay booked until the clinic cancels them. A recorded session can't be moved or cancelled. Recording a session that still waits for the clinic's answer confirms it, with no confirmation email; one that waits for payment can't be recorded (§5.23). After the Initial Assessment, the clinic owner chooses on the client's page which services the family can book; the site opens nothing by itself (`NEEDS SLP APPROVAL`, §16.88). [ADR 0053]

## §6 Double booking and capacity

- **6.1** Therapist: `EXCLUDE USING gist (therapist_id WITH =, slot WITH &&) WHERE (status <> 'cancelled')`, with `btree_gist`. [ADR 0001 §8; DM 3.1; PRD FR-24]
- **6.2** Room: the same exclusion on `room_id`, `WHERE (room_id IS NOT NULL AND status <> 'cancelled')`. [DM 3.1; PRD FR-24]
- **6.3** Client: a child cannot hold two overlapping seats (`pending`, `confirmed`, `attended`, `no_show`); waitlisted seats do not block. See §16.25. [DM 3.1]
- **6.4** `WITHOUT OVERLAPS` is used only on tables with no cancelled state (therapist time off). [ADR 0001 §8; DM 3.1]
- **6.5** Every instant is `timestamptz`. Every booked period is a finite `tstzrange` with `[)` bounds, at most 4 hours. `Asia/Manila` is used only to convert wall-clock hours and to work out age. [DM §0 Time, 1.6]
- **6.6** A face-to-face appointment has a room and an online one has none (CHECK). The room must be allowed for the booking type. [DM 1.6, 3.3]
- **6.7** A capacity trigger locks the appointment row and rejects a seat over capacity with `LF001`. A full class takes the seat as `waitlisted`. [DM 3.2]
- **6.8** A Dyad is set up only with 2 clients from 2 different families. Each seat is confirmed on its own: if one family has not paid, the session goes ahead for the paid family and the unpaid seat gets no Join link (§5.23). A class goes ahead only at its minimum, unless an office user sets the `class_min_to_run` override. [DM 3.2, 3.4; ADR 0012 Decision 1]
- **6.9** Class capacity cannot be set below the current seat count (`LF012`). [DM 3.2]
- **6.10** An appointment a parent creates must have a participant at commit (`LF024`). The API generates the ID first and inserts without `RETURNING`. [DM 3.6]
- **6.11** The API maps `23P01` by constraint name: `slot_taken` (therapist or room) or `child_already_booked` (client), as `409` with a friendly message. It never shows who holds the slot. [ADR 0001 §4.6; DM 3.1; Review N2]
- **6.12** Buffers are not part of the constraint. The slot finder respects `buffer_after_min`. [DM 3.1]
- **6.13** Time off may be added over existing bookings. The app warns and lists the conflicts. [DM 3.9]
- **6.14** `free_slots()` returns nothing beyond 31 days, for an inactive therapist, or for a type the therapist does not deliver. [DM 4.7; Review N8]
- **6.15** CI tests: two parallel bookings of one slot give exactly one `23P01`; two parallel requests for the last class seat give exactly one `LF001`. [DM §10; PRD Done when Launch 2]

## §7 Teleconsult and Zoom links

- **7.1** The website stores the therapist's own Zoom link as text and opens it. It never calls Zoom. [ADR 0001 §2; Brief Teleconsult]
- **7.2** Links live in the staff-only table `lfh.meeting_link`: one default per therapist and an optional override per online appointment. URLs must start with `https://` and be at most 500 characters. [DM 1.8; ADR 0002 Enforcement (amended)]
- **7.3** `lfh.meeting_link` has no parent policy and no worker or auth grant. [DM 1.8, 4.8]
- **7.4** In the portal, a parent gets a link only from `lfh.join_link()`: confirmed seat of a visible client, online and confirmed appointment, from `join_window_before` (default 15 minutes) before start until the end. A seat recorded "Attended" or "Didn't attend" while the session runs counts as confirmed here, so a late or dropped family can still come in. [DM 4.7, 4.8; PRD FR-32; ADR 0053 Decision 9] By email, the link reaches a family only as §7.9 and §7.10 say.
- **7.5** `lfh.join_link()` logs every call, including denied ones, and returns NULL on deny. The API then answers 404 and commits so the log row stays. [DM 4.7]
- **7.6** The link a parent gets is the appointment override if present, else the therapist default. [DM 1.8]
- **7.7** The parent's "Join on Zoom" button shows only for online appointments, only to the linked parent, inside the window of §7.4, on the portal's first page and the appointment page. Staff have no join window: "Open Zoom" works at any time for a confirmed online appointment, for its therapist and the office. [PRD FR-32; ADR 0002 Roles; ADR 0050]
- **7.8** A Zoom link never appears on public pages, in push text, in email subject or preview lines, in logs, in the outbox `payload`, or in any device cache. [PRD FR-32; ADR 0005 §6, §8; ADR 0003 Logs; ADR 0006]
- **7.9** Zoom link in the email body: **yes** (project owner, 2026-12-12; ADR 0046 Decision 2), because a family the clinic books may have no account. The confirmation, reminder and changed-time emails of a confirmed seat of an online, confirmed appointment carry the link in the body only (the changed-time email: ADR 0046 amendment, 2026-12-12). It is built behind `clinic_setting.email_includes_meeting_link`, which is turned on; with the setting off, the link is portal only. [ADR 0005 §6, Follow-ups; DM 1.3; ADR 0046]
- **7.10** If that setting is on, the worker fetches the link at send time from `lfh.meeting_link_for_notification()` (worker login only) and never stores it. [ADR 0005 §8 (amended); DM 4.8]
- **7.11** The change log records a link as host + first 12 hex characters of its SHA-256, never the full URL. [ADR 0002 Enforcement (amended); DM 1.11]
- **7.12** When an appointment changes to face-to-face, or to another therapist, its override link is deleted; after a therapist change the family gets the new therapist's default link (§7.6). [DM 1.8; ADR 0046 amendment 2, 2026-12-12]
- **7.13** Online booking requires the telepractice consent (wording `NEEDS SLP APPROVAL`), recorded with version and time. [PRD FR-26; Brief Teleconsult]
- **7.14** Both families in an online Dyad get the same link. The consent wording says the session includes another family. [DM 4.8; BR §3, §6]
- **7.15** Therapists keep Zoom's waiting room and passcode on. [Brief Teleconsult; PRD §9 Risks]
- **7.16** The site has a "How to prepare for an online session" page. [Brief Teleconsult; PRD FR-01]

## §8 Notifications

- **8.1** Every confirmation, reminder and change notice goes by email to every parent. Push is extra for parents who opted in. There is no email opt-out for booking emails. [ADR 0005 §8; ADR 0006 Web Push; DM 1.9]
- **8.2** Notices are rows in the outbox `lfh.notification`, written in the same transaction as the change: by internal database triggers (booking, seat, link, screening), by `lfh_auth` (code and change-of-email emails, and the new recovery codes notice, ADR 0045) and by `lfh_worker` (job notices: class cut-off, failed deliveries). `lfh_app` has no INSERT on it. [ADR 0005 §8, ADR 0014; ADR 0045; DM 1.9, 3.7]
- **8.3** Outbox unique keys follow DM 3.7 (appointment, revision, kind, reminder offset, participant, channel, recipient; `NULLS NOT DISTINCT`). Inserts use `ON CONFLICT DO NOTHING`. [ADR 0005 §8 (amended); DM 3.7]
- **8.4** A reschedule raises the appointment `revision`, queues new notices and cancels older pending rows. The worker skips rows whose revision is no longer current. [ADR 0005 §8 (amended); DM 3.7]
- **8.5** The worker picks due rows with `FOR UPDATE SKIP LOCKED` and sends after commit, never inside a transaction. [ADR 0005 §8; DM 3.7]
- **8.6** Retries use backoff 1, 5, 15, 60 minutes, then hourly up to 24 hours. Permanent errors are not retried; they are marked failed and shown on the staff dashboard. [ADR 0005 §8; DM 1.9]
- **8.7** Metrics: sent, failed, retries, oldest unsent row. An alert fires when a reminder is more than 30 minutes late. [ADR 0005 §8]
- **8.8** `payload` holds only values that cannot be read back at send time (the plain code). It is cleared once sent, failed or expired. [DM 1.9]
- **8.9** Email subject and preview line are generic: no child name, therapy details or Zoom link. [ADR 0005 §6; PRD FR-37]
- **8.10** The email body has no child health information. It may show date, time, mode, service name, an "Open in portal" button (only to a family with an account) and the Zoom link as §7.9 allows. [ADR 0005 §6; ADR 0046 Decision 2]
- **8.11** Push text is generic: no child name, service, therapist or Zoom link. Tapping opens `/portal`. [ADR 0006 Web Push; PRD FR-37]
- **8.12** In a Dyad or class, each family's notices mention only their own child. [DM 1.9; BR §3]
- **8.13** Tracking is off: anonymous tracking on for transactional mail, and Brevo is asked in writing to disable open and click tracking. [ADR 0005 §5]
- **8.14** Mail is sent from the clinic's own domain, never Gmail, with Brevo code, DKIM, SPF and DMARC records. `Reply-To` is the clinic inbox. [ADR 0005 §4]
- **8.15** Brevo bounce/block webhooks arrive at a signed or secret-path endpoint and flag the address in `email_delivery_issue`. A list of undelivered emails (family, kind of email, time, reason, and the date and time of the session it was about; soonest session first, then emails not about a session, newest failure first) is shown to coordinators and admins only (the clinic owner in Launch 2, §4.23), never parents or therapists; it never shows the email's content, payload or the child's details (§8.8–8.10, §15.7). A family leaves the list on its own once the address changes or a later email to it is delivered. [ADR 0005 §2; DM 1.9; ADR 0023; ADR 0025]
- **8.16** Launch 1 request form: emailed to the clinic, never stored; only the FR-09 fields; a warning not to type medical details. A main-concern field is added only if §16.56 allows it. [ADR 0005 §7; PRD FR-09, FR-11; ADR 0010]
- **8.17** The parent's confirmation for the Launch 1 form is generic and does not repeat what they typed. On send failure the page shows the clinic phone and Messenger link. [ADR 0005 §7]
- **8.18** The contact form allows 5 submissions per hour per IP and has a hidden honeypot field. No puzzle for the parent. [ADR 0002 Rate limiting; PRD FR-10]
- **8.19** Reminder times come from `clinic_setting.reminder_offsets` (default 24 hours, `NEEDS CLINIC APPROVAL`). [DM 1.3; PRD FR-36]
- **8.20** Push is sent from NestJS with `web-push` through the same outbox. VAPID keys are per environment in the server env. Never via Next.js server actions. [ADR 0006 Web Push; agent@phase0:full-stack-developer PWA]
- **8.21** Push permission is asked only after a tap on a clear button, never on page load. `push_enabled` defaults to false. [ADR 0006 Web Push; DM 1.9; PRD FR-38]
- **8.22** A push subscription is stored per user per device, tied to the session that made it, and deleted with that session, on a 404/410 from the push service, or when another user registers the same browser endpoint. [ADR 0006 Web Push (amended); ADR 0014 Decision 6; DM 1.9]
- **8.23** The page re-posts its push subscription after each sign-in when permission is already granted. [ADR 0006 Web Push (amended)]
- **8.24** A code email is sent only while its code can still be used and only if the account still fits the code. Otherwise nothing is sent, the row ends and its `payload` is cleared (§8.8). A temporary error is retried (§8.6) only within that time. A sending-limit refusal is treated like any other refusal, by its SMTP reply class. [ADR 0038; DM 3.7]

## §9 PWA and offline caching

- **9.1** Manifest from `app/manifest.ts` (fallback `public/manifest.webmanifest`): `id`, `scope` and `start_url` `/`, `display: standalone`, theme `#4A6463`, background `#FBF7F2`. See §16.6. [ADR 0006 Manifest]
- **9.2** Icons: 192 px, 512 px, 512 px maskable, 180 px `apple-touch-icon`. [ADR 0006 Manifest; PRD FR-12]
- **9.3** Service worker: Serwist core `injectManifest` over `out/` after `next build`; source `apps/web/sw/sw.ts`, output `/sw.js`, scope `/`. Caddy serves `/sw.js` with `Cache-Control: no-cache`. [ADR 0006 Service worker]
- **9.4** Cache allow-list only: hashed build files, fonts, icons, the explicit public-page list, `/offline`, and `/images/` (stale-while-revalidate, max 60). [ADR 0006 What is cached]
- **9.5** The public-page list is kept in one place in the repo and also feeds the sitemap. [ADR 0006 What is cached]
- **9.6** Deny-list, checked first: the worker never touches `/api/`, and never caches `/portal`, `/staff`, `/account`, `/sign-in`, `/sign-up` or any path not on the allow-list. [ADR 0006 What is NEVER cached; PRD FR-14]
- **9.7** A CI test fails if any `/api/`, `/portal`, `/staff` or `/account` URL is in the precache list. [ADR 0006 Follow-ups]
- **9.8** Every API response sends `Cache-Control: no-store`. Caddy sends `no-store` for `/portal*`, `/staff*`, `/account*`. [ADR 0001 §4.6; ADR 0006]
- **9.9** Personal data stays in memory only: never in localStorage, sessionStorage or IndexedDB. Only non-personal UI flags may be stored. [ADR 0006 What is NEVER cached]
- **9.10** Offline on a private page shows the generic `/offline` page (clinic phone and Messenger link), never stale personal data. [ADR 0006; PRD FR-14]
- **9.11** Sign-out: the API deletes the session and the device's push subscription; the page clears memory, unsubscribes push, deletes any non-public Cache Storage entry and goes to the home page. [ADR 0006 Sign-out; PRD FR-41]
- **9.12** Updates: a new worker waits and the app shows "A new version is ready. Refresh." `skipWaiting` is used only in a security-fix release. [ADR 0006 Updates]
- **9.13** Install: the Android button shows only where `beforeinstallprompt` exists and after a few pages, never as a first-visit pop-up. The iPhone guide shows only in iOS Safari when not installed, and can be dismissed. [ADR 0006 Install; PRD FR-13]
- **9.14** iPhone push needs a Home Screen install from Safari on iOS/iPadOS 16.4 or later, and the site explains this. [ADR 0006 Web Push; PRD FR-38]

## §10 Audit, logs and retention

- **10.1** `audit` tables are append-only: no UPDATE, DELETE or TRUNCATE for any login. The only delete is the date purge in `lfh.run_retention()`. [DM 3.8]
- **10.2** `audit.change_log` is written only by AFTER triggers on the tables listed in DM 1.11. The actor comes from `app.user_id`; the label for jobs, auth and migrations comes from the login, never from a setting. [DM 1.11]
- **10.3** Change-log values follow a per-table allow-list in `audit.column_policy()`. Every other column is stored as `"[redacted]"`. CI fails if an audited column is not classified exactly once. [ADR 0002 Enforcement (amended); DM 1.11, 3.8]
- **10.4** A new column on an audited table is classified in the same migration. [DM §10]
- **10.5** The API writes one `audit.access_log` row each time a child's record is viewed, including denied and not-found attempts, in the same transaction. A request the role check refuses (403) before any record is read is not a view and writes no row. [ADR 0002 Enforcement 3; DM 1.11; ADR 0047 Amendment 1]
- **10.6** Sign-in and account security events go to `audit.auth_event` with no passwords, codes or IP addresses. [ADR 0002 Rate limiting; DM 1.11]
- **10.7** Only coordinators and admins read audit logs. [ADR 0002 Roles; DM 4.5]
- **10.8** API logs are structured JSON with a request ID. They hold user UUIDs only: never names, emails, phone numbers, Zoom links, cookies or request bodies. [ADR 0003 Logs; PRD §6 Privacy]
- **10.9** Docker logs rotate at 10 MB x 5 files per container. Caddy access logs (IP addresses) are kept 14 days, `NEEDS CLINIC APPROVAL`. [ADR 0003 Logs]
- **10.10** No diagnoses, clinical notes, school, gender or history are stored. Reasons are enums, not free text, where they touch custody or leave. The clinic owner asked for patient records (ADR 0010); until §16.49 is decided, this rule stands. [DM 1.2, 1.5; PRD §7; ADR 0010]
- **10.11** All retention periods are placeholders (`NEEDS CLINIC APPROVAL`, `NEEDS COUNSEL REVIEW`). Approved periods become constants in `lfh.run_retention()`, changed only by a reviewed migration. [DM 6.1]
- **10.12** `lfh.run_retention()` runs nightly on the worker pool. Only `lfh_worker` may execute it. [DM 6.1, 4.7; Review A2]
- **10.13** People are anonymised in place, not soft-deleted. Operational rows (sessions, codes, subscriptions, outbox) are hard-deleted. [DM §0 Deletes]
- **10.14** Account deletion uses `lfh.delete_own_account()` and removes the login only. Family erasure uses `lfh.anonymise_family()`, run by an admin on an identity-checked, in-progress erasure request. [DM 6.2; PRD FR-22]
- **10.15** Erased data stays inside encrypted backups until those snapshots expire (up to 12 months). The privacy notice must allow for this. See §16.27. [ADR 0003 Backups; DM 6.1]
- **10.16** Every processor that receives personal data is recorded for the clinic's privacy notice, records of processing and PIA. [ADR 0004 Cross-border note 5]

## §11 API rules

- **11.1** JSON only. Times are ISO 8601 with offset; the clinic time zone is `Asia/Manila`. [ADR 0001 §4.6]
- **11.2** Errors use RFC 9457 Problem Details with a stable `code`. The web maps each `code` to a friendly message. [ADR 0001 §4.6]
- **11.3** Errors never contain stack traces, SQL or internal IDs. [ADR 0001 §4.6; agent@phase0:full-stack-developer Rule 4]
- **11.4** `LFxxx` SQLSTATEs (DM 3.10) map to Problem Details codes. The mapping list lives in `architecture/api-contracts.md`. [DM 3.9, 3.10; ADR 0001 §4.6]
- **11.5** `Idempotency-Key` is required on booking, reschedule and cancel. Keys are kept per user for 24 hours; a reused key with another body gets 422; no response body is stored. [ADR 0001 §4.6; DM 1.1]
- **11.6** Every request body, query and path parameter is validated by a DTO with `whitelist` and `forbidNonWhitelisted` on. [ADR 0001 §4.5]
- **11.7** NestJS generates `openapi.json` in CI. The web uses `openapi-typescript` and `openapi-fetch`. CI fails if the generated types are out of date. [ADR 0001 §4.5]
- **11.8** `GET /api/v1/health` returns OK when the API can reach the database, and holds no data. [ADR 0001 §4.6]
- **11.9** Push subscriptions use `POST` and `DELETE /api/v1/push/subscriptions`, for signed-in users only. [ADR 0006 Web Push]
- **11.10** Each request that touches personal data runs in one transaction with the actor set first (§4.11). [ADR 0001 §4.4]

## §12 Migrations

- **12.1** Migrations are plain SQL files in `db/migrations/`, run by dbmate in a one-shot container as `lfh_owner` during deploy. [ADR 0001 §4.3]
- **12.2** Every migration has a `-- migrate:down` section or a written recovery note, and is reviewed with the `review-migration` skill before it runs. [ADR 0001 §4.3; DM §10; agent@phase0:database-engineer]
- **12.3** Schema changes happen only through migrations in `db/migrations/`, written by the Full-Stack Developer. [ADR 0001 §4.3; ADR 0008 Decision 2; agent@phase0:full-stack-developer Rule 5]
- **12.4** Migrations follow expand-then-contract: the previous release must still work on the new schema. [ADR 0003 Updates and rollback]
- **12.5** Every table is created with `ENABLE ROW LEVEL SECURITY` in its own migration. App logins get no table grant before the access migration. [DM §10 Fail-closed order]
- **12.6** On live tables: new CHECKs use `NOT VALID` then `VALIDATE`; new indexes use `CONCURRENTLY` with `transaction:false`; `ALTER TYPE ... ADD VALUE` carries a recovery note. [DM §10]
- **12.7** Every foreign key states its `ON DELETE` (default `RESTRICT`) and gets a child-side index. [DM §0 ON DELETE, §7]
- **12.8** Entity keys are `uuid` with `DEFAULT uuidv7()`. Audit tables use internal `bigint` identity keys that are never exposed. [DM §0 Keys]
- **12.9** Statuses are enums in schema `lfh`. Text columns are `text`, not `varchar(n)`. Emails are stored lowercased with a CHECK. [DM §0]
- **12.10** `infra/bootstrap.sql` runs once per environment as `postgres`, is reviewed like a migration, and takes passwords from psql variables, never from Git. [DM 3.0; ADR 0003 Database roles (amended)]
- **12.11** CI runs the DM §10 checks on a freshly migrated database: views, function paths, `PUBLIC` execute, grants vs expected lists, audited-column classification. [DM §10]
- **12.12** Seeds are separate from migrations, for local and staging only, with synthetic people and `https://example.invalid/...` links. [DM §10 item 8]
- **12.13** A migration never drops a column or table that holds history (audit tables, the change log, and any record of what happened to a family, child or appointment). A history column that is no longer used is left in place. Deleting data under an approved retention period is done by `lfh.run_retention()` (§10.11–10.13), and erasure by `lfh.delete_own_account()` / `lfh.anonymise_family()` (§10.14), never by a migration. This also applies to down sections (§12.2) and to migrations not yet run in production: an undo step that would drop a history column or table uses a written recovery note instead. [ADR 0009; ADR 0015 Decision 1]

## §13 Accessibility, wording and design

- **13.1** Every page meets WCAG 2.2 AA. QA runs axe (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`) plus a keyboard walkthrough and 200% zoom. [PRD §6 Accessibility; agent:qa-privacy-reviewer §4]
- **13.2** Text contrast uses the safe pairs in Brand. Buttons are deep sage `#4A6463` with white text; body text is navy `#315166`. [Brand Colors, Rules; ADR 0001 §5]
- **13.3** Peach, blush and mist are backgrounds only, never text on white. Sage `#647E7D` with white text is for large text only. [Brand Colors, Rules]
- **13.4** Tap targets are at least 44 px, body text at least 16 px, focus is visible, every field has a label, and errors are tied to their fields. Body text means sentences, paragraphs and secondary lines; short labels and control text (status tags, times, flags, small buttons, heading sublines) may be smaller, at one token size, and still meet §13.2 and §13.1. [PRD §6 Accessibility; agent@phase0:ui-ux-content-designer Rule 6; ADR 0024]
- **13.5** No colour says "good" or "bad" about a child. No red/green or traffic-light colours for progress, attendance, no-shows, screening results or anything describing a child or family. [ADR 0001 §5; PRD §6 Neutral colors]
- **13.6** Status shows an icon plus a word, using the neutral tokens `status-info`, `status-attention`, `status-done`. [ADR 0001 §5]
- **13.7** System errors use dark peach or navy with an icon and plain words, not red. [ADR 0001 §5]
- **13.8** Phone first (360–430 px). Support the latest 2 versions of Chrome, Safari (iOS 16.4+), Samsung Internet and Edge. [PRD §6 Devices]
- **13.9** Public pages: LCP under 2.5 s on a mid-range Android over 4G; Lighthouse mobile performance ≥ 90, accessibility 100 and SEO ≥ 95 at Launch 1. Portal screens interactive in under 3 s. API p95 under 500 ms. [PRD §6 Performance, Done when Launch 1]
- **13.10** Every screen has loading, empty, error and success states. [agent@phase0:ui-ux-content-designer You own]
- **13.11** English first, with Taglish or Filipino where it helps. Full translations are out of scope. [PRD §6 Language, §7]
- **13.12** No tracking until the visitor accepts. If a banner is used, Accept and Reject are equal. [PRD FR-18]
- **13.13** Look, text and images are original. Patterns from references are fine; their text, photos, colours or logo are not. [agent@phase0:ui-ux-content-designer Rule 9; agent@phase0:content-seo-writer]
- **13.14** Every new screen or flow, or a big change to one, starts with research before the proposals:
  - how real products that do the same job handle it, and published best practice, each cited with its URL, in `design/<feature>/research-comparison.md`; each proposal says which findings it uses;
  - public material only: no sign-ups, trials, log-ins, form submissions or downloads;
  - material the project owner supplies directly (screenshots, files, a site they show) may also be used: it stays with the owner and none of it is copied into the repository or `research/`, comparison boards redraw it as a plain wireframe with no text, photos or personal details, and it is cited by who supplied it, the date and what it is, in place of a URL [ADR 0028];
  - patterns only (§13.13);
  - reference screenshots go in `design/<feature>/research/`, which Git ignores: they stay on the working machine and are never committed or published (the repository is public), and any person's details in them are cropped or blurred.

  Small changes to an approved screen (wording, colour, spacing, a photo) are exempt. [ADR 0021; ADR 0028]

## §14 Clinical content and credentials

- **14.1** All clinical wording passes `slp-content-check` and the licensed SLP's approval. It stays tagged `NEEDS SLP APPROVAL` until marked `SLP APPROVED <date> <initials>`. [PRD FR-07; SLP-check §9]
- **14.2** Only PRC-licensed SLPs are called "Speech-Language Pathologist" or "SLP" (RA 11249). Others are named by their real role. [SLP-check §2; BR Sources]
- **14.3** A team profile (name, photo, title, PRC number) goes live only after the clinic verifies it. Nothing is invented; missing items are `NEEDS CLINIC APPROVAL`. [PRD FR-04; SLP-check §2]
- **14.4** Public profile data stays in the repo for the static site, not in the database. [DM 1.2 therapist]
- **14.5** Public pages show no fee amounts. The clinic's fee list is sent in the request confirmation email (§8.17): the same list for everyone, exactly as the clinic approves. A signed-in parent's payment screen may show the amount due for their own seat (FR-30a). Both read a server-side setting that is never in the code repository, a public page or a log. Launch 1 sends the confirmation directly and writes nothing to the database (§8.16); once confirmations go through the outbox, the amounts are not in its payload. Until the clinic approves (§16.64), no amount is sent or shown, and the email says the clinic will reply with its fees. [ADR 0013; PRD FR-05, FR-10, FR-30a]
- **14.6** Testimonials and reviews appear only when real and consented. Review replies never confirm that someone is a client. [PRD FR-06; agent@phase0:content-seo-writer]
- **14.7** No guarantees, cures, timelines, success rates or invented numbers. [SLP-check §1]
- **14.8** Red flags: adult sudden speech loss, slurred speech, face droop or arm weakness → "Call 911 or go to the nearest emergency room now." Child losing skills → "Contact us or your pediatrician promptly." Feeding or swallowing danger signs (choking, coughing with every meal) → see a doctor promptly. [SLP-check §5; BR §5]
- **14.9** Milestones are framed as "when to talk to a therapist", never a diagnosis. Each claim cites a source; foreign sources are labelled "international reference". [SLP-check §4; agent:speech-therapist-advisor]
- **14.10** Never advise a family to drop the home language. [SLP-check §6]
- **14.11** Wording is respectful and family-centred, with no blame aimed at parents. Jargon is explained the first time. [SLP-check §3]
- **14.12** Booking and request forms ask no diagnoses or medical history. No child names, photos or stories without written consent. [SLP-check §8; PRD FR-09; ADR 0010]
- **14.13** Ages, modes, group sizes and screening rules on pages match `clinical/booking-rules.md` exactly. [SLP-check §7]
- **14.14** An unapproved clinical claim or a wrong red-flag instruction is a release Blocker for production. [agent:qa-privacy-reviewer §3b]
- **14.15** The inquiry form asks for both a phone number and an email, and who the help is for (my child / myself / an adult I care for) with an age range, so adults are not forced into a child's form. It asks no diagnoses, medical history, reports or file uploads. The clinic owner wants clients to share their concern too; that field waits for §16.56 (draft pick-list: `clinical/form-lists-draft.md`). [ADR 0010 Decision A1, A3, B; PRD FR-09]
- **14.16** The "Join our team" page invites Registered SLPs (PRC-licensed, RA 11249) and others by their real role. It has a `mailto:` link to the clinic and a list of what to send, and no web form: the site stores nothing and takes no file uploads. [ADR 0010 Decision A2, B; SLP-check §2]
- **14.17** Vision and Mission, Our Story, Testimonials and Learning Center articles are clinical content under §14.1. The text comes from the clinic owner or is drafted for her, and stays `NEEDS SLP APPROVAL` until the clinic's licensed SLP signs it off (§14.1). [ADR 0010 Decision A2, B]
- **14.18** Content the clinic owner supplies for a public page, about herself or the clinic (her Vision and Mission, her story, her first name, her own photo), may be kept in the repository and shown on the site, and a test that checks that page may assert it. Her text is placed as she wrote it; only plain typos are fixed, and each fix is listed for her. It still follows §14.1–14.3 and §14.17. This covers nobody else: not other staff (§14.3), nor any family, child, testimonial or session photo (§14.6, §14.12). [ADR 0030]

## §15 Coding-agent rules

- **15.1** Never let frontend code be the only check for role, ownership or booking rules. [ADR 0002 Enforcement; PRD FR-20]
- **15.2** Never build SQL from strings. Lint and review block template strings or `+` inside `query()` calls. [ADR 0001 §4.4]
- **15.3** Never add an ORM, query builder, new library or new service without an ADR. [ADR 0001 §3d; agent@phase0:full-stack-developer Stack]
- **15.4** Look up current library docs with the docs tool before using a library API. [agent@phase0:full-stack-developer Stack; agent@phase0:database-engineer]
- **15.5** Never use the worker or auth pool outside its module. [DM 3.9]
- **15.6** Never re-implement booking rules in TypeScript or hard-code a rule value (§5.11, §5.13). [DM 4.9]
- **15.7** Never put a child's name, health detail or Zoom link into logs, outbox `payload`, push text, email subject/preview, caches or browser storage (§7.8, §8.8–8.11, §9.9, §10.8). [ADR 0003 Logs; ADR 0005 §6; ADR 0006]
- **15.8** Never add SMS or any channel other than email and Web Push. [ADR 0005 Context; DM 1.9]
- **15.9** A retried request never creates a second booking, email or push. The one exception is making new recovery codes, where each request is a new replacement (§3.13). [PRD FR-39; agent@phase0:full-stack-developer Rule 3; ADR 0045]
- **15.10** Write unit and Playwright tests for booking, double booking, cancellation, rescheduling and access control, and run them before QA. [agent@phase0:full-stack-developer Rule 7]
- **15.11** RLS and grant tests use synthetic actors and cover the DM §10 test list. [DM §10; Review Tests]
- **15.12** Verify each change in a browser at 390×844 and 1366×900, with no console errors, and save screenshots to `qa/dev-screens/`. [agent@phase0:full-stack-developer Rule 8]
- **15.13** One feature per branch, in small tested steps. [agent@phase0:full-stack-developer Rule 7]
- **15.14** The Architecture Guardian reviews every PR before human review, and again on fixes as CLAUDE.md "Mandatory review" requires. Every PR to `main` needs the designated approver's review. [ADR 0007; ADR 0031; STATUS Done]
- **15.15** Any Blocker, or any High in access control or privacy, means no release. [agent:qa-privacy-reviewer Severity]
- **15.16** The 16-case API permission test suite in CLAUDE.md is written as API tests from the first Launch 2 endpoint and stays green. A failing case is a release Blocker. A case changes in the same PR as the rule behind it. [ADR 0007; ADR 0002 Enforcement 4]
- **15.17** When CI is added, all its checks (including lint, type check, unit, API and database tests with the API permission suite, Playwright with axe, the DM §10 database checks and the precache check; skill:lfh-deploy §2) become required status checks on `main` in the same change; a PR can't merge while one fails. [ADR 0009; skill:lfh-deploy §2]

## §16 Stop Conditions

Where the sources are silent or disagree. Do not build a guess. Build behind a setting where the source says so, otherwise stop and ask the named decider.

### Owner
- **16.1** ~~Zoom link in the email body: the Brief says it goes in the confirmation and reminder; ADR 0005 makes it an open owner question (recommends portal only). Build behind the setting, default off (§7.9).~~ **Decided 2026-12-12 (ADR 0046 Decision 2, project owner): yes, in the body only (§7.9).** **Owner.**
- **16.2** ~~Brevo Free or Starter for Launch 2, and who owns the Brevo account.~~ Decided 2026-12-11 (ADR 0037, §2.22): the clinic's account, Free plan. How the project owner helps with setup, decided 2026-12-12 (project owner): as a second user on the clinic's account, with their own sign-in; if the Free plan does not allow one, by guiding the clinic owner through each step. [ADR 0037 Not decided, amended 2026-12-12] **Owner / clinic.**
- **16.3** Parent password rule (15 characters, no parent 2FA) and session lifetimes: ADR 0002 is Accepted but its follow-ups and STATUS still list both as open. Build as §3.3/§3.9 with lifetimes as settings. **Owner.**
- **16.4** Decided 2026-12-07 (ADR 0016): KVM 2 in Malaysia on a 12-month term (§2.9), staging on the same VPS (§2.13), in the project owner's Hostinger account until it is handed over to the clinic. Still open: when the handover happens (**owner, with the clinic**); and who holds the clinic's data, under what agreement, while the server sits in the owner's account, alongside the processor agreements in §16.36 (**clinic + counsel**).
- **16.5** Cloudflare in front of the site: needs its own ADR. [ADR 0003 Follow-ups] **Owner.**
- **16.6** Launch 2 `start_url`: `/` or `/portal`. [ADR 0006 Follow-ups] **Owner.**
- **16.7** Backblaze B2 region (US or EU). [ADR 0004 Follow-ups] **Owner.**
- **16.8** Analytics at all, and which. Until decided, no analytics (§13.12). [PRD §11] **Owner.**
- **16.9** Decided 2026-12-05 (ADR 0013): public pages never show fee amounts; the fee list goes in the request confirmation email (§14.5). The amounts wait on §16.64. [PRD §11; ADR 0013]
- **16.10** Disk encryption for the database volume on the VPS. [ADR 0004 table, Follow-ups] **Chief AI proposes (lfh-deploy), owner decides.**

### Re-check of data model draft 2 (done 2026-12-05 by the Architecture Guardian; decided by the Chief AI in ADR 0014, except §16.14)
- **16.11** Decided 2026-12-05 (ADR 0014 Decision 1): `lfh_auth` also runs the signed-in user's credential changes, found through the session hash only (§3.19).
- **16.12** Decided 2026-12-05 (ADR 0014 Decision 2): triggers, `lfh_auth` and `lfh_worker` write outbox rows in the same transaction (§8.2).
- **16.13** Decided 2026-12-05 (ADR 0014 Decision 3): two code HMAC keys, now in the ADR 0003 secrets list (§3.19).
- **16.14** Coordinator disabling parent accounts: ADR 0002 roles table gives account management to admin only; DM 4.6 lets a coordinator switch parents `active` ↔ `disabled` (C17). **Clinic decides; Chief AI updates the ADR.**
- **16.15** Decided 2026-12-05 (ADR 0014 Decision 4): staff set the first password with a `set_password` code and can't use the session before TOTP; `consume_invite()` returns `needs_staff` for any existing guardian record; the worker reads guardian names for the greeting only, never a child's name.
- **16.16** Decided 2026-12-05 (ADR 0014 Decision 5): `https://` and at most 500 characters (DM 1.8), no host check in the database; the staff screen may warn when the host isn't zoom.us.

### Agent files out of date (precedence already resolves them; Chief AI fixes the files)
- **16.17** Removed 2026-12-03: the out-of-date database-engineer agent file was merged into the Full-Stack Developer, which points to DM draft 2 instead of describing the model (ADR 0008).
- **16.18** Removed 2026-12-03: the out-of-date devops-release-engineer agent file was replaced by skill:lfh-deploy, which follows ADR 0003 on logins, secrets and the pre-deploy dump (ADR 0008).
- **16.19** Double-booking message: the PRD FR-24 wording "Just taken, please choose another time" is the only one left (the developer file no longer gives its own). Final wording: **Designer proposes, clinic approves.**
- **16.20** PRD FR-11 and PRD §11 still call ADR 0005 "proposed"; PRD status line says Draft while STATUS says the PRD is owner-approved. **Chief AI confirms with the owner.**
- **16.21** Review A3 says bootstrap creates "6 logins"; DM 3.0 creates 5 (plus `postgres`). DM wins. **Chief AI (wording only).**

### Clinic and SLP
- **16.22** Every value in `clinical/booking-rules.md` and questions S1–S24 (§5A; S11–S20 also feed §16.45–16.47 and §16.55). **Licensed SLP.**
- **16.23** Therapist visibility: PRD FR-20 says own appointments only; ADR 0002 says schedule/caseload; DM `can_see_client` adds eligibility granted, with no time limit (C6, N3); and whether therapists see guardian phone numbers. Also (ADR 0010): does a therapist see a client's sessions with other therapists? Until decided, a therapist's session history shows only appointments they delivered (API permission case 5), and a cancelled seat alone doesn't put a client on a therapist's caseload (ADR 0014 Decision 8). Still open here too: whether revoked eligibility still gives visibility, and whether a therapist who can still see a client may grant fresh eligibility. **Clinic.**
- **16.24** Parent bookings instant or pending until a coordinator confirms (Q14, C1). Default pending (§5.16). **Clinic.**
- **16.25** May a child hold two overlapping seats (C10)? DM forbids it (§6.3). **Clinic / SLP.**
- **16.26** Telepractice consent: BR §6 says once per client (again for a new online service); DM stores it per client per booking type (C4). **SLP / clinic.**
- **16.27** All retention periods (DM 6.1, C12), Caddy log retention (14 days), erased data living in backups up to 12 months, and how long a family stays on the undelivered-email list (ADR 0025, Q59; DM 6.1 placeholder: until the address changes or a send succeeds, at most 1 year), and how long child requests are kept (placeholders: a request nobody answers is deleted after 90 days with the child's details the parent typed; a refused, withdrawn or duplicate one is kept, no period yet), and how long AAC screening requests are kept (waiting, closed or withdrawn: kept, no period yet; until decided, a child with any AAC request is also not deleted after the 90 days, so the name, birth date and answers the parent typed stay; and when one parent's data is erased but the child stays with the other parent, the erased parent's answers and note stay on the request; `clinic-questions.md` item 81). **Clinic + counsel.**
- **16.28** Guardianship proof before confirming a link, custody disputes, and who acts as coordinator. For Launch 2, ADR 0018 proposes that the clinic owner acts as coordinator; she confirms it in §16.70. [ADR 0002 Linking] **Clinic.**
- **16.29** Rooms and Play Group room (C2), prerequisites and whether AAC Screening replaces the Initial Assessment (C3, S5), seat notice recipients (C5). [DM 11] **Clinic / SLP.**
- **16.30** Dyad first names and weekly series (C7), buffers (C8), waitlist and cut-off (C9), clock-aligned start times (C11). [DM 11] **Clinic / SLP.**
- **16.31** Staff who are also parents (C13), reminder offsets (C14), Initial Assessment "main concern" field on the booking form (C15; the Launch 1 inquiry form's concern field is §16.56). ~~Online session length (C16).~~ Settled 2026-12-10: the same as face-to-face, read from the clinic owner's "all" and confirmed when she signs the booking rules (ADR 0032 Decision 1). [DM 11] **Clinic / SLP.**
- **16.32** Wording approvals: emails, form warning, offline page, notification text, telepractice consent, AAC safety text. The code and change-of-email emails are approved before accounts open on production (Launch 2), not before the Launch 1 production start (ADR 0042). [ADR 0005, 0006 Follow-ups; BR; ADR 0042] **Clinic / SLP.**
- **16.33** Logo as SVG or high-resolution PNG; PWA icons are blocked until it arrives. [ADR 0006 Manifest; Brand] **Clinic.**

### Counsel
- **16.34** Is a redacted change log (O2) and a Zoom link fingerprint (O8) enough for DPA accountability and FR-40? **Counsel.**
- **16.35** Age at which an adult AAC client manages their own account (O3); legal minimum retention vs erasure (O4); keeping a guardian's phone after account deletion (O5); AAC request fields as minimal data (O6). **Counsel.**
- **16.36** Processor agreements and NPC model clauses for Hostinger, Backblaze, Brevo (DPA, sub-processors, log retention) and push services; effect of Malaysian law. [ADR 0004 Follow-ups] **Counsel.**
- **16.37** Proposed Philippine data-residency rule for health data: re-check the NPC site and Official Gazette before Launch 2. [ADR 0004 note 4] **Counsel.**
- **16.38** Privacy readiness blocks Launch 2: DPO named, NPC registration checked, PIA, 72-hour breach plan, privacy notice. [PRD §8, Done when Launch 2] **Clinic + counsel.**
- **16.39** If Brevo refuses to disable click tracking, links in emails are wrapped by Brevo: record the risk and tell the owner. Since ADR 0046 this includes the Zoom link: no real Zoom link is emailed until tracking is confirmed off or the owner accepts the risk (§7.9). [ADR 0005 §5; ADR 0046 Decision 2] **Chief AI asks Brevo; owner accepts the risk.**

### Rule book itself (from the first guardian review, 2026-12-03)
- **16.40** Decided 2026-12-03 (ADR 0009): this file is approved as Version 1 and binding.
- **16.41** Decided 2026-12-03 (ADR 0009): CLAUDE.md holds process rules, this file product rules; this file wins where they overlap (Order of precedence).
- **16.42** Decided 2026-12-03 (ADR 0009): migrations never drop history (§12.13).
- **16.43** Decided 2026-12-03 (ADR 0009): CI checks become required status checks on `main` once CI exists (§15.17).
- **16.44** Decided 2026-12-05 for down sections and migrations not yet run in production (ADR 0015 Decision 1): they keep history too (§12.13). Still open: operational tables such as the outbox, whose rows are deleted by retention (§10.13). Until decided, a migration that would drop one is a Stop Condition for the owner. **Owner, with the Full-Stack Developer.**

### Clinic owner's needs (ADR 0010, 2026-12-04)
- **16.45** Adults: which services adults may book besides AAC, and whether an adult starts with the Initial Assessment or the AAC Screening. Until decided, adults book only the AAC path (BR §5). [ADR 0010 #1; BR S17–S18] **Clinic / SLP.**
- **16.46** The program (§5.28; default length 24): which services it covers, whether the Initial Assessment is one of its sessions or comes before them, who sets each next date (the therapist, or the family books), how it is paid (per session, monthly, all at once), what happens with missed sessions and after the last session, and any time limit. The data model has no program yet. Session length is no longer part of this point (settled by ADR 0032; the value is in BR §1B). [ADR 0010 #12; ADR 0011; BR S11, S13–S16, S23–S24] **Clinic / SLP; then the Full-Stack Developer changes DM.**
- **16.47** Decided 2026-12-04 (ADR 0011): the client uploads a payment screenshot and staff approve it (§5.24–5.27). How the assessment fee (Brief) reaches families follows §14.5 (ADR 0013) and §16.64.
- **16.48** Sign-up and booking order: ~~keep open sign-up (§3.20–3.22) or invite-only from the clinic's email~~ (decided: invite-only, ADR 0027); ~~and "see free times without signing in → sign up → confirm" instead of account first (PRD J4–J5)~~. **Decided 2026-12-12 (ADR 0046 Decision 1, project owner): the clinic books a new family's first sessions with no account (FR-30); the family gets an invite code once committed and then books in the portal; free times are seen only after signing in.** [ADR 0010 #9, #10; ADR 0046] **Owner.**
- **16.49** Patient records: today the site keeps session history only (dates, attended, sessions used) and no clinical notes (§10.10, PRD §7). Storing notes, assessment results or reports is a scope change: it needs an ADR, a counsel review, an updated PIA and a retention period, and may be a later launch. [ADR 0010 #13] **Owner + clinic + counsel.**
- **16.50** Who publishes new Learning Center articles: the developer rebuilds the site from text the clinic sends (§2.5, no new tool), or the clinic edits them itself (a content tool, which needs an ADR, §1.10). [ADR 0010 #5] **Owner.**
- **16.51** Testimonials: the written consent form (first name or initials only, no child's details), and a check that the PRC / professional code of ethics for SLPs allows them. [ADR 0010 #6; §14.6] **Clinic + counsel.**
- **16.52** Provinces (Masbate, Mindoro, Batangas, Catanduanes, Laguna): does the clinic also see clients face-to-face there (home visits, outreach), and should any page use Bikol or another regional language? Until decided, provinces are served online only and pages are English with Taglish (§13.11). [ADR 0010 #8] **Clinic.**
- **16.53** Forms to fill in: which forms (intake/case history, consents, others), online in the portal or kept outside the site, and where they are stored. An online form with health information needs an ADR and counsel review first. The clinic sends its blank forms. [ADR 0010 #14; `clinical/form-lists-draft.md`] **Clinic + owner + counsel.**
- **16.54** Therapist calendar: the in-site calendar (FR-33, FR-34) is planned. Is syncing to Google Calendar wanted? If so, client names never leave the site (a feed shows "Appointment" only), and it needs an ADR. [ADR 0010 #15] **Owner + clinic.**
- **16.55** Decided 2026-12-04 (ADR 0011): payment comes before confirmation, and confirmation opens the Join link (§5.23). Which booking types need payment (for example the AAC Screening) is a setting value for the clinic, with the other BR values (§16.22; BR S19).
- **16.56** Main concern on the Launch 1 inquiry form: the concern is health information, and the form is emailed through Brevo to the clinic inbox (ADR 0005 §7), while §8.10 keeps health data out of emails and Launch 1 has no PIA or processor agreement yet. Decide the lawful basis and consent wording, Brevo as processor, the privacy notice, and whether the email may carry it or the client shares it later (call, Messenger, intake). Until decided, no concern field. [ADR 0010 #3; §1.2, §8.10, §16.36] **Counsel + clinic.**
- **16.57** Confirmation by the clinic owner: ADR 0010 Part A comes from her list as passed on by the project owner, partly summarised. She confirms the summary, and whether she is the clinic's PRC-licensed SLP (§14.1–14.2). [ADR 0010 Status; BR section 0] **Clinic owner.**
- **16.58** Unpaid seats: the clinic owner answered "kapag di sila dumating sa sched nila automatic cancelled". Proposed reading (ADR 0012 Decision 3): an unpaid seat holds its slot until the start time, then is cancelled automatically. She confirms whether she meant unpaid bookings or families who don't show up, and whether the family is reminded first (clinic Q41). Until then, nothing is cancelled automatically; staff cancel by hand. A paid no-show stays with §16.22 (Q16). [ADR 0011 Consequences; ADR 0012] **Clinic owner.**
- **16.59** How long payment screenshots are kept after approval or rejection, and whether the reference number is kept longer than the image. A placeholder until decided (§10.11). [ADR 0011 Decision 5] **Clinic + counsel.**
- **16.60** The clinic owner confirms ADR 0011 (screenshot upload, approval, 24 sessions) together with ADR 0010 (§16.57). [ADR 0011 Status] **Clinic owner.**
- **16.61** Dyad: decided 2026-12-04 (ADR 0012): the session goes ahead for the paid family (§6.8). Still open for classes (Play Group): does an unpaid seat count toward the class minimum? Until decided, only confirmed seats count. [ADR 0011 Consequences; ADR 0012 Decision 1; §6.8] **Clinic / SLP.**
- **16.62** Decided 2026-12-04 (ADR 0012): payment is online only, also face-to-face, and is never overridable (§5.18, §5.23).
- **16.63** Decided 2026-12-04 (project owner, ADR 0012 Decision 4): approving a payment proof confirms the seat in one step, and a refused confirm rolls the approval back (§5.25).
- **16.64** Fees by email (ADR 0013): the clinic owner approves the fee amounts and agrees that they are sent in the request confirmation email. Until then no amount is sent. [ADR 0013; clinic Q42] **Clinic owner.**
- **16.65** Undoing a mistaken payment approval: may staff reverse an approved proof (and so un-confirm the seat), and who? Until decided, an approved proof can't be changed (§5.25); staff fix a mistake by cancelling the seat. [DM draft 3 Q-F3; payment-proof design O9] **Project owner, with the clinic owner.**
- **16.66** Amount due on the portal payment screen: the current fee when the screen is shown, or the fee frozen when the seat was booked? Until decided, the current fee (DM `seat_amount_due()`). [ADR 0013 Decision 5; DM draft 3 Q-F4] **Clinic owner.**
- **16.67** Whether a seat needs payment: fixed when it is booked, or the booking type's current setting (§5.23)? Until decided, it is fixed at booking (DM `payment_required` on the seat): switching a type's setting changes only new bookings. [Guardian re-run of DM draft 3, 2026-12-05] **Clinic owner.**
- **16.68** Does a payment proof the family withdrew before review count toward the 3 per seat (§5.24)? Until decided, it counts. [DM C18; payment-proof design O3; clinic Q57] **Clinic owner.**

### Launch scope (ADR 0018, ADR 0019, 2026-12-08)
- **16.69** Decided 2026-12-08 (ADR 0022): with one admin, a lost phone with no recovery codes is reset at the server by whoever holds it (the project owner until the handover), after an identity check, logged; §3.14 and §3.16 reworded. **Clinic owner confirms**, as it is her account. [ADR 0018; ADR 0022; staff-dashboard design O4]
- **16.70** The clinic owner confirms two things:
  - **ADR 0019:** Dyad and Play Group are dropped for now, and every session is one patient (§5.30). Production keeps showing the holding page until she confirms.
  - **ADR 0018:** she is the only staff user in Launch 2 and does the coordinator's work herself (§4.23). This is the "who acts as coordinator" part of §16.28.
  
  [ADR 0018, ADR 0019 Status] **Clinic owner.**
- **16.71** The server-only lost-phone reset (§3.16, ADR 0022) has no database route yet. No §4.7 login may do it: `lfh_app` needs a signed-in user, `lfh_auth` acts only on the current session's own user, `lfh_owner` is for migrations and the setup steps of ADR 0033, which does not cover this reset (it changes a credential on a live account), and `lfh.admin_reset_mfa()` refuses an admin resetting herself and records the caller as the actor (DM 4.7). Decide which login or definer function runs it (a fourth exception to §3.19, or a change to §4.7), the auth-event kind (for example `mfa_reset_by_server`) and the change-log label, without faking an actor (§4.13, §10.2). Until decided, the command is not built, and nobody resets a lost phone by editing the database by hand. [ADR 0022; Guardian review 2026-12-08] **Chief AI with the data model; project owner if it needs a new login.**
- **16.72** Who marks a client Inactive, and when (`client.status`; no rule yet). Recommendation: the clinic owner by hand from the client page, never automatically. [ADR 0025; staff-dashboard design O16; clinic Q58] **Clinic.**

### Two web builds (ADR 0029, 2026-12-10)
- **16.73** How QA opens the production build on the server before a production release (§2.16), for example a second, password-protected web container in the staging project. Until decided, there is no production release. [ADR 0029 Follow-ups] **Chief AI proposes (lfh-deploy), owner decides.**

### Clinic owner's own content (ADR 0030, 2026-12-10)
- **16.74** The clinic owner confirms ADR 0030 in writing: her photo, first name and text may be published on the site and kept in the public repository, whose history is permanent (clinic Q60). Production is not released with them until she confirms; if she declines, her pages go back to placeholders. [ADR 0030 Follow-ups; §14.18] **Clinic owner.**

### First staff account (ADR 0034, 2026-12-11)
- **16.75** The first staff sign-in (§4.23, ADR 0034) had two open points. (a) Decided 2026-12-11 (ADR 0035): the account holder asks for her first `set_password` code through "Forgot password" (§3.15); there is no separate page. (b) Decided 2026-12-11 (ADR 0041, project owner): a staging staff account uses a dedicated test inbox the project owner owns; the clinic owner's address is used only on production (§2.13). [ADR 0034 Not decided; ADR 0035; ADR 0041]
- **16.76** A staff account that has a password but no authenticator app yet (she stopped after setting her first password, or her phone was reset under §3.16) and forgets the password has no way in: a staff reset needs the TOTP code (§3.16), and she has neither it nor recovery codes. Decide the route (for example the server-only reset of §16.71 also clearing the password, so that she starts again with a first-password code) without weakening §3.16 for an account that has an authenticator app. Until decided, the reset call keeps asking every staff account for the second factor. [ADR 0035 Not decided; Guardian review 2026-12-11] **Chief AI; project owner if it needs a new login.**
- **16.77** ~~Whether staging may send email through the clinic's Brevo account, and with which sender.~~ **Decided 2026-12-11 (ADR 0043, project owner): yes, with a staging sender, only to the test address (§2.13); the clinic owner agreed as account holder on 2026-12-12 (ADR 0043 history).** Was: Staging mail would share the Free plan's daily limit with production (ADR 0037) and go out from the clinic's sending domain (§8.14). Until decided, staging keeps `MAIL_TRANSPORT=memory` and sends nothing. [ADR 0041 Not decided; Guardian review 2026-12-11] **Project owner, with the clinic owner as account holder (§16.2).**
- **16.78** The clinic owner confirms ADR 0046 Decision 3: a coordinator or admin may upload, to a family's seat, the payment screenshot the family sent by message or email. Decided by the project owner on her behalf on 2026-12-12; built before her answer, not released to production until she confirms. [ADR 0046 Status] **Clinic owner.**
- **16.79** A payment screenshot a family sends staff by Messenger or email: after staff add it to the seat, must they delete the copy on their phone or computer, and where may staff keep these pictures? Until decided, the add screen shows a tip to delete the device copy, tagged `NEEDS CLINIC APPROVAL`. [ADR 0047; `design/staff-proof-upload/spec.md` SU-32] **Clinic owner + counsel.**
- **16.80** Once production serves the real site (`PROD_SITE=site`), does the edge `Caddyfile` keep installing itself from `main` with the staging update, or only with a production release? Until production switches, it installs itself (ADR 0049 Decision 7). **Project owner**, before that switch.
- **16.81** May a family move a booking that still waits for payment, and does a payment screenshot they already sent stay with it? Until decided, the move is allowed, the seat keeps its status and the screenshot stays with the seat (§5.23). [`design/parent-booking/spec.md` C5] **Clinic owner.**
- **16.82** When staff reject a payment screenshot the parent sent in the portal, should an email tell the family? Until decided, no email goes out and the family sees the reason when they open the booking. A screenshot staff added is already settled: staff tell the family directly (§5.25). [`design/parent-booking/spec.md` E2; `design/booking-emails/spec.md` O3] **Project owner with the clinic owner.**
- **16.83** Is it right to tell families that the therapist lets them in from Zoom's waiting room, and may a family wait there while the session before theirs is still going on? Until decided, both lines show, flagged `NEEDS SLP APPROVAL` (§7.15). The first line is also in the booking emails (E7). [ADR 0050; `design/join-session/notes.md` K2, K3; `design/booking-emails/spec.md` E7] **Licensed SLP.**
- **16.84** How the clinic checks a parent's identity and relationship before linking a child it already holds to that parent's account (for example by calling the number on record, or an ID), what it does when two parents disagree (§16.28), and whether every linked relative (a grandparent, for example) may see the child's past sessions. Until decided, the screen asks the office to confirm that the check was done and says not to link if in doubt, and every linked relative sees past sessions; not used on the live site before the clinic answers. [ADR 0051 Decision 6] **Clinic, with counsel.**
- **16.85** Should the clinic get an email for each new child request, or is the waiting count beside "Child links" in the staff menu enough? Until decided, the email is queued but not sent. [ADR 0051; `clinic-questions.md` item 71] **Clinic owner.**
- **16.86** When a parent asked for an AAC screening while their child request waited, and the clinic then links the request to a child it already holds, does the screening request move to that child? Until decided, it stays with the closed request, and the parent no longer sees it in the portal; the clinic still has it. [ADR 0051; `clinic-questions.md` item 73] **Licensed SLP.**
- **16.87** AAC screening requests (§5.32): the form's questions, ways of communicating and language list; the line explaining AAC; from what age a client is a "teen" (default 13); what the family reads after the screening; whether the screening may be online as well as face-to-face (default both); whether a cancelled or missed screening goes back to waiting (default yes); whether the close reason "sent twice" still fits now that a child has one open request; whether feeding and swallowing danger signs belong on this form; whether a family may ask for another screening in the portal after one is done (default no: they message or call). Until decided, the drafts show on staging only, tagged. [ADR 0052; `clinic-questions.md` items 74 to 80 and 82] **Licensed SLP; item 79 clinic owner.**
- **16.88** Clients and Session history (§5.33): how old an attendance record may still be corrected (default: any age; **Clinic owner**); whether the clinic chooses which services a family can book after the Initial Assessment (default yes); and whether one attended AAC Screening opens AAC Intervention (default yes, see §16.29). [ADR 0053; `clinic-questions.md` items 83 to 85] **Licensed SLP** for the last two.
