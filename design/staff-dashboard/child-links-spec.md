# Child links, screens 21 to 23: spec for the developer

**Status:** the project owner approved screen 23 as drawn on 2026-12-17 (layout and steps, ADR 0051). The wording and the way the clinic checks a parent are not approved yet (tags `C` and `O`).
**Look:** `mockup-child-links.html` in this folder (23 states, in the look the staff area has now). It replaces screens 21 to 23 in `mockup.html`.
**Rules:** ADR 0051, ADR 0023; `SKILL.md` §3.20–3.23, §4.23, §8.9, §11.5, §12.13, §13, §16.28, §16.84. This file adds no rule.
**Not for the live site** until the clinic answers §16.84. Staging only, with made-up data.

**Tags.** `C` = `NEEDS CLINIC APPROVAL`. `O` = `OPEN`, with its number. `{parent}` and `{child}` are first names.

## 1. How it fits together

| Screen | For | Primary action |
|---|---|---|
| 21 Child link requests | The list: Waiting, Not approved | Check |
| 22 One request, no match | Confirm a new child, find a record by name, or don't approve | Confirm {child} |
| 23 One request, possible match | Compare, check the parent, then link, or answer another way | Link {child} to {parent}'s account |

- A possible match is the same full name and birth date as a child the clinic holds (ADR 0023). Nicknames and spellings don't match by themselves, so screen 22 has "Find the record".
- **Screen 23 has no invite button.** A request always comes from a parent who has an account, so an invite is never the answer here. A family with no account still gets an invite code from the child's own page (screen 42), as now.
- Only the clinic owner sees these screens (§4.23). Matches, reasons and the check are never sent to the parent's side.

## 2. Screen 21: the list

| ID | When | Final wording | Tag |
|---|---|---|---|
| CL-01 | Title and line | **Child link requests.** A parent added a child. Until you answer, the parent sees only what they sent. Oldest first. | C |
| CL-02 | Tabs | Waiting · Not approved | C |
| CL-03 | Row | {parent}, {relationship} · {child}, born {date} · Sent {date} · [Check], read as "Check {parent}'s request for {child}" | C |
| CL-04 | Chip on a row | Possible match | C |
| CL-05 | Loading, for screen readers | Loading the requests. | C |
| CL-06 | Nothing waiting | **No requests waiting.** When a parent adds a child, the request shows here. [Back to Today] | C |
| CL-07 | Could not load | **The list didn't load.** Nothing was changed. Check the connection, then try again. [Try again] | C |
| CL-08 | Line on Not approved | The parent sees "Not approved" for {days} days, never the reason. To try again, the parent sends a new request. ({days} is the clinic setting `clinic_setting.link_refused_shown`, 30 by default; `SKILL.md` §3.23.) | C |
| CL-09 | Row on Not approved | Answered {date}. Reason: {reason} | C |
| CL-10 | Nothing on Not approved | No requests here. | C |
| CL-11 | After linking | **{child} is linked to {parent}'s account.** {parent} can now see {child}'s sessions and book. We'll email {parent}. {parent}'s own entry for {child} is closed. | C |
| CL-12 | After confirming a new child | **{child} is linked to {parent}'s account.** {parent} can now see {child}'s sessions and book. We'll email {parent}. | C |
| CL-13 | After not approving | **Not approved.** We'll email {parent} to sign in for an update. The email doesn't name {child} or say what you decided. | C |

- Oldest first, because a waiting request is deleted after 90 days (§16.27). From day 75 the row adds CL-14: "Answer by {date}. After that the request is deleted." (C)
- Withdrawn requests don't show: there is nothing to do. The record stays in the change log (§12.13).
- A request closed as a duplicate doesn't show on Not approved. It was linked, not refused.
- How long Not approved rows stay here is §16.27. Default: the same as the record.

## 3. Screen 22: no match

