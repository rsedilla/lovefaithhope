# Parent booking (book, move, cancel): design notes

Date: 2026-12-10.

> **Decided (project owner, 2026-12-10): Option C, free times first.** Options A and B are not chosen; they stay in the mockup, labelled "not chosen", as a record. The build spec for Option C is `design/parent-booking/spec.md`.
>
> **Also decided the same day (project owner):** (1) no hold on a time while the parent reads "Check and book": the time is taken only on Book, and a clash shows "Just taken"; (2) no reason is asked on cancel; (3) parents on a phone use the top bar with a Menu button (the Option B spec), not bottom tabs.

Status: the **layout and flow** of Option C are the owner's choice. **Nothing clinical or about clinic policy is approved**: every `NEEDS SLP APPROVAL` and `NEEDS CLINIC APPROVAL` flag still stands, and the questions for the clinic in §4 are still open. All names, dates and times are made up (`SKILL.md` §1.3).

- Mockup: `design/parent-booking/mockup.html` (one clickable file; pick the option and the screen in the dark bar at the top, or use Previous / Next). Add `?capture` to hide the bar. Only outside request: Google Fonts (Lexend, Nunito).
- Research: `design/parent-booking/research-comparison.md` (§13.14).
- Look: Option B of `design/emc-style/spec-option-b.md` (cream page, white cards, deep-sage menu, Nunito headings, Lexend text, pill buttons). No new colour or token.
- Rules followed: `SKILL.md` §1, §4.22–4.23, §5.11–5.23, §5.30, §6.11, §7.4, §13, §14, §16.19, §16.24, §16.26, §16.58; PRD FR-23 to FR-27, FR-30a, FR-31, FR-32, journey J5; `clinical/booking-rules.md` §1, §2, §6.

## 0. Brief and assumptions (the owner could not be asked midway)

**Who it is for:** a parent who already has a portal account and a confirmed child, on a budget Android phone on mobile data, often anxious and doing this for the first time. **The job:** book the first visit with the fewest steps, know exactly what happens next (payment proof), and be able to move or cancel without a phone call while the clinic's notice period allows.

Assumptions made:
1. The parent is signed in and comes from "Book a session" in the parent menu. Booking before sign-up (§16.48) is not designed.
2. Sample family: Ana R. with Mika R. (4, new, no assessment yet), Paolo R. (7) and Lia R. (link still waiting for the clinic, so she cannot be booked, §1.1). The flow shown is Mika's first visit.
3. For a new client the only bookable service is the Initial Assessment (FR-30a, booking rules §2.4). The list comes from the API (`lfh.bookable_types()`, §5.13); the screens draw whatever it returns.
4. Sample "today" is Wed 13 Jan 2027, as in the staff mockup. Sample free times are on the hour.
5. Sample policy values, all flagged on screen: book from 24 hours to 4 weeks ahead (booking rules Q15), move or cancel up to 24 hours before (FR-27, Q16). The Join line says "shortly before the session", not "15 minutes": no value is typed in (§7.4).
6. The Initial Assessment needs payment (§5.23 default), so the booking ends on "Waiting for payment" and hands over to the approved upload screen (`design/payment-proof/`, option A).
7. One therapist: no therapist step and no picker (§4.23). The therapist is shown as "the clinic's therapist" until the clinic gives a display name and title (§4.22, §14.2–14.3). The clinic owner's name appears nowhere.
8. Phone layout follows the Option B spec (top bar with Menu), not the older bottom tabs in `design/payment-proof/notes.md`. Decided by the owner on 2026-12-10 (P6).

## 1. The three options

**Decided (project owner, 2026-12-10): Option C.** A and B below are kept as a record of what was considered and are labelled "not chosen" in the mockup.

