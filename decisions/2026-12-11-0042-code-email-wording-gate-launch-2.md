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
2. **While accounts are off on production, the API answers none of its account routes** (sign-up, sign-in, codes, "forgot password", set password and the rest of `/api/v1/auth`), so production queues and sends no code email. This applies §3.1 ("Launch 1 has no logins") to the API as well as the web build. It is a Launch 1 production gate item until it is built and tested. How it is built (an API setting, an edge rule, or both) is the developer's proposal, checked by the Architecture Guardian. Built as Amendment 1 says.

## Amendment 1 (2026-12-16): how Decision 2 is built
Decided by the Chief AI, applying §3.1; the project owner may overrule it.

1. **An allow-list, wider than Decision 2's `/api/v1/auth`.** While accounts are off, the API serves only `/api/v1/health` and `/api/v1/assessment-requests`. The staff and portal routes are closed too: they need a session nobody can have, and a "sign in first" answer would show that accounts exist. A new route stays closed until it is put on the list.
2. **An API setting, `LFH_ACCOUNTS`.** Only `on` turns accounts on; missing or empty is off, and any other value stops the API from starting.
3. **Fixed in the compose files, never read from `.env`:** `off` in `infra/compose.yaml`, `on` in `infra/compose.staging.yaml`. Launch 2 turns production on by a reviewed pull request, after every item on the PRD's "Done when: Launch 2" list that can be met before opening, and always the wording approvals (`SKILL.md` §16.32), privacy readiness (§16.38), QA's GO and the written approvals (§2.16) (`infra/README.md` section 5).
4. **No edge rule.** The API closes the routes itself.
5. **The outbox worker is unchanged.** While accounts have never been on, nothing can queue a code email. If they are turned off after being on, a message already queued still ends by its own rules (`SKILL.md` §8.6, §8.24).

## Consequences
- **Good:** the public site can go live without waiting for the code-email wording, and production cannot send any code email before Launch 2.
- **Owed:** on the production server, the check in `infra/README.md` section 3 before the site opens.
- **Tested by** `apps/api/test/accounts-off.test.ts`, the settings test in `apps/api/test/platform.test.ts` and `infra/test/compose-check.sh`. The test must show that each account route on production, with accounts off, is refused, answers the same way as an unknown route (so it does not reveal that accounts exist), and queues no outbox row; and that the routes Launch 1 needs (`/api/v1/assessment-requests`, `/api/v1/health`) still answer.

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 1: the open routes are a risk once production starts with the real site, not today; what the test must also show | Chief AI |
| 2026-12-16 | Amendment 1: Decision 2 built and tested; allow-list of two routes, API setting `LFH_ACCOUNTS` fixed in the compose files | Chief AI |
