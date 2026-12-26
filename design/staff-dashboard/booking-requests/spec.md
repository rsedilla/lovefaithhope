# Booking requests (staff): spec for Option B

**Date:** 2026-12-23. **Status:** the design is decided: the owner picked Option B on 2026-12-23 (ADR 0056 Amendment 1). The wording is not approved: every text waits for the clinic. **Decision:** ADR 0056 and its Amendment 1.
**Mockup:** `mockup.html` (use the "Screen and state" list). **Research:** `research-comparison.md`.
Rules are cited as `SKILL.md §n`, never copied. Every text below is `NEEDS CLINIC APPROVAL`. `{child}` and `{parent}` are first names; `{child short}` and `{parent short}` are the short names staff pages already use.

## 1. Pages

| Page | What it is |
|---|---|
| **List** | "Booking requests", a staff page in the staff shell. Menu item 2 (order in `options.md` §2). Replaces the "soon" placeholder the menu item points to today. |
| **Can't confirm** | A page of its own for one booking, opened from a row. The booking's ID goes in the query string (`SKILL.md` §2.4). |

Paths follow the other staff pages; the developer names them. Both pages are for office accounts only (coordinator or admin). Staff land on My calendar after sign-in (ADR 0056); this page is reached from the menu.

**Same change, elsewhere (ADR 0056):** every built "Back to Today" link becomes **"Back to my calendar"** and goes to My calendar; the staff logo goes there too; the "Today" menu item is removed.

## 2. The list

### 2.1 What is listed

Every seat waiting for the clinic that needs no payment, on an appointment that is not cancelled (`options.md` §1, assumptions 1 and 2). A seat that needs payment is never listed and never confirmed here (`SKILL.md` §5.23–5.25).

- **Order:** soonest start first.
- **Two groups:** bookings whose session has not ended, then "Time has passed" for those whose session has ended. The server's clock decides, not the phone's.
- The second group and its heading are drawn only when it has a row.
- The list loads again when the window gets focus back, as Payment proofs does.

### 2.2 Layout

- **Phone:** one card per booking, full width. Inside, top to bottom: time, child and parent, service, actions.
- **Desktop (900px and up):** each card is one line of four columns: time, people, service, actions. The list is at most 1040px wide.
- Lists are real lists (`ul` / `li`). "Time has passed" is an `h2`.

### 2.3 Texts

| ID | Where | Text |
|---|---|---|
| BQ-01 | Menu item | Booking requests |
| BQ-02 | Menu count, read aloud | {n} waiting |
| BQ-03 | Page title (`h1`) and browser title | Booking requests |
| BQ-04 | Under the title | Bookings that wait for your answer. Soonest session first. |
| BQ-05 | Row, time (largest) | {Today / Tomorrow / Fri 15 Jan}, {2:00} to {3:00 PM} |
| BQ-06 | Row, under the time | Today's row: the full date ("Wed 13 Jan 2027"). Other rows: "Tomorrow", "In {n} days". Passed rows: "Yesterday", "{n} days ago". |
| BQ-07 | Row, people | **{child short}** / Parent: {parent short} |
| BQ-08 | Row, service | {service}, online (camera icon) or {service}, face-to-face (pin icon) |
| BQ-09 | Row, booked | Booked {Mon 11 Jan} or Booked today, {8:12 AM} |
| BQ-10 | Row button (main) | Confirm |
| BQ-11 | BQ-10, name for screen readers | Confirm {child}'s booking, {day, start time} |
| BQ-12 | Row link | Can't confirm |
| BQ-13 | BQ-12, name for screen readers | Can't confirm {child}'s booking |
| BQ-14 | Second group heading | Time has passed |
| BQ-15 | Under BQ-14 | Replaced by BQ-74 (section 2.5). The old text promised a cancellation email the family may not get. |
| BQ-16 | Passed row button (outline) | Record it. Screen readers: Record {child}'s session in Session history |
| BQ-17 | Passed row link | Cancel it. Screen readers: Cancel {child}'s session |
| BQ-18 | Note under the list (info icon) | Bookings that need payment aren't listed here. They are confirmed when you approve the payment proof. |
| BQ-19 | Link under BQ-18 | Open Payment proofs |

