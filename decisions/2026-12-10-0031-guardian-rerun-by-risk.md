# ADR 0031: Architecture Guardian re-runs follow the risk of the fix

- **Status:** Accepted (project owner, 2026-12-10: "Yes, change it").
- **Changes:** `CLAUDE.md` "Mandatory review" and "Definition of Done"; `.github/pull_request_template.md`; the agent files that repeat the old rule now point to `CLAUDE.md`. Amends ADR 0007 (the review on every PR stays; only the re-run rule changes). No `SKILL.md` change: this is a process rule, and `SKILL.md` does not state it.
- **Date:** 2026-12-10
- **Deciders:** Project owner.

## Context
- ADR 0007 put an Architecture Guardian review on every pull request, and `CLAUDE.md` required a second run on every batch of fixes, whatever their size.
- On 2026-12-10 three pull requests took 12 Guardian runs: #21 five, #22 four, #23 three. About half of those runs checked fixes to Low findings in documents (a section number, a status line, a sentence in an ADR).
- Those runs were not empty: on #21, runs 2 to 4 each found one more place where `SKILL.md` and ADR 0029 disagreed. But each was a place one search for the changed rule would have found.
- Each run re-reads the rule book, so a run costs about the same whether it checks a migration or a typo. The owner asked what the best practice is and chose the rule below.

## Options considered
1. **Keep a re-run on every batch of fixes.** Safest; costs the most; most of the extra runs check one-line document fixes.
2. **Re-run by risk (chosen).** A re-run is required when the fix could change behaviour or a rule; Low document fixes are checked by the Chief AI with a search and recorded in the PR.
3. **No re-runs.** Cheapest; a fix to a High finding would merge unreviewed. Rejected: the first review "has checked the version nobody merges".

## Decision
1. **First run: always**, before the PR goes to a human reviewer (unchanged, ADR 0007).
2. **A re-run is required** when a fix:
   - touches code, tests, the database, a migration, configuration, CI, an agent file or a `SKILL.md` rule; or
   - answers a High or Medium finding (a Blocker included), whatever it touches.
3. **Low findings fixed in documents only** need no re-run. The Chief AI fixes them, searches the repository for every other mention of the same rule, fact or number, and lists each in the PR as "fixed, not re-run".
4. **At most one re-run is planned**, on the final commit, and only when point 2 applies. Fixes are batched first. If that re-run reports a High or Medium finding, or a fix to it meets point 2, another re-run is required; the limit never lets such a fix merge unreviewed.
5. The PR template records which of these happened, so the human reviewer can see what was and was not re-checked.

## Consequences
- **Good:** roughly 7 runs instead of 12 on the three PRs of 2026-12-10; the re-run effort goes where a fix can break something.
- **Bad:** a Low document mismatch can now reach the human reviewer unchecked by the Guardian. The search in point 3 and the "fixed, not re-run" list are the cover for that.
- **Unchanged:** every PR still gets a Guardian review; migrations still get a full review (`SKILL.md` §12); a Stop Condition still goes to the owner or clinic.
- **Judgement call:** whether a finding is Low is the Guardian's rating, not the Chief AI's. If the Chief AI disagrees with a rating, the higher one applies.

## Follow-ups
- Review this rule after Launch 2 Increment 3: if a Low document fix that was not re-run caused a problem found later, go back to option 1.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | First version | Chief AI / project owner |
