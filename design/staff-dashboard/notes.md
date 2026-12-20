# Clinic dashboard for the clinic owner (one therapist): design notes

Status: **Home A and Menu A chosen by the project owner on 2026-12-08 (O1, O2, O3, O5, O6 and O7 decided; O4 settled by ADR 0022, clinic owner to confirm).** Chosen is not approved: the flags below still need the clinic and the SLP, and the developer spec is the next step. Launch 2.
- **Changed on 2026-12-17 (project owner, ADR 0050): staff have no join window.** "Open Zoom" works at any time for a confirmed online session, in the session details and on the next-session card. The card's line "Open Zoom shows here at…" is removed. This wins over every "inside the join window" for staff below, and over the mockup (`home-a`, `home-a~join`), which stays as drawn.
- **Replaced on 2026-12-19: screens 41 to 45 and 53 (Clients, one client, Session history, record, Edit email).** Build from `../clients-history/spec.md` and its mockup. The rows below stay as a record of the 2026-12-08 design.
- **Added on 2026-12-08 (O7 brief): the next four screens, 41–52.** They are Clients, Session history, Availability and time off (with her Zoom link) and Emails that didn't send. See §1 (screens), §2c (options), §3 (O10–O19) and `research-next.md` (research done first, ADR 0021). The menu now links them, and "Emails not sent" joined the menu with its count. The Today row now opens the list. Nothing else in Home A changed.
- **Owner decisions the same day (O10–O19, §3):** Session history A; emails B (ADR 0025); a family leaves the list by itself; Move and Cancel on screen 49; "Edit email" (new screen 53); a per-session Zoom link (new screen 54); holidays as time off. Also the layout fixes from the Chief AI's renders: short menu labels, address and time wrapping, and the sidebar filling the page height (§9 items 14–17).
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
- Emails not sent (count). Added 2026-12-08 with screen 51, so the queue can be reached from every page, not only from Today. The page heading keeps the full name "Emails that didn't send".
- Clients (screen 41, drawn 2026-12-08)
- Session history (screen 43, drawn 2026-12-08)
- Availability (screen 47, drawn 2026-12-08). The page heading keeps "Availability and time off".

