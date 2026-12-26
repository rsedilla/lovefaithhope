# Parent booking: the six leftovers, settled

Written 2026-12-23 by the UI/UX & Content Designer. Source of the list: `STATUS.md`, Done line for PR #51 ("the designer still owes…"). Rule book: `SKILL.md`; rules are cited, not copied.

- **Status of every new or changed text here:** `NEEDS CLINIC APPROVAL`, like the rows it replaces. Nothing in this file is approved wording.
- **Where this file wins.** Each item says which rows of `design/parent-booking/spec.md`, `design/join-session/spec.md` and `design/payment-proof/notes.md` it replaces. For those rows this file is the newer decision. Everything else in those specs stands.
- **No owner question is open.** Five of the six are design decisions that follow rules already in `SKILL.md`. Item 6 had one optional question (the menu name); the owner answered it on 2026-12-23: the menu name stays "Appointments".
- **Research (`SKILL.md` §13.14):** not run. These are small changes to approved screens, which §13.14 exempts.
- **Checked against:** the built components (read only) `apps/web/src/components/portal/Book.tsx`, `Appointment.tsx`, `parts.tsx`, `apps/web/src/components/staff/Payments.tsx`, and `apps/web/src/app/globals.css`. No built page was run; these are code readings.

---

## 1. Two main buttons on two S2 boxes

**What is built.** On S2 (Check and book), the boxes PB-12 ("We couldn't tell if it was booked", after a retry answers `idempotency_key_reused`) and PB-15 ("This appointment can't be found") each hold a main button "See my appointments" (`AppointmentsOrStartAgain`, class `btn btn-primary`). Under them "Book this time" is still a main button. Two main actions on one screen breaks the one-primary rule (designer rule 1; `design/parent-booking/spec.md` §1).

**Decision.** While PB-12 or PB-15 is showing, **"Book this time" is not shown at all**, and neither is its "You're offline" line.

- Why remove it instead of making it a secondary button: pressing it again can only repeat the same refusal. The same request with the same key gives the same answer (`SKILL.md` §11.5), and a booking that can't be found stays not found. A button that can't work is a trap for a parent in a hurry.
- The box keeps exactly what it has: **See my appointments** (main button, to `/portal`) and **Start again** (link, at least 44px tall, `SKILL.md` §13.4).
- The summary card above (child, service, time) stays, so the parent can still see what they tried to book.
- The three "Change" links in the summary card (`pb-change`) are also hidden in this state, so there is one clear way to change an answer: "Start again", which begins a fresh booking. The only ways on are the two in the box.
- Focus: the box title takes focus when it appears (already built in `Notice`).
- PB-18 ("still being saved") keeps "Book this time" as it is today: there, pressing again after a moment is the right thing to do, and that box has no main button of its own.

Replaces: nothing in the text tables; adds this rule to `design/parent-booking/spec.md` §4 (S2 states).

## 2. An online-only service while online booking is closed

**What is built.** On S1 the group is headed "Online or face-to-face?" with no choice under it, then a note: "Online booking isn't open yet. Message us and we'll help." The heading asks a question the parent can't answer, and pressing Continue answers "Choose online or face-to-face."

**Decision.** In this one case (the chosen service has online as its only mode, and online booking is closed) the group is **not a question**:

| Part | Value |
|---|---|
| Element | Not a `fieldset`. A plain block, like the "Service" line when there is only one service. |
| Label | **How** |
| Value line | **Online only** with the `video` icon |
| Box | `info-box` (cream background, mist border), icon `info` |
| Box title (bold) | **PB-06b** "Online booking isn't open yet" |
| Box text | **PB-06c** "{Service} is an online service, so it can't be booked here yet. Message us and we'll help." |
| Buttons in the box | Message us on Messenger (secondary), Call (link). The built `ContactButtons`. |
| Below it | No free times, no Continue button (item 3). The AAC line (AR-02) stays where it is. |

- `{Service}` is the service's name as the clinic set it, for example "Parent coaching is an online service…". Mockups and tests use made-up services only (`SKILL.md` §1.3).
- The missing-answer line "Choose online or face-to-face." can no longer appear in this case, because Continue is hidden.
- PB-06 stays as it is for the other case (a service with both modes, online closed): "Online booking isn't open yet. Choose face-to-face, or message us and we'll help."
- The words do not say when online booking opens. That date is the clinic's (`SKILL.md` §14.3), so nothing is promised.
- Tags stay as built on this text: `NEEDS CLINIC APPROVAL` (wording) and the SLP tag for the consent wording behind the closure (`SKILL.md` §5.20).

