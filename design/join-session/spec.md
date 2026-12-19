# Join on Zoom: build spec

Status: **for the Full-Stack Developer.** Date: 2026-12-17.

- **Decided (project owner, 2026-12-17, ADR 0050):** option B; the button is called "Join on Zoom"; "Open Zoom here" when the new tab is blocked; staff have no join window.
- **Not approved:** the other texts. Their tags stay visible on screen until the clinic or the SLP approves them (`SKILL.md` §2.7, §14.1).
- Pictures: `mockup.html` (option B) and `screens/`. **Where they differ from this spec, this spec wins.** §10 lists the differences.
- This spec adds no rule. `[ ]` marks a value that comes from the API or from the booking. Never type the minutes or a clock time into the code (§5.11, §7.4).

## 1. Where it shows

| Place | What changes |
|---|---|
| **First page** (`/portal`, `Upcoming.tsx`) | Each card for an online session gets a **Join zone**, between the date line and "See this appointment". |
| **Appointment page** (S4, `Appointment.tsx`) | The Join zone goes at the end of the "When and how" card. It replaces the line "The Join button for Zoom shows here…" (PB-22). |
| **Booked page** (S3, `Book.tsx`) | Only the two Join lines change (JZ-50, JZ-51). No button. |
| **Staff Today** (`TodayView.tsx`) | One line is removed (§9). |

Both parent pages use the same Join zone, with the same texts and rules, except where a table says otherwise.

## 2. What the page needs to know

The developer designs the API (ADR 0050 Decision 5). The screen needs these for each session, **on both pages**:

| Fact | Used for |
|---|---|
| Online or face-to-face; the appointment's status; the family's own seat's state | Which state shows (§4) |
| **Join opens at** (a moment, or the window in minutes before the start) | JZ-01, JZ-02, and when the button appears. The first page's list does not have this yet. |
| **Starts at** | JZ-05, JZ-06 |
| **Ends at** | JZ-04, JZ-05, JZ-14, and when the button goes away |
| The child's first name | JZ-21, JZ-40, JZ-43 |

- Show every time in Philippine time (§6.5), written like "2:45 PM" and "Thu 21 Jan".
- The page never learns why a link was refused (§7.5), and never says that it knows.
- The page uses the phone's clock. If the API can also send its own time, use that instead: it fixes a phone with a wrong clock. This is optional.

## 3. Texts

**Tags:** **C** = `NEEDS CLINIC APPROVAL`. **S** = `NEEDS SLP APPROVAL` (`SKILL.md` §16.83). **Owner** = decided in ADR 0050.

**The name.** The button always says "Join on Zoom". A sentence may call it "the Join button", as the emails and staff pages do. Never "Join session".

### Lines and messages

| ID | When | Text | Tag |
|---|---|---|---|
| JZ-01 | Confirmed, before the window, and it opens today | "**You can join from [2:45 PM].** The button shows here by itself." | C |
| JZ-02 | The same, and it opens on another day | "**You can join from [9:45 AM] on [Thu 21 Jan].** The button shows here by itself." | C |
| JZ-03 | Not confirmed yet | "After the clinic confirms this booking, you'll see here when you can join on Zoom." | C |
| JZ-04 | Window open, not started | "You can join until [4:00 PM]. The therapist lets you in from Zoom's waiting room." | C, S |
| JZ-05 | Started, not ended | "**Started at [3:00 PM].** You can still join until [4:00 PM]. The therapist lets you in from Zoom's waiting room." | C, S |
| JZ-06 | First page only: window open, not started, and an earlier session on the page also shows a Join button | "**Starts at [4:00 PM].** You can join now and wait in Zoom." | C, S |
| JZ-07 | Tapped, waiting for the link | "Please wait a moment." | C |
| JZ-08 | Zoom was opened | "**Zoom should be open now.** Please wait there. The therapist lets you in from Zoom's waiting room. Not open? Tap [button] again." | C, S |
| JZ-09 | The browser blocked the new tab | "**Zoom didn't open** Your browser stopped it from opening. Tap the button to open Zoom on this page." | C |
| JZ-10 | Refused, and the session read again is unchanged | "**We couldn't open Zoom for this session** Please check the date and time above. If it's time for your session, message or call the clinic and we'll help. Paki-message o tawagan po kami." | C |
| JZ-11 | No reply, too slow, or a server error | "**We couldn't open Zoom** The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then tap [button] again. Our latest email about this session may also have the Zoom link." | C |
| JZ-12 | Refused, and the session read again is different | "**This session has changed** Please check the date, time and status above. Questions? Message us or call the clinic." | C |
| JZ-13 | First page only: refused, and the session is no longer in the list | "**This session is no longer in your appointments** It may have ended or been cancelled. Questions? Message us or call the clinic." | C |
| JZ-14 | Ended | "**This session has ended.** Couldn't get in? Message us and we'll help." | C |

