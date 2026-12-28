# ADR 0061: After a restore, staff work first and each family comes back after a check

- **Status:** Accepted (2026-12-28): the project owner for Decisions 1 to 4; the Chief AI for Decisions 5 to 10 (how it is carried out), which the project owner may overrule. **Not built.** How the clinic checks a family, and the words families see, are `NEEDS CLINIC APPROVAL`.
- **Amends:** ADR 0058 Decision 7 (what happens between a restore and the site opening). ADR 0025 Decision 4 and ADR 0054 Decision 6, only for a contact on hold after a restore (who may change a parent's account email).
- **Changes:** `SKILL.md` §2.19, §3.17, new §3.25, §16.94; `RELEASE.md` section 5; `infra/README.md` 8.6; the PRD (Launch 2); `clinic-questions.md` items 106 and 107.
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
1. **Staff-only mode.** After a restore the site opens for staff only. No parent can sign in, and no email or push goes to a family.
2. **Every parent account is on hold** until the clinic has checked that person's email address and links to children. The clinic then releases them.
3. **A released parent sets a new password.** The restored one never works again.
4. **While an account is on hold, and only then, a coordinator or admin may correct its email address.** At any other time only the parent can (§3.17). This is built and tried on staging before accounts open on production. Nothing is built now.
5. **The restore turns it on by itself,** so nobody has to remember it. The site can't open to families from a restored database without it.
6. **Two steps, in this order.** Staff-only mode ends when an admin says the list in `RELEASE.md` section 5 is done, erasures and the calendar included. Ending it releases nobody: each person stays on hold until released.
7. **The hold is per person, and covers contacts with no account too.** They get booking emails with Zoom links, so an old address is as dangerous for them. A child's other parent is not held up by it.
8. **The check.** A coordinator or admin (the clinic owner in Launch 2, §4.23) confirms who the person is, their email address and their links, by a way that does not rely only on the restored email or phone. Who released whom and when is recorded, and so is an email correction. A correction sends no notice to the address on file, because that may be the wrong mailbox. The new password is set with a code sent to the checked address, which also proves the person can open it.
9. **Emails held back are not sent later,** so nobody gets old news. The exception is a reminder whose time is still ahead when the person is released (as in ADR 0058 Decision 7). The clinic tells families itself about changes made in the meantime.
10. **A hold is not a switched-off account.** Releasing never turns on an account the clinic had turned off, and this does not settle who may turn accounts off (§16.14). The database and the API both enforce the hold, and the answers to sign-in and "Forgot password" never show whether an account exists (§3.15). The public pages and the request form keep working: the form stores nothing (§8.16).

## Consequences
- Good: a forgotten change can't show a child's data to the wrong person by itself.
- Bad: after a restore, families wait until the clinic reaches them, and the clinic owner checks every one herself.
- Until it is built, the rule of ADR 0058 stands: a restored site that holds family data stays closed, and accounts do not open on production.

## Cost
₱0 a month. It is work to build before Launch 2.

## Follow-ups / open questions
- **Still open in §16.94:** a way to erase a family in the restored and the old database; a way to turn an account off or change its role; how a staff member gets in when her own restored password, email or authenticator is an old one (§16.71, §16.76), since no code email goes to families but she may need one.
- **Clinic owner, with counsel:** where erasures and ended links are noted outside the website (`clinic-questions.md` item 106).
- **Clinic owner:** how she checks a family before letting it back in, and the words families see (`clinic-questions.md` item 107).
- **Tests, with the build:** API cases (a held parent can't sign in or get a code; a released one only with a new password; staff can't change the email of an account that is not on hold; a therapist can't release) and database cases (no email is queued or sent to a held person). They join the API permission suite in CLAUDE.md in that change.

## Sources
- `SKILL.md` §3.15, §3.17, §3.24, §4.7, §4.23, §8.16, §8.25, §16.94; ADR 0025, ADR 0054, ADR 0058; `RELEASE.md` section 5.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI, on the project owner's decision |
