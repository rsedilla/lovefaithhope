# Staff upload of a family's payment screenshot: options and spec

Status: **Option chosen: B plus A's button (project owner, 2026-12-14, ADR 0047 Decision 1).** Wording is still DRAFT or `NEEDS CLINIC APPROVAL` as tagged; nothing here is approved for release. ADR 0046 Decision 3 still waits on the clinic owner (`SKILL.md` §16.78).
Mockup: `design/staff-proof-upload/mockup.html` (use the screen picker at the top). Research: `design/staff-proof-upload/research-comparison.md` (R1–R10 and X1–X6 below are numbered there).
Data: made-up names, times and numbers only (§1.3). The sample screenshot is drawn and labelled "SAMPLE, NOT A REAL RECEIPT"; it carries no fee and no real account number.

## 1. The job

The coordinator (a coordinator or admin account; at Launch 2 that is the clinic owner's own account, §4.23) has a GCash or bank-transfer screenshot that a family sent the clinic by Messenger or email. They attach it to **that family's seat** so it can be reviewed. The design must make three things true:

1. Fast: few taps from where they are.
2. It cannot land on the wrong family or seat (two identifiers, R4; payment belongs to the seat, §5.23, X6).
3. Adding never confirms the seat. Approving stays a separate step on the review screen (§5.18, §5.25; ADR 0046 Decision 3; API cases 15 and 16; R5, X1).

## 2. Assumptions (no questions could be asked mid-task)

- A1. Launch 2 has one client per appointment (§5.30, ADR 0019), so one seat per session. The shared-session case is drawn only for later (screen `b-shared`).
- A2. Only a coordinator or admin sees the "Add" controls. A therapist never sees them (case 15). With the single Launch 2 account, the clinic owner sees them in her admin role.
- A3. The coordinator usually has the picture on their **phone** (Messenger), so the phone layout is the main one; the desktop layout is the same form, wider.
- A4. The picture is chosen from the device's photos or files with a normal file input. No camera capture, no paste-from-clipboard in this version (paste could be added later; the file input already works with password managers and keyboards and needs no extra permissions).
- A5. The picture is checked in the browser for type and size before sending, and checked again on the server by its first bytes (§5.24). The browser check is only for a quicker message.
- A6. The upload uses the same rules as a parent upload (§5.24): PNG, JPEG or WebP, at most 5 MB decoded, at most 3 per seat (LF030), only one waiting at a time (partial unique, 23505), base64 JSON, `Idempotency-Key`, rate limit, no file name, no amount.
- A7. Nothing about the upload is emailed (booking-emails spec: payment-proof events queue no email of their own). The family is emailed only when the proof is approved (the Confirmed email, E43).
- A8. "Waiting for payment" means a seat that needs payment, is pending, its appointment is not cancelled, and has no proof waiting and none approved. Seats whose start time has passed are still listed until §16.58 is decided.

## 3. The three options

All three use the same form (seat card, method, picture with preview, optional reference, the "doesn't confirm" note, a button that names the child) and the same success and review screens. They differ in **where the coordinator starts** and **in which order they pick the family and the picture**.

### Option A: from the session (screens a-01 to a-03). Chosen (owner, 2026-12-14, ADR 0047 Decision 1), as the second way in next to B

The coordinator opens the session from My calendar or Today. The session panel (desktop side panel, phone full-height sheet) shows "No payment screenshot yet." and a tonal button **Add payment screenshot**. The form opens inside the same panel, with the seat card at the top. After adding, the panel shows a success box and **Review now**.

- Steps once the session is open: Add payment screenshot, choose method, choose picture, (pick in the phone's picker), Add = **about 5 taps**. Finding the session first adds 2–4 (menu, day, session).
- Wrong-family risk: low. The form only exists inside one seat (R1).
- Weak spot: the coordinator has to know the session date. A family's Messenger message often doesn't say it, so they search the calendar.
- Uses R1, R3, R4, R5, R6, R7, R9, R10.

### Option B: from a "No proof yet" list (screens b-01 to b-16). Chosen (owner, 2026-12-14, ADR 0047 Decision 1)

Payment proofs gets a new tab **No proof yet** next to To review / Approved / Rejected. The existing "Waiting for payment" tile links to it. The list shows every seat waiting for payment, **soonest session first**, grouped by day, with a **Find a family** search (child's or parent's name). Each row: time, child's full name, "Parent: …", service and mode, account note, and **Add screenshot**. That opens a full-page form for that one seat. Success leads to **Review now** or **Back to No proof yet**.

The same form is also reachable from the session panel (Option A's button), so the coordinator can start from either place. Both lead to the same page.

- Steps from the menu: Payment proofs, No proof yet, (type a name), Add screenshot, method, choose picture, (picker), Add = **about 6–7 taps**.
- Wrong-family risk: low. The row and the form both show child + parent + date (R4); the button says "Add to Mika's seat".
- Extra value: the list is also the coordinator's to-do list of families who still owe a proof, soonest first (R2), which today they would keep in their head or in Messenger.
- Uses R1, R2, R3, R4, R5, R6, R7, R9, R10.

### Option C: screenshot first (screens c-01 to c-03). Not chosen (ADR 0047, options considered)

The coordinator starts from the picture: **Add a screenshot a family sent** → choose the picture → "Whose payment is it?" search (child's or parent's name, results show child + parent + service + date) → check and add.

- Steps: about **8 taps**, three screens.
- Wrong-family risk: highest of the three. The coordinator matches a picture to a person from a search list, the step that goes wrong most often in accounting tools (QuickBooks/Xero matching, R8). The two "Mika" results in c-02 show why.
- The picture is held in browser memory only until matched, then sent once; no unmatched-inbox table (X2).
- Uses R3, R4, R5, R6, R7, R8, R9, R10.

### Decision: Option B, with Option A's button as a second way in

The project owner chose this on 2026-12-14 (ADR 0047 Decision 1), as the designer recommended. Build B and A's button; C's screens stay in the mockup only as a record of the option that was not chosen. The reasons:

- It has a natural starting point that doesn't depend on the coordinator knowing the session date: the family's name.
- It shows the coordinator who still owes a proof, soonest first, which is what they need before each day's sessions (the session can't get a Join button until the proof is approved).
- The form only ever belongs to one seat, so the wrong-family error is designed out rather than checked for (R1, R4).
- The extra cost over A is one tab and one list query. The form, errors and success screens are shared.

Option C was not chosen: more steps and the riskiest match. Its one advantage (start from the picture you have) is mostly covered by B's search.

## 4. Screens and states (Option B; A and C reuse the parts)

Screen IDs match the mockup's screen picker. Screenshots: `screens/<option>-<nn>-<name>-<desktop|phone>.png`.

| ID | Screen | State |
|---|---|---|
| b-list | Payment proofs, No proof yet tab | Default |
| b-loading | Same | Loading (skeleton rows, `role="status"` text) |
| b-empty | Same | Empty: every booking that needs payment has a screenshot |
| b-list-error | Same | Error: list didn't load |
| b-shared | Same, later | A shared session: one row per seat (not built in Launch 2, §5.30) |
| b-add | Add payment screenshot | Nothing chosen yet |
| b-filled | Same | Picture chosen: preview, type and size, the two checks |
| b-sending | Same | Sending (progress, "keep this page open") |
| b-added | Screenshot added | Success |
| b-err-type | Add payment screenshot | Error: not PNG / JPEG / WebP (browser check, or server says so) |
| b-err-size | Same | Error: larger than 5 MB |
| b-err-net | Same | Error: connection dropped; picture and answers kept |
| b-err-paid | Same | Error: seat already has an approved proof (LF032) |
| b-err-cancelled | Same | Error: session cancelled meanwhile (LF032) |
| b-err-waiting | Same | Error: a proof is already waiting for review (23505) |
| b-err-limit | Same | Error: 3 proofs already on this seat, whoever sent them (LF030; ADR 0047 Decision 3) |
| a-panel, a-form, a-added | Session panel | Button, form in panel, success in panel |
| c-pick, c-whose, c-check | Screenshot-first flow | Option C only |
| s-review | Review proof (existing screen, one addition) | Shows "Added by: You, from a message or email" (R9; ADR 0047 Decision 4) |
| p-staff-added | Parent portal, the family's own booking (phone) | A staff-added screenshot waits: "The clinic received your payment screenshot and is checking it" (ADR 0047 Decision 2; §5 "Parent portal") |
| p-limit | Parent portal, the family's own booking (phone) | The seat has 3 screenshots, whoever added them: "This booking has 3 screenshots" (PP-08b; ADR 0047 Decision 6) |

## 5. On-screen text

Tags: **DRAFT** = designer wording, needs the owner's OK. **NEEDS CLINIC APPROVAL** = a clinic practice the clinic owner must confirm. **OPEN §n** = waits on a listed decision. No string is clinical, the parent-portal strings PP-01 to PP-08b and the reject-screen strings SU-72 to SU-75 included; slp-content-check: PASS (no clinical claims, no outcomes, no fees, no credentials). `{child}` = child's first name; `{childFull}`, `{parentFull}`, `{parent}` = parent's first name.

### List (b-list and states)

| ID | Text | Tag |
|---|---|---|
| SU-01 | Tab: "No proof yet" with count | DRAFT |
| SU-02 | Tile (existing): "Waiting for payment" / "Booked, no proof sent yet"; now links to SU-01 | existing |
| SU-03 | Search label (visually hidden) "Find a family"; placeholder "Child's or parent's name" (short enough to show in full at 375 px) | DRAFT |
| SU-04 | Row: "{childFull}" / "Parent: {parentFull}" / "{service}, {online\|face-to-face}" | DRAFT |
| SU-05 | Row note: "No portal account" / "Has a portal account" / "1 screenshot not accepted. 2 more allowed." | DRAFT |
| SU-06 | Row button "Add screenshot"; accessible name "Add payment screenshot for {childFull}, {day}, {time}" | DRAFT |
| SU-07 | Footnote: "Only bookings that need payment and have no screenshot waiting are listed. Nothing is cancelled automatically if a proof doesn't come." | DRAFT, OPEN §16.58 |
| SU-08 | Loading: "Loading bookings waiting for payment…" | DRAFT |
| SU-09 | Empty: "Every booking that needs payment has a screenshot" / "New bookings that need payment show here until a screenshot comes in." / button "See To review ({n})" | DRAFT |
| SU-10 | List error: "The list didn't load" / "Nothing was changed. Check the connection, then try again." / "Try again" | DRAFT |
| SU-11 | Search, no match: "No booking waiting for payment matches "{q}". Check the spelling, or look in To review if the family already sent one." | DRAFT (not drawn) |

### Form (b-add, b-filled; also inside A and C)

| ID | Text | Tag |
|---|---|---|
| SU-20 | Page heading "Add payment screenshot" (browser tab titles: §7, never a name); back link "No proof yet" (A: "Back to the session") | DRAFT |
| SU-21 | Seat card label "This screenshot goes to"; "{childFull}"; "Parent: {parentFull}"; "Session" {service}; "When" {day}, {start} to {end}; chips mode + "Waiting for payment" | DRAFT |
| SU-22 | Method legend "How did the family pay?"; options "GCash", "Bank transfer" (required, none preselected) | DRAFT |
| SU-23 | Picture label "The screenshot"; hint "The picture the family sent you by Messenger or email. PNG, JPG or WebP, up to 5 MB." | DRAFT |
| SU-24 | Pick area "Choose the picture" / "From this device's photos or files" | DRAFT |
| SU-25 | After choosing: "{TYPE} picture, {size}" / "Before you add it, check:" / "It is from {parent}'s family (the name or number on it)." / "The whole success screen shows." / button "Choose a different picture" | DRAFT |
| SU-25c | Option C step 1 only, instead of the first check: "The name or number on it, to find the family next." | DRAFT |
| SU-26 | Desktop preview side card: "The picture you chose" / "Shown from this device only. Nothing is sent until you press Add." | DRAFT |
| SU-27 | Reference label "Reference number (optional)"; hint "If you can read it on the screenshot. Letters, numbers, spaces and dashes only." | DRAFT |
| SU-28 | Note: "**Adding doesn't confirm the seat.** The screenshot waits in To review. Approving it is a separate step, and only that confirms {child}'s seat and emails {parent}." Only when {parent} will be emailed; else SU-93 | DRAFT |
| SU-29 | Primary button "Add to {child}'s seat"; secondary "Cancel" | DRAFT |
| SU-30 | Under the buttons: "The change log keeps who added it, when, and the method. Never the picture or the reference number. {parent} isn't emailed when you add it." | DRAFT |
| SU-31 | b-add side card: "Where this comes from" / "Save the picture the family sent on Messenger or by email to this device, then choose it here." | DRAFT |
| SU-32 | b-add side card: "After adding it, delete the copy from this device's photos or downloads." | NEEDS CLINIC APPROVAL (and counsel; question 2, `SKILL.md` §16.79) |

### Sending and success

| ID | Text | Tag |
|---|---|---|
| SU-40 | "Adding the screenshot to {child}'s seat" / "On slow data this can take up to a minute. Keep this page open." | DRAFT |
| SU-41 | Success heading "Screenshot added to {child}'s seat" | DRAFT |
| SU-42 | "{child}'s seat is still waiting for payment. Nothing is confirmed yet, and {parent} hasn't been emailed." Only when {parent} will be emailed on approval; else SU-94 | DRAFT |
| SU-43 | Seat card label "Added to"; status chip "Proof waiting for review" | DRAFT |
| SU-44 | "Next" / "1. Review the screenshot: check the payment is in the clinic's GCash or bank history." / "2. Approving it confirms {child}'s seat and emails {parent}." Item 2 only when {parent} will be emailed; else SU-95; link ended: SU-96 in place of "Next" | DRAFT |
| SU-45 | Buttons "Review now" (primary), "Back to No proof yet" | DRAFT |
| SU-46 | Option A panel: "Screenshot added" / "The seat is still waiting for payment. Nothing is confirmed yet, and {parent} hasn't been emailed." / footnote "Approving is a separate step in Payment proofs. Only approving confirms the seat and emails {parent}." | DRAFT |

### Errors

Never red; dark peach `#9A5F22` border and icon with a heading (§13.5–13.7). Each says what happened, whether anything was saved when the screen knows it, and what to do.

| ID | When | Text | Tag |
|---|---|---|---|
| SU-50 | Summary above the form (type or size) | "There is a problem" + link to the field error | DRAFT |
| SU-51 | Not PNG/JPEG/WebP (browser check on type and first bytes; server `415`/validation) | Summary link "The file is a PDF: choose a picture". Field: "This file is a {PDF\|kind}. Choose a PNG, JPG or WebP picture. If the family sent a PDF, ask them for a screenshot of the success screen." Unknown kind: "This file isn't a picture we can use. Choose a PNG, JPG or WebP picture." | DRAFT |
| SU-52 | Larger than 5 MB | Summary "The picture is larger than 5 MB". Field: "This picture is {n} MB. The limit is 5 MB. Crop it, or ask the family for a screenshot instead of a camera photo." | DRAFT |
| SU-53 | No method chosen | "Choose how the family paid: GCash or bank transfer." | DRAFT (not drawn) |
| SU-54 | No picture chosen | "Choose the screenshot the family sent." | DRAFT (not drawn) |
| SU-55 | Reference has other characters or is over 40 | "Use only letters, numbers, spaces and dashes, up to 40. Or leave it empty." | DRAFT (not drawn) |
| SU-56 | Connection dropped / timeout / 5xx | "We couldn't tell if the screenshot was added" / "The connection dropped or something went wrong on our side. The picture and your answers are still here. Check the signal or Wi-Fi, then press Add again. It won't be added twice." | NEEDS CLINIC APPROVAL (changed 2026-12-16: after a lost reply the screen doesn't know) |
| SU-57 | Seat already has an approved proof: on opening the page, after LF032, or on the seat read again after a `422` | "{child}'s seat is already paid" / "A screenshot for this seat was approved on {day}, {time}. It doesn't need another one." / "Back to No proof yet" | NEEDS CLINIC APPROVAL (changed 2026-12-16: the approved one may be the one just sent, and the session may have been cancelled after the approval, so neither "Nothing was added" nor "the seat is confirmed" is always true) |
| SU-58 | The appointment was cancelled: same three moments as SU-57 | "This session was cancelled" / "{child}'s {day} session was cancelled, so this seat can't take a screenshot now." / "Back to No proof yet" | NEEDS CLINIC APPROVAL (changed 2026-12-16: replaces both the first spec text and the built one. "While you were adding" is false on opening the page; "wasn't added" can be false after a `422`) |
| SU-59 | 23505, one already waiting | "A screenshot is already waiting for review" / "This seat already has one screenshot waiting ({sent by the family in the portal\|added by staff}, {day}, {time}). Review that one first. You can add another only if you reject it." / "Review the waiting one", "Back to No proof yet" | NEEDS CLINIC APPROVAL (changed 2026-12-16: an approved seat takes no more screenshots, and the waiting one may be the one just added) |
| SU-60 | LF030, 3 already (staff and family uploads count together, ADR 0047 Decision 3) | "This seat already has 3 screenshots" / "That is the most one seat can take, whoever sent them, so no more can be added here. Message or call {parent} directly to sort out the payment." / "Back to No proof yet" | NEEDS CLINIC APPROVAL (changed 2026-12-16: "Nothing was added" taken out, as in SU-57). The staff-count part is decided (ADR 0047 Decision 3: after 3, staff sort it out with the family directly). §16.68 stays open only for whether a screenshot the family withdrew before review counts; until decided it counts (data model 1.6a). |
| SU-61 | Seat no longer pending for another reason (LF032, e.g. seat cancelled, payment no longer required) | "This seat can't take a screenshot now" / "It isn't waiting for a payment screenshot. Open the session to see why." | NEEDS CLINIC APPROVAL (not drawn; changed 2026-12-16: it also shows when the page opens, before anything was added) |
| SU-62 | 429 rate limit (counted per hour) | "Too many uploads for now" / "The picture and your answers are still here. Wait a while, then press Add again." | NEEDS CLINIC APPROVAL (not drawn; changed 2026-12-16: "a minute" was too short) |
| SU-63 | 403 (not coordinator/admin, or second step missing) | Standard staff "You can't do this" page; never shows the seat. | existing pattern |

**Error and edge texts added 2026-12-16** (written by the developer, taken over here). All `NEEDS CLINIC APPROVAL`, none drawn. "Keep" = the built wording stays; "Change" = the code still has other words.

| ID | When | Text | Status |
|---|---|---|---|
| SU-52b | The server says the picture is too big although the browser's check passed | Summary as SU-52's title without the number: "The picture is too big". Field: "The system couldn't take the picture at this size. Crop it, or ask the family for a screenshot instead of a camera photo." | Change |
| SU-54b | This device couldn't read the chosen picture | Summary "The picture couldn't be read". Field: "This picture couldn't be read. Choose it again." | Keep |
| SU-64 | `409 request_in_progress` | "The screenshot is still being saved" / "Wait a moment, then press Add again. If it arrived, it won't be added twice." | Keep |
| SU-65 | `503`, busy | "Please try again in a moment" / "The system is busy right now. The picture and your answers are still here. Wait a moment, then press Add again. It won't be added twice." | Change |
| SU-66 | Any other `400` | "The screenshot wasn't added" / "Something in the form couldn't be used. Check the answers, then press Add again." | Keep |
| SU-67 | `422`, and the seat couldn't be read again | "We couldn't tell if the screenshot was added" / "Look in To review first. If the screenshot isn't there, open the seat from No proof yet and add it again." | Change (a seat with a waiting screenshot isn't in No proof yet) |
| SU-68 | `422`, and the seat read again is open with nothing waiting | "We couldn't tell if the screenshot was added" / "We checked this seat again and no screenshot is waiting on it. Choose the picture again, check the answers, then press Add." | Change (the earlier try may have arrived and been rejected already; "so nothing was added" also argues with the title) |
| SU-69 | `404`, on opening the page or on sending | "We couldn't find that booking" / on opening: "Open it from the No proof yet list and try again."; on sending: "Look in To review first. If the screenshot isn't there, open the booking from No proof yet and add it again." | Opening: keep. Sending: change (an earlier try may have been saved before its reply was lost, so "Nothing was added" can be false) |
| SU-69b | The seat is loading, or didn't load | "Loading the booking…"; "The booking didn't load" / "Nothing was changed. Check the connection, then try again." | Keep |

After a `422`, a seat that is read again and is closed shows its own state instead: SU-57 to SU-61. These five texts therefore describe only the seat, never whether this try was added. The mockup still has the first wording of SU-57, SU-58 and SU-60; this table wins.

PP-04 and PP-06 below mention the Join button: it must be built before accounts open on production (Join gate, `design/parent-booking/spec.md` §9). It is designed in `design/join-session/spec.md` (ADR 0050).

The API maps LF032 into "already paid" vs "cancelled" vs other by reading the seat after the failed insert (the error code alone doesn't say which). The developer confirms this in `architecture/api-contracts.md` (Chief AI).

### Review screen addition (s-review)

| ID | Text | Tag |
|---|---|---|
| SU-70 | Row "Added by": "You, from a message or email, {day}, {time}" or "{staff name}, from a message or email, …"; for a parent upload: "{parent}, in the portal, …" | DRAFT; showing it is decided (ADR 0047 Decision 4) |
| SU-71 | Only when staff added it: note "**You added this screenshot yourself.** Before approving, find the payment in the clinic's GCash or bank history, not only on the picture." (another staff member: "**{name} added this screenshot.** Before approving, …") | DRAFT; showing it is decided (ADR 0047 Decision 4) |

### Reject screen for a staff-added screenshot (ADR 0047 Decision 5)

The reject screen is `design/payment-proof/` screen 17/18; only these strings differ when staff added the screenshot. "No message goes to {parent}" is said **once**, in the info box, not also under the question.

| ID | Text | Tag |
|---|---|---|
| SU-72 | Under "Why can't you accept it?": "Only the clinic sees this reason." (in place of the parent-upload hint "{parent} sees this reason in the portal and can upload again."); the reason list's `NEEDS CLINIC APPROVAL` flag stays | DRAFT |
| SU-73 | No "{parent} will see" preview box. Info box instead: "**No message goes to {parent}.** Tell them yourself by Messenger or phone, as you do for screenshots they send you." Link ended: SU-90 | DRAFT; decided (ADR 0047 Decision 5) |
| SU-74 | Button "Reject screenshot" (parent upload keeps "Reject and tell the family") | DRAFT |
| SU-75 | After rejecting: "No message went to {parent}. Tell them yourself by Messenger or phone. This seat can take 1 more screenshot." / "… 2 more screenshots." (at 3: "This seat has 3 screenshots, so no more can be added. Message or call {parent} directly to sort out the payment.", as SU-60). Link ended: SU-92 | DRAFT |

### Will the family be emailed? Added 2026-12-24

`SKILL.md` §5.18, §8.2, §8.25. Every text here is `NEEDS CLINIC APPROVAL`; none is drawn. Where it differs from a row above or from `design/payment-proof/`, this section wins.

**Three cases,** from two facts the API gives for the seat (the names Booking requests uses):

| Case | `contactLinked` | `willEmail` |
|---|---|---|
| **Emailed** | true | true |
| **No email** | true | false |
| **Link ended** | false | not used, whether or not an address is on file |

**Review page, proof waiting, session not cancelled**

| ID | Where | Emailed | No email | Link ended |
|---|---|---|---|---|
| SU-87 | Line under the buttons | As built: "Approving confirms {child}'s seat and emails {parent}." | "Approving confirms {child}'s seat. No email goes out for this one. Please tell the family yourself." | Not shown |
| SU-85 | Box, info icon, where "Check before you approve" and "Approve and confirm seat" are | – | – | "**This seat can't be confirmed**" / "{parent}'s link to {child} has ended, so this screenshot can't be approved. Cancel the session in your calendar. If it should still happen, book it again with a contact who is linked to {child}." / "If this payment was made, the clinic decides what happens with it. The website does nothing about it by itself." / link "Open {child}'s session" |
| SU-86 | Line under "Reject" | – | – | "You can still reject it if something is wrong with the screenshot itself." |

- **Link ended:** the Approve button, the check list and the SU-71 note are not drawn at all, not greyed out. "Reject" stays, as the outline button. The picture, the booking facts and the access-log line stay. Focus stays on the page title; SU-85 is not an alert.
- **Session cancelled** comes first, whatever the case: the built line ("The session was cancelled, so this proof can't confirm a seat…") shows, and neither SU-85 nor SU-87's line does. Today the line that promises an email also shows there; it must not.

**After approving, and an approval that is refused**

| ID | When | Text |
|---|---|---|
| SU-88 | Approved, and the answer's `confirmationQueued` is false | "**Approved. {child}'s seat is confirmed.**" / "No email goes out for this one. Please tell the family yourself." It replaces "No confirmation email could be queued for {parent}.", which sounds like a fault and doesn't say what to do. When it is true: "An email is on its way to {parent}." in place of "We emailed {parent}.", because the page can't know that it arrived (`design/add-family/spec.md` §10.1). The Join button sentence and the "Next" link follow as built |
| SU-89 | Approve refused with `409 link_ended`: the link ended after the page loaded. Alert icon, takes focus, as the built refused box. Never the "We couldn't find that proof" page: the proof is still in To review | Title and first line as built: "Not approved: the seat couldn't be confirmed" / "Nothing was changed. The proof is still waiting and no email was sent." Then: "Why: {parent}'s link to {child} has ended." Links as built: "Open {child}'s session", "Back to the proof". **Leave out** "You can also message or call {parent} about it." The proof is read again, so the page under the box shows SU-85 and no Approve button |

**Rejecting, link ended** (whoever added the screenshot). Emailed and No email stay as built, SU-72 to SU-75 included: a linked parent sees the reason in the portal, or staff tell them.

| ID | Where | Text |
|---|---|---|
| SU-90 | Info box, in place of "{parent} will see" and of SU-73 | "**{parent} isn't told about this,** because {parent}'s link to {child} has ended. Decide who needs to know, then tell them yourself." |
| | Hint under "Why can't you accept it?" | SU-72, "Only the clinic sees this reason." |
| | Button | SU-74, "Reject screenshot", never "Reject and tell the family" |
| SU-91 | Line under the buttons | "{child}'s seat stays waiting for payment." No count of screenshots left, because none can be approved |
| SU-92 | After rejecting | Title as built: "Not accepted. {child}'s seat is still waiting for payment." Text: "No message went to anyone. Decide who needs to know, then tell them yourself." No count |

**Adding page**

| ID | Where | Emailed | No email | Link ended |
|---|---|---|---|---|
| SU-93 | Note beside the form | SU-28 | "**Adding doesn't confirm the seat.** The screenshot waits in To review. Approving it is a separate step, and only that confirms {child}'s seat. No email goes out when you approve it, so please tell the family yourself then." | "**Adding doesn't confirm the seat.** The screenshot waits in To review, but it can't be approved." |
| SU-94 | After adding, under the title | SU-42 | "{child}'s seat is still waiting for payment. Nothing is confirmed yet, and no email was sent." | The same as No email |
| SU-95 | "Next", item 2 | SU-44 | "Approving it confirms {child}'s seat. No email goes out, so please tell the family yourself then." | No "Next" card: SU-96's box in its place |
| SU-96 | Box, info icon, **above the form; the form stays** | – | – | "**This seat can't be confirmed**" / "{parent}'s link to {child} has ended, so a screenshot for this seat can't be approved. You can still add one to keep it on record." / "Cancel the session in your calendar. If it should still happen, book it again with a contact who is linked to {child}." / "If a payment was made, the clinic decides what happens with it. The website does nothing about it by itself." / link "Open {child}'s session". **After adding:** the same, without "You can still add one to keep it on record.", and with the back link SU-45 or "Back to the session" beside it; no "Review now" |
| SU-98 | 3 screenshots already | SU-60 | SU-60 | Title of SU-60. Text: "That is the most one seat can take, whoever sent them, so no more can be added here. {parent}'s link to {child} has ended, so this seat can't be confirmed." / "Cancel the session in your calendar. If it should still happen, book it again with a contact who is linked to {child}." / links "Open {child}'s session" and the back link. Never "Message or call {parent}" |
| SU-99 | Picture errors SU-51, SU-52, SU-52b | As they are | As they are | Without "ask the family". SU-51: "This file is a {kind}. Choose a PNG, JPG or WebP picture." SU-52: "This picture is {n} MB. The limit is 5 MB. Crop it, or choose a smaller picture." SU-52b: "The system couldn't take the picture at this size. Crop it, or choose a smaller picture." |

SU-97 is not used.

**A cancelled booking, and the calendar (added 2026-12-27).** All `NEEDS CLINIC APPROVAL`; none is drawn.

| ID | When | Text |
|---|---|---|
| SU-100 | Rejecting a screenshot of a cancelled session or seat | Hint SU-72 and button SU-74, whoever added it, and no "{parent} will see" box: a cancelled booking shows no payment in the portal. SU-90 still shows for an ended link, and SU-73 for a screenshot staff added. Line under the buttons: "{child}'s booking was cancelled, so there is no seat to confirm." No count |
| SU-101 | After rejecting it | "Not accepted. {child}'s booking was cancelled." Then who was told, as SU-75, SU-92 or the built portal line. No count |
| SU-102 | Session panel on My calendar, a seat waiting for payment whose contact's link has ended; in place of "{child}'s family gets no Join button until…" | "The contact's link to {child} has ended, so this seat can't be confirmed, even with a payment." When it is the session's only seat, also: "Cancel the session. If it should still happen, book it again with a contact who is linked to {child}." "Add payment screenshot" stays |
| SU-103 | "Use a different link for this session", when every contact's link has ended | "For this one session, this link is used instead of your usual link. A contact who is no longer linked to the client can't join from the portal. Another parent who is linked and has an account can, once the session is confirmed." (`SKILL.md` §7.4) |

- **To review:** the SU-71 note is not on the card of an ended link either.
- **Session already started:** the Join button sentence after approving (SU-88) is left out.
- **A therapist** is told only while they still see that contact through another client; otherwise the API gives null and the panel keeps its usual text. Launch 2 has no such account (`SKILL.md` §4.23).

- **When the seat can't take a screenshot,** its own box replaces the form as today, in the built order: SU-57, SU-58, SU-59, SU-60 (link ended: SU-98), SU-61. SU-96 does not show with any of them; it shows only above an open form, and after adding. SU-59 stays as it is: its "Review the waiting one" opens the page with SU-85.
- SU-96 stands above the seat card, and above any error box. It is not an alert and doesn't take focus.
- After adding, the page uses the seat in the answer, not the one it loaded, because the link can end while the form is open.
- SU-30 ("{parent} isn't emailed when you add it") is true in all three cases and stays.
- "Add screenshot" in No proof yet, on the calendar and on the client's page stays.
- SU-46 (the panel version) is not built. If it ever is, it follows this table.

**What the API must give**

1. `contactLinked` and `willEmail` on the review page's proof, on the adding page's seat, and in the answers to add, approve and reject.
2. `409 link_ended` when Approve fails because the link ended, as in Booking requests. (Tested 2026-12-24: it answers `404` today, so the page wrongly says the proof may have been removed.)
3. `confirmationQueued` is true only when the email can reach the contact. (Tested 2026-12-24: today it is also true for a contact with no email.)
4. `willEmail` is true only if approving now would really send the email. To check: a seat whose session has already started.

**Open for the clinic (`clinic-questions.md` item 102):** when a family has paid and the contact's link then ended, what happens with the payment, and may the same screenshot be used if the session is booked again with another contact? No reject reason fits a good payment that can't be approved, so SU-86 doesn't suggest rejecting. Related: `SKILL.md` §16.65 and §16.90, and item 101.

### Parent portal: a screenshot the clinic added (ADR 0047 Decision 2)

A parent with a portal account sees, **on their own seat only**, that the clinic received the screenshot they sent by Messenger or email. They never see the image, the method, the reference number or who on staff added it, and never anything about another family's seat, a shared Dyad included (Decision 2). Decision 5: no message goes out when a staff-added screenshot is rejected; staff tell the family themselves.

**Where it shows:**
- The parent payment-proof screens in `design/payment-proof/` (not edited here; this spec only adds what differs when staff added the screenshot): "received, waiting" (`screens/09-parent-received-waiting-phone.png`), "confirmed" (`screens/12-parent-confirmed-join-phone.png`), "waiting for payment" with the upload form (`screens/01-parent-pending-phone.png`) and "three sent" (`screens/11-parent-three-sent-phone.png`).
- The parent booking screens of build step (c) (S1–S6): the booking card and the booking details must use these strings wherever they show the seat's payment state.
- Drawn as mockup screens `p-staff-added` (screenshot `screens/p-01-parent-clinic-added-checking-phone.png`) and `p-limit` (`screens/p-02-parent-booking-has-3-screenshots-phone.png`), in the parent-portal style of `design/payment-proof/`.
- PP-08 and PP-08b change two strings of `design/payment-proof/` screens 10 and 11 for **every** seat (one wording, whoever added the screenshots). That folder is not edited here; the step (c) build uses the PP-08 wording, and this spec wins where they differ.

| ID | State | Text | Tag |
|---|---|---|---|
| PP-01 | Staff-added screenshot waiting | Status chip (icon + word): "Checking your payment" | NEEDS CLINIC APPROVAL |
| PP-02 | Same | Progress steps: "Booked" (done) / "Payment received" (done) / "Clinic confirms" (now) | NEEDS CLINIC APPROVAL |
| PP-03 | Same | Note, `role="status"`: "**The clinic received your payment screenshot and is checking it.** You sent it to us by Messenger or email, and we added it to {child}'s booking. You don't need to send it again." | NEEDS CLINIC APPROVAL |
| PP-04 | Same | "What happens next": "The clinic checks your payment." / "We email you when your booking is confirmed." / "The Join button appears here [join window] before your session." (online only; the value comes from the API; same wording as `design/payment-proof/` screen 09) | NEEDS CLINIC APPROVAL |
| PP-05 | Same | In place of screen 09's thumbnail and "Remove it" link (a parent can withdraw only a screenshot they sent themselves): "Sent us the wrong picture? Message us and we'll sort it out." with "Message us" opening Messenger | NEEDS CLINIC APPROVAL |
| PP-06 | After staff approve it | The usual confirmed state from `design/payment-proof/` screen 12 (status "Confirmed", "Join on Zoom" in the join window: `design/join-session/spec.md`), plus the line "The clinic checked your payment. Your booking is confirmed." No thumbnail, method or reference. The Confirmed email carries E43 "We received your payment." as for any approval (booking-emails spec). | NEEDS CLINIC APPROVAL |
| PP-07 | After staff reject it | The seat goes back to waiting for payment: the usual "waiting for payment" state with the upload form from `design/payment-proof/` screen 01 (status chip "Waiting for payment"). No "not accepted" line and no reason, because the family never sent it through the site; staff tell them by Messenger or phone (Decision 5). The remaining count follows PP-08. | NEEDS CLINIC APPROVAL |
| PP-08 | The seat already has 1 or 2 screenshots, whoever added them (the count counts every screenshot on the seat, so it always matches the limit the database enforces; ADR 0047 Decisions 3 and 6) | Under the upload button, wherever the parent can still upload: "You can send {n} more screenshot for this booking." (n = 1) / "You can send {n} more screenshots for this booking." (n = 2). Neutral about who sent the earlier ones: never "you sent", "you have sent" or "you used". Replaces `design/payment-proof/` screen 10's "You can send 2 more screenshots for this booking." for every seat, staff uploads or not. | NEEDS CLINIC APPROVAL; count decided (ADR 0047 Decision 6) |
| PP-08b | The seat has 3 screenshots, whoever added them | Status heading "This booking has 3 screenshots" (replaces screen 11's "3 screenshots sent"). Body kept from screen 11: "That's the most we can take for one booking, so the upload button is gone. Message us or call, and we'll help you finish this booking." and the buttons "Message us on Messenger" (primary) and "Call the clinic". Status chip stays "Waiting for payment". Screen 11's "Latest reason from the clinic" box shows only when the most recent rejected screenshot is one the parent sent in the portal; when it was staff-added there is no reason to show (Decision 5), so the box is left out. Drawn as mockup screen `p-limit` (`screens/p-02-parent-booking-has-3-screenshots-phone.png`). | NEEDS CLINIC APPROVAL; count decided (ADR 0047 Decision 6) |

Accessibility: the chip and the progress step carry a word as well as the icon and colour; the progress list has a visually hidden ", done" / ", waiting" per step; PP-03 is announced once when the page loads; "Message us", "Message us on Messenger" and "Call the clinic" are at least 44 px targets. The browser tab title is "Appointments" (or the portal's existing booking-page title), never the child's name.

The parent never sees the image, method, reference or uploader of a staff-added screenshot (Decision 2); PP-08 and PP-08b show only a number and say nothing about who added the screenshots.

## 6. Behaviour rules

1. **Seat, not appointment.** Every control carries the `participant_id`. The URL is the seat's (e.g. `/staff/payments/seat/{participant_id}/add`). The form never shows another seat's family, even in a shared session (X6).
2. **Two identifiers everywhere** (R4): child's full name + parent's full name, plus session date and time, on the row, the form's seat card, the button text, the success screen and the error screens.
3. **No confirm dialog** (R7, X4). The preview, the two checks and the named button are the check. A wrong upload can still be rejected at review.
4. **Upload never confirms** (R5, X1). No "Add and approve" anywhere. Success leads to the review screen, which is the only place with "Approve and confirm seat".
5. **Client checks first, server decides.** Type by first bytes (`FileReader` on the first 12 bytes) and size before sending; the server repeats both (§5.24).
6. **Send once** (as built, the staff and parent upload forms alike; `SKILL.md` §11.5). The `Idempotency-Key` is made when the form is sent, not when the picture is chosen.
   - **New key** when any answer differs from the last send: the picture, the method or the reference number (spaces at its ends are ignored). Choosing a picture again counts as a change, even the same file. There is no amount field (§5.24).
   - **Same key** when the form is sent again with unchanged answers after no reply or a server error (SU-56), a busy server (SU-65), a request still being saved (SU-64) or too many uploads (SU-62). A request that arrived after all never makes a second row.
   - **Dropped after a definite answer:** success, or any other refusal (SU-51, SU-52, SU-57 to SU-61, SU-66 to SU-69). The next send gets a new key, even with the same answers.
   - The key lives in page memory only (§1.6, §9.9). A reload or closing the form starts again.
   - Booking, moving and cancelling follow the same idea: `design/parent-booking/spec.md` §4 "The idempotency key".
7. **Button disabled while sending** (shows SU-40); no double submit.
8. **No file name** anywhere: not shown, not sent, not stored, not logged (R10, §5.27). Show type and size only.
9. **No image after success.** The success screen does not fetch the image back. The browser drops its copy (`URL.revokeObjectURL`) on success or Cancel.
10. **No email, no push** on upload (A7).
11. **List freshness.** The No proof yet list reloads on focus and after an add. A seat that gets a proof elsewhere (parent upload) leaves the list on the next load.
12. **Phone.** Same form, one column; the preview stacks above the checks; the primary button is full width. No sticky bottom bar on staff screens (the staff design has none).

## 7. Keyboard, focus, screen readers

- The picker is a real `<input type="file" accept="image/png,image/jpeg,image/webp">` (no `capture` attribute, so the phone offers Photos and Files). It is visually styled as the dashed pick area but stays focusable and labelled by SU-23.
- Method is a `fieldset` + `legend` with native radios (arrow keys move between them).
- Reference: `<input>` with `autocomplete="off"`, `inputmode="text"`, `aria-describedby` on the hint, `maxlength="40"`.
- On submit with errors: focus moves to the error summary (`tabindex="-1"`, `role="alert"`); each summary link jumps to its field; each field error is tied with `aria-describedby`.
- On a server error (SU-56 to SU-62): focus moves to the alert heading.
- On success: focus moves to the success heading (SU-41, which keeps the child's name on the page).
- **Browser tab titles never hold a name** (child, parent or staff), because browsers keep titles in history and in the tab list. Titles: "No proof yet" (list), "Add payment screenshot" (form, all its error states), "Adding the screenshot" (sending), "Screenshot added" (success), "Payment proof" (review screen, and the reject screen), plus whatever site suffix the staff pages already use. The child's and parent's names stay in the on-page headings only (SU-21, SU-41, s-review heading).
- While sending: `role="status"` live text SU-40.
- Tabs on Payment proofs follow the APG tabs pattern (arrow keys between tabs, `aria-selected`), as in the existing Option B staff spec.
- The row button's accessible name includes the child's full name, day and time (SU-06), so a screen-reader list of buttons is not a list of identical "Add screenshot".
- The preview image has alt text "Payment screenshot you chose" (the real image is not described further; staff read it visually, and the reference field is optional).
- Visible focus: 3 px navy ring with offset (peach on the dark sidebar), as in `design/emc-style/spec-option-b.md`.
- Paste and password managers: no sign-in field here; the reference field allows paste.

## 8. Target size and tokens

- All buttons ≥ 44 px tall (primary 52 px, small 44 px); radio cards 56 px; pick area ≥ 120 px; text links on their own line padded to 44 px (§13.4).
- Tokens from `design/emc-style/spec-option-b.md`: cream page, white cards with 28 px radius, deep-sage sidebar, Nunito 800/900 headings (gradient on the last word of page titles only), Lexend 16 px body, chips `a` (peach, navy text) for "Waiting for payment", chips `i` (mist, navy text) for mode, "Proof waiting for review" and "Confirmed", outline chip for "Cancelled". Errors: dark peach `#9A5F22` with an icon and a heading, never red. No colour alone carries a status: every chip has an icon and a word.
- Seat card: 6 px sage left border, child's name in Nunito 900 at 28–32 px so it is the biggest text on the form.

## 9. What is recorded (and what is not)

| Where | What | Never |
|---|---|---|
| `lfh.payment` row | `id, participant_id, uploaded_by_user_id` (the coordinator or admin who added it), `method`, `reference_no` (if typed), `status = submitted`, `created_at` | amount, file name |
| `lfh.payment_proof` row | the image bytes and detected type, same transaction (LF033) | file name |
| Change log (audit) | INSERT on `payment`: the columns above, with `reference_no` shown as redacted (data model 1.6a / audit config) | the image, the file name, the reference number (§5.27) |
| `payment_proof` | not audited (holds the image) | n/a |
| Access log | opening the image on the review screen (§5.26) | the image |
| API logs | request id, route, status, timing | names, emails, phone numbers, the image, the reference number (case 14) |
| Outbox / email / push | nothing on upload | n/a |

## 10. For the developer (not a design decision; check with the Guardian)

- Staff upload endpoint: coordinator/admin only; therapists and parents get "not found" for another family's seat (cases 15, 16). It must not call `approve_payment()`.
- Parent visibility (ADR 0047 Decision 2): today parent RLS reads only rows the parent uploaded (data model 1.6a). Decision 2 lets a parent learn that **their own seat** has a staff-added screenshot waiting, was approved, or was rejected, without the image, method, reference number or uploader. The Chief AI has the developer design this as a migration with tests through the API and against the database (permission case 15). While a staff-added screenshot waits, the portal shows PP-01 to PP-05 and no upload form, so the parent never hits 23505.
- "No proof yet" list query: seats with `payment_required`, status `pending`, appointment not cancelled, no `submitted` or `approved` payment; plus the count of earlier rows for SU-05. Coordinator/admin only.

## 11. Questions and their answers

The project owner answered 3, 4, 5, 7, 10 and 11 on 2026-12-14 (ADR 0047). Questions 1, 2, 6 and 8 are for the clinic owner: they go to her as clinic list item 62, recorded in `SKILL.md` §16.78 (Decision 3 itself) and §16.79 (the device copy). Question 9 stays a later idea.

1. **Decision 3 itself** (§16.78): does the clinic owner confirm that staff may upload a family's screenshot for them? Nothing here goes to production until she does. **For the clinic** (clinic list item 62, §16.78).
2. **Device copy.** After the coordinator downloads the picture from Messenger to their phone or computer, should they delete it there (SU-32)? Where may staff keep these pictures? (Clinic owner; counsel for the Data Privacy Act.) **For the clinic** (clinic list item 62, §16.79). Until answered, SU-32 stays `NEEDS CLINIC APPROVAL`.
3. **Parent with an account.** **Decided (ADR 0047 Decision 2):** the parent sees, on their own seat only, that the clinic received their screenshot and is checking it; never the image, method or reference number. Strings PP-01 to PP-08b above.
4. **The limit of 3.** **Decided (ADR 0047 Decision 3):** staff uploads count toward the 3 per seat; after 3, staff sort it out with the family directly (SU-60). §16.68 stays open only for screenshots a family withdrew.
5. **"Added by" on the review screen.** **Decided (ADR 0047 Decision 4):** show who added it and "from a message or email", with the note to check the clinic's own GCash or bank history (SU-70, SU-71).
6. **Past sessions in the list** (§16.58): should "No proof yet" keep listing a seat after its session time has passed, or move it elsewhere? **For the clinic** (clinic list item 62, §16.58 unchanged). Until answered, SU-07 stays OPEN §16.58.
7. **Rejecting a staff-added proof.** **Decided (ADR 0047 Decision 5):** no message to the family; staff tell them by Messenger or phone. A parent with an account sees their seat back at waiting for payment (PP-07).
8. **Phone use.** Will the coordinator (at Launch 2, the clinic owner) mostly do this on a phone? **For the clinic** (clinic list item 62). The design works on both: B's list is the phone home for payments, and A's button covers the calendar on a computer.
9. **Later idea, not for now:** a "Share to the clinic site" target from Messenger on Android (Web Share Target), so the coordinator could share the picture straight into the add form. Needs a developer check against §1.6 and the PWA rules (§9).
10. **Which option.** **Decided (ADR 0047 Decision 1):** B plus A's button. C not chosen.
11. **PP-08, the parent's screenshot count.** **Decided (ADR 0047 Decision 6, project owner, 2026-12-14):** the count a parent sees includes staff uploads, in words neutral about who sent them: "You can send 1 more screenshot for this booking" and, at the limit, "This booking has 3 screenshots" (PP-08, PP-08b). Wording stays `NEEDS CLINIC APPROVAL`; built and tested with the parent screens, step (c).

## Change history

| Date | Change | By |
|---|---|---|
| 2026-12-13 | First version: three options, research, string table, states, open questions | UI/UX & Content Designer |
| 2026-12-13 | Phone layout fixed at 375 px (no overflow), sidebar shows a coordinator, search placeholder shortened (SU-03) | UI/UX & Content Designer |
| 2026-12-14 | Owner's decisions recorded (ADR 0047): B plus A's button chosen, C not chosen; parent-portal strings PP-01 to PP-08 and mockup screen `p-staff-added`; SU-60 updated for the shared limit of 3; questions 3, 4, 5, 7, 10 marked decided, 1, 2, 6, 8 sent to the clinic (item 62, §16.78, §16.79) | UI/UX & Content Designer |
| 2026-12-14 | Guardian run 1: browser tab titles carry no names (M1, §7); the clinic owner's first name replaced by the role in prose and "Coordinator Test (synthetic)" in the mockup (L1, `SKILL.md` §14.18). PP-08 decided (ADR 0047 Decision 6): neutral count wording PP-08 / PP-08b, new mockup screen `p-limit`, question 11. Reject screen for a staff-added screenshot written down (SU-72 to SU-75), "no message goes to {parent}" said once. Desktop staff screenshots re-shot for the sidebar name | UI/UX & Content Designer |
| 2026-12-16 | §6 item 6 corrected to the built retry-key rule. Developer-written error texts taken over (SU-52b, SU-54b, SU-64 to SU-69b); SU-56, SU-59, SU-61 and SU-62 reworded so each is true in every state. The parent's error texts (PP-20 to PP-50) are in `design/payment-proof/notes.md` | UI/UX & Content Designer |
| 2026-12-16 | Second round, after the texts were built: SU-57, SU-58, SU-60 and SU-68 no longer say whether this try was added; Join gate noted | UI/UX & Content Designer |
| 2026-12-17 | SU-69 on sending no longer says "Nothing was added" (Guardian run 1) | UI/UX & Content Designer |
| 2026-12-17 | PP-04: the join minutes come from the API. PP-06 and the Join gate note point to `design/join-session/spec.md` (ADR 0050) | UI/UX & Content Designer |
| 2026-12-24 | §5 "Will the family be emailed?": SU-85 to SU-99, for a contact with no email and a contact whose link to the client has ended (`SKILL.md` §8.25) | UI/UX & Content Designer |
| 2026-12-27 | SU-100 to SU-103: rejecting for a cancelled booking, and an ended link on My calendar; SU-71 not on the To review card of an ended link | Chief AI |
