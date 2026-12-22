# A parent removes their own payment screenshot

Written 2026-12-23 by the UI/UX & Content Designer. Design only: nothing here is built, and no wording here is approved.

**Owner, 2026-12-23 (three answers, written in below):** the confirm step is **a page of its own** (Option 1); **no email** goes to the clinic when a family removes a screenshot; a parent may remove it **at any time** while it waits for the clinic's check. No question for the owner is left open. What is still open belongs to the clinic and counsel (section 8).

- **Rule book:** `SKILL.md` §5.23 to §5.29 (payment proofs; §5.29 lets a parent withdraw their own screenshot while it waits), §13 (screens), §14 (wording), §16.68 and §16.59 (open questions). Rules are cited, not copied.
- **Decisions it rests on:** ADR 0046 and ADR 0047 (screenshots the clinic adds for a family; the parent must not be able to remove those), ADR 0051 (the My children withdraw page, whose pattern this reuses).
- **Mockup (clickable, made-up data):** `design/parent-booking/withdraw-proof/mockup.html`
- **Screenshots:** 16 taken, at 375px and 1366×900 (list in section 10). **They are not in this folder yet.** The screenshot tool can only save inside the main project folder's git-ignored `.playwright-mcp/` folder, so they are there as `withdraw-proof-NN-….png` and need one copy into `design/parent-booking/withdraw-proof/screens/` (section 10).
- **Every new text:** `NEEDS CLINIC APPROVAL`. IDs continue the payment series: PP-60 to PP-80 for the parent, SU-80 to SU-84 for the clinic.

---

## 1. Brief

