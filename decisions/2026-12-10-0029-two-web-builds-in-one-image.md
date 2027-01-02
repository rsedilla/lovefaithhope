# ADR 0029: The web image holds two builds of the site; the environment picks one

- **Status:** Accepted (project owner, 2026-12-10: "Yes, accept ADR 0029").
- **Changes:** `SKILL.md` §2.7, §2.16 and new Stop Condition §16.73. Amends ADR 0003 ("staging and production run the same images; only `.env` differs": still true for the image, no longer for the files served) and ADR 0001 §4.7.
- **Date:** 2026-12-10
- **Deciders:** Project owner.

## Context
- Staging shows things production must never show: sample layouts (the parent stories sample, the staff "Today" preview) and, while Launch 1 is the live release, the account pages (`SKILL.md` §3.1, §14.6, §1.3).
- Next.js static export bakes these choices in at build time, so one set of files cannot serve both.
- ADR 0003 and ADR 0020 promote **one image by commit SHA** from staging to production, so production runs what staging ran.
- The Option B build (step 1b) therefore made two exports in one build, `out` and `out-production`, and put both in the web image. The Architecture Guardian (2026-12-10, finding 3) asked for a decision record, because production now serves files staging never serves.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. One image, two builds, `LFH_ENV` picks the folder (chosen)** | Still one image per SHA; nothing built on the server (§2.14); a missing or wrong setting fails closed | Production serves files that staging does not serve, so they need their own checks |
| B. Two web images (`lfh-web`, `lfh-web-prod`) | Each image holds only what it serves | Two images to build, publish, pull and keep in step; the self-update and rollback scripts grow |
| C. One build, hide things at run time | One set of files | Sample content and account code would ship to production and only be hidden by script; fails open |

## Decision
1. **The web image holds two builds:** `/srv/staging` (sample layouts, account pages) and `/srv/prod` (no sample content; no account pages until accounts launch, §3.1). Both come from the same commit in one CI build.
2. **The web container's `LFH_ENV` picks the folder.** With no value, or an unknown one, the container serves nothing (404, failing health check). It never falls back to the other build.
3. **Approval flags are not a difference between the builds.** A `NEEDS … APPROVAL` flag shows in both until the text is approved (§14.1). Production is not released while any flag remains (§2.7).
4. **The production build is tested on every commit:** CI serves it and runs Playwright against it (no sample content, account paths answer 404, precache check), in the required `web` job (§15.17). `infra` checks cover the `LFH_ENV` routing.
5. **QA GO for a production release is given on the production build** (§2.16), not only on the staging build. How QA reaches it before the switch is a follow-up below and is part of the production gate.

## Consequences
**Good:**
- Sample content and account pages cannot reach production by a wrong setting.
- One image per SHA stays true, so ADR 0020's self-update and the rollback are unchanged.

**Bad:**
- The web image is about twice the size (two static exports).
- Staging no longer shows byte-for-byte what production will serve; Decisions 4 and 5 cover the gap.

## Cost
₱0. A little more CI time and registry storage.

## Follow-ups / open questions
- ~~Before the first production release:~~ Settled 2027-01-02 by ADR 0074 (no copy on the server). Was: a way for QA to open the production build on the server before the switch (for example a second, password-protected web container in the staging project with `LFH_ENV=prod`). Chief AI proposes with the `lfh-deploy` skill; owner decides.
- `lfh-deploy` §3 step 6: production smoke checks follow the production build (done in this change).

## Sources
- Architecture Guardian review of `feat/option-b-look`, 2026-12-10, findings 1, 3 and 5.
- `infra/web.Dockerfile`, `infra/web/Caddyfile`, `infra/compose.yaml`, `infra/test/web-root-check.sh`.
- ADR 0001 §4.7, ADR 0003, ADR 0020. `SKILL.md` §2.7, §2.14–2.16, §3.1, §14.1, §14.6.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | First version | Chief AI |
| 2026-12-10 | Accepted by the project owner | Chief AI / project owner |
| 2026-12-10 | Guardian runs 2-3: Decisions 3-5 also in `SKILL.md` §2.7 and §2.16; the QA access follow-up is §16.73 | Chief AI |
