# ADR 0014: Data model re-check: sign-in login scope, outbox triggers, code keys, staff first password, meeting-link check

- **Status:** Accepted (Chief AI, 2026-12-05). `SKILL.md` §16.11, §16.12, §16.13, §16.15 and §16.16 named the Chief AI as the one to decide these. The project owner can overrule.
- **Changes:** `SKILL.md` §3.16, §3.19, §4.2, §4.7, §5.24, §8.2, §8.22 and §16.11–16.16 (§16.65–16.68 opened); ADR 0001 §4.4; ADR 0003 (Secrets, database logins); ADR 0005 §8.
- **Date:** 2026-12-05
- **Deciders:** Chief AI, on the Architecture Guardian's re-check of data model draft 2 (`architecture/data-model-recheck-2026-12-05.md`).

## Context
- Data model draft 2 (`db/data-model.md`) brought five design changes that weren't in the first review (R1–R5). The rule book (§16.11–16.16) left them for the Chief AI to decide before migrations are written.
- The Architecture Guardian re-checked draft 2 on 2026-12-05. It found 19 problems and gave a recommendation for each open item. The Full-Stack Developer is writing draft 3 to these decisions.

## Decisions
1. **Sign-in login scope (§16.11, R2).** `lfh_auth` also runs the signed-in user's own credential changes: password, email, TOTP and recovery codes. It finds the user only through the current session hash, never through a user ID sent in the request. `lfh_auth` has no actor of its own, so trusting a user ID would let it write anyone's credentials. It still has no grant on child, family, appointment, consent, screening, meeting-link or payment tables.
2. **Who writes outbox rows (§16.12, R1).** Internal database triggers write them for booking, seat, link and screening changes; `lfh_auth` writes them for code and change-of-email emails; `lfh_worker` writes them for job notices (class cut-off, failed deliveries). New-request notices to staff come from the internal triggers. Every row is written in the same transaction as the change, so the "no duplicates, no lost notices" rule of ADR 0005 §8 holds. `lfh_app` still has no INSERT on the outbox. Payment-proof events send no notice until the clinic and designer decide (§16.32).
3. **Code keys (§16.13).** Code hashes use HMAC-SHA-256 with **two** server-side keys:
   - one for short-lived codes (sign-in, reset, invite);
   - one for MFA recovery codes.

   Two keys, so that rotating the first doesn't void every recovery code. Both live only in the server env file and the owner's password manager, never in the database, the repo or a log. How to rotate them goes in `RELEASE.md` when the server runbook is written.
4. **Staff accounts and invites (§16.15):**
   - **R3:** staff accounts start with no password. The person sets the first one with a one-time `set_password` code, which also marks the email verified. An admin can disable an account that has no password yet. The session can't be used until TOTP is enrolled (§3.13).
   - **R4:** `consume_invite()` never merges records on its own. If the person already has a guardian record, it returns `needs_staff` and a coordinator links the child by hand.
   - **R5:** the outbox worker may read the guardian's name and display name for the email greeting (§8.10), never a child's name. Each email has its own preview line, so the greeting never shows as the inbox preview (§8.9). A child's name in emails would need a new ADR and a §4.10 edit.
5. **Meeting-link check (§16.16).** A meeting link must start with `https://` and be at most 500 characters (DM 1.8). The database doesn't check the host, because clinics may use vanity Zoom domains and §1.5 keeps the site link-only. The staff screen may warn when the host isn't `zoom.us` or `*.zoom.us`.
6. **Invite code hashes.** Code hashes stay out of `lfh_app`'s reach (§3.19):
   - Only the definer function `create_invite()` (office only) writes invite code hashes, and only `consume_invite()` reads them.
   - The admin MFA reset clears TOTP rows only through a definer function. In the same transaction it deletes that person's sessions and recovery codes, so a session left on a lost phone can't enrol a new TOTP (§3.16). Sign-out, sign out everywhere and the "your sessions" list and revoke run on `lfh_auth` for every user, found through the current session hash; `lfh_app` has no grant on `user_session`. A staff session that hasn't passed its second factor may only pass the second-factor check, enrol a first TOTP, and sign out of the current device (§3.13). Creating the session at sign-in and the per-request session lookup are not user actions and are not limited. A new session never starts verified, so a staff member enters a TOTP code again after a password change (§3.10).
   - **Push on a shared phone:** a definer function moves a browser's push endpoint to the newly signed-in user (it deletes any row with that endpoint, then inserts the actor's). This is designed before migrations 0006–0007, not later.
