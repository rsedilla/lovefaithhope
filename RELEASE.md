# Release guide

For the project owner. What to do, in plain words, when the live site is updated, breaks, or must be brought back from a backup. The exact commands are in `infra/README.md`; this guide says which section, in what order, and what a person must check. The rules are in `SKILL.md` §2.

**Always:**
- One command at a time, in the hPanel web console. Wait for the prompt before the next one.
- You type or paste every password and key yourself. None goes in chat, a screenshot or this file.
- If a line does not say what the guide says it should, stop and send it to the Chief AI. The backup jobs never print a password, a key or a family's data, so their lines are safe to send.

**Where things stand (2026-12-26):** staging runs every change on its own. The live address still shows the "coming soon" page. The backup jobs are built but have never run on the server.

## 1. Before the live site opens for the first time
Follow `infra/README.md` section 3. Its checklist must be complete first: QA's GO, the written approvals of the clinic owner and the project owner, and backups that run with one restore test passed.

## 2. Put a new version on the live site
Needs QA's GO and the clinic's approval (`SKILL.md` §2.16). In quiet hours, follow "Production's release" in `infra/README.md` section 5:
1. Make the extra backup. It must end with `pre-deploy backup: done`. **No backup, no release.**
2. Put in the new version, run the database changes, start it.
3. Do the checks in `infra/README.md` section 4.
4. Add a line to "Releases" below.

If a check fails, go back to the old version (next section) first and look for the cause after.

## 3. Go back to the old version
Follow "Roll back" in `infra/README.md` section 5. This changes the site, not the data: nothing a family saved is lost, and database changes stay. **Do not restore a backup to undo a bad release.** A restore loses everything saved since the backup.

## 4. The backup alert
The uptime monitor alerts you when no good backup has been reported for 26 hours. It means one of these:
- the backup failed, or the whole server is down;
- the backup is fine, but the monthly restore test failed or is more than 35 days old;
- the backup is fine, but the monitor could not be reached.

What to do, the same day:
1. Open the site. If it is down, go to section 6 first.
2. Read the last nights' lines (`infra/README.md` 8.5, "What the last nights did"). The table there says what each line means.
3. Send the lines to the Chief AI. Never set up the backup store again (`init`) to make an error go away.

## 5. Bring the data back from a backup
Only when the live data is lost or wrong, and together with the Chief AI. **Everything saved after the backup is lost**, up to 24 hours or more if you pick an older one.

1. Write down what is wrong and since when. That decides which backup to use.
2. Follow `infra/README.md` 8.6. The backup goes into a new, empty database beside the old one, so nothing is deleted.
3. **Before the site opens, do again what happened after the backup's time.** An old copy brings back what was undone since. Go through this list with the clinic owner, using emails, messages, the paper calendar and, if it can still be read, the old database:

   | What comes back | What to do again |
   |---|---|
   | A family or account that was erased | Erase it again, first of all |
   | A parent's link to a child that was ended | End it again, before that parent can sign in |
   | An account that was turned off, or a role that was changed | Turn it off or change it again |
   | An old password (someone changed it since) | Each person who changed theirs sets a new one with "Forgot password" |
   | Recovery codes that were already used, or an old set | Staff make a new set in Sign-in settings |
   | Sessions, moves and cancellations made since | Enter them again; tell the families they concern |
   | Payments sent, approved or rejected since | Check them against the clinic's own payment records |

   If an erasure or an ended link can't be done yet, the site stays closed.
4. The restore itself signs everybody out, cancels unused emailed codes and parent invites, and cancels emails that were waiting, so nobody gets one twice. The clinic sends new invites. Because waiting emails are cancelled, the clinic tells families about any change made just before the backup.
5. Ask the clinic's Data Protection Officer or counsel whether the loss must be reported. The breach plan works with 72 hours (PRD §6), counted from when it is known, so ask at once.
6. Add a line to "Real restores" below.
7. The old database still holds families' data. Decide with the Chief AI when it may go.

## 6. The live site is down
1. Try it on mobile data as well. If it opens there, your own internet is the problem.
2. Check in hPanel that the server is running.
3. See what is running:
   ```
   cd /opt/lfh/prod && docker compose ps
   ```
   ```
   cd /opt/lfh/edge && docker compose ps
   ```
4. Did it stop right after a release? Go back to the old version (section 3).
5. Otherwise send what step 3 shows to the Chief AI. Do not delete anything, and do not restore a backup unless the data itself is lost.
6. If it stays down, the clinic answers families by phone and Messenger, and sends today's online families their Zoom link itself.

**If the server itself is lost:** a new server is set up from the password manager and the newest backup (`infra/README.md` 8.6, "On a new server"). The target is to be back within 4 hours (PRD §6). This has not been practised yet.

## 7. Change a password or key
Do this when one may have been seen by someone else, or when a person with access leaves. Put the new value in the password manager at once.

| What | How |
|---|---|
| Backblaze key | Make a new key for the same bucket, replace both lines (`infra/README.md` 8.2 step 5), run a backup, then delete the old key at Backblaze |
| Heartbeat address | Make a new check at the monitor, replace the line (8.2 step 5), run a nightly backup by hand |
| Brevo key | Make a new one in Brevo, replace it in `.env`, restart the site, then delete the old one |
| Backup password (`BACKUP_PASSWORD`) | **Never just change the line: the old backups would no longer open.** Only with the Chief AI |
| Database passwords | Only with the Chief AI: they must change in the database and in `.env` together. No tested command for this exists yet |
| `CODE_HMAC_KEY`, `RECOVERY_HMAC_KEY`, `TOTP_ENC_KEY` | Only with the Chief AI: changing one breaks unused codes, recovery codes or everyone's authenticator app |

## 8. Records

### Restore tests
Once a month the server restores the newest backup into a throwaway database by itself. Copy its last line here (`infra/README.md` 8.5).

| Date | Backup used | Result | Written by |
|---|---|---|---|
| none yet | | The job has not run on the server | |

### Releases
| Date | Version (full commit SHA) | Backup made before | Checks | Approved by |
|---|---|---|---|---|
| none yet | | | | |

### Real restores
| Date | Why | Backup used | What was done again | Written by |
|---|---|---|---|---|
| none yet | | | | |
