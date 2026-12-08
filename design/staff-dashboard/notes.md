# Clinic dashboard for the clinic owner (one therapist): design notes

Status: **Home A and Menu A chosen by the project owner on 2026-12-08 (O1, O2, O3, O5, O6 and O7 decided; O4 settled by ADR 0022, clinic owner to confirm).** Chosen is not approved: the flags below still need the clinic and the SLP, and the developer spec is the next step. Launch 2.
- Updated on 2026-12-08 for the owner's "After, minimalist": the minimalist pass (§2b) is now `home-a` and `home-a-empty`; the old version is kept as `home-a-before` / `home-a-before-empty`, marked not chosen. The quiet navy counts and the "Staff" phone top bar now apply to every staff screen.
- Updated on 2026-12-08 for the owner's choices: Home A with the phone order "next session, then Needs you, then your day", the short "Needs you", the payment note, Menu A, the screen 02 lost-phone line (ADR 0022) and the screen 26 help line (O5).
- The research behind those choices is in `research-comparison.md`. It followed `SKILL.md` §13.14 (ADR 0021): public pages only, no sign-ups or log-ins, patterns only (§13.13), and no reference screenshots kept in Git (none were taken).
- Reworked on 2026-12-08 for ADR 0018 and `SKILL.md` §4.23: the clinic owner is the only therapist and the only staff user (role `admin` plus a `therapist` row).
- Updated on 2026-12-08 for ADR 0019 and `SKILL.md` §5.30: one client per appointment; no Dyad or Play Group in Launch 1/2 (see §6). Session length follows the booking rules (`NEEDS SLP APPROVAL`, §16.46, §16.31); buffers and start times are open (§16.30).
- All names, times and counts are made up (§1.3). No fees, no PRC numbers, no clinical notes (§16.49).

- **Mockup:** `design/staff-dashboard/mockup.html`.
  - It is one self-contained file. It uses the shared app-shell block and Lexend from Google Fonts, the same as `design/payment-proof/`.
  - Open it and use the "All screens" index. Each screen has a hash, for example `#req-booking`.
- **Captures:** `design/staff-dashboard/screens/NN-what-device.png`, at phone 390×844 and laptop 1366×900.
  - The numbers keep their old places, so there are gaps (07–10, 18–20, 28b, 30–34, 40) where screens were removed.
- **Sample data:**
  - "Today" in the mockup is Wed 13 Jan 2027, 10:40 AM, the same day as `design/therapist-calendar/`.
  - The one staff user is Liza T. (sample), "Clinic owner and therapist".
  - Her day has 8 sample sessions, one client each, from 9:00 AM to 5:00 PM (one is cancelled, so Today says "7 sessions"). They are drawn as 1 hour on the hour only as samples: length per booking rules (`NEEDS SLP APPROVAL`, §16.46, §16.31), buffers and clock-aligned start times open (§16.30). The free times on the booking and move screens carry the same flag.
- **Her calendar is not redrawn here.**
  - "My calendar" in the menu, and the calendar links on Today and after booking, open the chosen option at `../therapist-calendar/mockup.html#v=day&opt=a&d=2027-01-13&st=normal`.
  - That design has day, week and month views, with month option A using dots.
  - Its samples still include a Dyad and a Play Group. That is deliberate: ADR 0019 Decision 3 keeps that mockup (the chosen option, not approved) as drawn, and the build follows ADR 0019.

## 1. Menu and screen list

### Menu option A, chosen (owner, 2026-12-08): one item per queue
One flat menu, without the "My sessions / Clinic / Admin" groups:
- Today
- My calendar (opens `design/therapist-calendar/`)
- Booking requests (count)
- AAC screening (count)
- Payment proofs (count)
- Child links (count)
- Clients (not drawn; O7)
- Session history (later work; for now it points to the calendar)
- Availability and time off (later work; for now it points to the calendar, the same as in the therapist-calendar mockup)

On phones, the same list opens in a drawer from the "Menu" button in the top bar (capture 39). The footer reads "Signed in as Liza T. (sample), Clinic owner and therapist", with Sign out below.

### Screens

