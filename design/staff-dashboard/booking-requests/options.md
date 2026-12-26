# Booking requests (staff): options

**Date:** 2026-12-23. **Status:** options for the owner to pick; nothing is built. **Decision behind it:** ADR 0056 (no "Today" page; a small "Booking requests" page; decline decided with this design).
**Rules cited, not copied:** `SKILL.md` §4.23, §5.15, §5.16, §5.18, §5.23–5.25, §5.33, §7.4, §8.1, §8.9–8.10, §8.25, §11.5, §13.4–13.7, §13.10, §13.14, §16.24.
**Files:** `spec.md` (recommended option), `mockup.html`, `research-comparison.md`.
All new wording is `NEEDS CLINIC APPROVAL`. Every name and date in the mockup is made up.

## 1. Brief

**Who:** the clinic owner, today the only staff user (ADR 0018), on her phone between sessions.
**Problem:** a booking a parent makes in the portal starts as "Waiting for clinic" (§5.16; still open for the clinic, §16.24). Today no screen can confirm it. The parent waits, gets no Zoom link (§7.4), and the clinic owner has no list of what waits.
**Goal:** she sees at a glance that a booking waits, and answers it in a tap or two.
**Out of scope:** bookings that need payment (they are confirmed by approving the payment proof, §5.23–5.25, on the Payment proofs page); the "Emails not sent" page (still planned); any change to parent screens or to email wording.

### Assumptions (say if any is wrong)

1. The list holds every seat that is waiting for the clinic, needs no payment, and sits on an appointment that is not cancelled, whoever booked it. The developer must check what a staff-made booking without payment starts as; if it starts confirmed, only parent bookings will ever appear.
2. One client per appointment (§5.30), so one row is one booking. If a shared session ever has a waiting seat, each waiting seat is its own row and never shows the other family.
3. Only an office account (coordinator or admin) can confirm or decline (ADR 0056: API cases 9 and 10). A therapist-only account does not see the menu item. The clinic owner's account is admin plus therapist (§4.23), so she sees it.
4. The confirmation email is the existing one (booking-emails E40–E46). Declining uses the existing cancel reason `clinic_declined` and the existing email (E60, E61, E63, E67). No new email text is written.
5. A parent can still move or cancel a waiting booking (§5.15), so the screen must cope with a booking that changed while she looked at it.
6. Nothing is cancelled or confirmed by the system on its own. A booking nobody answered stays in the list until a person deals with it.

## 2. Staff menu after ADR 0056

"Today" is removed. Staff land on **My calendar** after sign-in; the logo and every "Back to Today" link go there and read "Back to my calendar".

1. My calendar
2. **Booking requests** (count)
3. AAC screening (count)
4. Payment proofs (count)
5. Child links (count)
6. Emails not sent (still planned; unchanged)
7. Clients
8. Session history
9. Availability

Then, below the line: Sign-in settings, Sign out.

**Why second.** It is the only queue with a clock on it: a session time is coming. So it leads the queues, directly under the calendar. A therapist-only account does not get items 2, 3 and 5.

**The count** is every booking still waiting, including those whose time has passed, so nothing is forgotten. No count is drawn at zero. Screen readers hear "4 waiting", as on the other items.

## 3. What both options share

**The list.** Soonest session first. Each row shows, in this order: day and time range (largest text), how far away it is ("Today", "In 2 days"), the child's short name, "Parent: {short name}", service and mode (camera icon for online, pin for face-to-face, always with the word), and "Booked {date}". No health detail, no phone, no email.

**Confirm.** The parent gets the existing confirmation email, once, and the Zoom link rules of §7 apply from then on.

