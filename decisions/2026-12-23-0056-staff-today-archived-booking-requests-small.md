# ADR 0056: No "Today" page; "Booking requests" is a small page; "Emails not sent" stays planned

- **Status:** Accepted (project owner, 2026-12-23: "there's no staff, we need to archive this"; then "Keep Emails not sent"; then "Keep small page" for Booking requests). Decisions 4 to 6 are the Chief AI's, and the project owner may change them. Amendment 1 (project owner, same day): the page's design, Decisions 7 to 13; 14 and 15 are the Chief AI's.
- **Changes:** PRD FR-35 and its change history; `architecture/launch-2-build-plan.md` row 6; `architecture/api-contracts.md` (`GET /staff/today`). No rule in `SKILL.md` names the "Today" page. Amendment 1 adds `SKILL.md` §5.35 and §16.92 and `clinic-questions.md` items 98 to 100.
- **Date:** 2026-12-23
- **Deciders:** Project owner; Chief AI as marked.

## Context
- Launch 2 has one staff user, the clinic owner (ADR 0018). The staff menu still lists three pages that were never built: "Today", "Booking requests" and "Emails not sent". "Today" shows an empty placeholder; the other two open a "coming in a later update" page.
- The project owner asked to archive all three, because there are no other staff.
- A parent's booking for a service that needs no payment starts as waiting for the clinic (`SKILL.md` §5.16; open for the clinic, §16.24). The calendar shows it, but no page and no API route confirms it. "Booking requests" was the page planned for that.
- A bounced email is recorded, but no page lists it (`SKILL.md` §8.15). A family the clinic books with no account gets the Zoom link only by email (ADR 0046).

## Options considered
For "Booking requests":

| Option | Good | Bad |
|---|---|---|
| **A. A small page: the waiting bookings, with a count in the menu (chosen)** | She sees that something waits, as for payment proofs and child links | One more page to build |
| B. No page; confirm from the calendar | Least to build | A waiting booking is noticed only when she opens that day |
| C. No page; parent bookings confirm at once | Nothing to build | Settles §16.24, which is the clinic owner's choice |

For "Today": keep it as a page, or remove it (chosen): the calendar's day view shows the same day.

For "Emails not sent": archive it, or keep it planned (chosen): without it a bounced confirmation or Zoom-link email is lost with nobody told.

## Decision
1. **"Today" is not built.** It leaves the staff menu. The calendar's day view is the clinic owner's view of her day.
2. **"Booking requests" is a small page:** the bookings waiting for the clinic, with a count beside its name in the menu. From it she confirms a waiting booking.
3. **"Emails not sent" stays planned** as `SKILL.md` §8.15 describes it. It is built before real families rely on emailed Zoom links.
4. After sign-in, staff land on "My calendar". The staff logo and every "Back to Today" link go there too. (Chief AI)
5. The `GET /staff/today` route and the "Today" screen code are removed with the menu item, not left unused. (Chief AI)
6. Whether she can also decline a waiting booking from the page, and what the family is then told, is decided with the page's design, with the owner. Nothing is invented here. (Chief AI)

## Amendment 1 (2026-12-23): the page's design
The designer drew two options (`design/staff-dashboard/booking-requests/`). The project owner answered seven questions: "Option B"; "One tap"; "No reason"; "Yes, she decides"; "Yes, until the end"; "Keep two emails"; "Leave as Cancelled". This settles Decision 6.

7. **Option B.** Each row has Confirm and a "Can't confirm" link. The link opens a page of its own with Decline this booking, Move to another time and Keep it waiting. (Not chosen, option A: confirm only, declining through the calendar's Cancel, which tells the family "the clinic had to cancel this session" about a booking that was never confirmed.)
8. **Confirm is one tap,** with no confirm page. The family gets the confirmation email that already exists.
9. **Declining asks for no reason.** The booking is cancelled with the existing reason `clinic_declined`, the time is free again, and the family gets the existing email that the clinic could not confirm the booking.
10. **Nothing is cancelled by itself.** A booking nobody answered before its session ended moves to a second group, "Time has passed", where she records the session or cancels it.
11. **She may confirm until the session's end time.**
12. **A booking she moves keeps waiting.** The family gets the changed-time email, then the confirmation once she confirms. No booking rule changes.
13. **The parent portal shows a declined booking as "Cancelled",** as any cancelled booking.
14. A seat that needs payment is never listed or confirmed here; Payment proofs confirms it (`SKILL.md` §5.23, §5.25). The calendar's Cancel page does not gain "declined" as a reason. (Chief AI)
15. Confirm and decline each take the version of the booking she saw and an `Idempotency-Key`; a booking the family moved or cancelled meanwhile is refused and shown as it now is. (Chief AI)

## Amendment 2 (2026-12-23): where "Book for a family" starts

The only "Book for a family" button was on the "Today" page, so removing that page (Decision 5) left booking reachable only from a client's page and after adding a family. The project owner chose, from three options (a button on two pages, a menu item, leave it): a button.

16. **"Book for a family" is a button at the top of My calendar and at the top of Clients,** for coordinators and admins only, opening `/staff/book`. On My calendar it also shows for an office account that has no calendar of its own, so that page is not a dead end. The menu gains no item. The wording waits for the clinic like the rest of the page (`SKILL.md` §16.92).

## Consequences
- **Good:** one page fewer to build and to learn; no waiting booking can sit unseen; the menu stops offering pages that do not exist.
- **Bad / accepted:** no single page gathers the day's sessions and every queue. The counts in the menu do that job.
- **Tests owed (with the build):** through the API, only a coordinator or admin confirms a waiting booking (a parent and a therapist cannot, cases 9 and 10); a seat that needs payment is never confirmed this way (case 16); a retry with the same `Idempotency-Key` confirms once and queues one confirmation per recipient (case 12). In the browser: staff sign-in lands on "My calendar", and the menu has no "Today".

## Cost
No new service and no monthly cost.

## Follow-ups / open questions
- `SKILL.md` §16.92 (clinic questions 98 to 100): what a family should expect while a booking waits, whether an unanswered booking is ever reminded or cancelled, and the wording.
- `SKILL.md` §16.24 stays open for the clinic: if parent bookings confirm at once, the page lists nothing for those services.
- "Emails not sent": a later change.

## Sources
- Project owner, chat, 2026-12-23.
- `SKILL.md` §5.16, §5.23, §8.15, §16.24; ADR 0018, ADR 0023, ADR 0025, ADR 0046.
- `apps/web/src/components/account/AppShell.tsx` (the staff menu) and `apps/api/src/booking/booking.controller.ts` (no route confirms a waiting booking), read on 2026-12-23 at 45b6ae9.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-23 | First version | Chief AI |
| 2026-12-23 | Amendment 1: the page's design, Decisions 7 to 15 | Chief AI |
| 2026-12-23 | Amendment 2: "Book for a family" is a button on My calendar and Clients, Decision 16 | Chief AI |
