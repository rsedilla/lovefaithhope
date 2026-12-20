# ADR 0053: Clients and Session history (recording, correcting, and what a family can book)

- **Status:** Accepted (project owner, 2026-12-19: "From the start time", "Clinic owner chooses", "Leave them booked"). Decisions 4 to 8 are the Chief AI's, from the spec; the owner may change them. The session number, the step after the assessment and the clinical wording stay `NEEDS SLP APPROVAL`; other wording `NEEDS CLINIC APPROVAL` (§14, §16.32).
- **Changes:** `SKILL.md` new §5.33, new §16.88, §7.4; PRD FR-30b, FR-34, FR-35. A Launch 2 migration and `db/data-model.md` (developer).
- **Date:** 2026-12-19
- **Deciders:** Project owner.

## Context
- The clinic's Clients and Session history pages were chosen on 2026-12-08 (`design/staff-dashboard/notes.md` O10, O15 to O17) and 2026-12-09 (Option B cards), and redrawn on 2026-12-19 (`design/clients-history/`).
- No rule said when attendance may be recorded, or what a correction does to a completed step.
- The draft booking rules (`clinical/booking-rules.md` §2) need a "this client may book it" record before a family books Speech Therapy or Parent Coaching. The table `lfh.client_eligibility` exists; no page or API writes it.

## Options considered
1. **When to record:** from the start time (chosen), or only after the session ends.
2. **After the assessment:** the clinic owner chooses what the family can book (chosen); the site opens every service by itself; or the clinic makes every booking.
3. **Correcting to "Didn't attend" with later sessions booked:** allow it and leave them booked (chosen), or refuse until they are cancelled.

## Decision
1. Attendance can be recorded from the session's start time, never before. "To record" lists a session once it has ended. The database refuses an earlier record.
2. After the Initial Assessment is recorded as attended, the clinic owner chooses on the client's page which services the family can book. The site reminds her and opens nothing by itself. Ending a permission keeps its row and any booked session.
3. A wrong record can be corrected. When an Initial Assessment or AAC Screening is corrected to "Didn't attend", it no longer counts as done. The page first lists the later booked sessions; they stay booked, and the clinic cancels any that shouldn't go ahead.
4. A correction can be made at any time, however old, until the clinic decides (question 83). The change log keeps the old record. No email is sent for a record or a correction.
5. The undo keeps the old "step done" row (§4.20), leaves a step marked by hand alone, and doesn't apply while another attended session supports the step.
6. Correcting an AAC Screening corrects its request too: from done back to waiting, or from waiting to done (ADR 0052 follow-up). Closed and withdrawn requests don't move. When a done screening is corrected to "Didn't attend", the request stays done if another screening was attended; ends as withdrawn if the child has another open request or the parent's data was erased; goes to booked if a newer screening is already booked; otherwise it waits again.
7. A recorded session can't be moved or cancelled. It is corrected instead. Recording a session that still waits for the clinic's answer confirms the appointment: it took place. No confirmation or reminder is sent, and unsent notices for it are cancelled. A session that waits for payment can't be recorded (§5.23).
8. Attendance, session number, step and request are saved together or not at all. If the record changed meanwhile, the save is refused and the page shows the newer one.
9. Recording a session while it runs doesn't take "Join on Zoom" away. A family marked "Attended" or "Didn't attend" keeps the button until the session's end (project owner, 2026-12-19). The join window and every other condition of §7.4 stay, and no email carries a link for a recorded seat.

## Consequences
- **Good:** a missed session can be recorded before the next one starts; families can book their next service themselves; a recording mistake can be put right.
- **Bad / accepted:** if the clinic owner forgets to choose services, the family can't book online until she does (the reminder is there for that). A later session can stay booked with no completed assessment if she doesn't act on the list. A therapist sees only their own sessions (§4.2), so the session number suggested to them can be too low when another therapist also saw the client; they can change it, and the clinic owner sees every number. When a therapist corrects their own session, the page may show that the step still counts, or that a newer screening is booked, because of another therapist's session; it never says whose or when. Their list of later booked sessions holds only their own, and the page says so.

## Cost
₱0. No new service or library.

## Follow-ups / open questions
- `SKILL.md` §16.88 and `clinic-questions.md` items 83 to 85. Still open and shown on these pages: §16.46 (session numbers), §16.49 (notes), §16.58 (unpaid seats), §16.72 (inactive clients).
- No page adds a new family, although ADR 0046 has the clinic book new families first. It needs its own design and build.
- The older family search on the booking page (`GET /staff/booking/families?q=`) still puts the typed name in the address. The new client search uses a POST. Move the older one to the same way in the next change.

## Sources
- `design/clients-history/spec.md`; `clinical/booking-rules.md` §2; `db/data-model.md` §1.4, §1.6, §1.7.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-19 | First version | Chief AI / project owner |
| 2026-12-19 | Decision 9 (Join during a recorded session); details added to Decisions 6 and 7 and to the accepted limits, after the Guardian's run 1 | Project owner / Chief AI |