Ten items fit the laptop sidebar at 1366×900 and the phone drawer at 390×844. In the Chief AI's renders, "Emails that didn't send" and "Availability and time off" wrapped in the 248 px sidebar. So on 2026-12-08 the menu labels were shortened to "Emails not sent" and "Availability", still at 16 px. The Today row uses the same "Emails not sent", so the name matches in both places.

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
| 14 | Request confirmed (`req-booking-done`, success) | FR-30, FR-32 | §7.4 the family's Join button opens at `join_window_before` (a clinic setting) |
| 14b | Request declined (`req-booking-declined`, success) | FR-30 | History is kept (§12.13) |
| 15 | AAC screening requests (`req-aac`) | FR-29, FR-35 | DM `aac_request.status` |
| 16 | AAC request details (`req-aac-view`) | FR-29 | Opening logs access; adult paths are open (§16.35, §16.45); staff safety prompt `NEEDS SLP APPROVAL`; "Close request" needs a reason from a short list, `NEEDS SLP APPROVAL` (ADR 0023, O6c) |
| 17 | Book from an AAC request (`book~aac`) | FR-29, FR-30 | Prefilled from the request; booking moves the request to `scheduled` |
| 21 | Child link requests (`req-links`) | FR-21, FR-35 | §3.20. Screens 21 to 23 are now in `child-links-spec.md` and `mockup-child-links.html` (ADR 0051) |
| 22 | Confirm or refuse a link (`req-link-view`) | FR-21, FR-40 | Refuse = `refused` (ADR 0023, O6a) with a reason from a list, no free text; the parent sees "Not approved"; proof of guardianship is open (§16.28). The §16.14 placeholder (disabling a parent account) was removed: it only matters with coordinators (ADR 0018, Decision 5) |
| 23 | Possible match, link directly after a check (`req-link-match`) | FR-21 | §3.22, ADR 0051: linked directly, because a request always comes from a parent with an account. New screen, approved as drawn by the project owner on 2026-12-17. The match check (name plus birth date, staff-only) is decided in ADR 0023 (O6b); the parent's answer is the same as no match |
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
| 41 | **Screens 41 to 45 are replaced by `../clients-history/spec.md`.** Clients (`clients`; states `~st=loading`, `~st=empty` for no match, `~st=error`) | FR-35, FR-40 | §4.2, §4.23. Search by the client's or a parent's name only, **no phone search** (DM F10: no read right on phone columns). Each row is one link: name and age, parents, next session, and a status only when it isn't confirmed (§13.6). Active and Inactive tabs (DM `client_status`). A child whose only link is pending is not listed; that child is in Child links (§3.20) |
| 42 | One client (`client`; `~st=loading`, `~st=empty` for a new client with no sessions, `~st=error`) | FR-34, FR-35, FR-40 | Opening writes an access-log row (§10.5). Profile in the heading: preferred name, age, date of birth, active (DM 1.2). **No notes field**; a box says so, flagged OPEN §16.49 (§10.10). Parents with "Show phone number" through `guardian_contact()` (access log); a parent with no account has "Show phone and email" instead, so the address is also behind the logged read (Guardian run 1). For a parent with no account: "Create an invite code" (§3.21). Upcoming sessions; the three most recent sessions with "See all". Program line flagged `NEEDS SLP APPROVAL` (§5.28, §16.46) |
| 43 | Session history, **option A, recommended** (`history`; `~st=loading`, `~st=empty`, `~st=error`, `~st=done` after saving) | FR-34, FR-30b | One page, newest first. "To record" comes first: sessions that ended with no attendance yet. Then the past months. Columns: date, client, service and mode, session number, attendance. **Attendance uses one neutral token** for both "Attended" and "Didn't attend", told apart by icon and word (§1.7, §13.5, §13.6). A past session still waiting for payment can't be recorded: the payment gate covers `attended` and `no_show` (DM 3.11, §5.23). The row says so and that nothing is cancelled automatically (OPEN §16.58). Cancelled sessions are not listed |
| 44 | Record a session, dialog (`history-record`; `~st=error`) | FR-30b | "Did Mia attend?": Attended or Didn't attend. The session number is suggested (the last one plus one) and can be changed (§5.28; numbering `NEEDS SLP APPROVAL`, §16.46, O15). DM 3.6: the therapist may set only `attended` / `no_show` and `session_number`. The change log keeps who recorded it |
| 45 | One client's sessions (`history-client`) | FR-34 | Opened from "See all" on screen 42. A filter chip goes back to every client. §16.23 doesn't limit it: she delivered every session |
| 46 | Session history, **option B, not recommended** (`history-b`) | FR-34 | No history page and no menu item. History is a tab on each client page. "Sessions to record" would need a new Today row (a Home A change). See §2c |
| 47 | Availability and time off (`avail`; `~st=loading`, `~st=empty` for nothing set yet, `~st=error`, `~st=done` after saving the link) | FR-33 | Weekly hours as 7 rows, each opening screen 48 (DM 1.5 `therapist_weekly_hours`). Time off coming up, with Remove (DM 1.5 `therapist_time_off`, delete allowed by DM 4.5). §5.14: families book inside the hours and she can book outside them. **Zoom link shown as host only ("zoom.us")**, with Test link and Change link (§7.1–7.3, §7.8). Opening it is logged as on screen 11. Families get it only through Join, inside the window (§7.4); emails flagged OPEN §16.1 (§7.9). Empty: no Zoom link means no online booking (DM 1.8) |
| 48 | Edit one day's hours, dialog (`avail-day`) | FR-33 | One or more blocks a day, each with From/To and Online / Face-to-face (DM: `allows_online OR allows_face_to_face`). "I don't work on Wednesdays". "Starting" date (`valid_from`). Booked sessions don't move |
| 49 | Add time off, dialog (`avail-off`) | FR-33 | From and until dates, all day or times. Kind from a list (leave, training, holiday, other) with **no free-text reason** (DM 1.5). §6.13 unchanged (O14 decided): time off saves with a warning that lists the booked sessions it covers. Each listed session has **Move** (screen 27) and **Cancel** (screen 28) links; the family's email wording is `NEEDS CLINIC APPROVAL`. Public holidays are time off of the kind "Holiday" (O19) |
| 50 | Change the Zoom link, dialog (`avail-zoom`; `~st=error` not https, `~st=warn` not zoom.us) | FR-33 | **The field starts empty**, so the current link is never printed on screen. §7.2: `https://` and at most 500 characters (`maxlength`, error tied to the field). §16.16: a warning, not a block, when the host isn't zoom.us. §7.15: keep the waiting room and passcode on. §7.11 explained: the change log keeps the site name and a fingerprint only |
| 51 | Emails that didn't send, **chosen: option B** (`emails`; `~st=loading`, `~st=empty`, `~st=error`, `~st=shown` after "Show phone") | FR-35 | O11 decided by the owner: §8.15 as widened by ADR 0025 (Chief AI) and ADR 0023 Decision 5. Family (parent's name and the failed address), **the session's date and time, soonest first**, kind of email, time, reason (Bounced or Blocked as icon plus word, then one plain sentence). **No content, subject, payload or child detail** (§8.8–8.10, §15.7). "Show phone" goes through `guardian_contact()` with an access-log row. On a phone it becomes a "Call" link. No SMS (§1.4), no "Resend", no "Copy" (see §5). One hint per row: ask an account holder to check their address, or check it on the call. A family leaves the list by itself once the address changes or a later email to it gets through (O12, no button). Kept at most 1 year (DM 6.1) as a sample (O13, clinic and counsel) |
| 52 | Emails that didn't send, **option A, not chosen** (`emails-a`), kept as a record | — | The four fields only, newest first. Replaced by 51 (O11). The old id `emails-b` is gone: `emails` now draws that layout |
| 53 | **Replaced by `../clients-history/spec.md`.** Edit the email of a parent with no portal account, dialog (`client-email`; `~st=error` invalid address) | FR-30, FR-40 | O17 decided. "Edit email" on the parent row of screen 42 **only for a parent with no portal account** (office may change `guardian.contact_email`, DM 1.2). A parent with an account sees no link and changes their own email (§3.17). The field starts empty, with its label; the error is tied to the field; a line says the change is saved in the change log with her name |
| 54 | A different Zoom link for one session, dialog (`session-zoom`; `~st=own` when the session already has its own link, `~st=error` not https) | FR-33, FR-40 | O18 decided. Opened from "Use a different link for this session" in the session details (screen 11, `home-a~open=3`). Same as screen 50: host only ("zoom.us"), the field starts empty, `https://` and at most 500 characters (§7.2), waiting room and passcode (§7.15), change log keeps host plus fingerprint (§7.11). "Use your usual link again" removes the override (DM `meeting_link.appointment_id`, §7.6). Says the link is removed if the session changes to face-to-face (§7.12) |

**Shown in the menu but not drawn:** nothing since 2026-12-08. Screens 41–52 replace the old placeholders (the calendar links for Session history and Availability, `#index` for Clients, and the Today placeholder row for emails).

**Out of scope here:** PRD FR-28 (Play Group) and the Dyad rules (ADR 0019). The database and API keep multi-seat support (ADR 0019 Decision 4), but no screen in this folder creates a second seat.

## 2. Options and recommendations

