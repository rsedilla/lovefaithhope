# ADR 0052: AAC screening requests in the portal (the clinic books the screening)

- **Status:** Accepted (project owner, 2026-12-18: "Pick Option A", and yes to O2 to O11 as recommended). Decisions 12 to 14 are the Chief AI's, found while writing the spec; the owner was told them and may change them. The form, the safety lines and every clinical value stay `NEEDS SLP APPROVAL`; other wording `NEEDS CLINIC APPROVAL` (§14, §16.32).
- **Changes:** `SKILL.md` new §5.32, new §16.87; PRD FR-29. A Launch 2 migration and `db/data-model.md` §1.7 (developer).
- **Date:** 2026-12-18
- **Deciders:** Project owner.

## Context
- FR-29 and journey J9: a family asks for an AAC screening, and a coordinator turns it into a screening appointment or closes it with a reason (ADR 0023, §5.31). The table `lfh.aac_screening_request` exists (DM 1.7), but there is no portal screen and no clinic screen.
- The designer drew three options (`design/aac-requests/options.md`). They share the form, the safety lines, the status on the child's card, withdraw and the closed message, and differ only in how the screening gets booked.

## Options considered
1. **A, the clinic books it (chosen).** The clinic contacts the family, then books from the request. Follows `clinical/booking-rules.md` §1A ("coordinator books") and DM 1.7; no new table.
2. **B, the clinic offers 2 or 3 times and the parent picks one.** A new table; offered times are not held.
3. **C, the clinic opens booking and the parent books.** Changes who may book an AAC Screening (BR §1A, SLP) and the data model.

## Decision
1. **O1** Option A: the office books the screening appointment from the request.
2. **O2** A request starts from the child's card on My children, the AAC line on the Book page, and the public "What is AAC" page (signed in: the portal form; signed out: the public request form with AAC chosen). No button on the portal home.
3. **O3** The portal form is for children only. For the parent or another adult, the form points to Messenger, a call or the public request form, and the clinic books for them, until §16.35 and §16.45 are decided.
4. **O4** A parent may ask for a screening for a child still waiting on My children; the §16.86 default stays.
5. **O5** No "preferred contact" question; the clinic uses the account's phone and email, and the parent may say more in the optional note.
6. **O6** Child or teen is worked out from the birth date, not asked (where "teen" starts: SLP, default 13).
7. **O7** One open request per child, enforced in the database.
8. **O8** A parent may withdraw only while the request waits, after a confirm page. Once booked, the parent cancels the appointment instead.
9. **O9** When a booked screening is cancelled, by the family or the clinic, the request goes back to waiting for the clinic.
10. **O10** "Closed" shows on the child's card for 30 days, using the same clinic setting as "Not approved" (ADR 0051 Decision 3).
11. **O11** Closed: a nameless "there is an update, sign in" email, with no child's name and no reason (§8.9, §8.10). Booked: the usual booking email. A clinic email for a new request follows §16.85.
12. A screening marked "did not attend" is treated like a cancel (O9): the request goes back to waiting, with a neutral line on the card. (Chief AI, from the spec; clinic question 79)
13. When a parent withdraws a child request that is still waiting, that child's open screening request is withdrawn too, and the confirm page says so. (Chief AI, from the spec)
14. The office books a screening only for a child whose link is confirmed; a request for a child still waiting stays waiting until the child request is answered. (Chief AI, from the spec)
15. Erasing a guardian's data withdraws that guardian's own waiting screening requests, with no email, so they leave the clinic's list and the child's other parent can ask. A booked one stays with its appointment; if that is later cancelled or missed, the request is withdrawn instead of waiting again (an exception to O9). (Chief AI, after Guardian run 1)

## Consequences
- **Good:** no new table and no booking rule change; the clinic speaks to each family before a screening; the family is never told a reason or a result (§5.21, §5.31).
- **Bad / accepted:** booking needs a call or message, so it can be slower than B or C. C remains a later upgrade if that becomes a problem.

## Cost
₱0. No new service or library.

## Follow-ups / open questions
- `SKILL.md` §16.87 and `clinic-questions.md` items 74 to 80 and 82; how long requests are kept: §16.27, item 81.
- When the attendance screen is built (spec AR-171): correcting "missed" to "attended", or the reverse, must also correct the request and the child's card.
- Before the clinic's new-request email is turned on (§16.85): decide whether requests need a daily limit, because sending and withdrawing can repeat.
- Designer: the full spec for Option A, fixing the mockup flaws named in `options.md` (a booked card shows the date twice; "Book for" must stay on a waiting card).
- Developer: a migration for the close reason (ADR 0023), one open request per child (a partial unique index), parent withdraw only from the waiting statuses, a cancelled appointment sending the request back to waiting while keeping its history, and the new email kind.

## Sources
- `design/aac-requests/options.md`, `design/aac-requests/research-comparison.md`; `clinical/booking-rules.md` section 5; `db/data-model.md` §1.7.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-18 | First version | Chief AI / project owner |
| 2026-12-18 | Decisions 12 to 14 from the spec (`design/aac-requests/spec.md` §11) | Chief AI |
| 2026-12-19 | Decision 15 and three follow-ups, after Guardian run 1. Decision 3 (children only) is unchanged; the build and the spec were corrected to follow it | Chief AI |
