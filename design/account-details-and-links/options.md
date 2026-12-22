# Account details and contact links: options

**Chosen: Option B, 2026-12-22.** The decision is ADR 0055 (`decisions/2026-12-22-0055-account-details-and-link-fixes.md`); where this file and ADR 0055 differ, ADR 0055 is the spec.

Options round, 2026-12-22. Nothing here is approved or built. Brief and assumptions: `brief.md`. Research: `research-comparison.md` (findings R1 to R8 below). Mockup: `mockup.html` (one file; pick an option and a state in the box at the top, like `design/add-family/mockup.html`). Screenshots: `screens/` (section 7). Every person, date and number is made up.

**The two jobs**
- **A. Parent:** Ana Reyes (Parent A, mother of Lia, A1) has a portal account and wants to fix her name or her new phone number herself (`SKILL.md` §3.17, ADR 0054 Decision 6).
- **B. Clinic office:** the clinic owner, acting as coordinator (§4.23), finds that Ana is recorded as Lia's *grandparent* (wrong relationship) and that Ben Cruz (Parent B, father of Migo, B1) was linked to **Lia** by mistake, so Ben sees Lia's sessions. She must fix the first and end the second, without losing history.

**Recommendation: Option B.** Reasons in section 2.

---

## 1. Research findings used

| # | Finding | From |
|---|---|---|
| R1 | Contact details are self-service; identity details are guarded | MyChart, GCash |
| R2 | One "Change" per fact, with hidden text naming the fact | GOV.UK summary list |
| R3 | Ask the current password before sensitive account changes | OWASP cheat sheet, ASVS 3.7.1 |
| R4 | The phone number is part of identity | GCash |
| R5 | End-date a link, never delete it; the ended row stays | Infinite Campus |
| R6 | Fix a relationship in place, separately from access | Jane App, PowerSchool |
| R7 | A confirmation names the people and the outcome; outcome-named buttons; no default | NN/g; ui-ux-pro-max §8 (without its red, `SKILL.md` §13.7) |
| R8 | Removing access is a staff job, done on purpose | NHS App |

Why R3 and R4 matter here: the clinic checks a parent's identity before linking a child by **calling the number on record** (`design/add-family/spec.md` AF-50, §16.84). If a hijacked session could change that number with no password, the check would call the wrong person. No SMS code is possible (§1.4).

---

## 2. The three options

| | A: edit in place | **B: one change at a time, with a check** | C: end and add again |
|---|---|---|---|
| Parent: screens to change the phone | 1 (form on Account) | 2 (Account, then Change phone) | 1 (as A) |
| Parent: taps to change the phone | 1 (Save) | 2 (Change, Save) | 1 |
| Parent: password for the phone | No | **Yes** | No |
| Parent: notice email | No | **Yes, no values in it** | No |
| Staff: where | Dialogs on the client's page | **A page per link** ("Ana Reyes's link to Lia") | Dialog on the client's page, then Add a family |
| Staff: wrong relationship | Changed in place | Changed in place, **with a fresh identity check** for an account holder | End the link, add the person again |
| Staff: taps to fix a relationship | 2 | 4 (Manage link, Correct, tick, Save) | 3, and for an account holder it **can't be finished** by the clinic (the parent must ask again, §3.22) |
| Staff: wrong link | End link dialog, reason, End | Link page shows its history and booked sessions, then a confirm page that lists what stops and what stays | End link dialog (as A) |
| Database change needed | A way to correct `relationship` (now no login may, 0037) | The same, recording the check | None for the relationship |

### Option A: edit in place (fastest)
Parent: one "Your details" form on Account (name, phone, Save). Staff: "Change relationship" and "End link" under each contact on the client's page, each opening a small dialog. Uses R1, R5, R6, R7.
- **Good:** fewest taps everywhere. Nothing new to learn.
- **Bad:** anyone holding a parent's unlocked phone can change the number the clinic trusts, and nobody is told. The end dialog is small for what it does; booked sessions and history show only as a line. Two actions per contact crowd the Family list on a phone.

### Option B: one change at a time, with a check (recommended)
Parent: Account lists Name, Phone and Email, each with its own Change (R2). The name is a one-box page. The phone page also asks for the password (R3, R4). Either change sends a notice email that holds no old or new value, and the clinic sees "changed by the parent" with the date next to the number. Staff: "Manage link" under each contact opens one page that says who the person is to the client, since when, who linked them, the identity check, the phone on record and what is booked with them (R6, R8). From there, **Correct the relationship** (in place, and for an account holder a fresh tick of the identity check, §16.84) or **End this link** (a confirm page listing what stops, what stays and what happens to booked sessions, with a reason from a list and outcome-named buttons, R7). The ended link stays on the client's page under "Ended links", with who, when and why (R5).
- **Good:** the number the clinic relies on can't be changed silently. The clinic sees everything about a link before acting, so a mistake is less likely, and ending one is a deliberate act. A relationship fix keeps the parent linked.
- **Bad:** one more tap for the parent's phone, and a password a parent may have forgotten ("Forgot your password?" is on the page). One more page for the clinic.

