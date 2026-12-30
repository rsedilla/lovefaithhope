# ADR 0058: How the backup, the restore test and a real restore work

- **Status:** Accepted (2026-12-26): the project owner asked for the backups to be built; the Chief AI for how it is carried out (Decisions 1–10), which the project owner may overrule.
- **Amends:** ADR 0003 (Backups and restore test: how it runs; where is unchanged; what is kept gains the last 3 days, Decision 4). ADR 0033 (what `lfh_owner` may run: adds the restore, Decision 6).
- **Changes:** `SKILL.md` §2.7, §2.9, §2.18, §2.19, §4.7, §16.93 and §16.94 (new); `infra/`; `RELEASE.md` (new); the `lfh-deploy` runbook; CI.
- **Date:** 2026-12-26
- **Deciders:** Project owner (build it). Chief AI (Decisions 1–10).

## Context
- ADR 0003 decided what is backed up (nightly `pg_dump -Fc`, encrypted by restic, in Backblaze B2; 14 daily, 8 weekly, 12 monthly), the extra dump before a production deploy, the monthly restore test and the alert. None of it was built, and production cannot start without it (`infra/README.md` §3).
- A `pg_dump` holds no logins and no server keys. A restore therefore needs `infra/bootstrap.sql` and the passwords and keys in the owner's password manager.
- Restoring an old copy also brings back things that must not come back: sessions that were ended, codes, emails already sent, families erased since, and parent links ended since.

## Options considered
- **A container that runs all the time and waits for night:** what ADR 0003 pictured. It holds the backup secrets in a running container all day, and a stuck clock inside it is hard to see.
- **One-shot jobs started by a systemd timer (chosen):** the same pattern as `migrate` and the staging update. A missed night (server off) runs at the next start, and the log is in `journalctl`.
- **A fourth image for the backup:** cleaner on paper, but the registry, CI and the staging update would all have to learn it. Not chosen: the `migrate` image already has the right PostgreSQL 18 tools.
- **A separate alert email from the server:** needs the server to be alive and Brevo to work. Not chosen: a "heartbeat" at the uptime monitor also notices when the whole server is down.

## Decision
1. **Same image, own services.** The `migrate` image also holds restic (a pinned version, checked by `sha256`) and the backup script. `compose.yaml` gets one-shot services in the `jobs` profile, never started by `up`. Each gets only the names it needs (ADR 0026 Decision 5). The backup job connects as `lfh_backup` and nothing else.
2. **Network.** The jobs sit on the internal `db` network and on their own outgoing network, used by nothing else. PostgreSQL stays only on `db` (§2.10). They publish no port.
3. **Production only.** The jobs refuse to run unless `LFH_ENV=prod` (§2.18). The backup store is set up once by its own command; the nightly job never creates one, so a mistyped address fails loudly instead of starting an empty store.
4. **Nightly at 02:30 Manila time.** The dump streams straight into restic, so no plain copy touches the disk, and a failed dump makes no backup. Then old snapshots are removed (14 daily, 8 weekly, 12 monthly as before, and new: every backup of the last 3 days stays) and the store is checked. Without the 3 days, a second backup on one day would replace the first, and the last backup of a damaged database would remove that night's good one. The dump before a deploy is the same command with another label. **Amended 2026-12-30 (ADR 0066):** the clean-up runs every time, leaves no unused data, and fails the job when old data files can't be removed.
5. **The restore test is a real restore.** Monthly, by timer: the job starts a throwaway PostgreSQL inside its own container (no network port), runs `infra/bootstrap.sql` with throwaway passwords, restores the newest snapshot by the same code as a real restore, checks it, and is removed with its data. It never connects to the live database. It prints counts and dates only, never a row. The date and result go in `RELEASE.md` (§2.19).
6. **A real restore** is a separate one-shot service, the only one of these holding the `lfh_owner` password, started only by a person, with a typed confirmation. It refuses a database that already holds our tables, so it can never overwrite one. It runs as `lfh_owner`, which §4.7 now names.
7. **After a restore, before the site opens,** the same command ends every session, makes unused sign-in codes and open parent invites unusable (an invite the clinic cancelled after the backup would work again), and cancels outbox rows not sent yet, except reminders whose time is still ahead, so nobody gets an email twice (§15.9). Nothing in a history table is deleted (§12.13). `RELEASE.md` tells the person restoring to do again, from the time of the backup on, every family erasure and every ended parent link, and what else an old copy brings back, old email addresses first (the full list is there). Reminders are kept because cancelling them would leave families with none; so the calendar is corrected before the mail worker runs. If accounts have ever been on, or the backup holds any family data, this needs a way for staff to work while families are out and no email goes. None exists: §16.94, a gate for Launch 2. **Amended 2026-12-28 (ADR 0061):** staff-only mode, then each family released after a check (§3.25); not built.
8. **One alert covers all of it.** After a night where the dump, the clean-up, the check and the newest snapshot's age are all good, and a restore test passed in the last 35 days, the job calls a secret heartbeat address at the uptime monitor. No call within 26 hours means an alert (§2.19). The call carries no data. The address is a server secret. A first restore test is therefore needed before the first good heartbeat. **Amended 2026-12-28 (ADR 0060):** the heartbeat goes to Healthchecks.io.
9. **Backblaze through its S3-compatible address,** as restic's own documentation recommends, with a key limited to the one bucket (amended 2026-12-28, ADR 0062: one that can't delete for good). The region stays the owner's (§16.7; decided 2026-12-28: EU Central, ADR 0004 Amendment 1).
10. **Logs** hold names of steps, counts, sizes and times: no password, key, store address, heartbeat address or row (§1.11, §10.8).

