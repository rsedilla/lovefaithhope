# ADR 0012: Clinic owner's payment answers (Dyad, online only, unpaid seats)

- **Status:** Decisions 1 and 2 accepted (clinic owner, 2026-12-04, relayed by the project owner). **Decision 4 is proposed by the Chief AI and waits for the project owner's approval (§16.63).** **Decision 3 is a proposed reading that waits for the clinic owner's confirmation** (`SKILL.md` §16.58, clinic Q41); until then nothing is cancelled automatically. Decides `SKILL.md` §16.62 and the Dyad part of §16.61. Supersedes ADR 0011 Decision 4 (the payment override). Her confirmation of ADR 0010/0011 as a whole is still §16.57 / §16.60.
- **Date:** 2026-12-04
- **Deciders:** Clinic owner (the therapist who will own the business), in her own words, relayed in chat by the project owner. Chief AI turned the answers into rules and chose Decision 4.

## Context
ADR 0011 left these questions for the clinic. She answered three of them (in Taglish):
- "In a Dyad, does the session go ahead if one family hasn't paid? **Yes po.**"
- "If a family pays cash at the clinic, can staff confirm the booking without a screenshot? **Strictly online ang payment.**" Payment is only online: GCash or bank transfer, with a screenshot.
- About how long an unpaid booking may hold its slot: "**kapag di sila dumating sa sched nila automatic cancelled**" ("if they don't arrive at their schedule, automatically cancelled"). This can mean an unpaid booking is cancelled at its time, or it can be about families who don't show up. We ask her which (Q41).

Still open: how long screenshots are kept (§16.59), the program questions (§16.46), the AAC Screening (BR S19), and no-show handling (§16.22, Q16).

## Options considered
| Question | Options | Chosen | Why |
|---|---|---|---|
| Dyad with one family unpaid (§16.61) | The whole Dyad waits; **the session runs for the paid family** | **Runs for the paid family** | Her answer. Each seat is already confirmed on its own (§5.23), so one family's unpaid seat never holds back the other. |
| Payment override (§16.62) | Override with a reason under §5.17; **never overridable** | **Never overridable** | "Strictly online": with no cash path, a staff override would only be a way around the rule. Putting it on the §5.18 list lets the database enforce it. |
| How long an unpaid seat holds its slot (§16.58) | A set number of hours; until the start time, then cancelled automatically | **Proposed: until the start time** (waits for her) | Our reading of her answer. Not built as settled until she confirms. |
| How approval and confirmation relate | Approve, then a separate confirm step; **approving confirms the seat in the same transaction** | **Proposed: same transaction** (waits for the owner, §16.63) | Matches "approve it, then send the link". No paid seat is ever left `pending`, so a seat still `pending` always means unpaid or not yet approved, and an automatic job can tell that without reading the payment tables (§5.29). |

## Decision
1. **Dyad with an unpaid family.** The paid family's seat is confirmed and gets the Join link (§7.4). The unpaid family's seat stays `pending` and gets no link. The session goes ahead for the paid family.
   - A Dyad is still set up only with 2 children from 2 different families (§6.8, §5.18 unchanged). This decision is only about going ahead once it is set up.
   - Classes (Play Group) are not covered by her answer. Whether an unpaid seat counts toward a class minimum stays open (§16.61).
2. **Payment is online only.** Families pay by GCash or bank transfer and upload the screenshot (§5.24), also for face-to-face visits. There is no cash or pay-at-the-clinic path.
   - A seat that needs payment is confirmed only through an approved proof. This joins the never-overridable list (§5.18): no `override_rules` value, reason or role can confirm an unpaid seat, and the database trigger refuses it (§15.1).
   - A service that should be free is set per booking type with `requires_payment` off (§5.23). There is no per-seat waiver; adding one would need a new ADR.
3. **Unpaid seats at the start time (proposed, waits for her: §16.58, Q41).** If she confirms our reading: a seat still `pending` at the appointment's start time, on a booking type that needs payment, is cancelled automatically by a worker job. The family gets the usual change notice (§8.1).
   - The job reads the seat status, the booking type and the appointment's start time. It needs no grant on the payment tables (§5.29 unchanged), because approving confirms the seat (Decision 4).
   - A proof uploaded but not yet approved does not save the seat. The approval list shows the soonest appointment first, so the clinic can review in time.
   - Whether the family is reminded first is part of Q41.
   - **Until she confirms, nothing is cancelled automatically; staff cancel by hand.**
