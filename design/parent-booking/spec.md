# Parent booking, Option C (free times first): build spec

Status: **DRAFT for the Full-Stack Developer.** Date: 2026-12-10.

- **Decided (project owner, 2026-12-10):** Option C; no hold on a time during "Check and book"; no reason asked on cancel; phones use the top bar with a Menu button.
- **Not approved:** every clinical sentence and every clinic policy value. Each tag below (`NEEDS SLP APPROVAL`, `NEEDS CLINIC APPROVAL`, `OPEN §16.n`) must stay visible on screen in every build until the text is approved (`SKILL.md` §2.7, §14.1), as in `design/emc-style/spec-option-b.md` §2 "Flag".
- Mockup: `design/parent-booking/mockup.html` (opens on Option C). Captures: `design/parent-booking/screens/c-*.png`, `all-*.png`, `c-13-move-phone.png`. Background: `notes.md`, `research-comparison.md`.
- This spec **adds no rule**. Where a screen depends on a rule it cites the `SKILL.md` section or the FR. **Rule values (window, notice period, length, join window, limits) are never typed into the screens**: they come from the API (§5.11, §5.13). Values written in sample wording below are placeholders in square brackets.
- Sample data in the mockup (Ana R., Mika R., Paolo R., Lia R., dates, times) is made up (§1.3).

## 1. Scope and routes

| Screen | Suggested route | In the parent menu as |
|---|---|---|
| S1 Book a session (who, how, free times) | `/portal/book` | Book a session |
| S2 Check and book | `/portal/book/check` | Book a session |
| S3 Booked | `/portal/book/done` (or the appointment page with the success message) | Appointments |
| S4 Appointment | `/portal/appointment?id=…` | Appointments |
| S5 Move | `/portal/appointment/move?id=…` | Appointments |
| S6 Cancel | `/portal/appointment/cancel?id=…` | Appointments |

The appointment ID travels in the query string, never in the path: portal pages are static shells that fetch from `/api/v1` after sign-in (`SKILL.md` §2.3, §2.4). The page names are suggestions; the developer names them, keeping that rule. Not in this spec: the appointments list (FR-31, portal home in the Option B spec §4), the payment-proof upload (`design/payment-proof/`, option A), the AAC screening request (FR-29), sign-in.

**Answers between S1 and S2 are kept in memory only**: no localStorage, sessionStorage or cookies (§1.6). Reloading S2 returns to S1 with nothing chosen.

## 2. Layout and shared parts

- **Shell:** the parent app shell of the Option B spec §2. Laptop (900 px and wider): deep-sage menu 264 px with Appointments, Book a session, My children, Account. Phone (under 900 px): **top bar with a Menu button** (decided, project owner, 2026-12-10); no bottom tabs.
- **Tokens, type, radius, buttons, chips, flags:** Option B spec §1–§2. Nothing new. Errors are dark peach with the alert icon, never red (§13.7). Status is icon + word (§13.6).
- **Page width:** content max 1060 px. S1 and S2 use two columns on laptop: the card, and a 320 px side column. On phone, one column; the side column follows the card.
- **Card:** white, 28 px radius (22 px on phone), 28 px padding (18 px on phone).
- **Choice chips (child, mode):** real radio inputs; pill labels at least 52 px tall with a radio dot. Chosen = filled dot **and** a thicker border.
- **Time buttons:** real radio inputs; labels at least 52 px tall, min 112 px wide, in a wrapping grid. Chosen = filled deep sage, white text **and** a tick.
- **Primary buttons** 52 px tall; full width on phone. One primary per screen.
- **Every link is at least 44 px tall** (§13.4), with no exception for links inside a sentence. This covers "Add another child", "How to prepare for an online session", "Change", Back, "AAC", "Send an AAC screening request", "Move this session", "See this appointment", "See my appointments", "go back and choose face-to-face" and the Messenger link in the help line. In the mockup each link is an inline-flex box with `min-height: 44px`; where two links share a line they keep a gap so the tap areas don't touch.
- **Help line** at the foot of every screen: "Need help booking? Message us on Messenger or call the clinic." Phone and Messenger link: `NEEDS CLINIC APPROVAL`.
- **Page titles:** "Book a session | Love Faith Hope", "Check and book | …", "Booked | …", "[Child]'s [service] | …", "Move [Child]'s session | …", "Cancel [Child]'s session | …".

