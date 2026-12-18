# Design brief: AAC screening requests

**Status:** the owner picked option A on 2026-12-18 (ADR 0052). The spec is `spec.md`; the final mockup is `option-a/mockup.html`. Options B and C are kept as history.
**Rules:** PRD FR-29, FR-35, J9; `SKILL.md` §3.20–3.23, §4, §5.8, §5.21, §5.23, §5.31, §13, §14, §16.29, §16.32, §16.35, §16.45, §16.55, §16.86; `clinical/booking-rules.md` §1 (AAC rows) and §5; `db/data-model.md` §1.7; ADR 0023, ADR 0051. This file adds no rule.

## 1. Context
A family that thinks AAC may help sends a short screening request. The clinic (the clinic owner, alone, in Launch 2, §4.23) reads it, then books a screening appointment or closes the request with a reason. AAC Intervention can be booked only after a screening is completed (BR §5). The staff menu already has an "AAC screening" item and screens 15 to 17 from the staff-dashboard options; the parent side has nothing yet except the line on the Book page: "Asking about AAC? Send an AAC screening request instead."

## 2. Who we design for
- **Parent of a child who speaks little or not at all.** Often anxious, on a mid-range Android phone on mobile data. Needs to know the screening is not a test, and what happens after sending.
- **Grandparent or yaya** using the parent's account: short words, large targets.
- **Adult, or a family member of an adult** (after a stroke, for example). Until §16.35 and §16.45 are decided, adults have no portal record (ADR 0051 Decision 8), so they are routed to the clinic.
- **The clinic owner** on a laptop between sessions: reads the answers, calls the family, books.

## 3. Design goals
- Sending a request takes under two minutes: about five short questions, nothing diagnostic (BR §5).
- The parent always knows where the request is and what happens next, without calling.
- The safety lines are seen before the form, never hidden behind a tap (BR §5).
- No colour says good or bad; status is an icon plus a word (§13.5, §13.6).

## 4. Platform
Parent: phone first (360–430 px), the portal's laptop layout second. Clinic: laptop first (1366 px), phone usable.

## 5. Brand and parts reused
Tokens, fonts and components from `design/my-children/mockup.html` (cards, chips, boxes, buttons, error summary) and `design/staff-dashboard/mockup.html` (staff shell, screens 15 to 17). No new colours.

## 6. Screens and states
Parent: entry point, request form (with errors, sending, not sure it was sent, offline), sent, waiting, withdraw (confirm and done), the screening offered or booked (per option), payment if the clinic sets it, done, closed. Loading and could-not-load on the list.
Clinic: list (with empty, loading, error), one request, book or offer, close with a reason, closed.

## 7. Accessibility
WCAG 2.2 AA; targets at least 44 px; body text 16 px; labels on every field; errors above their field and in a summary; focus moves to the title, the summary or the message (§13.1–13.7).

## 8. Out of scope
The AAC learn page's own text (Learning Center, §14.17); the screening session itself and any result (none is stored, §5.21); AAC Intervention booking; a portal record for adults (§16.35, §16.45); clinical intake forms (§16.53).

## 9. Assumptions (the owner can change any of them)
1. **Requests in the portal are for children only**, a child on My children: linked, or added and still waiting. An adult, or a parent asking for themself, is sent to the clinic (message, call, or the public request form with "AAC" chosen) and the clinic books for them (FR-30, ADR 0046). Reason: the request needs a client record, and the portal makes one only for a child under 18 (ADR 0051 Decision 8; §16.45).
2. **Contact details are not asked again.** The request uses the account's name, email and phone (DM 1.7: "contact details come from guardian/account, not repeated"). BR §5 also lists "preferred contact"; the data model has no column for it, so it is left out here and listed as a decision (O5).
3. **Age group is worked out from the birth date**, not asked, because the child is already on My children. Where "teen" starts is a question for the SLP.
4. **The AAC Screening needs no payment by default** (§5.23: default on for the Initial Assessment only, until S19). Each option shows the payment state too, marked `OPEN S19`.
5. **One staff account** (§4.23). There is no separate therapist screen: the therapist sees the answers on the screening appointment, which the data model already allows (DM 4.5 row `aac_screening_request`, therapist: own screening appointment).
6. **Wording is a draft.** Clinical lines are `NEEDS SLP APPROVAL`; other lines `NEEDS CLINIC APPROVAL` (§14.1, §16.32).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-18 | First version, for the options | UI/UX & Content Designer |
