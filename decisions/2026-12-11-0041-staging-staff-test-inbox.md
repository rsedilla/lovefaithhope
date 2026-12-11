# ADR 0041: A staging staff account uses a test inbox the project owner owns; the clinic owner's address is used only on production

- **Status:** Accepted (2026-12-11): the project owner.
- **Changes:** `SKILL.md` §2.13 and §16.75 (point (b) decided). Settles the last open point of ADR 0034 "Not decided" and of ADR 0035 "Not decided".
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
1. **A staging staff account uses a test email address the project owner owns and controls**, not the clinic owner's, nor any clinic, family or other real person's address. Its display name is made up as well (§1.3).
2. **The clinic owner's address is used only on production.** At launch the project owner runs the create-account step on production and types her address at the console (ADR 0034, `infra/README.md` section 10). Nothing is moved from staging: production gets its own new account.
3. **Neither address is written in the repository.** Each is typed only when the setup step runs (ADR 0034 Decision 5; the repository is public).
4. The staging staff account stays on the test address for as long as staging exists. It is not switched to the clinic owner's address when the app is finished.

## Consequences
- **Good:** the staff sign-in can be tested on staging before launch without real people's data.
- **Still needed before a staging staff account can sign in:** sending of code emails on staging (the clinic's Brevo account, the sending domain, the key on the server; ADR 0037, ADR 0038), and the set-password and authenticator screens.
- **Bad:** codes for the staging account go to an inbox only the project owner reads. Agents never see them (§3.5).

## Cost
₱0, if the test inbox is a free email account.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