## 3. Screens

### S1. Book a session
Rules: FR-23, FR-25, FR-30a; §1.1, §4.23, §5.12–5.14, §5.20, §5.30, §6.12, §6.14.

Heading (h1): **Book a session**. Line under it: "Pick a free time. You check everything before it is booked."

The card, top to bottom:

| Part | Wording | Behaviour |
|---|---|---|
| **Who is the session for?** (group label) | One chip per child the parent may book for: "[First name] [Initial]." | Children with a confirmed link only (§1.1). One bookable child: shown chosen. Two or more: **none chosen** until the parent picks; until then the Service and mode parts are not shown, and a box says "Choose who the session is for to see what you can book." (mockup screen 1; screens 2–3 show the next state, one child chosen). |
| Child waiting for the clinic | "[Name] is waiting for the clinic to confirm she is your child." + chip "Waiting for clinic" (clock icon). Use "he / she / they are" only if known; otherwise "[Name]'s link is waiting for the clinic to confirm." | Plain text, not a disabled control. |
| Link | "Add another child" | To My children (FR-21). |
| **Service** (label) | One bookable service: "**[Service name]**, [length from API]. It is [Name]'s first visit." (the last sentence only for the Initial Assessment). Several: a radio list with each name and length. | The list is `bookable_types()` for the chosen child (§5.13). Changing the child reloads it. No therapist choice (§4.23). |
| Disclosure, Initial Assessment only | Summary: "What is the Initial Assessment?" Text: "The first visit is a chance for the therapist to get to know your child and hear your concerns. It is not a test your child can pass or fail. Afterwards, the therapist will talk with you about which service fits best." `NEEDS SLP APPROVAL` (booking rules §2.7). Then the blush box: "If a child is losing words or skills they already had, please contact us or your pediatrician promptly." `NEEDS SLP APPROVAL` (§14.8). | A native `details` element, closed at first. **Question for the SLP (C4): should the blush box sit outside the disclosure, always visible?** Default drawn: inside. |
| AAC line | "Asking about AAC? Send an AAC screening request instead." | "AAC" links to its glossary entry (accessible name "AAC, explained in the glossary"). The second link goes to the screening request (FR-29). No definition on this screen. |
| **Online or face-to-face?** (group label) | Chips "Online by Zoom" (video icon) and "Face-to-face in Binondo" (pin icon). | Only the modes the service allows (§5.2); with one mode, show it as text. **Never pre-selected.** `NEEDS SLP APPROVAL`: both modes for the Initial Assessment (booking rules §1A). |
| Link | "How to prepare for an online session" | §7.16. |
| Before a mode is chosen | Box with calendar icon: "Choose online or face-to-face to see the free times." | |
| **Choose a day and time** (h2) | "Each session is [length]. Times are Philippine time." `NEEDS SLP APPROVAL`: length (ADR 0032, awaiting signature), start times and buffers (§16.30). | Appears after child, service and mode are set. |
| **Next free times** (group label) | Per day with any free time, a small heading "Mon 18 Jan" and its time buttons "9:00 AM". Days with none are not listed. | From `free_slots()` (§5.13). First load: the first days with free times (suggested: the first three such days; see D1). |
| Button (secondary) | "Show later days" | Adds the next days under the list; focus goes to the first new day heading. Hidden when the window is used up; then the line "These are all the free times for now." |
| Line | "You can book from [earliest] ahead, up to [latest] ahead." `NEEDS CLINIC APPROVAL` (booking rules Q15). | Values from the API. If the API gives none, leave the line out. |
| Primary button | "Continue with the time you chose" | To S2. Pressed with something missing: see "Missing choice" in §4. |

Side column: box "Not sure what to pick? Message us on Messenger or call. We'll help you book."

### S2. Check and book
Rules: FR-23, FR-26, FR-30a; §5.16, §5.20, §5.23, §7.13, §14.5, §11.5 (`Idempotency-Key`; see "The idempotency key" under §4).

Back link: "Back to the free times" (to S1, answers kept). Heading (h1): **Check and book**.

