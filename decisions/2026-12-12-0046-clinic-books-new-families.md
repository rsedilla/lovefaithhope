# ADR 0046: The clinic books a new family's first sessions; the family makes an account once committed

- **Status:** Accepted (2026-12-12): the project owner for Decisions 1–4, Decision 3 on behalf of the clinic owner (payment is the clinic's practice); the Chief AI for how they are carried out, which the project owner may overrule.
- **Changes:** `SKILL.md` §5.24, §7.4, §7.9, §16.1, §16.48; PRD J4, J5, FR-30a. `design/parent-booking/spec.md` P7 is marked decided by the designer (owed). Builds on ADR 0011, ADR 0027 (invite-only sign-up) and FR-30 (staff book for a family).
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
2. **The Zoom link goes in the email body** (§16.1 decided; §7.9 setting on). The confirmation and reminder emails of a confirmed seat of an online, confirmed appointment carry the link in the body only, fetched at send time by the worker and never stored (§7.8, §7.10). The portal's Join button stays for families with an account (§7.4). Zoom's waiting room and passcode stay on (§7.15), because a forwarded email shares the link.
3. **Staff upload a proof for a family.** A coordinator or admin may upload the GCash or bank-transfer screenshot that a family sends by message or email, to that family's seat, with the same checks as §5.24 (type by first bytes, size, count, removing personal-data blocks, `Idempotency-Key`), and then approve it as §5.25 says. The upload records which staff user made it. Every other payment rule stays (§5.23: no cash, no override).
4. **Build order:** (a) send booking emails: confirmation, change, cancel and reminder, with the link as Decision 2 says (the email part of Increment 7, brought forward); (b) staff upload and approve proofs (the payment part of Increment 4, with Decision 3); (c) the parent booking screens S1–S6.

**Chief AI, how this is carried out:** Decision 3 changes who may write a `payment_proof` row; the developer designs the change (a migration if the database rule needs it, §12) and the API permission cases 15 and 16 widen to the staff upload route. The wording of the new-family emails, the `/request` confirmation line and the invite message is drafted by the designer and stays `NEEDS CLINIC APPROVAL` until approved (§14.1).

## Consequences
- **Good:** the clinic can run real first bookings as soon as (a) and (b) are built; both paths share them.
- **Bad:** a forwarded email shares the Zoom link; the waiting room is the safeguard. The clinic does a little more work per new family.
- **Open, unchanged:** spec P4 (Move and Cancel links in emails; default none), §16.58 (unpaid seats at the start time), §16.24 (bookings that need no payment). The project owner did not answer P4 when asked on 2026-12-12; the default stays.
- **Tests owed:** with each build: the email link only for a confirmed online seat and never in subject, preview, logs or payload (case 14); staff upload by coordinator or admin only, never by a therapist or a parent for another family (cases 15, 16).

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-12 | First version | Chief AI, on the project owner's decisions |