| # | Screen (hash) | Serves | Rules |
|---|---|---|---|
| 01 | Staff sign-in (`signin`) | FR-19 | §3.3 paste and password managers; §3.13 |
| 02 | Second step, 6-digit code (`signin-2`) | FR-19 | §3.13 TOTP, and the session is unusable until this step is done. Lost phone: "Lost your phone? Use a recovery code. No codes? Contact the project owner for a reset." (§16.69 decided by ADR 0022 as a server reset after an identity check; flagged until the clinic owner confirms, O4) |
| 03 | Second step during a cool-down (`signin-2-err`, error) | FR-19 | §3.18: 5 failures in 15 min start a 15-min cool-down, and every code, recovery codes too, is refused during it |
| 04 | Home A, chosen after the minimalist pass (`home-a`; `home-a~join` for the card inside the join window) | FR-35 (her calendar plus the queues), FR-30c | §4.23 one staff account; §5.30 one client per appointment; §5.23 waiting for payment; §16.58 nothing is cancelled automatically (flag on the day summary); §7.4 and §7.8 on the next-session card; §13.6 status shown only when not confirmed, as icon plus word. See §2b |
| 04-before | Home A before the minimalist pass, not chosen (`home-a-before`, `home-a-before-empty`) | — | Kept only as a record. Keeps its old look (peach counts, "Staff, Today") |
| 05–06 | Home B and C, not chosen (`home-b`, `home-c`) | — | Kept as a record of the options only |
| 11 | Session details panel or sheet (`home-a~open=3`) | FR-30, FR-32, FR-40 | §5.30 one "Client" block; §7: host only, opening logs access; guardian phone through `guardian_contact()` with an access-log row; §5.26 proofs are reviewed in Payment proofs only |
| 12 | Booking requests (`req-booking`) | FR-35 | §5.16; §16.24 flagged |
| 13 | Decline a request, dialog (`req-decline`) | FR-30 | Reason `clinic_declined`; the email gives no reason; §8.12 |
| 14 | Request confirmed (`req-booking-done`, success) | FR-30, FR-32 | §7.4 Join opens at `join_window_before` (default 15 min) |
| 14b | Request declined (`req-booking-declined`, success) | FR-30 | History is kept (§12.13) |
| 15 | AAC screening requests (`req-aac`) | FR-29, FR-35 | DM `aac_request.status` |
| 16 | AAC request details (`req-aac-view`) | FR-29 | Opening logs access; adult paths are open (§16.35, §16.45); staff safety prompt `NEEDS SLP APPROVAL`; "Close request" needs a reason from a short list, `NEEDS SLP APPROVAL` (ADR 0023, O6c) |
| 17 | Book from an AAC request (`book~aac`) | FR-29, FR-30 | Prefilled from the request; booking moves the request to `scheduled` |
| 21 | Child link requests (`req-links`) | FR-21, FR-35 | §3.20 |
| 22 | Confirm or refuse a link (`req-link-view`) | FR-21, FR-40 | Refuse = `refused` (ADR 0023, O6a) with a reason from a list, no free text; the parent sees "Not approved"; proof of guardianship is open (§16.28). The §16.14 placeholder (disabling a parent account) was removed: it only matters with coordinators (ADR 0018, Decision 5) |
| 23 | Possible match, use an invite instead (`req-link-match`) | FR-21 | §3.22: a child the clinic already holds is linked only by invite. The match check (name plus birth date, staff-only) is decided in ADR 0023 (O6b); the parent's answer is the same as no match |
| 24, 24b, 24c | Book for a family, with an exception reason (`book`) | FR-30, FR-25, FR-26 | Five steps, with no therapist step: family, client (exactly one), service, online or face-to-face, day and time. Free times are sample times, flagged `NEEDS SLP APPROVAL` (length §16.46, §16.31; buffers and start times §16.30). §5.14 she may book outside her hours; §5.17 reason enum; §5.18 the closed list of things that can never be skipped is shown as is; §5.19 `recorded_by_staff` consent |
| 25 | Book: just taken (`book-err`, error) | FR-24 | `409 slot_taken`; wording §16.19. With one therapist this mostly happens when a parent books the same slot at the same moment |
| 26 | Booked, waiting for payment, invite code (`book-done`, success) | FR-30, FR-30a | §5.23; §3.21 the invite code is shown once, lasts 72 h and allows 5 tries. O5 decided: the family signs up with the code and uploads the proof themselves. A "What to tell the family" line she can read out or send replaces the old rule-gap box; no fee amounts (§14.5) |
| 27 | Move (`move`) | FR-30 | "Your free times", sample times flagged like the booking screen (§16.30, §16.31, §16.46). One family is emailed; the status stays as it is |
| 28 | Cancel a session (`cancel`) | FR-30 | One session, one family. Cancel reasons enum ("I'm not available" replaces "Therapist not available"); BR §3.5; refunds happen outside the site, policy `NEEDS CLINIC APPROVAL`; §16.65 |
| 29 | Payment proofs in the menu (`proofs`) | FR-30c | Reuses the `c-*` screens from `design/payment-proof/` (Review goes to `../payment-proof/mockup.html#c-view`); not redesigned |
| 35 | Loading: Today (`st-loading`) | §13.10 | Skeleton plus the text "Loading your day…"; never a spinner on its own |
| 36 | Empty: no booking requests (`st-empty`) | §13.10 | Points to the next useful place ("Back to Today") |
| 36b | Empty: Home A when nothing is waiting (`home-a-empty`, minimalist version) | §13.10 | "Needs you" is one calm line, "Nothing is waiting for you.", with an icon. The menu shows no counts. The day summary reads "7 sessions, 1 waiting for payment". Sample: Rafa's proof approved and Yna confirmed, so every queue is empty; Tala still waits for payment with no proof sent |
| 37 | Error: list didn't load (`st-error`) | §13.10 | "Nothing was changed", plus Try again |
| 38, 38b | Menu option B, not chosen (`req-booking~mb`, phone drawer `req-booking~mb~drawer`) | — | One "Requests" item with tabs. Kept in the mockup and its captures only as a record of the option; the build uses Menu A |
| 39 | Phone menu drawer (`home-a~drawer`) | — | Menu A (chosen) on a phone |

**Shown in the menu but not drawn:**
- Session history and Availability and time off: later work. They point to the therapist calendar, which also leaves them unbuilt.
- Clients (O7).
- "Emails that didn't send" appears on Today as a placeholder row only. The screen is decided for Launch 2 (ADR 0023, O6d) and is the next design brief.

**Out of scope here:** PRD FR-28 (Play Group) and the Dyad rules (ADR 0019). The database and API keep multi-seat support (ADR 0019 Decision 4), but no screen in this folder creates a second seat.