| Part | Wording | Behaviour |
|---|---|---|
| **Check your booking** (h2), a `dl` | Child: "[Name]" · Service: "[Service], [length]" · How: "Online by Zoom" or "Face-to-face in Binondo" · When: "Mon 18 Jan 2027, 10:00 to 11:00 AM" · With: "The clinic's therapist" | "Change" links on Child, How and When (accessible names "Change child", "Change online or face-to-face", "Change day and time") return to S1 with focus on that group. "With" shows the therapist's display name once the clinic gives it (§4.22; name and title `NEEDS CLINIC APPROVAL`, §14.2–14.3). |
| **Consent for online sessions** (h2), online only | Intro: "Please read this before [Name]'s first online session." Six points, in a bordered box, all `NEEDS SLP APPROVAL` (booking rules §6, Q23): "Sessions happen on Zoom, using the therapist's own Zoom link. You open it from the Join button in this portal." · "The Zoom waiting room and passcode are on. Only people you have told the therapist about may join." · "This website does not record sessions." · "Please keep the link private." · "A parent or caregiver stays with the child during the session." · "If the connection drops, use the same Join button to come back. If it can't be fixed, the clinic will message you." | The text is the **current approved consent version from the API**, shown in full, never behind a link. The six points are a designer draft from the booking-rules outline, to give the SLP something to edit. |
| Checkbox | "I have read this and I agree to online sessions for [Name]." | Never pre-ticked. Required for an online booking (§5.20). |
| Line | "We save that you agreed, which version you read, and the date and time. We ask again only if this text changes." `OPEN §16.26` | **Shown only when a consent is needed.** If a consent at the current version is already in force for this child (and service, per §16.26), the whole consent block is left out and the summary gains a row: Consent: "You agreed on [date]." |
| Side column (after the card on phone) | Box, wallet icon: "**After you book** We hold this time for [Name]. To confirm it, pay the [service] fee by GCash or bank transfer, then upload a screenshot here. The clinic checks it and confirms." Fee amount: `NEEDS CLINIC APPROVAL` (§16.64); no amount until approved (§14.5). | **Only when the seat needs payment** (§5.23). Otherwise: "**After you book** The clinic checks your booking and confirms it. We'll email you." (`OPEN §16.24`). |
| Side column | Box, clock icon: "**Plans change?** You can move or cancel here up to [notice period] before the session." `NEEDS CLINIC APPROVAL` (FR-27). | Value from the API. |
| Primary button | "Book this time" | Sends the booking with the attempt's `Idempotency-Key` (§11.5; rules under §4). While sending: disabled, spinner, label "Booking…", and a live "Booking your time." Then S3, or a state in §4. |

**No hold (decided, project owner, 2026-12-10):** nothing is reserved while the parent is on S2. The time is taken only by "Book this time"; if it went meanwhile, the "Just taken" state shows.

### S3. Booked
Rules: FR-30a, FR-31; §5.16, §5.23, §7.4, §8 (email), §16.58.

Heading (h1): **Booked**.

| Case | Message (takes focus) | Card |
|---|---|---|
| Seat needs payment | "**Booked. Now waiting for payment.** [Name]'s [service], Mon 18 Jan 2027, 10:00 to 11:00 AM, online. We emailed you the details. Salamat po!" | Chip "Waiting for payment" (wallet). Track: Booked (done) → Send payment proof (to do now) → Confirmed (not yet). "To confirm this booking, pay the [service] fee by GCash or bank transfer, then upload a screenshot of your payment." Primary: **Upload payment proof** (to the payment-proof upload). Link: "See this appointment". "Please upload your proof before your session." (`OPEN §16.58`: the only timing line; no deadline, no countdown, no "will be cancelled"). Online only: "The Join button for Zoom shows here after the clinic confirms, shortly before the session." |
| No payment needed, bookings start pending (§5.16) | "**Booked. Now waiting for the clinic.** [details]. We emailed you the details. Salamat po!" | Chip "Waiting for clinic" (clock). Track: Booked (done) → Clinic confirms (waiting) → Confirmed (not yet). "The clinic checks your booking and confirms it. We'll email you." No upload button. Primary: **See this appointment**. `OPEN §16.24`. |
| No payment needed, bookings confirmed at once (if the clinic turns pending off, §16.24) | "**Booked and confirmed.** [details]. We emailed you the details. Salamat po!" | Chip "Confirmed" (check). Online: the Join line. Face-to-face: the address and "Get directions". Primary: **See this appointment**. |

The email line is shown only if the booking response says a confirmation was queued. Face-to-face replaces ", online" with ", at our Binondo clinic" and drops the Join line.

