# ADR 0032: Every session is 60 minutes

- **Status:** Accepted (project owner for the clinic owner, 2026-12-10: "yes all 1 hour"). The clinic owner still signs the booking rules as a whole (`SKILL.md` §16.22); whether her signature is the licensed-SLP sign-off of §14.1 depends on §16.57, which is still open.
- **Changes:** `clinical/booking-rules.md` (F2, table 1B, S2, S12, S13); `SKILL.md` §5.10, §5.30, §16.31, §16.46 (pointers and the open-point lists only: the value itself lives in the booking rules, §5A); `SKILL.md` §16.22 (question range); `db/data-model.md` C16; the PRD's "One patient per session" note; `clinic-questions.md` Q12 and Q40.
- **Date:** 2026-12-10
- **Deciders:** Clinic owner, through the project owner.

## Context
- On 2026-12-04 the clinic owner said "sessions are 1 hour each". She said it about sessions in general, so the booking rules kept two questions open: does it cover every booking type, online and face-to-face (S12, S2), and does the Initial Assessment itself last 1 hour (S13)?
- Launch 2 Increment 3 (booking) needs the length of each booking type. Until now it would have been built on sample values.
- On 2026-12-10 the Chief AI asked the project owner: "Is 1 hour confirmed by [the clinic owner] for every session type, the Initial Assessment included?" (the square brackets replace her first name, which is not written into decision records: `SKILL.md` §1.3; the §14.18 exception covers only her public page content). The answer: "yes all 1 hour".

## Decision
1. Every booking type is 60 minutes, the Initial Assessment and the AAC Screening included, online and face-to-face alike. The question named "every session type"; it did not name the two modes separately, and "all" is read as covering both. If the clinic owner wants a different length online, she says so when she signs the booking rules.
2. The value is recorded in `clinical/booking-rules.md` as a fact from the clinic. It keeps its `NEEDS SLP APPROVAL` tag there until she signs the rules, as the 24 sessions do; the tag now means "confirm we recorded it correctly".
3. A length in the Play Group and Dyad rows does not mean they are offered (`SKILL.md` §5.30).

## Not decided
- Whether the Initial Assessment is one of the 24 sessions or comes before them (S13, second half; `SKILL.md` §16.46).
- Buffers between sessions (`SKILL.md` §16.30), booking windows, cancellation cut-offs, the 24-session program.

## Consequences
- **Good:** booking can be built on the real length; one question fewer for the clinic owner.
- **Bad:** the answer came through the project owner in chat, not in writing from the clinic owner. Her sign-off of the booking rules is the check.
- No schema change: the data model already holds a length per booking type and mode.

## Cost
₱0. No change to the monthly estimate.

## Follow-ups
- Designer: `design/staff-dashboard/notes.md` and `mockup.html` still cite `SKILL.md` §16.31 and §16.46 for session length on their sample flags. Harmless while the times are flagged samples; to be updated at the next design refresh.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | First version | Chief AI / project owner |
| 2026-12-10 | Guardian run 1: her first name out of the quote; her signature tied to §16.57; Cost and Follow-ups added; no value copied into `SKILL.md` | Chief AI |
