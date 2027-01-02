# ADR 0020: Staging updates itself after each merge: the server pulls, GitHub holds no server access

- **Status:** Accepted (project owner, 2026-12-08: "Do this task here: Auto-deploy staging on every merge to main"). The design choice (the server pulls) was made by the Chief AI. The owner can still ask for the push design (Option B).
- **Changes:** `SKILL.md` §2.24 (new); supersedes in part ADR 0003 "Updates and rollback" item 4 (staging deploy over SSH; production unchanged); skill `lfh-deploy` §3 cites §2.24. Production is unchanged.
- **Date:** 2026-12-08
- **Deciders:** Project owner (that staging updates after each merge). Chief AI (how).

## Context
- `SKILL.md` §2.16 and ADR 0003 say staging gets every merge to `main`. Since staging went live (2026-12-08), each update has been a manual command at the hPanel web console. The owner wants the clinic owner to review changes on staging, with staging updating whenever a PR is merged on GitHub.
- CI already builds and publishes `ghcr.io/rsedilla/lfh-web` and `lfh-api`, tagged with the full commit SHA, for every push to `main`. That is the `publish` job. The server already has a read-only registry token (`read:packages`), used by the admin user.
- §2.11 says a CI deploy user, if one is added, gets its own key, no sudo and no `docker` group. Both sudo and the `docker` group equal root. A user that can't run Docker can't deploy without extra machinery. §2.17 says GitHub Actions holds only the SSH deploy key and the registry token.
- The repository is public, so anyone can read the latest commit on `main` without a token.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. The server pulls (chosen):** a timer on the server checks the latest `main` commit every few minutes. When both images for it exist, it switches staging, checks health, and rolls back on failure. | GitHub gets **no** key or access to the server, no new secret, and no deploy user. Uses the read-only token already on the server. A failed CI run never deploys, because its images don't exist. | Up to a few minutes' delay after CI finishes. A small script and timer to maintain on the server. |
| B. GitHub pushes over SSH: a `deploy-staging` job connects with a restricted key (forced command) that only drops off a SHA; a root-owned unit on the server deploys it. | Deploys seconds after CI | A server key held by GitHub; a deploy user; pinned host keys as secrets; more moving parts for the same result |
| C. Stay manual | Nothing new | The clinic owner waits for the project owner to reach a console after each merge |

## Decision
1. **Staging updates itself (Option A).**
   - A systemd timer runs `lfh-staging-deploy` every 3 minutes (with a small random delay).
   - It runs as the admin user, who already holds the read-only registry login and is in the `docker` group (§2.11).
   - It uses a lock, so two runs never overlap.
2. **What one run does:**
   1. Read the latest commit SHA of `main` from the public repository (`git ls-remote`, no token). Stop unless it is exactly 40 lower-case hex characters.
   2. Stop if staging already runs that SHA. Also stop if that SHA failed before: it is remembered and not retried.
   3. Stop, without error, unless **both** images for that SHA exist in GHCR. CI may still be running, or may have failed.
   4. Pull both new images first (`docker compose pull` with the new tag), so a failed pull leaves staging untouched and is retried next run. Only then write the SHA to `IMAGE_TAG` in `/opt/lfh/staging/.env`, keeping the previous value, and run `up -d`.
   5. Wait up to 3 minutes for both containers to report healthy.
   6. If `up -d` fails or the containers don't turn healthy, put the previous tag back, `up -d` again, remember the bad SHA, and exit with an error, so the systemd unit shows as failed. While the newest `main` SHA is a remembered failure, every run logs one line saying so.
      - A stop, timeout or reboot during a run also rolls back, but the SHA is not remembered: it is tried again next run.
      - If the rollback itself fails, the run writes a `rollback-failed` marker (SHAs only). Every later run then stops with an error, without deploying, until a person fixes staging and removes the marker (`infra/README.md` §6.4).
   7. Log to the journal: only SHAs, steps and results. Never the token, `.env` contents or request data (§10.6).
3. **What it does not do:**
   - It doesn't touch production, the edge Caddy, the compose files or the Caddyfile. Changes to `infra/` files still reach the server by hand, as in `infra/README.md`. *(Amended by ADR 0049, 2026-12-14: the update now installs the staging compose files and the edge `Caddyfile` from the SHA it deploys; by ADR 0075, 2027-01-02: the edge `Caddyfile` only until the real site opens.)*
   - It doesn't build anything (§2.14).
4. **Production never deploys itself.** It stays manual, in quiet hours, after QA GO and clinic approval (§2.15, §2.16).
5. **When the database arrives (Launch 2):** a run also starts the one-shot `migrate` container before `up -d`. That change comes with the database PR, under §12. Staging has no backups (§2.18), so a failed migration there is fixed by recreating staging's database.
6. **The files live in the repo** (`infra/deploy/`): the script, the systemd service and the timer. The owner installs them once at the web console, following the steps in `infra/README.md` §6. CI checks the script (`bash -n`) and the units (`systemd-analyze verify`).

## Consequences
**Good:**
- After a merge, staging shows the new version within about 3 minutes of CI finishing (CI takes about 10 minutes).
- Nothing on GitHub can reach the server.
- A broken build never replaces a working staging.

**Bad:**
- One more thing runs on the server. If the timer stops, staging silently stays on an old version. The SHA in `.env` shows what is live and the journal (`journalctl -u lfh-staging-deploy`) shows what each run did, and the uptime monitor (§2.20) watches only production.
- The registry token's expiry (about 2027-03-08) now also stops automatic updates. Renew it before then.
- Every commit on `main` reaches staging, including docs-only ones. That is harmless, because the images are the same code.

## Cost
₱0.

## Follow-ups / open questions
- **Owner:** install the files at the web console (`infra/README.md`). Renew the registry token before about 2027-03-08.
- **Full-Stack Developer:** with the database PR, add the `migrate` step (Decision 5).

## Sources
- Project owner in chat, 2026-12-08: "so that the owner can see and tell me what to change", "i will just update it using github? when PR is ready", "Do this task here: Auto-deploy staging on every merge to main".
- `SKILL.md` §2.11, §2.14–2.18, §10.6; ADR 0003 "Updates and rollback"; `.github/workflows/ci.yml` `publish` job; `infra/README.md` §1, §5.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
| 2026-12-08 | Decision 2 step 4: pull before writing the tag (matches the script); install steps are `infra/README.md` §6 | Chief AI |
| 2026-12-08 | Decision 2 step 6: `up -d` failure counts as a failed SHA; an interrupted run is not remembered; a failed rollback stops updates until cleared (Guardian run 1 findings 2–3) | Chief AI |
| 2026-12-14 | Decision 2: amended by ADR 0049 (the update installs the staging compose files and the edge `Caddyfile`) | Chief AI, on the project owner's decision |
| 2027-01-02 | Decision 2: amended by ADR 0075 (the edge `Caddyfile` only until the real site opens) | Chief AI, on the project owner's decision |
