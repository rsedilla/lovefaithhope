# ADR 0059: The approval of how long data is kept is split by launch

- **Status:** Accepted (2026-12-26): the project owner.
- **Changes:** `SKILL.md` §10.9, §10.11, §16.27 and §16.59 (when each approval is due); `03 Release Plan (PRD).md` "Done when: Launch 1" and "Done when: Launch 2"; `infra/README.md` §3 and Notes; `db/data-model.md` 6; `clinic-questions.md` item 103 (new).
- **Date:** 2026-12-26
- **Deciders:** Project owner.

## Context
- Every retention period is a placeholder until the clinic and counsel approve it (`SKILL.md` §10.11, §16.27, §16.59). The note on the first migrations (`STATUS.md`, PR #8) said "Not for production until retention periods are approved", without saying which launch it holds back.
- **Launch 1** is the public site. Accounts are off on production (§3.1) and a request sent through the form is emailed, not stored, so the database holds no family data. The web server's access logs do hold visitors' IP addresses, for 14 days, from the first day the site is open (§10.9).
- **Launch 2** opens accounts. From then on the database holds families' and children's details, bookings and payment screenshots.

## Options considered
| Option | Good | Bad |
|---|---|---|
| All periods approved before Launch 1 | One approval round. | The public site waits for decisions about data it does not hold. |
| **Split by launch (chosen)** | Each launch waits only for the data it holds. | Two approval rounds; the second must not be forgotten. |

## Decision
1. **Before Launch 1 opens on production:** the clinic and counsel approve keeping the visitor access logs for 14 days (§10.9), or give another period.
2. **Before accounts open on production (Launch 2), and before production's database holds any family data by any route:** the clinic and counsel approve every other retention period (§16.27, §16.59), and the job that applies them (`lfh.run_retention()`) runs.
3. The first migrations' note is read this way: it holds back Launch 2, not Launch 1.

No period is approved by this record. Who approves is unchanged: the clinic and counsel.

## Consequences
- Good: Launch 1 does not wait for the family-data periods.
- Bad / accepted: nothing in the code stops Launch 2 from opening without the second approval. It is an item on the PRD's "Done when: Launch 2" list, which is met before the reviewed pull request that turns accounts on (ADR 0042 Amendment 1).
- The privacy notice still has to be published, reviewed by counsel, before Launch 1 (PRD); it has to cover the visitor logs.

## Cost
None.

## Follow-ups / open questions
- **Clinic + counsel, before Launch 1:** the visitor logs (`clinic-questions.md` item 103).
- **Clinic + counsel, before Launch 2:** all other periods (§16.27, §16.59).

## Sources
- `SKILL.md` §3.1, §10.9, §10.11, §16.27, §16.59; ADR 0003 (Logs); ADR 0042 and its Amendment 1; ADR 0058.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-26 | First version | Chief AI |