**Time has passed.** A booking is moved to a second group, "Time has passed", once its session has **ended**. Until the end, Confirm still works, so a late answer still lets the family join. In the passed group the two actions are "Record it" (Session history; recording attendance confirms it and sends no confirmation email, §5.33) and "Cancel it" (the calendar's Cancel; the family gets the cancellation email, §8.1).

**Changed meanwhile.** Every answer carries the version of the booking she was looking at. If the family moved it, nothing is confirmed or declined; the row shows the new time and asks again. If it was cancelled or already answered, the screen says so and changes nothing.

**Payment.** A note under the list says bookings that need payment are not here and links to Payment proofs.

**States (both options):** list with rows; loading; empty; list did not load; not for this account; confirming; confirmed (email on its way); confirmed (no email goes out); not sure it was confirmed; family moved it meanwhile; cancelled meanwhile; already confirmed; waits for payment; session already over; still working on it; could not confirm (other); signed out.

## 4. Option A: confirm only

The row has **Confirm** and a link **Open in my calendar**. To turn a booking down she opens it in the calendar and uses the Cancel that is already built, picking one of its three reasons ("The family asked", "I'm not available", "Other"). The family gets the existing cancellation email ("the clinic had to cancel this session").

| For | Against |
|---|---|
| Smallest build: one list, one action, no new cancel path. | Turning a booking down takes four or more taps and leaves the page. |
| Nothing new for the clinic to approve beyond the list wording. | None of the three reasons is true for "I never accepted this"; she has to pick "Other". |
| | The email says a session was cancelled. The family may think a confirmed session was taken away, when it was never confirmed. |
| | The reason `clinic_declined` and its email (E63) already exist and stay unused. |

## 5. Option B (recommended): confirm, plus a small "Can't confirm" page

The row has **Confirm** and a link **Can't confirm**. The link opens a page of its own:

- **What declining does:** the booking is cancelled and the time is free; the parent gets an email that the clinic could not confirm it, with no reason; the parent can book another time.
- **Would another time work?** A box that explains Move.
- **Decline this booking** (main button), **Move to another time** (second button; the Move page already built), **Keep it waiting** (link back).

No reason is asked. The stored reason is always `clinic_declined`. The family's portal shows the booking as cancelled, as it does today.

Extra states: decline page loading; declining; declined (banner on the list); not sure it was declined; family moved it meanwhile; already confirmed (cancel it from the calendar instead); already cancelled.

| For | Against |
|---|---|
| Two taps to decline, without leaving the queue. | One more small page and one more API action to build and test. |
| The family reads the truthful line: the clinic could not confirm the booking. | The decline wording (E63) needs clinic approval before it ships. |
| Uses a reason and an email that already exist; no new email text. | |
| Move is offered at the moment she is about to say no, which often is the better answer. | |
| Option A is a strict part of B, so nothing in B blocks falling back. | |

## 6. Recommendation

**Option B.** The cost over A is one small page. The gain is that the family is told the right thing, and that the clinic owner can clear the queue from one place on her phone.

**Within either option: Confirm is one tap, with no "are you sure" page.** Confirming is the common, wanted action, and it can be undone (Cancel in the calendar). To make a mis-tap visible, the row is replaced in place by a result box that names the child and the parent and links to that day in the calendar. Decline is the action with a page before it, because it cancels and emails.

## 7. Questions for the owner

| # | Question | Recommended answer |
|---|---|---|
| 1 | Option A (confirm only) or Option B (confirm plus a "Can't confirm" page)? | **B.** |
| 2 | Is Confirm one tap, or does it open a confirm page first? | **One tap.** The result box and the calendar link cover a mis-tap. |
| 3 | When declining, should she pick a reason? | **No.** The email gives no reason either way, and a picker adds a step with nothing to gain. |
| 4 | A booking nobody answered before its time: is it right that nothing happens by itself and it moves to "Time has passed" with "Record it" and "Cancel it"? | **Yes.** An automatic cancel is a clinic policy that nobody has decided. |
| 5 | May she still confirm after the session has started, up to its end? | **Yes.** A late confirm still opens the way for the family to join. |
| 6 | After "Move to another time" the booking still waits, so the family gets a changed-time email now and a confirmation later. Keep that, or should a clinic move of a waiting booking also confirm it? | **Keep it for now.** Changing it changes a booking rule (§5); raise it as its own decision if the two emails annoy families. |
| 7 | Should the parent portal say more than "This session was cancelled" for a declined booking? | **Not now.** The email already says it. A portal line can follow once the clinic approves the E63 wording. |

## 8. Questions for the clinic or counsel (not the owner's to settle)

1. `SKILL.md` §16.24 itself: must the clinic confirm every parent booking, or may some be confirmed at once? This page exists only while the answer is "the clinic confirms".
2. Approval of all wording on this page and of the decline email line E63.
3. What a family should expect while a booking waits: how soon the clinic answers, and whether a booking that is never answered is ever cancelled or reminded by the system.
4. Whether declining needs any policy wording for families (for example in the booking terms).
