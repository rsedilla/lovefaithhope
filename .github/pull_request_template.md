## What this changes
<!-- One or two sentences. One coherent change per PR. -->

## Why
<!-- Link the PRD requirement (FR-xx), decision record, STATUS item or issue. -->

## Architecture Guardian (required on every PR, CLAUDE.md "Mandatory review")
- [ ] Ran `architecture-guardian` before asking for review
- [ ] Re-ran it on the fixes where CLAUDE.md "Mandatory review" requires, or no fix needed a re-run
- Review type: <!-- full / docs-only -->
- Verdict: <!-- PASS, or "N findings, all fixed, re-run PASS" -->
- Last Guardian run on commit: <!-- sha -->
- Commits after it (each a Low document fix, not re-run): <!-- none, or sha: what was fixed, and that the repo was searched for other mentions -->
- Stop Conditions raised: <!-- none, or list with who decides: owner / clinic / SLP / counsel -->

## Definition of Done (CLAUDE.md)
- [ ] Follows `SKILL.md`; any rule change has a decision record **and** a `SKILL.md` edit in this PR
- [ ] Each rule added or changed in `SKILL.md` has a test, or this PR says why it can't be tested yet
- [ ] Synthetic data only: no real names, phone numbers, emails, health details, PRC numbers or fees
- [ ] Permission changes tested through the API; database rules tested directly against the database
- [ ] API permission test suite cases touched by this change: <!-- case numbers, or "none" --> green
- [ ] Migrations (if any): follow `SKILL.md` §12
- [ ] Clinical wording checked with `slp-content-check`; nothing `NEEDS SLP APPROVAL` shipped as approved
- [ ] `STATUS.md` updated

## Server steps after merge (ADR 0039, `infra/README.md`)
- [ ] Changes `infra/compose.yaml` or `infra/compose.staging.yaml`: <!-- no, or yes: the owner installs them on staging from the merge commit (infra/README.md 7.2) with the sha256 values the Chief AI gives, and until then the staging update refuses to switch; the next production release installs them too (infra/README.md §5) -->
- [ ] Changes `infra/deploy/`: <!-- no, or yes: the owner installs the script, service or timer again (infra/README.md 6.5) -->
- [ ] After merge, the owner checks that staging runs the merge commit (`IMAGE_TAG`), not only that CI is green

## Screens (only if a screen changed)
- [ ] Keyboard only, end to end, focus always visible
- [ ] Tap targets big enough
- [ ] Paste and password managers work on sign-in
- Screenshots at 390×844 and 1366×900: <!-- attach -->
