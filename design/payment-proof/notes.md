# Payment proof flow: mockup notes (DRAFT)

Date: 2026-12-04. Status: options for the project owner and clinic owner to judge. Nothing here is approved. All names, numbers and screenshots are made up (§1.3).

> **Pointer (2026-12-08):** ADR 0019 (`SKILL.md` §5.30): one client per appointment; no Dyad or Play Group in Launch 1/2. This mockup holds the chosen options (not approved); its Dyad and Play Group samples stay as drawn (ADR 0019 Decision 3); the build follows ADR 0019 and shows one seat per appointment. See `design/staff-dashboard/notes.md` §6.2.

> **Note (2026-12-10): the parent phone bottom tabs are superseded.** Decided by the project owner on 2026-12-10: parents on a phone use the top bar with a Menu button (`design/emc-style/spec-option-b.md` §2 "App shell"), not the four bottom tabs (Appointments, Book, Children, Account) described below and drawn in this mockup and its phone captures. The approved captures are left as they are; the build follows the top bar. Where the "booking needs a payment proof" count then shows is not redrawn here; the Option B spec puts counts at the right of the menu item, as text. Redrawing this mockup's phone navigation is a follow-up, not done here. See `design/parent-booking/notes.md` (P6) and `design/parent-booking/spec.md`.

> **Note (2026-12-17): the Join button is now designed in `design/join-session/spec.md`** (ADR 0050). It is called "Join on Zoom", and its minutes and times come from the API. The mockup and captures 12 and 26 keep their first wording, as a record.

> **Note (2026-12-24): the clinic's Approve, Reject and refused texts below assume the family gets an email.** When the contact has no email, or the contact's link to the client has ended, `design/staff-proof-upload/spec.md` §5 "Will the family be emailed?" (SU-85 to SU-99) replaces them. After an approval that emails the family, the text is now "An email is on its way to {parent}.", not "We emailed" (SU-88). The mockup and captures 15 to 21 keep their first wording.

Rules this follows: `SKILL.md` §5.18, §5.22–5.29, §6.8, §7.4, §13, §14, §16.58, §16.63; ADR 0011, ADR 0012; PRD FR-30a, FR-30c.

## Files
- `mockup.html`: one clickable file holding all screens. Open it and use "All screens", or the Previous / Next links in the footer. Add `?capture` to the URL to show bottom bars at the end of the page (only used for full-page screenshots). Only outside request: Google Fonts (Lexend).
- `screens/`: PNGs. Phone captures are 390 px wide (full page unless noted). Coordinator desktop captures are 1280×900. Parent laptop captures (23–26) are 1280×800.

