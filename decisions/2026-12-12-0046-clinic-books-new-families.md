# ADR 0046: The clinic books a new family's first sessions; the family makes an account once committed

- **Status:** Accepted (2026-12-12): the project owner for Decisions 1–4, Decision 3 on behalf of the clinic owner (payment is the clinic's practice), who confirms it (`SKILL.md` §16.78); the Chief AI for how they are carried out, which the project owner may overrule. Amends ADR 0011 Decision 1 (who uploads) and settles ADR 0005's Zoom-link follow-up.
- **Changes:** `SKILL.md` §5.24, §7.4, §7.9, §7.12 (amendment 2), §8.10, §16.1, §16.39, §16.48, §16.78 (new); CLAUDE.md permission cases 3, 14, 15, 16; PRD J3a (new), J5, FR-30a, FR-37, the risk table and open questions; `architecture/launch-2-build-plan.md`; ADR 0005 and ADR 0011 status notes. **Owed by the build** (the developer owns `db/`): `db/data-model.md` 1.3 and the email note (the setting), 1.6a, 4.5 and 4.7 (who may insert a `payment_proof` and who may view it), the migration 0004 comment on `email_includes_meeting_link`, and a migration for the staff insert path (§12). **Owed by the designer:** P7 marked decided in `design/parent-booking/spec.md`. Builds on ADR 0011, ADR 0027 (invite-only sign-up) and FR-30 (staff book for a family).
- **Date:** 2026-12-12
- **Deciders:** Project owner (Decisions 1–4). Chief AI (how they are carried out).

## Context
- A comment from the clinic, relayed by the project owner on 2026-12-12: families set up an account once they are committed to a treatment plan. A family still deciding should not have to make an account first. The project owner added: "it can be both".
- Built already (Increment 3, PR #28): staff book, move and cancel for a family with no account, record a phone consent for an online session (§7.13), and give an invite code (ADR 0027). The outbox can address a family record with no account.
- Not built: sending booking emails (Increment 7; today only code emails are sent, ADR 0038). The Zoom link in email is behind `clinic_setting.email_includes_meeting_link`, default off (§7.9, §16.1). A payment proof can only be uploaded by the signed-in client (§5.24), so a family with no account could never confirm a paid seat, such as the Initial Assessment (§5.23).
- The designer and the Full-Stack Developer were asked (read-only) on 2026-12-12. Both advised against a public booking page with no account: fake bookings could fill free times, a child's details would be stored from an unchecked email, the Zoom link would go to an unchecked address, and it reverses ADR 0027.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. The clinic books a new family's first sessions; families with an account book themselves (chosen)** | Reuses what is built. A person answers a first-timer. Keeps ADR 0027 and §1. | The family waits for the clinic's reply. Needs booking emails, the Zoom link in email and staff-uploaded proofs. |
| B. A public page to pick a free time with no account, held for the clinic to confirm | Feels fast. | Spam picks; unchecked emails; free times public; brings back a hold the owner ruled out (2026-12-10); new public write routes and permission cases. |
| C. Keep account first | Nothing new. | The most friction when a family is least sure; not what the clinic asked. |

## Decision
1. **Two paths.** A new family sends the request form (`/request`) or a message, and the clinic books for them (FR-30); they need no account. Once the family is committed, the clinic gives them an invite code (§3.20) and from then on they may book, move and cancel themselves in the portal (`design/parent-booking/`, S1–S6). There is no booking without an account on the public site. The public site's main action stays the request; "Book a session" is a portal word. This settles §16.48: free times are seen only after signing in (spec P7).
2. **The Zoom link goes in the email body** (§16.1 decided; §7.9 setting on). Only the confirmation, reminder and changed-time emails of a confirmed seat of an online, confirmed appointment carry the link (the changed-time email added by the amendment of 2026-12-12 below), in the body only, fetched at send time by the worker and never stored (§7.8, §7.10); no other email kind, and never for a pending seat or a face-to-face or cancelled appointment. The portal's Join button stays for families with an account (§7.4), and the "Open in portal" button is left out of emails to a family with no account (§8.10). Zoom's waiting room and passcode stay on (§7.15), because a forwarded email shares the link. **Before a real link is emailed:** Brevo's click tracking is confirmed off, or the project owner accepts that Brevo wraps the link (§16.39); and Brevo now holds the link in message content, which goes into the processor record and agreement (§10.16, §16.36). The build turns the setting on by a reviewed migration (§12) or a named one-time setup step (§4.7, ADR 0033), as the developer proposes.
3. **Staff upload a proof for a family.** A coordinator or admin may upload the GCash or bank-transfer screenshot that any family sends by message or email (usually a family with no account), to that family's seat, with the same checks as §5.24 (type by first bytes, size, count, removing personal-data blocks, `Idempotency-Key`), and then approve it as §5.25 says, as a separate step: an upload never confirms a seat by itself. The upload records which staff user made it. A therapist never uploads. Every other payment rule stays (§5.23: no cash, no override).
4. **Build order:** (a) send booking emails: confirmation, change, cancel and reminder, with the link as Decision 2 says (the email part of Increment 7, brought forward); (b) staff upload and approve proofs (the payment part of Increment 4, with Decision 3); (c) the parent booking screens S1–S6.

**Chief AI, how this is carried out:** Decision 3 changes who may write a `payment_proof` row; the developer designs the change (a migration if the database rule needs it, §12) and the API permission cases 3, 14, 15 and 16 change in this same change (CLAUDE.md). The wording of the new-family emails, the `/request` confirmation line and the invite message is drafted by the designer and stays `NEEDS CLINIC APPROVAL` until approved (§14.1).

## Consequences
- **Good:** the clinic can run real first bookings as soon as (a) and (b) are built; both paths share them.
- **Bad:** a forwarded email shares the Zoom link; the waiting room is the safeguard. The clinic does a little more work per new family.
- **Accepted risk:** with one staff account (§4.23), the same person may upload and approve a proof. ADR 0011 rejected staff simply ticking "paid"; here a screenshot is still stored and the approval is still a separate, logged step (§5.25, §10.5), and cases 15 and 16 test that an upload alone never confirms a seat.
- **Before production:** the clinic owner confirms Decision 3 (§16.78); the build may go ahead before that, as with ADR 0011 (§16.60).
- **Open, unchanged:** spec P4 (Move and Cancel links in emails; default none), §16.58 (unpaid seats at the start time), §16.24 (bookings that need no payment). The project owner did not answer P4 when asked on 2026-12-12; the default stays.
- **Tests owed:** with each build, as cases 3, 14, 15 and 16 now say: the email link only in a confirmation, reminder or changed-time email for a confirmed online seat, never for a pending seat, never in subject, preview, logs or payload, also tested against `lfh.meeting_link_for_notification()`; staff upload by coordinator or admin only, never by a therapist, never by a parent to another family's seat; an upload alone never confirms a seat, also directly against the database.

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-12 | First version | Chief AI, on the project owner's decisions |
| 2026-12-12 | Amendment (project owner): the changed-time email of a confirmed online seat also carries the link. Without it, a session moved after its reminder was due leaves a family with no account without any link (gap O1 in `design/booking-emails/spec.md`) | Chief AI, on the project owner's decision |
| 2026-12-12 | Amendment 2 (project owner): when an appointment moves to another therapist, its override link is deleted, as for a change to face-to-face, so the changed-time email never carries the old therapist's link (`SKILL.md` §7.12; found by the Guardian on `feat/booking-emails`) | Chief AI, on the project owner's decision |
| 2026-12-12 | Guardian run 1: permission cases changed; clinic owner confirms Decision 3 (§16.78); email link limits, no portal button for a family with no account, Brevo tracking and processor conditions; owed data-model and migration work listed; accepted risk of one person uploading and approving | Chief AI |