Replaces: the second half of PB-06 in `design/parent-booking/spec.md` §9 (the "Message us and we'll help" version).

## 3. "Continue" when nothing can be booked

**What is built.** "Continue with the time you chose" shows whenever the family has a child who can be booked, even when the page offers nothing to continue with.

**Decision.** The Continue button and its offline line are shown **only when a free time can be chosen**. They are hidden in these five cases:

| # | Case | What the parent sees instead |
|---|---|---|
| a | The chosen child has no service to book | The box below (PB-52) with Messenger and Call |
| b | The chosen service has no way open (item 2) | The item 2 box |
| c | A service and way are chosen and the free times are still loading | The loading rows only |
| d | Free times loaded and there are none (PB-50) | PB-50 as built, with its Messenger and Call |
| e | Free times failed to load | The error box, whose own **Try again** is the one main button |

In every other case the button shows, as today. A parent who has not picked a time yet and presses it still gets the built "Choose a time" line with focus on the times.

- For the developer: `FreeTimes` (`parts.tsx`) keeps its own state today, so it needs to tell the page whether it is loading, failed, empty or has times (for example a callback `onState`). The button is rendered from that. Don't render it and disable it: a greyed button with no reason given is worse than none.
- When the button is hidden the form has no submit control, so Enter in the form must do nothing.

**Text change, case a (new ID PB-52; the line had no ID).** Built: "There is nothing to book for {Name} online right now." Here "online" means "on the website", but one line lower the page uses "online" for Zoom sessions. New text:

- Title (bold): **"There is nothing to book for {Name} on the website right now."**
- Text: "Message us and we'll help."

Replaces: the "Nothing bookable for this child" line in `design/parent-booking/spec.md` §4.

## 4. The colour of the PB-36 box

