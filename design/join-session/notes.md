# Join button: options for the owner

> **Decided (project owner, 2026-12-17, ADR 0050): option B.** A and C are not chosen; they stay here, in the mockup and in the screenshots as a record. **Build from `spec.md`.** Where this file or the mockup differs, the spec wins.

2026-12-17. Mockup: `mockup.html` (use the boxes at the top to change option, page and moment). Research: `research-comparison.md`.

All names and times are made up. There is no Zoom link in the mockup, only a pretend opening.

## The options

| | A: on the appointment page (**not chosen**) | B: on the first page too (**chosen**) | C: its own session page (**not chosen**) |
|---|---|---|---|
| Where Join is | Appointment page only. The first page says "You can join now" and points to it. | On the session's card on the first page, **and** on the appointment page | A new page for each online session |
| Taps after sign-in | 2 | **1** | 2 |
| Before it opens | A line: "15 minutes before the session" | A line with the clock time: "You can join from 2:45 PM." | The button is there but off, with "Opens at 2:45 PM." |
| Good | Smallest change | Fastest for a late parent. No sums to do. | A calm place to wait, with a short checklist |
| Not so good | An extra page when the parent is in a hurry. The parent works out the time. | Cards are taller. The first page needs one more fact from the API. | A new page to build. A button that is off invites taps. The checklist repeats the prepare page. |
| Build work | Small | Small to medium | Largest |

**Recommendation: B.** The parent we design for is late and holding a child. B puts the button where they land, and gives a time instead of a sum. If the checklist in C appeals, the link to the prepare page can be added to B.

**Same in all three:** the name, the opening moment, the messages and the way in if the tab is blocked.

## The name: "Join on Zoom"

Use **"Join on Zoom"** everywhere. It says what will open, which helps a parent who must look for the Zoom app, and the emails already use it. **Decided:** yes (ADR 0050). The old name "Join session" is gone from `SKILL.md` §7.7.

On the first page a screen reader hears "Join on Zoom for Mika". When two Join buttons show, the child's name is also visible.

## Assumptions

1. **The minutes and clock times come from the API** (§5.11). "15 minutes" and "2:45 PM" in the mockup are samples.
2. **"Today" is redrawn from the built code.** It is not a capture of the running site. It shows a session with no payment card.
3. **The page uses the phone's clock** to show the button. The API still decides.
4. **Sample children are Mika and Lia.** Lia's later session shows how a second card looks.

## What happens on a tap

1. The tap opens an empty tab at once, then asks the API for the link. The staff "Open Zoom" button already works this way.
2. The empty tab says "Opening Zoom…", so it is not a blank page on slow data.
3. When the link arrives, the tab goes to Zoom.
4. If the browser blocks the tab, the page offers **"Open Zoom here"**. That tap asks the API again and opens Zoom in the same tab. Blockers stop new tabs, not this.
5. The link is never shown, kept in the page or stored. It does reach the browser's own history once Zoom opens, as with any link. We can't prevent that.

## Every state (option B)

This is the first draft the owner saw. The final texts and rules, with IDs, are in `spec.md` §3 to §8.

Focus and speech are the same in A and C unless noted. `[ ]` marks a value from the API. Tags: **C** = NEEDS CLINIC APPROVAL, **S** = NEEDS SLP APPROVAL.

