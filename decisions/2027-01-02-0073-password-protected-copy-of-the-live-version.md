# ADR 0073: A password-protected copy of the live version, for QA before opening

- **Status:** Accepted (2027-01-02): the project owner for Decision 1; the Chief AI for Decisions 2 to 7, which the project owner may overrule.
- **Settles:** `SKILL.md` §16.73 (a follow-up of ADR 0029).
- **Changes:** `SKILL.md` §2.13, §2.16, §2.24, §16.73; a new API setting, `LFH_OUTBOX_WORKER`, which narrows ADR 0038 Decision 1 (the outbox worker starts only with `smtp` **and** this setting not `off`; production refuses `off`); the staging compose file and the edge `Caddyfile`; `infra/README.md`; `go-live-checklist.md`; the `lfh-deploy` runbook.
- **Date:** 2027-01-02
- **Deciders:** Project owner. Chief AI (Decisions 2 to 7).

## Context
- The web image holds two builds (ADR 0029). Staging serves the staging build, with sample content and account pages. Families will get the production build. QA's GO is given on the production build (§2.16), but nobody could open it on the server before the public does.

## Options considered
- **A. A second copy behind a password (chosen).**
- **B. A password on the real address for a short time:** less to build, but visitors would see a password box, and later releases could not be tested this way.
- **C. Only GitHub's tests of the production build:** nothing to build, but nobody sees it on a real phone or on our server first.

## Decision
1. **A password-protected copy of the live version runs on the server,** at `preview.lfhspeechtherapy.com`. QA, the project owner and the clinic owner test a version there before production gets it.
2. **It is part of the staging project** (§2.13): its own `web` and `api` containers, in `compose.staging.yaml`. It always runs the same version as staging and updates with it (§2.24), so nothing is installed by hand. While QA tests a version for release, nothing is merged to `main`, or QA looks again.
3. **It shows what production shows:** the production build (`LFH_ENV` `prod`) and an API with accounts off (§3.1). When Launch 2 turns accounts on for production, the copy changes in the same pull request.
4. **It is still staging underneath:** staging's database with made-up data, staging's email settings, and only the addresses on staging's recipient list (ADR 0043). It never gets a production setting, key or password. Its request form can send a test email when staging can, but it never sends staging's queued emails (codes, bookings): their links would open the copy, which has no portal.
5. **The same sign-in as staging,** so there is no new password to keep. `noindex`, and `robots.txt` refuses everything.
6. **A fault in the copy never stops a staging update.** The update's health check stays on staging's own `web` and `api`. One exception: if Docker can't create or start the copy's containers at all, the update fails and staging goes back to the version before.
7. **Its limits:** its own CPU and memory limits, and a lower CPU priority than every other container, so that the other containers go first when the server is busy. The server has 2 CPUs (ADR 0003).

## What it can't prove
- Production's own settings: its email key, its database and its `.env`. Those are checked behind the "coming soon" page on opening day (`infra/README.md` section 3).
- Installing the site as an app ("Add to Home Screen"): behind a password the browser can't load the app's manifest (tried in Chromium, 2027-01-02). QA tests it on a local production build, and the owners on the real address right after opening.
- It sends real email only once staging does (ADR 0043).
- It differs from production on purpose in the password, `noindex` and `robots.txt`, so the sitemap and search settings are checked after opening.

## Consequences
- Good: people see exactly the pages families will get, on real phones, before every release.
- Bad: two more containers on the server.
- Bad: whoever has the password can also open staging. Staging holds made-up data only.

## Cost
₱0. It runs on the server we have.

## Follow-ups / open questions
- **Project owner, before the merge:** one DNS record, type A, name `preview`, pointing to the same server address as `staging`. No AAAA record (§3.18, ADR 0069).

## Change history
| Date | Change | By |
|---|---|---|
| 2027-01-02 | First version | Chief AI |