## 2. Options and recommendations

### Choice 1: Home ("Today")
- **A. "Today": her sessions plus "Needs you". Chosen by the owner on 2026-12-08 (O1, O3), with the three changes from `research-comparison.md` §5. Then refined the same day by the minimalist pass (§2b, chosen); where the bullets below differ from §2b, §2b wins. The version described below is kept as `home-a-before`.**
  - **Laptop (unchanged except the payment note):** today's sessions in Morning and Afternoon groups with a "Now, 10:40 AM" line on the left; "Needs you", one row per queue with a count and a help sentence, on the right.
  - **Phone, in this order (O3):**
    1. **Next session**, one short card: "Next session, in 20 minutes", the time and first name large, the service, online or face-to-face, the status as icon plus word, and "Open details".
       - Online: outside the join window the card says "Open Zoom shows here at 10:45 AM." Inside the window (`join_window_before`, default 15 min, §7.4) an "Open Zoom" button takes that place. The link itself is never shown (§7.8).
       - Face-to-face: the room instead, and no Zoom line.
       - No session left today: the card reads "No more sessions today" with a link to My calendar, and "Needs you" is next.
    2. **Needs you, short:** one line per queue (icon, name, count, arrow), no help sentence. A queue with nothing waiting is hidden. When every queue is empty, one calm line: "Nothing is waiting for you. New requests and payment proofs will show up here." (capture 36b).
    3. **The rest of the day:** the same Morning / Afternoon list as on a laptop. It still lists the next session at its time, so the whole day reads in one place.
    - The summary line under the heading is laptop-only, so the card and "Needs you" both fit on the first phone screen (390×844).
  - **Payment (both sizes):** the old "Your sessions today still waiting for payment" card is gone. It is now one line at the top of the session list: "2 of today's sessions are waiting for payment. Nothing is cancelled automatically." with a "Payment proofs" link and the `OPEN §16.58` flag. The rows already show "Waiting for payment". The line is hidden when no session waits.
  - "Emails that didn't send" stays a placeholder row: the screen is decided (O6d, ADR 0023) and designed in the next brief.
  - Each queue is one tap away. The week and the month stay in "My calendar", so the calendar is not drawn twice.
- **B. Your day first, with queue chips. Not chosen.**
  - Count chips run across the top. Below them is her day as a single-column time grid on a laptop, the same event styles as her calendar, and the Morning / Afternoon list on a phone.
  - It suits a day when she mostly works from the schedule. But the grid repeats her calendar's day view, and the chips are easy to miss.
- **C. One to-do list. Not chosen.**
  - Every task from every queue goes into one list, soonest appointment first, each with its own button. It takes the fewest clicks per task.
  - But it mixes very different decisions in one list: payment, custody, a booking. It also leaves her sessions out of Home entirely; they are only in "My calendar".

### Choice 2: Menu
- **A. One item per queue. Chosen by the owner on 2026-12-08 (O2).**
  - The counts show where work is waiting. There are no nested pages, and it extends the app-shell staff menu.
  - Nine items fit on a laptop without scrolling (1366×900) and in the phone drawer (390×844).
- **B. One "Requests" item. Not chosen.** It holds booking, AAC and link requests behind tabs (captures 38 and 38b, kept as a record; the mockup marks it "not chosen").
  - The menu is shorter.
  - But each decision takes one more tap, and three different kinds of decision share one count (7).
  - AAC requests already have their own status tabs, so that page would have two rows of tabs.

## 2b. Minimalist pass: decided (owner, 2026-12-08)
Asked by the owner on 2026-12-08 ("Yes, minimalist pass"), drawn as a before/after, and **chosen the same day ("After, minimalist")**. Chosen is not approved: the flags still need the clinic and the SLP.
- The "after" is now `home-a` (with `~join` for the card inside the join window) and `home-a-empty`. Every link and the menu's "Today" land on it.
- The "before" is kept as `home-a-before` and `home-a-before-empty`, marked "not chosen", with its old look.
- **Applied to every other staff screen** (no other layout change): counts are plain navy numbers (menu on laptop and in the phone drawer, Home B chips), and the phone top bar reads "Love Faith Hope, Staff" without the page name, because each page's heading already names it. The loading screen's heading became "Today" with the date under it, to match Home A.
- Research: `research-comparison.md` §12.
- Captures: the old names are kept for the chosen screens (`04-home-a-today-*`, `36b-home-a-nothing-waiting-*`); new `04-before-home-a-*` for the record.

**Goal:** one clear focus (her next session), nothing said twice, colour only where it means something.