BQ-74 and BQ-18 depend on `SKILL.md` §5.33 and §5.23–5.25 staying as they are, and on §16.24 (open for the clinic).

BQ-16 opens Session history at that session, where recording attendance confirms it (`SKILL.md` §5.33). BQ-17 opens the calendar's built Cancel for that session. **Developer to check:** that both built pages accept a session that has ended and was never confirmed. If one does not, say so before building; the design then needs a different second action.

### 2.4 List states

| ID | State | What shows |
|---|---|---|
| BQ-20 | Loading | Title and BQ-04, then two grey placeholder cards. Screen readers hear "Loading the bookings." |
| BQ-21 | Empty | Box, check icon. **No bookings waiting** / When a family books in the portal, the booking shows here until you answer. / Link: Back to my calendar. BQ-18 and BQ-19 stay below. No count in the menu. |
| BQ-22 | Did not load | Box, alert icon. **The list didn't load** / Nothing was changed. Check the connection, then try again. / Button: Try again |
| BQ-23 | Not for this account (403) | The built "You can't do this" card. Line: Booking requests are answered by the clinic office: the coordinator or the clinic admin. / Button: Back to my calendar |
| BQ-24 | Signed out (401) | The usual staff sign-in, returning to this page afterwards. No new text. |

### 2.5 Added 2026-12-23: the "Time has passed" note, and a contact whose link has ended

All `NEEDS CLINIC APPROVAL`.

| ID | Where | Text |
|---|---|---|
| BQ-74 | Under BQ-14. Replaces BQ-15 | Nobody answered this one before its session time. If the session happened, record it: that confirms it, and no email goes out. If it didn't, cancel it: the Cancel page says whether the family is emailed. ("this one" becomes "these" for two or more.) |
| BQ-75 | Row of a booking whose contact's link to the client has ended: a note where Confirm would be (info icon) | {parent short}'s link to {child short} has ended, so this booking can't be confirmed. |

**A contact whose link to the client has ended** (`SKILL.md` §8.25): the booking can't be confirmed with that person.

- The row shows **no Confirm button**. It shows BQ-75 and the "Can't confirm" link (BQ-12, BQ-13).
- The note is text with an icon, not a greyed-out button, so nothing on the row looks pressable and broken.
- A Confirm that is refused for this reason (the link ended after the list loaded) shows BQ-76 (section 3).
- The Can't confirm page for such a booking is BQ-77 (section 4).
- A row under "Time has passed" is unchanged: Record it and Cancel it stay.

## 3. Confirming (one tap)

Pressing Confirm sends the answer at once. There is no confirm page (`options.md` §6). The row changes in place.