### S4. Appointment
Rules: FR-27, FR-31, FR-32; §5.15, §7.4, §7.7.

Back link: "Appointments". Heading (h1): "[Name]'s [service]". Card: mode chip, status chip, "Mon 18 Jan 2027, 10:00 to 11:00 AM", "With the clinic's therapist. Philippine time."

| State | Actions | Line |
|---|---|---|
| Can still be changed | The status's own primary (Upload payment proof, or Join on Zoom in the join window, or none) + **Move this session** and **Cancel this session** (both secondary) | "You can move or cancel here until [day, time] ([notice period] before). After that, please contact the clinic." `NEEDS CLINIC APPROVAL` (FR-27). The instant comes from the API (D4). |
| Past the cut-off | Move and Cancel are **not shown**. Box (clock icon, dark-peach border): "**Too close to the session to change it here** It is less than [notice period] before the session, so it can't be moved or cancelled on the website. Message or call the clinic and we'll help. Paki-message o tawagan po kami." Then **Message us on Messenger** (primary, unless Join is showing; then secondary) and **Call the clinic** (secondary). | Wording and value `NEEDS CLINIC APPROVAL` (FR-27, booking rules Q16). |
| The API refuses a move or cancel that the screen still offered (`LF006`, §5.15; the page was open across the cut-off) | The same box, announced as an alert; the buttons are removed. | |
| Cancelled or past | No actions. Chip "Cancelled" or "Done" (icon + word). | |

After a move, S4 shows above the heading (takes focus): "**Moved to [day, time].** We emailed you the new time."

### S5. Move
Rules: FR-27; §5.15, §5.23, §11.5; API permission case 9 (a parent changes only the slot); `db/data-model.md` line 812 (a reschedule updates the slot in place) and lines 1733–1755 (what a parent may change, and the cut-off).

Back link: "Back to the appointment". Heading (h1): "Move [Name]'s session". Line: "Now: Mon 18 Jan 2027, 10:00 to 11:00 AM, online."

Card: the same "Choose a day and time" block as S1 (same service and mode; the current time is not offered), then:
- Box (mail icon): "We email you the new time. The booking keeps its status: it still waits for payment. The old time opens for other families." The middle sentence follows the status: "…it still waits for the clinic." / "…it stays confirmed." Why the status is kept: a move changes the time of the same appointment and the same seat (`db/data-model.md` line 812, lines 1733–1755), and payment belongs to the seat (`SKILL.md` §5.23). `OPEN` C5: the clinic still confirms that this is what it wants for a booking that waits for payment, and the wording; the flag shows on screen.
- "To change between online and face-to-face, please message the clinic."
- Primary: "Move to [day, time]" (the label names the chosen time; before a choice: "Move to the time you choose", and pressing it shows the "Missing choice" message). Link: "Keep the current time" (back to S4).

States: loading, no free times, load error, just taken and save failed as in §4, with "moved" in place of "booked" ("Nothing was moved. Your session is still at [current time].").

### S6. Cancel
Rules: FR-27; §5.15, §1.2.

Back link: "Back to the appointment". Heading (h1): "Cancel [Name]'s session?" Line: "Mon 18 Jan 2027, 10:00 to 11:00 AM. [Service], online."

Card:
- "Cancelling frees this time for another family. To come back later, you book a new time."
- "Need a different time? Move this session instead." (link to S5)
- Box (wallet icon), **only if a proof was sent or approved for this seat**: "**Already paid?** Please message the clinic about your payment. Refunds are handled by the clinic, outside this website." `NEEDS CLINIC APPROVAL` (refund policy).
- Primary: **Cancel this session**. Secondary: **Keep this session** (back to S4).

**No reason is asked (decided, project owner, 2026-12-10).** The API records `cancellation_reason = 'parent_request'` itself (`db/data-model.md` line 807); the parent is not asked and sends none. A full page, not a pop-up. Sent with an `Idempotency-Key` (§11.5).

After cancelling: heading (h1) "Session cancelled"; message (takes focus): "**Cancelled: [Name]'s [service], [day, time].** We emailed you a note. Nothing else is needed from you." Primary: **Book a new time** (to S1). Link: "See my appointments".

## 4. States (every screen, §13.10)

