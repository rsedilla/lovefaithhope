# Option B spec: EMC layouts in our light brand

Status: **DRAFT for the full-stack developer.** The owner chose Option B (2026-12-09, through the Chief AI). Nothing here is approved by the clinic or the SLP. Every tag below (`NEEDS CLINIC APPROVAL`, `NEEDS SLP APPROVAL`, `OWNER + CLINIC QUESTION`, `OPEN §16.n`) must stay visible in staging and must not ship as approved (`SKILL.md` §14).

- Mockup: `design/emc-style/mockup.html` (open `option-b.html`). Screens: `design/emc-style/screens/b-*.png`.
- Background: `brief.md`, `research-comparison.md`, `notes.md` (contrast tables, carousel, testimonials).
- This spec changes **look and layout only**. It changes no rule about access, booking, payments or data. Where it touches one, it cites the `SKILL.md` section and adds nothing new.

## 0. Flags to settle before or while building
| # | Item | Who | Effect on build |
|---|---|---|---|
| F1 | **Heading font: Nunito 800/900** (was Quicksand 700 in the earlier mockups). Recorded in `design/brand/brand.md` "Rules". | Done | Build with Nunito; self-host the two weights (see §1.2). |
| F2 | **Staff home month calendar (pattern 2)** reverses the Home A "no month view" choice (owner, 2026-12-08). **Confirmed by the owner, 2026-12-09.** | Done | Build the calendar card as drawn (a separate component). |
| F3 | **Payments tiles show counts only.** The site stores no amounts (§5.24) and fees are not public (§14.5). Peso totals are an `OWNER + CLINIC QUESTION`. | Owner + clinic | Build counts. Do not add an amount column or field. |
| F4 | Hero carousel captions 3 and 4 are new wording: `NEEDS SLP APPROVAL`. All 4 photos are `NEEDS CLINIC APPROVAL`. | Clinic + SLP | Ship the placeholder drawings until photos are supplied. |
| F5 | Parent stories: none at launch unless real and consented (FR-06). The consent form and the PRC ethics check come first (§16.51). | Clinic + counsel | Build the section and the "hidden when empty" behaviour. With zero approved stories, nothing renders. |
| F6 | Service ages ("0 to 5", "3 to 12", "all ages") `NEEDS SLP APPROVAL` (§14.13). "Session N of 24" `NEEDS SLP APPROVAL` (§5.28, §16.46). | SLP | Read the ages from the same source as `clinical/booking-rules.md`; never hard-code them in two places. |
| F7 | Nothing is cancelled automatically when a proof doesn't come: `OPEN §16.58`. | Clinic | Show the line as drawn. |
| F8 | `design/launch-1` still lists Play Group and Dyad. ADR 0019 / §5.30 removed them. This spec shows 3 services only. | Chief AI | Follow this spec, not launch-1, for the service list. |

## 1. Tokens (one place, `SKILL.md` §2.8)
### 1.1 Colours (light theme only; Option B has no dark theme)
**Every text, UI and background token is a Brand colour** from `design/brand/brand.md`: navy `#315166`, deep sage `#4A6463`, sage teal `#647E7D`, dark peach `#9A5F22`, peach `#E9BA84`, blush `#F0DBD8`, mist `#C7D8DA`, white, cream `#FBF7F2`. Brand is not extended (§13.2).
- The wordmark keeps its logo colours.
- The placeholder drawings use illustration tints that will be replaced by photos.