## Screen list (flow order)
| # | Screen | File | Mockup id |
|---|---|---|---|
| 01 | Parent: booking waiting for payment, "How to pay", Upload button | `01-parent-pending-phone.png` | `p-pending` |
| 02 | Parent: upload form, **option A** (one form), empty | `02-parent-upload-option-a-phone.png` | `p-upload-a` |
| 03 | Option A filled in: method, preview, reference | `03-parent-upload-option-a-filled-phone.png` | `p-upload-a-filled` |
| 04 | Parent: upload, **Option B (not chosen)** (gallery first, then a sheet), 390×844 | `04-parent-upload-option-b-phone.png` | `p-upload-b` |
| 05 | Error: wrong file type | `05-parent-error-wrong-type-phone.png` | `p-err-type` |
| 06 | Error: file too large | `06-parent-error-too-large-phone.png` | `p-err-size` |
| 07 | Error: connection dropped while sending | `07-parent-error-connection-phone.png` | `p-err-net` |
| 08 | Sending (loading), 390×844 | `08-parent-sending-phone.png` | `p-sending` |
| 09 | Received, waiting for the clinic (no Join button) | `09-parent-received-waiting-phone.png` | `p-submitted` |
| 10 | Not accepted: reason, upload again | `10-parent-not-accepted-reupload-phone.png` | `p-rejected` |
| 11 | 3 screenshots already sent: upload gone, contact the clinic | `11-parent-three-sent-phone.png` | `p-limit` |
| 12 | Confirmed, Join button (online, inside the join window) | `12-parent-confirmed-join-phone.png` | `p-confirmed` |
| 13 | Coordinator: approval list, soonest first (phone) | `13-coord-approval-list-phone.png` | `c-list` |
| 14 | Approval list (desktop) | `14-coord-approval-list-desktop.png` | `c-list` |
| 15 | Proof viewer, phone first view with the Approve / Reject bar, 390×844 | `15-coord-proof-viewer-phone.png` | `c-view` |
| 15b | Proof viewer, phone, full page | `15b-coord-proof-viewer-full-phone.png` | `c-view` |
| 16 | Proof viewer (desktop) | `16-coord-proof-viewer-desktop.png` | `c-view` |
| 17 | Reject: pick a reason, preview of what the parent sees (phone) | `17-coord-reject-reason-phone.png` | `c-reject` |
| 18 | Reject (desktop) | `18-coord-reject-reason-desktop.png` | `c-reject` |
| 19 | After approve: seat confirmed, family emailed, "Next" link (phone) | `19-coord-after-approve-phone.png` | `c-approved` |
| 20 | After approve (desktop) | `20-coord-after-approve-desktop.png` | `c-approved` |
| 21 | Approve refused: the seat couldn't be confirmed, nothing changed (§16.63 rollback) | `21-coord-approve-refused-phone.png` | `c-refused` |
| 22 | Empty list, plus the loading skeleton and the load-error line | `22-coord-empty-loading-phone.png` | `c-empty` |
| 23 | Parent on laptop: upload form, option A, with the Parent menu (1280×800) | `23-parent-upload-option-a-desktop.png` | `p-upload-a` |
| 24 | Parent on laptop: Option B (not chosen) as a dialog centred in the content area, preview beside the fields (1280×800) | `24-parent-upload-option-b-desktop.png` | `p-upload-b` |
| 25 | Parent on laptop: booking waiting for payment, card beside "How to pay" (1280×800) | `25-parent-pending-desktop.png` | `p-pending` |
| 26 | Parent on laptop: confirmed, Join button (1280×800) | `26-parent-confirmed-join-desktop.png` | `p-confirmed` |

**Laptop layout (2026-12-05, owner request).** At 960 px and wider every parent screen uses the shared app shell (`design/app-shell/notes.md`): a 248 px "Parent menu" on the left, the page beside it. Forms keep a 600 px column. Booking screens put the booking card (up to 600 px) beside a 280–340 px column with "How to pay" and the help box. Option B's phone sheet becomes a centred dialog. On phone and laptop, everything behind it is `inert` while it is open, and focus starts on the dialog. The coordinator "Payment proofs" badge is read out as "N waiting for approval" and is hidden at 0. **Owner menu decisions (2026-12-05, see app-shell O1–O4):** there is no parent "Payments" item. Instead, "Appointments" carries a badge for bookings that still need a proof ("1 booking needs a payment proof", none at 0), on the laptop menu and on the phone tab. The parent phone tabs are now Appointments, Book, Children, Account (Home and Help dropped). **Superseded 2026-12-10 (project owner): phones use the top bar with a Menu button, not bottom tabs; see the note at the top of this file.** The clinic phone and Messenger link moved to a portal footer on every parent screen ("Need help with the portal or a booking?", flagged `NEEDS CLINIC APPROVAL`) and to the Account page. All parent phone captures 01–12 and laptop captures 23–26 were retaken for this. On laptop the picker says "Choose a file" / "Click to pick the screenshot on this computer" instead of "Choose from gallery". The coordinator phone screens are unchanged. The coordinator desktop captures 14, 16, 18 and 20 were retaken because the staff menu now ends with "Sign out".

**Bug fixed in the same pass.** The hidden error line and empty preview in option A showed before anything was picked, because `.field-err` and `.preview` set `display` and so overrode the `hidden` attribute. A global `[hidden]{display:none!important}` fixes it. The phone capture `02-parent-upload-option-a-phone.png` was retaken after the fix (390 px, full page). Capture 03 has no hidden elements and did not change.

States per §13.10: loading (08, 22), empty (22), error (05, 06, 07, 11, 21, plus the load-error line in 22), success (09, 12, 19).

## Upload step: option A or B
**Decision: the owner chose Option A (one form) on 2026-12-05.** Option B (picture first) was considered and not chosen. The build uses A. Screens 04 and 24 are kept as a record, labelled "Option B (not chosen)".