**What is built.** PB-36 ("This can't be moved or cancelled here", shown when the booking is of a kind the parent can't change, for example a shared session) uses `warn-box`: the peach tint with the dark-peach border. The spec asks for the `info` icon "not the clock", and the built icon is right; the box colour was left open.

**Decision.** PB-36 is an **`info-box`**: cream `#FBF7F2` background, 1px mist `#C7D8DA` border, navy `#315166` text, `info` icon in deep sage `#4A6463`. Navy on cream is a brand safe pair (`design/brand/brand.md`; `SKILL.md` §13.2).

- Why: nothing has gone wrong and nothing is running out. The peach box is this site's "something needs your attention" colour; using it for a plain fact makes a calm screen look like a problem. It also sat one glance away from PB-35, which really is time-bound.
- PB-35 ("too late to move or cancel here") **stays** `warn-box` with the `clock` icon.
- The two boxes still differ by icon and by words, never by colour alone (`SKILL.md` §13.6).
- The Messenger and Call buttons inside stay as built.

Replaces: adds "Box: `info-box`" to the PB-36 row in `design/parent-booking/spec.md` §9.

## 5. The icon of the clinic's "still being saved" box (SU-64)

**What is built.** On the clinic's "Add a screenshot" page, SU-64 ("The screenshot is still being saved") is drawn by the shared refusal box in `apps/web/src/components/staff/Payments.tsx`, which gives every refusal except a dropped connection the `alert` icon.

**Decision.** SU-64 uses the **`clock`** icon.

- Why: it means "wait", not "something is wrong". The parent pages already show the same situation with the clock (PP-42 on the screenshot form, PB-18 on booking, the "still saving" boxes on move and cancel). The same thing should look the same on both sides.
- Box class stays `warn-box`; title and text stay as built ("Wait a moment, then press Add again. If it arrived, it won't be added twice.").
- Rule for that box from now on: `wifioff` for a dropped connection, `clock` for "still being saved", `alert` for the rest.

Replaces: adds "Icon: clock" to SU-64 in `design/staff-proof-upload/spec.md`.

## 6. "My appointments" or "Appointments"

**What is built.** The menu item and the back link say **Appointments**. Ten sentences tell the parent to look in "My appointments", a name that is nowhere on the screen. A parent told to "check My appointments" looks for those two words.

**Decision.** One name for the page, used the way a person would say it:

1. **The menu item, the page heading and the back link stay "Appointments".** Short, and it sits beside "My children" and "Account" without every item starting with "My".
2. **Sentences say "your appointments"**, lower case, as PB-09 already does ("Check your appointments"). The site speaks to the parent as "you"; only buttons speak as "my".
3. **Where a sentence names the place something shows up, it names the page as the menu does:** "on the Appointments page".
4. **Buttons and links "See my appointments" stay.** A button is the parent's own action, the words describe where it goes, and it is not the name of a menu item.

Exact replacements (the only change in each is the name; all stay `NEEDS CLINIC APPROVAL`):

| ID | File (built) | Now | Change to |
|---|---|---|---|
| PP-36 | `Appointment.tsx` (`REFUSED_TEXT`) | Check My appointments to see what is booked, or message us and we'll help. | Check your appointments to see what is booked, or message us and we'll help. |
| PB-12 | `Book.tsx` | Please check My appointments first. If the booking isn't there, start again. | Please check your appointments first. If the booking isn't there, start again. |
| PB-15 | `Book.tsx` | Check My appointments to see what is booked, or message us and we'll help. | Check your appointments to see what is booked, or message us and we'll help. |
| PB-18 | `Book.tsx` | Please wait a moment. Then check My appointments before you try again, so it isn't booked twice. | Please wait a moment. Then check your appointments before you try again, so it isn't booked twice. |
| PB-37 | `Appointment.tsx` (move) | It may have been changed, so we can't move it here. Check My appointments to see what is booked, or message us and we'll help. | It may have been changed, so we can't move it here. Check your appointments to see what is booked, or message us and we'll help. |
| PB-38 | `Appointment.tsx` (move) | Please wait a moment. Then check My appointments before you try again, so it isn't moved twice. | Please wait a moment. Then check your appointments before you try again, so it isn't moved twice. |
| PB-43 | `Appointment.tsx` (cancel) | Please wait a moment. Then check My appointments before you try again. | Please wait a moment. Then check your appointments before you try again. |
| PB-45 | `Appointment.tsx` (cancel) | It may have been changed, so we can't cancel it here. Check My appointments to see what is booked, or message us and we'll help. | It may have been changed, so we can't cancel it here. Check your appointments to see what is booked, or message us and we'll help. |
| JZ-50 | `Book.tsx` | After the clinic confirms, Join on Zoom shows in My appointments shortly before the session. | After the clinic confirms, Join on Zoom shows on the Appointments page shortly before the session. |
| JZ-51 | `Book.tsx` | Join on Zoom shows in My appointments shortly before the session. | Join on Zoom shows on the Appointments page shortly before the session. |

- Tests that look for the old sentences change with them.
- The same ten rows in `design/parent-booking/spec.md` §9, `design/join-session/spec.md` and `design/payment-proof/notes.md` are replaced by this table. Any other "My appointments" in those files (headings of old mockup screens, notes) is history and is not on a built page.
- After the change, a search of `apps/web/src` for "My appointments" should find nothing; "See my appointments" (lower-case "my") stays.

**Decided (Owner, 2026-12-23): the menu name stays "Appointments".** The menu item, the page heading and the back link are not renamed to "My appointments". The decision above and the ten replacements in the table stand as written.

---

## Wording check (`slp-content-check`)

Run on every new or changed line above. Result: no clinical claim, no fee, no promise of a result or a date, no child's condition, nothing about another family. All lines are plain navigation or status text. All stay `NEEDS CLINIC APPROVAL` until the clinic approves the parent-booking wording as a set (`SKILL.md` §14.3).

## What the developer needs to state in the PR

Per CLAUDE.md "Definition of Done" for a screen change:

- Item 1 and 3: with the button gone, keyboard order still reaches the box's own button or the Messenger and Call controls, and focus is not left on a removed element.
- Item 2: the "How" block is read as a label and a value, not as an empty group.
- Item 4 and 5: no contrast change that leaves the brand safe pairs.
- Every link and button touched is still at least 44px tall (`SKILL.md` §13.4).

## Not checked by the designer

- No built page was opened in a browser for this file; the findings are from reading the components.
- No screen reader, 200% zoom or real-phone check.
- No new mockup or screenshot was made for these six: each is a one-line change to a screen that already has an approved drawing.