In JZ-08 and JZ-11, `[button]` is the label of the button that shows: "Join on Zoom" or "Open Zoom here".

### Buttons

| ID | Text | Tag |
|---|---|---|
| JZ-20 | "Join on Zoom" | Owner |
| JZ-21 | "Join on Zoom for [Mika]". Name missing: "Join on Zoom for your child" | Owner (label); C (the name part) |
| JZ-22 | "Open Zoom here" | Owner |
| JZ-23 | "Opening Zoom…" (both buttons, while waiting) | C |
| JZ-24 | "Try again" | C |

"Message us on Messenger" and "Call the clinic" are the buttons already built (`ContactButtons`).

In JZ-12 and JZ-14, "Message us" is a link to Messenger inside the sentence, and in JZ-12 "call the clinic" is a phone link. They have no buttons of their own.

### The new tab while it waits

| ID | Text | Tag |
|---|---|---|
| JZ-30 | Tab title and first line: "Opening Zoom…". Second line: "Please wait a moment. If nothing happens, close this tab and go back to the clinic's page." | C |

### Screen reader only

| ID | Text | Tag |
|---|---|---|
| JZ-40 | "You can join [Mika]'s session now." Name missing: "You can join your child's session now." | C |
| JZ-41 | "Opening Zoom. Please wait a moment." | C |
| JZ-42 | "Zoom should be open now." | C |
| JZ-43 | "[Mika]'s session has ended." Name missing: "Your child's session has ended." | C |

### Booked page (S3)

The old lines said the button shows "here", which is not true on that page.

| ID | When | Text | Tag |
|---|---|---|---|
| JZ-50 | Online, not confirmed yet | "After the clinic confirms, Join on Zoom shows in My appointments shortly before the session." | C |
| JZ-51 | Online, confirmed at once | "Join on Zoom shows in My appointments shortly before the session." | C |

## 4. Which state shows

**Check from top to bottom. The first match wins.** A state replaces the whole Join zone; two never show together, except JZ-12, which sits above the new state.

| # | If | First page | Appointment page |
|---|---|---|---|
| 1 | Cancelled (appointment or seat) | Not in the list | No zone. As built. |
| 2 | Face-to-face | No zone | Address and "Get directions", as built |
| 3 | Ended: the end has passed, or the appointment is completed | Was confirmed: JZ-14, until the list is read again. Never confirmed: no zone. | Was confirmed: JZ-14 on the day it ended, then no zone. Never confirmed: no zone. |
| 4 | The seat **or** the appointment is not confirmed (a seat recorded "Attended" or "Didn't attend" while the session runs counts as confirmed, `SKILL.md` §7.4) | JZ-03 | JZ-03. Leave it out when "What happens next" shows, because that list already says it (PP-04). "Upload payment proof" stays the main button. |
| 5 | Confirmed, before the window | JZ-01 or JZ-02 | The same |
| 6 | Window open, and a tap has a result | §5 | §5 |
| 7 | Window open, started | JZ-05 + button | The same |
| 8 | Window open, an earlier session also shows Join | JZ-06 + button | Not used: this page knows one session. It shows JZ-04. |
| 9 | Window open | JZ-04 + button | The same |

The window runs from "join opens at" (included) to "ends at" (not included).

Loading, load error and "no upcoming appointments" stay as built on both pages.

## 5. What a tap does

### "Join on Zoom" (new tab)
1. In the tap itself, open an empty tab. The staff helper `openLink()` already does this.
2. **Blocked?** Show JZ-09 with "Open Zoom here". Don't ask the API: nothing was opened.
3. **Opened?** Write JZ-30 into the tab. The page shows JZ-23 and JZ-07, and asks the API for the link.
4. Then:

| Answer | The new tab | The page |
|---|---|---|
| A link | Goes to Zoom | JZ-08 + button |
| Refused (`404`, `403`) | Closes | Reads the session again, then see below |
| Signed out (`401`) | Closes | The sign-in page, as built |
| Anything else, no reply, or no answer in 20 seconds | Closes | JZ-11 + button. A late answer is ignored. |
| The parent closed the tab while waiting | — | Back to row 7, 8 or 9. No message. |