### Choice 1: Home ("Today")
- **A. "Today": her sessions plus "Needs you". Chosen by the owner on 2026-12-08 (O1, O3), with the three changes from `research-comparison.md` §5. Then refined the same day by the minimalist pass (§2b, chosen); where the bullets below differ from §2b, §2b wins. The version described below is kept as `home-a-before`.**
  - **Laptop (unchanged except the payment note):** today's sessions in Morning and Afternoon groups with a "Now, 10:40 AM" line on the left; "Needs you", one row per queue with a count and a help sentence, on the right.
  - **Phone, in this order (O3):**
    1. **Next session**, one short card: "Next session, in 20 minutes", the time and first name large, the service, online or face-to-face, the status as icon plus word, and "Open details".
       - Online: an "Open Zoom" button, at any time once the session is confirmed (changed 2026-12-17, ADR 0050; as drawn, it waited for a join window). The link itself is never shown (§7.8).
       - Face-to-face: the room instead, and no Zoom line.
       - No session left today: the card reads "No more sessions today" with a link to My calendar, and "Needs you" is next.
    2. **Needs you, short:** one line per queue (icon, name, count, arrow), no help sentence. A queue with nothing waiting is hidden. When every queue is empty, one calm line: "Nothing is waiting for you. New requests and payment proofs will show up here." (capture 36b).
    3. **The rest of the day:** the same Morning / Afternoon list as on a laptop. It still lists the next session at its time, so the whole day reads in one place.
    - The summary line under the heading is laptop-only, so the card and "Needs you" both fit on the first phone screen (390×844).
  - **Payment (both sizes):** the old "Your sessions today still waiting for payment" card is gone. It is now one line at the top of the session list: "2 of today's sessions are waiting for payment. Nothing is cancelled automatically." with a "Payment proofs" link and the `OPEN §16.58` flag. The rows already show "Waiting for payment". The line is hidden when no session waits.
  - "Emails that didn't send": on 2026-12-08 the row now opens screen 51 (it was a placeholder until then).
  - Each queue is one tap away. The week and the month stay in "My calendar", so the calendar is not drawn twice.
    - **Changed 2026-12-09:** the owner confirmed a month calendar on the staff home with Option B. See `design/emc-style/spec-option-b.md` F2; that replaces this line.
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
| 4 | **Next-session card:** 3 lines in one link (time and name large, service and mode), chevron as the affordance, Open Zoom below it. "Confirmed" is not shown; any other status shows as icon plus word (§13.6). "Open details" button removed: the card body is the link (≥44 px). The card now shows on the laptop too, at the top of the left column. | Kept. For a confirmed online session the card has a full "Open Zoom" button at any time (changed 2026-12-17, ADR 0050; drawn as `~join`). It is a separate button, not inside the link, so there are no nested controls. The link is never shown (§7.8). |
| 5 | **Payment note shortened** into one quiet summary under "Your sessions": "7 sessions, 2 waiting for payment", with the `OPEN §16.58` flag. Its "Payment proofs" link is gone. | Kept, shorter than the owner's "2 waiting for payment ›": the "Payment proofs" row in "Needs you" is right above it (phone) or beside it (laptop), so a second link said the same thing twice. "Nothing is cancelled automatically" is still in the session details (screen 11) and the Payment proofs pages. |
| 6 | **Menu counts:** kept on both sizes, made quiet (change 3). | Dropped the removal. On a phone the drawer is closed on Home, so nothing shows twice there. On other pages the menu counts are the only cue. Hiding them only on Today would make the menu change from page to page. On the laptop Home the two do show at once; the quiet style keeps that calm. |
| 7 | *Own find.* **Laptop summary line removed** ("7 sessions. 2 waiting for payment, 3 booking requests waiting for you."). | It repeated "Needs you" and the day. |
| 8 | *Own find.* **"Needs you" short on the laptop too** (no help sentence per row), and **plain icons** instead of tinted tiles. | She is the only user and learns the four queue names in a day. Tinted tiles were colour without meaning. |
| 9 | *Own find.* **Confirmed sessions lose their sage left border**; only sessions that are not confirmed keep a dashed coloured border plus icon and word. Morning / Afternoon lose their grey bars and their session counts (the summary has the total). | Colour now means "not the usual". Status is still icon plus word (§13.6), never colour alone. |
| 10 | *Own find, not changed:* the sample time 10:40 AM falls inside Tala's 10:00 face-to-face session, but the card shows only the next one. | Open for the spec (O9 in §3). Left out to keep this pass small. |

Changes 1 and 3 were proposed for Home only; with the owner's choice they now apply to every staff screen (see above). Change 6 stays as drawn: counts remain in the menu, now quiet.

**Rules kept:** targets ≥44 px (card link, Needs-you rows 52 px, buttons 44 px); body text 16 px, secondary lines included (raised from 15 px after Guardian run 1, §13.4); short labels and control text may be smaller (ADR 0024); visible focus (card link has an inset ring); every control has a name (the card link reads "Next session, in 20 minutes, 11:00 AM, Nico, AAC Screening, online. Open details"); no red or green, status as icon plus word; Zoom link never shown; brand tokens only (`#E6EEED` tonal background with `#3B5150` text, about 7.2:1); synthetic data; no fee amounts.

**Focus order = visual order:** phone: Menu, Book for a family, the card link, Open Zoom (confirmed online session), the Needs-you rows, Open my calendar, the session rows. Laptop: menu, Book for a family, the card link, Open my calendar, the session rows, then "Needs you" on the right. The phone and laptop "Needs you" blocks are separate, and the hidden one is `display:none`, as on `home-a`.

**slp-content-check on new wording:** "Today", "Wed 13 January", "Next session, in 20 minutes", "Your sessions", "7 sessions, 2 waiting for payment": PASS (no claims, outcomes, credentials or fees). All other text is reused from `home-a`.

