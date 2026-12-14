# ADR 0039: A compose-file change is installed by hand, and the staging update refuses to switch until it is

- **Status:** Accepted (2026-12-11): the project owner. Decisions 1 and 3 superseded for staging by ADR 0049 (2026-12-14): the staging update now installs the staging compose files itself; Decision 2 stays as its fallback; Decision 4 (production) unchanged.
- **Changes:** `SKILL.md` §2.24 and §2.15 (production deploy order). Amends ADR 0020 (what the staging update does) without changing its rule that the update never writes the compose files.
- **Date:** 2026-12-11
- **Deciders:** Project owner.

## Context
- The staging update (ADR 0020, ADR 0026, `SKILL.md` §2.24) changes only `IMAGE_TAG` in the staging `.env` and the staging database. It never writes `compose.yaml` or `compose.staging.yaml` on the server. Those are installed by hand at the console (`infra/README.md` 7.2).
- PR #21 changed `infra/compose.yaml`. The server's copy was not refreshed. Every later version then started with the old compose file, failed its health check, was rolled back and recorded as failed. Staging stayed on PR #20's version until the project owner installed the compose file from `fbae6bb` on 2026-12-11. Nothing said why: the log showed only failed health checks.
- Pull requests that change a compose file will keep coming (PR #35 changes one line of `infra/compose.yaml`).

## Options considered
| Option | Good | Bad |
|---|---|---|
| A. A manual step in the PR template | Simple. The update keeps its small set of powers. | If the step is forgotten, the server quietly falls behind again, as it did after PR #21. |
| B. The update installs the compose files itself | No manual step. | The update gains the power to change how every container runs. A bad compose file goes live with nobody at the console. Breaks ADR 0020's rule that the update never writes compose files. |
| **C. A plus a guard (chosen)** | The manual step stays, and a forgotten step can no longer pass silently: the update refuses to switch and says why in one line. The update still writes no compose file. | The owner still installs the file by hand. Until then staging stays on the version before. |

## Decision
1. **A compose-file change is installed by hand.** After a pull request that changes `infra/compose.yaml` or `infra/compose.staging.yaml` is merged, the project owner installs the files from the merge commit at the console (`infra/README.md` 7.2: download at that commit, check the `sha256` values the Chief AI gives, keep the old copy, install). The pull request template asks whether a compose file changed, so the step is not forgotten.
2. **The staging update checks before it switches.** Once the new images exist, and before it pulls, dumps or migrates, it downloads both compose files at the new SHA from the public repository and compares them byte for byte (by `sha256`) with the server's copies.
   - **They match:** the update carries on as before.
   - **One differs:** the update changes nothing. It logs one line naming the file and the SHA, and that the files from that commit must be installed. It ends as a failed run, so the unit shows the problem. The SHA is **not** recorded as failed: once the files are installed, the next run deploys it.
   - **The download fails** (network, GitHub down): the run ends without switching and is retried, the same as when the registry cannot be reached.
3. **The update still writes no compose file** and needs no new access: it reads the public repository with no token, as it already does for the latest SHA (§2.24).
4. **Production** never deploys itself (§2.15, §2.16). Until now its release steps (`infra/README.md` §5, the `lfh-deploy` runbook §3) had no compose-file step, so it had the same gap. They now start with one: if a compose file changed since the version production runs, the owner installs it from the release commit, checking the `sha256` values, and keeps the old copy. A production rollback puts that old copy back before it restores the previous images, because old images with a new compose file may not start. Staging's automatic rollback restores images only: its compose files are installed outside the run (Decision 1). There is no automatic guard for production. The owner runs every production step at the console.

## Consequences
- **Good:** the PR #21 failure cannot repeat silently. The log names the cause, and no good SHA is marked as failed because of the server's old file.
- **Bad:** after a compose change, staging waits for the owner. The update keeps failing, one clear line each run, until the files are installed.
- **Bad:** the guard is part of the update script, which does not install itself (ADR 0020 Decision 3). It works only once the owner installs the new script (`infra/README.md` 6.5).
- A pull request that changes a compose file and the update script in one go needs both installed by hand. The guard then checks against the new files.

## Cost
₱0. One small HTTPS download per new SHA from a public host.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 1: Decision 4 said production already installed compose files by hand; it did not. The production release steps now include it (`SKILL.md` §2.15, `infra/README.md` §5, `lfh-deploy` §3) | Chief AI |
| 2026-12-11 | Guardian run 2: a production rollback puts the old compose file back first (`SKILL.md` §2.15, `lfh-deploy` §3) | Chief AI |
| 2026-12-14 | Decisions 1 and 3 superseded for staging by ADR 0049 | Chief AI, on the project owner's decision |