### "Open Zoom here" (same tab)
1. The button shows JZ-23, with JZ-07 below, and the page asks the API **again**. No link was kept from before.
2. With a link, this tab goes to Zoom as a normal page visit, so the phone's Back button returns here.
3. Refused, signed out and failed work as in the table, with no tab to close.
4. Some phones open the Zoom app and leave our page where it is. If the page is still showing 10 seconds later, or comes back into view, show JZ-08.

After one block, the button stays "Open Zoom here" for that session until the page is loaded again.

### After a refusal
Keep the waiting state while the session is read again. Then:

| The session read again | Show |
|---|---|
| Unchanged, or it can't be read | JZ-10, with Messenger, Call and "Try again" |
| Appointment page: ended, not cancelled | JZ-14 |
| Different time, mode or status, a cancelled session on the appointment page included | JZ-12, above the state that is now true |
| First page: not in the list, for any reason | JZ-13, above the list, with Messenger and Call |
| Appointment page: not found | "We couldn't find this appointment", as built (PB-20) |

"Try again" does the same as the button the parent tapped before.

### When a result goes away
JZ-08 to JZ-12 stay until the next tap, the session ends, the session's details change, or the page is loaded again. The start time passing does not remove them.

A change of the clinic's join window alone is not a change of the session: it never shows JZ-12. If the window now opens later than the result, JZ-01 or JZ-02 shows, and the old result does not come back when the window opens.

**The link is never shown, kept in the page, or written to storage or a log** (§7.8).

## 6. Time passing

- **The page changes by itself** when the window opens, at the start, at the end and at midnight (JZ-02 becomes JZ-01). Checking the clock at least once a minute is enough. No countdown.
- **Coming back into view** (a phone that slept, another app, the Back button):
  1. At once, correct the state from the clock.
  2. Then read the session or list again, quietly: no skeleton, no focus move, and what shows stays until the answer comes.
  3. If that read fails, keep what shows. If signed out, go to sign-in.
- **Back button, page restored from memory:** a page stuck on "Opening Zoom…" goes back to its normal state (row 7, 8 or 9).
- **Never replace the zone while a tap is waiting** for its answer. If the session ends meanwhile, finish the tap first.
- **At the end, on the appointment page:** the payment card, the "Too close" box, and Move and Cancel go away too, as for any session that is over. Today the page checks this only when it loads.
- **A card that leaves the list** in a quiet read just goes. JZ-13 is only for a parent who tapped.

## 7. Buttons on the page

**One solid button per page.**

| Page and state | Solid | Outlined or link |
|---|---|---|
| Join or "Open Zoom here" shows (also JZ-08, JZ-09, JZ-11) | That button | **"Message us on Messenger"** and "Call the clinic" in the "Too close" and "can't be changed" boxes; Move and Cancel |
| Waiting (JZ-23) | None: the button is off | The same |
| JZ-10 | **Message us on Messenger**, inside the Join zone | "Call the clinic", "Try again". On the appointment page the "Too close" box and the "can't be changed on the website" box keep their text but drop their own two buttons, because JZ-10 has the same two. |
| JZ-13 | None of its own | Messenger and Call |
| Before the window, or ended | As built | As built |

### Two or more Join buttons (first page)
- The list stays soonest first. The session that **starts first** has the solid button. The others are outlined.
- All of them then show the child's name (JZ-21). With one button, the name is there for screen readers only.
- When the first session ends, the next button becomes solid, and the name is hidden again if it is the only one.
- If the first card shows JZ-10, its Messenger button is the solid one. If any other card shows JZ-10, its Messenger button is outlined.
- The same child twice: the heading and date above each button tell them apart (§8).
- Each card has its own state. A tap on one changes nothing on the other.

## 8. Layout, focus and speech

### Layout
Only classes and tokens already in `globals.css`. No new colour.

| Part | Look |
|---|---|
| Join zone | Grid, 12 px gap, 14 px padding on top, 1 px mist line above it |
| Button | `btn btn-primary` or `btn-ghost`, `ic-video`, full width of the card on phone and laptop, 52 px tall |
| Waiting button | `aria-disabled="true"` look, with `.spinner` in place of the icon. The spinner must be **navy**, as in `.pp-sending`: the built one is white and would not show on this light button. |
| Order inside | Message, then button, then line. Without a message: button, then line. |
| JZ-01, JZ-02, JZ-03, JZ-14 | `ic-clock` and text |
| JZ-08 | `info-box`, `ic-video` |
| JZ-09, JZ-10, JZ-12, JZ-13 | `alert-box` (dark peach), `ic-alert` |
| JZ-11 | `alert-box`, `ic-wifioff` |
| "See this appointment" on the first page | Text link (`link-btn`) on every card, so Join stands alone |
| New tab (JZ-30) | Cream background, navy text, 18 px, 24 px padding, the phone's own font. Nothing to download. |

