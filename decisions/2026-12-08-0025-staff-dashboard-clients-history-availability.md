# ADR 0025: Staff dashboard, second pass: undelivered-email list with the session time, contact fixes, time off

- **Status:** Accepted (project owner, 2026-12-08)
- **Changes:** `SKILL.md` §3.17, §8.15, §16.27, new §16.72; `design/staff-dashboard/` notes O10–O19 (designer); `clinic-questions.md` Q58–Q59
- **Date:** 2026-12-08
- **Deciders:** Project owner. The clinic and counsel decide the items sent to them below.

## Context
The second staff-dashboard pass (Clients, Session history, Availability and time off, Emails that didn't send; research first, `design/staff-dashboard/research-next.md`) raised ten questions (O10–O19 in `design/staff-dashboard/notes.md`). The owner decided the owner's ones in chat on 2026-12-08, one at a time. Two change a rule (O11, O12), one settles a rule gap (O17), and three go to the clinic, counsel or the SLP.

## Options considered
| Question | Options | Chosen |
|---|---|---|
| O10. Where Session history lives | A. Its own page, "To record" first. B. A tab on each client page, plus a new Today row | **A** (design only) |
| O11. What the undelivered-email list shows | A. Family, kind, time, reason (§8.15 as it was). B. Also the affected session's date and time, soonest first | **B** |
| O12. When a family leaves that list | A. Automatically, once the address changes or a later email to it is delivered. B. A "done" button. C. Both | **A** |
| O14. Time off over booked sessions | Keep §6.13 (save with a warning and the list), or block the save until each is moved or cancelled | **Keep §6.13** |
| O17. Fixing a wrong address for a family with no portal account | A. Staff edit it on the client page, logged. B. No screen; the family makes an account | **A** |
| O18. A different Zoom link for one session | A. Per-session option in the session details. B. Default link only | **A** (design only; §7.2 already allows an override) |
| O19. Clinic closed days | A. Holidays are time off of the kind "Holiday" for now. B. A separate clinic-closed list now | **A** (design only) |

## Decision
1. **O11.** The undelivered-email list also shows the date and time of the session the failed email was about, when it was about a session. Rows about a session come first, soonest session first; rows not about a session (for example a sign-in code or a link confirmation) follow, newest failure first. Still no content, payload, subject or child details (§8.8–8.10, §15.7). `SKILL.md` §8.15.
2. **O12.** A family leaves the list on its own once the address on file changes or a later email to that address is delivered. No manual "done" state and no new column. `SKILL.md` §8.15.
3. **O14.** `SKILL.md` §6.13 stays: time off saves with a warning that lists the booked sessions it covers; she moves or cancels each with the existing screens, and each family gets the normal email (wording `NEEDS CLINIC APPROVAL`, §16.32).
4. **O17.** For a guardian with no portal account, coordinators and admins may change the contact email; the change is logged. A guardian with an account changes their own (§3.17 as before). `SKILL.md` §3.17. **Amended 2026-12-28 (ADR 0061):** while an account is on hold after a restore, coordinators and admins may correct its email.
5. **O10, O18, O19** are design choices inside existing rules (FR-33, FR-34, §7.2) and need no rule edit.
6. **Sent on, not decided here:**
   - O13, how long a family stays on the undelivered-email list, goes to the clinic and counsel with the other retention periods (§16.27, clinic Q59). The screens and clinic Q59 use the data model's placeholder (DM 6.1: until the address changes or a send succeeds, at most 1 year).
   - O15, session numbering, including whether a missed session gets a number, goes to the SLP (§16.46). It is drawn as a suggested, editable number, flagged.
   - O16, who marks a client Inactive and when, goes to the clinic (new §16.72, clinic Q58).

## Consequences
**Good:** she calls the family whose session is soonest; the list cleans itself; a family without an account is not stuck with a wrong address.
**Bad:**
- The list query joins the failed notification to its appointment (when there is one) and to the guardian's current address. The developer adds this in the data model with the ADR 0023 follow-ups, before any Launch 2 migration.
- Without a manual "done", a family who was called but kept the broken address stays listed until it is fixed. That is intended: the address is still broken.

## Cost
₱0.

## Follow-ups
- **Full-Stack Developer (Launch 2):**
  - the undelivered-email read with the session date and time (when the failed `lfh.notification` row refers to an appointment), session rows first, soonest first, then rows not about a session, newest failure first (Decision 1), with no payload;
  - the auto-clear (address changed, or a later delivered email to that address);
  - a staff path to change `guardian.contact_email` only where `user_id IS NULL`, logged in the change log, with no parent access. Staff read the current address only through `lfh.guardian_contact()` (DM F10), so the design puts it behind the logged "Show phone and email" step and the Edit email dialog, both access-logged (§10.5);
  - tests for each, including that a guardian with an account can't have their email changed by staff.
- **Designer:** notes O10–O19 marked decided or sent on; screens 53 (`client-email`) and 54 (`session-zoom`).
- **Chief AI:** clinic questions Q58–Q59.

## Sources
- Project owner in chat, 2026-12-08:
  - "A, own page" (O10);
  - "B, add session time" (O11);
  - "A, automatically" (O12);
  - "Keep the warning" (O14);
  - "Yes, add Edit email" (O17);
  - "Yes, add it" (O18);
  - "Use time off for now" (O19).
- `SKILL.md` §3.17, §6.13, §7.2, §8.8–8.10, §8.15, §15.7, §16.27, §16.46; DM 1.2, 1.9, 3.9; ADR 0023 Decision 5.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
| 2026-12-08 | Guardian run 1: sort order for rows with no session; retention placeholder matches DM 6.1; email read through `lfh.guardian_contact()` | Chief AI |
| 2026-12-28 | Decision 4 amended for an account on hold after a restore (ADR 0061) | Chief AI |
