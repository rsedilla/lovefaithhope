# ADR 0060: Two free monitors instead of one paid one

- **Status:** Accepted (2026-12-28): the project owner for Decisions 1 to 3; the Chief AI for Decisions 4 and 5 (how it is set up), which the project owner may overrule.
- **Amends:** ADR 0003 (Monitoring: which service, how often, and the cost). ADR 0058 Decision 8 (which service receives the heartbeat; when it is sent and the 26 hours are unchanged).
- **Changes:** `SKILL.md` §2.19, §2.20; `infra/README.md` 8.1; `RELEASE.md` section 4; the `lfh-deploy` runbook; the cost estimate in `decisions/README.md`.
- **Date:** 2026-12-28
- **Deciders:** Project owner. Chief AI (Decisions 4 and 5).

## Context
- ADR 0003 chose UptimeRobot Solo (paid), checking the site every minute. ADR 0058 added a heartbeat: the nightly backup calls a secret address, and no call in 26 hours is an alert. It left one check open: whether the chosen plan includes heartbeats.
- The project owner asked whether the checks could be done by hand, as in another of their projects, and then chose free services.

## Options considered
- **By hand:** ₱0, but someone must look at the site and the backup every day, and a day nobody looked is the same as a good day. Not chosen.
- **UptimeRobot Solo, US$10 a month (US$9 paid yearly):** checks every minute. Not chosen: the owner prefers no monthly cost, and a clinic can still take calls during an outage.
- **Two free services (chosen):** UptimeRobot Free for the site, Healthchecks.io for the heartbeat.

## Decision
1. **UptimeRobot Free** checks `/` and `/api/v1/health` on production, every 5 minutes (its free interval). Its terms allow commercial and business use.
2. **Healthchecks.io, Hobbyist plan (free),** receives the backup heartbeat and alerts after 26 hours without a call (§2.19). Its FAQ gives a company's own infrastructure as an example of allowed use of this plan.
3. **The clinic owns both accounts.** One free account per service for this clinic.
4. **The 26 hours are set** as a period of 1 day and a grace time of 2 hours.
5. **Alerts reach both the clinic owner and the project owner** (ADR 0003, unchanged). Healthchecks.io can send to several email addresses. UptimeRobot Free has no extra seats for people who only receive alerts, so its account uses a mailbox both can read, or one that forwards to both. A test alert must reach both: from Healthchecks.io before production starts, and from UptimeRobot on the day it starts, because its checks need the live site.

## Consequences
- Good: ₱630 a month less in the estimate, and the backup alert no longer depends on which paid plan is bought.
- Bad: an outage can be up to about 5 minutes old before the first alert, instead of about 1 minute, and a shorter one can be missed.
- Bad: two accounts to look after instead of one, and free plans can change. Moving is small: the site checks are typed again, and the heartbeat is one line in the server's `.env` (`BACKUP_HEARTBEAT_URL`).
- Neither service gets family data. UptimeRobot sees our public addresses. Healthchecks.io sees the time of each call and the server's IP address; the call carries no data (ADR 0058 Decision 8). Healthchecks.io says it stores its data at Hetzner. Both hold the email addresses that receive alerts.

## Cost
₱0 a month. The estimate falls from about ₱1,250 to about ₱610 a month (`decisions/README.md`).

## Follow-ups / open questions
- **Project owner, with the clinic, at server set-up:** make the two accounts (`infra/README.md` 8.1). Read the free plans' limits again on that day.
- **Counsel:** ADR 0004's processor table now has a Healthchecks.io row; the country where it keeps its data is not confirmed yet.

## Sources (read 2026-12-28)
- UptimeRobot plans: https://uptimerobot.com/pricing/ · terms (business use): https://uptimerobot.com/terms/
- Healthchecks.io plans: https://healthchecks.io/pricing/ · FAQ (accounts, several email addresses, hosting): https://healthchecks.io/faq/ · period and grace time: https://healthchecks.io/docs/configuring_checks/ · privacy: https://healthchecks.io/privacy/

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI |
