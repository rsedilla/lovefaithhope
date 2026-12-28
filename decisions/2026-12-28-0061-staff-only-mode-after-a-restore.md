# ADR 0061: After a restore, staff work first and each family comes back after a check

- **Status:** Accepted (2026-12-28): the project owner for Decisions 1 to 4; the Chief AI for Decisions 5 to 10 (how it is carried out), which the project owner may overrule. **Not built.** How the clinic checks a family, and the words families see, are `NEEDS CLINIC APPROVAL`.
- **Amends:** ADR 0002 (Account recovery: the password and the notice when an account email changes). ADR 0058 Decision 7 (what happens between a restore and the site opening). ADR 0025 Decision 4 and ADR 0054 Decision 6 (who may change a parent's account email). The changes to ADR 0002, 0025 and 0054 apply only to a person on hold after a restore.
- **Changes:** `SKILL.md` §2.19, §3.17, new §3.25, §8.1, §8.25, §16.94; `RELEASE.md` section 5; `infra/README.md` 8.6; the PRD (Launch 2); the `lfh-deploy` runbook; `clinic-questions.md` items 106 and 107.
- **Amended by:** ADR 0063 (2026-12-28): where this record says counsel, the clinic owner decides.
- **Date:** 2026-12-28
- **Deciders:** Project owner (Decisions 1 to 4). Chief AI (Decisions 5 to 10).

## Context
- A restored backup is an old copy. It brings back old email addresses, parent links that were ended since, and old passwords (`RELEASE.md` section 5 has the list). A parent could then see a child again whose link was ended, or a Zoom link could go to an old mailbox.
- Staff put this right through the site, but starting the site also lets families in and starts the emails. ADR 0058 left this open as §16.94, a gate for Launch 2.
- Only the parent may change the email of a parent account (§3.17). If families are kept out, a parent whose address went back to an old one can't correct it.

## Options considered
- **A. Staff-only mode, then each family released after a check (chosen):** protects a family even when nobody remembers what changed. The most work to build, and the clinic checks every family.
- **B. Staff-only mode, then open to everybody at once:** less work, but a change nobody remembered could show a child's data to the wrong person.
- **C. No mode; a developer corrects the database by hand while the site stays closed:** slow, easy to get wrong, depends on one person, and goes against §4.7.

## Decision
1. **Staff-only mode.** After a restore the site opens for staff only. No parent can sign in, and no emails go out.
2. **Every parent account is on hold** until the clinic has checked that person's email address and links to children. The clinic then releases them.
3. **A released parent sets a new password.** The restored one never works again.
4. **While an account is on hold, and only then, a coordinator or admin may correct its email address.** At any other time only the parent can (§3.17). This is built and tried on staging before accounts open on production. Nothing is built now.
5. **The restore turns it on by itself,** so nobody has to remember it. The site can't open to families from a restored database without it. The restore can't run on staging (`SKILL.md` §2.18), so this switch-on is tested with the restore script's own tests; the mode and the releases are tried on staging.
6. **Two steps, in this order.** Staff-only mode ends when an admin says the first two lists in `RELEASE.md` section 5, step 3 are done, erasures and the calendar included. Ending it releases nobody: each person stays on hold until released, and the third list there is done person by person.
7. **The hold is per person, and covers contacts with no account too.** They get booking emails with Zoom links, so an old address is as dangerous for them. A child's other parent is not held up by it. Sign-up and invite codes are closed in staff-only mode, a person on hold can't be sent an invite, and the hold follows the person into any account; otherwise an invite to an old address would go around it.
8. **The check.** A coordinator or admin (the clinic owner in Launch 2, §4.23) confirms who the person is, their email address and their links, by a way that does not rely only on the restored email or phone. Who released whom and when is recorded, and so is an email correction. A correction sends no notice to the address on file, because that may be the wrong mailbox. The address is typed twice. The new password is set with a code sent to it, but that proves only that somebody can open that mailbox. So after a correction the person also needs a one-time code the clinic gives them directly, under the invite-code rules (§3.21), and a release can be undone. Undoing it ends the person's sessions and push subscriptions at once and makes the password set at release useless.
9. **Emails held back are not sent later,** so nobody gets old news. They may be queued, are never sent while the person is on hold, and are cancelled at release. The exception is a reminder whose time is still ahead then (as in ADR 0058 Decision 7). The clinic tells families itself about changes made in the meantime.
10. **A hold is not a switched-off account.** Releasing never turns on an account the clinic had turned off, and this does not settle who may turn accounts off (§16.14). The database and the API both enforce the hold, and the answers to sign-in and "Forgot password" never show whether an account exists or is on hold (§3.15). The public pages and the request form keep working, with the form's own two emails: it stores nothing and uses only what was just typed (§8.16, §8.17).

## Consequences
- Good: a forgotten change can't show a child's data to the wrong person by itself.
- Bad: after a restore, families wait until the clinic reaches them, and the clinic owner checks every one herself.
- Until it is built, the rule of ADR 0058 stands: a restored site that holds family data stays closed, and accounts do not open on production.

## Cost
₱0 a month. It is work to build before Launch 2.

## Follow-ups / open questions
- **Still open in §16.94:** a way to erase a family in the restored and the old database; a way to turn an account off or change its role; and staff access: how old staff email addresses, passwords, authenticators, recovery codes and turned-off staff accounts are kept out before the site opens for staff, and how a staff member gets in when her own restored details are old ones (§16.71, §16.76).
- **Project owner:** Decision 1 says no emails go out. A staff member with an old password may need a sign-in code by email. Whether that one email may go is part of §16.94 (b).
- **Clinic owner, with counsel:** where erasures and ended links are noted outside the website (`clinic-questions.md` item 106).
- **Clinic owner, with counsel:** how she checks a family before letting it back in, and the words families see (`clinic-questions.md` item 107).
- **Data model, with the build:** today only the sign-in login can change an account email (DM 4.6), so the staff correction needs its own route in `db/data-model.md`.
- **Tests, with the build:** API cases (a held parent can't sign in or get a code; a released one only with a new password; staff can't change the email of an account that is not on hold; a therapist can't release; no sign-up or invite works in staff-only mode, and none can be sent to a held person; a corrected account needs the clinic's own code too) and database cases (no email is sent to a held person, only reminders still ahead go after release, undoing a release ends every session, and `lfh.meeting_link_for_notification()` gives them no link, an addition to case 3). They join the API permission suite in CLAUDE.md in that change.

## Sources
- `SKILL.md` §3.15, §3.17, §3.24, §4.7, §4.23, §8.16, §8.25, §16.94; ADR 0025, ADR 0054, ADR 0058; `RELEASE.md` section 5.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI, on the project owner's decision |
| 2026-12-28 | Guardian run 1: what ends the mode and what happens at release, invites, mistyped addresses, old staff access, the form's emails; Decision 1 in the owner's words | Chief AI |
| 2026-12-28 | Guardian run 2: what undoing a release does, rules for the clinic's code, held emails are queued but not sent, old staff email addresses | Chief AI |
