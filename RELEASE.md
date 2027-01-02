# Release guide

For the project owner. What to do, in plain words, when the live site is updated, breaks, or must be brought back from a backup. The exact commands are in `infra/README.md`; this guide says which section, in what order, and what a person must check. The rules are in `SKILL.md` §2.

**Always:**
- One command at a time, in the hPanel web console. Wait for the prompt before the next one.
- You type or paste every password and key yourself. None goes in chat, a screenshot or this file.
- If a line does not say what the guide says it should, stop and send it to the Chief AI. The backup jobs never print a password, a key or a family's data, so their lines are safe to send.

**Where things stand (2026-12-26):** staging runs every change on its own. The live address still shows the "coming soon" page. The backup jobs are built but have never run on the server.

## 1. Before the live site opens for the first time
The order of work, with who does each step, is in `go-live-checklist.md`. Follow `infra/README.md` section 3. Its checklist must be complete first: QA's GO, the written approvals of the clinic owner and the project owner, and backups that run with one restore test passed.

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
Healthchecks.io alerts you when no good backup has been reported for 26 hours. It means one of these:
- the backup failed, or the whole server is down;
- the backup is fine, but the monthly restore test failed or is more than 35 days old;
- the backup is fine, but data of removed backups could not be cleaned up;
- the backup is fine, but the monitor could not be reached.

What to do, the same day:
1. Open the site. If it is down, go to section 6 first.
2. Read the last nights' lines (`infra/README.md` 8.5, "What the last nights did"). The table there says what each line means.
3. Send the lines to the Chief AI. Never set up the backup store again (`init`) to make an error go away.
4. If backups are missing, or someone may have got into the server, tell the Chief AI at once: removed backups can be recovered for only 14 days, and only from the Backblaze account (`backblaze-setup.md` part 5).

### Every Monday: look at the backup store
Starts when the live backups start (`SKILL.md` §2.18, ADR 0066). The project owner does it until the handover, then the clinic owner or someone she names. Put a weekly reminder in your calendar. If you will be away for more than a week, ask someone else who may use the account to look. This check matters because it does not go through the server: someone who got into the server could remove the backups and keep the alert quiet.

1. Sign in at Backblaze yourself, not from a link in an email.
2. Check that last night's backup is there and that the older ones have not disappeared. It is normal that the job replaces and hides files, sometimes many, when it cleans up. The exact steps are in `backblaze-setup.md` part 4; they are a draft until they were tried on the real account.
3. If something looks wrong, tell the Chief AI the same day. Delete nothing and change no setting.

## 5. Bring the data back from a backup
Only when the live data is lost or wrong, and together with the Chief AI. **Everything saved after the backup is lost**, up to 24 hours or more if you pick an older one.

1. Write down what is wrong and since when. That decides which backup to use.
2. Follow `infra/README.md` 8.6. The backup goes into a new, empty database beside the old one, so nothing is deleted.
3. **Before the site opens to families, do again what happened after the backup's time.** An old copy brings back what was changed or undone since. Go through this list with the clinic owner, using emails, messages, the paper calendar and, if it can still be read, the old database. First the ones that can show a family's data to the wrong person:

   | What comes back | What to do again |
   |---|---|
   | An erased family or account | Erase it again, first of all. **No screen or tested command yet** |
   | A parent's link to a child that was ended | End it again |
   | An old email address of staff, or of a contact who has no account | The old mailbox would get sign-in codes, booking emails and Zoom links. The clinic can correct a contact's address. **No way yet for a staff account's** |
   | An account that was turned off, or a changed role | Turn it off or change it again. **No screen yet** |
   | A staff member's old password, old authenticator phone, used or old recovery codes | They work again, for whoever has them. **No way yet to keep them out before the site opens for staff** (`SKILL.md` §16.94) |
   | A child request that was refused or withdrawn | Refuse or withdraw it again |
   | An old Zoom link | Enter the new one again |

   Then the rest, which is missing or old after a restore:

   | What | What to do |
   |---|---|
   | Sessions booked, moved or cancelled since | Correct the calendar **before any email goes out**: a kept reminder would name a session that no longer exists. Tell the families |
   | Payments sent, approved or rejected | Check them against the clinic's own payment records |
   | New families, children and links; corrected relationships; corrected names and phones of contacts who have no account | Enter or correct them again |
   | Attendance, services opened or closed for a client, AAC requests | Enter them again |
   | Working hours and time off | Correct them before families can book |

   Last, for each person, when the clinic lets them back in (`SKILL.md` §3.25). **Not built yet:**

   | What | What to do |
   |---|---|
   | The email address of a parent with an account | Check it, and correct it if it is an old one. Only the parent can change it at any other time |
   | Their links to children | Check them |
   | Their old password | The parent sets a new one |
   | Their name and phone, if corrected since | The parent corrects them after signing in |
   | A parent account made since the backup | It is gone. Send a new invite after the release |
   | Online-session consents given or withdrawn, and privacy requests | Ask the family again; never enter a consent from memory |

   A family that is not back yet gets no reminder and no Zoom link. The clinic calls every family with a session soon.

   **If accounts have ever been on in the live site, or the backup may hold any family's data, this step can't be done yet**, even if accounts are off now. Staff end links and correct bookings through the site itself, and starting it also lets families in and starts the emails. The way is decided: the site opens for staff only, and each family comes back after the clinic has checked it (`SKILL.md` §3.25, ADR 0061). It must be built, and tried on staging, before accounts open (`SKILL.md` §16.94). Until then, after a restore with family data in it, the site stays closed. Today the live site has never had accounts, so nothing on this list applies yet.