**Problem.** A parent who uploads the wrong picture (yesterday's receipt, a photo of the child, a blurry shot) can do nothing about it on the site. The page says "Sent the wrong picture? Message us and we'll sort it out." (PP-22). The clinic then has to open the wrong picture, reject it, and the parent waits. The rule that allows a parent to take it back already exists (`SKILL.md` §5.29) and the database already enforces it; only the screen and the API route are missing.

**Who.** An anxious parent on a budget Android phone who has just noticed the mistake, often seconds after sending.

**Done when.** The parent can remove a screenshot they sent themselves while the clinic has not yet decided on it, sees clearly what that does to the booking, and can upload the right one straight after, without calling.

**Not in scope.** Removing an approved or rejected screenshot (final, `SKILL.md` §5.29). Removing one the clinic added (ADR 0047). Any change to the limit of 3. Any fee or refund wording.

**What I found in the build (read only).**

- The database already allows exactly this and nothing more: a parent, their own row, from waiting to withdrawn; a withdrawn screenshot still counts toward the 3 until the clinic decides (`SKILL.md` §16.68).
- There is **no API route** for it yet.
- The parent page needs no new "after" state: once the newest screenshot is withdrawn, the built payment card already falls back to "Waiting for payment" with the upload button and "You can send N more screenshots for this booking." If none are left, it already shows "This booking has 3 screenshots" with Messenger and Call (PP-08b).
- The clinic's review page already has the status words "Removed by the family".

**Decided (Owner, 2026-12-23).**

1. The link shows whenever the parent's own screenshot is waiting for the clinic's check, however close the session is, and also after the session was moved.
2. No email goes to the clinic, or to anyone, when a screenshot is removed.

**Build defaults until the clinic and counsel decide (not the owner's to settle; section 8).**

3. A removed screenshot counts toward the 3, as the database does today (`SKILL.md` §16.68; clinic question 57).
4. The picture file of a removed screenshot follows the same keeping rule as the others (`SKILL.md` §16.59). The page promises nothing about deletion.

## 2. Research (`SKILL.md` §13.14)

**Judgement: the full research step does not apply.** This is a small change that reuses an approved pattern from our own site (the My children withdraw page and the Cancel page), which §13.14 exempts. I did a light check anyway, two searches, **search summaries only, pages not opened**, with nothing about the clinic in the queries:

| Source | What the summary says | Used how |
|---|---|---|
| Nielsen Norman Group, "Confirmation dialogs can prevent user errors, if not overused" | Confirm only actions that can't be undone; a vague "Are you sure?" gets a reflex yes; name the action on the button; undo is better where possible. | Undo isn't possible here (a withdrawn screenshot is final and counts toward 3), so one confirm step is justified. The button says "Remove screenshot", not "Yes" or "Confirm", and the page says what will happen. |
| UK government design systems, file upload (HMRC, DWP) | Each uploaded file gets a "Remove" link, with hidden text naming the file. No confirm step is described; those files are removed before submitting. | The link sits beside the thing it removes and its name says what it removes. Ours differs because the picture has already been sent to the clinic. |

Sources: [NN/g confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/) · [HMRC file upload](https://design.tax.service.gov.uk/hmrc-design-patterns/file-upload) · [DWP file upload](https://design-system.dwp.gov.uk/contribute/file-upload). Patterns only; no text copied (`SKILL.md` §13.13). The UXKIN comparison tool was not used (not connected).

## 3. The two options

| | **Option 1: a confirm page first (recommended)** | Option 2: confirm inside the payment card |
|---|---|---|
| How | "Remove this screenshot" on the appointment opens its own page: what happens, **Remove screenshot**, **Keep it**. Then back on the appointment with a "removed" banner. | "Remove this screenshot" swaps the bottom of the payment card for a small confirm box with the same two buttons. |
| Taps | 2, one page load | 2, no page load |
| Same as elsewhere on the site | Yes: My children's withdraw (ADR 0051), Cancel and Move are all a page of their own with one main button. | No: it would be the only confirm on the site that opens inside a card. |
| Room to explain | Enough for "this one still counts", the last-screenshot warning and every "it changed meanwhile" case. | Tight. The card already holds the track, the text and "What happens next"; the last-screenshot warning would push the buttons off a small screen. |
| One main button per screen | Yes | Needs care: when Join on Zoom is showing on the same page there would be two solid buttons. |
| Focus and screen readers | Simple: new page, heading takes focus. | Focus has to be moved into the box and back; easy to get wrong. |
| Back button on the phone | Works as "Keep it" | Does nothing useful; may leave the appointment by surprise. |
| Build | One new static page, same shape as `/portal/appointment/cancel` | New in-card state on a component that is already large |

**Decided (Owner, 2026-12-23): Option 1, a page of its own.** Option 2 is not built. Why it was recommended: it costs one page load and buys consistency, room for the honest warning, and far fewer ways to get focus wrong. Option 2 is only better on a very slow connection, and the page is a static shell that loads from the phone's cache (`SKILL.md` §2.3). Only Option 1 is drawn.

## 4. Option 1, screen by screen

Made-up family in the examples: parent Ana, child Mika, "Speech Therapy, Mon 18 Jan 2027, 10:00 to 11:00 AM, online".

### 4.1 Where it starts: the appointment page (S4), own screenshot waiting

Only the last line of the payment card changes. Built today (`Appointment.tsx`, state `checking_own`): "Sent the wrong picture? Message us and we'll sort it out."

| ID | Text | Notes |
|---|---|---|
| PP-60 | "Sent the wrong picture? **Remove this screenshot**" | Replaces PP-22 **for the parent's own screenshot only**. "Remove this screenshot" is a link (`link-btn`, at least 44px tall, `SKILL.md` §13.4) to `/portal/appointment/remove-proof?id={appointmentId}`. The ID is in the query string (`SKILL.md` §2.4). It is a link, not a button: it changes nothing by itself. |

- The Messenger way is not lost: the help line at the foot of S4 keeps it.
- **A screenshot the clinic added** (state `checking_clinic`) keeps PP-05 unchanged: "Sent us the wrong picture? Message us and we'll sort it out." **No remove link** (ADR 0047).
- The link is not shown once the session is over, or the booking is cancelled (the card is not in that state then).

### 4.2 The confirm page

URL `/portal/appointment/remove-proof?id={appointmentId}`. Tab title: "Remove payment screenshot | Love Faith Hope" (names nobody, `SKILL.md` §1.6). Menu item "Appointments" stays marked as current. Laptop: one column, at most 640px wide.

Top to bottom:

| ID | Part | Text |
|---|---|---|
| | Back link | "Back to the appointment" (to S4) |
| PP-61 | Heading (takes focus) | "Remove your payment screenshot?" |
| PP-62 | Line under it | "For {Child}'s {Service}, {day, date, time}." If the name is missing: "For your child's {Service}, …" as S4 does. |
| PP-63 | Card, heading "What happens" and a list | 1. "The clinic stops checking this screenshot." 2. "Your booking stays. It goes back to **Waiting for payment**." 3. "You can upload the right picture straight after." |
| PP-64 | Info box (`info-box`, `info` icon), when more can still be sent | "**This one still counts.** A booking can take 3 screenshots. After you remove this one, you can send {n} more." `{n}` is today's "more allowed" number, which doesn't change when one is removed. `OPEN §16.68` |
| PP-65 | Instead of PP-64, when no more can be sent (`warn-box`, `alert` icon) | "**This is the last screenshot this booking can take.** If you remove it, you can't upload another one here. You would need to message or call us to finish the booking." + link "Message us on Messenger". `OPEN §16.68` |
| PP-66 | Small text | "The picture is deleted later, under the clinic's rule for how long payment pictures are kept." `OPEN §16.59`, `NEEDS COUNSEL REVIEW`. See section 8, open point 2. |
| PP-67 | Main button | "Remove screenshot" |
| PP-68 | Second button (ghost) | "Keep it" (back to S4, nothing changed) |

- Phone: the two buttons are full width, main one first. Laptop: side by side.
- No picture is shown on this page. The parent never gets the image back from the server on S4 today, and showing it here would add a new way to fetch a payment picture for no real gain.
- No reason is asked (`SKILL.md` §1.2).

### 4.3 While it is sent

| ID | Text |
|---|---|
| PP-69 | Button: spinner + "Removing…"; spoken once: "Removing the screenshot." Both buttons can't be pressed twice (`aria-disabled`, as the built `SendButton`). |

One `Idempotency-Key` per visit to the page, sent again on a retry (`SKILL.md` §11.5).

### 4.4 Done

The parent lands back on S4. The message travels in the page's memory only, as My children does (nothing in the URL or on the device, `SKILL.md` §9.9).

| ID | Where | Text |
|---|---|---|
| PP-70 | Banner at the top of S4 (`alert-box ok`, `check` icon, takes focus), more can be sent | "**Your screenshot is removed** The clinic won't check it. Upload the right picture when you're ready." |
| PP-71 | Same banner, no more can be sent | "**Your screenshot is removed** The clinic won't check it. This booking can't take another screenshot here, so message or call us to finish it." |

Under the banner the payment card is the one already built: "Waiting for payment", the track back at "Send payment proof", **Upload payment proof**, and "You can send {n} more screenshots for this booking." (PP-08). With none left it is the built "This booking has 3 screenshots" card (PP-08b). The status chip goes back to "Waiting for payment". No email is sent (Owner, 2026-12-23).

### 4.5 It changed while the page was open, or the page was opened when there is nothing to remove

**One rule for all of these:** the page reads the appointment when it opens, and reads it again whenever the server refuses the removal. What it shows comes from the newest screenshot on the parent's own seat. In each case the heading stays, the "What happens" card and the two buttons are **not** shown, and the box below takes focus.

| ID | Newest screenshot on the seat | Box | Text | Buttons |
|---|---|---|---|---|
| | The parent's own, waiting | | The confirm page (4.2) | |
| PP-72 | Approved | `alert-box ok`, `check` | "**The clinic already approved it** Your booking is confirmed, so there is nothing to remove. If the picture was wrong, message us and we'll sort it out." | **Back to the appointment** (main), Message us on Messenger (link) |
| PP-73 | Not accepted | `info-box`, `info` | "**The clinic already checked it** It wasn't accepted, so there is nothing to remove. Open the appointment to see why and to send another." | **Back to the appointment** (main) |
| PP-74 | Already removed | `info-box`, `info` | "**This screenshot was already removed** There is nothing more to remove here." | **Back to the appointment** (main) |
| PP-75 | Added by the clinic, waiting | `info-box`, `info` | "**This one can't be removed here** The clinic added this screenshot to your booking from a message or email you sent. If it was the wrong picture, message us and we'll sort it out." | **Message us on Messenger** (main), Back to the appointment (link) |
| PP-76 | None, or the booking is cancelled, or the session is over | `info-box`, `info` | "**There is no screenshot to remove here** Open the appointment to see where your booking stands." | **Back to the appointment** (main) |

- PP-75 tells the parent nothing S4 doesn't already tell them (S4 says the clinic added it). It shows no picture, no method and no reference number (`SKILL.md` §5.26, ADR 0047).
- A repeat of the parent's own successful request (same key) is a success and shows 4.4, not PP-74.
- When a second "added by the clinic" screenshot is waiting **after** the parent's own was decided, the page shows PP-75. The server must never remove a screenshot other than the parent's own waiting one (section 7).

### 4.6 Errors and the other states (`SKILL.md` §13.10)

| ID | State | What shows |
|---|---|---|
| | Loading | The heading, then grey rows; hidden text "Loading." (as the built pages) |
| | Didn't load | The same load-failed box and **Try again** button the appointment page (S4) already shows. No new text. |
| | Not found: a wrong ID, someone else's appointment, or a child no longer linked | The same "can't be found" page S4 shows today, identical in every case (`SKILL.md` §4.4). No new text. |
| PP-77 | No clear answer: connection lost or a server error (`alert-box`, `wifioff` icon, takes focus, above the card) | "**We couldn't tell if it was removed** Check your signal or Wi-Fi, then try again. It won't be removed twice." The main button's label becomes "**Try removing again**". "Keep it" stays. |
| PP-78 | Still being saved: the first try is still running (`warn-box`, `clock` icon) | "**Still working on it** Please wait a moment, then press the button again. It won't be removed twice." The button pauses for the same few seconds as on Cancel. |
| PP-79 | Too many tries in a short time (`warn-box`, `clock` icon) | "**Please wait a few minutes** Then try again. Nothing was removed." |
| PP-80 | Offline | A line above the buttons: "**You're offline.** You can remove it when you're back online." The main button doesn't send (`aria-disabled`). |
| | Signed out meanwhile | To sign-in, as every private page. |

Dark peach and icons only; no red anywhere (`SKILL.md` §13.5 to §13.7).

## 5. What the clinic sees

Nothing new to learn; three places change by themselves and five small texts are added.

**Payment proofs, "To review".** The screenshot leaves the list on the next load and the count drops by one. No banner, no email.

**Payment proofs, "Waiting for payment".** The booking is listed again, because it needs payment and has no screenshot waiting. The row note (built `rowNote`) gains the removed count so the coordinator knows why it is back:

| ID | When | Row note |
|---|---|---|
| SU-80 | Removed only | "1 screenshot removed by the family. {n} more allowed." / "2 screenshots removed by the family. {n} more allowed." |
| SU-81 | Some not accepted and some removed | "{a} not accepted, {b} removed by the family. {n} more allowed." |
| | Not accepted only, or neither | As built |

**The review page of that screenshot** (still open in a coordinator's browser, or opened from an old link):

| ID | Part | Text |
|---|---|---|
| | Status chip | "Removed by the family" with the `info` icon. Already built. |
| SU-82 | Line where Approve and Reject were. Today it says "This proof was already reviewed…", which is untrue for a removed one | "The family removed this screenshot before it was reviewed, so there is nothing to approve or reject here." |
| SU-83 | The box shown when Approve or Reject is pressed after it was removed. Today: "Someone reviewed it a moment ago, or the booking changed." | "**This proof isn't waiting for review any more** Someone reviewed it a moment ago, the family removed it, or the booking changed. Nothing was changed by you. Its status is shown below." |
| SU-84 | **Not built.** Only if the clinic and counsel decide that a removed picture is no longer shown (section 8, open point 2): in place of the picture | "The family removed this screenshot, so the picture isn't shown." |

**The session on the calendar.** The seat's chip goes back from "Proof waiting for review" to "Waiting for payment". Already built.

**"Add screenshot" for that family** keeps working as today, and the limit text there already counts every screenshot on the seat (ADR 0047 Decision 3).

## 6. Accessibility notes for the build

- Heading takes focus on arrival; each box in 4.5 and 4.6 takes focus when it appears; the banner on S4 takes focus after the removal (the built `Notice` does this).
- "Remove this screenshot" on S4 is a real link, at least 44px tall, with text that makes sense out of context (`SKILL.md` §13.4).
- Buttons are 52px tall; on a phone they stack with 12px between them, so a thumb can't hit both.
- The busy state is spoken once through a status region, not by changing the button's name alone.
- Status is always icon plus words (`SKILL.md` §13.6). Colours are brand safe pairs only: navy on cream or white, white on deep sage, dark peach on white (`design/brand/brand.md`).
- The phone's Back button on the confirm page returns to S4 with nothing changed.
- Nothing about the screenshot is put in the URL, the tab title, or the device's storage.

## 7. Notes for the developer and the Chief AI

- **A new parent route is needed**; none exists. It needs an entry in the API contract (Chief AI) and an `Idempotency-Key`.
- **It must only ever remove the parent's own waiting screenshot** on their own seat: never one the clinic added, never another family's, never a decided one. The database already refuses the rest; the API should answer a refusal so the page can re-read and show 4.5. Another family's or an unknown ID answers like "not found" (`SKILL.md` §4.4).
- The portal's payment summary carries no screenshot ID today (`PortalLatestProof` has only who added it and its status). Either the route acts on "the waiting screenshot this parent sent for this seat", or an ID is added for the parent's own screenshots only. Developer's and Guardian's choice; the page works with either.
- **Permission tests** to add to cases 15 and 16 (CLAUDE.md): Parent A can't remove Parent B's screenshot in the shared session (looks like not found); a parent can't remove a clinic-added screenshot; can't remove an approved or rejected one; a therapist can't; removing never confirms or cancels a seat; also directly against the database.
- **Logs and the change log** hold no picture, file name or reference number for this action either (`SKILL.md` §5.27).
- The clinic row note needs a "removed" count per seat from the API (SU-80, SU-81).
- S6 (Cancel) needs no change: its "Already paid?" box already disappears when the newest screenshot is withdrawn.
- PP-22 in `design/payment-proof/notes.md` and the `checking_own` line in `design/parent-booking/spec.md` are replaced by PP-60. PP-05 (clinic-added) stands.

## 8. What was decided, and what is still open

### Decided (Owner, 2026-12-23)

1. **The confirm step is a page of its own** (Option 1). No confirm inside the payment card.
2. **The clinic gets no email and no notice** when a family removes a screenshot. The lists update by themselves and the row note (SU-80, SU-81) says why the booking is back.
3. **A parent may remove it at any time while it waits for the clinic's check**, even minutes before the session. The clinic can still take a new picture by Messenger and add it (ADR 0046).

No question for the owner remains.

### Still open: for the clinic and counsel, not decided by the owner

Each has a build default, so the build does not wait.

1. **Does a removed screenshot count toward the 3?** Clinic question 57 (`SKILL.md` §16.68). **Build default: it counts**, which is what the database does today; the page warns before the last one (PP-65). The designer's advice to the clinic when they answer: don't count removed ones. A parent who catches their own mistake saves the clinic a review. If the clinic says so, PP-64 and PP-65 are dropped and the rule changes with a decision record.
2. **What happens to the picture of a removed screenshot?** Today it is kept as long as any other (`SKILL.md` §16.59, a placeholder), and staff who open that proof still see it. **Build default: nothing changes.** PP-66 stays as worded and SU-84 is not built. The designer's advice: stop showing it to staff at once and delete the file at the next clean-up run, keeping the record that a screenshot was sent and removed. This is a rule about keeping personal data, so it needs the clinic, counsel and a decision record.
3. **Wording approval.** PP-60 to PP-80 and SU-80 to SU-84 go to the clinic with the other payment texts, best in the same batch as clinic question 57, since two of them depend on its answer. PP-66 also needs counsel.

## 9. Checks

**Wording (`slp-content-check`).** Every line above was read against the checklist's nine items. Items 1 to 6 and 8: nothing to fix (the texts are status and navigation wording). Item 7: service names in the mockup are sample names. Item 9: no clinical statement, so the tag is clinic approval, not SLP approval. In short: no clinical claim, no fee or amount, no refund or cancellation policy, no promise of a time, no child's condition, nothing about another family. PP-66 is the only line that touches a policy; it promises nothing specific and is tagged for counsel. Everything is `NEEDS CLINIC APPROVAL`.

**Self-review of the drawn screens.** I looked at 11 of the 16 screenshots against `SKILL.md` §13 and the brand: 01, 02, 03, 05, 09, 10, 11, 12 on the phone and 14, 15, 16 on desktop. Screenshots 02, 03, 11, 14 and 16 were taken again after the text-size fix below and the new versions were not looked at. This was my own read of the pictures: the UXKIN review tool is not connected, and I did not work through the ui-ux-pro-max checklist line by line.

What I found and fixed in the mockup:

1. The small print (PP-66, the offline line, "Parent: …" on the clinic rows) was drawn at 13 to 15px. Now 16px (`SKILL.md` §13.3).
2. The "not yet" step of the track was drawn in the lighter sage, which is too faint for small text on white. Now navy, told apart by its icon and weight.

Measured in the mockup at 375px: Menu and "Back to the appointment" are 44px tall, both buttons 52px; the page does not scroll sideways.

Left as it is, for the developer to match to the build rather than to my drawing: the appointment page and the clinic list are simplified copies of the built screens, drawn only to show where the new parts sit. The built components win for everything not listed in sections 4 and 5.

**Not checked.** Screen reader, 200% zoom, a real phone, a keyboard walk, colour contrast by tool (the pairs used are the brand's listed safe pairs; the light peach box background is my approximation of the built `warn-box`), reduced motion, and the `parent-persona-tester` run. Screenshots 04, 06, 07, 08 and 13 were taken and not looked at. The built pages were read, not run.

## 10. Screenshots

Phone is a 375px-wide window (the pictures are 360px wide where the page is long enough to scroll, because the scrollbar takes 15px); desktop is 1366×900. All data is made up.

**Where they are now:** `C:\Users\SOIT\Desktop\Love Faith Hope Speech Therapy\.playwright-mcp\`, each file name below with `withdraw-proof-` in front. That folder is git-ignored tool scratch space; it is the only place the screenshot tool is allowed to save. **Where they belong:** `design/parent-booking/withdraw-proof/screens/` in this worktree, under the names below. I have no tool that can copy a picture, so the Chief AI needs to copy them.

| File | Shows |
|---|---|
| `01-appointment-remove-link-phone.png` | The appointment while the clinic checks the parent's screenshot, with the new "Remove this screenshot" link |
| `02-confirm-phone.png` | The confirm page: what happens, "This one still counts", Remove screenshot, Keep it |
| `03-confirm-last-one-phone.png` | The confirm page when it is the last screenshot the booking can take |
| `04-removing-phone.png` | The button while the removal is sent |
| `05-removed-phone.png` | Back on the appointment: "Your screenshot is removed", upload available again |
| `06-already-approved-phone.png` | The clinic approved it meanwhile |
| `07-already-checked-phone.png` | The clinic did not accept it meanwhile |
| `08-already-removed-phone.png` | It was already removed |
| `09-clinic-added-phone.png` | A screenshot the clinic added: can't be removed here |
| `10-could-not-tell-phone.png` | No clear answer: "Try removing again" |
| `11-clinic-list-phone.png` | The clinic's Payment proofs page: the booking is back under Waiting for payment with the "removed by the family" note |
| `12-clinic-proof-phone.png` | The clinic's review page for a removed screenshot |
| `13-appointment-remove-link-desktop.png` | As 01, desktop |
| `14-confirm-desktop.png` | As 02, desktop |
| `15-removed-desktop.png` | As 05, desktop |
| `16-clinic-list-desktop.png` | As 11, desktop |
