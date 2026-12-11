# ADR 0042: The code-email wording approval gates Launch 2, not the Launch 1 production start; Launch 1 production answers no account routes

- **Status:** Accepted (2026-12-11): the project owner for Decision 1; the Chief AI for Decision 2, which applies `SKILL.md` §3.1 and which the project owner may overrule.
- **Changes:** `SKILL.md` §3.1 and §16.32; `03 Release Plan (PRD).md` "Done when: Launch 2"; `infra/README.md` §3 (the production gate).
- **Date:** 2026-12-11
- **Deciders:** Project owner (Decision 1). Chief AI (Decision 2).

## Context
- PR #35 (ADR 0038) added a production gate item in `infra/README.md` §3: the clinic / SLP approves the wording of the five code and change-of-email emails (`apps/api/src/notifications/code-emails.ts`, §16.32) before production starts. As written it also blocked the first Launch 1 production start.
- Launch 1 is the public site. It has no logins (§3.1), and the production web build shows no account pages (ADR 0029).
- But the API is the same in both launches, and production always sends email by SMTP (the API refuses any other transport in production). Today production is not started and its edge serves only the holding page, with no `/api/*` route. Once production is started with the real site (`PROD_SITE=site`), as built today, the edge sends every `/api/*` request to the API. A direct request to the sign-up or "forgot password" route would then send a code email, with the draft wording, to any address typed in. That would also let anyone use the site to send unwanted emails.

## Options considered
| Option | Good | Bad |
|---|---|---|
| Keep the wording approval as a Launch 1 gate | Nothing to build. | Launch 1 waits for wording of emails it does not use. The open account routes stay a problem until then. |
| **Move it to Launch 2, and close the account routes on Launch 1 production (chosen)** | Launch 1 does not wait on code-email wording. No code email can leave production before accounts are meant to open, whatever the wording. | A small piece of work to build before the Launch 1 production start. |
| Move it to Launch 2 and leave the routes open | Nothing to build. | Production could send draft-worded code emails to anyone, against §3.1. |

## Decision
1. **The code and change-of-email email wording (§16.32) is approved before accounts open on production (Launch 2), not before the Launch 1 production start.** It moves from the `infra/README.md` §3 list to the PRD "Done when: Launch 2" list.
2. **While accounts are off on production, the API answers none of its account routes** (sign-up, sign-in, codes, "forgot password", set password and the rest of `/api/v1/auth`), so production queues and sends no code email. This applies §3.1 ("Launch 1 has no logins") to the API as well as the web build. It is a Launch 1 production gate item until it is built and tested. How it is built (an API setting, an edge rule, or both) is the developer's proposal, checked by the Architecture Guardian.

## Consequences
- **Good:** the public site can go live without waiting for the code-email wording, and production cannot send any code email before Launch 2.
- **Owed:** the developer builds and tests Decision 2 before the Launch 1 production start. Until then the Launch 1 gate is not met.
- **Not testable yet:** the new §3.1 sentence has no test until Decision 2 is built. Its test then must show that each account route on production, with accounts off, is refused, answers the same way as an unknown route (so it does not reveal that accounts exist), and queues no outbox row; and that the routes Launch 1 needs (`/api/v1/assessment-requests`, `/api/v1/health`) still answer.

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 1: the open routes are a risk once production starts with the real site, not today; what the test must also show | Chief AI |