## 2c. Next four screens: options (2026-12-08; decided by the owner the same day: Choice 3 A, Choice 4 B, see §3 O10–O11)
Research first: `research-next.md`. Options are drawn only where there is a real choice. Clients and Availability have one design each; the products agree on their shape (one searchable list; weekly hours as a list of days plus separate time off).

### Choice 3: where Session history lives (O10)
- **A. Its own page, "To record" first. Chosen (owner, 2026-12-08)** (screens 43–45).
  - She records every session herself (§5.28), usually at the end of the day. One page with "To record" at the top lets her record them all in a row, one tap each, without finding each client first (research §2: Cliniko's cross-client report, Practice Better's record from the bookings list).
  - The client page shows the three most recent sessions and links to that client's full list (screen 45). Same rows, so nothing to learn twice.
  - Home A is unchanged.
- **B. Only in each client's page, as a tab. Not chosen** (screen 46, kept as a record).
  - One menu item fewer.
  - But recording means opening each client in turn. Sessions waiting to be recorded have no home, so they would need a "Sessions to record" row in "Needs you" on Today, which changes the chosen Home A.

### Choice 4: what the undelivered-email list shows (O11)
- **A. The four fields in §8.15 as written: family, kind of email, time, reason.** Newest first. **Not chosen**; kept as `emails-a` (screen 52).
- **B. The same, plus the session's date and time, soonest first. Chosen (owner, 2026-12-08; ADR 0025 widens §8.15)**; now `emails` (screen 51).
  - Her goal is to call a family **before a no-show**. With A she must open the calendar to see which family's session comes first. B puts that on the row.
  - The session time is not the email's content and not a child detail. The child's name stays off the row, as in A.
  - §8.15 listed exactly four fields, so the Chief AI writes ADR 0025 and edits §8.15 to add the session's date and time.

### Design choices made without an option (say if you disagree)
- **Clients:** search by name only. Phone search is left out, because phone columns are readable only through `guardian_contact()`, which writes a log row (DM F10). A–Z by first name, the way she says them. Active and Inactive tabs.
- **Attendance words:** "Attended" and "Didn't attend", not "no-show" (§14.11, research §2). Both use the same neutral token.
- **Zoom link:** host only. The change form starts empty and is never pre-filled with the old link.
- **Emails:** "Call" only, no "Copy phone number" (research §4: clipboard history keeps it, against the spirit of §1.6), no "Resend", no "view email".

