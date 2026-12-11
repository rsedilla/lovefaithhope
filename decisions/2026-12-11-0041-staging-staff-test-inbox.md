# ADR 0041: A staging staff account uses a test inbox the project owner owns; the clinic owner's address is used only on production

- **Status:** Accepted (2026-12-11): the project owner.
- **Changes:** `SKILL.md` §2.13, §16.75 (point (b) decided) and §16.77 (new). Settles the last open point of ADR 0034 "Not decided" and of ADR 0035 "Not decided".
- **Date:** 2026-12-11
- **Deciders:** Project owner.

## Context
- The first staff account is created by a setup step with no password. Its first password code goes only by email (ADR 0034, ADR 0035, `SKILL.md` §4.23, §3.15).
- Staging holds synthetic data only (§2.13). Its seeded staff accounts are synthetic and cannot sign in. To test the staff sign-in, the screens and the code emails on staging, a staging staff account needs an inbox that really receives mail.
- Until this was decided, no staging staff account could be created (§16.75b, `infra/README.md` section 10).

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A test inbox the project owner owns (chosen)** | Real emails can be tested end to end. No clinic or family address is on staging, so staging stays synthetic. The clinic owner gets no test emails. | The project owner keeps one more inbox. |
| The clinic owner's own address on staging too | One address everywhere. | A real person's address on staging, against §2.13. She would get every test email. |

## Decision
1. **A staging staff account uses a dedicated test email address the project owner owns and controls**, kept for testing only: not the project owner's personal address, nor the clinic owner's, nor any clinic, family or other real person's address. So it is synthetic data under §1.3, not a second exception to it. Its display name is made up as well.
2. **The clinic owner's address is used only on production.** At launch the project owner runs the create-account step on production and types her address at the console (ADR 0034, `infra/README.md` section 10). Nothing is moved from staging: production gets its own new account.
3. **Neither address is written in the repository.** Each is typed only when the setup step runs (ADR 0034 Decision 5; the repository is public).
4. The staging staff account stays on the test address for as long as staging exists. It is not switched to the clinic owner's address when the app is finished.

## Consequences
- **Good:** the staff sign-in can be tested on staging before launch without real people's data.
- **Still needed before a staging staff account can sign in:** sending of code emails on staging, once the three conditions of ADR 0043 are true (`SKILL.md` §2.13; ADR 0037, ADR 0038), and the set-password and authenticator screens.
- **Bad:** codes for the staging account go to an inbox only the project owner reads. Agents never see them (§3.5).
- **Not testable by code:** the setup step cannot tell a test address from a real one, and the address is never stored in the repository. The rule is kept by the runbook (`infra/README.md` section 10) and by whoever runs the step.

## Not decided
- **Decided 2026-12-11 by ADR 0043** (staging sends through the clinic's Brevo account, only to the test address). Was: **Whether staging may send through the clinic's Brevo account**, and if so with which sender. Staging mail would share the Free plan's daily limit with production (ADR 0037 Consequences) and go out from the clinic's sending domain (§8.14). It must be decided before staging is switched from `MAIL_TRANSPORT=memory` to `smtp`. `SKILL.md` §16.77. Project owner, with the clinic owner as the account holder (§16.2).

## Cost
₱0, if the test inbox is a free email account.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 1: "dedicated" test inbox; ADR 0038 cited with its PR; why the rule has no code test; new open point §16.77 | Chief AI |
| 2026-12-11 | Status note: §16.77 decided by ADR 0043 | Chief AI |
