# ADR 0030: The clinic owner's own public content may be in the repository

- **Status:** Accepted (project owner, 2026-12-10: "Yes, publish").
- **Changes:** `SKILL.md` new §14.18; §1.3 gets a pointer to it; new Stop Condition §16.74.
- **Date:** 2026-12-10
- **Deciders:** Project owner. The clinic owner confirms (follow-up below).

## Context
- On 2026-12-10 the clinic owner sent, through the project owner, her Vision and Mission, her "About me", and her own photo, for use on the website.
- Public page content lives in the repository and is published by a rebuild (`SKILL.md` §2.5, §14.4). The repository is public.
- §1.3 says previews, tests, seeds and mockups use synthetic data only, "never real families or staff". A test that checks the published page must compare it with her real words, and the page shows her first name and photo.
- The Architecture Guardian (2026-12-10, finding 1 on `feat/clinic-content`) asked for a decision record: the owner's go-ahead was only in chat and `STATUS.md`.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Her own public content goes in the repo, with a narrow rule (chosen)** | The site can show the real clinic; one clear exception; everything else stays synthetic | Her photo, first name and text are in a public Git history for good |
| B. Keep it out of the repo; load it from the server at build time | Nothing of hers in Git | A new build input and secret store for public text; against §2.5 and §14.4; more to run |
| C. Make the repository private | Her content is not public before launch | The owner chose a public repo; the content is on the public site after launch anyway |

## Decision
1. **Content the clinic owner supplies for a public page, about herself or the clinic, may be kept in the repository and shown on the site:** her Vision and Mission, her story, her first name and her own photo. It still follows §14.1–14.3 and §14.17: it stays flagged until she signs it off, and no title or PRC licence number is shown until the clinic confirms it.
2. **Her text is placed as she wrote it.** Only plain typos are fixed, and each fix is listed for her (`clinic-questions.md`). Anything else is hers to reword.
3. **Tests may assert that published content.** A test that checks the public page may hold or import her words, first name and photo path. Every other test, seed, preview and mockup stays synthetic (§1.3).
4. **This covers the clinic owner only, and only what she supplied for publication.** It does not cover other staff (§14.3), any family, child, testimonial or session photo (§14.6, §14.12, §16.51), fees (§14.5) or anything from the private project notes.
5. **Git history is permanent.** Removing a page later does not remove her photo or words from the public history. She is told this (follow-up).

## Consequences
**Good:**
- Vision and mission and Our story show the clinic owner's real words and face.
- The exception to §1.3 is written down and narrow.

**Bad:**
- Her photo, first name and text stay in the public history even if she later changes her mind.
- Her agreement so far is that she sent the material for the website; the project owner decided on that basis. Her own confirmation that it may sit in a public repository is still to come.

## Cost
₱0.

## Follow-ups / open questions
- The project owner asks the clinic owner to confirm in writing that her photo, first name and text may be published on the site and kept in the public repository, and tells her the history is permanent (`clinic-questions.md` Q60; `SKILL.md` §16.74: production is not released with her content until she confirms). If she says no before the production release, the pages go back to placeholders and the owner decides what to do about the history.
- Her PRC licence number and her check of the ADR 0010 summary (§16.57).

## Sources
- Project owner in chat, 2026-12-10: passed on her text and photo; "Yes, publish"; "1, fix two typos".
- Architecture Guardian review of `feat/clinic-content`, 2026-12-10, finding 1.
- `SKILL.md` §1.3, §2.5, §14.1–14.4, §14.17. ADR 0010.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | First version | Chief AI / project owner |
| 2026-12-10 | Guardian run 2: her confirmation is Stop Condition §16.74 and gates production | Chief AI |