- **A, one form (owner's choice).** Tap "Upload payment proof", then a single page: How did you pay? → Choose from gallery → preview → optional reference → Send proof. **Taps: Upload, method, gallery, pick photo, Send = 5.**
- **B, picture first (considered, not chosen).** Tap "Upload payment proof" and the phone gallery opens straight away. After picking, a sheet shows the preview with method chips, the optional reference and Send. **Taps: Upload, pick photo, method, Send = 4.**

**Why A, and why not B:** it reads top to bottom in the order the parent thinks ("I paid by GCash, here's the picture"). If they back out of the picker nothing is lost. It works the same with a keyboard and a screen reader, and error messages sit next to the field they belong to. B saves one tap, but opening the gallery with no explanation can confuse a parent who hasn't paid yet or can't find the screenshot, and cancelling the picker drops them back with no context. If parent testing (parent-persona-tester) shows people stalling on A, B could come back, but only as a new owner decision. The parts are the same.

**Under a minute on slow data:** both options need about 30 seconds of tapping. Sending is the slow part. A 640 KB screenshot is about 850 KB once base64-encoded (§5.24), which takes roughly 15–30 s on weak 3G. A 5 MB photo would take minutes. See developer question D1.

## Wording used
English first, with light Taglish where it reads naturally (§13.11). All payment wording; no clinical claims, so nothing here needs SLP approval. The reject reasons and the "How to pay" details need **clinic** approval.

| Where | Text |
|---|---|
| Status, unpaid | "Waiting for payment" (wallet icon) |
| Pending card | "To confirm this booking, pay the Initial Assessment fee by GCash or bank transfer, then upload a screenshot of your payment." |
| Primary button | "Upload payment proof" |
| Neutral timing line | "Please upload your proof before your session." (the only timing line, per §16.58) |
| How to pay | Amount: "Initial Assessment fee" (no number; `NEEDS CLINIC APPROVAL`). GCash 0000 000 0000, Sample Bank 0000-0000-00 (fake). |
| Tip | "A screenshot of the success screen in GCash or your bank app is enough. Screenshot lang po, okay na." |
| Method picker | "How did you pay?" GCash / Bank transfer (the only two methods §5.23–5.24 allow) |
| File field | "Your payment screenshot". "PNG, JPG or WebP, up to 5 MB." "Choose from gallery" |
| Reference | "Reference number (optional)". "On your receipt. It helps us find your payment faster." |
| Privacy line | "Only you and the clinic staff who check payments can see this screenshot. It is not saved on your phone by our site." |
| Submit | "Send proof" |
| Wrong type | "This file can't be used". "Please choose a picture (PNG, JPG or WebP). A PDF or other file won't work. Tip: take a screenshot of the success screen and pick that." |
| Too large | "This picture is too big". "It is 7.2 MB and the limit is 5 MB." "A screenshot is usually much smaller than a camera photo. You can also crop the picture first." |
| Connection | Replaced 2026-12-16 by PP-40 (the screen can't know that it wasn't sent) |
| Sending | "Sending your screenshot". "On slow data this can take up to a minute. Please keep this page open (huwag po munang isara)." |
| Received | Title and second line: PP-20 (replaced 2026-12-16). Status "Checking your proof". |
| What happens next | 1 The clinic checks your payment. 2 We email you when your booking is confirmed. 3 The Join button appears here [join window] before your session. (The value comes from the API. Line 3 needs the Join button built before accounts open on production: Join gate, `design/parent-booking/spec.md` §9) |
| Rejected | Status "New screenshot needed". "Why the clinic couldn't accept it" + reason, "What to do" + next step. "You can send 2 more screenshots for this booking." |
| Limit | "3 screenshots sent". "That's the most we can take for one booking, so the upload button is gone. Message us or call, and we'll help you finish this booking." |
| Confirmed | Status "Confirmed". "Payment approved. Your booking is confirmed." (PP-23). The button "Join on Zoom" and its lines: `design/join-session/spec.md` |
| Coordinator approve | "Approve and confirm seat" (desktop) / "Approve and confirm" (phone). "Approving confirms Mika's seat and emails Ana." |
| After approve | "Approved. Mika's seat is confirmed." "We emailed Ana. The Join button shows in her portal [join window] before the session." "Next: Sofia, Mon 7 Dec, 2:00 PM" |
| Approve refused | "Not approved: the seat couldn't be confirmed". "Nothing was changed. The proof is still waiting and no email was sent." + why |
| Access log | "Opening this proof is recorded in the access log." |

**Reject reasons** (a fixed list, no free text, in line with §10.10's preference for enums). `NEEDS CLINIC APPROVAL`:

| Staff picks | Parent sees |
|---|---|
| Screenshot is unclear or cut off | The screenshot is blurry or cut off, so we can't read the amount or reference number. Send a clear screenshot that shows the whole success screen. |
| Amount doesn't match the fee | The amount on the screenshot doesn't match the fee for this session. Please message us so we can sort it out. |
| Payment not found in our account | We couldn't find this payment in the clinic's GCash or bank account yet. Check it went to the account under How to pay, or message us with the date and time you paid. |
| Not a payment screenshot | This picture doesn't show a payment. Send a screenshot of the success screen after you pay. |
| Payment is for another booking | This payment seems to be for a different booking. Upload the screenshot for this booking, or message us. |

## Error and edge texts (parent payment screens, as built)
Added 2026-12-16, for the texts the developer wrote in PR #49. These rows win over the tables above and over the mockup. **Every row is `NEEDS CLINIC APPROVAL`**; none is clinical. "Keep" = the built wording stays; "Change" = the code still has other words. No row tells the parent who added a screenshot, its method or its reference number (ADR 0047 Decision 2). PP-01 to PP-08b are in `design/staff-proof-upload/spec.md`.

**The payment states**

| ID | When it shows | Final wording | Status |
|---|---|---|---|
| PP-20 | Just after the upload was saved (`201`) | Title: "We received your proof". Text: "Salamat po! We'll email you when your booking is confirmed. You can also check this page." (The title no longer says "we'll confirm soon": the clinic may not accept the screenshot, and no time is promised. No email goes out when a screenshot isn't accepted, so "We'll email you once the clinic has checked it" isn't always true) | Change |
| PP-21 | The parent's own screenshot waits for review | "We received your proof and the clinic is checking it. You don't need to send it again." (No promise that it will be confirmed) | Change |
| PP-22 | Same state, under "What happens next" | "Sent the wrong picture? Message us and we'll sort it out." (The portal has no "Remove it" yet) | Keep |
| PP-23 | The parent's own screenshot was approved | "Payment approved. Your booking is confirmed." | Keep |
| PP-24 | "How to pay", until the clinic gives its account details (O2) | "**How to pay** GCash or bank transfer. The clinic's account details show here once the clinic gives them." Placeholder: the real details replace it before production | Keep |
| PP-25 | Heading when the newest screenshot was rejected and the parent sent it | Reason `amount_mismatch`: "Please message us about your payment". Every other reason: "New screenshot needed" | Change (`amount_mismatch` only: that reason doesn't ask for a new screenshot) |
| PP-26 | The reason box | See the reason table below | Keep while the parent can still upload; change at the limit |

**The reject reasons, in two parts.** While the parent can still upload, both parts show, with the same words as today. At the limit (PP-08b) only "Why" shows, because "send a clear screenshot" is impossible there and the box already says to message or call.

| Reason code | Why | What to do |
|---|---|---|
| `unclear` | The screenshot is blurry or cut off, so we can't read the amount or reference number. | Send a clear screenshot that shows the whole success screen. |
| `amount_mismatch` | The amount on the screenshot doesn't match the fee for this session. | Please message us so we can sort it out. |
| `not_found` | We couldn't find this payment in the clinic's GCash or bank account yet. | Check it went to the account under How to pay, or message us with the date and time you paid. |
| `not_a_payment` | This picture doesn't show a payment. | Send a screenshot of the success screen after you pay. |
| `other_booking` | This payment seems to be for a different booking. | Upload the screenshot for this booking, or message us. |

`amount_mismatch` is the developer's wording and is kept: "this session" fits every service that needs payment, where the first draft named only the Initial Assessment.

**The upload was refused and the page reads the booking again.** The title of PP-30 to PP-34 is "**This screenshot wasn't added**". It speaks only about this try: an earlier try whose reply was lost may have been saved.

| ID | When it shows | Final wording | Status |
|---|---|---|---|
| PP-30 | `proof_limit` | "This booking already has 3 screenshots, the most one booking can take. Message us or call, and we'll help you finish this booking." | Change |
| PP-31 | `proof_waiting` | "The clinic is already checking a screenshot for this booking. You don't need to send it again." | Change |
| PP-32 | `already_paid` | "This booking is already confirmed, so you don't need to send a payment screenshot." | Change |
| PP-33 | `session_cancelled` | "This session was cancelled. If you already paid or have a question, please message us." | Change |
| PP-34 | `seat_not_open`, and `403` (`forbidden`) | "This booking can't take a screenshot now. Message us and we'll help." | Keep the words; `not_found` moves to PP-36 |
| PP-35 | `idempotency_key_reused` (any `422`) | "**We couldn't tell if your screenshot was sent** Please check this booking below. If it says the clinic is checking your payment or proof, you don't need to send it again. If it still says Waiting for payment, send your screenshot again." | Change |
| PP-36 | `404` (`not_found`). Its own title, with the alert icon: "wasn't added" can be false here, because a first try may have been saved before its reply was lost | "**We can't take a screenshot here** Check My appointments to see what is booked, or message us and we'll help." `NEEDS CLINIC APPROVAL` | Change (new) |

**The form stays open**

| ID | When it shows | Final wording | Status |
|---|---|---|---|
| PP-40 | No reply, or a server error (`network`) | "**We couldn't tell if your screenshot arrived** The connection dropped or something went wrong on our side. Your picture and answers are still here. Check your signal or Wi-Fi, then tap Try again. We won't save it twice." | Change |
| PP-41 | `503` (`busy`) | "**Please try again in a moment** Our system is busy right now. Your picture and answers are still here. Wait a moment, then tap Try again. We won't save it twice." | Change |
| PP-42 | `request_in_progress` | "**We're still saving your screenshot** Please wait a moment, then tap Try again. If it arrived, we won't save it twice." | Keep |
| PP-43 | Any other `400` (`bad_request`) | "**Your screenshot wasn't sent** Something in the form couldn't be used. Check your answers, then send it again. Or message us and we'll help." | Keep |
| PP-44 | `429` (`too_many_uploads`). The limit is per hour, so "wait a minute" is too short | "**Too many uploads for now** Your picture is still here. Please wait a while, then tap Try again. If you need help now, message us." | Change |
| PP-45 | The server says the picture is too big although the browser's check passed | Title kept: "This picture is too big". Text: "We couldn't take it at this size. Use a screenshot instead of a camera photo, or crop the picture first." (No size: "It is 4.8 MB and the limit is 5 MB" would make no sense) | Change |
| PP-46 | The phone couldn't read the chosen picture | Title kept: "The picture couldn't be read". Text: "Choose it again, or choose another screenshot." (Today title and text say the same thing twice) | Change |
| PP-47 | Sent with no picture | Title kept: "Choose your payment screenshot". Text: "Pick it from your photos or files." (Same reason as PP-46) | Change |
| PP-48 | Sent with no method | "Choose how you paid" / "Choose how you paid: GCash or bank transfer." | Keep |
| PP-49 | Reference number has other characters | "Check the reference number" / "Use only letters, numbers, spaces and dashes, up to 40. Or leave it empty." | Keep |
| PP-50 | Button that closes the form | "Not now" | Keep |

"We won't save it twice" is true because an unchanged retry sends the same key (`design/staff-proof-upload/spec.md` §6 item 6), and a seat takes only one waiting screenshot at a time (`SKILL.md` §5.24).

## How each screen meets the rules
- **No payment on the site (§5.22).** The site only shows how to pay and takes the screenshot. No card fields, no "Pay now".
- **Per seat (§5.23, §6.8).** Every parent screen names one child ("for Mika"). The coordinator list has one row per seat. The Dyad row says "this seat only", and approving it confirms only that seat.
- **Online only, no cash, no override (§5.18, §16.62).** Methods are GCash and bank transfer only (§5.23, §5.24, ADR 0011, ADR 0012). Adding another method (another e-wallet, online banking, cash) would need a clinic decision and an ADR first, then a change to SKILL.md. The picker does not offer one until then. No "paid at clinic" option, no "confirm without proof" or override control anywhere on the staff screens.
- **No amount field (§5.24).** No amount input. The fee is "Initial Assessment fee" with no number, and the amount on the sample receipt is hidden.
- **Upload limits (§5.24).** PNG / JPEG / WebP, 5 MB, 3 per seat: shown as a hint, checked in the browser (05, 06) and enforced by the counter (10: "2 more", 11: upload gone). The server still checks the first bytes; the browser check only saves data.
- **After upload (§5.23, §7.4).** 09 shows "We received your proof" (PP-20; the mockup still has the first title), status "Checking your proof", and **no Join button**, only a line saying when it will appear.
- **Approve confirms in one step (§5.25, §16.63).** The button is labelled "Approve and confirm seat" and the line under it says it emails the family. 19 shows the result. 21 shows the rollback case: nothing changed, the proof still waiting, no email.
- **Reject (§5.25).** The reason is picked from a list, the parent sees it (10) and can upload again. The seat stays pending.
- **Join (§7.4, §7.7).** 12 is online, confirmed, today, inside the window, so it has the Join button. It appears only on 12 (and 26, the same screen on a laptop). Its name and texts are now in `design/join-session/spec.md` (ADR 0050).
- **Who sees proofs (§5.26, §4).** The staff menu says "Coordinators and admins only". A therapist's menu has no "Payment proofs" item at all (developer note: hide it by role and refuse it in the API). The viewer shows the access-log line. The parent sees only their own thumbnail.
- **No other family (§5.25, §8.12).** No parent screen mentions a second child, family or proof. Coordinator screens are staff-only.
- **Auto-cancel not decided (§16.58).** No countdown, no "will be cancelled", no deadline. The only timing text is "Please upload your proof before your session." Staff screens show a neutral "Tomorrow" tag on the soonest row, nothing else.
- **No image kept on the device (§1.6, §9.9).** The preview uses an in-memory object URL only. Nothing goes to localStorage or the cache. The privacy line says so in plain words.
- **No fee, guarantee or credential invented (§1.8, §14).** None appears. The clinic phone and account details are flagged `NEEDS CLINIC APPROVAL`.
- **Neutral colours (§13.5–13.7).** Statuses use icon plus word on neutral tints: attention = peach tint with a dark-peach icon, info = mist tint, done = sage tint. Errors use dark peach with an icon, never red. No red/green anywhere.
- **Trademarks (§13.13).** No GCash or bank logos, only text labels. The sample receipt is a plain grey screen labelled "SAMPLE, NOT A REAL RECEIPT" that copies no app's look.

## Accessibility notes (WCAG 2.2 AA)
- **Keyboard and focus.** Everything is a real link, button, radio or file input, in reading order. Focus is a 3 px navy outline with an offset (`:focus-visible`), also on the radio cards (outline on the label), the gallery picker (`:focus-within`) and inputs. After a failed submit, focus moves to the error summary. The success bubble and the result banners take focus so screen readers announce them.
- **Target size (§13.4).** The audit script on every screen at 390 px found all product controls at least 44 px tall and wide: buttons 52 px, radio cards 56 px, method chips 48 px, Copy and Review 44–48 px, text links 44 px tall. The only smaller ones are links inside error sentences ("Choose a smaller picture", 20 px tall), which WCAG 2.5.8 exempts as inline, and they repeat a field that has its own 150 px target.
- **Labels and errors.** The method radios sit in a `fieldset` with the legend "How did you pay?". The file input is labelled by "Your payment screenshot" and described by the format hint and the error. The reference input has a visible `label`. Errors carry `aria-invalid` and `aria-describedby` and appear both in a summary and next to the field. The progress path is an `ol` with `aria-current="step"` and hidden text ("done", "to do now"). Status chips are text, not colour only.
- **Contrast** (brand safe pairs, §13.2–13.3). Body navy `#315166` on white 8.4:1 and on cream about 8:1. Muted text `#4F6675` on white about 6:1. White on deep sage `#4A6463` 6.4:1. Dark peach `#9A5F22` on the error tint `#FCF1E6` about 4.6:1. Navy on the peach tint about 7:1. Peach, blush and mist are used only as backgrounds.
- **Text size.** Body 16–17 px. Smallest product text 13.5 px (path labels, nav labels), which always sits under an icon or number. The 12.5 px dashed flags are mockup markers, not product text.
- **Reduced motion.** The spinner and skeleton stop under `prefers-reduced-motion`.
- **Paste / password managers.** Not applicable here (no sign-in on these screens). The reference field allows paste (`autocomplete="off"` only stops history suggestions).
- **Still to check on the built version:** axe run, 200% zoom, TalkBack with the Android photo picker, and Samsung Internet's file chooser (§13.8).

## Assumptions (the owner couldn't be asked midway)
1. Only the Initial Assessment needs payment (the ADR 0011 default), so the parent flow uses it. The Dyad row in the coordinator list is labelled as a sample that assumes the clinic turns payment on for Dyads.
2. The clinic shows its GCash number and bank account inside the portal (not on public pages), next to the Upload button.
3. Parents can withdraw an unapproved proof ("Sent the wrong picture? Remove it", §5.29). I assumed a withdrawn proof still counts toward the 3 (see O3).
4. The coordinator's "today" is Fri 4 Dec. Mika's session is Mon 7 Dec, 10:00–11:00 AM (sample length, the real one is a BR value).
5. The mockup's sample uses the setting's default join window (§7.4). The build takes the value from the API.
6. The staff dashboard has a left menu on desktop and a top bar on phones. The full staff dashboard is not designed yet. Since 2026-12-05 the parent portal uses the same left menu on laptop (`design/app-shell/notes.md`).
7. The logo in the mockup is a simplified mark drawn from brand.md (house + two speech bubbles), because the screenshot tool could not load local files. The real logo file replaces it.

## Open questions
**For the clinic owner**
- O1. Closed (ADR 0013 Decision 5, `SKILL.md` §14.5, 2026-12-05): a signed-in parent's payment screen may show the amount due for their own seat. The mockup keeps the placeholder "Initial Assessment fee" tagged NEEDS CLINIC APPROVAL until the clinic approves the amounts (§16.64).
- O2. Your real GCash number, account name and bank account to show under "How to pay", and the clinic phone and Messenger link.
- O3. Do the 3 screenshots per booking include ones the parent removed, or only ones the clinic rejected? After 3, should staff be able to allow one more?
- O4. Approve the reject reasons and the parent-facing text above, or tell us what to add.
- O5. §16.58 / Q41: if unpaid bookings are cancelled at the start time, we will add a clear notice and a reminder. Until you decide, the screens show none.
- O6. Should "Approve and confirm" ask "Are you sure?" first? It sends an email and can't be undone by the parent. The mockup uses one tap plus a clear label; a confirm step adds a tap.

**For the project owner / Chief AI**
- O7. ~~Option A or B for the upload step.~~ Closed 2026-12-05: the owner chose Option A (one form).
- O8. Should the coordinator also see a list of unpaid bookings with no proof yet, so staff can cancel by hand while §16.58 is open? It is not in FR-30c, so it is not drawn.
- O9. Who can undo an approval made by mistake? §5.25 stops the parent; the staff path is not defined.

**For the Full-Stack Developer**
- D1. Slow data: resize large pictures in the browser before upload (for example longest side 1600 px, re-saved as JPEG or WebP) so a 5 MB photo becomes about 300 KB. This also drops photo metadata early. The server rules stay as they are (§5.24). Needs a Chief AI decision, because it changes what is stored (a re-encoded copy, not the original).
- D2. Show real progress while sending (upload progress events) and keep the picture in memory if the request fails, so Try again resends without re-picking (07).
- D3. Use `accept="image/png,image/jpeg,image/webp"` with **no** `capture` attribute, so Android opens the photo picker or gallery rather than the camera.
- D4. iPhone camera photos are HEIC and will hit the wrong-type error. Screenshots are PNG, so the hint says "screenshot". Decide whether to convert HEIC in the browser.

## Not designed here
Booking itself, the full staff dashboard, notifications (§8: the confirmation email after approve uses the generic subject), the offline page (§9.10), and Play Group classes with unpaid seats (§16.61).

## Note for the Chief AI
The Playwright tool blocks `file:` URLs and this agent has no shell, so the screenshots were taken by loading the same HTML into a blank page through script. The screens match `mockup.html`. The tool also writes snapshot logs to `.playwright-mcp/` at the repo root (one new file this run, many from earlier runs). That folder sits outside `design/`; ignore it or add it to `.gitignore`.
