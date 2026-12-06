# Data model draft 2: Architecture Guardian re-check (2026-12-05)

- **Reviewed:** `db/data-model.md` draft 2, on branch `docs/data-model-recheck`.
- **Reviewer:** Architecture Guardian. The Chief AI recorded the result here.
- **Verdict:** 19 findings: 3 High, 8 Medium, 8 Low. Draft 3 has to fix them before the first migrations are written.

## M1–M5 from the first review
| # | Verdict |
|---|---|
| M1 | Applied. The worker's column grants are still unwritten (finding 17). |
| M2 | Applied. |
| M3 | Applied. |
| M4 | Applied, but it adds a right nobody has decided: coordinators disabling parents (finding 2). An unclaimed staff account also can't be disabled (finding 8). |
| M5 | Applied. A fee-list column would be logged in full (finding 11). |

## Findings
**High**
1. **Payment proofs are missing.** SKILL §5.18, §5.23–5.29, §4.21, §12.5; ADR 0011, ADR 0012; cases 13, 15, 16.
   - **Tables and settings:**
     - `lfh.payment` and `lfh.payment_proof`, with RLS and DM 4.5 matrix rows.
     - `booking_type.requires_payment`.
   - **Confirm gate:**
     - A trigger, for every role, that refuses `confirmed` on a seat that needs payment unless an approved proof exists for that participant. Today DM 3.6 lets a parent insert `confirmed` (DM:1162-1165, 1189).
     - Payment on the never-overridable list (DM:1139). Never add `payment` to `override_rule`.
     - An office-only approval function that confirms the seat in the same transaction and rolls back if the confirm is refused.
   - **Who reads what:**
     - A parent reads only proofs where `uploaded_by` is themselves, never through `can_see_client`.
     - Therapists, `lfh_auth` and `lfh_worker` get no grant.
     - `lfh_app` has no DELETE. A parent takes a proof back by setting status `withdrawn`.
   - **Database limits:** CHECKs for 5 MB or less and at most 3 proofs per seat (lock the seat row).
   - **Audit and change log:**
     - A `payment_proof` value in `audit.access_resource`.
     - Change log: the image, its file name and the reference number are redacted (§5.27).
   - **Retention and erasure:**
     - Retention: a §16.59 placeholder.
     - `anonymise_family()` removes the images and reference numbers.
   - **Other:**
     - An index for the approval list, soonest appointment first.
     - Rows in DM 1.13, 6.1, 6.2, 7, 8 and 10.
   - Therapists can UPDATE participants in their own appointments (DM:1609). That is why the gate has to be a trigger, not a policy.
2. **Coordinators disabling parent accounts is built before the clinic decided.** SKILL §16.14, §1.9; case 8. Until the clinic decides, only an admin may do it:
   - remove DM:1759-1760;
   - fix the matrix (DM:1594) and the tests (DM:2210);
   - correct the reason given at DM:2268.

   The S12 test still works with an admin.
3. **Down sections drop history tables.** DM:765, DM:2190; SKILL §12.13, §16.44 (owner). Until the owner decides, migrations 0002–0006 use a written recovery note (§12.2) instead of DROP statements on audit, family, client or appointment tables. 0007's down is fine.

**Medium**

4. **Seat confirmation and appointment confirmation don't fit together.** DM:900-908, DM:1822; §5.25, §6.8, §7.4; ADR 0012 Decisions 1 and 4.
   - `join_link()` needs the appointment to be confirmed, but approving a proof confirms only the seat.
   - A Dyad whose unpaid seat is cancelled can't be confirmed.
   - Fix: state how appointment status follows seat status, for example:
     - approving a proof also confirms a single-client appointment;
     - a Dyad's minimum is checked when it is set up, not when it is confirmed.
5. **The program minimum (§5.28) is missing.** DM:219-251, 640-655; ADR 0011 Decision 8.
   - Add a program-length setting on `booking_type` (default 24).
   - Record each session's number, so the portal can show "session N of [length]".
   - The rest waits for §16.46.
6. **Change-of-email messages can't be delivered.** DM:98, 496, 1228-1230, 1596, 1680-1683; §3.17, §8.3, §8.8.
   - The code must go to `auth_code.new_email`, but the worker has no grant on `auth_code`.
   - The notice to the old address and the code email share a unique key, so the second one is dropped.
   - Fix: state where each address comes from at send time, and add `recipient` or `kind` to the key.
7. **`consume_invite()` can fail with an error.** DM:146, 1853, 1857-1858; §4.16, §3.20.
   - It returns `needs_staff` only when the guardian row has links. An existing guardian row with no links hits a UNIQUE error (23505) at step 5.
   - Fix: return `needs_staff` for any existing guardian row.
   - Name the path staff use to merge, since no merge function exists.
