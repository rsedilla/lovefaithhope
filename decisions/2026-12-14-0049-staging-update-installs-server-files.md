# ADR 0049: The staging update installs changed server files itself: the staging compose files and the edge Caddyfile

- **Status:** Accepted (2026-12-14): the project owner for Decision 1; the Chief AI for how it is carried out (Decisions 2–9), which the project owner may overrule. Decisions 1 and 7 amended for the edge `Caddyfile` by ADR 0075 (2027-01-02): once production serves the real site, it changes only with a planned release.
- **Supersedes:** ADR 0039 Decisions 1 and 3 for staging (the owner no longer installs the staging compose files by hand, and the update now writes them). ADR 0039 Decision 2 (no switch while the server's files differ) stays, as the fallback when an install fails. ADR 0039 Decision 4 (production) is unchanged. Amends ADR 0020 (what the staging update may touch).
- **Changes:** `SKILL.md` §2.24, §2.15, §16.80 (new); `infra/README.md` §3 (a production gate for §16.80); `infra/deploy/`, `infra/README.md` §6 and §7.2; the `lfh-deploy` runbook; the pull request template.
- **Date:** 2026-12-14
- **Deciders:** Project owner (Decision 1). Chief AI (Decisions 2–9).

## Context
- Since ADR 0039, every merge that changes a server file needs the project owner at the console: download at the merge commit, check the `sha256`, keep the old copy, install, and for the edge also validate and restart. PR #47 changed the edge `Caddyfile` (search names no longer reach the logs), the fourth such round in a week.
- The project owner asked on 2026-12-14 not to do this by hand after every approved pull request. The update already runs every 3 minutes, already reads the public repository at the new SHA, and already compares the staging compose files with it (ADR 0039 Decision 2), so it holds everything it needs to install them.
- The edge Caddy is shared: it serves staging and the production holding page (`infra/README.md` §2). An edge change therefore also reaches production's front door.
- The update script and its systemd unit do not install themselves (ADR 0020 Decision 3). The version from PR #36 (the ADR 0039 guard) was never installed on the server.

## Options considered
- **Keep the hand install (ADR 0039):** safest for the edge, but the owner repeats the same 6 steps after each such merge, which is what the owner asked to stop.
- **Staging compose files only:** removes most rounds; the edge stays by hand because it also serves production. Not chosen: the owner chose both.
- **Staging compose files and the edge Caddyfile (chosen):** no hand step for these files; an edge change reaches the holding page only after it validates, with automatic rollback.
- **Push from GitHub Actions over SSH:** rejected again, as in ADR 0020: GitHub would hold a key to the server.

## Decision
1. **The staging update installs three files itself** (project owner, 2026-12-14): `infra/compose.yaml` → `/opt/lfh/staging/compose.yaml`, `infra/compose.staging.yaml` → `/opt/lfh/staging/compose.staging.yaml`, and `infra/caddy/Caddyfile` → `/opt/lfh/edge/Caddyfile`. Besides the `IMAGE_TAG` line of the staging `.env`, which it already writes (ADR 0020), nothing else: not the edge `compose.yaml`, not any other `.env` line or file, not the update script or its unit, not anything of production.
2. **Only from the SHA it deploys, only once CI published it.** The files come from the public repository at the same commit SHA whose three images exist (the existing gate, §2.24), downloaded with no token. A file is installed only when its `sha256` differs from the server's copy. The run logs one line per installed file with both `sha256` values; never file contents.
3. **Checked before it is used.** Staging compose files: `docker compose config -q` with the server's `.env` must pass before they replace the old ones. Edge Caddyfile: `caddy validate` with the edge's own image, `.env` and mounts must end valid before the edge uses it. A file that fails its check is not installed; the run then behaves as ADR 0039 Decision 2: no switch, one log line naming the file, the SHA not recorded as failed.
4. **Old copies kept, rollback automatic.** Before installing, the update keeps the server's copy of each file it replaces, in its state directory. If anything after the install fails (the staging switch, its health check, the edge reload, or the edge health check), it puts the old files back and restores the previous images, as for any failed deploy. The old copies of the last good run are kept until the next good run. Every file is tried on a rollback, even if one cannot be put back; then a marker stops later runs until the owner has looked.

   **Order and blame (Guardian run 1, Chief AI ruling).** Staging compose files go in before the pull; the edge `Caddyfile` only after the pull, the database start, the pre-deploy dump and `migrate` succeeded, just before the switch (at once in a catch-up where only the `Caddyfile` changed, Decision 9), so a server fault never reloads the production edge. Whether the SHA is recorded as failed (ADR 0026: a server fault is retried, a bad SHA is not):

   | What failed | SHA recorded as failed? |
   |---|---|
   | A file fails its check, cannot be downloaded or written; the edge already failing before the change | No |
   | Pull, database start, dump, `migrate` timeout or Docker fault | No |
   | `caddy reload` refused after `caddy validate` passed and the edge answered before | Yes (the file's fault; no retry loop on the production edge) |
   | The edge answered before the reload but not after | Yes |
   | `migrate` failure; `compose up` or health failure | Yes |
   | Stop signal | No |
5. **The edge changes without dropping the site where it can.** After a valid edge `Caddyfile` is installed, the edge reloads it without a restart (`caddy reload`), so the holding page and staging stay up. After the reload, both the staging site and the production holding page must answer as before; if either does not, the old `Caddyfile` goes back and is reloaded. Exact checks: the developer's design, reviewed by the Guardian. Limit: staging's check answers 401 at basic auth, before any routing, so it cannot see a broken staging upstream; the containers' own health check covers the containers, and a no-credentials check through real routing covers the edge's routing (`infra/README.md` 6.4).
6. **Least access.** The update may write only those three files, in place, keeping their owner and mode, and nothing else under `/opt/lfh/edge` or `/opt/lfh/staging` beyond what it already writes. No general `sudo` and no new key. Its systemd hardening stays; it gains only the paths it needs. (The update already runs Docker commands, so its account is already close to root on this server; this decision does not widen that, and the files it may write are named one by one.)
7. **Production never deploys itself** (§2.15, §2.16, unchanged). Its release steps keep the hand install of changed compose files from the release commit (ADR 0039 Decision 4). The edge is the one shared piece: an edge change from `main` reaches the production holding page through Decisions 3–5. When production serves the real site (`PROD_SITE=site`), whether edge changes keep installing themselves is decided again before that switch (open point below).
8. **One last hand install, then none for these files.** The project owner installs the new update script and its unit once (`infra/README.md` 6.5), with the `sha256` values the Chief AI reads from the merge commit. The edge `Caddyfile` from PR #47 (8cc6991) is not installed by hand: the first run of the new update installs it. Changes to the update script or its unit stay a hand install (ADR 0020 Decision 3).
9. **A catch-up check when there is no new SHA** (developer's design, Chief AI 2026-12-14). The update records, in its state directory, the SHA whose three files it last confirmed on the server (`files-sha`). When that differs from the SHA staging runs, the next run checks and installs the files even without a new commit: if only the `Caddyfile` changed (or nothing), it installs it, records the SHA and stops, with no redeploy; if a staging compose file changed, it runs the normal deploy on the same SHA (pull, dump, `migrate`, switch, health) so the new file takes effect. This is how the PR #47 `Caddyfile` arrives when the old update has already moved staging to the newest SHA (Decision 8). Three small downloads, once per SHA. It also runs when the newest SHA on `main` is recorded as failed, for the SHA staging runs. A same-SHA redeploy keeps the record of the tag that ran before. A failed catch-up records the SHA staging runs as failed, so it does not repeat.

**How access is given (Decision 6, developer's design).** Once, at the last hand install, the owner makes the admin user the owner of the three files (group unchanged), and the `Caddyfile` mode 644 (the edge container runs as root without `DAC_OVERRIDE`, so it reads the file as "other"; its content is public). The update also reads the edge `.env`, for `caddy validate` with the edge's own settings; if the admin user cannot read it, the owner makes the admin user its owner (mode 600 kept). This widens nothing: that user already has `sudo` and the Docker group (§2.11), and the unit sees `/opt/lfh/edge` read-only except the `Caddyfile`. A merge that needs a new staging or edge `.env` value is still a hand step: pause the timer before the merge, add the value (for an edge value, recreate the edge, because a reload keeps the old container environment), then resume. The unit gets `ReadWritePaths=` for `/opt/lfh/staging` (as before) and the single file `/opt/lfh/edge/Caddyfile`; the rest of `/opt/lfh/edge` stays read-only. Writes are in place (`cat > file`), so the edge's single-file mount sees them. The unit's time limits grow (`TimeoutStartSec=70min`, `TimeoutStopSec=17min`) for the extra downloads and checks.

## Consequences
- **Good:** after a merge the owner does nothing for these files; staging and the edge follow `main` within minutes, and a bad file never reaches them, because it is validated first and rolled back on failure.
- **Bad:** an edge change from `main` reaches the production holding page without the owner at the console. Mitigation: validation first, reload without a restart, a health check of the holding page, automatic rollback. The page holds no personal data and no account routes.
- **Bad:** the update gets write access to three more files, one of them outside the staging folder. Mitigation: named files only, in-place writes, no `sudo`, the hardening kept.
- **Before it runs:** the owner's last hand install of the new script and unit (Decision 8).

## Cost
₱0.

## Follow-ups / open questions
- `SKILL.md` §16.80: before production switches to `PROD_SITE=site` (`infra/README.md` §3), does the edge `Caddyfile` keep installing itself from `main`, or only with a production release? Project owner, at that switch. Decided 2027-01-02: ADR 0075.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-14 | First version | Chief AI, on the project owner's decision |
| 2026-12-14 | Decision 9 (catch-up check without a new SHA) and how access is given, from the developer's build | Chief AI |
| 2026-12-14 | Guardian run 1: the `IMAGE_TAG` line in scope; order and blame table; every file tried on a rollback; staging check limit; catch-up details; edge `.env` read and new `.env` values; `SKILL.md` §2.15; production gate for §16.80 | Chief AI |
| 2027-01-02 | Status and follow-up: amended by ADR 0075 | Chief AI |
