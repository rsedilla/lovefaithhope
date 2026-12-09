# ADR 0028: Material the owner supplies may be used as a design reference

- **Status:** Accepted (project owner, 2026-12-09: "Yes, allow it").
- **Changes:** `SKILL.md` §13.14 (one new point). Amends ADR 0021 Decision 4 ("public material only").
- **Date:** 2026-12-09
- **Deciders:** Project owner.

## Context
- ADR 0021 and `SKILL.md` §13.14 say design research uses public material only, every source cited with its URL.
- On 2026-12-09 the owner showed a reference site from their own laptop (local screenshots and source code of a home-visit physiotherapy booking site, called "EMC" in `design/emc-style/`). The clinic preferred its UI, and the owner chose Option B from it (PR #20).
- That material is not public and has no URL. The Architecture Guardian raised this as Stop Condition 4 on PR #20: §13.14 says nothing about material the owner hands over.
- The reference's screenshots hold a real person's photo, name, licence number and phone number.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Allow owner-supplied material, nothing of it committed (chosen)** | The owner (and, through the owner, the clinic) can point at what they like; the same limits as public references keep the repo clean | One more case to describe in §13.14 |
| B. Public material only, as now | No change | The owner's own reference could not be used, though the clinic asked for it |
| C. Allow it and commit its screenshots like our own | Easy to compare later | The repo is public; the screenshots hold another person's details and someone else's work |

## Decision
1. **Material the project owner supplies directly may be used as a design reference,** alongside public material: for example screenshots, files or a site they show us. (Material from the clinic reaches us through the owner, so the owner decides whether to pass it on.)
2. **Same limits as any reference:** patterns only, never its text, photos, colours or logo (§13.13).
3. **Nothing of it goes into the repository, nor into the git-ignored `design/<feature>/research/` folder:** no copies, screenshots or code. It stays where the owner keeps it. Comparison boards redraw it as a plain wireframe with no text, photos or personal details.
4. **Cited by description, not URL:** `research-comparison.md` says who supplied it, on what date, and what it is, in place of a URL.
5. Decisions 1–4 are binding through `SKILL.md` §13.14.

## Consequences
**Good:**
- The owner, and the clinic through the owner, can bring examples they like, and the designer can use them.
- `design/emc-style/` (PR #20) follows the rule as written.

**Bad:**
- Owner-supplied material cannot be checked later by someone without the owner's copy.

## Cost
₱0.

## Follow-ups / open questions
- None.

## Sources
- Project owner in chat, 2026-12-09: asked to check the reference site on their laptop, chose Option B, then "Yes, allow it" to using owner-supplied material.
- Architecture Guardian, PR #20, Stop Condition 4. ADR 0021. `SKILL.md` §13.13, §13.14. `design/emc-style/research-comparison.md`.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-09 | First version | Chief AI / project owner |
| 2026-12-09 | Guardian run: owner-supplied only (the clinic's material comes through the owner); stays with the owner, not in `research/`; no personal details on boards, also in §13.14 | Chief AI |