## 3. Owner questions
- **O1. Decided (project owner, 2026-12-08): Home A**, with the three changes from `research-comparison.md` §5: the short "Needs you" on phones with empty queues hidden and one calm line when all are empty; the payment card turned into a one-line note above the session list; the laptop otherwise unchanged. See §2 Choice 1.
- **O2. Decided (project owner, 2026-12-08): Menu A**, one item per queue with counts. Menu B stays in the mockup only as a marked "not chosen" record (captures 38, 38b).
- **O3. Decided (project owner, 2026-12-08): on phones, her next session comes first** as one short card, then the short "Needs you", then the rest of the day. The code order changed with it (§10).
- **O4. Settled by ADR 0022:** `SKILL.md` §16.69 is decided as a logged server reset by the project owner after an identity check. The clinic owner still has to confirm it. Screen 02 now reads "Lost your phone? Use a recovery code. No codes? Contact the project owner for a reset." and keeps a `NEEDS CLINIC APPROVAL` flag until she confirms. (ADR 0022 merged with PR #15 on 2026-12-08.)
- **O5. Decided (project owner, 2026-12-08): A, keep as is.** A family booked by phone redeems the invite code and uploads the payment proof in the portal themselves. No staff upload, no rule change (§5.18, §5.23 stand). Screen 26 now has a "What to tell the family" line she can read out or send: "Sign up on our website with this code. Then upload your proof of payment in the portal. We confirm the session once we've checked it." No fee amounts (§14.5).
- **O6. Decided (project owner, 2026-12-08, ADR 0023):**
  - **O6a.** A refused link request gets its own `refused` status (not `revoked`). The parent sees "Not approved", never the reason. Screen 22 now says so.
  - **O6b.** A duplicate-child check by name plus birth date, shown only to the clinic owner. Screen 23 was redrawn on 2026-12-17 (ADR 0051). The parent's answer is the same as when there is no match.
  - **O6c.** Closing an AAC request needs a reason from a short list. Screen 16 now has the picker: "The family asked us to close it", "We couldn't reach the family", "Sent twice, the other request is kept", "Other". No free text. Flagged `NEEDS SLP APPROVAL` (ADR 0023). The family sees only that the request was closed.
  - **O6d.** Launch 2 gets a small "Emails that didn't send" screen: family, kind of email, time and reason, never the email's content. It is designed in the next brief, with research under §13.14. Until then the Today row stays a placeholder, now labelled "Screen decided in ADR 0023, designed next."
  - ADR 0023 is written by the Chief AI; `decisions/` and `SKILL.md` are not edited here.
- **O7. Decided (project owner, 2026-12-08): the next staff-dashboard brief** covers Clients; Session history (session number, date and attendance only, no clinical notes, §16.49); Availability and time off (with her default Zoom link, FR-33); and Emails that didn't send (O6d). Research comes first (§13.14). Not started in this pass; the Chief AI briefs it next. Until then these stay menu items that are not drawn.
- **O8.** The clinic owner confirms ADR 0019: one client per appointment, no Dyad or Play Group in Launch 1/2 (`SKILL.md` §16.70). This folder already follows ADR 0019; if she does not confirm, §6 is where the group screens start again.

- **O9. Open, for the developer spec: "Now: <client>, until <time>" during a session.** At the sample time (10:40 AM) she is inside Tala's 10:00–11:00 face-to-face session, but the Home A card shows only the next session (Nico, 11:00). Options: (a) keep the card on the next session only, as drawn; (b) during a session the card reads "Now: Tala, until 11:00 AM" and the next session moves to one line under it; (c) show "Now" only for online sessions, where Open Zoom matters. My suggestion: (b), with no colour change, and status still icon plus word only when not confirmed. Decide in the spec brief.

**From the next four screens (41–54). Asked on 2026-12-08; the owner answered the same day in chat.**
- **O10. Decided (project owner, 2026-12-08): A, Session history is its own page** with "To record" first (screens 43–45). Screen 43 no longer carries an option label. `history-b` (screen 46) stays only as a record, marked "not chosen".
- **O11. Decided (project owner, 2026-12-08): B, the list adds the session's date and time, soonest first.** The Chief AI writes ADR 0025 and edits `SKILL.md` §8.15. `emails` (screen 51) now draws B with a small "ADR 0025, §8.15" flag. The old A layout is `emails-a` (screen 52), marked "not chosen". The id `emails-b` no longer exists.
- **O12. Decided (project owner, 2026-12-08): A, no button.** A family leaves the list by itself once its address changes or a later email to it gets through. The footer line on screens 51–52 says so and no longer carries an OPEN flag for O12. Developer: derive it from `email_delivery_issue` and the outbox; no new column.
- **O13. Not the owner's to decide: goes to the clinic and counsel** (a retention period, §10.11, §16.27). The footer keeps the DM 6.1 placeholder ("at most 1 year"), flagged `NEEDS CLINIC APPROVAL` and `NEEDS COUNSEL REVIEW`. **Clinic + counsel.**
- **O14. Decided (project owner, 2026-12-08): `SKILL.md` §6.13 stays as it is.** Time off saves with a warning that lists the booked sessions it covers. She moves or cancels each one with screens 27 and 28: on screen 49 each listed session now has "Move" and "Cancel" links. The families' move and cancel email wording is `NEEDS CLINIC APPROVAL`. No "cancel them all".
- **O15. Goes to the SLP. Kept as drawn:** screen 44 suggests the next number, which she can change. Flagged `NEEDS SLP APPROVAL` (§5.28, §16.46). **Licensed SLP.**
- **O16. Goes to the clinic. Not drawn.** Who moves a client to Inactive, and when, waits for the clinic. **Clinic.**
- **O17. Decided (project owner, 2026-12-08): yes.** Screen 42 has an "Edit email" link on the parent row **only for a parent with no portal account** (Rey F. in the sample). It opens `client-email` (screen 53): an empty field with its label, a line that the change is saved in the change log, and an error state for an invalid address. A parent with an account sees no link and changes their own email (§3.17).
- **O18. Decided (project owner, 2026-12-08): yes.** The session details (screen 11, `home-a~open=3`) now have "Use a different link for this session". It opens `session-zoom` (screen 54), which works like screen 50: host only, an empty form, and "Use your usual link again" to go back to the default. §9 item 2b (when "Open Zoom" shows for staff) is decided: at any time (ADR 0050).
- **O19. Decided (project owner, 2026-12-08): use time off for now.** Public holidays are time off of the kind "Holiday" (screen 47 says so). There is no clinic-closed list in Launch 2. `clinic_closure` comes back with a second therapist, when a closure affects more than one calendar (paid multi-therapist feature, ADR 0018).
- O7 is done: the four screens are drawn (§1 screens 41–54).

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
- **Screens 41–52 (2026-12-08):**
  - `NEEDS SLP APPROVAL`: the program length (24) and how sessions are numbered, on screens 42–46 (§5.28, §16.46, O15).
  - `NEEDS CLINIC APPROVAL`: the move and cancel email wording for sessions under time off (screen 49, O14); how long a failed email stays listed, "sample: at most 1 year" (DM 6.1) (screens 51–52, O13, also `NEEDS COUNSEL REVIEW`).
  - Open items drawn as flagged placeholders: §16.49 no notes (screen 42), §16.58 nothing cancelled automatically (unpaid row on screen 43), §16.1 Zoom link in emails (screen 47).
  - Cited, not open: "session time: ADR 0025, §8.15" on screen 51.
  - Samples, not rules: her weekly hours, the time-off dates, the session numbers and every name, address and phone number (`+63 900 000 01xx`, `@example.invalid`).

## 5. Privacy and access as drawn
- **Zoom (§7):**
  - The details panel shows only "Your usual link (zoom.us)", never the URL.
  - "Open Zoom" opens it and says the opening is recorded in the access log.
  - A Zoom link never appears in lists, emails or decline notices.
- **Payment proofs (§5.26):**
  - The dashboard shows only a session's payment status and a link to the Payment proofs review.
  - No image, file name or reference number appears on any dashboard screen.
- **Phone numbers:** hidden behind "Show phone number", which writes an access-log row (DM `guardian_contact()`). Emails show as `@example.invalid`. A no-account parent's email on screen 42 is behind "Show phone and email" too (Guardian run 1).
- **One family per session (§5.30):** move and cancel emails go to that one family only (§8.12).
- **Link requests (§3.20):**
  - The header says parents see nothing about the child until the link is confirmed.
  - Refusal reasons come from a list with no free text, so custody details stay out of the system.
- **No clinical notes** anywhere (§16.49). The AAC request shows only what the family typed into the form fields.
- **Screens 41–52 (2026-12-08):**
  - **Zoom (§7):**
    - Screen 47 shows only "zoom.us" and the date it was saved.
    - Test link opens it in a new tab and is logged, as on screen 11.
    - The change form (50) starts empty. The full link is never printed in a list, banner, title or heading (§7.8).
  - **Emails (§8.15):**
    - Rows show the parent's name and the failed address, the kind of email, the time and the reason. Never what the email said, its subject, its payload or the child (§8.8–8.10, §15.7).
    - Option B adds only the session's date and time (O11).
  - **Phone numbers:** only behind "Show phone number" / "Show phone" (DM `guardian_contact()`, access-log row), as on the older screens. "Call" uses a `tel:` link. There is no "Copy": the clipboard can keep the number after she is done (spirit of §1.6).
  - **Client record:**
    - Opening it writes an access-log row (§10.5).
    - The page holds name, preferred name, date of birth, status, parents and sessions only (DM 1.2). No diagnosis, school, gender, notes or reports (§10.10, §16.49).
    - Search reads names only, never phone numbers.
  - **Time off:** a kind from a fixed list, no free text (DM 1.5), so leave reasons that may be health details never enter the system.
  - **Session history:** she sees every session because she delivered every one (§16.23 is about other therapists).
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

**Screens 41–54 (2026-12-08): captured by the Chief AI** with its Playwright script (`mockup.html?capture#<id>`), at 390×844 (`-phone.png`) and 1366×900 (`-laptop.png`, full page), because the shared browser was held by another session. No page or console errors.

| Id | File name (add `-phone.png` and `-laptop.png`) |
|---|---|
| `clients` | `41-clients` |
| `clients~st=empty` | `41b-clients-no-match` |
| `clients~st=loading` | `41c-clients-loading` |
| `clients~st=error` | `41d-clients-error` |
| `client` | `42-client` |
| `client~st=empty` | `42b-client-no-sessions-yet` |
| `client~st=loading` | `42c-client-loading` |
| `client~st=error` | `42d-client-error` |
| `history` | `43-history-option-a` |
| `history~st=done` | `43b-history-saved` |
| `history~st=empty` | `43c-history-empty` |
| `history~st=loading` | `43d-history-loading` |
| `history~st=error` | `43e-history-error` |
| `history-record` | `44-record-session` |
| `history-record~st=error` | `44b-record-session-not-saved` |
| `history-client` | `45-history-one-client` |
| `history-b` | `46-history-option-b-not-chosen` |
| `avail` | `47-availability` |
| `avail~st=empty` | `47b-availability-nothing-set` |
| `avail~st=done` | `47c-availability-link-saved` |
| `avail~st=loading` | `47d-availability-loading` |
| `avail~st=error` | `47e-availability-error` |
| `avail-day` | `48-edit-day-hours` |
| `avail-off` | `49-add-time-off` |
| `avail-zoom` | `50-change-zoom-link` |
| `avail-zoom~st=error` | `50b-zoom-link-not-https` |
| `avail-zoom~st=warn` | `50c-zoom-link-not-zoom` |
| `emails` | `51-emails` (chosen B layout; replaces the old `51-emails-option-a` files, which can be deleted) |
| `emails~st=shown` | `51b-emails-phone-shown` |
| `emails~st=empty` | `51c-emails-empty` |
| `emails~st=loading` | `51d-emails-loading` |
| `emails~st=error` | `51e-emails-error` |
| `emails-a` | `52-emails-option-a-not-chosen` (replaces the old `52-emails-option-b` and `52b-emails-option-b-phone-shown` files, which can be deleted) |
| `client-email` | `53-edit-family-email` |
| `client-email~st=error` | `53b-edit-family-email-invalid` |
| `session-zoom` | `54-session-zoom-link` |
| `session-zoom~st=own` | `54b-session-zoom-link-own` |
| `session-zoom~st=error` | `54c-session-zoom-link-not-https` |
| `home-a~open=3` | `11-appointment-details` (recapture: it has the new "Use a different link for this session" link) |

**Recapture after the owner's decisions and the layout fixes (2026-12-08, second pass):**
- **Every laptop capture with the sidebar.** The menu labels changed ("Emails not sent", "Availability") and the sidebar background now fills the page height.
- **Phone:** 04 (`home-a`), because the Today row now reads "Emails not sent"; 39 (`home-a~drawer`); 11 (`home-a~open=3`).
- **Changed content:** 41–47, 49, 51, 52 (time and address wrapping, the Move and Cancel links on 49, the holiday line on 47, the not-chosen labels on 46 and 52).

Phone captures of the older screens are unchanged (the drawer is closed), except 04. 36b (`home-a-empty`) shows no counts, so it doesn't change.

Eye checks, done by the Chief AI on 2026-12-08: no menu label wraps; the screen 51 table fits at 1366 px with each address on one line; times stay on one line; the sidebar fills the page height; no control runs past the right edge on a phone (scripted check over every id). One fix came out of it: screen 49's date fields ran off a phone screen and its Cancel links wrapped (CSS fixed). The original checklist:
- that no menu label wraps now;
- that the six-column table on screen 51 fits at 1366 px, with each address on one line;
- that "2:00 PM" stays on one line;
- that the sidebar is white down to the footer on the full-page captures of 42 and 46;
- that dialogs 48–50, 53 and 54 scroll on a phone;
- that no page error shows in the console.

Some file names are older than the reworks but still accurate enough: `05-home-b-schedule-first` (now "your day first"), `11-appointment-details` (now opened from Today), and `27-move-appointment` / `28-cancel-appointment` (they move or cancel one session).

## 8. Suggested changes to earlier designs (pointers added, mockups not edited)
1. `design/app-shell/`: ADR 0018 replaces the coordinator menu and the grouped admin-therapist menu with the one flat menu in §1. Add the staff phone drawer (capture 39). A pointer line is in `design/app-shell/notes.md`.
2. `design/therapist-calendar/`: it becomes her "My calendar" as is. Its Dyad and Play Group samples stay as drawn (ADR 0019 Decision 3); the build follows ADR 0019. Its menu items "Session history" and "Availability and time off" are still not built, the same as here. A pointer line is in its notes.
3. `design/payment-proof/`: the Payment proofs list is reached from the menu, from "Needs you" and from the one-line payment note above her sessions on Today (it replaced the "Your sessions today still waiting for payment" card on 2026-12-08). The card connects to payment-proof O8 (an unpaid session at start time, §16.58). Its Dyad and Play Group samples stay as drawn (ADR 0019 Decision 3). A pointer line is in its notes.

## 9. Things in `SKILL.md` or earlier designs that look inconsistent or missing
1. **§3.16 vs one admin.** A lost staff phone is reset "by another admin", and there is none. §16.69 is now decided by ADR 0022 (a server reset by the project owner after an identity check); the clinic owner still confirms it (O4).
2. **A phone-only family can't complete payment** without first creating an account. The owner kept this as intended on 2026-12-08 (O5); screen 26 tells her what to say to the family.
2b. **"Open Zoom" in the details panel (capture 11) and on the next-session card: decided (project owner, 2026-12-17, ADR 0050, `SKILL.md` §7.7).** Both show it at any time for a confirmed online session. Staff have no join window. The card's button comes when Today gets real sessions (Increment 6).
3. **No "refused" link status**: decided, `refused` is added (ADR 0023, O6a). `db/data-model.md` follows in the developer's change.
4. **The duplicate-child check** that §3.22 implies: decided, name plus birth date, staff-only (ADR 0023, O6b).
5. **`aac_request` "declined" has no reason column**: decided, a short reason list (ADR 0023, O6c; the labels need the SLP).
6. **The therapist-calendar and payment-proof mockups (chosen options, not approved) still show Dyad and Play Group samples.** That is by design (ADR 0019 Decision 3), but a developer reading them alone could build a second seat. The pointer lines in their notes cover this.
7. **`clinical/booking-rules.md` §3–§4** (Dyad, Play Group) are not yet marked "not in Launch 1/2". ADR 0019 leaves that to the Speech Therapist Advisor at the next clinical-file change.
8. **Mockup-only simplification:** the menu counts do not change after a confirm or decline (for example, Booking requests stays at 3 on capture 14b). The real app updates them.
9. **Research-first rule (resolved).** When this pass was drawn, the branch did not yet have `SKILL.md` §13.14 (ADR 0021). It has it since PR #14 merged into `main` on 2026-12-08, and this pass followed it anyway (`research-next.md`).
10. **The Today email row changed from 1 to 3** so it matches the sample list on screen 51 (three families). Only the count, the help sentence, the link and (second pass) the label changed; the layout is the chosen Home A.
11. **Unpaid sessions can't be recorded.** The payment gate (DM 3.11) covers `attended` and `no_show`, so a past session still waiting for payment can be neither recorded nor marked "didn't attend". With nothing cancelled automatically (§16.58), those sessions pile up in "To record" until she approves a proof or cancels. Screen 43 says so. This is fine as long as §16.58 stays open, and worth a look when it is decided.
12. **Brevo reasons are mapped to plain words by inference.** DM `email_issue` has `soft_bounce`, `hard_bounce`, `blocked` and `invalid`. Screens 51–52 show:
    - Bounced, with one of: "This address doesn't exist." (hard), "This isn't a valid email address." (invalid), "The mailbox didn't take it … We tried for 24 hours." (soft, after the §8.6 retries);
    - Blocked: "Our email service won't send to this address any more …".

    What Brevo's `blocked` means is not confirmed by its docs (research §4). The developer checks a real webhook payload.
13. **The undelivered list needs the outbox join** in ADR 0023's follow-up: family, kind and time come from the failed `lfh.notification` rows for the flagged address, never `payload`. Option B also needs the row's `appointment_id` to show the session time. Kind labels proposed:
    - `reminder` → "Reminder";
    - `booking_received` → "Booking received";
    - `booking_confirmed` / `seat_confirmed` → "Booking confirmed";
    - `appointment_rescheduled` → "Time changed";
    - `appointment_cancelled` → "Session cancelled";
    - `link_confirmed` → "Child link confirmed";
    - the new "not approved" kind (ADR 0051) → "Child link, not approved";
    - `screening_update` → "AAC request update";
    - the code kinds → "Sign-in code";
    - `change_email_*` → "Email change".
14. **Fix 1, menu labels wrapped** in the 248 px laptop sidebar. The menu now says "Emails not sent" and "Availability", still 16 px. The Today row label changed to "Emails not sent" to match. The page headings keep "Emails that didn't send" and "Availability and time off".
15. **Fix 2, addresses broke mid-word** ("ben.a@example.inval / id") on screen 52, now 51.
    - The old `overflow-wrap:anywhere` is gone.
    - Addresses get a `<wbr>` after "@" and after each ".", so they can only break there (class `.addr`, `addr()` in the script).
    - The family column on the emails table is wider (`1.7fr`, action column 210 px).
16. **Fix 3, times split** ("2:00 / PM") on 42, 45, 46 and 52. Every time in the new screens now sits in `<span class="nw">` (`white-space:nowrap`). In the script, `nwT()` wraps them in the session rows, client rows, upcoming sessions, email rows and the screen 49 list.
17. **Fix 4, the sidebar background stopped at 900 px** on full-page captures. The sticky `.s-side` is `100vh` tall. Its grid cell, `.side-slot`, now carries the white background and the right border on laptops, so the column fills the page height. The sidebar itself still stays in place on scroll.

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
  - **Phone (Home A after the minimalist pass, §2b):** Menu, Book for a family, the next-session card link, "Open Zoom" for a confirmed online session, the short "Needs you" lines, "Open my calendar", then the session rows. The day summary has no link.
  - **Laptop:** Book for a family, the next-session card, "Open my calendar", the session rows, then "Needs you" on the right. Left before right, as it reads.
  - (`home-a-before` keeps the older order with "Open details" and the payment note's link.)
  - To do this, "Needs you" is written twice in the code: a short phone block before the sessions and the laptop block after them. The one not in use is `display:none`, so it is out of the tab order and the accessibility tree; nothing is read twice. The developer can do the same, or render one block in the right place per breakpoint.
  - The next-session card is a `section` with its own heading ("Next session, in 20 minutes"). The card body is one link whose name reads the heading, time, first name, service and mode, then "Open details". Status shows only when not confirmed, as icon plus word.
  - Phone "Needs you" rows are 52 px tall, full width; the count keeps its hidden word ("3 waiting"). The calm empty line is plain text, not a live region.
  - Every "Needs you" row is 44 px or taller (§13.4). The payment note has no link of its own in the chosen version (§2b change 5); its proofs are reached from "Needs you" and the menu (`home-a-before` still has the 44 px link).
- **Screens 41–52 (2026-12-08), as built in the mockup. Not checked in a browser (see §7).**
  - **Targets:**
    - list rows that are one link: 64 px;
    - buttons, links, tabs and the filter chip: 44 px;
    - radio and checkbox rows: 56 px, chips 48 px;
    - fields and time pickers: 52 px.
  - **Text:** sentences and secondary lines are 16 px (scoped `.ns` rules, ADR 0024). Status tags, flags and the laptop table heads are smaller labels.
  - **Status:** icon plus word everywhere ("Attended", "Didn't attend", "To record", "Waiting for payment", "Bounced", "Blocked"). There is no red or green; attendance uses one neutral token for both values (§13.5, §13.6).
  - **Focus order is the visual order** (no CSS reordering):
    - Clients: search, Active/Inactive tabs, then the rows. Each row is one link.
    - Client page: Book a session, then Upcoming sessions (Details, Open my calendar), then Parents (Show phone, Create an invite code), then Recent sessions (See all). On a laptop Upcoming is left of Parents, which matches the code order.
    - Session history: search, the "To record" rows (each with Record), then the month lists, then "Show older sessions".
    - Availability: the seven day rows, Add time off, Remove buttons, then on a laptop the Zoom panel on the right (Test link, Change link). On a phone the Zoom panel comes last, the same order.
    - Emails: each row reads family, (session in B), kind, time, reason, then Show phone or Call, then the hint.
  - **Dialogs (44, 48, 49, 50, 53, 54)** reuse the existing pattern: the page behind is inert, the dialog takes focus, and Close is a 44 px button.
  - **Forms:**
    - every field has a visible label;
    - the Zoom error is tied to its field (`aria-describedby` lists only the hint, error or warning that is visible, and `aria-invalid` is set);
    - the link field turns off autocorrect and capitals (`type="url"`, `spellcheck=false`, `autocapitalize=off`) and keeps paste;
    - the session number uses `inputmode="numeric"`.
  - **Searches** are `role="search"` forms with a label. The result count is a `role="status"` line ("13 active clients", "No client matches …").
  - **Loading** shows words plus a skeleton, never a spinner on its own. **Errors** say "Nothing was changed" with Try again.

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
  - "Next session, in 20 minutes", "No more sessions today": PASS (no claims; Zoom link not shown, §7.8). The line about when Open Zoom shows was removed on 2026-12-17 (ADR 0050).
  - "Nothing is waiting for you. New requests and payment proofs will show up here.": PASS.
  - "2 of today's sessions are waiting for payment. Nothing is cancelled automatically.": PASS, with the `OPEN §16.58` flag kept.
  - Screen 02, "Lost your phone? Use a recovery code. No codes? Contact the project owner for a reset.": PASS, flagged `NEEDS CLINIC APPROVAL` until the clinic owner confirms ADR 0022.
  - **Screens 41–52 (2026-12-08), slp-content-check run on the new wording:**
    - §1 Claims and outcomes: PASS. No guarantees, timelines, success rates, counts of missed sessions or reviews. The client page doesn't add up attended against missed.
    - §2 Credentials: PASS. No titles or PRC numbers. She is "you" on her own screens.
    - §3 Respectful language: PASS. "Didn't attend" instead of "no-show". "Did Mia attend?" asks a fact and doesn't blame. No label on a child.
    - §4–§6 Milestones, red flags, languages: not applicable. No milestone, screening or health wording.
    - §7 Services and booking: PASS. Service names are from the brief (Speech Therapy, Initial Assessment, Parent Coaching). There's no Dyad or Play Group. Session length isn't stated: the weekly hours are blocks of her time, not session lengths. **ASK SLP:** "session 5 recorded, of a 24-session program" and the suggested number on screen 44 are tagged `NEEDS SLP APPROVAL` (§5.28, §16.46).
    - §8 Privacy in wording: PASS. Time off has no reason box. The client page says no notes are kept (OPEN §16.49). The email list says what it never shows.
    - §9 Approval: every flag above stays in the mockup until the clinic or the SLP signs it off.
    - Plain English, second person, no Taglish (she is the only reader, as on the other staff screens).
  - Screen 26, "Sign up on our website with this code. Then upload your proof of payment in the portal. We confirm the session once we've checked it.": PASS. No fee amount (§14.5), no promise about timing, matches §5.23 (confirmed only after an approved proof). English only: she says it in her own words on the phone, so a fixed Taglish line was not needed.

**Guardian run 1 on the second pass (2026-12-08), applied by the Chief AI:** Rey F.'s email is no longer shown on screen 42; it sits behind "Show phone and email" (access-logged), and the Edit email dialog says opening it is logged, because staff read contact details only through `lfh.guardian_contact()` (DM F10, §10.5). The email-list retention sample now matches DM 6.1. The screen 11 Zoom line is 16 px.