| # | State | Exact text | Button | Keyboard focus | Screen reader |
|---|---|---|---|---|---|
| 1 | Before the window | "**You can join from [2:45 PM].** The button shows here by itself." Not today: "You can join from [9:45 AM] on [Thu 21 Jan]." **C**<br>A: "The Join button for Zoom shows here [15] minutes before the session." **C**<br>C: "**Opens at [2:45 PM].** Keep this page open and the button turns on by itself." **C** | None (C: "Join on Zoom", off) | Page heading | Read in order. C: the off button is reachable, and a tap says "Join opens at [2:45 PM]." |
| 2 | Window opens while the page is open | Changes to state 3 by itself | Appears | Does not move | Once, politely: "You can join [Mika]'s session now." No countdown. |
| 3 | Open | "You can join until [4:00 PM]. The therapist lets you in from Zoom's waiting room." **C S** | **Join on Zoom** | Page heading on load | Read in order |
| 4 | Tapped, opening | Button: "Opening Zoom…" Below: "Please wait a moment." **C**<br>New tab: "Opening Zoom… Please wait a moment. If nothing happens, close this tab and go back to the clinic's page." **C** | Off. A second tap does nothing. | Stays on the button | "Opening Zoom. Please wait a moment." |
| 5 | Back here after Zoom opened | "**Zoom should be open now.** Please wait there. The therapist lets you in from Zoom's waiting room. Not open? Tap Join on Zoom again." **C S** | Join on Zoom | Stays on the button | "Zoom should be open now." |
| 6 | New tab blocked | "**Zoom didn't open.** Your browser stopped it from opening. Tap the button to open Zoom on this page." **C** | **Open Zoom here** | Moves to the message. Next Tab: the button. | The whole message (alert) |
| 7 | Refused (404) | "**We couldn't open Zoom for this session.** Please check the date and time above. If it's time for your session, message or call the clinic and we'll help. Paki-message o tawagan po kami." **C** | **Message us on Messenger**, Call the clinic, Try again | Moves to the message. Next Tab: Messenger. | The whole message (alert) |
| 8 | Therapist has no link set | Same as 7. The API gives no reason, so the page can't tell and must not guess. | Same as 7 | Same as 7 | Same as 7 |
| 9 | No connection, or a server error | "**We couldn't open Zoom.** The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then tap Join on Zoom again. Our latest email about this session may also have the Zoom link." **C** | Join on Zoom | Moves to the message. Next Tab: the button. | The whole message (alert) |
| 10 | Signed out | The empty tab closes and the page goes to the normal sign-in page. No new text. | None | Sign-in page heading | Sign-in page, as built |
| 11 | Running past its start | "**Started at [3:00 PM].** You can still join until [4:00 PM]. The therapist lets you in from Zoom's waiting room." **C S** | Join on Zoom | Does not move | Nothing at the start time |
| 12 | Ended | "**This session has ended.** Couldn't get in? Message us and we'll help." **C** On the first page the card stays until the list is read again. | None | If focus was on the button, it moves to the session heading. Otherwise it stays. | Once: "This session has ended." |
| 13 | Waiting for payment | "Join on Zoom shows here after the clinic confirms this booking." **C** | None. "Upload payment proof" stays the main button. | Page heading | Read in order |
| 14 | Face-to-face | As built: the clinic address and "Get directions". Join is never mentioned. | None | Page heading | Read in order |
| 15 | Cancelled | As built: the "Cancelled" label. Join is never mentioned. | None | Page heading | Read in order |
| 16 | Two children, sessions close together | First card: "**Started at [3:00 PM].** You can still join until [4:00 PM]." Second card: "**Starts at [4:00 PM].** You can join now and wait in Zoom." **C S** | "Join on Zoom for [Mika]" is the main button. "Join on Zoom for [Lia]" is outlined. | Does not move when the second appears | Once: "You can join [Lia]'s session now." |

**While Join shows, it is the only main button.** "Message us on Messenger" in the "Too close to the session" box becomes outlined. Today it is solid.

**After a 404**, the page reads the appointment again. If it was moved, cancelled or has ended, that state shows instead of message 7.

## Staff: "Open Zoom"

The calendar's "Open Zoom" needs nothing. It works at any time for a confirmed online session.

The sample Today screen said "Open Zoom shows here at 10:45 AM", but staff have no join window. **Decided (ADR 0050): the line goes.** The button comes when Today gets real sessions, and shows at any time, as in the calendar.

## Questions

### For the owner

All four decided by the project owner on 2026-12-17 (ADR 0050).

| # | Question | Answer |
|---|---|---|
| O1 | A, B or C? | **B** |
| O2 | One name everywhere: "Join on Zoom"? | **Yes** |
| O3 | Is "Open Zoom here", on the same page, fine when the new tab is blocked? | **Yes.** The parent comes back with the phone's Back button. |
| O4 | Remove "Open Zoom shows here at…" from the staff Today screen? | **Yes** |

