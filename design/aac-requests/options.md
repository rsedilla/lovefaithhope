# AAC screening requests: options for the owner

**Status:** options only. The owner picks one in the main chat; the spec follows.
**Rules used:** PRD FR-29, FR-35, J9; `SKILL.md` §3.20–3.23, §4.2, §4.23, §5.8, §5.21, §5.23, §5.31, §13.4–13.6, §14, §16.29, §16.32, §16.35, §16.45, §16.55, §16.86; `clinical/booking-rules.md` §1A, §1B, §5; `db/data-model.md` §1.7; ADR 0023, ADR 0051. Nothing here changes a rule.
**Also read:** `brief.md` (assumptions), `research-comparison.md` (what real services do).
**Mockups:** `option-a/mockup.html`, `option-b/mockup.html`, `option-c/mockup.html`. They share `shared/mock.css` and `shared/mock.js`. Pick a screen from the list at the top. Names, times and counts are made up.

## 1. The same in all three options

**Where a parent starts** (O2)
- **My children:** each child's card ends with a quiet link, "Ask for an AAC screening for {child}". Once a request exists, the link becomes an "AAC screening" section on that card, with a status chip and a 3-step track.
- **Book a session:** the line that is already there ("Asking about AAC? Send an AAC screening request instead.") opens the same form, starting with "Who is the screening for?".
- **The public AAC page:** a signed-in parent goes to the portal form; anyone else goes to the public request form with AAC chosen (Launch 1, FR-09).
- **Portal home:** no new button. It shows nothing new until a request needs the parent to do something.

**The form** (one page, about 5 questions, BR §5)
1. Who it is for: fixed when opened from a card. From the Book page it is a choice of the parent's children, plus "Me, or another adult". Choosing that shows "For an adult, please message or call us" with the Messenger and Call buttons (O3).
2. How {child} mostly communicates now: tick any of 8.
3. Uses a board, app or device: yes or no; if yes, "Which one?" (optional).
4. Online, face-to-face, or either.
5. Languages used at home: tick any (Filipino (Tagalog), English, Hokkien, Bisaya, Bikol, Another language).
6. Anything else (optional, 500 characters), with "Please don't type a diagnosis or medical details here."
- Contact details are shown from the account, not asked again (O5). The age group comes from the birth date (O6).
- **Safety lines sit above the form, always open:** the adult 911 line in bold, then the child "losing words or skills" line, word for word from BR §5.
- One line under the title explains AAC and says the screening "is not a test to pass or fail" (BR §5, ASHA note).
- States drawn: errors (summary plus a line above each question), sending, "We couldn't tell if this was sent", "already has a request" (O7). Offline and loading reuse My children's MC-04 and MC-55 patterns.

**After sending:** a "Sent to the clinic" message on My children, and the card shows "Waiting for clinic" with the track, "See what you sent" and "Withdraw request". No reply time is promised (clinic Q68).

**Withdraw:** a confirm page, then "Request withdrawn" (same pattern as My children MC-70 to MC-72). Allowed only while the clinic has not booked (O8).

**Done and closed**
- **Done:** "Mika's AAC screening is done. The therapist will talk with you about what comes next." There is no result and no colour (§5.21, §13.5).
- **Closed:** "This request is closed. If you'd still like an AAC screening for Mika, or have a question, message or call us." There is never a reason (§5.31, ADR 0023). It shows for 30 days, then goes (O10).

**Clinic side:** the existing staff screens 15 to 17, redrawn in today's shell.
- **List:** "Waiting / Booked / Closed" tabs, and a note "Child not linked yet" when the child still waits on Child links.
- **One request:** the answers, contact details with the phone number behind "Show phone number", and the staff safety prompt.
- **Close:** one reason from the 4 on screen 16, then a "Request closed" message saying what the family sees.

**Therapist view:** no separate screen (one staff account, §4.23). The screening appointment shows "From the screening request". Marking the session attended completes the screening and unlocks AAC Intervention; no result is stored (§5.21, DM 1.7).