| Token | Value (Brand name) | Use | Contrast |
|---|---|---|---|
| `--bg` | `#FBF7F2` (cream) | page | |
| `--surf` | `#FFFFFF` (white) | cards, inputs | |
| `--surf2` | `#FBF7F2` (cream) | current step, group rows, inner panels on white cards | |
| `--line` | `#C7D8DA` (mist) | card borders, dividers (decorative only) | |
| `--text`, `--muted`, `--head` | `#315166` (navy) | body text, secondary text, headings. Hierarchy comes from size and weight, not a lighter grey. | 8.4:1 on white, 7.8:1 on cream |
| `--link` | `#4A6463` (deep sage) | links, current-step ring | 6.4:1 on white, 6.0:1 on cream |
| `--label` | `#9A5F22` (dark peach) | spaced capital labels, flags, "Photo to be supplied" tag, quote mark | 5.2:1 on white, 4.9:1 on cream. **Not on blush** (3.9:1): inside the safety box, flags use navy. |
| `--err` | `#9A5F22` (dark peach) | error messages and the error summary, always with an alert icon (§13.7) | 5.2:1 on white |
| `--btn-bg` / `--btn-fg` | `#4A6463` / `#FFFFFF` | primary button (§13.2) | 6.4:1 |
| `--sec-line` | `#4A6463` (deep sage) | outlined button border and text, carousel arrows | 6.4:1 on white, 6.0:1 on cream |
| `--tonal-bg` / `--tonal-fg` | mist / navy | tonal button, initials circle, tile icons | 5.7:1 |
| `--chip-i-*` | mist / navy | neutral status chip (info: Waiting for clinic, Linked, Online) | 5.7:1 |
| `--chip-a-*` | peach / navy | neutral status chip (needs action: Waiting for payment). Brand: "navy text on peach". | 4.7:1 |
| `--input-line` | `#647E7D` (sage teal) | input borders, radio cards, empty carousel dot, track line | 4.4:1 on white, 4.1:1 on cream (non-text needs 3:1) |
| `--focus` | `#315166` (navy) | 3 px focus ring, 3 px offset | 7.8:1 on cream |
| `--callout-bg` / `--callout-fg` | blush / navy | safety box | 6.3:1 |
| `--side-bg` / `--side-fg` | deep sage / white | staff and parent sidebar and phone top bar (Brand: white on deep sage) | 6.4:1 |
| `--side-act-bg` / `--side-act-fg` | cream / navy | active sidebar item | 7.8:1 |
| `--side-focus` | `#E9BA84` (peach) | focus ring inside the sidebar | 3.6:1 against deep sage |
| `--cal-today-*` | deep sage / white | today in the month calendar | 6.4:1 |
| gradient word | `linear-gradient(90deg,#4A6463,#9A5F22)` | the last words of big headings only | lowest stop 4.9:1 on cream (large text needs 3:1). With `forced-colors`, it falls back to plain text. |

Never red or green for status (§13.5–13.7). Status is always icon + word.

### 1.2 Type
- Body: Lexend 400/500/600, 16 px minimum (§13.4), line-height 1.55.
- Headings: **Nunito 800/900** (F1), letter-spacing -0.02em, line-height 1.04.
  - Hero h1: `clamp(42px, 5.4vw, 80px)`.
  - Page h1: `clamp(32px, 3.4vw, 48px)`.
  - Section h2: `clamp(30px, 3vw, 44px)`.
- Spaced capital label (`.eyebrow`): 13 px, 600, letter-spacing .1em, `--label`. Use it only for short labels (2–4 words), never for sentences.
- Self-host the fonts as WOFF2, subset to Latin + Latin Extended (for ñ), with `font-display: swap` and a preload for Nunito 900 only. No Google Fonts request (slow phones; privacy).

### 1.3 Shape and spacing
- Radius: cards 28 px (22 px on phones), tiles 24 px, inputs 16 px, buttons 999 px (pill).
- Shadow: `0 1px 2px rgba(49,81,102,.06), 0 12px 32px rgba(49,81,102,.08)`.
- Containers: max 1320 px; side padding 40 px (16 px under 900 px).
- Breakpoints: 1240 px (header nav folds into Menu) and 900 px (one column, phone bar).
- Targets: every control is at least **44 × 44 px** (§13.4). Primary buttons are 52 px tall; small buttons 44 px.

