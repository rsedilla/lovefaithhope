# ADR 0043: Staging sends through the clinic's Brevo account, only to the test inbox

- **Status:** Amended by ADR 0064 (2026-12-28): the clinic's Amazon account instead of Brevo, and the clinic owner is asked again. Accepted (2026-12-11): the project owner for Decisions 1 and 2; the Chief AI for Decision 3, which the project owner may overrule. The clinic owner agreed as the account holder (§16.2) on 2026-12-12, as relayed by the project owner. The staging sender address was chosen by the Chief AI on 2026-12-12, which the project owner may overrule.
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
1. **Staging may send through the clinic's Brevo account,** from the clinic's sending domain (§8.14), with a sender name that says it is staging (`Love Faith Hope Staging`) and its own sender address on that domain, `staging@lfhspeechtherapy.com` (Chief AI, 2026-12-12). Its `Reply-To` is staging's own `CLINIC_INBOX`, a test address, never the clinic's real inbox (§8.14 applies to production). It shares the Free plan's daily limit with production (ADR 0037).
2. **Staging sends only to the dedicated test address** (§2.13). A staging setting lists the addresses it may send to. An email to any other address is never handed to the mail server: its row ends as `cancelled` with its `payload` cleared, logged as `outbox.cancelled` with a short reason and no address (§8.24, §10.8; the pattern of ADR 0038 Decision 3). **It fails closed:** on staging with `MAIL_TRANSPORT=smtp`, the API refuses to start unless the list is set and not empty, as it refuses without `DB_WORKER_PASSWORD`. On production the setting is refused at start-up, even when it is empty (production sends to real recipients; the list is for staging only). **The list covers every email the API sends, not only outbox rows** (Chief AI, 2026-12-12): the Launch 1 assessment form's direct emails go through it too. A refused direct email is not sent and is logged as `mail.not_sent` with no address. If the clinic inbox is not on the list, the form answers that the request was not sent (503); if only the family's confirmation is refused, the request still succeeds. Outside production a list that is set is enforced; only staging with `smtp` requires one. The setting is `STAGING_MAIL_ALLOWLIST` (`infra/README.md`): at most 10 plain addresses, comma-separated, matched without regard to case; an entry that is not one plain address, or more than 10 entries, stops start-up (the error names the entry's position, never its value). Staging's `APP_ENV` is pinned to `staging` in `infra/compose.staging.yaml`, so a typed `.env` value cannot turn the requirement off. Built 2026-12-12.
3. **Staging has its own Brevo SMTP key**, separate from production's, so it can be revoked without touching production. It is typed only on the server, like every secret (§2.17).

**Before staging is switched from `memory` to `smtp`, all of these must be true:** the clinic owner has agreed (recorded in this record's history; done 2026-12-12); the clinic's Brevo account, its sending-domain records and the staging SMTP key exist (ADR 0037); and Decision 2 is built and tested. Until then staging keeps `memory`.

## Consequences
- **Good:** code emails can be tested on staging, with the real provider, before any family uses them.
- **Shared limit:** every staging email counts against the clinic's daily limit. Once production is live, staging testing stays small; a refusal at the limit is handled as ADR 0038 Decision 6 says.
- **Built 2026-12-12** (branch `feat/staging-recipient-list`, tests in `apps/api/test/outbox.test.ts` and `assessment-requests.test.ts`). The tests show that on staging: an email to an address not on the list does not reach the mail server and its row ends `cancelled` with `payload` cleared; an address on the list is sent; the API refuses to start with `smtp` and the list missing or empty; and that production refuses to start with the list set.
- **Server step:** the setting reaches the API only through `infra/compose.staging.yaml`, so the server's copy is installed from the merge commit (ADR 0039) before staging is switched to `smtp`. Until then, staging with `smtp` refuses to start.

## Cost
₱0 (the clinic's Free plan).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 4 on PR #38: the list fails closed; how a refused email ends; staging `Reply-To`; the three conditions also in §2.13 | Chief AI |
| 2026-12-12 | The clinic owner agreed as the account holder (relayed by the project owner). Sender address `staging@lfhspeechtherapy.com` named in Decision 1 (Chief AI). Decision 2 built on branch `feat/staging-recipient-list` | Chief AI, on the project owner's report |
| 2026-12-12 | Guardian run 1: the list's format limits and the pinned staging `APP_ENV` named in Decision 2 | Chief AI |
| 2026-12-12 | Decision 2 settled as built: the list covers direct emails too; production refuses it even when empty; enforced outside production when set; the form answers 503 if the clinic inbox is refused; the server step | Chief AI |
| 2026-12-28 | Amended by ADR 0064: the account is the clinic's Amazon account, not Brevo. The clinic owner's agreement of 2026-12-12 was for Brevo, so it is asked again | Chief AI, on the project owner's decision |