## Consequences
- Good: production's backup gate can be met; a restore is one tested command, not a page of steps typed under stress.
- Good: no new image, service or company beyond ADR 0003.
- Bad / accepted risk: the same key that writes backups can remove them, so someone who controls the server could delete them. A Backblaze setting can keep removed files for some days, but it also keeps erased families' data that much longer. Open: §16.93. **Decided 2026-12-28 (ADR 0062):** 14 days, and a key that can't delete for good.
- Bad: up to 24 hours of changes are lost in a restore (PRD §6).
- The restic password is needed to open any backup. If it is lost, the backups are lost.
- Not tested on the development PC with the real restic: the project owner chose not to download it there (2026-12-26). The tests there use a stand-in, with real PostgreSQL dumps and restores. CI runs the real restic in the real image, against a local store. Backblaze itself is first used on the server.

## Cost
₱0 a month expected: the first 10 GB at Backblaze are free (then US$6.95 per TB), and downloads of up to 3 times the stored amount are free. The uptime monitor is already in the estimate (`decisions/README.md`); whether the chosen plan includes heartbeats is not confirmed and must be checked before buying. Settled 2026-12-28 (ADR 0060): the heartbeat goes to Healthchecks.io, free.

## Follow-ups / open questions
- **Project owner:** Backblaze account and bucket, in EU Central (§16.7, ADR 0004 Amendment 1); the two free monitor accounts (§2.20, ADR 0060).
- **Before Launch 2:** §16.94, staff working on a restored database while families are shut out. The way is decided (ADR 0061, §3.25); it is not built, and some points are open.
- **Counsel, before backups hold family data:** Backblaze's data processing agreement (§16.36).
- ~~**Project owner, with the clinic and counsel:** §16.93, how long removed backups can still be recovered.~~ Decided 2026-12-28 by the project owner: 14 days (ADR 0062). The clinic and counsel must still agree before backups hold family data.
- **Clinic + counsel:** erased data stays in backups up to 12 months (§10.15, §16.27), unchanged. Since 2026-12-28 about 14 days more (ADR 0062).

## Sources (read 2026-12-26)
- restic: https://github.com/restic/restic/blob/master/doc/030_preparing_a_new_repo.rst (Backblaze through S3), `040_backup.rst` (backup from a command), `060_forget.rst`
- Backblaze prices: https://www.backblaze.com/cloud-storage/pricing · key rights: https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys · lifecycle rules: https://www.backblaze.com/docs/cloud-storage-lifecycle-rules
- UptimeRobot heartbeats (1 minute to 31 days, GET or POST to a unique address): https://uptimerobot.com/cron-job-monitoring/

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-26 | First version | Chief AI |
| 2026-12-26 | Guardian run 1: Decision 7 (why reminders stay, §16.94), follow-ups | Chief AI |
| 2026-12-26 | Guardian run 2: Decision 7, the stop condition is family data, not whether accounts are on now | Chief AI |
| 2026-12-28 | Decision 9 and follow-ups: the region is decided (ADR 0004 Amendment 1) | Chief AI |
| 2026-12-28 | Cost and follow-ups: the heartbeat goes to Healthchecks.io (ADR 0060) | Chief AI |
| 2026-12-28 | Decision 7 and follow-ups: staff-only mode is decided (ADR 0061) | Chief AI |
| 2026-12-28 | Decision 9, Consequences and follow-ups: removed backups stay 14 days, a key that can't delete for good (ADR 0062) | Chief AI |
| 2026-12-30 | The clean-up leaves no unused data on purpose, and a weekly look at the store (ADR 0066) | Chief AI |