### Option C: end and add again (fewest database changes)
Parent: as A. Staff: only "End link". To fix a relationship, end the link as "Added by mistake", then add the person again with Add another parent or guardian. Uses Infinite Campus's custody pattern (R5).
- **Good:** no new database function for the relationship. Every change is a new row, so history is plain.
- **Bad:** for a parent with an account, the clinic can't add them back to a child it already holds without the parent's own request (§3.22, ADR 0051), so a one-word mistake **takes the child out of the parent's account** until they ask again in My children. Two rows for one typo. Parent side has A's weakness.

### Why B
The two mistakes that matter most here are a wrong person seeing a child (§1.1) and the clinic trusting a phone number it shouldn't (§16.84). B is the only option that guards both, and the extra steps fall on rare actions (a phone change, a link correction), not on everyday ones. C fails the commonest correction for account holders. A is quicker but silent.

---

## 3. What each screen covers (shown for B; A and C differ as in section 2)

**Who can do it**
- Parent screens: only the signed-in parent, for their own contact record. Staff can't change a contact who has an account (guard `guardian_guard`, 0037).
- Staff screens: a coordinator or admin (the clinic owner in Launch 2). A therapist who opens the link page gets "You can't do this" (screen B-staff-12). Only **confirmed** links are corrected or ended here; a waiting request stays in Child links.
- "The client" (an adult who is their own contact) is never corrected to another relationship or back, because ADR 0054 Decision 11 ties it to the client's name. The link page says to add another contact instead (screen B-staff-10).

**What is logged**
- Parent change: change-log row on the contact (who, when, which column; the values are redacted, §10.3). A wrong password counts toward the §3.18 limit. One notice email in the outbox with no old or new value.
- Opening a link page: one access-log row (§10.5). "Show {name}'s number" is a logged read, as on Add a family.
- Correcting a relationship: change-log row with the old and new value (link columns are logged in full), and the new identity check with who and when.
- Ending a link: status `revoked` with who, when and the reason (`link_revoke_reason`). Nothing is deleted (§4.20, §12.13).

**What the other people see**
- Parent who changed details: a status box, and the email.
- Clinic: the new name and phone at once; "changed by the parent on {date}" next to the number, also in the identity-check box when linking.
- Ben after his link ends: Lia disappears from My children, Appointments and Book at once; an old page about her answers "not found" (§4.4). Nothing tells him why (question K1).
- Ana, other contacts and therapists: no change and no message (question K2).
- A session already booked with Ben as the family stays booked, flagged "Contact's link ended" on Lia's page, until the clinic cancels it or books it again with Ana (question 6).

**Keyboard and focus.** Every action is a real `button` or `a`. Focus moves to the page heading on a new page, to the status or error box after Save, and to the dialog title when a dialog opens; Escape closes a dialog and focus returns. The ring is the 3 px navy outline used everywhere (`:focus-visible`). Each "Change" link has hidden text ("Change your phone number"), as R2 advises.

**Targets.** Every button, link and box is at least 44 px tall and wide at 375 px (checked in the browser on 16 states, none smaller; radio and tick boxes are 24 px inside 52 px rows). No sideways scroll at 375 or 1366 px.

**Errors and other states.** Parent: missing name, a phone that isn't a phone, wrong password, too many wrong passwords (with the time it reopens), saving, not sure it saved ("It won't be changed twice"), loading. Staff: no reason chosen, check not ticked, already ended in another tab, saving, loading, not allowed. Errors show a summary with links and the message by the field, in dark peach with an icon, never red (§13.7).

---

## 4. Decisions for the project owner (one at a time)

1. **Which option?** Recommended: **B**.
2. **Does changing the phone ask for the parent's password?** Recommended: **yes** (R3, R4; the clinic uses that number to check who a parent is). If no: the clinic should not use a parent-changed number for the identity check.
3. **Does changing the name ask for the password?** Recommended: **no**. A name typo is the commonest fix, and the notice email (question 4) covers misuse.
4. **Does a name or phone change send a notice email to the account address?** Recommended: **yes**, with no old or new value in it, like the email-change notice (§3.17). Wording: clinic (K5).
5. **Does the clinic see that a parent changed their own phone, with the date, next to the number and in the identity-check box?** Recommended: **yes**.
6. **When a link ends, does the site stop every email and push to that person about that client, including for sessions still booked with them as the family?** Recommended: **yes**, enforced in the database, and those sessions stay booked and flagged for the clinic. Today a seat keeps its family and nothing checks the link before a reminder or Zoom link goes out (section 6, item 2). This needs a decision record (Chief AI).
7. **When the clinic corrects the relationship of a contact who has an account, must she tick the identity check again?** Recommended: **yes**, because the recorded check named the old relationship (§16.84).
8. **May the clinic end a client's last link, leaving no contact?** Recommended: **yes**, with the line "Lia has no contact now. You can't book for her until you add one." A wrong person seeing a child is worse than no contact. (Not drawn: one line on the end page.)
9. **Is there an "undo" after ending a link?** Recommended: **no**. The database keeps an ended link ended (`link_guard`), so linking again goes through the usual route: an invite for a family with no account, or the parent's request and a direct link for one with an account.
10. **May a parent remove their phone number completely on this page?** Recommended: **no, change only**. The clinic needs a way to reach a family whose email bounces. Removing it stays a request to the clinic (part of a privacy request, §16.35 O5).