On a 390 × 844 phone, the first card's Join button is inside the first screen on both pages.

### Keyboard focus

| Moment | Focus |
|---|---|
| The page opens | As built |
| The button appears, the session starts, a quiet read | Does not move |
| Tap, waiting, JZ-08 | Stays on the button. A second tap does nothing. |
| JZ-09 to JZ-13 | Moves to the message. The next Tab stop is its first button. |
| Refused, and the session has ended (JZ-14) | Moves to the JZ-14 line |
| The part with focus goes away | Session heading: `h3` on the first page, `h1` on the appointment page. If the card is gone: "Your appointments". |

### Screen readers
- The button's name is always JZ-21 (or "Open Zoom here for [Mika]"), also when the child's name is not visible. While waiting it is "Opening Zoom…". Each button is described by its card's heading and date line.
- One polite live region, on the page from the start, says JZ-40, JZ-41, JZ-42 and JZ-43.
- **JZ-40 is said once for each session**, when the window opens while the page is in view, or on coming back to find it open. Not when the page opens with Join already there.
- **JZ-43 is said once**, only if the page was open when the session ended.
- Nothing is said at the start time.
- JZ-09 to JZ-13 are alerts (`role="alert"`), so they are not repeated in the live region.
- JZ-30: set the tab's language to English.

## 9. Staff Today

- Remove "Open Zoom shows here at [time]." from the next-session card. Nothing replaces it yet.
- When Today gets real sessions (Increment 6), the card shows **Open Zoom** at any time for a confirmed online session, as the calendar does (§7.7). It sits outside the card's link.
- The calendar's "Open Zoom shows here once the session is confirmed." stays: it is about the status, not a time.

## 10. Settled here

`notes.md` or the mockup left these open, or had them differently.

| # | Point | Settled as |
|---|---|---|
| 1 | Waiting for payment | JZ-03 is new wording. The mockup's line promised the button as soon as the clinic confirms, which is not true before the window. |
| 2 | Waiting for the clinic, with no payment needed | Same as waiting for payment: JZ-03 |
| 3 | The session changed, or left the list, after a refusal | JZ-12 and JZ-13, both new. Without them the card would change or vanish with no word. |
| 4 | A very slow connection | Stop after 20 seconds, with JZ-11 |
| 5 | "Open Zoom here" when the Zoom app opens over our page | JZ-08 after 10 seconds, or on coming back |
| 6 | Booked page | JZ-50 and JZ-51: "in My appointments", not "here" |
| 7 | JZ-14 on old sessions | Only on the day the session ended |
| 8 | "Ended" for screen readers | Names the child (JZ-43), because the first page can have several |
| 9 | Join gate | Closes when this ships (`design/parent-booking/spec.md` §9) |

The 20 and 10 seconds are screen choices, not clinic rules. The developer may tune them after testing on real phones.

## 11. Check before it is done

- [ ] Every row of §4 and §5, on both pages, at 390 × 844, 320 px wide and 1366 × 900
- [ ] The window opens and closes while the page is open, and after the phone slept
- [ ] The minutes setting changed in the database changes the screen, with no code change
- [ ] Two children, back to back: one solid button, both names, then one after the first ends
- [ ] No link in the page, storage, caches or logs (§7.8)
- [ ] Keyboard only, with visible focus; targets at least 44 px (§13.4); a screen reader
- [ ] Real phones on staging: Android Chrome, iPhone Safari, the installed site, Messenger's browser, with and without the Zoom app (ADR 0050)

**slp-content-check (final wording, 2026-12-17): ASK SLP.** Claims, credentials, respectful language, safety, privacy and fees: PASS. JZ-04, JZ-05, JZ-06 and JZ-08 say how the therapist runs a session, so they wait for the licensed SLP (`SKILL.md` §16.83, `clinic-questions.md` item 65). If the SLP says no to waiting in Zoom, JZ-06 is dropped and JZ-04 shows instead.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-17 | First version: option B (ADR 0050) | UI/UX & Content Designer |
| 2026-12-17 | Brought in step with the build, as the Architecture Guardian accepted it: both boxes drop their buttons with JZ-10; the links inside JZ-12 and JZ-14; a change of the join window alone never shows JZ-12 | Chief AI |