## 2. The three options: how the screening gets booked

### Option A: the clinic books it for you *(recommended)*
The clinic reads the request, calls or messages the family to agree a time, and books it with "Book the screening" (prefilled from the request). The parent's card moves from "Waiting for clinic" to "Screening booked". If the clinic makes the screening a paid service (S19), the card shows "Waiting for payment" and "Upload payment proof", the same as any other booking.
- **Why:** this is what the booking rules already say ("coordinator books", BR §1A, §1B) and what the data model supports (DM 1.7). It also matches how families here already talk to the clinic: a call or a Messenger chat.
- **Parent steps after sending:** none until the booking email. **Clinic steps:** open, call or message, book (2 screens).
- **Trade-offs:** phone tag if the family is hard to reach; the parent can't pick the time in the portal, but can still move it within the usual rules afterwards (§5.15). It needs the least new building: the form, the status on the card, and screens 15 to 17.

### Option B: the clinic offers times, you choose
The clinic ticks 2 or 3 free times and sends them. The parent gets a nameless "there is an update" email, opens the portal, sees "Choose a time", and books one. If a time has just been taken, the parent sees "That time was just taken" and the other times. "None of these times work for us" opens Messenger and Call.
- **Why:** no phone tag, and the clinic still decides which times suit a screening.
- **Parent steps:** open the email, choose, book. **Clinic steps:** open, tick times, send.
- **Trade-offs:** the times aren't held, so they can be taken; a held time would need a new kind of booking. It needs a **new table for offered times** and its rules (how many, how long they stay, what happens when all are taken). That means the most new building, and a data model change and migration.

### Option C: the clinic opens booking, you book
The clinic presses "Let the family book" (and chooses which modes). The parent's card shows "Ready to book" and "Book Mika's AAC screening", which opens the normal booking flow with AAC Screening already chosen. "Book it for them" stays for families who would rather call.
- **Why:** it reuses the booking flow the parent already knows (`design/parent-booking/`), and the parent sees every free time.
- **Parent steps:** open, choose a time, consent if online, book. **Clinic steps:** open, open booking.
- **Trade-offs:** it changes a booking rule. AAC Screening becomes parent-bookable once the clinic opens it, so BR §1A "coordinator books" and the AAC row need the SLP's approval. In the data model, that could be the existing per-client eligibility switched on for AAC Screening. It is less building than B and more than A.

### Recommendation
**Option A** for Launch 2. It follows the approved rules and data model, adds no new tables, and suits one clinic owner who reads each request and usually wants a word with the family first. C is a good later step if phone tag becomes a problem: the parent screens stay the same, and only the "ready to book" state is added. B costs the most and solves the same problem as C.

## 3. Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| O1 | Which option: A, B or C | **A** |
| O2 | Where a request starts: the child's card on My children, the existing Book page line, and the public AAC page (signed in: the portal form; signed out: the public request form with AAC chosen). No button on portal home | **Yes**, as listed |
| O3 | Adults (the parent themself, or an adult they care for) don't use the portal form. They are sent to message or call, or the public request form, and the clinic books for them (FR-30) until §16.35 and §16.45 are decided | **Yes** |
| O4 | A parent may ask for a screening for a child still waiting on My children. If the clinic then links that child to a record it already holds, the request stays with the closed child request and leaves the parent's view (the §16.86 default) | **Yes**, keep the §16.86 default |
| O5 | Leave "preferred contact" (BR §5 field 2) off the form and use the account's phone and email, because the data model has no column for it. The alternative is a "Call / text / Messenger" choice, which needs a new column | **Leave it off** |
| O6 | Work out the age group (child or teen) from the birth date instead of asking. The SLP says where "teen" starts | **Yes** |
| O7 | One open request per child: a second request is refused with "Mika already has an AAC screening request" | **Yes** |
| O8 | A parent may withdraw while waiting (B: also while times are offered; C: also while open to book). Once booked, they cancel the appointment instead | **Yes** |
| O9 | When a booked screening is cancelled (by the family or the clinic), the request goes back to "Waiting" for the clinic, and the card shows it again | **Yes** (needs a data model change, §5 item 3) |
| O10 | "Closed" shows on the card for 30 days, then goes (the same setting as "Not approved", ADR 0051 Decision 3) | **30 days** |
| O11 | Emails to the parent. Closed: a nameless "there is an update, sign in" email. B times offered and C open to book: the same kind of email. Booked: the usual booking email. No email to the clinic for a new request, and the count in the staff menu is enough (the same question as §16.85) | **Yes**; the clinic email follows whatever §16.85 decides |