7. **Draft 3 questions the Chief AI settles (2026-12-05):**
   - **One waiting proof per seat** at a time (DM Q-F1), within the limit of 3 per seat. A second upload waits until the first is approved, rejected or withdrawn. This keeps the office from reviewing two proofs for one seat.
   - **Fee list for the public request confirmation (DM Q-F2).** From Launch 2, when the setting is the `lfh.fee` table, a send service in the worker module reads it on the `lfh_worker` pool, because the public form has no signed-in user. It is a direct send with no outbox row; the fees are read at send time and never stored. In Launch 1 the setting stays on the server outside the database (ADR 0013 Decision 3).
   - **Not settled here:** undoing a mistaken approval (§16.65), freezing the amount due at booking (§16.66) and freezing whether a seat needs payment (§16.67) and whether a withdrawn proof counts toward the 3 (§16.68) are product rules, so they went to the owner and the clinic.
   - `SKILL.md` §4.7 and §5.24 carry these.
8. **Therapists adding seats (Chief AI, 2026-12-06, migrations review).** A therapist may add a seat to their own appointment only for a client already on their caseload: a live (not cancelled) seat with that therapist, or eligibility that therapist granted and hasn't revoked. For visibility, a cancelled seat alone no longer puts a client on a therapist's caseload (interim for §16.23, safer than before). Whether a revoked eligibility still lets the therapist *see* the client is part of §16.23 and stays as built until the clinic decides. Adding a seat can't put a new client on a caseload, so it can't be used to see another child (case 5). Parents and the office book everyone else. This keeps "the therapist sets the next date" open for programs (§16.46). `SKILL.md` §4.2 carries it.

## Options considered
| Item | Chosen | Not chosen, and why |
|---|---|---|
| §16.11 | Widen `lfh_auth` to the signed-in user's credentials | Giving `lfh_app` the password hash: that breaks §3.19, and any app bug could read every hash |
| §16.12 | Database triggers write the rows | Having the API insert them: one forgotten call means a lost notice, and parents' API login would need INSERT |
| §16.13 | Two keys | One key: rotating it voids every recovery code |
| §16.16 | `https://` and a length limit | A Zoom host CHECK: breaks vanity domains, and DNS details don't belong in a database rule |

## Consequences
- **Good:** password hashes never reach the main app login, notices can't be forgotten, and code hashes are no use from a stolen dump without the keys.
- **Bad:**
  - The server holds two more secrets.
  - Triggers are harder to see than API code, so DM §10 tests each enqueue path.

## Cost
No money cost. Two more secrets to keep in the server env file and the owner's password manager.

## Follow-ups
- Full-Stack Developer: data model draft 3 (in progress), then migrations that follow it, with tests for each decision. Test cases 10, 11 and 13 cover the logins.
- Chief AI: add key rotation to `RELEASE.md` with the server runbook (`lfh-deploy`).
- Chief AI: when API work starts, create `architecture/api-contracts.md` with the error codes LF030–LF034, how a refused approval maps to an HTTP answer, the change-of-email message kinds, the friendly message for a second waiting proof, `public_id` in "your sessions", and the signed-out answer for a `false` from `register_push()` and for an unverified staff session on any self-service endpoint except the second-factor step, enrolment and sign-out (DM draft 3 Q-F5, draft 3.2).

## Sources
- `architecture/data-model-recheck-2026-12-05.md` (Guardian, 2026-12-05).
- `SKILL.md` §1.5, §3.13, §3.19, §4.10, §8.2, §8.9, §8.10, §16.11–16.16; ADR 0001 §4.4, ADR 0003, ADR 0005 §8; DM 1.1, 1.8, 3.7, R1–R5.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-05 | First version | Chief AI |
| 2026-12-05 | Decision 7 (draft 3 questions); `create_invite()` added to Decision 6; §16.65, §16.66 opened | Chief AI |
| 2026-12-05 | Guardian re-run fixes: MFA reset ends sessions; sign-out on `lfh_auth`; worker and `lfh_auth` jobs named exactly; Decision 7 in SKILL §4.7/§5.24; §16.67 opened | Chief AI |
| 2026-12-05 | §16.68 opened (withdrawn proofs, clinic Q57); push follow-up | Chief AI |
| 2026-12-05 | Guardian re-run 3: sign-out and sessions on `lfh_auth` for everyone; unverified staff sessions limited; push endpoint move designed now (follow-up removed) | Chief AI |
| 2026-12-05 | Decision 6 wording: second-factor check allowed; TOTP again after a password change; API contract follow-up widened | Chief AI |
| 2026-12-06 | Decision 8: therapists add seats only for clients already on their caseload (migrations review) | Chief AI |
| 2026-12-06 | Decision 8: revoked eligibility doesn't count for adding seats; cancelled seats don't give visibility (§16.23 interim) | Chief AI |
