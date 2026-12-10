# ADR 0031: Architecture Guardian re-runs follow the risk of the fix

- **Status:** Accepted (project owner, 2026-12-10: "Yes, change it"). The Low-document-fix test in Decision 3 was narrowed after the Guardian's review of this change; the owner confirmed the narrower rule and added Decision 7 on 2026-12-10 ("Yes, keep and add").
- **Changes:** `CLAUDE.md` "Mandatory review" and "Definition of Done" (the rule text lives there, once); `SKILL.md` §15.14 now points to it; `.github/pull_request_template.md`; the agent files and `01 Agent Team.md` point to `CLAUDE.md`. Amends ADR 0007 Decision 3 (the review on every PR stays; only the re-run rule changes).
- **Date:** 2026-12-10
- **Deciders:** Project owner.

## Context
- ADR 0007 put an Architecture Guardian review on every pull request, with a second run on every batch of fixes, whatever their size (`SKILL.md` §15.14, `CLAUDE.md`).
- On 2026-12-10 three pull requests took 12 Guardian runs: #21 five, #22 four, #23 three. About half of those runs checked fixes to Low findings in documents (a section number, a status line, a sentence in an ADR).
- Those runs were not empty: on #21, runs 2 to 4 each found one more place where `SKILL.md` and ADR 0029 disagreed. But each was a place one search for the changed rule would have found.
- Each run re-reads the rule book, so a run costs about the same whether it checks a migration or a typo. The owner asked what the best practice is and chose to re-run by risk.

## Options considered
1. **Keep a re-run on every batch of fixes.** Safest; costs the most; many of the extra runs check one-line document fixes.
2. **Re-run by risk (chosen).** A re-run stays the default; a narrow class of Low document fixes is checked by the Chief AI with a search and recorded in the PR instead.
3. **No re-runs.** Cheapest; a fix to a High finding would merge unreviewed. Rejected: the first review "has checked the version nobody merges".

## Decision
The rule text is in `CLAUDE.md` "Mandatory review"; this is the decision behind it.
1. **First run: always**, before the PR goes to a human reviewer (unchanged, ADR 0007).
2. **A re-run is the default** for every fix: anything in code, tests, the database, a migration, configuration, CI, an agent file, `SKILL.md` or `CLAUDE.md`, and any fix to a Blocker, High or Medium finding.
3. **The one exception is a Low document fix.** All of these must be true: the Guardian rated the finding Low; the fix only corrects a reference, citation, status note, date or typo so a document matches what the source of truth already says; it changes no rule, fact, number, approval tag, decision status or approval state, command or instruction; and it touches nothing in `SKILL.md`, `CLAUDE.md`, `clinical/`, `content/`, `apps/`, `db/`, `infra/`, `.github/` or `.claude/`. The Chief AI fixes it, searches the repository for every other mention, and lists it in the PR as "fixed, not re-run".
4. **Fixes are batched, then one re-run on the final commit.**
5. **The PR names the commit of the last Guardian run.** Every later commit must be a listed Low document fix; anything else, a merge from `main` included, needs a re-run.
6. The severity is the Guardian's rating. If the Chief AI disagrees, the higher rating applies.
7. **A re-run is a delta review.** The Guardian gets its earlier findings and the commit it last read, and reviews the commits since then as new work, with whatever they touch or cite; it does not re-read the whole change. A review of the whole change is run again only when the fixes rework the change or the Chief AI or the owner asks for one. A migration in the delta still gets a full review. (Owner, 2026-12-10, after a search of current practice: re-reviews answer "what changed since the last look", and a fix counts as a new change, not a trusted correction.)

## Consequences
- **Good:** fewer runs spent on one-line document fixes (on the three PRs of 2026-12-10, roughly 4 of the 12 runs would not have been needed); the human reviewer can see which commit the Guardian last read.
- **Bad:** a Low mismatch in a decision record, `STATUS.md`, the PRD or a README can now reach the human reviewer unchecked by the Guardian. The search in Decision 3 and the list in the PR are the cover for that.
- **Unchanged:** every PR still gets a Guardian review; every migration still gets a full Guardian review (`CLAUDE.md` "Migrations (process)"; `SKILL.md` §12.2 for the `review-migration` check); a Stop Condition still goes to the owner or clinic.

## Follow-ups
- Review this rule after Launch 2 Increment 3: if a Low document fix that was not re-run caused a problem found later, go back to option 1.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | First version | Chief AI / project owner |
| 2026-12-10 | Guardian run 1: `SKILL.md` §15.14 edited; the exception defined by what it allows; the last-run commit named in the PR; a merge from `main` needs a re-run | Chief AI |
| 2026-12-10 | Guardian run 2: a decision status or approval state is never a Low document fix | Chief AI |
| 2026-12-10 | Owner confirmed the narrowed rule; Decision 7 added (a re-run is a delta review) | Project owner / Chief AI |
| 2026-12-10 | Guardian run 4: Decision 7 wording (whole-change review; a migration in the delta still gets a full review); Guardian step 5 matches | Chief AI |