8. **Staff accounts with no password.** DM:68, 1743, 25; §3.2, §3.13, §3.16.
   - Allow `disabled` with no password hash.
   - The first password is set with a `set_password` code purpose that also sets `email_verified_at`.
   - The session stays unusable until TOTP is enrolled.
9. **Invite code hashes are readable through `lfh_app`.** DM:58, 194, 1601, 1802; §3.19.
   - Limit `link_invite` SELECT for `lfh_app` so it excludes `code_hash`.
   - The Chief AI widens §3.19 to cover invite codes and the admin MFA reset.
10. **Therapists can read guardian phone and email while §16.23 is open.** DM:1598, 1706, 2225. Until the clinic decides, keep therapists away from `mobile_phone` and `contact_email`, for example through a definer view or function.
11. **The fee-list setting isn't modelled.** DM:272-281, 582, 1566, 1607; §14.5, §4.21; ADR 0013.
    - Choose: a `clinic_setting` column or its own table. A table needs RLS and a 4.5 row.
    - Either way:
      - redact it in `column_policy`;
      - NULL means no amount;
      - never copy it into the outbox payload;
      - state how a seat's amount due is found (FR-30a).

**Low**

12. **The C4 plan would drop a history column.** DM:2157. Keep `telepractice_consent.booking_type_id`, or route the question to §16.44.
13. **The header is out of date.** DM:3, 5, 7.
    - Remove the agents that no longer exist (System Architect, Database Engineer).
    - Add ADR 0008–0013 and SKILL.md to the inputs.
    - Add change notes for these findings.
14. **Status columns are text, not enums** (§12.9): DM:133 `idempotency_key.state`, DM:541 `privacy_request.status` and `outcome_code`.
15. **Foreign keys covered only by partial indexes** (§12.7): DM:2072 `guardian_client_link.guardian_id`, DM:2100 `telepractice_consent.client_id`. Add a plain index on each.
16. **Who may add a therapist row is stated two ways:** DM:1602 against DM:1713 and 1768. Make them agree.
17. **The worker's column grants on `appointment` and `appointment_participant` are not listed** (§4.10, §12.11).
18. **Adults are described as AAC-only.** DM:155, 157; ADR 0010 A1. Use "adult client (route per §16.45)". An adult who is their own client signs in as `parent`, or flag that as open with §16.35.
19. **The `Idempotency-Key` scope is incomplete.** DM:127. Add proof upload, approve and reject (§5.24, §5.25).

## Test cases
| Case | Supported? |
|---|---|
| 6 | Yes. |
| 7 | Yes. Add a concurrent same-child test to DM §10. |
| 13 | Partly. Needs the payment tables (finding 1). |
| 16 | No. Needs finding 1 and finding 4. |

## §16.11–16.16: Guardian recommendations
| Item | Recommendation |
|---|---|
| §16.11 / R2 | Accept. Signed-in credential changes on `lfh_auth` find the user through the current session hash, never a user ID from the request. Widen ADR 0001 §4.4 and ADR 0003. |
| §16.12 / R1 | Accept triggers. Name who enqueues `staff_new_request`. Reword ADR 0005 §8 and SKILL §8.2. |
| §16.13 | Add the code HMAC key(s) to the ADR 0003 secrets list: one key for short-lived codes and one for MFA recovery codes. Note key rotation in `RELEASE.md`. |
| §16.14 | The clinic decides. Admin only until then. |
| §16.15 | R3: accept with finding 8. R4: accept with finding 7. R5: accept, with an explicit preview line. A child's name in emails needs an ADR. |
| §16.16 | Accept DM 1.8: `https://` and at most 500 characters, no host CHECK. The staff screen may warn when the host isn't zoom.us. |

## Stop Conditions (who decides)
| Item | Question | Who decides |
|---|---|---|
| §16.14 | May a coordinator disable parent accounts? | Clinic |
| §16.44 | Do down sections fall under "never drop history"? | Owner |
| §16.46 | Program details | Clinic / SLP |
| §16.58 | Automatic cancel of unpaid seats (don't build the worker policy yet) | Clinic owner |
| §16.59 | How long payment screenshots are kept | Clinic + counsel |
| §16.61 | Does an unpaid seat count toward a class minimum? | Clinic / SLP |
| §16.23 | Therapist caseload time limit, and therapist access to guardian phones | Clinic |
| §16.64 | Fee amounts | Clinic owner |
| §16.45 and §16.35 | Which services adults may book, and when an adult manages their own account | Clinic / SLP, counsel |
| §16.25 | May a child hold two overlapping seats? | Clinic / SLP |