| # | Change | Kept or dropped, and why |
|---|---|---|
| 1 | **Title said once.** The phone top bar reads "Love Faith Hope, Staff" (no page name on Home). The heading is "Today" with "Wed 13 January" under it. | Kept. The menu also marks Today as the current page, so nothing is lost. Other screens keep "Staff, page name" for now. |
| 2 | **"Book for a family" lighter:** a light filled button (pale sage, dark sage text) in the same place, not the dark primary button. | Kept as "smaller", dropped "into the menu". She books while a parent is on the phone, so it must stay one tap from Home; a drawer item is found about half as often (research §4.3). Filled, not outlined, so it still looks like a button (NN/g). |
| 3 | **Counts are plain navy numbers**, no peach pill, in "Needs you" and the menu. The "3 waiting" hidden word stays. | Kept. Rule for later: colour on a count only when something is due today and not shown anywhere else on Home. Not drawn, because Yna's request for 3:00 PM today already shows in her day as "Waiting for clinic". |
| 4 | **Next-session card:** 3 lines in one link (time and name large, service and mode), chevron as the affordance, Open Zoom below it. "Confirmed" is not shown; any other status shows as icon plus word (§13.6). "Open details" button removed: the card body is the link (≥44 px). The card now shows on the laptop too, at the top of the left column. | Kept. Inside the join window the hint line becomes a full "Open Zoom" button (`~join`). It is a separate button, not inside the link, so there are no nested controls. The link is never shown (§7.8). |
| 5 | **Payment note shortened** into one quiet summary under "Your sessions": "7 sessions, 2 waiting for payment", with the `OPEN §16.58` flag. Its "Payment proofs" link is gone. | Kept, shorter than the owner's "2 waiting for payment ›": the "Payment proofs" row in "Needs you" is right above it (phone) or beside it (laptop), so a second link said the same thing twice. "Nothing is cancelled automatically" is still in the session details (screen 11) and the Payment proofs pages. |
| 6 | **Menu counts:** kept on both sizes, made quiet (change 3). | Dropped the removal. On a phone the drawer is closed on Home, so nothing shows twice there. On other pages the menu counts are the only cue. Hiding them only on Today would make the menu change from page to page. On the laptop Home the two do show at once; the quiet style keeps that calm. |
| 7 | *Own find.* **Laptop summary line removed** ("7 sessions. 2 waiting for payment, 3 booking requests waiting for you."). | It repeated "Needs you" and the day. |
| 8 | *Own find.* **"Needs you" short on the laptop too** (no help sentence per row), and **plain icons** instead of tinted tiles. | She is the only user and learns the four queue names in a day. Tinted tiles were colour without meaning. |
| 9 | *Own find.* **Confirmed sessions lose their sage left border**; only sessions that are not confirmed keep a dashed coloured border plus icon and word. Morning / Afternoon lose their grey bars and their session counts (the summary has the total). | Colour now means "not the usual". Status is still icon plus word (§13.6), never colour alone. |
| 10 | *Own find, not changed:* the sample time 10:40 AM falls inside Tala's 10:00 face-to-face session, but the card shows only the next one. | Open for the spec (O9 in §3). Left out to keep this pass small. |

Changes 1 and 3 were proposed for Home only; with the owner's choice they now apply to every staff screen (see above). Change 6 stays as drawn: counts remain in the menu, now quiet.

**Rules kept:** targets ≥44 px (card link, Needs-you rows 52 px, buttons 44 px); body text 16 px, secondary lines included (raised from 15 px after Guardian run 1, §13.4); short labels and control text may be smaller (ADR 0024); visible focus (card link has an inset ring); every control has a name (the card link reads "Next session, in 20 minutes, 11:00 AM, Nico, AAC Screening, online. Open details"); no red or green, status as icon plus word; Zoom link never shown, Open Zoom only inside the window; brand tokens only (`#E6EEED` tonal background with `#3B5150` text, about 7.2:1); synthetic data; no fee amounts.

**Focus order = visual order:** phone: Menu, Book for a family, the card link, Open Zoom (inside the window), the Needs-you rows, Open my calendar, the session rows. Laptop: menu, Book for a family, the card link, Open my calendar, the session rows, then "Needs you" on the right. The phone and laptop "Needs you" blocks are separate, and the hidden one is `display:none`, as on `home-a`.

**slp-content-check on new wording:** "Today", "Wed 13 January", "Next session, in 20 minutes", "Your sessions", "7 sessions, 2 waiting for payment": PASS (no claims, outcomes, credentials or fees). All other text is reused from `home-a`.

## 3. Owner questions
- **O1. Decided (project owner, 2026-12-08): Home A**, with the three changes from `research-comparison.md` §5: the short "Needs you" on phones with empty queues hidden and one calm line when all are empty; the payment card turned into a one-line note above the session list; the laptop otherwise unchanged. See §2 Choice 1.
- **O2. Decided (project owner, 2026-12-08): Menu A**, one item per queue with counts. Menu B stays in the mockup only as a marked "not chosen" record (captures 38, 38b).
- **O3. Decided (project owner, 2026-12-08): on phones, her next session comes first** as one short card, then the short "Needs you", then the rest of the day. The code order changed with it (§10).
- **O4. Settled by ADR 0022:** `SKILL.md` §16.69 is decided as a logged server reset by the project owner after an identity check. The clinic owner still has to confirm it. Screen 02 now reads "Lost your phone? Use a recovery code. No codes? Contact the project owner for a reset." and keeps a `NEEDS CLINIC APPROVAL` flag until she confirms. (ADR 0022 is on the `docs/lost-phone-reset` branch, not in this branch yet.)
- **O5. Decided (project owner, 2026-12-08): A, keep as is.** A family booked by phone redeems the invite code and uploads the payment proof in the portal themselves. No staff upload, no rule change (§5.18, §5.23 stand). Screen 26 now has a "What to tell the family" line she can read out or send: "Sign up on our website with this code. Then upload your proof of payment in the portal. We confirm the session once we've checked it." No fee amounts (§14.5).
- **O6. Decided (project owner, 2026-12-08, ADR 0023):**
  - **O6a.** A refused link request gets its own `refused` status (not `revoked`). The parent sees "Not approved", never the reason. Screen 22 now says so.
  - **O6b.** A duplicate-child check by name plus birth date, shown only to the clinic owner. Screen 23 stays as drawn. The parent's answer is the same as when there is no match.
  - **O6c.** Closing an AAC request needs a reason from a short list. Screen 16 now has the picker: "The family asked us to close it", "We couldn't reach the family", "Sent twice, the other request is kept", "Other". No free text. Flagged `NEEDS SLP APPROVAL` (ADR 0023). The family sees only that the request was closed.
  - **O6d.** Launch 2 gets a small "Emails that didn't send" screen: family, kind of email, time and reason, never the email's content. It is designed in the next brief, with research under §13.14. Until then the Today row stays a placeholder, now labelled "Screen decided in ADR 0023, designed next."
  - ADR 0023 is written by the Chief AI; `decisions/` and `SKILL.md` are not edited here.
