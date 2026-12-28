# ADR 0011: Payment proof upload and 24-session programs

- **Status:** Accepted (project owner, 2026-12-04, for the clinic owner). The clinic owner confirms with ADR 0010 (`SKILL.md` §16.60). Amends ADR 0010 Decision A6 (4 → 24 sessions) and decides `SKILL.md` §16.47 and §16.55. Decision 4's payment override is superseded by ADR 0012 (payment is never overridable), and in Decision 3 approving a proof now confirms the seat in the same step (ADR 0012 Decision 4, project owner).
- **Date:** 2026-12-04
- **Deciders:** Project owner. Chief AI chose the storage and transport design.

## Context
ADR 0010 left open how payment is recorded (`SKILL.md` §16.47) and when it must be paid (§16.55). The project owner has now answered both, for the clinic owner:
- "It should be able to upload the screenshot of GCash or other transfer and she will just approve it through the web then send link."
- "There will be 24 sessions not four, so she will update the sessions every time and date."

The website still takes no payment itself (PRD §7, `SKILL.md` §5.22): money moves in GCash or the bank, outside the site. What is new is that the site **stores a file**, which no part of the plan did before. A GCash or bank screenshot shows:
- the payer's name, mobile number, reference number and amount;
- that they paid a speech clinic.

That is personal information, and linked to the clinic it hints at health information, so we treat it as **sensitive**.

## Options considered
| Question | Options | Chosen | Why |
|---|---|---|---|
| How payment is recorded | Staff tick "paid"; client types a reference; **client uploads a screenshot, staff approve** | **Upload + approve** | Owner's choice. It matches how families already pay (GCash) and gives the clinic proof. |
| How the file reaches the API | `multipart/form-data` (needs an upload parser and an exception to `SKILL.md` §3.12 / §11.1); **base64 inside JSON** | **Base64 in JSON** | Keeps every write JSON-only, so the `Origin` + JSON CSRF defence (§3.12) and DTO validation (§11.6) stay as they are. No new library. Costs about a third more bytes, which is fine at 5 MB. |
| Where the image is kept | Server disk volume; Backblaze B2; **PostgreSQL `bytea`** | **PostgreSQL** | No new service (§1.10). Row-level security, the audit log, backups and erasure functions already exist. Screenshots are small, and a size limit keeps the database small. |
| Clean the image | Re-encode with an image library (new native dependency); type/size check only; **type/size check + drop personal-data blocks** | **Check + drop personal-data blocks** | Location and device data in a photo are not needed (§1.2). JPEG APP1 (EXIF/XMP) and APP13 (IPTC), PNG `tEXt`/`zTXt`/`iTXt`/`eXIf` and WebP `EXIF`/`XMP` can be removed by walking the file's blocks, without decoding the picture or adding a library. Colour blocks (JPEG APP2 ICC profile, APP14 Adobe) are kept so the image still shows correctly. |
| What payment is tied to | The appointment; **the client's seat (participant)** | **The seat** | In a Dyad or class, several families share one appointment. One family's unpaid seat must not hold back another family, and one family must never see another's proof. |
| When payment is due | Before confirmation; before the link only; at the visit | **Before the seat is confirmed** | Owner: approve, then send the link. A confirmed seat is what opens the Join link (§7.4), so one gate does both. |
| Program length | 4 sessions; **24 sessions** | **24, as the default setting** | Owner correction of ADR 0010 A6. Kept as a setting value (§5.11) so it can change per service. |

## Decision
1. **Payment proof.** (Amended 2026-12-12 by ADR 0046 Decision 3: a coordinator or admin may also upload the screenshot a family sends.) For a seat that needs payment, the client uploads a screenshot of the GCash or bank transfer in the portal, with the payment method and an optional reference number. No amount field: the amount is on the screenshot.
   - Sent as base64 inside JSON on one route with its own body limit (about 7 MB), checked by a DTO.
   - The decoded bytes must be PNG, JPEG or WebP, checked by the first bytes, not the file name. At most 5 MB decoded, at most 3 proofs per seat.
   - Blocks that carry personal data are removed before storing; colour blocks are kept.
   - `Idempotency-Key` is required on upload and on approve/reject; uploads are rate-limited per account.
2. **Where it is kept.** In PostgreSQL, in `payment` / `payment_proof` tables tied to the participant (seat), with row-level security and a DM 4.5 matrix row.
   - `lfh_auth` and `lfh_worker` get no grant on them.
   - They are history tables: `lfh_app` has no DELETE. A parent withdraws an unapproved proof by status, not by deleting it.
   - Every view of a proof writes an `audit.access_log` row.
3. **Approval.** A coordinator or admin views the proof and marks it **approved** or **rejected** (reason from a short list). Only then can staff confirm that seat. Confirming sends the usual confirmation and makes the Join link available (§7.4).
   - A parent can never approve, change or delete an approved proof.
   - A database trigger enforces the gate, not only the API (§15.1).
   - The clinic owner needs a coordinator or admin account to approve; a therapist account alone cannot.
