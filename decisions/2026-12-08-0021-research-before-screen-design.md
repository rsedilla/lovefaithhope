# ADR 0021: Every new screen or flow starts with research and a comparison with real products

- **Status:** Accepted (project owner, 2026-12-08: "Yes, make it a rule"). Decision 4 amended by ADR 0028 (2026-12-09).
- **Changes:** `SKILL.md` §13.14 (new); the designer's "How you work" step 2 and the Guardian's §13 checklist line cite it; the Chief AI's design briefs include the research step.
- **Date:** 2026-12-08
- **Deciders:** Project owner.

## Context
- The designer's instructions said to compare with real products only "when useful". The staff dashboard (`design/staff-dashboard/`) was designed without any comparison: its three home options were the designer's own proposals. The parent-facing screens had the Expressable research (`research/Expressable - what to apply.md`), but nothing covered a clinic owner's dashboard.
- On 2026-12-08 the owner asked how the dashboard compares with best practice and with related products found on the web, and asked for that research to come first.
- `SKILL.md` §13.13 already allows patterns from references but never their text, photos, colours or logo.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Research first for every new screen or flow, small changes exempt (chosen)** | Proposals rest on how real products solve the same job and on published guidance; the owner sees evidence, not only opinion | One extra designer step per feature (tokens and time) |
| B. Keep "when useful" | No extra cost | It was skipped for the staff dashboard, the screen the clinic owner uses most |
| C. Research for every change, however small | Nothing slips through | Wasteful for a wording fix or a photo swap |

## Decision
1. **Every new screen or flow, or a big change to one, starts with research** before the 2–3 proposals:
   - how real products that do the same job handle it (for this clinic: practice-management and booking software for therapists and small clinics, plus speech-therapy tools), using public pages, help centres, official screenshots and demo videos;
   - published best practice (for example Nielsen Norman Group, Material Design, Apple Human Interface Guidelines, GOV.UK), found by web search;
   - every source cited with its URL.
2. **The result is a file in the design folder:** `design/<feature>/research-comparison.md`. The proposals say which findings they use. Reference screenshots go in `design/<feature>/research/` where public material allows. **Amended 2026-12-09 (ADR 0028):** owner-supplied material never goes there; it stays with the owner.
3. **Exempt:** wording fixes, colour or spacing tweaks, swapping a photo, and other small changes to an approved screen.
4. **Limits:** **Amended 2026-12-09 (ADR 0028):** material the project owner supplies directly may also be used; it stays with the owner and nothing of it is committed.
   - patterns only, never other products' text, images, colours or logos (§13.13);
   - no sign-ups, trials, log-ins, form submissions or downloads for the research;
   - reference screenshots are git-ignored (`design/*/research/`): they stay on the working machine and are never committed, because the repository is public and they are other companies' material (as already done for `research/expressable/`); any person's details in them are cropped or blurred.
5. **The Guardian checks it:** a PR that adds a new screen or flow, or makes a big change to one, without its research file is a finding.
6. Decisions 1–5 are binding through `SKILL.md` §13.14.

## Consequences
**Good:**
- The owner chooses between proposals grounded in how other products do it.
- Patterns that clash with our rules (for example a Zoom link on a lock screen, group sessions) are spotted and named early.

**Bad:**
- Each new feature's design takes one more step and costs more tokens.
- Products behind a log-in can be compared only from public material; the report says what could not be checked.

## Cost
₱0 in money; about one extra designer task per feature in tokens.

## Follow-ups / open questions
- **Designer:** `design/staff-dashboard/research-comparison.md` is the first one (started 2026-12-08, before this rule; it follows it).
- Existing approved designs are not redone; the rule applies to new work and big changes.

## Sources
- Project owner in chat, 2026-12-08: asked whether comparing with best practice is part of UI/UX, asked for research "in other websites best practice and also the related to this app etc also in google", then "Yes, make it a rule".
- `SKILL.md` §13.13; `.claude/agents/ui-ux-content-designer.md` "How you work"; `design/staff-dashboard/notes.md`.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
| 2026-12-08 | Guardian run 1: every limit also in §13.14; screenshots git-ignored, people's details blurred | Chief AI |
| 2026-12-09 | Decision 4 "public material only" amended by ADR 0028: owner- or clinic-supplied material may also be used, nothing of it committed | Chief AI / project owner |