## 4. New questions for the clinic and the licensed SLP
Items already on the list are only referred to: S5, S19 (clinic Q41), Q18, Q68, and the close reasons (ADR 0023). New ones are proposed as `clinic-questions.md` 74 onwards (the Chief AI adds them).

| # | Question | Who | Default until answered |
|---|---|---|---|
| 74 | Approve the form: the 5 questions, the 8 ways of communicating, and the language list (Filipino (Tagalog), English, Hokkien, Bisaya, Bikol, another). Is anything missing? | SLP | As drawn |
| 75 | Approve the line "AAC means ways to communicate besides speaking, like pictures, signs, or an app or device. The screening helps the clinic plan the right support. It is not a test to pass or fail." | SLP | Shown on staging only |
| 76 | From what age is a client a "teen" for the AAC request (the form doesn't ask; it is worked out from the birth date)? | SLP | 13 |
| 77 | What should the family read after the screening? Draft: "Mika's AAC screening is done. The therapist will talk with you about what comes next." | SLP | As drafted |
| 78 | May an AAC Screening be online as well as face-to-face (BR §1A suggests yes for both)? | SLP | Both offered |
| 79 | If a booked screening is cancelled, should the request go back to you as "waiting"? | Clinic | Yes (O9) |
| 80 | Only for option B: how many times you offer, and how long they stay open. Only for option C: does "open to book" end after a while? | Clinic | B: 2 to 3 times, open until booked or closed. C: no end |

## 5. For the Chief AI and the developer (found while drawing; not decided here)
1. **"Preferred contact"** is in BR §5 but not in DM 1.7 (O5).
2. **The close reason has no column yet.** ADR 0023 plans a migration; DM 1.7 doesn't list it.
3. **A cancelled screening appointment:** DM 1.7 requires `screening_appointment_id` for `scheduled`, and it is UNIQUE. Going back to waiting (O9) needs the link cleared or kept as history, by a trigger.
4. **One open request per child (O7):** a partial unique index on `(client_id)` for the open statuses.
5. **Parent withdraw:** DM 4.5 lets a parent set `status → withdrawn`. It should be allowed only from `submitted` and `under_review` (plus the new open states in B or C).
6. **Option B:** a new table of offered times. **Option C:** AAC Screening becomes parent-bookable after the clinic opens it, a BR §1A change (SLP) and a DM change (for example `requires_eligibility` on `aac_screening` with an eligibility row).
7. **A waiting child (O4):** ADR 0051 Decision 8 ends the parent's access when a child request is refused or withdrawn. The screening request then disappears from the parent's view too; the parent gets no explanation.

## 6. slp-content-check (run 2026-12-18 on every line in the mockups)

| Item | Result |
|---|---|
| 1 Claims and outcomes | **PASS.** No promise, timeline or result. The screening "helps the clinic plan the right support… not a test to pass or fail" (BR §5 ASHA note). No reply time is promised. |
| 2 Credentials | **PASS.** "Therapist" and "the clinic" only; no "SLP" title, names or PRC numbers. |
| 3 Respectful, plain language | **PASS**, with ASK SLP. "AAC" is explained the first time on the form; on the My children card it appears in a link and a heading only, which the spec should point to the glossary. Ask the SLP to approve the explanation (Q75). No blame; "How does Mika mostly communicate now?" describes, doesn't judge. |
| 4 Milestones and screening | **PASS.** No milestones; the screening is not framed as a diagnosis or a test. |
| 5 Red flags | **PASS.** The adult 911 line and the child regression line are word for word from BR §5, above the form, never behind a tap. The staff prompt covers both. Feeding and swallowing signs are not on this form (not in BR §5); **ASK SLP** whether they belong here too. |
| 6 Bilingual families | **PASS.** Languages are asked "for planning" only; there is no advice to drop a language. Hokkien, Bisaya and Bikol are listed for Binondo and the provinces: **ASK SLP / clinic** (Q74). |
| 7 Services and booking accuracy | **PASS.** All ages for AAC; the 60-minute length is flagged from BR §1B; both modes are flagged (Q78); payment is shown only as `OPEN S19`; nothing offers a Dyad or Play Group; AAC Intervention needs a completed screening. Option C would change "who may book" (flagged). |
| 8 Privacy in wording | **PASS.** No diagnosis or history is asked; the note says not to type medical details; contact details aren't asked again; the close reason is never shown to the family. |
| 9 Approval status | **PASS.** Every clinical line is tagged `NEEDS SLP APPROVAL` and every other line `NEEDS CLINIC APPROVAL`. The tags show in the mockups and nothing is marked approved. |

## 7. Screenshots

Phone 390 × 844 (parent), laptop 1366 × 900 (clinic). `all-` = the same in every option (taken from A).

**Where they are:** the browser tool may only write inside the main repository folder, so the PNGs are in `C:\Users\SOIT\Desktop\Love Faith Hope Speech Therapy\.playwright-mcp\aac-requests\screens\` (git-ignored). They belong in `design/aac-requests/screens/` in this worktree, and the Chief AI copies them there. The mockups also opened on a blank page with the same CSS and script loaded through the browser, because it blocks `file:` addresses.

| File | Shows |
|---|---|
| all-01-my-children-start-phone | Where a request starts (card link) |
| all-02-request-form-filled-phone | The whole form, filled in (full page) |
| all-03-form-errors-phone | Sent with nothing ticked |
| all-04-form-for-an-adult-phone | From the Book page, "Me, or another adult" |
| a-05 / b-05 / c-05-sent-phone | Sent message and the waiting track, per option |
| all-06-withdraw-confirm-phone | Withdraw, confirm page |
| all-07-closed-neutral-message-phone | Closed, the neutral message |
| all-08-request-for-child-still-waiting-phone | Request for a child still waiting for a link (§16.86) |
| a-09-clinic-booked-it-phone | A: booked by the clinic |
| a-10-booked-waiting-for-payment-phone | A: if the clinic asks for payment (S19) |
| b-09-times-offered-phone, b-10-choose-a-time-phone, b-11-time-just-taken-phone | B: the parent chooses |
| c-09-ready-to-book-phone, c-10-book-the-screening-phone | C: the parent books |
| a-20 / b-20 / c-20-clinic-list-laptop | Waiting requests |
| a-21 / b-21 / c-21-clinic-request-laptop | One request, with that option's actions |
| a-22-clinic-books-the-screening-laptop, b-22-clinic-offers-times-laptop, c-22-clinic-opens-booking-laptop | The booking step per option |
| all-23-clinic-request-closed-laptop | After closing with a reason |
| all-24-screening-appointment-therapist-laptop | Therapist view: the screening appointment |
| all-25-clinic-nothing-waiting-laptop | Empty list |

**Known mockup flaws, to fix in the spec:** option C's "Which modes may Ana choose?" should use tick boxes, not radio buttons. A booked card shows the date twice (in "Next session" and in the AAC section). While a request waits, the card hides "Book for Mika", which it should keep.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-18 | First version: three options, O1–O11, questions 74–80 | UI/UX & Content Designer |