- **O7. Decided (project owner, 2026-12-08): the next staff-dashboard brief** covers Clients; Session history (session number, date and attendance only, no clinical notes, §16.49); Availability and time off (with her default Zoom link, FR-33); and Emails that didn't send (O6d). Research comes first (§13.14). Not started in this pass; the Chief AI briefs it next. Until then these stay menu items that are not drawn.
- **O8.** The clinic owner confirms ADR 0019: one client per appointment, no Dyad or Play Group in Launch 1/2 (`SKILL.md` §16.70). This folder already follows ADR 0019; if she does not confirm, §6 is where the group screens start again.

- **O9. Open, for the developer spec: "Now: <client>, until <time>" during a session.** At the sample time (10:40 AM) she is inside Tala's 10:00–11:00 face-to-face session, but the Home A card shows only the next session (Nico, 11:00). Options: (a) keep the card on the next session only, as drawn; (b) during a session the card reads "Now: Tala, until 11:00 AM" and the next session moves to one line under it; (c) show "Now" only for online sessions, where Open Zoom matters. My suggestion: (b), with no colour change, and status still icon plus word only when not confirmed. Decide in the spec brief.

Renumbered on 2026-12-08: O1–O5 keep their numbers (O4 now points to §16.69); old O6 (data model) and old O7 (Launch 2 scope) are merged into O6; old O8 (Clients) is now O7; O8 is new.

## 4. Approval flags used in the mockup
- `NEEDS CLINIC APPROVAL`:
  - the email wording for decline and cancel notices;
  - the reason labels for exceptions (`clinical_exception` "Your decision as the therapist", `existing_arrangement`, `clinic_decision`);
  - the reason list for refusing a link;
  - the refund policy text.
- `NEEDS SLP APPROVAL`:
  - the online-session consent wording (§7.13);
  - the staff safety prompt on adult AAC requests ("sudden change … call 911 or go to the nearest emergency room");
  - the reasons for closing an AAC request (screen 16, ADR 0023);
  - the free times on the booking, "just taken" and move screens: "sample times: length, buffers and start times" (session length per booking rules, §16.46 and §16.31; buffers C8 and clock-aligned start times C11, §16.30).
- Open items, drawn as flagged placeholders and never as decided:
  - §16.19 "just taken" wording;
  - §16.24 parent bookings start pending;
  - §16.28 guardianship proof;
  - §16.29 rooms ("Room 1" and "Room 2" are samples);
  - §16.30 buffers and clock-aligned start times, §16.31 online session length, §16.46 whether one length applies to every type (all drawn as sample times);
  - §16.35 and §16.45 adults;
  - §16.58 no automatic cancel;
  - §16.65 an approved proof can't be undone;
  - §16.69 how a lost phone is reset with one admin: decided by ADR 0022 (server reset after an identity check), drawn with a `NEEDS CLINIC APPROVAL` flag until the clinic owner confirms (O4);
  - §16.70 the clinic owner confirms ADR 0019 (O8).
- **Not drawn, because they only matter with more staff (ADR 0018, Decision 5):** §16.14, and the parts of §16.23 about other therapists.
- **Not drawn, because they only matter with groups (ADR 0019, Decision 5):** the Dyad, waitlist and cut-off parts of §16.30, the class part of §16.61, and the Play Group room in §16.29.
- **Sample marker:** "sample: assumes Speech Therapy needs payment" on the Payment proofs list (§16.55: which types need payment is a clinic setting).

## 5. Privacy and access as drawn
- **Zoom (§7):**
  - The details panel shows only "Your usual link (zoom.us)", never the URL.
  - "Open Zoom" opens it and says the opening is recorded in the access log.
  - A Zoom link never appears in lists, emails or decline notices.
- **Payment proofs (§5.26):**
  - The dashboard shows only a session's payment status and a link to the Payment proofs review.
  - No image, file name or reference number appears on any dashboard screen.
- **Phone numbers:** hidden behind "Show phone number", which writes an access-log row (DM `guardian_contact()`). Emails show as `@example.invalid`.
- **One family per session (§5.30):** move and cancel emails go to that one family only (§8.12).
- **Link requests (§3.20):**
  - The header says parents see nothing about the child until the link is confirmed.
  - Refusal reasons come from a list with no free text, so custody details stay out of the system.
- **No clinical notes** anywhere (§16.49). The AAC request shows only what the family typed into the form fields.
- **The API still enforces every role** (ADR 0018, Decision 3). These screens are what her `admin` role plus her `therapist` row reach. A coordinator-only action is reached through her admin role. Nothing in the design asks for a permission change.