| ID | When | Final wording | Tag |
|---|---|---|---|
| CL-20 | Title and line | **{parent} asks to link {child}.** Sent {date}. Chip: Waiting for you | C |
| CL-21 | First card | **What {parent} sent.** Full name, Nickname, Birth date, {parent} is the child's…, {parent}'s account ("{email}, email checked") | C |
| CL-22 | Under it | No record has this name and birth date. Opening this request is recorded. | C |
| CL-23 | Same place, after "It's a different child" on screen 23 | You said this is a different child from the one in your records. Opening this request is recorded. | C |
| CL-24 | Second card | **Know {child} under another spelling?** Find the record first, so you don't make a second one. Label: Name in your records. [Find the record] | C |
| CL-25 | Result row | {name}, born {date} [Compare] (opens screen 23 for that record) | C |
| CL-26 | No result | No record has that name. Try the family name only. | C |
| CL-27 | Answer card | **Check that {parent} is {child}'s parent or guardian.** Whether you need proof first is still open. | O §16.28 |
| CL-28 | Button and line | Confirm {child}. "{parent} can then see {child}'s sessions and book. We email {parent}." | C |
| CL-29 | Don't approve | **Or don't approve.** Why? Only the clinic sees this. Entered by mistake · The family asked us to · Other. [Don't approve] "{parent} sees "Not approved", never the reason. We email {parent} to sign in for an update." | C |
| CL-30 | No reason chosen | Choose a reason. | C |

No free text anywhere: custody details stay out of the system.

## 4. Screen 23: possible match

Top to bottom on a phone: the notice, **1. Compare**, **2. Check who {parent} is**, **3. Your answer**. On a laptop, 3 sits on the right.

| ID | When | Final wording | Tag |
|---|---|---|---|
| CL-40 | Chips | Waiting for you · Possible match | C |
| CL-41 | Notice | **{child} may already be in your records.** Compare the two, and check who {parent} is before you link. {parent} hasn't been told that you have a record. | C |
| CL-42 | More than one record | **{child} may already be in your records, more than once.** Same second line. Then: "Which record do you want to compare?" with name, birth date and parent of each. "Choose a record to see it next to what {parent} sent." | C |
| CL-43 | Table | **1. Compare.** Columns: Detail, {parent} sent, Your record. Rows: Full name, Nickname, Birth date, Family. Chips: Same, Different | C |
| CL-44 | Under the table | {parent}'s account · {parent}'s earlier links to {child} (None, or Ended {date}) · Sessions in your record ("3 done. Next: {date, time}") | C |
| CL-45 | An earlier link of this parent was ended | **{parent}'s link to {child} was ended before.** {date}. Reason: {reason}. Don't link again unless you are sure this has changed. | C |
| CL-46 | The check | **2. Check who {parent} is.** Use a number already in {child}'s record, not one {parent} gives you now. [Show {record parent}'s number] Looking at the number is recorded. | O §16.84 |
| CL-47 | Warning | **3. Your answer.** **Not sure? Don't link.** A wrong link shows {child}'s sessions to the wrong person. Leave the request waiting until you have checked. | C |
| CL-48 | Tick box | I checked who {parent full name} is, and that {parent} is {child}'s {relationship}. | C |
| CL-49 | Under it | We keep your name, the time, and that you confirmed this. | C |
| CL-50 | Button | Link {child} to {parent}'s account | C |
| CL-51 | Under it | {parent} will see {child}'s details and sessions from your record, past ones too, and can book. Our email doesn't say you already had a record. | C |
| CL-52 | Closed at first | Don't link: other answers | C |
| CL-53 | Inside | **It's a different child.** Same name and birth date, but not the same child. This makes a new record. [Check as a new child] (opens screen 22 with CL-23) | C |
| CL-54 | Inside | **Don't approve**, then CL-29 and CL-30 | C |

**Rules**
- The box is never ticked in advance. Linking needs it, on the API too.
- If the relationship is "Someone else", CL-48 ends: "…and that {parent} may act for {child}."
- Show what is needed to compare, and no more: no screening answers, notes or payments.
- CL-45 shows only to the clinic. The table compares exact text, ignoring capitals and extra spaces.
- Linking does three things together or not at all: links the clinic's child, closes the parent's request as a duplicate, and queues the ordinary "linked" email. Kept: who linked, when, and the confirmed check.
- The relationship the parent sent is the one saved.

## 5. States while answering (screens 22 and 23)

| ID | When | Final wording | Focus | Tag |
|---|---|---|---|---|
| CL-60 | Loading | Loading the request. (grey shapes) | Stays | C |
| CL-61 | Could not load | **The request didn't load.** Nothing was changed. Check the connection, then try again. [Try again] | The message, as an alert | C |
| CL-62 | Box not ticked | Tick the box once you have checked. If you haven't, leave the request waiting. | The box | C |
| CL-63 | Working | Linking… / Confirming… / Saving… (button ignores a second press) | Stays | C |
| CL-64 | No clear answer, linking | **We couldn't tell if {child} was linked.** The connection dropped or something went wrong on our side. Check the connection, then try again. {parent} won't be linked twice. [Try linking again] | The message, as an alert | C |
| CL-65 | No clear answer, not approving | **We couldn't tell if your answer was saved.** Check the connection, then try again. [Try again] | The message, as an alert | C |
| CL-66 | The parent changed the details meanwhile | **{parent} changed the details.** We're showing the new ones. Compare them again, then tick the check again. (Screen 22: "We're showing the new ones. Check them again.") | The message, as an alert | C |
| CL-67 | The parent withdrew | Title: **Child link request.** **{parent} withdrew this request.** Nothing was linked, and there is nothing left to answer. [All link requests] | The message, as an alert | C |
| CL-68 | Already answered | Title: **Child link request.** **This request already has an answer.** It was answered a moment ago, maybe in another tab. Nothing was changed just now. [All link requests] | The message, as an alert | C |
| CL-69 | Confirming a new child, but a match now exists | Screen 23 opens with CL-41 | The notice, as an alert | C |

