# ADR 0062: A removed backup can be recovered for 14 days, and the server's key can't delete for good

- **Status:** Accepted (2026-12-28): the project owner for Decisions 1 and 2; the Chief AI for Decisions 3 to 6 (how it is set up and tested), which the project owner may overrule. The clinic owner and counsel must still agree to the 14 days before backups hold family data (§16.93, `NEEDS CLINIC / COUNSEL REVIEW`).
- **Amends:** ADR 0003 (Backups: how long a removed backup stays). ADR 0058 (Consequences: the accepted risk that the server's key can remove every backup; Decision 9: what the key may do).
- **Changes:** `SKILL.md` §2.18, §10.15, §16.27, §16.93; `infra/README.md` 8.1, 8.3 and 8.5; `infra/env/prod.env.example` (a comment); `RELEASE.md` sections 4, 7 and 8; the PRD; `db/data-model.md` 6.1; `clinic-questions.md` item 108; the `lfh-deploy` runbook.
- **Amended by:** ADR 0063 (2026-12-28): where this record says counsel, the clinic owner decides.
- **Followed by:** ADR 0066 (2026-12-30): who looks at the store and how often, and a clean-up that leaves no unused data.
- **Date:** 2026-12-28
- **Deciders:** Project owner. Chief AI (Decisions 3 to 6).

## Context
- The nightly job removes old backups, so the server holds a key that can remove backups. Someone who controls the server could remove all of them (ADR 0058, Consequences).
- Through Backblaze's S3-compatible address, a file deleted by name is only hidden. A setting on the bucket (its lifecycle rule) decides how long a hidden file stays before Backblaze deletes it. Until now the plan was "Keep only the last version of the file", about one day.
- Keeping removed files longer gives more time to notice and recover. It also keeps an erased family's data that much longer, on top of the up to 12 months of §10.15.

## Options considered
- **About 1 day (the plan until now):** the shortest extra time for erased data, but a weekend is enough to lose every backup.
- **14 days (chosen):** covers a holiday or a missed alert.
- **30 days:** safest against a break-in, about a month more for erased data.

## Decision
1. **A removed backup can be recovered for 14 days.** After that Backblaze deletes it for good. (Backblaze applies the rule once a day, so in practice about 14 to 15 days.)
2. **The server's key can't permanently delete files.** Otherwise someone on the server could skip the 14 days.
3. **The bucket's setting** is "Keep prior versions for this number of days", with 14.
4. **The key** is limited to the one bucket and holds only what the backup jobs need: `listBuckets`, `readBuckets`, `listFiles`, `readFiles`, `writeFiles`. It never holds `deleteFiles` (deletes one version for good), `writeBuckets` or `writeBucketLifecycleRules` (either can change the 14 days), `bypassGovernance`, or `writeKeys` (can make a stronger key). If the jobs need another one, it is added only after a check that Decision 2 still holds.
5. **Only the Backblaze account itself can change the setting or recover files.** Its sign-in uses two steps and is kept in the password manager. The account's master key is never put on the server.
6. **Tested before backups hold family data,** on the real bucket with a harmless file, by the project owner with the Chief AI: (a) with this key, two backups and a restore test pass, then restic really removes one backup and its data (`forget` with `--prune`; since ADR 0066 a separate `prune`, and no data file that no backup uses may be left), and the check of the store still passes. Two nightly runs alone prove nothing here: the job keeps every backup of the last 3 days, so they remove nothing; (b) with this key, deleting one version for good is refused; (c) with this key, changing the bucket's setting is refused; (d) a file the key removed is recovered from the Backblaze account. The date and result go in `RELEASE.md`. If (a) fails, or (b) or (c) is not refused, no family data goes into the backups and the question comes back to the project owner. **A replaced key passes (b) and (c) again** before the old one is deleted, because a backup also works with a key that can delete for good.

## Consequences
- Good: someone who takes over the server can hide every backup, but we have 14 days to get them back.
- Bad: an erased family's data can stay about 14 days longer, on top of the up to 12 months (§10.15). The privacy notice must allow for both.
- Bad: 14 days help only if someone notices. A person who controls the server also holds the heartbeat address, so the alert (§2.19) may stay silent. Looking at the store from the Backblaze account is the only check that does not go through the server; how often someone does that is a follow-up (decided 2026-12-30: every week, ADR 0066).
- This protects the backups from being deleted, not from being read: the server also holds the key and the password that open them (unchanged).

## Cost
₱0 more expected: the first 10 GB at Backblaze are free. Removed files count while they are kept; the size is checked after the first weeks.

## Not known yet
- Backblaze's pages do not say which rights its console gives a "Read and Write" key, or whether the console can leave out `deleteFiles`. Its API can (`b2_create_key` takes a list of rights). The exact steps are written and tried before the key is made (`infra/README.md` 8.1).
- Backblaze says `writeBuckets` can't be given to a key limited to one bucket. It does not say so for `writeBucketLifecycleRules`, so test (c) decides, not the page.
- restic's pages do not say whether removing old backups works with such a key. Backblaze says deleting by name needs only `writeFiles`, and restic says it only hides files there. Test (a) decides.

## Follow-ups / open questions
- **Clinic owner, with counsel, before backups hold family data (§16.93):** do they agree to the 14 days? `clinic-questions.md` item 108.
- **Chief AI, before server set-up:** the exact steps to make the key, to run the tests of Decision 6 and to recover removed files, in `infra/README.md` section 8.
- ~~**Chief AI proposes, project owner decides, before backups hold family data (§16.93 (c)):** who looks at the store from the Backblaze account, and how often.~~ Decided 2026-12-30 (ADR 0066): the project owner, every Monday until the handover.
- ~~**Chief AI, before counsel is asked about item 105 (g) or 108 (§16.93 (d)):** when old backups are removed, restic by default may leave a small part of their data in the store (up to 5% unused, `--max-unused`), so "up to 12 months" is not exact. Check whether the job should pass `0`. A change to `infra/backup/lfh-backup.sh`, not part of this decision.~~ Decided 2026-12-30 (ADR 0066): yes.

## Sources (read 2026-12-28)
- Backblaze: rights of a key https://www.backblaze.com/docs/cloud-storage-application-key-capabilities · the S3 address and its rights https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys · lifecycle rules https://www.backblaze.com/docs/cloud-storage-lifecycle-rules · making a key by API https://www.backblaze.com/apidocs/b2-create-key
- restic: https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html · https://restic.readthedocs.io/en/stable/060_forget.html

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI |
| 2026-12-28 | Guardian run 1: a real removal in test (a), tests again for a replaced key, the two follow-ups are gates in §16.93 | Chief AI |
| 2026-12-30 | Follow-ups (c) and (d) of §16.93 settled by ADR 0066 | Chief AI |