## 6. Kept for the paid features
These screens were drawn in earlier versions of this folder (2026-12-08, never committed, so they are **not** in Git history). ADR 0018 (more therapists) and ADR 0019 (groups) removed them from Launch 2. They are described here so each paid feature can start from them.

### 6.1 More therapists (ADR 0018)
- **Clinic-wide day schedule, option A: columns by therapist.**
  - One column per therapist (four sample therapists), with a "Now" line, time off drawn as hatched blocks, and the same event styles as the therapist calendar.
  - On phones it became a time-grouped list with a therapist filter.
  - Reasons: double booking is per therapist (FR-24), and time off is per therapist.
- **Clinic-wide day schedule, option B: columns by room, plus an Online lane.** For face-to-face planning. Rooms were and still are open (§16.29).
- **Clinic-wide week and month.**
  - Week: counts per therapist per day.
  - Month: counts per day plus "N not confirmed". With about 14 sessions a day across therapists, the dots of the single-therapist month were too many.
- **Therapist pickers:**
  - in staff booking (a "Therapist" step with free times per therapist);
  - in Move ("Same therapist" or another);
  - as a filter on the schedule.
  - Therapist names also appeared in every list and in the details panel.
- **Coordinator menu:**
  - Today
  - Appointments (the clinic-wide schedule)
  - Booking requests, AAC screening, Payment proofs, Child links
  - Clients
  - The footer showed the coordinator's name and role.
- **Grouped menu for an admin who is also a therapist:** "My sessions" (My calendar, Session history, Availability and time off), "Clinic" (the coordinator list) and "Admin" (Staff and roles).
- **Staff and roles (admin only).**
  - A list of staff: name, role, on the calendar or not, second step set up or not, and status.
  - The rule "at least 2 active admins" (§3.14) was shown, and nobody could change their own role (§4.19).
- **Invite a staff member.** Name, email, role and an "on the calendar" switch (kept separate from the role, §4.1). The person must set up the second step (§3.13).
- **Change a role (dialog).** It warns that a role change ends all of that person's sessions (§3.11).
- **Reset someone's second step (dialog).**
  - It requires an identity check (§3.16, wording `NEEDS CLINIC APPROVAL`) and is logged.
  - It ends that person's sessions and voids their recovery codes.
- **Coordinator "not allowed" page.** A plain "This page is for admins" page when a coordinator opens an admin page (§4.2, §4.3). Parents get a 404 instead (§4.4).
- **§16.14 placeholder.** On the link request page, an "account" panel for disabling a parent account, shown as an open question.
- **Owner questions that went with them:**
  - day schedule by therapist or by room;
  - the grouped admin-therapist menu;
  - counts instead of dots in the clinic-wide month.

### 6.2 Groups: Dyad and Play Group (ADR 0019)
- **Play Group menu item** with a count of classes that need a decision, and a Play Group card on Today and a chip on Home B.
- **Play Group classes list (old capture 18).** Each class with its date, time, room ("Play room", a sample), seats taken (pending plus confirmed) against capacity, the minimum, the cut-off and the waitlist count. A class under its minimum was flagged with an icon and the words "Under minimum".
  - The minimum counted confirmed seats only (§16.61, class part, still open). The waitlist was not a seat.
- **Class roster (old capture 19).** One row per seat with its own status (§6.8). An exception to run below `class_min_to_run` needed a reason (§6.8, §6.9). Waiting-for-payment seats could not be confirmed there (§5.23). A waitlist below the roster.
- **New class (old capture 20).** Day, time, length, capacity, minimum and cut-off, with only times free in her calendar listed. All values were samples, `NEEDS SLP APPROVAL` (BR §4). The multi-therapist version also had a therapist picker.
- **Cancel a whole class (old capture 28b).** Every family emailed about their own child only (§8.12), with the refund policy flag.
- **Under-minimum decision.** At the cut-off, run the class with an exception and a reason, or cancel it. What the clinic does is open (BR §4, `NEEDS SLP APPROVAL`).
- **Dyad sessions.** One appointment with two seats ("Jun + Rafa" in the sample), a per-seat status in the details panel ("1 of 2 waiting for payment"), each seat confirmed on its own (§6.8), and each family emailed about their own child only (§8.12).
  - Cancel: one seat, or the whole Dyad.
  - Move: both families emailed; seat statuses stay as they are.
  - The Dyad goes ahead for the paid family (ADR 0012, §6.8).
- **Sample marker** "sample: assumes Dyad / Play Group needs payment" (§16.55).
- **Owner and clinic questions that went with them:** Play Group capacity, minimum, length and cut-off (BR §4), the waitlist, what happens to a class under its minimum, Dyad first names and weekly series (§16.30), the Play Group room (§16.29), and FR-28 saying "min. 3" while BR §4 waits for SLP approval.

## 7. Captures
Every screen below was checked in Playwright at both sizes.
- **Automated check:** no horizontal scroll at 390 px or 1366 px, and no control under 24 px tall outside the approval flags.
- **Text check:** a script across every screen (plus the details sheet and the drawer) found no "Dyad", "Play Group", "Play room", "class" or "1 of 2" in what the page shows.
- **By eye:** clipping, overlap, the "Now" line, that every session is one client, and that the sample times carry their flag.

**Phone (390×844) and laptop (1366×900):** 01, 02, 03, 04, 05, 06, 11, 12, 13, 14, 14b, 15, 16, 17, 21, 22, 23, 24, 24c, 25, 26, 27, 28, 29, 35, 36, 37, 38.

