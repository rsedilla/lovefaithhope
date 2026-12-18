# AAC screening requests: spec for the developer

**Status:** final design of option A (ADR 0052, project owner, 2026-12-18: option A, O2 to O11 as recommended). The wording is not approved yet.
**Look:** `option-a/mockup.html` (stands alone; option B and C folders are kept as history only). Screenshots: `screens/final/`.
**Rules:** PRD FR-29, FR-30, FR-35, J9; `SKILL.md` §1.1, §1.6, §2.3, §2.4, §3.22, §3.23, §4.2, §4.4, §4.23, §5.14, §5.15, §5.19–5.21, §5.23–5.26, §5.31, §5.32, §8.9, §8.10, §9.9, §9.10, §13, §14, §16.35, §16.45, §16.85–16.87; `clinical/booking-rules.md` (BR) §1A, §1B, §5; `db/data-model.md` (DM) §1.7; ADR 0023, ADR 0051, ADR 0052. This file adds no rule. Where it goes past ADR 0052, section 11 says so.
**Not for the live site** until the licensed SLP answers §16.87 (`clinic-questions.md` 74 to 80 and 82). Staging only, with made-up data.

**Tags.** `C` = `NEEDS CLINIC APPROVAL`. `S` = `NEEDS SLP APPROVAL` (also needs the clinic's wording approval). `OPEN §n` = waits on that open question; the default is used until it is answered. Show tags on staging, never to families.
**Placeholders.** `{child}` is the nickname, or the given name if there is none (as `../my-children/spec.md`). `{parent}` on clinic screens is the parent's given name and family initial ("Ana H."). Dates are written "Tue 12 Jan 2027"; times "10:00 to 11:00 AM" (`../parent-booking/spec.md` §6).

## 1. Pages

An ID goes in the query string only, never in the path (§2.4). Pages are static shells that load from `/api/v1` after sign-in. Tab titles never carry a name.

| Page | Route (suggestion) | Tab title | Primary action |
|---|---|---|---|
| Request form, from a child's card | `/portal/aac/request?child=` | AAC screening request \| Love Faith Hope | Send to the clinic |
| Request form, from the Book page or the public AAC page | `/portal/aac/request?from=book` or `/portal/aac/request?from=aac-page` | same | Send to the clinic |
| Withdraw | `/portal/aac/withdraw?id=` | Withdraw request \| Love Faith Hope | Withdraw request |
| Clinic: list | `/staff/aac` | AAC screening requests \| Staff | Open (a row) |
| Clinic: one request | `/staff/aac/request?id=` | AAC screening request \| Staff | Book the screening |
| Clinic: book the screening | `/staff/aac/book?id=` | Book a screening \| Staff | Book and email the family |

- **Where the parent sees it:** on My children, inside the child's card (section 4). Portal home shows nothing new (O2).
- **Nothing is cached** (§1.6, §9.9): every API answer here is `Cache-Control: no-store`; the service worker caches no portal or staff data; nothing typed is kept on the device. Offline on opening any of these pages: the site's `/offline` page, with no names (§9.10).
- **Another family's ID**, a request that isn't there, or a child the parent can't see: AR-83, the same words, look and timing in every case (§4.4).

## 2. Where a request starts (O2)

| ID | Where | Final wording | Tag |
|---|---|---|---|
| AR-01 | My children, end of a linked or waiting child's card, when the child may get a new request (rule below) | Link: **Ask for an AAC screening for {child}**. Under it, a smaller link: What is AAC? (to `/learn/what-is-aac`) | C |
| AR-02 | Book a session, the line that is already there (`../parent-booking/spec.md` §3 S1, AAC line) | "Asking about AAC? Send an AAC screening request instead." The first link, "AAC", opens `/learn/what-is-aac`; its accessible name is "AAC, what it means". The second link opens `/portal/aac/request?from=book`, so Back returns to Book a session | C |
| AR-03 | The public AAC page ("What is AAC"), one button near the end | **Ask for an AAC screening**, to `/portal/aac/request?from=aac-page` | C |
| AR-04 | That address with no session | While it checks: "Opening the request form…". With no session (`401`), or accounts switched off (ADR 0042), the page goes on to the public request form with AAC chosen (`/request?service=aac`, Launch 1) using `location.replace`, so Back returns to the AAC page. It does **not** show the sign-in page | C |

**When AR-01 shows.** A child may get a new request when they are under 18, and have no open request (waiting or booked), no "Done" and no "Closed" showing on the card (section 4). The same rule decides the "Who is it for?" choices (AR-12). One rule, both places.

**18 or over** (`SKILL.md` §5.32). A person who is 18 or over on today's date in Manila can't be asked for in the portal, whatever their relationship to the parent. Their card has no "Ask" link. In the chooser they show the adult line (AR-14), never AR-13, even when they also have a request. No birth date on file counts as a child. The API checks this too and refuses the request. A request sent before the 18th birthday goes on as normal; only a new one can't be made.

## 3. The request form

One page. From a card, the child is fixed (AR-11). From the Book page or the public page, the first question is "Who is the screening for?" (AR-12), and the rest shows once a child is chosen.

### 3.1 Wording, top to bottom

| ID | Where | Final wording | Tag |
|---|---|---|---|
| AR-10 | Back link; title; line | Back: My children (from a card) or Book a session (from the Book page; from the public page: My children). Title: **AAC screening for {child}** (fixed child) or **AAC screening** (chooser). Line: "AAC means ways to communicate besides speaking, like pictures, signs, or an app or device. The screening helps the clinic plan the right support. It is not a test to pass or fail." | S (clinic Q75) |
| AR-11 | Fixed child | Avatar initial, "Screening for", **{child} {family initial}.** | C |
| AR-12 | Chooser: legend and choices | **Who is the screening for?** One choice per child the parent sees on My children (linked or waiting; a waiting child adds the small line "Waiting for clinic"), then **Me, or another adult**. Nothing chosen at first | C |
| AR-13 | Chooser: a child under 18 who can't get a new request (rule in section 2) | Under the choice, once chosen, instead of the rest of the form: "{child} already has an AAC screening request, or one was answered recently. See it on {child}'s card." [See my children] | C |
| AR-14 | Chooser: "Me, or another adult" (O3), or a person on the list who is 18 or over (section 2) | **For an adult, please message or call us.** The clinic will set up the screening with you. [Message us on Messenger] [Call the clinic]. Then a link: Or use our request form (to `/request?service=aac`). The rest of the form is hidden | C, OPEN §16.35, §16.45 |
| AR-15 | Chooser: the parent sees no child | Only "Me, or another adult", and above it: "To ask for a child, add the child on My children first." [Add a child] | C |
| AR-16 | Safety box, above the questions, always open (never behind a tap), with the phone icon on line 1 and the info icon on line 2 | **If an adult suddenly cannot speak, has slurred speech, a drooping face, or weakness in an arm or leg, call 911 or go to the nearest emergency room now. Do not wait for an appointment.** / If a child is losing words or skills they already had, please contact us or your pediatrician promptly. (Word for word from BR §5. Line 1 is bold. Navy box, no red, §13.7.) | S |
| AR-17 | Question 1 | Legend: **How does {child} mostly communicate now?** Hint: Tick all that apply. Choices: Speaking · Sounds · Gestures or signs · Pointing · Pictures · A device or app · Writing · Another way | S (clinic Q74) |
| AR-18 | Question 2 | Legend: **Does {child} use a communication board, app or device now?** Choices: Yes · No | S |
| AR-19 | Shown after "Yes" | Label: Which one? (optional). Hint: For example, a picture board or the name of an app. The therapist may ask you to bring it. | S |
| AR-20 | Question 3 | Legend: **Online or face-to-face?** Choices: Online · Face-to-face (small line: At the clinic in Binondo) · Either is fine | S, OPEN §16.87 (clinic Q78) |
| AR-21 | Question 4 | Legend: **Languages used at home.** Hint: Tick all that apply. Another language? You can name it in the note below. Choices: Filipino (Tagalog) · English · Hokkien · Bisaya · Bikol · Another language | S (clinic Q74) |
| AR-22 | Question 5 | Label: Anything else you'd like us to know? (optional). Hint: For example, good days or times to call. Please don't type a diagnosis or medical details here. The therapist asks about those later. Counter under it: {n} of 500 characters | S |
| AR-23 | Contact box (O5) | Heading **We'll contact you**, then the account's name, phone and email, then link: Change my contact details (to the account page). No phone on the account: "No phone number on your account, so the clinic will email you. You can add a number." | C |
| AR-24 | Above the button | The clinic reads each request, then calls or messages you to agree a time for the screening. | C (no reply time is promised, clinic Q68) |
| AR-25 | Button; line under it | **Send to the clinic.** "We don't save what you type until you send it. If you reload this page, you start again." | C |
| AR-26 | Help line, page foot | Need help? Message us on Messenger or call the clinic. | C |

### 3.2 Field rules

Check on Send, never while typing. Trim spaces at both ends. The API checks every rule again.

| Field | Needed | Rule | Saved as (DM 1.7) |
|---|---|---|---|
| Who (chooser only) | Yes | One of the listed children, under 18. "Me, or another adult" and a person of 18 or over send nothing | `client_id` |
| Communicates | Yes | At least 1 of the 8 | `communication_methods` |
| Board, app or device | Yes | Yes or No | `uses_aac_tool` |
| Which one | No | Only when Yes. Up to 100 characters (`maxlength`, and the API) | `aac_tool_name` |
| Online or face-to-face | Yes | One of 3 | `preferred_mode` |
| Languages | Yes | At least 1, up to all 6 (see section 11 item 3) | `home_languages` |
| Note | No | Up to 500 characters | `note` |

- **Not asked, worked out by the API:** `guardian_id` and `submitted_by_user_id` from the session; `for_whom` from the link's relationship (Mother, Father, Legal guardian: `my_child`; any other: `family_member`; never `myself` in the portal); `age_group` from the birth date on the day of sending, Manila date: under 13, or no birth date on file, `child`; 13 to 17 `teen` (where "teen" starts: `OPEN §16.87`, clinic Q76). Someone of 18 or over is refused (section 2), so the portal never saves `adult`.
- Choices are tiles at least 52 px high: check boxes for "tick all", radio buttons for one answer. Text boxes use `autocomplete="off"` (it is the child's data). Paste works everywhere.
- If "Yes" is changed to "No", the "Which one?" box hides and its text is not sent.

### 3.3 Errors

Each error sits above its question with the alert icon, tied to it with `aria-describedby`; the group gets `aria-invalid`.

| ID | When | Final wording | Focus from the summary | Tag |
|---|---|---|---|---|
| AR-30 | Any error, at the top | **Please check 1 thing** / **Please check {n} things**, then a link to each | The summary itself | C |
| AR-31 | Who not chosen | Choose who the screening is for. | First choice | C |
| AR-32 | No way of communicating ticked | Tick at least one way {child} communicates. | First tile | C |
| AR-33 | Yes or No not chosen | Choose yes or no. | "Yes" | C |
| AR-34 | Mode not chosen | Choose online, face-to-face or either. | First tile | C |
| AR-35 | No language ticked | Tick at least one language. | First tile | C |
| AR-36 | "Which one?" over 100, or the note over 500 (only reachable by a changed page; the API says so) | This is too long. Use {100 or 500} letters or fewer. | Box | C |

### 3.4 Sending

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-40 | Sending: button; screen reader | Sending…; "Sending to the clinic." The button ignores a second press (`aria-disabled`) | C |
| AR-41 | Sent, on My children, above the cards | **Sent to the clinic.** The clinic will read your request for {child}, then call or message you to agree a time. We'll email you when the screening is booked. Salamat po! | C |
| AR-42 | This child already has an open request (O7; `409` from the unique index) | **{child} already has an AAC screening request.** You don't need to send another. You can see it on {child}'s card. [See my children] | C |
| AR-43 | No clear answer (timeout, `5xx`, connection dropped) | **We couldn't tell if this was sent.** The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won't send it twice. [Try sending again] | C |
| AR-44 | The API clearly refused, no better text | **This wasn't sent.** What you typed is still here. Try again, or message us and we'll help. | C |
| AR-45 | Offline with the form open | **You're offline.** What you typed is still here. Send it when you're back online. | C |
| AR-46 | The child can no longer get a request (link ended, request answered meanwhile, turned 18), also when `?child=` is opened for such a child | AR-83 | C |

- Retrying follows `../parent-booking/spec.md` §4: the same `Idempotency-Key` while the answers are unchanged; a new one after a change or a clear answer. AR-43 never makes two requests.
- Say "wasn't sent" only when the API refused. Otherwise AR-43.
- If the session ends, the parent signs in and starts again; nothing typed is stored (§9.9).

## 4. The AAC section on the child's card (My children)

The section sits at the end of the child's card, under a thin line, after the card's own actions (`../my-children/spec.md` MC-07, MC-08, MC-10, MC-11 are unchanged). Heading **AAC screening** (h3), a status chip (icon and word, neutral colours, §13.5, §13.6), then the content.

**Fixes from the options (ADR 0052 follow-up):**
- **"Book for {child}" stays on every linked card**, whatever the AAC state (MC-08). The AAC section never hides it.
- **The date shows once.** When the screening is the child's next session, the card's "Next session" box (MC-07) carries the date, time, service and "See this appointment"; the AAC section has no date and says so (AR-53). Only when another session comes first does the AAC section show the screening's date itself (AR-54).

| ID | State (status in DM 1.7) | Chip | Final wording and actions | Tag |
|---|---|---|---|---|
| AR-50 | Waiting (`submitted`, `under_review`) | clock, **Waiting for clinic** | Track (AR-51) at step 2. "The clinic reads each request, then calls or messages you to agree a time for the screening." Then **See what you sent** (AR-60) and **Withdraw request** (link) | C (clinic Q68: no reply time) |
| AR-51 | The track (a real sequence, so numbered) | — | 1 **Sent** {date} · 2 **The clinic reads it and contacts you** · 3 **Screening booked**. Done steps show a tick; the current step is filled and read as "(this step now)". `aria-label="Where this request is"` | C |
| AR-52 | Waiting again after a screening that didn't go ahead (cancelled by anyone, O9; or missed, section 11 item 1) | clock, **Waiting for clinic** | AR-50, with this line first: "The screening on {date} didn't go ahead. The clinic will call or message you to agree a new time." Shows until booked again, withdrawn or closed | C, OPEN §16.87 (clinic Q79) |
| AR-53 | Booked (`scheduled`), seat confirmed, the screening is the next session | calendar, **Screening booked** | Track at step 3. "It's {child}'s next session, shown above." See what you sent. No date, no second "See this appointment" | C |
| AR-54 | Booked, another session comes first | calendar, **Screening booked** | Track at step 3. Box: **AAC Screening** / {date}, {time range} / Online or Face-to-face / [See this appointment]. See what you sent | C |
| AR-55 | Booked, the seat needs payment (S19), and no screenshot was sent yet, or the last one was added by the clinic and not accepted (PP-07) | wallet, **Waiting for payment** | AR-53 or AR-54 (date rule as above), then: "To confirm this screening, please pay by GCash or bank transfer, then upload a screenshot of your payment." [Upload payment proof] (to the screening's appointment page, which has the upload form) | C, OPEN S19 (clinic Q41) |
| AR-55a | A screenshot the parent sent is being checked | clock, **Checking your proof** (`../payment-proof/notes.md`, "Received") | AR-53 or AR-54, then PP-21: "We received your proof and the clinic is checking it. You don't need to send it again." No button, and no line that asks them to pay | C, OPEN S19 |
| AR-55b | A screenshot the clinic added for the family is being checked | clock, **Checking your payment** (PP-01) | AR-53 or AR-54, then PP-03: "**The clinic received your payment screenshot and is checking it.** You sent it to us by Messenger or email, and we added it to {child}'s booking. You don't need to send it again." No button, and no line that asks them to pay | C, OPEN S19 |
| AR-55c | The payment was approved (this confirms the seat, §5.25) | calendar, **Screening booked** | AR-53 or AR-54, then, for a screenshot the parent sent, PP-23: "Payment approved. Your booking is confirmed." For one the clinic added, PP-06: "The clinic checked your payment. Your booking is confirmed." | C, OPEN S19 |
| AR-55d | The last screenshot was sent by the parent and not accepted, and fewer than 3 were sent | wallet, **Waiting for payment** | AR-53 or AR-54, then PP-25: "**New screenshot needed**" and [Upload payment proof], as AR-55. For the reason `amount_mismatch`: "**Please message us about your payment**", with no upload button on the card. The reason itself shows on the appointment page (PP-26), not on the card | C, OPEN S19 |
| AR-55e | 3 screenshots were sent, whoever added them, and none is being checked or approved | wallet, **Waiting for payment** | AR-53 or AR-54, then PP-08b: "**This booking has 3 screenshots.** That's the most we can take for one booking, so the upload button is gone. Message us or call, and we'll help you finish this booking." [Message us on Messenger] [Call the clinic] | C, OPEN S19 |
| AR-56 | Done (`completed`: the therapist marked the screening attended) | check, **Screening done** | "{child}'s AAC screening is done. The therapist will talk with you about what comes next." No result, no colour (§5.21, §13.5). Shows for {days} days after the session, then the section goes and AR-01 does **not** come back | S (clinic Q77), OPEN §16.87 (asking again later) |
| AR-57 | Closed (`declined`, ADR 0023) | info, **Closed** | "This request is closed. If you'd still like an AAC screening for {child}, or have a question, message or call us." [Message us on Messenger] [Call the clinic]. Never a reason or a date of closing (§5.31). Shows for {days} days, then AR-01 comes back if the child is still under 18 (O10) | C |
| AR-58 | A child still waiting on My children (O4) | as AR-50 | The same section on the waiting card (MC-10, MC-11 stay above it). If the clinic links the child to a record it already holds, the request leaves the parent's view with no explanation (§16.86 default); if the link is not approved or withdrawn, the whole card goes (ADR 0051 Decision 8) | C, OPEN §16.86 |
| AR-59 | Withdrawn | — | No section; AR-01 shows again at once, if the child is under 18 | — |

- **Payment states (AR-55 to AR-55e).** The words are the portal's own, with their IDs: PP-01 to PP-08b in `../staff-proof-upload/spec.md`, PP-21 to PP-26 in `../payment-proof/notes.md`. If those change, these change with them. A family is never asked to pay or send a screenshot while one is being checked. The card never shows the image, the method or the reference number.
- `{days}` is the clinic setting used for "Not approved" (`SKILL.md` §3.23, default 30; ADR 0052 O10). AR-56 uses the same setting (section 11 item 4).
- Cards load with the list and refresh only after an action or a reload (MC rules). The AAC section is part of the list answer; "See what you sent" loads on the tap.
- A request is never shown on portal home, and never on another child's card.

### 4.1 See what you sent

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-60 | Button (`aria-expanded`), in AR-50, 52 to 55e | See what you sent | C |
| AR-61 | Open: a list of label and answer | Sent · Communicates by · Board, app or device (with "Which one" if given) · Online or face-to-face · Languages at home · Anything else ("None" when empty) | C |
| AR-62 | Loading; could not load | "Loading what you sent." (for screen readers; grey lines on screen) / "We couldn't load what you sent. [Try again]" | C |
| AR-63 | Under the answers | "To change something, message us. Or withdraw this request and send a new one." (Waiting only; not shown once booked.) If the person turned 18 since, only: "To change something, message us." | C |

## 5. Withdraw (O8)

Only while the request waits (`submitted`, `under_review`). Once booked, the parent cancels the appointment instead (section 6).

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-70 | Confirm page | Back: My children. **Withdraw the AAC screening request for {child}?** The clinic won't look at it any more. You can ask again later. [Withdraw request] [Keep the request]. If the person turned 18 since, the line "You can ask again later." is left out | C |
| AR-71 | Working: button; screen reader | Withdrawing…; "Withdrawing the request." | C |
| AR-72 | Done, on My children, above the cards | **Request withdrawn.** The clinic won't look at it any more. | C |
| AR-73 | The clinic booked or closed it meanwhile | **The clinic has already answered this request.** So it can't be withdrawn here. See {child}'s card for the latest, or message us. [See my children] | C |
| AR-74 | No clear answer | **We couldn't tell if the request was withdrawn.** Check your signal or Wi-Fi, then try again. [Try withdrawing again] | C |
| AR-75 | Offline | **You're offline.** You can withdraw this when you're back online. | C |
| AR-76 | Not waiting, not this family's, or not there | AR-83 | C |

- "Keep the request" and Back return to My children with nothing changed. Withdrawing needs an `Idempotency-Key`; a retry of a done withdraw answers "done".
- Withdrawing sends no email (to the parent or the clinic).

## 6. The screening appointment, on the parent's appointment pages

The screening is an ordinary single-client appointment of service **AAC Screening**: the appointment page, move, cancel and Join follow `../parent-booking/spec.md` and `../join-session/spec.md` unchanged (§5.15). Two lines are added:

| ID | Where | Final wording | Tag |
|---|---|---|---|
| AR-80 | Cancel confirm page, only for an appointment made from an AAC request | Under the usual question: "Your AAC screening request goes back to the clinic, and they will call or message you to agree a new time. If you no longer need the screening, you can withdraw the request on {child}'s card." | C, OPEN §16.87 (clinic Q79) |
| AR-81 | After cancelling, on the appointment page | The usual "cancelled" message, then the same line as AR-80, first sentence only | C |

## 7. Page states (parent)

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-82 | Form loading (the child, the account's contact details) | "Loading the form." for screen readers; grey shapes. The safety box (AR-16) and the AAC line (AR-10) show at once, before anything loads, because they need no data | C |
| AR-83 | Not found: another family's child or request ID, a child the parent can't see now, a request that isn't waiting (withdraw page) | **We couldn't find that.** It may have changed. See your list for the latest. [See my children] (same as MC-13, word for word) | C |
| AR-84 | The form could not load | **We couldn't load the form.** Check your signal or Wi-Fi, then try again. [Try again] | C |
| AR-85 | My children could not load | MC-04, unchanged | C |

## 8. Focus and announcements (parent)

| Moment | Focus goes to | Announced |
|---|---|---|
| A page opens | Page title (h1) | Title |
| Loading | Stays | AR-82 or AR-62, politely |
| Errors on Send | The summary (AR-30) | As an alert |
| A link in the summary | The question named in 3.3 | Question with its error |
| "Me, or another adult" or a person of 18 or over chosen | Stays on the choice | AR-14, politely |
| A child under 18 who can't get a new request chosen | Stays on the choice | AR-13, politely |
| AR-42, 43, 44, 73, 74, 83, 84 | The message | As an alert |
| AR-41, AR-72 | The message, above the cards | As a status |
| Sending, withdrawing | Stays on the button | Once, politely |
| Going offline or online | Stays | AR-45 or AR-75, politely, once |
| See what you sent opens or closes | Stays on the button | Expanded or collapsed |

Targets at least 44 × 44 px, links in a sentence too (§13.4). Body text 16 px, chips 14 px, no text under 14 px. Colours only from the mockup's tokens (the brand's safe pairs); status is always icon plus word, and no colour means good or bad (§13.5, §13.6).

## 9. Clinic screens (staff, screens 15 to 17)

Only the clinic owner's account sees these in Launch 2 (§4.23). The API keeps the coordinator rule: coordinators and admins see the list and act; a therapist never sees the list (§4.2). Opening a request and showing a phone number each write an `audit.access_log` row (§10.5).

### 9.1 The menu and the list (screen 15)

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-101 | Staff menu item, after "Booking requests" | **AAC screening**, with the waiting count (`submitted` + `under_review`); screen reader: "AAC screening, {n} waiting". No number when 0 | C |
| AR-102 | Title and line | **AAC screening requests.** Families asking for an AAC screening. Call or message the family, then book the screening or close the request. On the Waiting tab only, then: "Oldest first." (Booked is soonest first, Past is newest first) | C |
| AR-103 | Tabs | Waiting {n} · Booked · Past | C |
| AR-104 | Waiting row | **{child} {initial}.**, child or teen, age {n} · {parent} ({relationship}) · Sent {date} · Prefers {mode} · chip · [Open], read as "Open the request for {child}" | C |
| AR-105 | Row chips (icon and word, neutral) | **New** (`submitted`, never booked) · **Contacted** (`under_review`) · **Didn't go ahead, book again** (waiting again after a cancelled or missed screening, with the date under it: "Screening {date}") | C |
| AR-106 | Row note, case B in the table below: the parent still sees the child, and the link isn't confirmed (O4) | Under the name, with the link icon: "Child not linked yet. Check the child link first." Plain text, not a link (a small link in a table row would be under 44 px, §13.4); the request page has the full-size [Open the child link] (AR-125) | C |
| AR-107 | Row note, and the action card on the request page, case C in the table below: the parent no longer sees the child (§3.23, §16.86, ADR 0051 Decision 8) | "The parent can't see this request now, so it can't be booked from here. Please close it. If the parent is now linked to another record for this child, book the screening for that record." | C, OPEN §16.86 |
| AR-108 | Booked tab row | {child} · {parent} · Screening {date, time}, {mode} · chip **Booked** or **Waiting for payment** · [Open] | C |
| AR-109 | Past tab row, newest first | {child} · {parent} · chip **Done** {date}, or **Closed** {date} with "Reason: {reason}" · [Open]. Withdrawn requests don't show (nothing to do; the history stays, §12.13) | C |
| AR-110 | Loading | "Loading the requests." (grey rows) | C |
| AR-111 | Nothing waiting | **No requests waiting.** When a family asks for an AAC screening, it shows here. [Back to Today] | C |
| AR-112 | Nothing on Booked or Past | No requests here. | C |
| AR-113 | Could not load | **The list didn't load.** Nothing was changed. Check the connection, then try again. [Try again] | C |

**Which link text shows (a waiting request).** "The link" is the one between this parent and this child. Check C first. Exactly one case applies.

| Case | The link | Row note | Action card (9.2) | Close part and result |
|---|---|---|---|---|
| A | Confirmed | None | AR-124, with [Book the screening] | AR-126, AR-161: the family gets an email |
| B | Waiting for the clinic's answer | AR-106 | AR-125, no Book button | AR-126, AR-161: the family gets an email |
| C | Not approved, closed as a duplicate, or ended: the parent no longer sees the child | AR-107 | AR-107, no Book button, no [Open the child link] | AR-126a, AR-161a: no line says the family gets an email, because none is sent (AR-E1) |

- AR-107 is true for each link in case C. Closed as a duplicate: the parent is linked to the record the clinic already had, so the last sentence applies. Not approved or ended: the last sentence starts with "If", so it applies only when there is such a record; otherwise staff just close the request.
- Mark as contacted (AR-124) stays in cases B and C while the request is `submitted`.
- Waiting: oldest first, because the family is waiting longest. Booked: soonest screening first. Past: newest first, as long as the record is kept (§16.27 default).

### 9.2 One request (screen 16)

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-120 | Back; title; line | Back: All AAC requests. **AAC screening for {child} {initial}.** "Sent {date}, {time} by {parent} ({relationship})" and the row chip | C |
| AR-121 | First card | **What the family told us.** Screening for ({child}, age {n}, child or teen) · Communicates by · Uses a board, app or device (and which) · Prefers · Languages at home · Anything else. Under it: "Opening this request is recorded." | C |
| AR-122 | Staff safety prompt, under the answers, always shown | **If the note describes a sudden change.** If it suggests an adult suddenly can't speak, has slurred speech, a drooping face or arm weakness, call the family now and tell them to call 911 or go to the nearest emergency room. If a child is losing words or skills they already had, ask the family to contact their pediatrician promptly. | S |
| AR-123 | Contact card | **Contact.** Name · Email · Phone: [Show phone number] (the logged `guardian_contact()` read). "Showing the number is recorded." | C |
| AR-124 | Action card, waiting, link confirmed (case A in 9.1) | [Book the screening] (primary). "Call or message the family first to agree a time." Link: Mark as contacted (only while `submitted`; moves it to `under_review`, no email). After: the chip reads Contacted, focus stays, announced "Marked as contacted." | C |
| AR-125 | Action card, case B in 9.1: the parent still sees the child, and the link isn't confirmed. In case C the card shows AR-107 instead | No Book button. "{child} isn't linked yet. Confirm the child link first, then book." [Open the child link] | C |
| AR-126 | Close part, waiting only | **Or close it, with a reason.** One choice, none at first (ADR 0023): The family asked us to close it · We couldn't reach the family · Sent twice, the other request is kept · Other. [Close request] (secondary). "{parent} sees only that the request is closed, never the reason. We email {parent} to sign in for an update." No free text | S (the list, ADR 0023), C |
| AR-126a | Close part, case C in 9.1 (the parent no longer sees the child) | As AR-126, with this line in place of the last two sentences: "{parent} can't see this request, so we don't email them. The reason stays with the clinic." | S (the list), C |
| AR-127 | No reason chosen | Choose a reason. (focus to the first choice) | C |
| AR-128 | Booked | Action card: "Booked for {date}, {time range}, {mode}." [Open the appointment]. "To close this request, cancel the appointment first. The request then comes back here as waiting." No close part | C |
| AR-129 | Done or Closed | Action card: "Done {date}." or "Closed {date}. Reason: {reason}." Nothing to do | C |
| AR-130 | Loading; could not load | "Loading the request." / **The request didn't load.** Nothing was changed. Check the connection, then try again. [Try again] | C |

### 9.3 Book the screening (screen 17)

Reuses the parts of "Book for a family" (staff screen 24): free times from `lfh.free_slots()`, the online-consent tick (§5.19), and the payment line from the booking type (§5.23). Family, child and service are fixed from the request; there is no family or service step.

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-140 | Back; title; line | Back: {child} {initial}.'s request. **Book {child}'s AAC screening.** "For {parent}'s child {child} {initial}., from the request sent {date}. 1 hour." | C, S (length, BR §1B) |
| AR-141 | Mode | Legend: **Online or face-to-face?** Hint: "{parent} prefers {mode}." Preselected only when the family chose one mode; "Either" preselects nothing | C |
| AR-142 | Day and time | Legend: **Day and time.** Free times by day, one radio group. "Show later days" | C |
| AR-143 | Online consent, only for online with no consent in force at the current version | Tick box: "I read the online-session consent to {parent} and they agreed." Small: "Saved as recorded by staff, version {version}." Link: Read the consent text | S (consent text), C |
| AR-144 | Payment line | Not needed: "Payment: not needed for the AAC Screening (clinic setting)." Needed: "Payment: needed. {parent} is asked to pay and upload a screenshot. The screening is confirmed once you approve it." | C, OPEN S19 |
| AR-145 | Check box on the right | **Check and book.** Client · Service: AAC Screening · When · Mode | C |
| AR-146 | Button; line | **Book and email the family.** "The request moves to Booked. {parent} gets the usual booking email and sees the screening on {child}'s card." | C |
| AR-147 | Errors | No mode: "Choose online or face-to-face." No time: "Choose a day and time." Consent not ticked: "Tick the box once {parent} has agreed. If they haven't, choose face-to-face or book later." Summary as AR-30 | C |
| AR-148 | Booking: button | Booking… (ignores a second press) | C |
| AR-149 | Done, on the list (Waiting tab), as a status | **Screening booked for {child}.** {date}, {time range}, {mode}. We'll email {parent} the booking. (With payment: "…We'll email {parent} to pay and upload a screenshot.") | C |
| AR-150 | `409 slot_taken` | **That time was just taken.** Choose another time. Nothing was booked. (times reload; focus to the message) | C |
| AR-151 | The child already has a session at that time (§6.3) | **{child} already has a session at that time.** Choose another time. Nothing was booked. | C |
| AR-152 | No clear answer | **We couldn't tell if the screening was booked.** Check the connection, then try again. It won't be booked twice. [Try booking again] (same `Idempotency-Key`) | C |
| AR-153 | Online closed: no approved consent text (§5.20) | "Online" is not a choice. "Online booking isn't open yet: there is no approved consent text. Book face-to-face, or wait." | C |
| AR-154 | `/staff/aac/book` opened for a waiting request in case B or C of 9.1 | No form. Case B: the AR-125 text and [Open the child link]. Case C: the AR-107 text. Both: link back to the request (AR-140) | C |
| AR-155 | `/staff/aac/book` opened, link confirmed, and the AAC Screening service is switched off | No form. "The AAC Screening service is switched off, so this can't be booked now." Link back to the request (AR-140) | `NEEDS CLINIC APPROVAL` |

- Booking and the request's move to `scheduled` (with `screening_appointment_id` and `handled_by_user_id`) happen in one transaction, or not at all. `booked_by_user_id` is recorded (§5.19). The usual booking email is queued by the seat, as for any booking (section 10).

### 9.4 Races and closing

| ID | When | Final wording | Focus | Tag |
|---|---|---|---|---|
| AR-160 | Closing: button | Closing… | Stays | C |
| AR-161 | Closed, on the list, as a status | **Request closed.** Reason kept: {reason}. We'll email {parent} to sign in for an update. The email doesn't name {child} or give the reason. | The message | C |
| AR-161a | Closed in case C of 9.1 (the parent no longer sees the child) | **Request closed.** Reason kept: {reason}. {parent} can't see this request, so we don't email them. | The message | C |
| AR-162 | The parent withdrew meanwhile (any action refused) | Title: **AAC screening request.** **{parent} withdrew this request.** Nothing was booked or closed, and there is nothing left to do. [All AAC requests] | The message, as an alert | C |
| AR-163 | Already answered (booked or closed a moment ago, maybe in another tab) | Title: **AAC screening request.** **This request already has an answer.** Nothing was changed just now. [All AAC requests] | The message, as an alert | C |
| AR-164 | No clear answer, closing or marking | **We couldn't tell if your answer was saved.** Check the connection, then try again. [Try again] | The message, as an alert | C |

- AR-162 and AR-163 show after the API refuses an action; the open page doesn't watch for changes. Each action names the request version it was made on.
- **Closing** sets `declined` with the reason, keeps `handled_by_user_id`, and queues the nameless update email (section 10) in the same transaction, unless the parent no longer sees the child (case C in 9.1). Close is allowed only from `submitted` and `under_review`.
- **A cancelled or missed screening** sends the request back to `under_review` with `screening_appointment_id` cleared, keeping the old link in the history (ADR 0052 Follow-ups; section 11 item 1 for "missed"). It shows again in Waiting with the AR-105 "Didn't go ahead" chip.

### 9.5 The screening appointment (therapist view)

No separate screen in Launch 2 (one account, §4.23). On the session panel and the appointment page of an **AAC Screening** made from a request:

| ID | When | Final wording | Tag |
|---|---|---|---|
| AR-170 | Section, open at first | **From the screening request.** Communicates by · Uses a board, app or device (and which) · Languages at home · Anything else. No contact details here | C |
| AR-171 | Recording the session | The usual attendance choice (Attended · Did not attend) and [Save]. Line: "Marking it attended completes the screening. AAC Intervention can then be booked for {child}. No result is recorded." | C |

- **Permissions (§4.2):** a therapist role sees the request answers only for their own screening appointment (DM 4.5 row `aac_screening_request`); never the list, the phone, or another therapist's screenings. Opening the section is logged.
- Attended sets the request to `completed` (§5.21, no outcome stored). "Did not attend": section 11 item 1.

## 10. Emails (wording for the Chief AI to place in `../booking-emails/spec.md`)

This spec does not edit the email spec. These are the words needed. No email names the child or carries the reason (§8.9, §8.10).

| ID | Email | Wording needed | Tag |
|---|---|---|---|
| AR-E1 | **Request closed** (O11): the kind DM 1.12 already lists, `screening_update`, rendered with the **§6.8 "Request not approved" text word for word**: E90 subject, E91 preview, E92 lead ("There is an update on a request you sent us. Please sign in to see it."), E93 button **Open my portal** to `/portal/children`, then E12, E15, E16, E84. Placement: add to §6.8 that the same text is used for `screening_update` when an AAC request is closed; that it is **not** sent when the parent withdrew, nor when the parent can no longer see the child (AR-107); and move `screening_update` out of §1's "Not written here" list | C |
| AR-E2 | **Booked:** no new words. The seat queues the usual email: **Confirmed** (§6.3, E40–E46) when no payment is needed, or **Waiting for payment** (§6.1, E20–E28) when it is. The service line reads "AAC Screening" | C |
| AR-E3 | **Cancelled screening** (§6.5): one new line, in place of E67, only for an appointment made from an AAC request (the worker can read the request's ID and status, DM 1.7): `The clinic will call or message you to agree a new time for the screening. If you no longer need it, you can withdraw the request in your portal.` + E11 button **Open in portal** to `/portal/children` | C, OPEN §16.87 (clinic Q79) |
| AR-E4 | **New request, to the clinic** (O11, §16.85): queued, not sent until the clinic answers §16.85. Subject: `New AAC screening request - {clinic_short_name}`. Preview: `Open the staff area to read it.` Body: `A family sent an AAC screening request. Open the staff area to read it, then call or message the family.` Button **Open AAC requests** to `/staff/aac`. No family name, child name or answers | C, OPEN §16.85 |

Withdrawing and marking as contacted send nothing.

## 11. Departures and additions beyond ADR 0052 (for the Chief AI)

1. **A missed screening** ("Did not attend") is not covered by O9. Default drawn here: it sends the request back to waiting, like a cancel (AR-52, AR-105, 9.4), with the neutral "didn't go ahead" wording that covers both. Without this, the card would show "Screening booked" with a past date forever. Needs the clinic's yes (could join clinic Q79) and the developer's trigger.
2. **Withdrawing a waiting child** (My children MC-70) with an open screening request: default here, the screening request is withdrawn in the same step, and MC-70 gains the line "Your AAC screening request for {child} will be withdrawn too." (`C`). That line goes in `../my-children/spec.md` (Chief AI to place).
3. **Languages:** DM 1.7 has `CHECK cardinality(home_languages) BETWEEN 1 AND 5`, but the SLP's draft list has 6 choices. Default here: allow all 6 (the migration already planned for ADR 0052 can widen the check to the list's length). Otherwise the form needs an extra error, which would be odd for a parent.
4. **"Done" shows for the same {days} setting as "Closed"**, and after a completed screening the "Ask" link doesn't come back (asking for a second screening is by message). ADR 0052 is silent; tagged `OPEN §16.87` for the SLP.
5. **The public AAC page button** goes through `/portal/aac/request?from=aac-page`, which sends a visitor with no session to the public form instead of the sign-in page (AR-04). This implements O2 on a static page that can't tell if someone is signed in (§2.3).
6. **Staff wording:** `under_review` is shown as **Contacted**, set by "Mark as contacted"; the third tab is **Past** (done and closed) instead of "Closed". Close is allowed only while waiting; a booked screening is cancelled first (AR-128).
7. **Booking waits for the child link** (AR-125): the clinic can't book a screening for a child who isn't linked yet, because the parent couldn't see the appointment.
8. **Close reasons:** the ADR 0023 list is kept as drawn on screen 16. With one open request per child (O7), "Sent twice, the other request is kept" now only fits a request that duplicates one the family made by message or the public form. Ask the SLP / Speech Therapist Advisor whether to keep that wording.
9. **Correcting attendance.** The attendance screen (AR-171) is not built yet. When it is, changing "Did not attend" to "Attended" must also correct the card: the request goes from waiting to done (AR-56). The reverse must correct it too: from done back to waiting, with the "didn't go ahead" line (AR-52).
10. **The closed email is not checked again when it is sent.** The parent's access is checked when the clinic closes the request and the email is queued. If the access ends after that, the email still goes out. It has no name and no reason (AR-E1), so it tells nothing about the child.

## 12. What the screens need from the API

The API design is the developer's.

| Part | Needs |
|---|---|
| My children list | Per child, the AAC state: none, waiting (and whether a screening didn't go ahead, with its date), booked (appointment ID, date, mode, whether it is the next session, seat payment state as AR-55 to AR-55e: none sent, being checked, approved, not accepted and if the reason is `amount_mismatch`, the count, and whether the parent or the clinic added the last one), done (date), closed (shown until). Whether AR-01 may show |
| See what you sent | One request's answers, own family only, on request |
| Form | The child (name to show, fixed mode) or the chooser list with each child's "may ask" flag and whether they are 18 or over (AR-13 or AR-14); the account's name, phone, email |
| Send | Create, with a required key. Clear answers for: sent, already has an open request (`409`), not found, wrong field (which one) |
| Withdraw | Only from waiting. Clear answers: done, already answered, not found. Required key |
| Staff list | Waiting (oldest first) with chip state, child-link state; Booked; Past with reason; the menu count |
| Staff request | Answers, contact (phone by the logged read), version, child-link state (case A, B or C in 9.1), whether the AAC Screening service is switched on (AR-155) |
| Staff actions | Mark as contacted; book (slot, mode, consent, key) as one transaction with the request; close with a reason. Clear answers: done, slot taken, child busy, withdrawn, already answered |

**Must be true before this ships**
1. One open request per child in the database (partial unique index), and a parent withdraw only from `submitted` and `under_review` (DM 4.5 policy).
2. A parent reads only their own family's requests, and the answer for anyone else's ID is the same "not found" as for a missing one (§4.4, API test case 1).
3. Cancelled (and, if agreed, missed) screening appointments send the request back to waiting while the history keeps the old link (ADR 0052 Follow-ups).
4. The close reason column exists with the ADR 0023 list (migration), and the reason never reaches the parent's API answers, the outbox payload or the email.
5. `lfh_worker` reads only the request's ID and status (DM 1.7).
6. A portal request for someone of 18 or over (Manila date) is refused, whatever the page shows (section 2, §5.32).

## 13. Checks on the mockup

| Check | Result |
|---|---|
| 47 states: 30 parent at 390 px (all checked by script), 17 clinic at 1366 px (6 checked by script: list, request, book, not linked, Past, appointment) | No sideways scrolling |
| Links, buttons, tiles and tabs | At least 44 px high (tiles 52 px). The one link under 44 px (in a list row) became plain text |
| Text | 16 px body, 14 px chips and small lines; nothing under 14 px except the staging-only approval tags |
| Colour | Brand tokens only; status is icon plus word; the safety box and errors use navy and the brand's dark peach ink, no red (§13.5–13.7) |
| Fixes from the options | Date shows once on a booked card; "Book for {child}" kept on every linked card; no links to options B and C |
| `slp-content-check` | Section 14 |

**Not checked:** a real phone, a screen reader, zoom to 200%, tabbing by hand, or the clinic screens at phone width. The mockup was opened in a blank page with the same code, because the browser tool blocks `file:` addresses. The screenshots could only be saved in the main repository's `.playwright-mcp/aac-requests/final/` (git-ignored); they belong in `screens/final/` here.

## 14. slp-content-check (2026-12-18, every line in this spec and the mockup)

| Item | Result |
|---|---|
| 1 Claims and outcomes | **PASS.** No promise, timeline or result. The screening "helps the clinic plan the right support… not a test to pass or fail" (BR §5, ASHA note). No reply time (clinic Q68). "Done" states no result (§5.21). |
| 2 Credentials | **PASS.** "The therapist" and "the clinic" only. No "SLP" title, no names, no PRC numbers. Mockup staff name is made up. |
| 3 Respectful, plain language | **PASS.** "AAC" is explained on the form (AR-10, S) and linked to the "What is AAC?" page from the card (AR-01) and the Book page (AR-02). "Didn't go ahead" is neutral and blames no one for a cancel or a miss. No "suffers", no judging of how a child communicates. Taglish only "Salamat po!" |
| 4 Milestones and screening | **PASS.** No milestones. The screening is not framed as a diagnosis or a test. |
| 5 Red flags | **PASS.** The adult 911 line (bold) and the child regression line are word for word from BR §5, above the questions, never behind a tap, and shown before the form loads (AR-82). The staff prompt (AR-122) covers both. **ASK SLP:** feeding and swallowing signs (clinic Q80, default: not on this form). |
| 6 Bilingual families | **PASS.** Languages are asked only for planning; no advice about which language to use. **ASK SLP / clinic:** the language list (Q74). |
| 7 Services and booking accuracy | **PASS.** AAC Screening for all ages; anyone of 18 or over is sent to the clinic, not the portal form (O3, §5.32); 1 hour flagged `S` (BR §1B); both modes flagged (Q78); payment only as `OPEN S19`; no Dyad or Play Group; the clinic books (BR §1A); AAC Intervention after a completed screening (BR §5). |
| 8 Privacy in wording | **PASS.** No diagnosis or history asked; the note warns not to type medical details; contact details not asked again; no names in tab titles or emails; the close reason never reaches the family; the phone number is behind a logged tap. |
| 9 Approval status | **PASS.** Every clinical line is `S`, every other line `C`; open points carry `OPEN §n`. Nothing is marked approved. |

**For the SLP (through the Speech Therapist Advisor):** AR-10, AR-16 to AR-22, AR-56, AR-122, AR-126 (reason list), AR-140 (1 hour), AR-143 (consent text), clinic questions 74 to 80 and 82, and section 11 items 1, 4 and 8.

## Change history

| Date | Change | By |
|---|---|---|
| 2026-12-18 | First version, option A (ADR 0052) | UI/UX & Content Designer |
| 2026-12-19 | Fixes after the Guardian review. No portal request for anyone of 18 or over (section 2, 3.2, AR-13, AR-14, AR-46). "AAC" links to `/learn/what-is-aac`, and Back returns to Book (AR-01, AR-02). Payment states after a screenshot is sent (AR-55a to AR-55e). "Oldest first." on Waiting only (AR-102). Link cases A, B and C, with AR-107 reworded and no email line when the parent can't see the child (AR-126a, AR-161a). Booking page when not linked or switched off (AR-154, AR-155). Section 11 items 9 and 10. `slp-content-check` run on the new lines: no clinical wording added or changed | UI/UX & Content Designer |