## 2. Shared components
| Component | Notes |
|---|---|
| Button | Primary (deep sage, white), Secondary (outlined), Tonal. One primary per screen (§13 rule 1). Icon + word, never icon only, except the carousel arrows and calendar arrows, which carry `aria-label`. |
| Status chip | `Waiting for payment` (wallet icon, `chip-a`), `Waiting for clinic` (clock, `chip-i`), `Linked` (check, `chip-i`), `Online` (video), `Face-to-face` (pin). Never colour alone. |
| Flag | Dashed outline, `--label`. Flags show in **every build**, staging and production, until the text is approved (`SKILL.md` §2.7, §14.1; ADR 0029 Decision 3). Production is not released while a flag remains (§2.7). |
| Public header | Logo + "Love Faith Hope / Speech Therapy e-Clinic". Nav: Services, About us, How it works, Fees & FAQ, Learning Center, Contact. Right: Sign in, Request an assessment. Under 1240 px: Menu button. Under 900 px: logo + Menu only (Request moves to the phone bar). |
| Phone bar | Fixed bottom bar under 900 px: **Request an assessment** (primary) + **Call** (secondary). On the request form: **Message us** + **Call** (the form has its own primary). Pages add bottom padding so the bar never hides content. |
| Footer | Clinic name, tagline, address (identical to the Google profile and Facebook, NAP rule), phone, Messenger, Pages (How it works, Fees & FAQ, Parent stories *only when stories exist*, Privacy notice). |
| App shell | Deep-sage sidebar 264 px (parent: Appointments, Book a session, My children, Account; staff: Today, My calendar, Booking requests, AAC screening, Payment proofs, Child links, Emails not sent, Clients, Session history, Availability). Counts sit at the right of the item, as text. Under 900 px the sidebar becomes a top bar with Menu. One staff user (§4.23). |
| Tile | Icon, big number (Nunito 900, 40 px), spaced label, one helper line. Clickable tiles are links to the matching queue. |

## 3. Public site
### 3.1 Home
Order: header → hero → services → parent stories (only if any) → footer → phone bar.

**Hero**: two columns on desktop, one on phones (text first, then the carousel, then the therapist card).
- Badge: "In Binondo, Manila and online by Zoom".
- H1: "Training Parents, **Empowering Families**" (the tagline; gradient on the last two words).
- Lede: "Speech therapy and communication support for children and adults. Face-to-face at our Binondo clinic, or online by Zoom."
- **Request an assessment** (primary) + "Not sure yet? Message us on Messenger".
- Facts row: Online or face-to-face / How we meet; Binondo, Manila / By appointment only; Fees by email / After you send a request (`NEEDS CLINIC APPROVAL`, §14.5).
- Therapist card (fixed, not a slide): photo, name, title, PRC licence number, all `NEEDS CLINIC APPROVAL` (§14.3). Until approved, show nothing in its place in production, not a fake.

**Hero carousel**: full details in `notes.md` "Hero carousel". Build rules:
- **Fixed outside the carousel:** heading, button, Messenger link, facts, therapist card.
- 4 slides (photo + caption). Captions and photos as in the notes table and flags F4.
- Controls under the image: counter "1 of 4" (`aria-hidden`), Previous (48 px), 4 dots (44 × 44 tap area each), Next (48 px). Swipe with a 40 px threshold is extra; buttons are required.
- Markup per the WAI-ARIA APG carousel:
  - `section[aria-roledescription=carousel][aria-label="Pictures of the clinic and our services"]`;
  - slides are `role=group`, `aria-roledescription=slide`, `aria-label="n of 4"`;
  - hidden slides get `aria-hidden=true` + `inert`;
  - dots are `button[aria-label="Slide n of 4"]`, and the current one has `aria-current=true`.
- `aria-live="polite"` on the slide area only after a user action.
- **Auto-advance: off.** If the clinic asks for it:
  - 7 s per slide;
  - a visible Pause/Play button with icon + word;
  - it pauses on hover, on focus inside the carousel and while the tab is hidden;
  - it stops after any user navigation;
  - it is off with `prefers-reduced-motion`;
  - `aria-live="off"` while rotating.