4. The restore itself signs everybody out, cancels unused emailed codes and parent invites, and cancels emails that were waiting, so nobody gets one twice. The clinic sends new invites, to a family only after it was let back in. Because waiting emails are cancelled, the clinic tells families about any change made just before the backup.
5. Ask the clinic's Data Protection Officer (the clinic owner until one is named) whether the loss must be reported. The breach plan works with 72 hours (PRD §6), counted from when it is known, so ask at once.
6. Add a line to "Real restores" below.
7. The old database still holds families' data. While it exists, a family that asks to be erased must be erased there too. There is no tested way to do that yet, so tell the Chief AI; removing the old database settles it. Choose the date it goes, and write it in "Real restores" below.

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
| Backblaze key | Only with the Chief AI: the new key must not be able to delete for good, and a backup also works with a wrong one. Make it for the same bucket (`backblaze-setup.md` part 2), replace both lines (`infra/README.md` 8.2 step 5), run a backup, test that deleting for good and changing the bucket's setting are refused (`backblaze-setup.md` part 3, tests B and C), write the result in section 8, then delete the old key at Backblaze |
| Heartbeat address | Make a new check at Healthchecks.io with the same settings and alert addresses (`infra/README.md` 8.1), replace the line (8.2 step 5), run a nightly backup by hand, see the call arrive there, then delete the old check |
| Email sending key (Amazon SES) | Make a new one in the clinic's Amazon account (`email-service-setup.md` part 1 step 8), replace it in `.env` (part 3), start the site again (`cd /opt/lfh/prod && docker compose up -d`; a plain `restart` keeps the old key), then delete the old one |
| Backup password (`BACKUP_PASSWORD`) | **Never just change the line: the old backups would no longer open.** Only with the Chief AI |
| Database passwords | Only with the Chief AI: they must change in the database and in `.env` together. No tested command for this exists yet |
| `CODE_HMAC_KEY`, `RECOVERY_HMAC_KEY`, `TOTP_ENC_KEY` | Only with the Chief AI: changing one breaks unused codes, recovery codes or everyone's authenticator app |

## 8. Records

### Restore tests
Once a month the server restores the newest backup into a throwaway database by itself. Copy its last line here (`infra/README.md` 8.5).

| Date | Backup used | Result | Written by |
|---|---|---|---|
| none yet | | The job has not run on the server | |

### Backblaze key tests
For the first key and for every new one (`infra/README.md` 8.3 step 9, ADR 0062).

| Date | Backups, restore test and a real removal | Deleting for good refused | Changing the setting refused | A removed file recovered | Written by |
|---|---|---|---|---|---|
| none yet | | | | | |

### Releases
| Date | Version (full commit SHA) | Backup made before | Checks | Approved by |
|---|---|---|---|---|
| none yet | | | | |

### Real restores
| Date | Why | Backup used | What was done again | Old database goes on | Written by |
|---|---|---|---|---|---|
| none yet | | | | | |
