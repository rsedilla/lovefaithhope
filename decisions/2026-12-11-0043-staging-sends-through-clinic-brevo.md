# ADR 0043: Staging sends through the clinic's Brevo account, only to the test inbox

- **Status:** Accepted (2026-12-11): the project owner for Decisions 1 and 2; the Chief AI for Decision 3, which the project owner may overrule. The clinic owner's agreement, as the account holder (§16.2), is still to be recorded; staging does not send before it.
- **Changes:** `SKILL.md` §2.13 and §16.77 (decided). Settles ADR 0041 "Not decided".
- **Date:** 2026-12-11
- **Deciders:** Project owner (Decisions 1 and 2). Chief AI (Decision 3).

## Context
- Staging uses `MAIL_TRANSPORT=memory`, so no code email reaches anyone there (ADR 0038, ADR 0041). Until staging can send, the sign-in-by-code flows (first password, forgot password, sign-up) cannot be tested end to end before production.
- The Brevo account is the clinic's, on the Free plan, with a daily limit that staging would share with production (ADR 0037). Mail goes out from the clinic's own domain (§8.14).
- Staging uses synthetic data only, and a staging staff account uses the project owner's dedicated test address (§2.13, ADR 0041). But anyone with the staging password can type any address into sign-up or "forgot password".

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Staging sends through the clinic's Brevo account, with a staging sender, only to the test inbox (chosen)** | The whole flow is tested on staging with the real provider and the real domain records. No new account or processor. | Shares the daily limit with production. Needs the clinic owner's agreement and a recipient limit on staging. |
| B. A separate free Brevo account for staging, owned by the project owner | Kept apart from the clinic's account and limit. | One more company handling data, one more domain setup, and it does not test the clinic's own account. |
| C. Staging never sends; the first real test is on production | Nothing to build or agree. | The flows are first tested with the clinic's real families. |

## Decision
1. **Staging may send through the clinic's Brevo account,** from the clinic's sending domain (§8.14), with a sender name that says it is staging (`Love Faith Hope Staging`) and its own sender address on that domain. It shares the Free plan's daily limit with production (ADR 0037).
2. **Staging sends only to the dedicated test address** (§2.13). A staging setting lists the addresses it may send to; an email to any other address is not sent and is ended like any other email that cannot be sent (ADR 0038), never retried to that address. This is not built yet.
3. **Staging has its own Brevo SMTP key**, separate from production's, so it can be revoked without touching production. It is typed only on the server, like every secret (§2.17).

**Before staging is switched from `memory` to `smtp`, all of these must be true:** the clinic owner has agreed (recorded in this record's history); the clinic's Brevo account, its sending-domain records and the staging SMTP key exist (ADR 0037); and Decision 2 is built and tested. Until then staging keeps `memory`.

## Consequences
- **Good:** code emails can be tested on staging, with the real provider, before any family uses them.
- **Shared limit:** every staging email counts against the clinic's daily limit. Once production is live, staging testing stays small; a refusal at the limit is handled as ADR 0038 Decision 6 says.
- **Owed:** the developer builds and tests Decision 2. Its test must show that on staging an email to an address not on the list is not sent and does not reach the mail server, and that an address on the list is sent.
- **Not testable yet:** the §2.13 sentence has no test until Decision 2 is built.

## Cost
₱0 (the clinic's Free plan).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