4. **Which seats need payment.** `requires_payment` is a setting per booking type (§5.11). Default: **on for the Initial Assessment only**, off for the others, until the clinic answers which services and modes pay first (BR S19, S23).
   - A seat that needs payment stays `pending` until a proof is approved, whatever §16.24 decides for other bookings.
   - Payment is not on the never-overridable list (§5.18), so a coordinator/admin may override it with a reason under §5.17 (for example cash paid at the clinic). The override is recorded on that seat, with its reason and one `booking_override` entry, and never confirms another family's seat. Whether the clinic wants that, and whether it differs by mode, is `SKILL.md` §16.62.
5. **Serving the image.** Served only through `/api/v1`, only to the uploading parent and to coordinators/admins (never to therapists, never to the other family in a shared session), with:
   - the checked `Content-Type`;
   - `X-Content-Type-Options: nosniff`;
   - `Content-Security-Policy: default-src 'none'; sandbox`;
   - `Cache-Control: no-store`.

   Never a public URL, never kept on the phone (§1.6, §9.6, §9.9).
6. **Keeping and erasing.**
   - `lfh.run_retention()` deletes the image a set time after approval or rejection (`NEEDS CLINIC APPROVAL`, `NEEDS COUNSEL REVIEW`, §16.59).
   - The payment record stays: method, reference, status, who approved and when.
   - `lfh.anonymise_family()` removes images and reference numbers.
   - `lfh.delete_own_account()` follows §10.14.
   - Erased images stay inside encrypted backups until those expire (up to 12 months, §10.15; since 2026-12-28 about 14 days more, ADR 0062).
7. **Never in logs or messages.** Image bytes, file names and reference numbers never go into API logs, change-log values, the outbox payload, email or push.
8. **Programs.** A client's program has a set number of sessions (a setting, default 24). The therapist records each session as it happens (session number and date, attended or not). The portal shows "session N of [program length]". Who books each next date, how the program is paid, and what happens with missed sessions are open (`SKILL.md` §16.46).

## Consequences
**Good:**
- The clinic sees proof before confirming.
- Families keep using GCash.
- No new service and no new library.
- The Join link stays behind one gate (a confirmed seat).

**Bad:**
- The database now holds images, so dumps grow. The worst case is 5 MB × 3 per seat; screenshots are usually under 1 MB.
- A new kind of sensitive personal data to protect, keep and erase, which the PIA and privacy notice must cover (§16.38, §16.59).
- A pending, unpaid booking holds its slot until it is paid, cancelled or expired (§16.58).
- In a Dyad or class, one family may be confirmed while another is still unpaid (§16.61).

## Cost
No money cost: no new service. Backups grow a little. Backblaze B2 charges per GB stored; at a few hundred screenshots a year that is well under ₱50/month.

## Follow-ups
- Full-Stack Developer, data model changes:
  - `payment` / `payment_proof` per participant;
  - `requires_payment` and a program length on `booking_type`;
  - a program record with sessions used;
  - grants, RLS, the change-log column policy, access logging, retention and erasure;
  - API cases 15–16 and the case 13 extension (CLAUDE.md).
- Designer: upload and approval screens. The upload works on a phone gallery picker and shows "We received your proof, we'll confirm soon"; the approval list is for the coordinator.
- Clinic:
  - how long an unpaid booking may hold its slot (§16.58);
  - how long screenshots are kept (§16.59);
  - a Dyad or class with an unpaid family (§16.61);
  - the override and cash path (§16.62);
  - the program questions (§16.46);
  - which services and modes pay first (BR S19, S23).
- Counsel: payment screenshots in the privacy notice and PIA (§16.38, §16.59).
- Testing: no code yet. When built:
  - API tests cover cases 15–16 and case 3 (no Join link while unpaid);
  - a database test checks that a parent actor cannot set a proof to approved or confirm an unpaid seat;
  - a unit test checks metadata removal (including a CMYK JPEG that must still display) and the type check on crafted files.

## Sources
- Project owner in chat, 2026-12-04 (quotes above).
- `SKILL.md` §1.2, §1.6, §1.10, §3.12, §4.10, §4.20, §5.11, §5.17–5.18, §5.22, §7.4, §9.6, §9.9, §10.5, §10.8, §10.11, §10.14–10.15, §11.1, §11.5–11.6, §15.1, §16.46, §16.47, §16.55; ADR 0010; PRD §7; Architecture Guardian review 2026-12-04.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-04 | First version | Project owner / Chief AI |
| 2026-12-04 | Guardian fixes: base64 in JSON, payment per seat, program length as a setting, default and override, grants/history/erasure/access log, metadata removal, idempotency, no amount field | Chief AI |
| 2026-12-04 | Pointer: the clinic owner's answers in ADR 0012 remove the payment override (Decision 4) and decide §16.58, §16.62 and the Dyad part of §16.61 | Chief AI |
| 2026-12-04 | Correction to the row above: ADR 0012 leaves §16.58 open (proposed reading); its Decision 4 (approve confirms) is proposed | Chief AI |
| 2026-12-04 | Pointer: ADR 0012 Decision 4 accepted by the project owner (approving confirms the seat) | Chief AI |
| 2026-12-17 | Amendment note: the success text quoted under Follow-ups ("We received your proof, we'll confirm soon") is now "We received your proof", because the clinic may still not accept the screenshot. The wording stays `NEEDS CLINIC APPROVAL` (`design/payment-proof/notes.md` PP-20) | Chief AI |
