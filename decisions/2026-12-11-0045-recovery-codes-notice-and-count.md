# ADR 0045: New recovery codes send an email notice; Sign-in settings shows how many codes are left

- **Status:** Accepted (2026-12-11): the project owner for Decisions 1–4 (design questions Q19–Q22) and for the wording W18–W35; the Chief AI for how Decisions 1 and 2 are carried out, which the project owner may overrule: in Decision 1, the outbox row and its writer, the address read at send time, the statuses, the audit event and the retry rule (from "The notice is a row" to the end); in Decision 2, the last sentence.
- **Changes:** `SKILL.md` §3.13, §8.2 and §15.9; `design/first-staff-sign-in/` (spec §3b, notes Q19–Q22 and W18–W37); `architecture/api-contracts.md` (part-4 note); `db/data-model.md` 1.1, 1.9, 1.12 and §10 (the notice row, the new kind, the count). Follows ADR 0044 Decision 3.
- **Date:** 2026-12-11
- **Deciders:** Project owner (Decisions 1–4, wording). Chief AI (how Decisions 1 and 2 are carried out).

## Context
- ADR 0044 Decision 3 put a "Make new recovery codes" screen in the build. The designer drew it in Option A's style (A-10 Sign-in settings, A-11 make new codes, A-12 codes shown) after research (`design/first-staff-sign-in/research-comparison.md` §6) and raised four questions (notes Q19–Q22).
- Q19: NIST SP 800-63B (rev. 4) says a replacement set of recovery codes shall be notified to the account holder. `SKILL.md` had no such rule. Without it, someone who got into her signed-in session and replaced the codes would do so unseen.
- Q20: Sign-in settings could not say how many codes are left. Codes are single use; if she spends all 10 and then loses her phone, only the lost-phone reset helps (§16.71, not built).
- Q21: where the staff account area lives and what it is called.
- Q22: the cool-down box on A-11 reuses the built heading "Sign-in is paused for 15 minutes" while she is signed in.

## Options considered
| Question | Chosen | Other option |
|---|---|---|
| Q19 | **An email notice every time new codes are made** (catches a replacement she did not make; what NIST asks) | No notice (nothing to build; a replacement made by someone else stays unseen) |
| Q20 | **Show how many unused codes are left** (she knows when to make a new set) | Don't show (simpler; she can run out without knowing) |
| Q21 | **"Sign-in settings", in the staff menu's "Signed in as" block, beside Sign out** (where GitHub, Google and Microsoft keep backup codes; plain words) | "My account" (broader; suggests profile details the page doesn't have) |
| Q22 | **Keep the built "Sign-in is paused" box**, with a line saying the codes have not changed (true: sign-in is refused too; nothing new to build) | A heading only for this screen (reads more naturally; a new variant to build; hides that sign-in is paused too) |

## Decision
1. **Making new recovery codes sends an email notice to the account's email address.** It says a new set was made and when, and to contact the project owner straight away if it wasn't her. It never holds a code, the number of codes, an IP address or a device. It is sent for a replacement only, not for the first set at first authenticator set-up (she is on that screen already). The notice is a row in the outbox written by `lfh_auth` in the same transaction as the new codes (§8.2), with its own notification kind; it goes out by the outbox worker like the code emails, so it sends nothing until email is sent on that environment. Its subject and preview line are generic (§8.9). The worker reads the account's email address when it sends, so a notice still waiting after an email change goes to the new address (the old one gets its own change-of-email notice, §3.17); it is sent for any account status except erased. Each replacement also writes one `audit.auth_event` row of its own kind, `recovery_codes_replaced` (no IP address, code or count; §10), for a replacement only. Making new codes takes no `Idempotency-Key`: the codes are never stored to be shown again (§11.5 keeps no response body), so a second request, also one sent after a lost answer, is a new replacement with a new set, and its own notice is true. This is the one place §15.9 does not apply, written into `SKILL.md` §3.13 and §15.9.
2. **Sign-in settings shows how many unused recovery codes are left,** for example "7 of 10 recovery codes left". Only two numbers (unused, and the size of the set), never a code. It is read for the signed-in user only, under the second-factor gate (DM 1.1 H1).
3. **The staff account area is "Sign-in settings"** (`/staff/account`), an entry in the staff menu's "Signed in as" block beside Sign out.
4. **The cool-down on the new codes screen uses the built "Sign-in is paused" box,** plus "Your recovery codes have not changed. You can make new ones after the pause." (W28).
5. **Wording W18–W35 is approved by the project owner as written.** Two parts still need the clinic: W17 (the "contact the project owner" warning) and the built line "This protects children's records." inside W28 (as W10). The count line (W36) was approved by the project owner as written later the same day. The notice email (W37) still needs the clinic's approval, as an email the clinic sends.

## Consequences
- **Good:** a replacement made by someone else shows up in her inbox; she sees when her codes are running low; the account area has a plain, expected name and place.
- **Bad:** one more email kind to write, approve and test; the notice depends on email sending (Brevo, ADR 0037), so until that works on an environment nothing is sent there; adding a notification kind needs a migration in the part-4 build (`SKILL.md` §12).
- **Owed:** the developer builds the notice row, its kind, the audit event and the count with part 4 (`db/data-model.md` 1.1, 1.9, 1.12, §10 describe them; migrations as planned there, `SKILL.md` §12); the clinic approves W17, W28's built line and W37. Done on this branch: the designer's count line (W36) and notice email text (W37) in `design/first-staff-sign-in/`.
- **Tests (with part 4; nothing is built yet):** an API and a database test that making new codes queues exactly one notice row in the same transaction, and none at first set-up; that the notice payload holds no code, IP address or device (permission case 14); that a failed or refused attempt queues none; an API test that the count matches unused codes, falls by one when a code is used and returns to 10 after a new set; that a parent or an unverified staff session cannot read it (case 10).

## Cost
₱0. The notice uses the Brevo Free plan already chosen (ADR 0037).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decisions |
| 2026-12-11 | Guardian run 1: the retry rule (§15.9) recorded; the Chief AI's part of Decision 1 named exactly | Chief AI |
| 2026-12-11 | Chief AI, on the developer's data-model questions: address read at send time, every status but erased, an audit event per replacement, the count returns the set size too; W36 approved by the owner | Chief AI |