**Phone only:**
- 24b, the exception reason, scrolled;
- 38b, the Menu B tabs;
- 39, the drawer. The drawer only exists on phones.

**Recaptured for ADR 0019 on 2026-12-08:**
- Laptop: 04, 05, 06, 11, 12, 13, 14, 14b, 15, 16, 17, 21, 22, 23, 24, 24c, 25, 26, 27, 28, 29, 35, 36, 37, 38 (the menu lost its Play Group item on every screen with the sidebar).
- Phone: 04, 05, 06, 11, 24, 24b, 24c, 25, 26, 27, 28, 29, 35, 36, 37, 38, 38b, 39.
- Not recaptured, because nothing on them changed: 01, 02, 03 (no menu), and the phone captures of 12–17 and 21–23 (on a phone the menu is in the closed drawer, and their content did not change).
- After the guardian review (sample-time flags, the §5.18 list as is, "chosen option" wording): laptop 17, 24, 24c, 25, 27, 29; phone 24c, 25, 27. The other captures don't show the changed text in their viewport.

The Play Group captures (18, 19, 20, 28b) were deleted on 2026-12-08.

**Owner's choices on 2026-12-08 (Home A, Menu A, O3, O4, O5, O6c): recaptured the same day** by the Chief AI with a Playwright script (the shared browser was held by another session). Captured, at 390×844 and 1366×900 unless marked:
- 02 (lost-phone line), 04 (Home A), 36 (empty booking requests), 36b new (`home-a-empty`, Home A with nothing waiting), 39 phone only (drawer, Menu A);
- 26 (screen 26 help line, O5), 16 (AAC close reasons, O6c), 22 (refusal note, O6a);
- the laptop captures of every sidebar screen are unaffected (Menu A unchanged).
- Files to name: `36b-home-a-nothing-waiting-laptop.png` / `-phone.png`; the others keep their names.

**Minimalist pass chosen (2026-12-08): recaptured by the Chief AI the same day, no page errors.** Counts and the phone top bar changed on every staff screen, so every phone capture with the top bar and every laptop capture with the sidebar changes.
- Home: 04 (`home-a`), 36b (`home-a-empty`), new `04-before-home-a-*` (`home-a-before`), optional `04j-home-a-join-*` (`home-a~join`), 11 (`home-a~open=3`), 39 (`home-a~drawer`, phone).
- Every other staff screen: 05, 06, 12, 13, 14, 14b, 15, 16, 17, 21, 22, 23, 24, 24b, 24c, 25, 26, 27, 28, 29, 35, 36, 37, 38, 38b.
- Unchanged: 01, 02, 03 (no staff shell).

Some file names are older than the reworks but still accurate enough: `05-home-b-schedule-first` (now "your day first"), `11-appointment-details` (now opened from Today), and `27-move-appointment` / `28-cancel-appointment` (they move or cancel one session).

## 8. Suggested changes to earlier designs (pointers added, mockups not edited)
1. `design/app-shell/`: ADR 0018 replaces the coordinator menu and the grouped admin-therapist menu with the one flat menu in §1. Add the staff phone drawer (capture 39). A pointer line is in `design/app-shell/notes.md`.
2. `design/therapist-calendar/`: it becomes her "My calendar" as is. Its Dyad and Play Group samples stay as drawn (ADR 0019 Decision 3); the build follows ADR 0019. Its menu items "Session history" and "Availability and time off" are still not built, the same as here. A pointer line is in its notes.
3. `design/payment-proof/`: the Payment proofs list is reached from the menu, from "Needs you" and from the one-line payment note above her sessions on Today (it replaced the "Your sessions today still waiting for payment" card on 2026-12-08). The card connects to payment-proof O8 (an unpaid session at start time, §16.58). Its Dyad and Play Group samples stay as drawn (ADR 0019 Decision 3). A pointer line is in its notes.

## 9. Things in `SKILL.md` or earlier designs that look inconsistent or missing
1. **§3.16 vs one admin.** A lost staff phone is reset "by another admin", and there is none. §16.69 is now decided by ADR 0022 (a server reset by the project owner after an identity check); the clinic owner still confirms it (O4).
2. **A phone-only family can't complete payment** without first creating an account. The owner kept this as intended on 2026-12-08 (O5); screen 26 tells her what to say to the family.
2b. **"Open Zoom" in the details panel (capture 11)** still shows at any time, while the new next-session card shows it only inside the join window. Not changed in this pass (out of this brief). The spec should pick one rule for staff; my suggestion is the same window in both places.
3. **No "refused" link status**: decided, `refused` is added (ADR 0023, O6a). `db/data-model.md` follows in the developer's change.
4. **The duplicate-child check** that §3.22 implies: decided, name plus birth date, staff-only (ADR 0023, O6b).
5. **`aac_request` "declined" has no reason column**: decided, a short reason list (ADR 0023, O6c; the labels need the SLP).
6. **The therapist-calendar and payment-proof mockups (chosen options, not approved) still show Dyad and Play Group samples.** That is by design (ADR 0019 Decision 3), but a developer reading them alone could build a second seat. The pointer lines in their notes cover this.
7. **`clinical/booking-rules.md` §3–§4** (Dyad, Play Group) are not yet marked "not in Launch 1/2". ADR 0019 leaves that to the Speech Therapist Advisor at the next clinical-file change.
8. **Mockup-only simplification:** the menu counts do not change after a confirm or decline (for example, Booking requests stays at 3 on capture 14b). The real app updates them.