4. **Approving confirms the seat (proposed, waits for the project owner).** When a coordinator or admin approves a proof, that seat becomes `confirmed` in the same transaction, which sends the confirmation and makes the Join link available as §7.4 allows (§5.25). Rejecting leaves the seat `pending`.
   - If confirming the seat is refused in that transaction (for example the consent version is no longer current, §5.20, or a rules trigger refuses it), the whole transaction rolls back: the proof stays waiting and staff see why.
   - Until the owner approves this, approving and confirming stay two staff steps (ADR 0011 Decision 3), and Decision 3 above cannot be built without reading the payment tables.

What happens when a family who paid does not attend is not decided here. It stays with the no-show rules (§16.22, clinic Q16).

## Consequences
**Good:**
- A family who paid is never held back by another family.
- One rule with no exceptions: no unpaid seat is ever confirmed, and the database enforces it.
- One staff action (approve) instead of two.
- If Decision 3 is confirmed, unpaid seats free themselves without staff work.

**Bad:**
- An unpaid booking can block a therapist's slot until the start time, possibly for weeks. If that becomes a problem, the clinic can ask for a shorter hold (new ADR).
- A family who paid late but whose proof was not approved before the start would lose the seat (if Decision 3 is confirmed). Staff then re-book them.
- No way to waive payment for one family (for example a free make-up session) without a booking type with payment off.

## Cost
No money cost. One more scheduled worker job, if Decision 3 is confirmed.

## Follow-ups
- Full-Stack Developer, with the ADR 0011 data model work:
  - DM 3.5: payment proof added to the never-overridable list; the trigger refuses confirming an unpaid seat even with `override_rules`;
  - DM 3.2: "a Dyad is confirmed only with 2 clients" re-checked against per-seat confirmation;
  - if Decision 4 is approved: approving a proof confirms the seat in the same transaction, and a refused confirm rolls the approval back (with a test);
  - the approval list ordered by appointment start;
  - API case 16 (CLAUDE.md).
- Only after §16.58 is confirmed:
  - the worker job that cancels unpaid seats at the start time;
  - an `lfh_worker` UPDATE policy on `lfh.appointment_participant` limited to that change (today it has SELECT only, DM 4.5), and a path for it through the participant column guard (DM 3.6);
  - its change notice depends on who writes outbox rows (§16.12).
- Speech Therapist Advisor: `clinical/booking-rules.md` and `clinical/form-lists-draft.md` updated with these answers (S19: face-to-face answered, AAC Screening open).
- Clinic owner (`clinic-questions.md` Q41):
  - did "automatic cancelled" mean unpaid bookings or families who don't show up;
  - whether to remind the family before an unpaid seat is cancelled;
  - how long screenshots are kept (§16.59);
  - the program questions (§16.46).
- Testing: no code yet. When built:
  - an API test that a coordinator or admin cannot confirm an unpaid seat, even with `override_rules` and a reason;
  - a database test that the trigger refuses it;
  - if Decision 4 is approved: a test that approving a proof confirms only that seat, not the other family's in the Dyad;
  - if Decision 3 is confirmed: a test that the job cancels an unpaid seat at the start time and leaves the paid seat in the same Dyad confirmed.

## Sources
- Clinic owner's answers, relayed by the project owner in chat, 2026-12-04 (quotes above).
- `SKILL.md` §4.7, §5.17–5.18, §5.23–5.25, §5.29, §6.8, §7.4, §8.1, §15.1, §16.12, §16.22, §16.46, §16.57–16.62; ADR 0011; DM 3.2, 3.5, 3.6, 4.5.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-04 | First version | Clinic owner (answers) / Chief AI |
| 2026-12-04 | Guardian fixes: Decision 3 kept as a proposed reading until she confirms; new Decision 4 (approving confirms the seat); no-show left open; worker grant and DM follow-ups; "Supersedes" wording; no credential claim | Chief AI |
| 2026-12-04 | Guardian pass 2: Decision 4 marked proposed until the owner approves; refused-confirm rollback; Join link per §7.4 | Chief AI |
| 2026-12-04 | Guardian pass 3: §16.63 for Decision 4; auto-cancel tied to it; options and test marked conditional | Chief AI |
