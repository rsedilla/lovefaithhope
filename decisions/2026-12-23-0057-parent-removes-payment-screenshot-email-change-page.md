# ADR 0057: A parent removes their own waiting payment screenshot; the email-change page is honest about codes

- **Status:** Accepted (project owner, 2026-12-23: "Page of its own"; "No email"; "Yes, any time"; "Add the link"; "Use fuller wording"; "Keep Appointments"). Decisions 4, 5, 8 and 10 are the Chief AI's, and the project owner may change them. Whether a removed screenshot counts toward the 3, what happens to its picture, and the wording stay open (§16.59, §16.68, new §16.91).
- **Changes:** `SKILL.md` §3.17, §5.29, new §16.91; `clinic-questions.md` items 96 and 97. No new table or column is expected; the developer confirms with the build.
- **Date:** 2026-12-23
- **Deciders:** Project owner; Chief AI as marked.

## Context
- `SKILL.md` §5.29 already lets a parent withdraw an unapproved payment proof by status, and the database allows it. No page and no parent API route does it, so a parent who sent the wrong picture must message the clinic.
- The email-change pages (ADR 0055 Decision 15) were built without a drawing. The designer's review of 2026-12-23 (`design/account-details-and-links/email-change-review.md`) found nine faults. Two needed the owner: the page says "We sent a code" when the API, on purpose, sent none (the new address already has an account, or the hourly limit of §3.18 is reached); and a phone that reloads the tab loses the code step.
- The parent menu says "Appointments"; ten sentences on the parent pages say "My appointments".

## Options considered
| Question | Chosen | Not chosen |
|---|---|---|
| Where the parent confirms a removal | A page of its own, as for cancelling a booking and withdrawing a child request | A confirm inside the payment box: easier to tap by mistake, a new pattern |
| Telling the clinic | No email; Payment proofs shows the booking back under "Waiting for payment", marked as removed by the family | An email each time: one more email that needs no action |
| How late | Any time while the screenshot waits for the clinic's check | A cut-off before the session: needs a number from the clinic and protects nothing, since an unchecked screenshot confirms no booking |
| A lost code step | An "I already have a code" link | Start again: a second code, counted toward the hourly limit |
| No code arrives | A help line that says an address another account already uses can't get a code | Only "check spam and spelling": reveals nothing, and leaves that parent guessing |
| The page's name | The menu stays "Appointments"; the sentences change | Renaming the menu item to "My appointments" |

## Decision
1. **A parent removes their own payment screenshot on a confirm page of its own**, reached from a link on the appointment while the clinic has not checked it.
2. **The clinic gets no email** when a family removes one. Payment proofs shows the booking under "Waiting for payment" with a note that the family removed a screenshot.
3. **Any time while it waits for the clinic's check.** Once it is approved or not accepted, it can't be removed.
4. A screenshot the clinic added for the family (ADR 0047) has no remove link for the parent and can't be removed by them through the API. (Chief AI, from ADR 0047 Decision 2)
5. A removed screenshot counts toward the 3 per seat, as the database does today, until the clinic answers §16.68. The parent is told before removing. (Chief AI: the default already in §16.68)
6. **The email-change page gets an "I already have a code" link**, which opens the code step with no address shown.
7. **When no email arrives, the page says why it may be:** spam, spelling, or an address another account already uses. It never says whether the address just typed is one.
8. No text on the page says that a code was sent or is on its way, because sometimes none is. (Chief AI)
9. **The parent menu keeps "Appointments".** Sentences that say "My appointments" change to match.
10. The designer's other findings on the email-change pages and the six parent-booking leftovers (`design/parent-booking/leftovers.md`) are built as written; none changes a rule. (Chief AI)

## Consequences
- **Good:** a parent fixes a wrong picture alone, in a minute; the clinic never reviews a picture the family already took back; a parent whose address can't get a code is told what to try.
- **Bad / accepted:** the help line states a general rule about accounts. It reveals nothing about one address, because a person who does not hold that inbox cannot see whether a code arrived.
- **Not changed:** the picture of a removed screenshot is kept and shown to the clinic as today, until the clinic and counsel answer §16.91.
- **Tests owed:** through the API: Parent A cannot remove Parent B's screenshot, and the answer looks like "not found" (case 15); a parent cannot remove an approved or a not-accepted screenshot (case 16), nor one the clinic added (case 15); a retry with the same `Idempotency-Key` removes once; a therapist cannot remove any. Directly against the database: the same refusals. In the browser: the email-change page shows no "sent" wording when the API sent nothing, and the code step opens from the link.

## Cost
No new service and no monthly cost.

## Follow-ups / open questions
- §16.68 (clinic question 57): does a removed screenshot count toward the 3?
- §16.91 (clinic question 96): what happens to the picture of a removed screenshot.
- Wording: clinic question 97.

## Sources
- Project owner, chat, 2026-12-23.
- `design/parent-booking/withdraw-proof.md`, `design/account-details-and-links/email-change-review.md`, `design/parent-booking/leftovers.md` (designer, 2026-12-23).
- `SKILL.md` §3.17, §3.18, §5.24 to §5.29; ADR 0011, ADR 0047, ADR 0055.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-23 | First version | Chief AI |
