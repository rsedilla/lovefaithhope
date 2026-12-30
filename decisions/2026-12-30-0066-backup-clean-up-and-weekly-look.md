# ADR 0066: The backup clean-up leaves nothing behind, and a person looks at the backup store every week

- **Status:** Accepted (2026-12-30): the project owner for Decision 1; the Chief AI for Decisions 2 to 5, which the project owner may overrule. The weekly look starts with the live backups, which are not set up yet.
- **Amends:** ADR 0058 (the nightly clean-up: how much unused data may stay). Settles two follow-ups of ADR 0062.
- **Changes:** `SKILL.md` §2.18, §10.15 and §16.93 (c) and (d); `infra/backup/lfh-backup.sh` and its tests; `infra/README.md` 8.5; `RELEASE.md` section 4; the PRD; the `lfh-deploy` runbook.
- **Date:** 2026-12-30
- **Deciders:** Project owner. Chief AI (Decisions 2 to 5).

## Context
- **Who looks (§16.93 (c)).** Someone who controls the server holds the key that can remove (hide) every backup, and the heartbeat address, so the alert (§2.19) may stay silent. Looking from the Backblaze account is the only check that does not go through the server. A removed backup can be recovered for 14 days (ADR 0062), so a look must come well inside that time.
- **What the clean-up leaves (§16.93 (d)).** When old backups are removed, restic by default accepts up to 5% unused data in the store. Part of a removed backup could then stay with no end date, and "up to 12 months" (§10.15) was not exact.

## Options considered
**Who looks, and how often**
- **The project owner, every week (chosen):** leaves about 7 days to recover.
- **The project owner, every 2 weeks:** less work, but leaves almost no time to recover.
- **The clinic owner, every week:** she owns the account, but it is one more technical task for her now.

**What the clean-up leaves**
- **restic's default, up to 5%:** less data moved, but no end date for what stays.
- **None, `--max-unused 0` (chosen):** more data is downloaded and uploaded again at each clean-up. Expected to be small for this database; not measured yet.

## Decision
1. **The project owner looks at the backup store from the Backblaze account every Monday, until the handover to the clinic (§16.4).** After that, the clinic owner or someone she names does it.
2. **What the look checks:** last night's backup is there, and the older ones have not disappeared. If something is wrong, the Chief AI is told the same day and nothing is deleted.
3. **If the person will be away for more than a week,** someone else who may use the account looks in their place.
4. **The nightly and pre-deploy clean-up passes `--max-unused 0`,** so no data of a removed backup is left in the store on purpose.
5. **What may be told to families:** erased data stays in the backups for up to 12 months, then about 14 days more. This holds while the nightly job runs. If backups stop, no old one is removed, so data stays longer; the alert is there for that.

## Consequences
- Good: an attack that hides the backups and keeps the alert quiet should be seen with about a week left to recover.
- Good: clinic questions 105 (g) and 108 can be sent as they are written.
- Bad: a weekly task by hand. A missed Monday leaves almost no time to recover, and nothing warns that it was missed.
- Bad: restic cleans up only in a run that removes a backup. If a clean-up is cut off after the old backup is gone, its leftover data stays until the next clean-up that finishes. A cut-off clean-up fails the job, so no heartbeat goes out that night.
- Bad: each clean-up may take longer. It has a limit of 30 minutes; past that the job fails, and the new backup is safe.
- The files restic replaces are also only hidden for 14 days, so the stored size may be a little larger.

## Cost
₱0 more expected: the first 10 GB at Backblaze are free. The size is checked after the first weeks (ADR 0062).

## Follow-ups / open questions
- **Chief AI, before server set-up:** the exact steps of the weekly look, tried on the real account, in `RELEASE.md` section 4.
- **Chief AI and project owner, in the first weeks of live backups:** how long the clean-up takes and how much is stored.
- **Still open in §16.93:** (a) the clinic owner agrees to the 14 days; (b) the tests of the key.

## Sources (read 2026-12-30)
- restic, removing backups and `--max-unused`: https://restic.readthedocs.io/en/stable/060_forget.html
- restic 0.20.0 source, the version we use: https://github.com/restic/restic/blob/v0.20.0/cmd/restic/cmd_forget.go (`forget` takes the option and cleans up only after removing a backup) · https://github.com/restic/restic/blob/v0.20.0/cmd/restic/cmd_prune.go (default 5%) · https://github.com/restic/restic/blob/v0.20.0/internal/repository/prune.go (with 0, every partly used file is rewritten)

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-30 | First version | Chief AI |
