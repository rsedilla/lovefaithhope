# ADR 0026: Database on staging: a third image for migrations, and the staging deploy order

- **Status:** Accepted (project owner, 2026-12-09)
- **Changes:** `SKILL.md` §2.7, §2.14, §2.15, §2.24. Supersedes in part ADR 0001 §4.7 (two images), ADR 0020 (what the staging update touches) and ADR 0003 (where the superuser password is kept after bootstrap).
- **Date:** 2026-12-09
- **Deciders:** Project owner (it changes owner decisions in ADR 0001 and ADR 0003). Proposed by the Chief AI.

## Context
Launch 2's API needs a database. Today staging has none, so the sign-in branch (`feat/launch-2-auth`) can't merge: its API would exit at start-up, and the staging update would roll back and never retry that commit (Guardian run 1 on that branch, finding 1). ADR 0020 Decision 5 said the `migrate` step "comes with the database pull request". Building it (branch `feat/staging-database`) raised three points the rules didn't cover:

1. The `migrate` step needs dbmate, psql 18, the migrations and the seeds. Neither the `web` nor the `api` image has them, and §2.7 allows two images.
2. The staging update now writes to the staging database (dump, migrate), but §2.24 says it "touches only the staging images".
3. The staging update pulls before it dumps (ADR 0020 Decision 2.4: pull first, so a missing image changes nothing). §2.15 says dump, then pull.

## Options considered
| Point | Options | Chosen |
|---|---|---|
| Where the migrate tools live | A. A third image, `lfh-migrate`, built and tagged by CI like the others. B. Put dbmate and psql in the `api` image. C. Install dbmate on the server | **A**. B gives the running API owner-level tools it never needs (§4.7–4.9). C builds or installs on the VPS (§2.14) |
| What the staging update may touch | A. Staging images, plus the staging database (pre-deploy dump and `migrate`). B. Images only, migrations run by hand | **A**. B leaves staging broken after every migration until someone runs it |
| Staging order | A. Pull, then database up, dump, migrate, switch. B. Dump first (§2.15 as written) | **A** for staging. A failed pull then changes nothing, not even a dump. Production keeps §2.15's order (manual, quiet hours) |

## Decision
1. **Three images.** CI builds `web`, `api` and `migrate`, each tagged with the full commit SHA, and publishes all three from `main` only. The `migrate` image holds dbmate (pinned, checksum-verified), psql 18, `db/migrations`, `db/seeds` and `infra/bootstrap.sql`. It runs only as a one-shot job, as `lfh_owner` (§2.15), and is never a long-running service. `SKILL.md` §2.7, §2.14.
2. **Staging update.**
   - It moves staging once all three images exist for the SHA. Its order is: pull, database up, pre-deploy dump (newest 3 kept on the server), `migrate`, switch, health wait.
   - A failed `migrate` means staging does not switch, and the SHA is recorded as failed and not retried (§2.24).
   - Exception: a timeout, a kill (exit 124, 137) or a Docker fault (exit 125, daemon not answering) is treated as a server fault. It is retried on the next run and not recorded, like a failed pull. A migration that always times out would retry every run; each run takes a dump (newest 3 kept). Follow-up: record the SHA after a few timeouts in a row.
   - A rollback restores images only. A migration is never rolled back (§12.13).
   - It touches the staging images and the staging database. It never touches production, the edge or the compose files.
   - `SKILL.md` §2.24, §2.15 (staging note).
3. **Synthetic seeds run only on staging**, once each, tracked by dbmate. They never run in production (§1.3, §12.12).
4. **Superuser password (ADR 0003).**
   - The `postgres` superuser password is needed only to create the database the first time (bootstrap).
   - The compose files must not require it after that. The owner keeps the master copy in the password manager and may remove it from the server `.env` once bootstrap is done.
   - No running service uses the superuser (ADR 0003 role table).
5. **The API gets an allow-list.** The `api` service gets its settings from an explicit list of names, not the whole `.env`. A test checks that it holds exactly that list. Then a new job-only secret can't reach the API by accident (§4.7–4.9, §2.17).

## Consequences
- Staging can run Launch 2. The sign-in PR merges only after this one is merged and installed by the owner (`infra/README.md` §7).
- There is one more image to build and publish. If `lfh-migrate` is missing for a SHA, staging waits ("not published yet"), as it does for the other two images.
- Off-server backups (§2.9, §2.18, §2.19) are still not built. Production gets no database until they are (`infra/README.md` §3 gate, §8).

## Cost
No new service or fee. One more image in GHCR (private, ADR 0003).

## Follow-ups / open questions
- After a few timeouts in a row for the same SHA, record it as failed (Decision 2 exception).
- The backup container (nightly `pg_dump`, restic to B2, monthly restore test, alert) is a separate PR before production.

## Sources
- ADR 0001 §4.7
- ADR 0003 (Secrets, Updates and rollback)
- ADR 0020 (Decision 2.4, Decision 5)
- Guardian run 1 on `feat/launch-2-auth` (finding 1) and on `feat/staging-database` (findings 1 and 3), 2026-12-08/09

## Change history
| Date | Change |
|---|---|
| 2026-12-09 | Proposed by the Chief AI |
| 2026-12-09 | Accepted by the project owner in chat |