| | **A. One step per page** | **B. One page, steps open in turn** | **C. Free times first** |
|---|---|---|---|
| Idea | One question per screen, "Step n of 6", Back, Continue | The approved staff booking screen (24), reshaped for a parent: five numbered steps on one page; a done step folds to one line with "Change" | Child, service and online / face-to-face sit in a short block at the top; the next free times list appears under it; then one "Check and book" page |
| Pages for an online booking | 6 | 1 | 2 |
| Taps for Mika, online (counted on the mockup) | about 10 | about 9 | about 6 |
| Day and time | Six day buttons ("Mon 18 Jan, 4 times" / "No times"), "Show later days", then time buttons | Same picker, inside step 4 | A list of the next free times grouped by day, "Show later days" |
| Where consent sits | Its own page (step 5) | Inside step 3, as soon as "Online" is chosen (as on the staff screen) | On "Check and book", above the Book button |
| Review | Its own page with "Change" links | The folded steps are the review; step 5 adds what happens next | "Check and book" page with "Change" links |
| Research it leans on | GOV.UK question pages | Jane (choices stay visible); consistency with staff screen 24 | Canadian Digital Service (times on the first view; no question without a choice); Calendly, NHS App |
| Strong point | Least to read per screen; simplest for a screen reader and for zoom; Back always does one obvious thing | One page load on slow data; nothing is hidden; the owner and the parent see the same shape of flow | Fewest taps and pages; the parent sees real times within seconds, which is what they came for |
| Weak point | Six page changes for what is often two real choices (how, and when); the service page offers one option; times come late | A long page on a phone: the open step moves as others fold, and the parent can lose their place; consent is easy to scroll past; the hardest of the three to build well for keyboard and screen-reader focus | More on the first screen; the child and service are easier to overlook (wrong-child bookings are the risk); needs care when a child later has several services to choose from |

**The same in all three options (by design):** booked / waiting for payment, the appointment page, move, cancel, and past the cut-off. Only the time picker inside Move follows the option (C uses its list). These are single-purpose screens that follow the staff screens 27 and 28, and making them differ per option would add nothing for the owner to judge.

## 2. Screens, mapped to requirements

Mockup screen numbers are the ones in the screen menu.

