# Therapist calendar: mockup notes (DRAFT)

Date: 2026-12-05. Status: options for the project owner to choose from. Nothing here is approved. All names, dates and counts are made up (SKILL.md §1.3). "Today" in the mockup is Wed 13 Jan 2027, 10:40 AM.

> **Pointer (2026-12-08):** ADR 0019 (`SKILL.md` §5.30): one client per appointment; no Dyad or Play Group in Launch 1/2. This mockup is the chosen option (not approved); its Dyad and Play Group samples stay as drawn (ADR 0019 Decision 3); the build follows ADR 0019. See `design/staff-dashboard/notes.md` §6.2.

Rules this follows: `SKILL.md` §4 (therapist sees own appointments only), §5.23–5.25 and §6.8 (a seat stays pending until its payment proof is approved; each Dyad seat is confirmed on its own), §7.4, §7.7, §7.8 (Zoom), §9.9–9.10 (no cached personal data, generic offline page), §13 (colours, contrast, targets), §14 and §16.49 (no clinical claims or notes), §16.23, §16.54, §16.61; PRD FR-33, FR-34 (FR-35 clinic-wide view is out of scope).

## Files
- `mockup.html`: one self-contained clickable file. No outside requests (no web font; it uses Lexend if installed, else the phone's own font). Day / Week / Month switch, Today button, previous / next arrows. The dashed "Mockup controls" box at the bottom switches month option A / B, shows the Loading / Empty / Didn't load states, and opens sample details. The URL hash keeps the state, e.g. `#v=week&opt=a&d=2027-01-13&st=normal&open=a36`.
- `screens/`: PNGs. Phone 390×844, desktop 1280×800, both viewport captures.

| # | File | Shows |
|---|---|---|
| 01 | `01-month-option-a-phone.png` | Month, option A (dots), phone |
| 02 | `02-month-option-a-desktop.png` | Month, option A (counts + dots), desktop |
| 03 | `03-month-option-b-phone.png` | Month, option B (time chips), phone. Considered, not chosen |
| 04 | `04-month-option-b-desktop.png` | Month, option B, desktop. Considered, not chosen |
| 05 | `05-week-phone.png` | Week as a day-by-day list, phone |
| 06 | `06-week-desktop.png` | Week time grid with time off, waiting for payment, waiting for clinic (Yna, Fri 3 PM), cancelled, Dyad, Play Group. Full page, down to the DRAFT footer |
| 07 | `07-day-phone.png` | Day (today), reached by tapping 13 in month view. Full page, down to the DRAFT footer |
| 08 | `08-day-desktop.png` | Day, desktop |
| 09 | `09-details-dyad-phone.png` | Details: Dyad, one seat confirmed, one waiting for payment |
| 10 | `10-details-dyad-desktop.png` | The same as a side panel |
| 11 | `11-details-waiting-phone.png` | Details: Initial Assessment waiting for payment |
| 12 | `12-details-cancelled-phone.png` | Details: cancelled session |
| 13 | `13-details-play-group-phone.png` | Details: Play Group on Tue 19 Jan, full at "6 of 6 seats" (flagged "sample capacity"), 1 seat waiting for payment, and 1 child on the waitlist, listed apart from the seats |
| 14 | `14-details-time-off-phone.png` | Details: time off block |
| 15 | `15-empty-month-phone.png` | Empty month (February) |
| 16 | `16-legend-and-keyboard-focus-phone.png` | Legend opened, focus ring on a day after arrow keys |
| 17 | `17-loading-phone.png` | Loading skeleton |
| 18 | `18-loading-desktop.png` | Loading skeleton, desktop |
| 19 | `19-didnt-load-phone.png` | Load error with Try again |
| 20 | `20-empty-month-desktop.png` | Empty month, desktop |
| 21 | `21-details-waiting-for-clinic-phone.png` | Details: Speech Therapy seat waiting for the clinic to confirm it (a type with no payment step) |

## Month view: option A or B
Day and Week views are the same for both options. In both, tapping a day opens that day's Day view (FR-34), and cancelled sessions are not counted.

- **A, dots and counts.** Each day shows one dot per session: a filled dot is confirmed, a ring is not confirmed yet (dark-peach ring for waiting for payment, navy ring for waiting for clinic). The difference is the shape, so it doesn't rely on colour. On desktop the cell also says "4 sessions" and "1 not confirmed" with an hourglass icon. Time off is a hatched "Off" band, or the whole cell is hatched for a day off.
- **B, time chips (Google Calendar style).** Each day lists its first sessions as chips ("9 AM Mia"), then "+2 more". Waiting-for-payment chips are peach with a dashed edge and a wallet icon on desktop; waiting-for-clinic chips are pale blue with a dashed navy edge and a clock icon.

**Decision: the owner chose Option A (dots and counts) on 2026-12-05.** Option B (time chips) was considered and not chosen. Its chips are unreadable on a phone (11.5 px text cut to "9 Mi…"), and a month view's job is how busy each day is, not names. The mockup opens in A, and its B toggle is labelled "Option B (not chosen)" for reference only. Reasons for A:
1. **It works on the phone.** At 390 px a day cell is about 50 px wide. B's chips shrink to 11.5 px text cut down to "9 Mi…" (screen 03). That is below our 16 px body text rule (§13.4) and hard to read on a budget phone. A's dots stay readable at any width.
2. **The month view's job is "how busy is each day, and is anything waiting".** A shows both at a glance. Names belong in Day and Week, which are one tap away.
3. **Fewer surprises.** A cell can't overflow, and a busy day doesn't hide sessions behind "+3 more".
4. **Simpler to build and test.** There is no chip truncation or overflow logic.

B looks more like Google Calendar on desktop (screen 04). Screens 03–04 are kept as a record of the option that was considered. The build uses A everywhere. Chips on desktop could come back later only as a new owner decision, for example if therapists ask for names in the month view.

## States and how they look
Every state uses an icon or a word as well as colour (§13.6). No red or green anywhere (§13.5, §13.7).

| State | How it shows |
|---|---|
| Confirmed | Sage tint with a solid deep-sage left bar. In details: check icon + "Confirmed". |
| Waiting for payment (pending seat, booking type has `requires_payment`) | Peach tint (`--status-attention-bg`), dashed dark-peach border, wallet icon, words "Waiting for payment". Group sessions say "1 of 2 waiting for payment". Shown **only** for types with `requires_payment`. In this sample that is Initial Assessment (ADR 0011 default) plus Dyad and Play Group (assumed turned on, as in `design/payment-proof/`). So this doesn't read as a clinic decision (§1.9, §5.23, §16.55), the DRAFT footer says "Which services need payment is a sample setting. The clinic decides it.", and the payment info box in the details carries a "Payment step: sample setting" flag (mockup only, removed in the build). |
| Waiting for clinic (pending seat, type without `requires_payment`) | Pale blue (`--status-info-bg`), dashed navy border, clock icon, words "Waiting for clinic". Details: "Yna's booking is waiting for the clinic to confirm it. Until then the family has no Join button." Sample seats: Yna, Fri 15 Jan 3 PM, and Rina, Thu 21 Jan 11 AM, both Speech Therapy (screen 21, and Yna in screen 06). |
| Play Group capacity | Sample capacity **6**, from the "up to 6" suggestion in `clinical/booking-rules.md` (still `NEEDS SLP APPROVAL`). The 19 Jan class is full (6 seats) so the waitlist makes sense. Details show "6 of 6 seats" with a "sample capacity" flag, and the DRAFT footer repeats it. In the build the number comes from the booking type, never hard-coded. The 12 and 16 Jan classes have 4 children and no waitlist. |
| Waitlisted (Play Group, §6.7) | **Not a seat.** Not counted in "4 children", not drawn as a dot or chip. In details it sits under its own heading "Waitlist (not in this class)" with a dashed outline, muted list icon, "Not a seat in this class" and the word "Waitlisted" (screen 13, Oli). |
| Phone status words (Dyad, groups) | On the phone the Day view and the Week list show the same status word as the details for any session that isn't fully confirmed, e.g. "1 of 2 waiting for payment" under "Jun + Rafa" (screens 05, 07). |
| Cancelled | **Shown in Day and Week, left out of Month.** White with a dashed grey border, name struck through, x icon and the word "Cancelled". Details say "Cancelled. This time is no longer booked." It doesn't say who cancelled or why, and doesn't say the hour is free (§5.3, §5.14, §6.14). The text stays muted navy at 6:1 contrast, not faded with opacity. Why: in Day and Week the therapist should see why an hour she remembers booked is now free. In Month, counting cancelled sessions would make a day look busier than it is. |
| Time off | Hatched grey-blue block with a "no entry" icon and "Time off 1:00–5:00 PM". A full day off hatches the whole month cell. |
| Colour mapping in the build | The mockup's cancelled grey and time-off hatch are drawn with local values. In the build they map to the §13.6 neutral status tokens (`status-info`, `status-attention`, `status-done`), not new colours: cancelled → `status-info` (outline only, x icon + "Cancelled"), time off → `status-info` with the hatch as a pattern on top (no-entry icon + "Time off"). The icon and word keep them apart from "Waiting for clinic", which uses the same token. |
| Dyad | Both names ("Jun + Rafa"), a two-person icon, and in details both seats with their own status. Note: "Each seat is confirmed on its own. The session goes ahead for the confirmed seat. Rafa's family gets no Join button until the clinic approves their payment." (§6.8, §7.4) |
| Play Group | "Play Group", "4 children", face-to-face, Play room. Details list every seat with its own status. No "goes ahead" line, because whether unpaid seats count toward the class minimum is open (§16.61). |
| Today | Date in a deep-sage speech-bubble shape (from the logo), `aria-current="date"`, a faint column tint and a navy "now" line under the sessions. |
| Empty month | Card: "No sessions in February yet. Families can book the times you opened in Availability. New bookings show up here." + "Check your availability". |
| Empty day | "Nothing booked on …" (Sundays say the clinic has no sessions that day in this sample). A day off says "Time off all day". |
| Loading | Spinner + "Loading your calendar…" and a skeleton in the shape of the view (`aria-busy`). |
| Didn't load | Dark-peach banner: "Your calendar didn't load. Check your signal or Wi-Fi, then try again. Nothing was changed." + "Try again". No old data is shown. |
| Offline | Not drawn. A private page goes to the generic `/offline` page (§9.10), and the calendar is never cached on the phone (§9.9). |

## Appointment details (sheet on phone, side panel on desktop)
Shows: service, date and time, Online or Face-to-face (+ room), the child's first name, each seat's status (waitlisted children listed apart), "Session 6 of 24" (made-up number, marked "sample"; which services the program covers is still open, §16.46, and the program length comes from the setting, §5.11, never a hard-coded 24, §15.6. The mockup keeps both in named constants `PROGRAM` and `PROGRAM_LEN` for that reason), the therapist's last three past sessions with that client ("Attended"), and "See full session history".
- **Open Zoom** button for online, not-cancelled, upcoming sessions. The link itself is never printed on screen (§7.8). The mockup shows a message instead of opening anything.
- **Not shown:** fees, notes, diagnoses, family phone or email, payment screenshots (therapists never see proofs, §5.26), other therapists' sessions.

## Wording (English, no clinical claims)
Labels: "Confirmed", "Waiting for payment", "Waiting for clinic", "Waitlisted", "Not a seat in this class", "Cancelled", "Cancelled. This time is no longer booked.", "Time off", "Online", "Face-to-face", "Open Zoom", "Opens your Zoom meeting for this session.", "Families can't book you in this time.", "Your past sessions with Mia", "None yet. This is the first session with you."
This is scheduling text with no clinical statements, so it doesn't need SLP sign-off. slp-content-check: §1–§6 PASS (no claims, credentials or milestones), §7 PASS (Play Group face-to-face only, 1-hour sessions as in `clinical/booking-rules.md` F2), §8 PASS (first names only, made up), §9 nothing clinical to tag. "24 sessions" comes from ADR 0011 and is still `NEEDS SLP APPROVAL` in booking-rules, so it is marked "sample" on screen.

## Accessibility (WCAG 2.2 AA)
- **Keyboard and focus.** Everything is a native `button` or link in reading order. Focus is a 3 px navy outline (`:focus-visible`), drawn inset on month cells. The month grid uses one tab stop: Tab lands on the selected day, and the arrow keys move by day or week (tested: 13 → 14 → 21 Jan). Enter opens the day. Opening a day moves focus to its first session. The details sheet is a modal dialog: focus goes to its title, Tab stays inside it, Esc or Close shuts it, and focus goes back to the session that opened it (tested). There are no single-key shortcuts, which avoids WCAG 2.1.4. Google-style d/w/m keys could be added later with an off switch.
- **Screen readers.** Each day and session has a full spoken label, e.g. "Wednesday 13 January, today. 5 sessions, 2 waiting for payment. Open day." and "2:00–3:00 PM, Jun + Rafa, Dyad session, online, 1 of 2 waiting for payment. Open details." The title is an `aria-live` heading so a change of month or week is announced. Day/Week/Month use `aria-pressed`.
- **Target size (§13.4).** A script checked every button and link at 390 px and 1280 px in every view and in the sheet. Nothing is under 44 × 44 px. Month cells are 50 × 76 px on the phone, list rows 56 px, the smallest session block 54 px tall.
- **Contrast** (brand safe pairs). Navy `#315166` on white 8.4:1, and on the sage, peach and hatched tints 6:1 or more. Muted `#4F6675` on white about 6:1. White on deep sage `#4A6463` 6.4:1. Dark peach `#9A5F22` is used for icons, borders and the small `.flag` text, always on white or the pale peach tint; brand.md allows it as text on white at 5.2:1. Waiting-for-clinic uses navy on `--status-info-bg`, 6:1 or more. The not-confirmed ring vs filled dot also differ in shape.
- **Text size.** Body 16 px. Smaller text: week-grid session text at 13–13.5 px and month labels at 12.5–14.5 px. These are short labels, and each repeats in the spoken label and in the details. Option B's phone chips (11.5 px) were a main reason B was not chosen.
- **Reduced motion.** The spinner and skeleton stop under `prefers-reduced-motion`.
- **Sign-in / paste.** Not on these screens.
- **Still to check on the built version:** axe, 200% zoom and 320 px reflow, TalkBack on Android Chrome, real Tab order with a keyboard (my tests used scripted key events, see below).

## Assumptions
1. Week starts on Sunday (the usual Philippine wall calendar). Hours shown 8 AM–6 PM. Sessions are 1 hour (booking-rules F2).
2. `requires_payment` is on for the Initial Assessment (ADR 0011 default). The Dyad and Play Group "waiting for payment" seats assume the clinic turns payment on for them, the same assumption as `design/payment-proof/`. Speech Therapy is assumed off, so its pending seats show "Waiting for clinic". The calendar reads the flag from the booking type; it never decides it.
3. The mockup shows "Open Zoom" on any upcoming online session. SKILL.md defines a join window for parents (§7.4) but none for staff, so the developer builds no staff window. If one is wanted, it is a new §16 question for the Chief AI, not a choice for the developer.
4. Past sessions show "Attended" only. How a missed session shows waits for the no-show policy (§16.22).
5. The staff menu is the shared app shell (`design/app-shell/notes.md`), the same as the payment-proof mockup and the parent portal on laptop. The therapist has no "Payment proofs" item. On 2026-12-05 the sidebar was aligned to the shared shell (248 px wide instead of 232, 16 px menu text, a left bar on the active item, "Sign out" at the bottom, a skip link). The views and states did not change. Desktop screens 02, 06, 08 and 10 were retaken. Later the same day the owner dropped the "Today" menu item (app-shell O3). The therapist menu is now My calendar, Session history, Availability and time off, Sign out, and 02, 06, 08 and 10 were retaken again.
6. The logo is a simplified mark drawn from brand.md, not the real file.
7. **Where the calendar opens (owner, 2026-12-05).** The built calendar opens on **today's Day view** when reached from the menu, unless the owner later asks otherwise. The mockup opens on Month (option A) with 13 Jan as "today". That is only the mockup's starting state, kept so the chosen month view is the first thing reviewers see.

## Open questions
- **§16.54 Google Calendar sync (owner + clinic).** Not designed, and there is no sync button. If it's wanted later, a feed shows "Appointment" only (no child names) and needs an ADR. A small "Sync with Google Calendar isn't available yet" note could go under the legend, but I left it out so it doesn't promise anything.
- **§16.23 How long past clients stay visible (clinic).** The mockup shows only sessions this therapist delivered and her own upcoming ones. It doesn't decide how far back history goes, or whether she sees a client's sessions with other therapists.
- **§16.61 Play Group.** Do unpaid seats count toward the minimum of 3? The calendar only shows seat statuses.
- **Owner / clinic:** should cancelled sessions be shown in Day and Week (as drawn) or hidden behind a "Show cancelled" switch?
- **Clinic:** time off that overlaps sessions already booked. What happens to those families? Not shown, because it isn't decided.

## What the Full-Stack Developer rebuilds in Next.js
- **Data:** one `/api/v1` call per visible range (`from`, `to`) returning only the signed-in therapist's appointments, seats (first name + seat status: `confirmed` / `pending` / `waitlisted` / `cancelled`, plus `attended` / `no_show` for past sessions), mode, room, service, the booking type's `requires_payment` flag (that flag alone decides "Waiting for payment" vs "Waiting for clinic"), and her time off. The endpoint **never reads payment or payment-proof rows** (§5.26); the calendar doesn't know whether a proof was uploaded. No fees, notes, contact details or Zoom URLs in the list. The Zoom link is fetched only when "Open Zoom" is pressed. API permission case 5 covers access. Session history uses a separate endpoint limited by §16.23.
- **Session count and past sessions.** In the mockup, "Session N of 24" and "Your past sessions with …" match the child by first name across all seats, leaving out waitlisted ones. That is a shortcut for made-up data. The build counts only seats where the child was **seated and attended** (§5.28), by child ID, never by name. Pending, waitlisted, cancelled and no-show seats don't count.
- **No device storage** of any of it (§9.9): memory only, no service-worker caching of these responses, and `/offline` when there's no network (§9.10). Every open shows Loading.
- **Components:** CalendarToolbar (Today, prev/next, title with `aria-live`, view switch with `aria-pressed`); MonthGrid (one tab stop with arrow-key movement, cell labels, option A dots); TimeGrid (week on desktop, day everywhere; positioned session buttons; now line under them); WeekList (phone week); SessionBlock (confirmed / waiting for payment / waiting for clinic / cancelled / time off variants, icon + word; status word shown on the phone when not fully confirmed); DetailsDialog (bottom sheet under 960 px, side panel above; focus trap, Esc, focus return); Legend (fold-out on phone, always open on desktop); EmptyState, LoadingSkeleton, LoadError.
- **URL state:** keep view and date in the URL (`?view=week&date=2027-01-13`) so Back and refresh work. Never put a child's name in the URL.
- **Dates:** Asia/Manila time zone. 12-hour times with AM/PM. Week starts Sunday (confirm).
- **Tokens:** the brand tokens at the top of `mockup.html` (same as `design/payment-proof/`): `--deep-sage`, `--navy`, `--muted`, `--status-done-bg`, `--status-attention-bg`, `--status-info-bg`, `--error-bg`, `--hatch`.
- **Not in scope:** clinic-wide calendar (FR-35), editing availability or time off (FR-33 screen), drag-to-move, Google sync.

## Notes for the Chief AI
- **Loading method.** Earlier rounds loaded the HTML as a blob URL, because no server was running. The last round (L4) used `http://127.0.0.1:8766/mockup.html` with a cache-busting query, and it loaded with no console errors.
- **Full-page screenshots.** 06 and 07 are full-page, so the DRAFT footer (with the sample-setting sentence) shows under the calendar. In 06 the white desktop sidebar ends at 800 px: it is viewport-high by design and the full-page capture stretches the page below it. The other screenshots are viewport-only and don't reach the footer. The dialog screenshots (09, 10, 11, 13) show the "Payment step: sample setting" or "sample capacity" flag instead.
- **Keyboard tests** used scripted key events, not a real keyboard Tab.
- **Focus ring in detail screenshots.** The navy ring on the dialog title (screens 09–14, 21) is real: opening the dialog moves focus to its title. It's left in on purpose.