| State | Where | What shows | Announced / focus |
|---|---|---|---|
| **Loading the page** | S1 | Skeleton of the "Who" chips and service line. | "Loading." in a polite live region. |
| **Loading free times** | S1, S5 | Three skeleton bars in place of the list, and the words "Finding free times…". Chips stay usable. No full-page spinner. Skeleton pulse stops with `prefers-reduced-motion`. | "Finding free times…" (`role="status"`), then "Free times loaded." Focus does **not** move. |
| **No free times** (§6.14) | S1, S5 | Box (calendar icon): "**No free times in the next [window]** Every time is booked right now. Message us and we'll help you find one. Puwede rin pong tumawag." + **Message us on Messenger**, **Call the clinic** (both secondary). No Continue button. No waitlist. Window value `NEEDS CLINIC APPROVAL`. | The box text, politely. |
| **Could not load** | S1, S5 | Box (alert icon, dark peach): "**We couldn't load the free times** Check your signal or Wi-Fi, then try again. Your answers so far are kept." + **Try again** (primary). | `role="alert"`, takes focus. |
| **Missing choice** | S1, S5 | Pressing Continue with something missing: a message above the first missing group, tied to it with `aria-describedby`: "Choose who the session is for." / "Choose online or face-to-face." / "Choose a time." | Focus goes to the first missing group; the message is read with it. |
| **Consent not ticked** (§5.20) | S2 | Under the checkbox, alert icon, dark peach: "Tick the box to agree to online sessions. Or go back and choose face-to-face." ("go back and choose face-to-face" is a link to S1's mode group, shown only if the service allows face-to-face.) The checkbox gets `aria-invalid` and `aria-describedby`. Nothing is sent. | Focus goes to the checkbox; the message is read with it. |
| **Just taken** (FR-24; §6.11 `409 slot_taken`) | Returns to S1 (or stays on S5) | Above "Next free times", alert box: "**Just taken, please choose another time** Someone booked [day, time] a moment ago. Nothing was booked for you, and your other answers are kept." Wording: designer proposes, clinic approves (`OPEN §16.19`). The list is reloaded without that time; no time is chosen. A consent already ticked stays ticked. Never says who took it. | `role="alert"`, takes focus. |
| **Child already booked at that time** (§6.11 `409 child_already_booked`; `OPEN §16.25`) | Returns to S1 (or stays on S5) | Alert box: "**[Name] already has a session at that time** Choose another time, or open your appointments to move or cancel the other one." + link "See my appointments". Nothing is booked. It speaks only about the parent's own child. | `role="alert"`, takes focus. |
| **Save failed** (network or server error) | S2, S5, S6 | Alert box above the button: "**Your booking wasn't saved** The connection dropped or something went wrong on our side. Your answers are still here. Check your signal or Wi-Fi, then try again." Button label becomes "Try booking again". The retry sends **the same `Idempotency-Key`** as long as no answer changed (§11.5; rules below the table), so a retry can't book twice. After two failures, add: "Still not working? Message us or call the clinic." For S5: "Your session wasn't moved … Try moving again". For S6: "Your session wasn't cancelled … Try cancelling again". | `role="alert"`, takes focus. |
| **Still being saved** (`409 request_in_progress`, `architecture/api-contracts.md` line 82) | S2, S5, S6 | The first request with this key is still running. Box (clock icon): "**We're still saving this** Please wait a moment. Then check My appointments before you try again, so it isn't booked twice." + link "See my appointments". The button stays disabled for a few seconds, then returns with its normal label and the same key. For S5: "…so it isn't moved twice." For S6: "…before you try again." | `role="alert"`, takes focus. |
| **Key already used with other answers** (`422 idempotency_key_reused`, `architecture/api-contracts.md` line 83) | S2, S5, S6 | Should not happen if the key rules below are followed; shown so the parent is never left guessing. Box (alert icon): "**We couldn't tell if this was saved** Please check My appointments first. If the booking isn't there, start again." + **See my appointments** (primary) and link "Start again" (to S1 with nothing chosen and a new key; on S5 and S6, back to S4). Nothing is retried automatically. | `role="alert"`, takes focus. |
| **Online closed: no approved consent text** (§5.20) | S1 | "Online by Zoom" is not a choice. In its place, plain text with the clock icon: "Online booking isn't open yet. Choose face-to-face, or message us and we'll help." If the service is online only, the times block is replaced by that message plus Messenger and Call. If the API reports it only at booking time: return to S1 with the same words as an alert. | Plain text in reading order; as an alert only in the booking-time case. |
| **Nothing bookable for this child** (§5.12) | S1 | Under "Service": "There is nothing to book for [Name] online right now. Message us and we'll help." + Messenger, Call. No times block. | Politely. |
| **No child can be booked** | S1 | "**No child to book for yet** You can book once the clinic confirms your child." + link "See my children". | |
| **Signed out mid-flow** (§3) | any | The sign-in screen; after sign-in, back to S1 with nothing chosen (answers are not stored, §1.6). | |
| **Offline** (§9.10) | any | Opening a screen offline: the generic offline page (clinic phone, Messenger); no cached names or times. Going offline with S1 or S2 already open: a line above the primary button, "You're offline. Your choices are still here. Book when you're back online.", and the button is disabled until the connection returns; then the free times are reloaded. | The line politely, once. |
| **Success** | S3, S4 after move, S6 after cancel | As in §3. | `role="status"`, takes focus. |

### The idempotency key (`SKILL.md` §11.5; `architecture/api-contracts.md` lines 82–83)
`Idempotency-Key` is required on booking, moving and cancelling. The web app follows these rules; the server's own behaviour (how long keys are kept, what a reuse returns) is §11.5 and is not repeated here.
- **One key per attempt.** A booking attempt is one set of answers (child, service, mode, time, consent). A move attempt is one appointment and one new time. A cancel attempt is one appointment.
- **Same key on retry while the answers are unchanged:** after a network error, a timeout, a `5xx`, or `409 request_in_progress`.
- **A new key only** (a) after the parent changes any answer, or (b) after a definite answer from the server about that attempt: success, `409 slot_taken`, `409 child_already_booked`, or a refusal such as the cut-off. After `slot_taken` the parent picks another time, which is a changed answer anyway.
- **Never a new key just because the button is pressed again**, and never one generated on each request.
- The key lives in memory with the answers (§1.6); a reload starts a new attempt.
- A second press while the first request is running is ignored in the browser; if it still reaches the server, the "Still being saved" state shows.

## 5. Keyboard, focus and screen readers

**Order on S1:** skip link → menu → h1 → child chips (one radio group: Tab enters it, arrow keys move, Space chooses) → "Add another child" → "What is the Initial Assessment?" (Enter or Space opens) → "AAC" → "Send an AAC screening request" → mode chips (one radio group) → "How to prepare for an online session" → time buttons (**one radio group across all days**; arrow keys go through every time in order) → "Show later days" → "Continue with the time you chose" → side box → help line.

**Order on S2:** Back → h1 → "Change" links → consent text (read in order; the box is not a scroll area) → checkbox → **Book this time** → side boxes → help line.

**S4, S5, S6:** Back → h1 → content → primary → secondary, in the visual order.

Rules:
- **Nothing happens on a choice alone** (WCAG 3.2.2). Choosing a chip or a time never moves focus, opens a page or sends anything. Choosing a mode loads the times **in place**; a screen-reader user hears "Finding free times…" then "Free times loaded."
- **Each time button names its day** for screen readers: accessible name "Mon 18 Jan, 9:00 AM". The day headings are real headings (h3).
- **Changing the child or the mode clears the chosen time** and reloads the list; a polite message says "Free times updated. Choose a time."
- **New page:** focus goes to the h1 (or to the alert or success message when there is one).
- **"Show later days":** focus goes to the first new day heading (`tabindex="-1"`); announced "More days added."
- **Buttons while sending** stay focusable, are `aria-disabled`, and ignore a second press.
- **Focus ring:** 3 px navy, 3 px offset, on the label for chips and time buttons; peach inside the menu (Option B spec).
- **Groups** are `fieldset` + `legend`. The summary is a `dl`. The track is an `ol` with hidden "(done)", "(to do now)", "(not yet)".
- **Targets:** every control and every link at least 44 px (§13.4), links inside sentences included; measured on the mockup at 390 px.
- **No drag, swipe or timed step** anywhere. No session time limit inside the flow beyond the sign-in rules (§3).
- **Zoom:** usable at 200% and at 320 px wide with no sideways scrolling (time buttons wrap).
- **Colour:** never the only signal (see §2); no red or green (§13.5–13.7).
- **PR checklist items that don't apply:** paste / password managers (no sign-in field here).

## 6. Wording rules
- English first; three short Taglish lines only ("Salamat po!", "Puwede rin pong tumawag.", "Paki-message o tawagan po kami."), each next to its English (§13.11). All three `NEEDS CLINIC APPROVAL`.
- Dates as "Mon 18 Jan 2027", times as "10:00 to 11:00 AM", always Philippine time (§6.5).
- No fee amount anywhere in this flow until §16.64 is settled; then only on the signed-in payment screen (§14.5, FR-30a).
- No therapist name or title until the clinic gives one (§14.2–14.3). No other family is ever mentioned (§6.11).
- The same action keeps the same words: "Book this time" → "Booked"; "Move" → "Moved"; "Cancel this session" → "Cancelled".

## 7. Decided, and still open

**Decided (project owner, 2026-12-10)**
| # | Decision |
|---|---|
| 1 | Option C is the design. |
| 2 | No hold on a time while the parent reads "Check and book"; the time is taken only on Book; a clash shows "Just taken". |
| 3 | No reason is asked on cancel. |
| 4 | Phones use the top bar with a Menu button, not bottom tabs. |

**Open for the project owner** (narrow default drawn)
| # | Question | Default drawn |
|---|---|---|
| P4 | Should emails carry "Move" and "Cancel" links into the portal? | No links; move and cancel are on the appointment page. |
| P7 | Free times visible before signing up (§16.48)? | Sign in first. |

**Open for the clinic owner / SLP** (narrow default drawn; flagged on screen)
| # | Question | Default drawn |
|---|---|---|
| C1 | Booking window and the move / cancel notice period (FR-27; booking rules Q15, Q16). | Values come from the API; samples in the mockup are 24 hours to 4 weeks ahead, and 24 hours' notice. |
| C2 | "Just taken" wording (§16.19); past-the-cut-off wording; the three Taglish lines. | The PRD's "Just taken, please choose another time"; the rest as written here. |
| C3 | Consent text; asked once per child or once per service (§16.26). | Designer draft from the booking-rules outline; asked whenever the API says a consent is needed. |
| C4 | Initial Assessment description; the "losing skills" line and where it sits; both modes for the Initial Assessment; the AAC glossary entry. | Booking rules §2.7 text; the line inside the disclosure; both modes only if the API offers them. |
| C5 | May a booking waiting for payment be moved, and does a proof already sent stay with it? What a family reads about refunds. | Yes, status kept: a move changes the time of the same appointment and seat (`db/data-model.md` line 812, lines 1733–1755), and payment belongs to the seat (`SKILL.md` §5.23). "Refunds are handled by the clinic, outside this website." |
| C6 | Bookings that need no payment: confirmed at once, or waiting for the clinic (§16.24)? | Waiting for the clinic (§5.16); the "confirmed at once" screen is specified for when the setting changes. |
| C7 | Unpaid bookings at the start time (§16.58). | No deadline shown; nothing is cancelled automatically. |
| C8 | Therapist display name and title; clinic phone; Messenger link. | "The clinic's therapist"; placeholders. |
| C9 | Start times and buffers (§16.30). | Whatever `free_slots()` returns. |
| C10 | May one child hold two sessions at the same time (§16.25)? | No (§6.3); the "already has a session" message. |

**Questions for the Full-Stack Developer**
- **D1.** Can `free_slots()` give, in one call, the first days that have any free time (for "Next free times" and "Show later days"), or is it one call per day? The screen needs "next N days with times", not N calendar days.
- **D2.** A count of free times per day was needed for Options A and B only. Not needed for C; listed so it isn't built by mistake.
- **D3.** On `409 slot_taken`, can the response carry the fresh list, so the screen redraws without a second request on slow data?
- **D4.** The API should return, per appointment, whether a parent may still change it and until when, and the booking window and session length for the wording, so no rule value is copied into the web app (§5.11).
- **D5 (new).** How does the web app learn, before booking, that a consent is needed and which text and version to show, and that online is closed for lack of an approved text (§5.20)?
- **D6 (new).** Does the booking response say whether the seat needs payment and whether it starts pending or confirmed, so S3 picks its case without guessing (§5.16, §5.23)?

## 8. Not drawn in the mockup
Specified in words above, with no capture: consent not ticked, save failed, "Still being saved", "Key already used with other answers", child already booked, online closed, offline, nothing bookable, no child, the two no-payment versions of S3, the consent-already-given version of S2, and a service list with more than one service. If the owner wants any of these drawn before the build, say which.