| # | Screen | A | B | C | FR / `SKILL.md` | Notes |
|---|---|---|---|---|---|---|
| 1 | Choose child | step 1 | step 1 | top block | FR-23; §1.1 | Only confirmed-linked children can be picked. A child whose link waits for the clinic is listed as a plain line with "Waiting for clinic" (clock icon + words), not as a disabled control. "Add another child" goes to My children (FR-21) |
| 2 | Service | step 2 | step 2 | a line of text with "What is the Initial Assessment?" | FR-23, FR-25, FR-30a; §5.12–5.13; booking rules §2 | New client: Initial Assessment only. Description is booking rules §2.7 word for word, `NEEDS SLP APPROVAL`. The "losing skills" line sits here (booking rules §5; §14.8), `NEEDS SLP APPROVAL`. AAC goes to the screening request (FR-29), not this flow |
| 3 | Online or face-to-face | step 3 | step 3 | top block | FR-23; §5.2; booking rules §1A | Neither is pre-selected: online carries a consent, so the parent must choose. Shown only where the service allows both (`NEEDS SLP APPROVAL`). Link to "How to prepare for an online session" (§7.16) |
| 4 | Day and time | step 4 | step 4 | list | FR-23, FR-25; §5.13, §6.12, §6.14 | Only free times from `lfh.free_slots()`. "Each session is 1 hour" (ADR 0032, awaiting her signature) and start times and buffers are flagged as sample, as on the staff screens (§16.30). Booking window sample flagged `NEEDS CLINIC APPROVAL` |
| 5 | Consent (online) | step 5 | in step 3 | on page 2 | FR-26; §5.20, §7.13; booking rules §6 | Full text on screen, never hidden behind a link; box not pre-ticked; version and time saved. All wording is a draft from the booking-rules outline: `NEEDS SLP APPROVAL`. Skipped when a consent is already in force for that child and service (§16.26 open) |
| 6 | Review | step 6 | step 5 | page 2 | FR-23, FR-30a; §5.16, §5.23, §14.5 | Says before booking: the time is held, the booking waits for payment, how to pay (GCash or bank transfer), the clinic confirms; and the move / cancel notice period. No fee amount (flag §16.64). Button: "Book this time" |
| 7 | Booked, waiting for payment | shared | shared | shared | FR-30a, FR-31; §5.16, §5.23, §7.4, §16.58 | Status chip "Waiting for payment" (wallet icon + words); track Booked → Send payment proof → Confirmed; primary "Upload payment proof" → `design/payment-proof/` screen `p-upload-a`. Only timing line: "Please upload your proof before your session." No countdown, no "will be cancelled" (§16.58). No Join button; a line says when it appears |
| 8 | Just taken | step 4 | step 4 | page 1 | FR-24; §6.11, §16.19 | "Just taken, please choose another time" (the PRD wording; clinic approves). Never says who took it. Answers kept; the taken time is removed; focus moves to the message |
| 9 | No free times | step 4 | step 4 | page 1 | §13.10; §6.14 | "No free times in the next 4 weeks" + Messenger and Call. No waitlist is offered (none exists for single sessions) |
| 10 | Loading | step 4 | step 4 | page 1 | §13.10 | Skeleton bars and the words "Finding free times…" in a live region; no full-page spinner |
| 11 | Error | step 4 | step 4 | page 1 | §13.7, §13.10 | Dark peach + alert icon + plain words, never red. "Try again"; answers kept |
| 12 | Appointment (can still change) | shared | shared | shared | FR-27, FR-31; §5.15 | Shows "You can move or cancel here until Sun 17 Jan, 10:00 AM (24 hours before)" so the cut-off is never a surprise |
| 13 | Move | shared (A/B picker) | shared | shared (C list) | FR-27; §5.15; API case 9 | Only the day and time can change. "To change between online and face-to-face, please message the clinic." Status is kept (still waits for payment). Button names the new time |
| 14 | Moved | shared | shared | shared | §13.10 | Success message on the appointment page |
| 15 | Cancel | shared | shared | shared | FR-27; §5.15 | A full page, not a pop-up. Offers "Move this session" first. "Already paid?" points to the clinic; refunds are outside the website (`NEEDS CLINIC APPROVAL`). No reason asked |
| 16 | Cancelled | shared | shared | shared | §13.10 | Success + "Book a new time" |
| 17 | Past the cut-off | shared | shared | shared | FR-27; §5.15 (`LF006`) | Move and Cancel are replaced by a box that says why, with Messenger (primary) and Call. 24 hours is a sample value |

**States not drawn (now specified in words in `spec.md` §4):** consent box left unticked (message tied to the box: "Tick the box to agree, or go back and choose face-to-face"); booking failed to save (answers kept, "Try booking again"); the same child already booked at that time (`409 child_already_booked`, §6.11, still open §16.25); no approved consent text, so online is closed (§5.20); a child with nothing bookable yet; signed out mid-flow; offline (the generic offline page, §9.10); a double tap on "Book this time" (one booking, §11 `Idempotency-Key`). The booked screen for a service that needs **no** payment reads "Waiting for clinic" with no upload step (§5.16, §16.24); it is described in a mockup note, not drawn.

## 3. Recommendation (written before the decision; the owner then chose Option C)

**Option C (free times first), with Option A as the fallback.**