| ID | State | What shows |
|---|---|---|
| BQ-30 | Confirming | The button reads "Confirming…" with a spinner, and does nothing if pressed again. The row's link stays. Screen readers hear "Confirming." |
| BQ-31 | Confirmed, an email was queued | The row is replaced by a box, check icon. **{child}'s booking is confirmed** / An email with the session details is on its way to {parent}. / Link: Open that day in my calendar |
| BQ-32 | Confirmed, no email was queued | Same box. Second line instead: No email goes out for this one. Please tell the family yourself. |
| BQ-33 | Not sure (no answer came back) | Box above the row, no-connection icon. **We couldn't tell if {child}'s booking was confirmed** / Check the connection, then try again. It won't be confirmed twice, and {parent} won't get two emails. / The button reads "Try confirming again". |
| BQ-34 | The family moved it meanwhile | Box above the row, info icon. **{parent} moved this booking** / It is now {day, time range}. Nothing was confirmed. Check the new time, then confirm. / The row shows the new time; the button is Confirm again. |
| BQ-35 | Cancelled meanwhile | The row is replaced by a box, info icon. **{child}'s booking was cancelled** / It was cancelled before you answered, so there is nothing to confirm. Nothing was changed just now. |
| BQ-36 | Already confirmed (another tab, or recorded) | The row is replaced by a box, check icon. **{child}'s booking is already confirmed** / Nothing was changed just now. / Link: Open that day in my calendar |
| BQ-37 | It waits for payment after all | Box above the row, info icon. **This booking needs payment first** / It is confirmed when you approve the payment proof. Nothing was changed. / Link: Open Payment proofs. The row leaves the list on the next load. |
| BQ-38 | The session is over | Box, info icon. **This session's time has passed** / Nothing was confirmed. Record it or cancel it below. The list loads again, and the booking shows under "Time has passed". |
| BQ-39 | Still working (the first try has not finished) | Box above the row, clock icon. **Still working on it** / Wait a moment, then press Confirm again. It won't be confirmed twice. |
| BQ-40 | Any other refusal | Box above the row, alert icon. **We couldn't confirm this booking** / Nothing was changed. Try again, or open it in your calendar. |
| BQ-76 | The contact's link to the client has ended (added 2026-12-23) | Box above the row, info icon. **This booking can't be confirmed** / {Parent}'s link to {child} has ended, so the booking can't be confirmed with them. Decline it. If the session should still happen, book it again with a contact who is linked to {child}. / The row loses its Confirm button and shows BQ-75 and the "Can't confirm" link. |

Rules:

- BQ-31, BQ-32, BQ-35 and BQ-36 stay until the page is left or loaded again; they live in memory only, never in the address or on the device.
- BQ-32 is shown whenever the API reports that nobody was emailed (for example the contact has no email address). The screen never claims an email it was not told about. A contact whose link to the child has ended is a different case: the confirm is refused (BQ-76).
- BQ-76 stays until the page is left or loaded again. The menu count does not change: the booking still waits for an answer.
- The menu count drops by one after BQ-31, BQ-32, BQ-35 and BQ-36.
- "Try confirming again" reuses the same Idempotency-Key as the first try (`SKILL.md` §11.5). A new key is made only for a new answer, for example after BQ-34.

## 4. The "Can't confirm" page

Opened by BQ-12. It loads the booking fresh.

| ID | Where | Text |
|---|---|---|
| BQ-50 | Back link, top | All booking requests |
| BQ-51 | Title (`h1`) and browser title | Can't confirm {child}'s booking? |
| BQ-52 | Under the title | {service}, {mode}. {day, time range}. Parent: {parent short} |
| BQ-53 | Card heading (`h2`) | What declining does |
| BQ-54 | Card, numbered list | 1. The booking is cancelled, and the time is free again. 2. {parent} gets an email that the clinic could not confirm this booking. It doesn't say why. 3. {parent} can book another time in the portal. |
| BQ-55 | Box, calendar icon | **Would another time work?** / Moving keeps the booking and emails {parent} the new time. It still waits for your answer after the move. |
| BQ-56 | Main button | Decline this booking |
| BQ-57 | Second button (outline) | Move to another time (the built Move page for this session) |
| BQ-58 | Link | Keep it waiting (back to the list; nothing changes) |

When the API reports that nobody will be emailed and the contact is still linked to the client, item 2 of BQ-54 reads instead (link ended: BQ-78): "No email goes out for this one. Please tell the family yourself." The developer must confirm that this is knowable before the answer is sent; if not, the line stays general ("The family is emailed that the clinic could not confirm this booking. It doesn't say why.") and BQ-63 carries the truth.

**Added 2026-12-23.** All `NEEDS CLINIC APPROVAL`.