### For the clinic

K2 and K3 are `SKILL.md` §16.83 and `clinic-questions.md` item 65. K4 is item 66. K5 falls away, because C was not chosen.

| # | Question | Recommended default |
|---|---|---|
| K1 | Is the new wording in the table fine? | Yes, as written |
| K2 | (Licensed SLP) Is it true that the therapist lets each family in from Zoom's waiting room? | Yes. §7.15 asks for the waiting room to be on. |
| K3 | (Licensed SLP) If two sessions are back to back, may the second family wait in Zoom while the first is still going on? | Yes, if the waiting room is on. Otherwise we remove "You can join now and wait in Zoom." |
| K4 | Who answers Messenger and the phone in the minutes before an online session? | Someone at the clinic. States 7 and 12 send parents there. |
| K5 | (Option C only, licensed SLP) Is the short checklist right? | Use only lines already approved for the prepare page |

## For the developer

1. **B needs the join window on the appointments list.** The list read does not return `joinWindowMinutes` today, only the single appointment read does. C needs it too if the first page changes its button.
2. **The parent's "open link" route doesn't exist yet.** A POST, like the staff one, keeps the link out of addresses and caches.
3. **Read again when the page comes back into view**, so a phone that slept shows the right state.
4. **A wrong phone clock** can show the button early (the parent gets state 7) or late. A server time in the read would fix it.
5. **Check on real phones:** Android Chrome, iPhone Safari, the installed site, and Messenger's built-in browser, with and without the Zoom app.

## Checks

- **Touch targets:** every button and link in every option and state is at least 44 px high (measured). Join is 52 px.
- **Text contrast:** lowest is 4.73:1 (navy on peach, the payment label). White on the Join button is 6.37:1. Navy on the "Too close" box is 7.23:1.
- **Small phones:** at 390 px and 320 px no option or state scrolls sideways.
- **One main button per screen:** holds in every option and state.
- **Where Join sits:** inside the first 390 × 844 screen in all three (top edge at 407 px in A, 480 px in B, 320 px in C).
- **Focus:** the moves in states 4 to 7 and 9 were tested in the mockup on option B's first page. The focus ring is 3 px navy.
- **slp-content-check: ASK SLP.** No clinical claims, promises, fees or reviews. The waiting-room and back-to-back lines (states 3, 5, 11, 16) and C's checklist describe how a session is run, so the licensed SLP must approve them.

**How it was measured:** the browser tool can't open local files, so the page was measured from a copy of the same code. The Chief AI then opened the saved `mockup.html` over a local server on 2026-12-17: it loads and works.

**Screenshots:** in `screens/`, 21 images.

**Not checked:** real phones, real Zoom, a real screen reader, a real blocked tab, the installed site, Messenger's browser, and the pages with parents. The automated pass was run by script, with no ui-design-review tool.

## Edits made in other files after the pick (2026-12-17)

| File | Change |
|---|---|
| `design/emc-style/spec-option-b.md` | Parent Join lines point to `spec.md`; the staff "Open Zoom shows here at…" line is gone |
| `design/parent-booking/spec.md` | S3, S4, PB-22 and the Join gate |
| `design/payment-proof/notes.md` | The button is "Join on Zoom"; the join minutes are no longer typed in |
| `design/staff-proof-upload/spec.md` | PP-04, PP-06 and the Join gate note |
| `design/staff-dashboard/notes.md`, `research-comparison.md` | Item 2b closed: no join window for staff |
| `design/booking-emails/spec.md` | No wording changed. The waiting-room lines (E7, E56a, C7) are now also tagged `NEEDS SLP APPROVAL` (`SKILL.md` §16.83) |

The older mockups still show the first wording, as a record.

**Stop Conditions:** one, for the licensed SLP: `SKILL.md` §16.83 (the waiting-room wording, and a second family waiting in Zoom). It stays flagged and holds back production, not the build.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-17 | First version: three options | UI/UX & Content Designer |
| 2026-12-17 | Owner's picks recorded (ADR 0050); A and C marked not chosen; `spec.md` written; check notes corrected | UI/UX & Content Designer |
