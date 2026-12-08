# ADR 0024: The 16 px minimum covers body text only

- **Status:** Accepted (project owner, 2026-12-08)
- **Changes:** `SKILL.md` §13.4
- **Date:** 2026-12-08
- **Deciders:** Project owner

## Context
`SKILL.md` §13.4 says "body text at least 16 px" without saying what body text is. The Architecture Guardian raised this as a Stop Condition on the staff dashboard design (PR #16, run 3). Every design so far, on `main` and on that branch, uses 12.5–15.5 px for short labels and controls: status tags, times and AM/PM, approval flags, small buttons and heading sublines. WCAG 2.2 AA sets no minimum font size. It requires contrast (1.4.3), resize to 200% (1.4.4) and reflow (1.4.10).

## Options considered
| Option | Good | Bad |
|---|---|---|
| A. Body text only: sentences, paragraphs and secondary lines under a heading or row | Keeps tags, times and compact controls small; matches what is drawn today | Smaller labels rely on contrast, zoom and target size to stay readable |
| B. Everything, labels and controls too | Strictest reading size | Rows, tags and buttons grow on every screen; every mockup needs redrawing |

## Decision
**Option A.** The 16 px minimum applies to body text: sentences, paragraphs and secondary lines (for example, the service line under a session, a hint under an empty state). Short labels and control text (status tags, times and AM/PM, approval flags, small buttons, a heading's subline) may be smaller. They still meet the contrast pairs (§13.2), the 44 px tap target (§13.4), and 200% zoom and reflow (§13.1). The developer sets one smallest label size in the brand tokens rather than per screen.

## Consequences
**Good:** no screen needs redrawing; the Guardian checks one clear rule. The mockups' label sizes (12.5–15.5 px) are drafts: the build replaces them with the one smallest-label token from the developer's follow-up.
**Bad:** small labels must be checked for contrast and zoom; the token for the smallest label size is still to be set by the developer and checked by the Guardian.

## Cost
₱0.

## Follow-ups
- **Full-Stack Developer:** one brand token for the smallest label size, used everywhere instead of ad hoc sizes.
- **Architecture Guardian:** checks `SKILL.md` §13.4.

## Sources
- Project owner in chat, 2026-12-08: "Body text only".
- WCAG 2.2: 1.4.3 Contrast (Minimum), 1.4.4 Resize Text, 1.4.10 Reflow.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
| 2026-12-08 | Guardian run 4: mockup label sizes are drafts; Guardian checks `SKILL.md` §13.4 | Chief AI |