- Images: `<picture>` with AVIF/WebP, 4:3, `width`/`height` set (no layout shift), around 80 KB or less each. Slide 1 is eager with `fetchpriority=high`; slides 2–4 are `loading=lazy`.
- States:
  - **one photo only**: render it as a plain image, with no controls and no carousel roles;
  - **image failed**: the caption stays, and the image area shows `--art-bg` with no broken-image icon;
  - **no JS**: slides stack as a vertical list of figures, so all are reachable.

**Services**: 3 cards (Parent Coaching Program, Speech Therapy, AAC Intervention), each with icon, name, ages + modes line (F6) and an "About …" link. Intro (changed 2027-01-02 to agree with the Services page, `NEEDS SLP APPROVAL`, `SKILL.md` §16.29): "Most new clients start with an Initial Assessment, so the therapist can help you choose. For AAC, an AAC screening comes first. "Not sure yet" is fine."

**Parent stories (testimonials)**: full rules in `notes.md`.
- Eyebrow "Parent stories"; H2 "In parents' **own words**".
- Up to 3 cards, each with a quote mark (decorative), the parent's words, an initials circle, the first name or initials, and "Parent". There is no child detail, no service name, no stars, no number, no photo.
- A "Read more parent stories" link shows only when there are more than 3. It goes to the Testimonials page (FR-07a).
- Data: a static content file of approved stories (each with a consent record ID kept **off** the site, an approval date, and the SLP who approved it). Launch 1 is a static export (§2.3), so the build reads the file.
- **Empty state = absent.** With zero stories:
  - no section, no footer link, no menu item;
  - the Testimonials page is not built and not in the sitemap;
  - there is no "No reviews yet" text.
- Withdrawal: removing an entry and rebuilding takes the story down everywhere.
- Desktop: a static row of 3. Phone: stacked. Never a slider.

### 3.2 Request an assessment (Launch 1 form, FR-09) in 3 steps
It is still the **same emailed form**: same fields, honeypot, no CAPTCHA, nothing stored on the website (§8.16–8.18). The steps are only screens of one form.
- Keep the answers **in memory only** between steps. No localStorage, sessionStorage or cookies (health-adjacent data, Data Privacy Act).
- Back and Change links keep the answers. Reloading the page clears them (we say so on step 2).

Layout:
- Desktop: progress panel 340 px (sticky) + form card.
- Phone: the panel shrinks to "Step n of 3", a bar, and "Now: X. Next: Y".

