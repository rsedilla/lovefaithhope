# Staff upload of a family's payment screenshot: options and spec

Status: **DRAFT, options for the owner to choose.** Nothing here is approved. ADR 0046 Decision 3 waits on the clinic owner (`SKILL.md` §16.78).
Mockup: `design/staff-proof-upload/mockup.html` (use the screen picker at the top). Research: `design/staff-proof-upload/research-comparison.md` (R1–R10 and X1–X6 below are numbered there).
Data: made-up names, times and numbers only (§1.3). The sample screenshot is drawn and labelled "SAMPLE, NOT A REAL RECEIPT"; it carries no fee and no real account number.

## 1. The job

Kim (coordinator or admin; at Launch 2 the clinic owner's own account, §4.23) has a GCash or bank-transfer screenshot that a family sent her by Messenger or email. She attaches it to **that family's seat** so it can be reviewed. The design must make three things true:

1. Fast: few taps from where she is.
2. It cannot land on the wrong family or seat (two identifiers, R4; payment belongs to the seat, §5.23, X6).
3. Adding never confirms the seat. Approving stays a separate step on the review screen (§5.18, §5.25; ADR 0046 Decision 3; API cases 15 and 16; R5, X1).

## 2. Assumptions (no questions could be asked mid-task)

- A1. Launch 2 has one client per appointment (§5.30, ADR 0019), so one seat per session. The shared-session case is drawn only for later (screen `b-shared`).
- A2. Only a coordinator or admin sees the "Add" controls. A therapist never sees them (case 15). With the single Launch 2 account, the clinic owner sees them in her admin role.
- A3. Kim usually has the picture on her **phone** (Messenger), so the phone layout is the main one; the desktop layout is the same form, wider.
- A4. The picture is chosen from the device's photos or files with a normal file input. No camera capture, no paste-from-clipboard in this version (paste could be added later; the file input already works with password managers and keyboards and needs no extra permissions).
- A5. The picture is checked in the browser for type and size before sending, and checked again on the server by its first bytes (§5.24). The browser check is only for a quicker message.
- A6. The upload uses the same rules as a parent upload (§5.24): PNG, JPEG or WebP, at most 5 MB decoded, at most 3 per seat (LF030), only one waiting at a time (partial unique, 23505), base64 JSON, `Idempotency-Key`, rate limit, no file name, no amount.
- A7. Nothing about the upload is emailed (booking-emails spec: payment-proof events queue no email of their own). The family is emailed only when the proof is approved (the Confirmed email, E43).
- A8. "Waiting for payment" means a seat that needs payment, is pending, its appointment is not cancelled, and has no proof waiting and none approved. Seats whose start time has passed are still listed until §16.58 is decided.

## 3. The three options

All three use the same form (seat card, method, picture with preview, optional reference, the "doesn't confirm" note, a button that names the child) and the same success and review screens. They differ in **where Kim starts** and **in which order she picks the family and the picture**.

### Option A: from the session (screens a-01 to a-03)

Kim opens the session from My calendar or Today. The session panel (desktop side panel, phone full-height sheet) shows "No payment screenshot yet." and a tonal button **Add payment screenshot**. The form opens inside the same panel, with the seat card at the top. After adding, the panel shows a success box and **Review now**.

- Steps once the session is open: Add payment screenshot, choose method, choose picture, (pick in the phone's picker), Add = **about 5 taps**. Finding the session first adds 2–4 (menu, day, session).
- Wrong-family risk: low. The form only exists inside one seat (R1).
- Weak spot: Kim has to know the session date. A family's Messenger message often doesn't say it, so she searches the calendar.
- Uses R1, R3, R4, R5, R6, R7, R9, R10.

### Option B: from a "No proof yet" list (recommended; screens b-01 to b-16)

Payment proofs gets a new tab **No proof yet** next to To review / Approved / Rejected. The existing "Waiting for payment" tile links to it. The list shows every seat waiting for payment, **soonest session first**, grouped by day, with a **Find a family** search (child's or parent's name). Each row: time, child's full name, "Parent: …", service and mode, account note, and **Add screenshot**. That opens a full-page form for that one seat. Success leads to **Review now** or **Back to No proof yet**.

The same form is also reachable from the session panel (Option A's button), so Kim can start from either place. Both lead to the same page.

- Steps from the menu: Payment proofs, No proof yet, (type a name), Add screenshot, method, choose picture, (picker), Add = **about 6–7 taps**.
- Wrong-family risk: low. The row and the form both show child + parent + date (R4); the button says "Add to Mika's seat".
- Extra value: the list is also Kim's to-do list of families who still owe a proof, soonest first (R2), which today she would keep in her head or in Messenger.
- Uses R1, R2, R3, R4, R5, R6, R7, R9, R10.

### Option C: screenshot first (screens c-01 to c-03)

Kim starts from the picture: **Add a screenshot a family sent** → choose the picture → "Whose payment is it?" search (child's or parent's name, results show child + parent + service + date) → check and add.

- Steps: about **8 taps**, three screens.
- Wrong-family risk: highest of the three. She matches a picture to a person from a search list, the step that goes wrong most often in accounting tools (QuickBooks/Xero matching, R8). The two "Mika" results in c-02 show why.
- The picture is held in browser memory only until matched, then sent once; no unmatched-inbox table (X2).
- Uses R3, R4, R5, R6, R7, R8, R9, R10.

### Recommendation: Option B, with Option A's button as a second door

- It has a natural starting point that doesn't depend on Kim knowing the session date: the family's name.
- It shows her who still owes a proof, soonest first, which is what she needs before each day's sessions (the session can't get a Join button until the proof is approved).
- The form only ever belongs to one seat, so the wrong-family error is designed out rather than checked for (R1, R4).
- The extra cost over A is one tab and one list query. The form, errors and success screens are shared.

Option C is not recommended: more steps and the riskiest match. Its one advantage (start from the picture you have) is mostly covered by B's search.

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
| b-err-limit | Same | Error: 3 proofs already on this seat (LF030; OPEN §16.68) |
| a-panel, a-form, a-added | Session panel | Button, form in panel, success in panel |
| c-pick, c-whose, c-check | Screenshot-first flow | Option C only |
| s-review | Review proof (existing screen, one addition) | Shows "Added by: You, from a message or email" (R9) |

## 5. On-screen text

Tags: **DRAFT** = designer wording, needs the owner's OK. **NEEDS CLINIC APPROVAL** = a clinic practice the clinic owner must confirm. **OPEN §n** = waits on a listed decision. No string is clinical; slp-content-check: PASS (no clinical claims, no outcomes, no fees, no credentials). `{child}` = child's first name; `{childFull}`, `{parentFull}`, `{parent}` = parent's first name.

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
| SU-20 | Page title "Add payment screenshot"; back link "No proof yet" (A: "Back to the session") | DRAFT |
| SU-21 | Seat card label "This screenshot goes to"; "{childFull}"; "Parent: {parentFull}"; "Session" {service}; "When" {day}, {start} to {end}; chips mode + "Waiting for payment" | DRAFT |
| SU-22 | Method legend "How did the family pay?"; options "GCash", "Bank transfer" (required, none preselected) | DRAFT |
| SU-23 | Picture label "The screenshot"; hint "The picture the family sent you by Messenger or email. PNG, JPG or WebP, up to 5 MB." | DRAFT |
| SU-24 | Pick area "Choose the picture" / "From this device's photos or files" | DRAFT |
| SU-25 | After choosing: "{TYPE} picture, {size}" / "Before you add it, check:" / "It is from {parent}'s family (the name or number on it)." / "The whole success screen shows." / button "Choose a different picture" | DRAFT |
| SU-25c | Option C step 1 only, instead of the first check: "The name or number on it, to find the family next." | DRAFT |
| SU-26 | Desktop preview side card: "The picture you chose" / "Shown from this device only. Nothing is sent until you press Add." | DRAFT |
| SU-27 | Reference label "Reference number (optional)"; hint "If you can read it on the screenshot. Letters, numbers, spaces and dashes only." | DRAFT |
| SU-28 | Note: "**Adding doesn't confirm the seat.** The screenshot waits in To review. Approving it is a separate step, and only that confirms {child}'s seat and emails {parent}." | DRAFT |
| SU-29 | Primary button "Add to {child}'s seat"; secondary "Cancel" | DRAFT |
| SU-30 | Under the buttons: "The change log keeps who added it, when, and the method. Never the picture or the reference number. {parent} isn't emailed when you add it." | DRAFT |
| SU-31 | b-add side card: "Where this comes from" / "Save the picture the family sent on Messenger or by email to this device, then choose it here." | DRAFT |
| SU-32 | b-add side card: "After adding it, delete the copy from this device's photos or downloads." | NEEDS CLINIC APPROVAL (and counsel, Q2) |

### Sending and success

| ID | Text | Tag |
|---|---|---|
| SU-40 | "Adding the screenshot to {child}'s seat" / "On slow data this can take up to a minute. Keep this page open." | DRAFT |
| SU-41 | Success heading "Screenshot added to {child}'s seat" | DRAFT |
| SU-42 | "{child}'s seat is still waiting for payment. Nothing is confirmed yet, and {parent} hasn't been emailed." | DRAFT |
| SU-43 | Seat card label "Added to"; status chip "Proof waiting for review" | DRAFT |
| SU-44 | "Next" / "1. Review the screenshot: check the payment is in the clinic's GCash or bank history." / "2. Approving it confirms {child}'s seat and emails {parent}." | DRAFT |
| SU-45 | Buttons "Review now" (primary), "Back to No proof yet" | DRAFT |
| SU-46 | Option A panel: "Screenshot added" / "The seat is still waiting for payment. Nothing is confirmed yet, and {parent} hasn't been emailed." / footnote "Approving is a separate step in Payment proofs. Only approving confirms the seat and emails {parent}." | DRAFT |

### Errors

Never red; dark peach `#9A5F22` border and icon with a heading (§13.5–13.7). Each says what happened, whether anything was saved, and what to do.

| ID | When | Text | Tag |
|---|---|---|---|
| SU-50 | Summary above the form (type or size) | "There is a problem" + link to the field error | DRAFT |
| SU-51 | Not PNG/JPEG/WebP (browser check on type and first bytes; server `415`/validation) | Summary link "The file is a PDF: choose a picture". Field: "This file is a {PDF\|kind}. Choose a PNG, JPG or WebP picture. If the family sent a PDF, ask them for a screenshot of the success screen." Unknown kind: "This file isn't a picture we can use. Choose a PNG, JPG or WebP picture." | DRAFT |
| SU-52 | Larger than 5 MB | Summary "The picture is larger than 5 MB". Field: "This picture is {n} MB. The limit is 5 MB. Crop it, or ask the family for a screenshot instead of a camera photo." | DRAFT |
| SU-53 | No method chosen | "Choose how the family paid: GCash or bank transfer." | DRAFT (not drawn) |
| SU-54 | No picture chosen | "Choose the screenshot the family sent." | DRAFT (not drawn) |
| SU-55 | Reference has other characters or is over 40 | "Use only letters, numbers, spaces and dashes, up to 40. Or leave it empty." | DRAFT (not drawn) |
| SU-56 | Connection dropped / timeout / 5xx | "The screenshot wasn't added" / "The connection dropped while sending. The picture and your answers are still here. Check the signal or Wi-Fi, then press Add again." | DRAFT |
| SU-57 | LF032, seat already has an approved proof | "{child}'s seat is already paid" / "A screenshot for this seat was approved on {day}, {time}, so the seat is confirmed. Nothing was added." / "Back to No proof yet" | DRAFT |
| SU-58 | LF032, appointment cancelled meanwhile | "This session was cancelled" / "{child}'s {day} session was cancelled while you were adding the screenshot, so it wasn't added. Nothing was saved." / "Back to No proof yet" | DRAFT |
| SU-59 | 23505, one already waiting | "A screenshot is already waiting for review" / "This seat already has one screenshot waiting ({sent by the family in the portal\|added by staff}, {day}, {time}). Review that one first. You can add another after you approve or reject it. Nothing was added." / "Review the waiting one", "Back to No proof yet" | DRAFT |
| SU-60 | LF030, 3 already | "This seat already has 3 screenshots" / "That is the most one seat can take, so no more can be added. Nothing was added." | DRAFT, OPEN §16.68 (what Kim does next, Q4) |
| SU-61 | Seat no longer pending for another reason (LF032, e.g. seat cancelled, payment no longer required) | "This seat can't take a screenshot now" / "It changed while you were adding it. Nothing was added. Open the session to see why." | DRAFT (not drawn) |
| SU-62 | 429 rate limit | "Too many uploads in a short time. Wait a minute, then press Add again. Your picture is still here." | DRAFT (not drawn) |
| SU-63 | 403 (not coordinator/admin, or second step missing) | Standard staff "You can't do this" page; never shows the seat. | existing pattern |

The API maps LF032 into "already paid" vs "cancelled" vs other by reading the seat after the failed insert (the error code alone doesn't say which). The developer confirms this in `architecture/api-contracts.md` (Chief AI).

### Review screen addition (s-review)

| ID | Text | Tag |
|---|---|---|
| SU-70 | Row "Added by": "You, from a message or email, {day}, {time}" or "{staff name}, from a message or email, …"; for a parent upload: "{parent}, in the portal, …" | DRAFT |
| SU-71 | Only when staff added it: note "**You added this screenshot yourself.** Before approving, find the payment in the clinic's GCash or bank history, not only on the picture." (another staff member: "**{name} added this screenshot.** Before approving, …") | DRAFT |

## 6. Behaviour rules

1. **Seat, not appointment.** Every control carries the `participant_id`. The URL is the seat's (e.g. `/staff/payments/seat/{participant_id}/add`). The form never shows another seat's family, even in a shared session (X6).
2. **Two identifiers everywhere** (R4): child's full name + parent's full name, plus session date and time, on the row, the form's seat card, the button text, the success screen and the error screens.
3. **No confirm dialog** (R7, X4). The preview, the two checks and the named button are the check. A wrong upload can still be rejected at review.
4. **Upload never confirms** (R5, X1). No "Add and approve" anywhere. Success leads to the review screen, which is the only place with "Approve and confirm seat".
5. **Client checks first, server decides.** Type by first bytes (`FileReader` on the first 12 bytes) and size before sending; the server repeats both (§5.24).
6. **Send once.** One `Idempotency-Key` per form fill, generated when the picture is chosen and kept for retries; a retry after SU-56 reuses it so a dropped-then-arrived request never makes two rows. Choosing a different picture makes a new key.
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
- On success: focus moves to the success heading (SU-41); the page title changes to "Screenshot added to {child}'s seat".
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
| `lfh.payment` row | `id, participant_id, uploaded_by_user_id` (Kim), `method`, `reference_no` (if typed), `status = submitted`, `created_at` | amount, file name |
| `lfh.payment_proof` row | the image bytes and detected type, same transaction (LF033) | file name |
| Change log (audit) | INSERT on `payment`: the columns above, with `reference_no` shown as redacted (data model 1.6a / audit config) | the image, the file name, the reference number (§5.27) |
| `payment_proof` | not audited (holds the image) | n/a |
| Access log | opening the image on the review screen (§5.26) | the image |
| API logs | request id, route, status, timing | names, emails, phone numbers, the image, the reference number (case 14) |
| Outbox / email / push | nothing on upload | n/a |

## 10. For the developer (not a design decision; check with the Guardian)

- Staff upload endpoint: coordinator/admin only; therapists and parents get "not found" for another family's seat (cases 15, 16). It must not call `approve_payment()`.
- Parent visibility: parent RLS reads only rows the parent uploaded (data model 1.6a), so a parent with an account won't see Kim's upload and would hit 23505 if they try to upload while it waits. See Q3.
- "No proof yet" list query: seats with `payment_required`, status `pending`, appointment not cancelled, no `submitted` or `approved` payment; plus the count of earlier rows for SU-05. Coordinator/admin only.

## 11. Open questions (for the clinic owner or project owner)

1. **Decision 3 itself** (§16.78): does the clinic owner confirm that staff may upload a family's screenshot for them? Nothing here is built until she does.
2. **Device copy.** After Kim downloads the picture from Messenger to her phone or computer, should she delete it there (SU-32)? Where may staff keep these pictures? (Clinic owner; counsel for the Data Privacy Act.)
3. **Parent with an account.** When Kim adds a screenshot for a family that has a portal account, they won't see it (they only see their own uploads) and can't send their own until it is reviewed. Should their portal say "The clinic added a payment screenshot for this session; it is being checked"? (Owner; this would change the RLS rule and the parent screens.)
4. **The limit of 3** (§16.68): should staff uploads count toward the 3 per seat? And after 3, what does Kim do: cancel and rebook, or can an admin allow one more?
5. **"Added by" on the review screen** (SU-70, SU-71): OK to show who added it and to add the "check the GCash or bank history" note when staff added it?
6. **Past sessions in the list** (§16.58): should "No proof yet" keep listing a seat after its session time has passed, or move it elsewhere?
7. **Rejecting a staff-added proof.** No email goes out on reject for a staff upload (the family never sent it through the site). OK that Kim tells the family herself by Messenger? (Clinic owner.)
8. **Phone use.** Will Kim mostly do this on her phone? If yes, B's list is the phone home for payments; if she uses a computer, A's button in the calendar matters more.
9. **Later idea, not for now:** a "Share to the clinic site" target from Messenger on Android (Web Share Target), so Kim shares the picture straight into Option C's flow. Needs a developer check against §1.6 and the PWA rules (§9).
10. **Which option:** A, B (recommended, with A's button too) or C?