---

## 5. Questions for others (not decided here)

**Clinic owner, with counsel where marked** (`NEEDS CLINIC APPROVAL`)
- **K1.** What does a parent see right after their link to a child ends? Today's default in the mockup: the child just disappears, with no note. A nameless note ("A child is no longer shown in your account. Questions? Call the clinic.") is the alternative. **Clinic + counsel** (§16.28).
- **K2.** Does ending a link tell anyone: the person whose link ended, or the child's other contacts? Default: nobody. **Clinic + counsel.**
- **K3.** No text code is possible (§1.4). Before relying on a phone a parent changed, should the clinic call it, or use another way it already trusts? Default: the page shows "changed by the parent on {date}" and says to use another way you already trust. **Clinic** (§16.84).
- **K4.** "Custody changed" as a reason: may the clinic end one parent's link on the other parent's word, and what proof does it need? Until answered, the reason is shown marked `NEEDS COUNSEL REVIEW`. **Counsel + clinic** (§16.28).
- **K5.** Wording: the notice email, "To change your child's name or birth date, message or call the clinic", and "The clinic calls this number. It may also use it to check that it's really you." **Clinic.**

**Licensed SLP:** nothing. No clinical words on these screens.

**Open points these screens touch**
- **§16.14** (coordinator disabling parent accounts): ending a link is **not** disabling an account. Ben keeps his account and Migo. Nothing here disables anyone.
- **§16.28** (guardianship proof, custody): the reason list and K4.
- **§16.84** (how the clinic checks a parent): the fresh tick in question 7, and the phone flag in question 5 and K3. The tick still says it is open.

---

## 6. Found along the way (for the Chief AI and the Full-Stack Developer)

1. **No login may change a link's relationship** (migration 0037's comment, DM 4.6 grants). Options A and B need an office-only definer function: not to or from "self", records the identity check for an account holder, one change-log row. A migration, so a full Guardian review.
2. **An ended link doesn't stop booking emails.** A seat's `guardian_id` can't be re-pointed (no UPDATE grant), and `lfh.meeting_link_for_notification()` (0007) checks the seat and appointment, not the link. So a reminder with the Zoom link could still reach Ben for Lia's online session. Question 6; API permission case 3 may need a sub-case.
3. **"Book again with Ana"** therefore means cancel and book anew; the cancellation email must not go to Ben (question 6).
4. **Which name the parent changes.** The clinic sees `guardian.full_name`; the account has `app_user.display_name`. Decide whether one change updates both.
5. **An adult who is their own contact and renames themselves:** the "same name" rule (ADR 0054 Decision 11) is checked only when the link is made, and the client's name doesn't follow. The clinic would see two names for one person. Decide whether the parent page hides name change for a "self" contact, or tells them to ask the clinic. *Settled by ADR 0055 Decision 13: the portal offers no name change and says to ask the clinic; the clinic corrects the client's and the contact's name together.*
6. **A waiting AAC screening request** made by the person whose link ends (§5.32): erasing a guardian withdraws their waiting requests; ending a link should probably do the same.
7. **The email change** has an API (`auth.controller.ts`) but no portal page was found in `apps/web` in a quick look; Account needs it beside these rows.
8. Phone numbers typed as 0917… are stored in the international form, as on Add a family.

---

## 7. Screenshots