## 10. Accessibility (WCAG 2.2 AA) as drawn
- **Contrast:** only the brand's safe pairs (navy and deep sage on white or cream; peach and amber status chips with dark text).
- **Status is never colour alone:**
  - Every status has an icon and a word: "Waiting for payment", "Waiting for clinic", and "Cancelled" with a strikethrough plus the word.
  - Session rows also differ by border style: solid for confirmed, dashed for waiting or cancelled.
- **Visible focus:**
  - The shared `:focus-visible` ring from app-shell is used.
  - Dialogs, the details sheet and the phone drawer make the rest of the page inert, so focus stays inside them, and Escape closes them. The drawer itself shows no outline when it takes focus programmatically.
  - Success and error banners take focus (`tabindex="-1"`, `role="status"` or `role="alert"`).
- **Targets (§13.4):**
  - A script check across all screens at 390 px found no link, button or label under 24 px. Menu rows, buttons, tabs and chips are 44 px or taller.
  - Radio and checkbox rows are 56 px, and time slots are 48 px (they no longer wrap on phones).
- **Text:** body text is 16 px or larger. Every field has a label, and the "just taken" error sits next to the time picker it refers to.
- **Sign-in:**
  - Normal `autocomplete` (`username`, `current-password`, `one-time-code`), and paste is allowed.
  - The cool-down screen says when she can try again ("10:55 AM"), and that recovery codes wait too.
- **Phone:**
  - Tables become cards with inline labels ("Requested").
  - Primary actions sit in a sticky bottom bar on long forms, with a gap before the secondary "Cancel" link.
  - Tab rows scroll sideways without a visible scrollbar. Each tab is still a full 44 px target.
- **Reading and focus order (changed 2026-12-08 for O3):**
  - The code order now matches what each size shows, with no CSS re-ordering, so Tab and a screen reader follow the eye (WCAG 2.4.3, 1.3.2).
  - **Phone (Home A after the minimalist pass, §2b):** Menu, Book for a family, the next-session card link, "Open Zoom" when inside the window, the short "Needs you" lines, "Open my calendar", then the session rows. The day summary has no link.
  - **Laptop:** Book for a family, the next-session card, "Open my calendar", the session rows, then "Needs you" on the right. Left before right, as it reads.
  - (`home-a-before` keeps the older order with "Open details" and the payment note's link.)
  - To do this, "Needs you" is written twice in the code: a short phone block before the sessions and the laptop block after them. The one not in use is `display:none`, so it is out of the tab order and the accessibility tree; nothing is read twice. The developer can do the same, or render one block in the right place per breakpoint.
  - The next-session card is a `section` with its own heading ("Next session, in 20 minutes"). The card body is one link whose name reads the heading, time, first name, service and mode, then "Open details". Status shows only when not confirmed, as icon plus word.
  - Phone "Needs you" rows are 52 px tall, full width; the count keeps its hidden word ("3 waiting"). The calm empty line is plain text, not a live region.
  - Every "Needs you" row is 44 px or taller (§13.4). The payment note has no link of its own in the chosen version (§2b change 5); its proofs are reached from "Needs you" and the menu (`home-a-before` still has the 44 px link).

## 11. slp-content-check
- **Clinical claims:** none.
  - The only clinical-adjacent text is the staff safety prompt on adult AAC requests: sudden loss of speech, slurred speech, facial droop or arm weakness, so call 911 or go to the nearest emergency room.
  - It is flagged `NEEDS SLP APPROVAL` for the Speech Therapist Advisor and the clinic SLP.
- **Session length is not stated as a fact anywhere.** Times are samples flagged `NEEDS SLP APPROVAL` (§16.30, §16.31, §16.46). The "can't be skipped" list is §5.18's closed list, with no rule added to it.
- **None of these appear:** guarantees, outcomes, credentials, fees, reviews or testimonials.
- **Words used:**
  - Service names from the project brief that stay in Launch 2: "Initial Assessment", "AAC Screening", "Speech Therapy", "Parent Coaching".
  - "Exception" is used instead of "override" in text she sees.
  - "Clinical exception" is explained as "Your decision as the therapist", which fits one therapist and makes no clinical claim.
- **Plain English:** short sentences in the second person ("your calendar", "your free times"), because she is the only reader. No Taglish was needed on staff screens.
- **New wording on 2026-12-08, checked with slp-content-check:**
  - "Next session, in 20 minutes", "Open Zoom shows here at 10:45 AM.", "No more sessions today": PASS (no claims; Zoom link not shown, §7.8).
  - "Nothing is waiting for you. New requests and payment proofs will show up here.": PASS.
  - "2 of today's sessions are waiting for payment. Nothing is cancelled automatically.": PASS, with the `OPEN §16.58` flag kept.
  - Screen 02, "Lost your phone? Use a recovery code. No codes? Contact the project owner for a reset.": PASS, flagged `NEEDS CLINIC APPROVAL` until the clinic owner confirms ADR 0022.
  - Screen 26, "Sign up on our website with this code. Then upload your proof of payment in the portal. We confirm the session once we've checked it.": PASS. No fee amount (§14.5), no promise about timing, matches §5.23 (confirmed only after an approved proof). English only: she says it in her own words on the phone, so a fixed Taglish line was not needed.