- After success, the list opens and CL-11, CL-12 or CL-13 takes focus as a status.
- CL-64 and CL-65 retry with the same `Idempotency-Key`. The box stays ticked.
- CL-66 clears the tick and runs the match check again. An answer given to old details is refused, never applied to the new ones. So each answer must say which version it is for.
- CL-67 and CL-68 show after an answer is refused. The open page does not watch for changes by itself.

## 6. What the screens need from the API

| Part | Needs |
|---|---|
| 21 | Waiting requests with match yes or no, and a count for the menu. Answered requests with reason and date |
| 22, 23 | One request with a version. Each possible match: full name, nickname, birth date, parents with relationship, sessions done and next, this parent's earlier links with end date and reason |
| Find the record | Search by child's name |
| Show number | The existing logged read (`guardian_contact()`) |
| Answers | Confirm, link to a record with the check confirmed, don't approve with a reason. Clear answers for: done, changed, withdrawn, already answered, match found |

Emails: `../booking-emails/spec.md` §6.7 and §6.8.

## 7. Research

Public help pages read on 2026-12-17 (§13.14). Patterns only; no text or images taken.

| Product | What it does | Used here |
|---|---|---|
| [Cliniko](https://help.cliniko.com/en/articles/1024106-merge-duplicate-patients) | Flags a possible duplicate after online booking; says to compare birth date and mobile number, not only the name; merging can't be undone | Compare several details; warn before linking |
| [Social Planet](https://socialplanet.freshdesk.com/support/solutions/articles/51000519693-processing-online-bookings-preventing-data-overwrites-and-duplicates) | "Link client" window; the safe choice links without overwriting the record | The clinic's record stays as it is |
| [Jane](https://jane.app/guide/merging-patients) | Suggests matches by name, birthday and health number; may miss one with another preferred name | "Find the record" on screen 22 |
| [Provet](https://ticketportal.provetcloud.com/hc/en-gb/articles/10912457531037) | Notice on the booking, then the new client above the possible matches; staff pick one and go on | Notice first, then choose the record |
| [SeriousMD](https://help.seriousmd.com/en/articles/1079726) (PH) | Lists possible duplicates to merge | Nothing |

None of them describes checking who the parent is before linking. That step is ours (ADR 0051).

## 8. Checks on the mockup

| Check | Result |
|---|---|
| 23 states at 320, 390 and 1366 px | No sideways scrolling |
| Links, buttons, choices and boxes | At least 44 × 44 px |
| Text contrast | Lowest 4.73 to 1 (needs 4.5) |
| Focus after each action, by script | Goes where section 5 says |
| `slp-content-check` | No clinical claim. Nothing for the SLP to approve |

**Not checked:** a real phone, a screen reader, zoom to 200%, or tabbing by hand. The saved file was not opened: the same code ran in a blank page. CL-10, 14, 23, 26, 65 and 69, and the "Someone else" wording, are not drawn.

## 9. Questions

| Question | For | Default |
|---|---|---|
| Is the new screen 23 right? | Project owner | **Approved as drawn, 2026-12-17** |
| How do you check a parent, and what if two parents disagree? (§16.84, `clinic-questions.md` 67) | Clinic, counsel | Call the number on the record. In doubt, don't link |
| Is the list of reasons right? | Clinic | Three reasons, no free text |
| A linked parent sees past sessions from the record. Is that right for every relationship? (§16.84, `clinic-questions.md` 70) | Clinic, counsel | Yes, as for any linked parent |

## Change history

| Date | Change | By |
|---|---|---|
| 2026-12-17 | First version (ADR 0051) | UI/UX & Content Designer |
| 2026-12-17 | Screen 23 approved as drawn by the project owner; past-sessions question numbered | Chief AI |