**Where they are.** The browser tool may write files only inside the main project folder, not this worktree. All 36 images are in `C:\Users\SOIT\Desktop\Love Faith Hope Speech Therapy\.playwright-mcp\account-details-and-links\` and need moving to `design/account-details-and-links/screens/` in this worktree. **How they were made:** the browser tool can't open local files, so the mockup's own code was injected into a blank page (same CSS and script as `mockup.html`), with the state picker hidden. Phone at 375 × 812, laptop at 1366 × 900.

| File | Caption |
|---|---|
| a-parent-01-form.png | A, parent: one "Your details" form on Account |
| a-parent-02-errors.png | A, parent: missing name and a short phone number, with summary and field errors |
| a-parent-03-saved.png | A, parent: saved, no email sent |
| a-staff-01-client-page.png | A, staff: client page with Change relationship and End link under each contact |
| a-staff-02-change-relationship.png | A, staff: change relationship dialog, recorded "Grandparent", choosing Mother |
| a-staff-03-end-link-dialog.png | A, staff: end Ben's link dialog with reasons |
| a-staff-04-link-ended.png | A, staff: client page after ending, with Ended links and the flagged session |
| b-parent-01-account.png | B, parent: Account, Name, Phone and Email each with its own Change |
| b-parent-02-change-name.png | B, parent: change name, one box |
| b-parent-03-name-saved.png | B, parent: name saved, notice email sent |
| b-parent-04-change-phone.png | B, parent: change phone, new number and password |
| b-parent-05-phone-errors.png | B, parent: phone not valid and wrong password |
| b-parent-06-too-many-tries.png | B, parent: too many wrong passwords, try again at 3:40 PM |
| b-parent-07-not-sure-saved.png | B, parent: connection lost, not sure it saved |
| b-parent-08-saving.png | B, parent: saving |
| b-parent-09-phone-saved.png | B, parent: phone saved, notice email sent |
| b-parent-10-loading.png | B, parent: Account loading |
| b-parent-11-parent-b-after-link-ended.png | B, Parent B's My children after his link to Lia ended: only Migo (K1) |
| b-staff-01-client-page.png | B, staff: client page with "Manage link" under each contact |
| b-staff-02-link-page-ben.png | B, staff: Ben's link page: relationship, account, who linked him, check, phone, booked session, fixes |
| b-staff-03-correct-relationship.png | B, staff: correct Ana's relationship, with a fresh identity check |
| b-staff-04-correct-check-not-ticked.png | B, staff: error, check not ticked |
| b-staff-05-relationship-saved.png | B, staff: saved, the change log keeps "Grandparent" |
| b-staff-06-end-confirm.png | B, staff: end Ben's link, what stops and what stays, reason, outcome buttons |
| b-staff-07-end-no-reason.png | B, staff: error, no reason chosen |
| b-staff-08-end-already-ended.png | B, staff: already ended in another tab, nothing changed |
| b-staff-09-ended-client-page.png | B, staff: client page after ending: status, Ended links with who, when, why, flagged session |
| b-staff-10-own-contact-adult.png | B, staff: an adult who is their own contact: no relationship change, end only |
| b-staff-11-parent-changed-phone.png | B, staff: the phone a parent changed 2 days ago is flagged |
| b-staff-12-therapist-not-allowed.png | B, therapist: "You can't do this" |
| b-staff-13-loading.png | B, staff: link page loading |
| b-staff-phone-01-link-page.png | B, staff on a phone: Ben's link page |
| b-staff-phone-02-end-confirm.png | B, staff on a phone: end confirm page |
| b-staff-phone-03-ended-client-page.png | B, staff on a phone: client page after ending |
| c-staff-01-end-to-fix-relationship.png | C, staff: ending Ana's link only to fix a relationship |
| c-staff-02-add-again-blocked.png | C, staff: adding Ana again is blocked because she has an account |

---

## 8. Wording and checks

**slp-content-check:** §1 claims, §2 credentials, §4 milestones, §5 red flags, §6 languages, §7 services: nothing on these screens (PASS). §3 respectful wording: no blame; "Added by mistake" describes the record, not a person (PASS). §8 privacy: the parent pages ask only name, phone and password; the reasons are a list with no free text, and the page says custody details aren't written (PASS). §9: nothing needs the SLP. Clinic and counsel tags as in the mockup.

| Words | Tag |
|---|---|
| Page titles, labels, buttons, errors, statuses | C (clinic approves the staff and parent wording, as for Add a family) |
| "To change your child's name or birth date, message or call the clinic." | C |
| "The clinic calls this number. It may also use it to check that it's really you." | C |
| The notice email (not drawn; draft: "The name or phone number on your Love Faith Hope account was changed on {date}. If you did this, you don't need to do anything. If you didn't, call the clinic.") | C |
| "Custody changed" reason | K, then C |
| "I checked that Ana Reyes is Lia's mother." and "Use a number you already have on record." | C, open §16.84 |
| "Ana stays linked. Nobody is told." | C (K2) |

**Pre-delivery (ui-ux-pro-max quick reference §1–§3, plus §13):** labels on every field; errors by the field and in a summary; icon + word for every status; no colour judges a child; no red; contrast from the brand's safe pairs (dark peach `#9a5f22` on white about 5:1); 16 px body text; no motion except the saving spinner, off with reduced motion; no sideways scroll.

**Not checked:** a screen reader, a real phone, 200% zoom, a keyboard walk-through (focus styles are in the CSS but weren't tabbed through on screen).
