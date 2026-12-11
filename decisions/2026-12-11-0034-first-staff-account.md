# ADR 0034: The first staff account is created by a setup step, and its first password code goes by email

- **Status:** Accepted (project owner, 2026-12-11: "Option B, by email").
- **Changes:** `SKILL.md` §4.23 and §16.75 (new); `db/data-model.md` 1.1 (the `set_password` notes). Settles the ADR 0018 follow-up "how her one account is created at setup" and the first item of ADR 0033 "Not decided".
- **Date:** 2026-12-11
- **Deciders:** Project owner.

## Context
- Launch 2 has one staff account, an admin with a `therapist` row (`SKILL.md` §4.23). Only an admin can create a staff account through the app, and no admin exists on a new database, so the rules did not say how the first one is made (ADR 0018 follow-up).
- Staff accounts start with no password. A `set_password` code sets the first one and verifies the email (§16.15, ADR 0014 Decision 4). A staff session cannot be used before the second sign-in step is set up (§3.13).
- Verification and reset codes are sent only by Brevo email (§3.5). Email sending is not built yet (build plan row 7), and there is no Brevo account yet (§16.2).
- ADR 0033 lets the owner database login run a named, reviewed one-time setup step, and left this one to the owner because it concerns a credential.

## Options considered
| Option | Good | Bad |
|---|---|---|
| A. The setup step creates the account and shows a one-time code at the server terminal | Does not wait for email sending | An exception to §3.5 (codes by email only). The person at the terminal sees a code that opens an admin account. |
| **B. The setup step creates the account; the code goes by email (chosen)** | No exception to §3.5. Nobody but the inbox owner sees the code. | Waits for a Brevo account and for code emails to be sent. Until then no staff account can sign in on staging or production. |

## Decision
1. **The first staff account is created by a named one-time setup step** under ADR 0033, run through the database job. It creates the one account of §4.23: role `admin`, status `pending_verification` (DM 1.1, F8), the email and the display name typed at run time, **no password**.
2. **The step sets no password, and creates, shows and stores no code.** It prints a short result with no personal value (ADR 0033 Decision 2).
3. **The first password is set with a `set_password` code sent only by Brevo email**, like the verification and reset codes (§3.5, §3.6, §16.15). There is no exception to §3.5 and no other way to deliver the code. The code is created on the sign-in login (`lfh_auth`, §3.19), never by the setup step.
4. **The account holder then sets up the second sign-in step herself** and receives her recovery codes (§3.13), before the session can be used.
5. **A wrong address must not leave an admin account someone else can claim.** The step:
   - asks for the email twice and refuses if the two differ, because it never prints the email back;
   - on **production**, refuses if any staff account (any role but `parent`) already exists, not counting `erased` ones and `disabled` ones that never had a password. If the existing one is an unclaimed account with the same email, it reports "already exists" and changes nothing;
   - on **staging**, whose seeded staff accounts are synthetic and cannot sign in (§1.3, §2.13), refuses only if the email is already in use;
   - in any other or missing environment, refuses.

   **The undo for a wrong address is a separate named step**, with its own typed confirmation. It asks for no email: it disables every staff account that is still unclaimed (`pending_verification`, no password), so nobody can claim it. On production the refusal above means there is at most one. The row is kept (§12.13). A corrected run of the create step can then follow. The create step itself never disables anything. This fits Launch 2's one staff account (§4.23). The multi-therapist ADR revisits it, because the undo would also disable unclaimed accounts an admin created.

## Not decided
These are `SKILL.md` §16.75:
- **How the account holder asks for her first `set_password` code** while signed out. It is a new public sign-in path, so it needs the "same answer" pattern (§3.15) and the send limits (§3.18). Chief AI, recorded by a decision record and `SKILL.md`, with the design. **Decided 2026-12-11 by ADR 0035:** through "Forgot password"; no new public path.
- **Which inbox a staging staff account uses**, given that staging holds synthetic data only. Project owner. **Decided 2026-12-11 by ADR 0041:** a test inbox the project owner owns; the clinic owner's address only on production.

Elsewhere:
- **The Brevo account and plan** (owner / clinic, `SKILL.md` §16.2).
- The lost-phone reset (§16.71) stays open.

## Consequences
- **Good:** one rule for these codes, with no exception. Nobody at the server can open the admin account.
- **Bad:** no staff account can sign in on staging or production until these exist: the Brevo account, sending of code emails, the way to ask for the first code, the set-password screen, and the screens for setting up the second step and showing recovery codes. On staging it also needs the inbox answer. Sending code emails moves ahead of the rest of build plan row 7.
- The `staff-therapist` step (ADR 0033) is run after this one, once the account exists.
- Nothing is built by this record. The step's tests (the refusals, a second run, the undo, no code row written) come with the build.

## Cost
₱0. No change to the monthly estimate. Brevo's plan and price are in ADR 0005 and the cost table of ADR 0003; this record changes neither.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI / project owner |
| 2026-12-11 | Guardian run 1: Decision 5 reworked (typed twice, refusals per environment, undo); status and display name named; the code is never created by the step; open points moved to §16.75 | Chief AI |
| 2026-12-11 | Guardian run 2: the undo is a separate named step; unknown environment refuses | Chief AI |
| 2026-12-11 | Guardian run 3: the undo scoped to Launch 2 (§4.23) | Chief AI |
| 2026-12-11 | Status note: how the first code is asked for decided by ADR 0035 | Chief AI |
| 2026-12-11 | Status note: the staging inbox decided by ADR 0041 | Chief AI |
| 2026-12-11 | Build note (Chief AI; no rule changed): as built, the "already exists, changes nothing" answer for an unclaimed account with the same email applies on staging too, and the undo step also refuses an unknown environment. The first is equal in effect to Decision 5's staging refusal (nothing changes) and is what ADR 0033 Decision 2's "safe to run twice" needs; the second is stricter, where Decision 5 is silent | Chief AI |