Progress panel:
- "Your request" + "Step n of 3".
- A bar with `role=progressbar`, `aria-valuenow`, and `aria-valuetext="Step 2 of 3, Your details"`.
- 3 steps with icons (Who it's for, Your details, Review and send). The current step has `aria-current="step"`; done steps show a check icon and the word "Done".
- Note: "Sent by email to the clinic. Not stored on this website." and "Our fees follow by email after you send this." (`NEEDS CLINIC APPROVAL`).

The **safety box** sits above the fields on **every step** (`ADULT_911`, `REGRESSION`, `MEALS`, word for word from `clinical/form-lists-draft.md`, `NEEDS SLP APPROVAL`).

**Step 1: Who it's for** (as drawn)
- Who is the help for? (radio cards: My child / Myself / An adult I care for).
- Their age. The options follow the first answer: child bands for "My child"; adult bands for the other two, `NEEDS SLP APPROVAL`.
- Which service are you asking about? ("Not sure yet, please help me choose" + the 3 services).
- Online or face-to-face? (Online by Zoom / Face-to-face in Binondo / Either is fine).
- Button: **Continue to your details**. Hint: "Next you add your name, mobile number and email. You check everything before sending."

**Step 2: Your details**
- H2 "Your details".
- Your name (`autocomplete=name`).
- Mobile number (`type=tel`, `autocomplete=tel`, `inputmode=tel`). Hint: "For example, 0917 123 4567." Accept spaces, dashes and +63.
- Email (`type=email`, `autocomplete=email`).
- Message (optional), up to 300 characters with a live counter (`aria-live=polite`, announced at 50 and at 0 left). Hint: "Please don't include medical details, diagnoses or reports." (§14.12; replacing the box is K1 / §16.56).
- Buttons: **Continue to review** (primary) and "Back" (link-style button, left).
- Line: "If you reload this page, you'll need to fill it in again. We don't save it on this website."

**Step 3: Review and send**
- H2 "Check and send".
- A summary list (`dl`) of every answer, each group with a "Change" link (`aria-label="Change who it's for"`, and so on) that goes back to the step with focus on that field.
- Consent checkbox linking the Privacy notice (label `NEEDS CLINIC APPROVAL` + counsel, launch-1 notes).
- Button: **Send request** (primary). Under it: "We'll email you the next steps; our fees follow by email." (`NEEDS CLINIC APPROVAL`) and "Sent by email to the clinic. Not stored on this website."

**Validation and states** (all steps)
- Validate when the visitor presses Continue or Send, never on every keystroke. An error that is showing goes away once its answer is right; no new one appears while typing.
- **Error:**
  - an error summary at the top of the card ("Please check 2 things"), with links to each field, that takes focus;
  - a message under each field, shown in dark peach `#9A5F22` (`--err`) on white with an alert icon (5.2:1);
  - `aria-invalid` and `aria-describedby` on the field;
  - never red (§13.7).
- Step change: move focus to the step's H2. Update `document.title` to "Step 2 of 3: Your details | Request an assessment | Love Faith Hope".
- **Sending:** the button shows a spinner and "Sending your request" and is disabled against double sends. A text status in `aria-live=polite`.
- **Sent:** the card is replaced by "Request sent", "Thank you. We'll reply by phone or email to set the first visit.", and "Our fees follow by email." (`NEEDS CLINIC APPROVAL`). It repeats nothing they typed (§8.17). The progress panel shows all 3 steps done. Focus goes to the heading.
- **Browser Back and Forward** (added 2027-01-02): they move between the steps and keep the answers; from step 1, Back leaves the page. After "Request sent", Back never shows old answers. Answers stay in page memory only (§9.9). The Privacy notice opens in a new tab and its link says so.
- **Can't tell** (added 2027-01-02): "We can't tell if your request was sent", when no clear answer came back: a dropped connection, no answer in 20 seconds, an unclear answer, or a limit reached after such a try. Answers are kept, with the same three buttons as Failed. The four texts are in `RequestForm.tsx` (`UNKNOWN_TEXT`), all `NEEDS CLINIC APPROVAL` (`clinic-questions.md` item 114). None promises that a second try can't arrive twice.
- **Failed**, only when our own API says it sent nothing: "Your request wasn't sent". Answers are kept, with **Try sending again** (primary), **Call** and **Messenger** (§8.17).
- **Offline** (PWA, §9): "You're offline. Your answers are still here; send when you're back online." The Send button is disabled until the connection returns.
- Pre-filled service: when the visitor comes from a service card, that service is pre-selected on step 1 and can be changed.

### 3.3 Sign in
As drawn: a centred card with Email (`autocomplete=username`, `inputmode=email`), Password (`autocomplete=current-password`, Show/Hide button with `aria-pressed`, **paste allowed**, password managers welcome, §3.3), **Sign in**, "Forgot your password?" and "New here? Create an account". The header shows only "Home".
- **Error:** "That email and password don't match. Check them, or reset your password." It never says which one is wrong. The summary takes focus.
- **Too many tries:** "Please wait a few minutes and try again" (the timing follows the auth rules, §3).
- **Signing in:** spinner on the button.
- **Staff second step** (§3, CLAUDE.md case 10): the same card style, with a 6-digit code field (`autocomplete=one-time-code`, `inputmode=numeric`) and paste allowed.

## 4. Parent portal home
As drawn.
- Sidebar (deep sage). Page head: "Hi, **Parent A**", plus one line about the next step. Secondary: "Book another session".
- **Next appointment card:** service, child, therapist, mode chip, status chip, date and time, a 3-step track (Booked → Send proof → Confirmed), one primary action that depends on state.

| State | Status chip | Track | Primary action | Extra line |
|---|---|---|---|---|
| Waiting for payment (§5.23) | Waiting for payment | step 2 current | Upload payment proof | "To confirm this booking, pay … then upload a screenshot of your payment." |
| Proof sent, being checked | Waiting for clinic | step 2 current | none (secondary: "View what you sent") | "We'll check it soon. You'll get an email when it's confirmed." |
| Proof not accepted | Needs a new proof (alert icon) | step 2 current | Upload a new proof | The reason the clinic picked from the list (§5.25) |
| Confirmed, online, before the join window | Confirmed (check) | all done | none | "You can join from [time]. The button shows here by itself." (`design/join-session/spec.md` JZ-01, JZ-02; ADR 0050) |
| Confirmed, online, join window open | Confirmed | all done | **Join on Zoom** | Texts and states: `design/join-session/spec.md`. Join opens Zoom directly. Telepractice consent was already given at booking (§5.20, §7.13); this screen adds no consent step. |
| Confirmed, face-to-face | Confirmed | all done | none (secondary: "Get directions") | Address |

- No amount field, ever (§5.24). Payment questions → Messenger card.
- **Account summary card:** signed in as, children (Linked / Waiting for clinic), "Emails from us: Always on", phone notifications plus a **Turn on phone notifications** button (the permission prompt appears only after the tap, §9).
- **Empty:** no upcoming appointments → "No upcoming appointments" (`design/parent-booking/spec.md` PB-60), plus **Book a session** (primary).
- **Loading:** grey skeletons of the card shapes, no spinner over the whole page.
- **Error:** "We couldn't load your appointments. Check your connection and try again." + **Try again**.
- **Offline:** the generic `/offline` page (clinic phone + Messenger), never the last loaded view or any personal data (§9.10).

## 5. Staff: Today (pattern 2)
Layout (desktop): 4 tiles across the top. Below, the month calendar on the left (F2, confirmed by the owner, 2026-12-09), and the next-session card plus today's schedule on the right. Phone order: next session → tiles (2 × 2, icons hidden) → schedule → calendar.

**Tiles**
- Sessions today: number + "n waiting for payment". Links to the schedule.
- Booking requests: number + "Waiting for you".
- Payment proofs: number + "To review". Links to Payment proofs.
- Also waiting: 3 links (AAC screening n, Child links n, Emails not sent n), each 44 px tall.

No money tile (F3). Every queue from Home A stays one tap away.

**Next session card:** "Next session, in 20 minutes", time, child, service and mode, and a chevron to the appointment. **Changed 2026-12-17 (ADR 0050):** staff have no join window, so the card says nothing about when Open Zoom shows. When this screen gets real sessions, a confirmed online session has an **Open Zoom** button at any time (`SKILL.md` §7.7).

**Month calendar**
- Month name, Previous/Next month buttons (44 px), and "Open my calendar".
- Days are buttons, **at least 44 × 44 px down to a 360 px wide screen**. On phones the card has 6 px side padding and no gap between days: (360 − 32 page padding − 12 card padding − 2 border) ÷ 7 = 44.9 px per day at 360 px, and 49 px at 390 px. Height is 46 px. The month header and key line keep 18 px side padding.
- Today is filled deep sage with `aria-current=date`. A dot means sessions that day; it is also spelled out in the `aria-label` ("13 January, today, has sessions").
- A key line: "A dot means you have sessions that day."
- Selecting a day opens My calendar on that day.

**Today's schedule:** rows with time, child, service + mode, a status chip only when not confirmed, and a chevron. A "Now, 10:40 AM" line sits between past and upcoming rows. Footer line: "7 sessions, 2 waiting for payment. Nothing is cancelled automatically." (F7). Cancelled rows show "Cancelled" with an icon, struck through only visually; the word carries the meaning.

**States**
- Loading: skeleton tiles and rows.
- **Empty day:** schedule card says "No sessions today" (calendar icon) and the next session card says "Your next session is Thu 14 Jan, 9:00 AM", or "No upcoming sessions".
- **Zero queues:** tiles show 0 with "Nothing waiting".
- Error: per card ("Couldn't load the schedule. Try again"). The other cards still show.
- Offline: the generic `/offline` page (clinic phone + Messenger). No cached schedule, names or counts are shown (§9.10).

## 6. Staff: Payment proofs (pattern 3)
- 3 tiles (**counts only**, F3):
  - To review: proofs sent by families;
  - Waiting for payment: booked, no proof sent yet;
  - Approved this month: sessions confirmed after a proof.
- Hint: "Counts only: the site stores no payment amounts, so it shows no peso totals."
- Tabs: Waiting n / Approved / Rejected (`role=tablist`, arrow keys move between tabs).
- List: grouped by appointment day, soonest first. Each row shows time, child (parent), service with a mode icon, proof info ("GCash, sent 1 h ago", "Bank transfer, no reference"), and **Review** (`aria-label` includes the child's name). On phones, rows become stacked cards with a full-width Review button.
- Review opens the proof screen from the existing payments spec. Approve/reject rules are unchanged (§5.18, §5.23, §5.25–5.27). Image and reference number are never shown in lists or logs.
- **Empty:** "No proofs waiting. New ones show here as families send them."
- Loading and error as in §5.
- **Offline:** the generic `/offline` page (clinic phone + Messenger). No cached proofs, names or counts are shown (§9.10).

## 7. Staff: Clients (pattern 4)
- Search ("Find a client", searches the client's or a parent's name, `type=search`, no autocomplete). Tabs: Active n / Inactive. Count line ("13 active clients, A to Z. Showing the first 8.").
- **Card:**
  - top row: spaced label "Session N of 24" or "No sessions yet" (F6), plus a status chip when not confirmed;
  - name (link; the whole card is clickable through the link's `::after`, and the focus ring goes on the card) + age ("4 y 9 m");
  - "Parent: Parent A";
  - "Next: Mon 18 Jan, 10:00 AM";
  - footer link **View history** (`aria-label` "View history of Child A1").
- **Never on the card:** diagnosis or concern (§10.10, §14.12) or phone number. The phone stays behind "Show phone number" on the client page, which writes an access-log row.
- Grid: `auto-fill, minmax(260px, 1fr)`; one column on phones.
- **States:**
  - empty search: "No clients match "…". Check the spelling, or search a parent's name.";
  - no clients: "No clients yet. Families appear here after their first booking.";
  - loading: skeleton cards;
  - more than 8: "Show more" button (not infinite scroll);
  - offline: the generic `/offline` page (clinic phone + Messenger). No cached client cards (§9.10).
- Access is unchanged: the API decides what each staff user sees (§4, case 5).

## 8. Accessibility checklist for the PR (Definition of Done)
- Keyboard:
  - every control is reachable in a logical order with the 3 px focus ring;
  - carousel order: Previous, dots, Next (Pause first if auto-advance is ever on);
  - the calendar can be tabbed day by day (arrow-key grid navigation is a nice-to-have);
  - tabs follow the APG tabs pattern.
- Targets at least 44 px (§13.4). The radio dots (22 px) sit inside 60 px label cards.
- Sign-in allows paste and password managers (§3.3).
- Status is icon + word everywhere. No red or green.
- `prefers-reduced-motion`: no carousel animation, no auto-advance, no smooth scroll.
- Zoom to 200% and 320 px width with no horizontal scroll (checked at 390 px in the mockup).
- `forced-colors`: gradient words fall back to plain text; the current carousel dot is filled with `CanvasText`.

## 9. Not changed by this spec
Booking rules, access rules, payment rules, Zoom-link rules, notification rules, audit and data model. Where a screen above shows them, it follows `SKILL.md` and the existing specs.
