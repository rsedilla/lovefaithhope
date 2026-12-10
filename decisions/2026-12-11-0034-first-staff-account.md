# ADR 0034: The first staff account is created by a setup step, and its first password code goes by email

- **Status:** Accepted (project owner, 2026-12-11: "Option B, by email").
- **Changes:** `SKILL.md` §4.23. Settles the ADR 0018 follow-up "how her one account is created at setup" and the first item of ADR 0033 "Not decided".
- **Date:** 2026-12-11
- **Deciders:** Project owner.

## Context
- Launch 2 has one staff account, an admin with a `therapist` row (`SKILL.md` §4.23). Only an admin can create a staff account through the app, and no admin exists on a new database, so the rules did not say how the first one is made (ADR 0018 follow-up).
- Staff accounts start with no password. A `set_password` code sets the first one and verifies the email (§16.15, ADR 0014 Decision 4). A staff session cannot be used before the second sign-in step is set up (§3.13).
- Codes are sent only by Brevo email (§3.5). Email sending is not built yet (build plan row 7), and there is no Brevo account yet.
- ADR 0033 lets the owner database login run a named, reviewed one-time setup step, and left this one to the owner because it concerns a credential.

## Options considered
| Option | Good | Bad |
|---|---|---|
| A. The setup step creates the account and shows a one-time code at the server terminal | Does not wait for email sending | An exception to §3.5 (codes by email only). The person at the terminal sees a code that opens an admin account. |
| **B. The setup step creates the account; the code goes by email (chosen)** | No exception to §3.5. Nobody but the inbox owner sees the code. One path for every code. | Waits for a Brevo account and for code emails to be sent. Until then no staff account can sign in on staging or production. |

## Decision
1. **The first staff account is created by a named one-time setup step** under ADR 0033, run through the database job. It creates the one account of §4.23: role `admin`, the email typed at run time, **no password**, email not verified.
2. **The step sets no password, and creates, shows and stores no code.** It prints only a yes/no result, like the `staff-therapist` step.
3. **The first password is set with a `set_password` code sent by email**, like every other code (§3.5, §3.6, §16.15). There is no exception to §3.5 and no other way to deliver the code.
4. **The account holder then sets up the second sign-in step herself** and receives her recovery codes (§3.13), before the session can be used.
5. The step refuses if an active admin already exists. It creates no second staff account (§4.23).

## Not decided
- **How the code email is asked for:** by the setup step queuing it, or by the account holder asking on the sign-in screen. The developer proposes; the 15-minute life of a code (§3.6) makes the second more practical. Chief AI decides with the design.
- **How testers on staging receive code emails** (already an open question in `STATUS.md`): which inbox a staging staff account uses, given that staging holds synthetic data only.
- **The Brevo account** (project owner; an open decision since ADR 0005).
- The lost-phone reset (§16.71) stays open.

## Consequences
- **Good:** one rule for codes, with no exception. Nobody at the server can open the admin account.
- **Bad:** staff pages on staging stay unusable until four things exist: the Brevo account, sending of code emails, the set-password screen, and the screens for setting up the second step and showing recovery codes. Sending code emails moves ahead of the rest of build plan row 7.
- The `staff-therapist` step (ADR 0033) is run after this one, once the account exists.

## Cost
No new cost from this decision. Brevo's plan and price are in ADR 0005 and the cost table of ADR 0003; this record changes neither.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI / project owner |