| ID | Where | Text or rule |
|---|---|---|
| BQ-72 | The BQ-55 box, when the API reports that the contact will not be emailed. Same heading, "Would another time work?" | Moving keeps the booking. Nobody is emailed about the new time. It still waits for your answer after the move. |
| BQ-73 | BQ-54, item 3 ("{parent} can book another time in the portal.") | Shown only when the contact is linked to the client **and** has an account. Otherwise the list has two items. No new text. |
| BQ-77 | The page for a booking whose contact's link to the client has ended | It offers **Decline this booking** (BQ-56) and **Keep it waiting** (BQ-58) only. No Move: BQ-55, BQ-72 and BQ-57 are not shown. Item 2 of BQ-54 is BQ-78, and item 3 is not shown (BQ-73). Above the card, a box, info icon, with BQ-76's heading and body. |
| BQ-78 | BQ-54, item 2, on the BQ-77 page, and the last part of BQ-63: the contact's link to the client has ended, with or without an email address on file | No email goes out for this one. Decide who needs to know, then tell them yourself. |

| ID | State | What shows |
|---|---|---|
| BQ-60 | Loading | Back link, title without the name ("Can't confirm this booking?"), a grey placeholder card. Screen readers hear "Loading the booking." |
| BQ-61 | Declining | The main button reads "Declining…" with a spinner and does nothing if pressed again. |
| BQ-62 | Declined, an email was queued | Back on the list, a box at the top, check icon. **{child}'s booking is declined** / The time is free again. An email is on its way to {parent}. It doesn't say why. |
| BQ-63 | Declined, no email was queued | Same box. **{child}'s booking is declined** / Contact still linked to the client: The time is free again. No email goes out for this one. Please tell the family yourself. / Contact's link ended (added 2026-12-23, `NEEDS CLINIC APPROVAL`): The time is free again. No email goes out for this one. Decide who needs to know, then tell them yourself. |
| BQ-64 | Not sure | Box above the card, no-connection icon. **We couldn't tell if {child}'s booking was declined** / Check the connection, then try again. It won't be declined twice, and {parent} won't get two emails. / On the BQ-77 page (link ended; added 2026-12-23, `NEEDS CLINIC APPROVAL`), the text is only: Check the connection, then try again. It won't be declined twice. / The button reads "Try declining again". Same Idempotency-Key. |
| BQ-65 | The family moved it meanwhile | Box above the card, info icon. **{parent} moved this booking** / It is now {day, time range}. Nothing was declined. Check the new time before you answer. BQ-52 shows the new time. |
| BQ-66 | Already confirmed | Only a box, info icon. **This booking is already confirmed** / It was confirmed a moment ago, maybe in another tab. Nothing was changed just now. To cancel a confirmed session, open it in your calendar. / Button: All booking requests. Link: Open that day in my calendar |
| BQ-67 | Already cancelled | Only a box, info icon. **This booking was already cancelled** / There is nothing left to answer. Nothing was changed just now. / Button: All booking requests |
| BQ-68 | Not found, or not this account's to see | The built staff "not found" page. Nothing says whether the booking exists. |
| BQ-69 | Did not load | **This page didn't load** / Nothing was changed. Check the connection, then try again. / Button: Try again |
| BQ-70 | Any other refusal | Box, alert icon. **We couldn't decline this booking** / Nothing was changed. Try again, or open it in your calendar. |
| BQ-71 | The session is over | Only a box, info icon. **This session's time has passed** / Nothing was declined. Record it or cancel it from the list. / Button: All booking requests |

The decline email is the existing one: booking-emails E60, E61, E63, E67. No reason is picked and none is shown. This page writes no new email text.

## 5. What the API must return and accept (in words)

The Chief AI writes the contract. The design needs:

1. **A count.** How many bookings wait (both groups together), for office accounts only. It names nobody. Same shape as the built counts for Child links and AAC screening.
2. **A list.** For each waiting booking: the appointment's ID, the seat's ID, the booking's current version, start and end, service name, mode, the child's short name, the parent's short name and first name, when it was booked, whether the session has ended (decided by the server's clock), and whether the contact will be emailed. Soonest first. No health detail, phone or email address. Reading it is written to the access log as the other staff lists are (`SKILL.md` §10.5).
3. **One booking**, for the Can't confirm page: the same fields for one ID, or an answer that looks like "not found".
4. **Confirm.** Takes the booking's ID, the version she saw, and an Idempotency-Key (`SKILL.md` §11.5). Coordinator or admin only. It never confirms a seat that needs payment and takes no override (`SKILL.md` §5.18, §5.23–5.25). It queues the existing confirmation once per recipient, and none to a person whose link has ended (`SKILL.md` §8.25). It returns whether an email was queued. Each of these refusals must be told apart: the booking changed (with the new time), cancelled, already confirmed, waits for payment, session over, the first try is still running.
5. **Decline.** Takes the same three things. Coordinator or admin only. Only for a booking still waiting whose session has not ended. It cancels with the existing reason `clinic_declined`, frees the time, and queues the existing cancellation email under the same recipient rules. It returns whether an email was queued. Refusals to tell apart: changed, already confirmed, already cancelled, session over, still running. Whether this is a new action or the built staff cancel accepting `clinic_declined` for a waiting booking is the Chief AI's choice; either way the three built cancel reasons do not gain a fourth choice on the calendar's Cancel page.
6. **Tests owed** are named in ADR 0056 (API cases 9, 10, 12 and 16). The design adds nothing to them, except that "changed meanwhile" should be tested with a parent move between the list load and the answer.

7. **Added 2026-12-23, for BQ-72 to BQ-78.** The list and the one-booking answer also need: whether the contact's link to the client has ended, and whether the contact is linked and has an account. Confirm must tell apart one more refusal: the contact's link has ended. The answer to Decline also says whether the link has ended, because it can end after the page loaded; BQ-63 uses that answer, not what the page loaded. The Chief AI writes these into the contract.

Optional, not needed for this page: a line in the calendar's session panel for a waiting booking, "Answer it in Booking requests", linking here.

## 6. Accessibility

Checked in the mockup by measuring; not checked with a screen reader, by a keyboard walk in a real browser tab, at 200% zoom or on a phone.

- **Target size (`SKILL.md` §13.4):** every button and link is at least 44px high (measured at 375px and 1366px: none smaller). Row buttons are 44px, page buttons 52px. Confirm and Can't confirm sit at least 20px apart on one line and 8px apart when they wrap.
- **Text size:** body text 16px or larger; only the mockup's own approval tags are smaller, and they do not ship.
- **No sideways scroll** at 375px (measured: page width equals the window).
- **Colour (`SKILL.md` §13.5–13.7):** no red. Every state is an icon plus words, never colour alone. Colours are the brand pairs already used on the staff pages; contrast was not measured again with a tool.
- **Focus:** visible 3px outline on every control (navy on light, peach on the menu). After a page loads, focus goes to the `h1`. After an answer, focus goes to the result box (BQ-31 to BQ-40, BQ-62 to BQ-71), which is announced: `role="status"` for good news, `role="alert"` for the rest. When a row is replaced by a box, focus is never left on a control that no longer exists.
- **Keyboard:** everything is a real link or button, in reading order: row by row, Confirm before Can't confirm. No hover-only content, no drag, no timeouts.
- **Names:** the buttons on every row carry the child's name and time for screen readers (BQ-11, BQ-13, BQ-16, BQ-17), since "Confirm" repeats down the page.
- **Busy buttons** stay focusable and say what they are doing (`aria-disabled`, not `disabled`), as the built send button does.
- **Motion:** only the spinner; it stops under "reduce motion".
- **Phone menu:** unchanged from the built shell.

## 7. Privacy

- Short names only in the list; nothing about why the family books.
- Result boxes live in memory only. Nothing about a booking goes into the address beyond its ID (`SKILL.md` §2.4), into the device's storage (`SKILL.md` §9.9) or into a push message.
- The decline email gives no reason and names no child (`SKILL.md` §8.9, §8.10).

## 8. Known small things

- The mockup shows BQ-74. It does not draw BQ-72, BQ-73 or BQ-75 to BQ-78; for those, this spec is the reference.
- On desktop the "Time has passed" card's columns do not line up exactly with the cards above it, because each card sizes its own columns. Acceptable; fix only if cheap.
- A long time range ("Thu 21 Jan, 11:00 AM to 12:00 PM") wraps to two lines on a phone. It stays readable.