Why C:
1. **It matches what the booking really is today.** With one therapist and the Initial Assessment as the only first service, the parent has two real choices: online or face-to-face, and when. C puts those on the first screen. A spends two of its six pages on choices that are usually already made.
2. **Fewest steps for an anxious parent on slow data** (design rule 3 in the designer's brief): two pages and about six taps, against six pages and about ten.
3. **It is where the research points.** The Canadian Digital Service review says to show free times on the first view and not to ask a question that has no real choice; Calendly, the NHS App and MyChart all get the person to real times quickly.
4. **The review page still catches mistakes.** Child, service, how and when are listed with "Change" links, the consent is in full above the button, and nothing is booked before "Book this time".

What C costs, and how to contain it:
- The child is easier to overlook. Keep the child's name in the Book button area and in the review; the parent-persona test should include a parent with two children.
- When a child later has several services, the "Service" line becomes a short list on the same screen. If that makes the first screen too busy, the service moves to its own first page (which is Option A's step 2).

Why not B: it is the most consistent with the staff screen, but a parent is not the clinic owner. On a phone the folding steps make the page jump, consent sits in the middle of a long page, and it is the hardest option to get right for keyboard and screen-reader users.

Why A is the fallback: it is the safest for reading load and accessibility, and the simplest to build. If the parent test shows people missing things on C's first screen, A is the option to switch to.

## 4. Open questions

**For the project owner**
- P1. **Decided (project owner, 2026-12-10): Option C.**
- P2. No longer applies: it was about the one-option service page in A and B. In C the service is a line of text when there is only one.
- P3. **Decided (project owner, 2026-12-10): no hold.** The time is taken only on "Book this time"; a clash shows "Just taken".
- P4. Still open: should the confirmation email carry "Move" and "Cancel" links into the portal? Default drawn: no such links; move and cancel live on the appointment page.
- P5. **Decided (project owner, 2026-12-10): no reason is asked on cancel.**
- P6. **Decided (project owner, 2026-12-10): top bar with a Menu button on phones** (the Option B spec), not bottom tabs. `design/payment-proof/notes.md` carries a dated note; its mockup still draws the tabs (follow-up).
- P7. **Decided (project owner, 2026-12-12, ADR 0046 Decision 1):** free times are seen only after signing in (§16.48).

**For the clinic owner / SLP** (all flagged on screen)
- C1. Booking window (sample: from 24 hours to 4 weeks ahead; booking rules Q15) and the move / cancel notice period (sample: 24 hours; FR-27, Q16). `NEEDS CLINIC APPROVAL`.
- C2. The "Just taken" wording (§16.19) and the past-the-cut-off wording, including the Taglish line "Paki-message o tawagan po kami."
- C3. Consent text for online sessions, and whether it is asked once per child or once per service (§16.26). `NEEDS SLP APPROVAL`.
- C4. The Initial Assessment description, "Other services open after this first visit", and whether both online and face-to-face are offered for it (booking rules §1A, §2). `NEEDS SLP APPROVAL`.
- C5. May a parent move a booking that is still waiting for payment, and does a proof already sent stay with the moved booking? Drawn as "yes, the status is kept": a move changes the time of the same appointment and seat (`db/data-model.md` line 812, lines 1733–1755), and payment belongs to the seat (`SKILL.md` §5.23). If a booking is cancelled after payment, what does the family read about refunds? `NEEDS CLINIC APPROVAL`. Moving and the proof: `SKILL.md` §16.81, `clinic-questions.md` item 63.
- C6. Bookings that need no payment: confirmed at once, or "Waiting for clinic" (§16.24)? Drawn as the default, waiting.
- C7. Unpaid bookings at the start time (§16.58): until decided, the screens show no deadline.
- C8. The therapist's display name and title on the review and appointment (§14.2–14.3), the clinic phone and the Messenger link.
- C9. Start times and buffers (§16.30), which shape the time buttons.

**For the Full-Stack Developer**
- D1. Does `free_slots()` return enough in one call for C's "next free times" list (first days with any time, up to the window), or is it one call per day?
- D2. A count of free times per day for the A/B day buttons ("4 times", "No times").
- D3. On `409 slot_taken`, return the fresh list for that day so the screen can redraw without a second request.
- D4. The cut-off instant for each appointment from the API ("can change until"), so the screen never works it out from a copied number (§5.11).

## 5. Accessibility (WCAG 2.2 AA), per option

Checked on the mockup at 390 px and 1366 px. A script measured every link, button, radio, checkbox and summary on all 17 screens of all three options at 390 px: **no control under 44 × 44 px and no sideways scrolling.** The script was re-run on 2026-12-10 after the link change: all 17 screens, 3 options, page content only; the sidebar "Sign out" link was not measured, and it was not re-run at 1366 px. Still to do on the built version: axe, 200% zoom, TalkBack and VoiceOver, Samsung Internet (§13.1, §13.8).

**All options**
- **Colour is never the only signal.** A chosen card has a filled radio dot and a thicker border; a chosen time has a tick and a filled button; a day with no times says "No times" and has a dashed border; statuses are icon + words on the neutral chips; errors are dark peach with an alert icon and words. No red or green (§13.5–13.7).
- **No drag-only or swipe-only action.** Days and times are buttons; later days come from a "Show later days" button; nothing scrolls sideways.
- **Target size.** Buttons 52 px; radio cards 60 px; time buttons 52 px; day buttons about 105 × 100 px at 390 px; "Change" and Back links 44 px tall. Every link, inline ones included, is at least 44 px (`SKILL.md` §13.4).
- **Labels and errors.** Every group is a `fieldset` with a `legend`; the consent is a real checkbox with its sentence as the label; "Change" links carry a full name ("Change day and time"). "Just taken" and load errors are `role="alert"` and take focus; success messages are `role="status"` and take focus.
- **Contrast** uses the Option B pairs only: navy on white 8.4:1 and on cream 7.8:1; white on deep sage 6.4:1; navy on mist 5.7:1 and on peach 4.7:1; dark peach on white 5.2:1; input borders sage teal 4.4:1 (non-text).
- **Text size.** Sentences are 16 px or more. Chips are 14 px (control text, §13.4). The 13 px dashed flags are review markers, not product text.
- **Motion.** Only the loading skeleton pulses, and it stops with `prefers-reduced-motion`.
- **Sign-in paste / password managers:** not applicable, no sign-in field on these screens.

| | A | B | C |
|---|---|---|---|
| Keyboard and focus order | Per page: Back, the question's choices (arrow keys within a radio group), Continue. On each new page focus goes to the question | One page: done steps ("Change" links) → the open step's choices → Continue → later steps (text only, not focusable). When a step opens, focus must move to its heading; when "Change" re-opens a step, later answers are kept but must be re-checked | Page 1: child → "What is the Initial Assessment?" → online / face-to-face → times (one radio group across days, each time named with its day for screen readers) → Show later days → Continue. Page 2: Change links → consent → Book |
| Things to get right in the build | Page title and step text change on every step ("Step 4 of 6") | The moving page: keep the open step in view after a fold; announce "Step 3 of 5, Online or face-to-face" | The times appear after the online / face-to-face choice: announce "Free times loaded" in a live region; do not move focus on a radio change (3.2.2) |
| Nothing changes on input alone (3.2.2) | Yes: every step needs Continue | Yes: every step needs Continue (unlike the staff screen, which opens the next step by itself) | Times load after a choice, in place, without moving focus; nothing is submitted |
| 200% zoom / 320 px | Lowest risk: one short card | Long page; needs a check | Long first page; needs a check |

## 6. slp-content-check (run 2026-12-10 on the mockup wording)

| # | Check | Result |
|---|---|---|
| 1 | Claims and outcomes | PASS: no guarantee, timeline, number or review anywhere |
| 2 | Credentials, RA 11249 | PASS: nobody is named or titled; "the clinic's therapist" with a `NEEDS CLINIC APPROVAL` flag; no PRC number shown |
| 3 | Respectful, plain language | PASS. "AAC" was unexplained in the first pass. Fixed 2026-12-10: the word "AAC" now links to the glossary ("Asking about AAC? Send an AAC screening request instead."). No definition is written on this screen, to avoid an unapproved clinical one; the glossary entry itself needs SLP approval |
| 4 | Milestones and screening | PASS: none. The Initial Assessment is described as "not a test your child can pass or fail" (booking rules §2.7) |
| 5 | Red flags | PASS for children: the "losing words or skills" line is on the service step. ASK SLP: the adult emergency line is not shown because adults cannot use this flow yet (§16.45); it must be added above the form the day adults can book here |
| 6 | Bilingual families | PASS: nothing about home language |
| 7 | Services and booking accuracy | PASS: one client per appointment, no Dyad or Play Group, AAC goes to the screening request, 60 minutes for every type (flagged until signed), online and face-to-face for the Initial Assessment flagged as a suggestion. Fees: no amount |
| 8 | Privacy in wording | PASS: the flow asks for child, service, mode, time and consent only. No concern, diagnosis or history field (§14.12; the "main concern" field stays open, §16.31) |
| 9 | Approval status | ASK SLP: the consent text, the Initial Assessment description, "Other services open after this first visit", the "losing skills" line and the caregiver line in the consent are all tagged `NEEDS SLP APPROVAL` on screen |

Taglish used, three short lines only: "Salamat po!" (booked), "Puwede rin pong tumawag." (no free times), "Paki-message o tawagan po kami." (past the cut-off). Each repeats the English next to it.

## 7. Screenshots

**Where they are:** `design/parent-booking/screens/`, 61 files (folder listed and counted on 2026-12-10). All are full-page captures with the mockup bar hidden. Phone = 390 px wide viewport (844 tall); laptop = 1366 × 900 viewport.

**Option C and shared screens (32 files): re-taken on 2026-12-10 from the real `mockup.html`, through a local preview.** 16 screens, each as `-phone.png` and `-laptop.png`. `c-01-03-child-service-mode` was replaced by `c-01-child` (no child chosen yet) and `c-02-03-service-mode`.

**Option A and B (29 files): older captures, from a hand copy of the mockup** (the browser tool refuses `file://` pages, so the same HTML was written into a blank page). They were taken before the "not chosen" label and before every link became 44 px, including `a-01`, `a-03`, `b-01` and `b-03`. The mockup shows the label on every A and B screen.

| Files | What | Count |
|---|---|---|
| `c-01-child`, `c-02-03-service-mode`, `c-04-time`, `c-05-consent`, `c-06-review`, `c-08-taken`, `c-09-empty`, `c-10-loading`, `c-11-error`, `c-13-move` (`-phone.png` and `-laptop.png`) | Option C, phone and laptop | 20 |
| `all-07-booked-waiting-for-payment`, `all-12-appointment`, `all-14-moved`, `all-15-cancel`, `all-16-cancelled`, `all-17-past-cut-off` (`-phone.png` and `-laptop.png`) | Shared screens, phone and laptop | 12 |
| `a-01-child`, `a-02-service`, `a-03-mode`, `a-04-time`, `a-05-consent`, `a-06-review`, `a-08-taken`, `a-09-empty`, `a-10-loading`, `a-11-error` (`-phone.png`) | Option A, phone | 10 |
| `b-01-child`, `b-02-service`, `b-03-mode`, `b-04-time`, `b-05-consent`, `b-06-review`, `b-08-taken`, `b-09-empty`, `b-10-loading`, `b-11-error` (`-phone.png`) | Option B, phone | 10 |
| `ab-13-move` (`-phone.png` and `-laptop.png`) | Move with the A/B picker | 2 |
| `a-03-mode`, `a-04-time`, `a-06-review`, `a-08-taken`, `b-04-time`, `b-05-consent`, `b-06-review` (`-laptop.png`) | Option A and B key screens, laptop | 7 |

Not captured on laptop: the remaining A and B states. Every state can be opened in the mockup at any width.

## 8. Known rough edges in the mockup (not design decisions)

- The laptop menu shows icons on two of the four items only.
- Day buttons wrap the date onto two lines at 390 px ("Mon 18 / Jan").
- The gradient on the last words of big headings (Option B spec §1.1) is not applied.
- Radios and "Show later days" do not change the sample times; the screens are fixed samples linked by the buttons.
- "Upload payment proof" links to `../payment-proof/mockup.html#p-upload-a`.
