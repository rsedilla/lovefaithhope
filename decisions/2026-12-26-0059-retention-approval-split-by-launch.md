# ADR 0059: The approval of how long data is kept is split by launch

- **Status:** Accepted (2026-12-26): the project owner for the split (Decision 1); the Chief AI for how it is carried out (Decision 2), which the project owner may overrule.
- **Changes:** `SKILL.md` §10.9, §10.11, §16.27 and §16.59 (when each approval is due) and §16.95 (new); `03 Release Plan (PRD).md` "Done when: Launch 1" and "Done when: Launch 2"; `infra/README.md` §3, §5 and Notes; `db/data-model.md` 6; the `lfh-deploy` runbook; `clinic-questions.md` items 103 to 105 (new); a pointer in ADR 0003.
- **Amended by:** ADR 0063 (2026-12-28): where this record says counsel, the clinic owner decides.
- **Date:** 2026-12-26
- **Deciders:** Project owner (Decision 1). Chief AI (Decision 2).

## Context
- Every retention period is a placeholder until the clinic and counsel approve it (`SKILL.md` §10.11, §16.27, §16.59). The note on the first migrations (`STATUS.md`, PR #8) said "Not for production until retention periods are approved", without saying which launch it holds back.
- **Launch 1** is the public site. Accounts are off on production (§3.1) and a request sent through the form is emailed, not stored, so the database holds no family data. The web server's access logs do hold visitors' IP addresses, for 14 days, from the first day the site is open (§10.9). The web server's own error log, kept by size and not by days, may hold some too.
- **Launch 2** opens accounts. From then on the database holds families' and children's details, bookings and payment screenshots.

## Options considered
| Option | Good | Bad |
|---|---|---|
| All periods approved before Launch 1 | One approval round. | The public site waits for decisions about data it does not hold. |
| **Split by launch (chosen)** | Each launch waits only for the periods of the data the website itself starts to keep. | Two approval rounds; the second must not be forgotten. |

## Decision
1. **The split (project owner):** the visitor logs are approved before Launch 1 opens on production; how long families' data is kept (records, bookings, payment screenshots) is approved before Launch 2. The first migrations' note therefore holds back Launch 2, not Launch 1.
2. **How it is carried out (Chief AI):**
   - **Counsel approves with the clinic.** The question put to the project owner named only the clinic; §10.11 and §16.27 already asked for both. The tag in §10.9 named only the clinic and is corrected.
   - **"Families' data" means every period in §16.27 and §16.59** other than the visitor logs, and the approval also comes before production's database holds any family data by any route, not only before accounts open.
   - **The job that applies the periods (`lfh.run_retention()`) is ready to run nightly from the day accounts open.** An approved period that nothing applies protects nobody.
   - **A second answer before Launch 1: how long the clinic keeps the request emails (§16.95).** The project owner was asked only about the visitor logs. It is added because these emails start with Launch 1 and the privacy notice, which counsel reviews before then, must say how long they are kept.

No period is approved by this record.

## Consequences
- Good: Launch 1 does not wait for the family-data periods.
- Bad / accepted: nothing in the code stops Launch 2 from opening without the second approval. It is on the PRD's "Done when: Launch 2" list, and this record adds it to the approvals that are always needed before the pull request that turns accounts on (`infra/README.md` section 5; ADR 0042 Amendment 1 named the others).
- **Outside this split:** request emails. From Launch 1 a family's name, phone number, email, who the help is for, the age range, the service, online or face-to-face, and their message sit in the clinic's inbox, and a record of the email at Brevo. The website keeps no copy. How long the clinic keeps them is open (§16.95); Brevo's log is part of §16.36.
- The privacy notice still has to be published, reviewed by counsel, before Launch 1 (PRD); it has to cover the visitor logs and the request emails.

## Cost
None.

## Follow-ups / open questions
- **Clinic + counsel, before Launch 1:** the visitor logs (`clinic-questions.md` item 103); the request emails (§16.95, item 104).
- **Chief AI, with the next real change to `infra/caddy/Caddyfile`:** its comment still names only the clinic for the 14 days. Changing it alone would make staging reinstall the file for a comment (§2.24).
- **Clinic + counsel, before Launch 2:** all other periods (§16.27, §16.59; `clinic-questions.md` item 105 asks about those not asked before; the full list is data model 6.1).

## Sources
- `SKILL.md` §3.1, §10.9, §10.11, §16.27, §16.59; ADR 0003 (Logs); ADR 0042 and its Amendment 1; ADR 0058.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-26 | First version | Chief AI |
| 2026-12-26 | Guardian run 1 and 2: who decided what, request emails, the approvals always needed before accounts | Chief AI |
