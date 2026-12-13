# ADR 0048: The Chief AI writes `starter-kit/`; fixes to its agent files and PR template always get a Guardian re-run

- **Status:** Accepted (project owner, 2026-12-14: "Yes, both" to naming the writer and updating `STATUS.md`; "Yes, always re-run" to the re-run question).
- **Changes:** `CLAUDE.md` "Agent team" (Chief AI's list adds `starter-kit/`) and "Mandatory review" (the Low-document-fix exclusion adds `starter-kit/.claude/` and `starter-kit/.github/`). Amends ADR 0008 Decision 3 (who writes which files) and ADR 0031 Decision 3 (the exclusion list). No `SKILL.md` edit: `SKILL.md` holds no writer or review-process rules (`SKILL.md` "Order of precedence"; CLAUDE.md "Source of truth").
- **Date:** 2026-12-14
- **Deciders:** Project owner.

## Context
- The owner asked for a reusable, client-neutral copy of this project's AI build setup for future client websites. It was added as `starter-kit/` on branch `docs/ai-harness-starter-kit`: CLAUDE.md and `SKILL.md` templates, generic agent files, an ADR template and index, a PR template, a README and a hooks proposal (not installed).
- The Architecture Guardian's review (run 1, F4) found two gaps: CLAUDE.md "Agent team" named no writer for `starter-kit/` (one writer per set of files, ADR 0008), and it was unclear whether the Low-document-fix exclusion of `.claude/` and `.github/` (ADR 0031 Decision 3) covers the kit's copies at `starter-kit/.claude/` and `starter-kit/.github/`. Read literally, it does not.
- Run 2 (N4) found that the writer change needed a decision record, as every earlier rule edit to CLAUDE.md has one.

## Options considered
1. **The Chief AI writes `starter-kit/` (chosen).** The kit is a copy of files the Chief AI already owns (CLAUDE.md, `.claude/`, `.github/`, `decisions/`).
2. **Another agent writes it.** No builder or reviewer owns process files; rejected.

For the re-run question:
1. **Kit agent files and PR template always get a re-run when fixed (chosen).** They are agent instructions and a review checklist, the same kind of file the exclusion protects at the top level.
2. **Normal rule.** Small fixes there could skip the re-run; rejected by the owner.

## Decision
1. The Chief AI writes `starter-kit/` (CLAUDE.md "Agent team").
2. The Low-document-fix exclusion in CLAUDE.md "Mandatory review" also covers `starter-kit/.claude/` and `starter-kit/.github/`: a fix there always gets a Guardian re-run. The rest of `starter-kit/` (README, templates, hooks proposal) follows the normal rule. The rule text lives in CLAUDE.md, once.
3. The kit is a snapshot of this project's process rules; nobody keeps it in step. It is refreshed from CLAUDE.md before it is used on a new project (`STATUS.md`).

## Consequences
- **Good:** one named writer for the kit; agent instructions in the kit get the same review as the project's own.
- **Bad:** a typo fix in a kit agent file costs a Guardian run.
- **Unchanged:** the kit does not change this project's product; Claude Code and GitHub do not load the kit's `.claude/` or `.github/` files in this repository.

## Cost
₱0. No new service or library. Each fix to a kit agent file or PR template costs one Guardian run.

## Sources
- Architecture Guardian runs 1 and 2 on branch `docs/ai-harness-starter-kit` (findings F4 and N4).

## Follow-ups
- If the kit moves to its own repository, remove `starter-kit/` from CLAUDE.md here in the same change.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-14 | First version | Chief AI / project owner |
