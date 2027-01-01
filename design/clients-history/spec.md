# Clients and Session history: spec

Status: **ready to build (2026-12-19).** The project owner decided the three questions in §10 (ADR 0053, `SKILL.md` §5.33). Wording tagged C or S still waits for the clinic or the SLP (§14) and doesn't ship as approved. The directions were chosen on 2026-12-08 (O10, O15, O16, O17) and 2026-12-09 (Option B look). Launch 2, staff only. This replaces screens 41 to 45 and 53 of `../staff-dashboard/notes.md`; screen 46 stays a record of the option not chosen.

- Mockup: `mockup.html`. Open it and use the "Screen and state" list (52 states). All names are made up (`SKILL.md` §1.3).
- Captures: `screens/`, 390×844 and 1366×900. Pages are captured at full length, dialogs at the screen size.
- Look: `../emc-style/spec-option-b.md`. Research (§13.14): `../staff-dashboard/research-next.md` §1 and §2. The directions were already chosen, so no new options were drawn.
- Serves PRD FR-30b, FR-34, FR-35 and FR-40. User: the clinic owner, who is admin and therapist (§4.23), on a laptop between sessions, then on a phone.

## 1. Pages and where they link

| Page | Address | Opens from | Main action |
|---|---|---|---|
| Clients | `/staff/clients`, `?list=inactive` | Menu | Open a client |
| One client | `/staff/clients/client?id=` | Client card, session details | Book a session |
| Session history | `/staff/history` | Menu | Record |
| One client's sessions | `/staff/history?client=` | "See all" on the client page | Change |

IDs are in the query string because the site is a static export (§2.4). The search words never go in the address or a log. Dialogs (record, change, edit email, choose services) have no address.

**Reuse, don't rebuild:**

| What she wants | Existing page |
|---|---|
| See a coming session, open Zoom | `/staff/calendar?view=day&date=` |
| Move, cancel | `/staff/move?id=`, `/staff/cancel?id=` |
| Book | `/staff/book`. Needs a new `?client=` so the family and the client are already chosen |
| Add a payment screenshot | `/staff/payments/add?seat=` |
| Review a screenshot already sent | `/staff/payments?tab=review` |
| AAC screening request | `/staff/aac/request?id=` |
| A child asked for by a parent, not confirmed yet | `/staff/child-links`. That child is **not** in Clients |
| Invite code | `POST /staff/guardians/:id/invite`, with the panel words already on the Booked page |

**Gap, not drawn:** no page lets her add a new family. `/staff/book` says it comes later, and ADR 0046 has the clinic book new families first. It needs its own brief.

## 2. Clients

- Cards in name order, 8 at first, then "Show more". One link per card, "Open", named "Open Mia P."
- Small line at the top of the card, first rule that fits: the newest recorded session number ("Session 12 of 24"); else the newest recorded service ("Last: AAC Screening"); else "No sessions yet".
- "Parent:" or "Parents:" for mother, father or legal guardian; "Family:" for anyone else. An adult client who is their own contact: "Contact: the client" (not "Own account": an adult the clinic added may have no account, ADR 0054). Nobody linked: "No parent linked".
- "Next:" is the next session that isn't cancelled, else "nothing booked". A chip shows only when that session isn't confirmed.
- Search is the client's or a parent's name only, no phone search. It looks in the open tab and waits for a short pause in typing. Focus stays in the field; the number of results is announced politely.
- Inactive is a list only. It shows clients whose status is inactive. Nothing on the site sets that yet (§16.72, clinic Q58), so it will be empty. No control is drawn.

## 3. One client

Order on a phone: name, Book a session, Upcoming, Past, Family, What the family can book, the notes box. On a laptop the last three sit on the right.

- **Upcoming:** every coming session, soonest first. Actions: Open in calendar, Move, Cancel. Waiting for payment adds "Add payment screenshot", or "Review the payment" when one was already sent.
- **Past:** the 3 newest, then "See all N sessions" when there are more. A past session not recorded yet comes first, with the Record button.
- **Family:** each linked person, their relationship, and whether they have a portal account. The phone, and the email of a parent with no account, show only after a "Show" button, which is a logged read. With an account: no Edit email and no invite code.
- **What the family can book:** see §7. A client on the AAC path sees the AAC card instead, with a link to the request. A client on both paths sees both cards.
- No notes, diagnosis or concern (§10.10, §16.49). Opening the page writes one access-log row (§10.5).

## 4. Session history

- **To record** comes first: sessions that have ended with no attendance. Then one card per month, newest first. "Show December 2026" adds the next month below and moves focus to its heading.
- Columns: date, client, service and mode, number and attendance, action. On a phone they stack in that order.
- "Attended" and "Didn't attend" have the same neutral chip, told apart by icon and word (§1.7, §13.6).
- Cancelled sessions aren't listed, and the page says so.

**Waiting for payment.** It can't be recorded: the payment gate refuses it for everyone (§5.23, `LF031`). The row has no Record button. It offers "Add payment screenshot" (or "Review the payment") and "Cancel session". Nothing is cancelled automatically (§16.58).

**Waiting for the clinic's answer, no payment needed, and the time has passed.** The row shows Record like any other, because the session may have happened. No late "confirmed" email may go out (§9, item 8).

## 5. Recording a session

Opens from To record, the client page, and "Record this session" in the calendar's session details. The last one carries the AR-171 line of `../aac-requests/spec.md`.

1. **When.** From the **start time** (decided 2026-12-19, ADR 0053, `SKILL.md` §5.33). The database and the API enforce it (§9, item 1). "To record" lists a session only once it has **ended**, so the list stays calm. Before the start, session details show no Record button.
2. **Did {child} attend?** Nothing is chosen at first. Both answers look the same.
3. **Session number.** Only for a service with a program length (§5.28). Hidden for the Initial Assessment and AAC Screening, which have none.
   - Suggested: the last recorded number for this client and this service, plus one. No earlier number: 1.
   - She can change it or leave it empty. The length ("of 24") comes from the setting, never from the code.
   - It also applies to "Didn't attend", as on 12-08. Whether a missed session uses one of the 24 is open, and the dialog says so.
   - The same number twice, or a number past the length, shows a note and can still be saved.
   - All of it `NEEDS SLP APPROVAL` (§16.46, O15).
4. **What it completes.** Initial Assessment and AAC Screening say it before saving (CH-41, CH-42). No result is recorded.
5. **After saving.** The dialog closes and a "Saved" box takes focus on the page she came from. An Initial Assessment links to "What the family can book". No email goes out.

## 6. Changing a wrong record

"Change" is on every recorded session, with no time limit until the clinic answers Q83. It opens the same dialog with the current answer chosen, who recorded it and when. Once she picks something different, "What this changes" appears and follows her choice. There is no "back to not recorded": if the session should not exist, she sets "Didn't attend", because a recorded session can't be moved or cancelled (§9, item 7).

| Record | To "Didn't attend" | To "Attended" |
|---|---|---|
| Program session, or its number | Only this record. Other numbers stay | Only this record. Other numbers stay |
| Initial Assessment | No longer counts as done, unless another attended one exists. Services that need it first can't be booked, except with an exception (§5.17). Booked sessions stay and are listed | Counts as done. She can then choose what the family can book |
| AAC Screening | No longer counts as done. The request goes from Done back to Waiting, marked "didn't go ahead" (AR-52). AAC Intervention can't be booked. Booked sessions stay and are listed | Counts as done. The request goes to Done (AR-56). A new screening already booked stays; she cancels it if it isn't needed |

Details she must be told when they apply:
- A booked session still waiting for payment can't be confirmed after the undo, because the database checks the step again when a seat is confirmed: CH-52.
- What the family may book (§7) isn't changed by a correction. It has no effect until the assessment is done again.
- A request that was closed or withdrawn stays closed or withdrawn.
- A Done request doesn't always go back to Waiting. If another screening was attended, it stays in Done (CH-76). If a new screening is already booked, it goes to Booked (CH-77). If the child has a newer request, or the parent's data was erased, it is withdrawn and leaves the AAC screening page (CH-78).

## 7. What the family can book (decided 2026-12-19, ADR 0053)

Recording the assessment is **not enough** for a family to book. Speech Therapy and Parent Coaching also need a "this client may book it" record in the database (`client_eligibility`; `clinical/booking-rules.md` §2 item 4). The table, its rules and its log exist. "Choose services" is the first page that writes it.

- The card lists the services that need this choice, each "Open to book" or "Not open". "Choose services" opens a dialog with one tick box each.
- Before the assessment is done, the card says what comes next and has no button.
- Unticking ends the permission and keeps the history. Booked sessions stay; CH-52 applies to one still waiting for payment.
- AAC Intervention isn't in the list: the attended screening opens it, and the clinic books the first session.
- The clinic owner chooses, on this page. The SLP still approves the step: `NEEDS SLP APPROVAL` (`SKILL.md` §16.88, clinic Q84).

## 8. Words

Curly quotes as written. C = `NEEDS CLINIC APPROVAL`, S = `NEEDS SLP APPROVAL`, – = plain screen text. {child} is the preferred or first name. Numbers, dates, lengths and service names are data. "Last", "No sessions yet", "Nothing booked" and the other card lines are in §2.

Who decides (`SKILL.md` §16.88): what counts as done and which service it opens is the SLP's, so those lines carry S, for the AAC Screening too (clinic Q84, Q85). What happens to a request, a booking or an email is the clinic's, so those lines carry C. CH-50 to CH-55 and CH-75 to CH-78 are lists: the flag after each sentence is that sentence's own.

"Office" is an admin or coordinator. A therapist can't approve a payment (§5.25), book an exception, book from an AAC request (§5.32) or choose what a family can book (§5.33), so a therapist who isn't office staff sees CH-65, CH-81 to CH-85, CH-87 and CH-88 instead, and CH-86 as well.

| ID | Where | Text | Tag |
|---|---|---|---|
| CH-01 | Clients | **Clients** | – |
| CH-02 | Search | **Search by name** / The client’s name or a parent’s name. | – |
| CH-03 | Tabs | Active / Inactive | – |
| CH-04 | Empty | **No clients yet** Families appear here after their first booking. [Book a session] | – |
| CH-05 | No match | **No clients match “{words}”** Check the spelling, or search a parent’s name. This looks in active clients only. [Clear the search] [Look in inactive]. On the other tab: "inactive clients only", "Look in active" | – |
| CH-06 | Inactive | Clients who are no longer coming. Their sessions are kept. | C, §16.72 |
| CH-07 | None inactive | **No inactive clients** Clients who are no longer coming will show here. | C, §16.72 |
| CH-08 | Not loaded | **Clients didn’t load** / **This client didn’t load** / **Session history didn’t load**. Nothing was changed. Check the connection, then try again. [Try again] | – |
| CH-09 | Not found | **Client not found** / **That record isn’t in your files** The link may be old. Look for the client by name. [All clients] | – |
| CH-10 | Client | {age} years old, born {date}. Active client. | – |
| CH-11 | Client | [Book a session] | – |
| CH-12 | Upcoming | **Upcoming sessions** / Nothing booked. / Open in calendar, Move, Cancel | – |
| CH-13 | Unpaid | Add payment screenshot / Review the payment | – |
| CH-14 | Past | **Past sessions** / Last recorded: session {n} of {length}, {service}. / See all {n} sessions | S |
| CH-15 | None past | No sessions yet. They show here after the first one is recorded. | – |
| CH-16 | Family | **Family** / {Relationship}. Has a portal account: {email} / {Relationship}. No portal account yet. | – |
| CH-17 | Family | Show phone number / Show phone and email / Opening a number or an email is recorded. | – |
| CH-18 | Show failed | The number didn’t load. Try again. / No number on file. / No email on file. | – |
| CH-19 | Invite | Create an invite code. **Invite code for {parent}** Shown once. Copy it now. {code} It works for 72 hours, with 5 tries. {parent} signs up with the email on file. Use the built panel’s values and words where they differ | C |
| CH-20 | Book card | **What the family can book** / Open to book / Not open / [Choose services] | S |
| CH-21 | Before assessment | After the Initial Assessment is recorded as attended, choose here what {child}’s family can book. | S |
| CH-22 | Dialog | **What can {child}’s family book?** Tick the services that are open to them. They can then book these from their account. If you untick one, sessions already booked stay. No email is sent. [Save] [Close]. No account yet: "They can book these once they have an account." | S |
| CH-23 | Saved | **Saved** {child}’s family can now book {services}. No email was sent. / none: {child}’s family can’t book these now. No email was sent. | S |
| CH-24 | AAC card | **AAC** / Screening done / AAC Intervention can be booked. You book the first session. / Open the screening request. Before the screening: the request’s status word and the same link | S |
| CH-25 | Notes | **No notes are kept here** Only sessions and dates. Keep therapy notes where you keep them today. The site logs each time this page is opened. | C, §16.49 |
| CH-30 | History | **Session history** Record each session here. Newest first. | – |
| CH-31 | To record | **To record** / [Record] / Nothing to record. Every past session is done. | – |
| CH-32 | Unpaid, office (therapist: CH-65) | Waiting for payment. Can’t be recorded until you approve the payment. Add payment screenshot / Cancel session | – |
| CH-33 | Under the list | Nothing is cancelled automatically. | C, §16.58 |
| CH-34 | Empty | **No past sessions yet** After a session ends, it shows here for you to record. [Open my calendar] | – |
| CH-35 | Foot | Show {month year} / Cancelled sessions are not listed. | – |
| CH-36 | One client | **{Client}: all sessions** / {n} past sessions / See every client / {child}’s page | – |
| CH-37 | Dialog | **Record a session** / Did {child} attend? / Attended / Didn’t attend / [Save] [Close] | – |
| CH-38 | Number | **Session number** of {length}. Suggested: one more than the last recorded ({n}). Change it, or leave it empty. First one: "Suggested: 1, the first recorded." | S |
| CH-39 | Same number | **{child} already has a session {n}** {date}. You can still save it if that’s right. | S |
| CH-40 | Past the length | **This is past session {length}** What happens after the last session isn’t decided yet. You can still record it. | S, §16.46 |
| CH-41 | Assessment | **Marking it attended completes the Initial Assessment** You can then choose what {child}’s family can book. No result is recorded. | S, §5.5 |
| CH-42 | AAC | **Marking it attended completes the screening** AAC Intervention can then be booked for {child}. No result is recorded. (AR-171) | S, Q85 |
| CH-43 | Missed | A missed session keeps the number here. Whether it counts as one of the {length} isn’t decided yet. | S, S16 |
| CH-44 | No choice | Choose Attended or Didn’t attend. | – |
| CH-45 | Bad number | Use a whole number, 1 or higher. Or leave it empty. | – |
| CH-46 | Saved | **Saved: {child} attended** or **Saved: {child} didn’t attend** {date, time}, session {n} of {length}. No email was sent. / Change this record | – |
| CH-47 | Saved, assessment | **Saved: {child} attended** The Initial Assessment is done. Next, choose what {child}’s family can book. No email was sent. [Choose for {child}] | S |
| CH-48 | Saved, AAC | **Saved: {child} attended** The screening is done. AAC Intervention can now be booked, and you book the first session. No email was sent. [Book a session] | S, Q85 |
| CH-49 | Change | **Change this record** Now: {attendance}, session {n} of {length}. Recorded by {name}, {date}. Other sessions keep their numbers. [Save the change] [Close] | – |
| CH-50 | Effects, all | **What this changes** Only this record changes. (program sessions) / No email is sent. The change log keeps your name and the old record. | – |
| CH-51 | Assessment, off | {child}’s Initial Assessment no longer counts as done. **S** / {Services} can’t be booked until one is attended, unless you make an exception. **S** / Only when later sessions are booked: Booked sessions stay: {list}. Cancel them yourself if needed. **C** | S, C |
| CH-52 | Also, one line for each listed session that isn’t confirmed | Unpaid: {date} is still waiting for payment. It can’t be confirmed while this is missing. Cancel it, or book it again with an exception. / Waiting for the clinic, no payment needed: {date} isn’t confirmed yet. It can’t be confirmed while this is missing. Cancel it, or book it again with an exception. | S |
| CH-53 | Assessment, on | The Initial Assessment counts as done for {child}. You can then choose what {child}’s family can book. | S |
| CH-54 | AAC, off | The screening no longer counts as done for {child}. **S** / Only when its request is in Done and goes back to Waiting (else CH-76 to CH-78): {child}’s screening request goes back to Waiting in AAC screening, so you can book a new time. **C** / AAC Intervention can’t be booked until a screening is attended. **S** / Only when later sessions are booked: Booked sessions stay: {list}. Cancel them yourself if needed. **C** | S, C |
| CH-55 | AAC, on | The screening counts as done for {child}. **S** / Only when a request moves: {child}’s screening request moves to Done. **C** / Only when a newer screening is booked for that request: A new screening already booked stays: cancel it if it isn’t needed. **C** / AAC Intervention can then be booked. **S** | S, C |
| CH-56 | Changed | **Changed: {child} attended** or **Changed: {child} didn’t attend** {date, time}, session {n} of {length}. No email was sent. Number only: **Changed: session {n}** | – |
| CH-57 | Nothing changed | Nothing is different yet. Change something, or close. | – |
| CH-58 | Saving | Saving… | – |
| CH-59 | Not sure | **We couldn’t tell if it was saved** Check the connection, then try again. It won’t be saved twice. [Try again] | – |
| CH-60 | Meanwhile | **This session is already recorded** It was saved a moment ago, maybe in another tab: {attendance}, session {n}. Nothing was changed just now. [Change the record] [Close] | – |
| CH-61 | Meanwhile | **This session changed** It was moved or cancelled a moment ago. Nothing was recorded. [Close] | – |
| CH-62 | Offline | **You’re offline** Nothing is saved yet. Keep this open, and save when you’re back online. | – |
| CH-63 | Too early | This session hasn’t started yet. You can record it from {time}. | –, ADR 0053 |
| CH-64 | Session details | [Record this session] / [Change this record] / Open {child}’s page / Open the screening request | – |
| CH-65 | Unpaid, therapist: on the session’s row, and in the record dialog under the title **Waiting for payment** | Can’t be recorded until the clinic office approves the payment. | – |
| CH-66 | Move or Cancel opened for a recorded session | **This session can’t be moved** / **This session can’t be cancelled** It is already recorded. If the record is wrong, change the record. | – |
| CH-67 | A save that was refused for another reason | **It wasn’t saved** Record dialog: Nothing was changed. Close this, open the session again and try once more. / Email and services dialogs: Nothing was changed. Close this, then open it again. | – |
| CH-68 | Part of a page or a dialog not loaded | **The session didn’t load** (record dialog) / **The email didn’t load** (email dialog) / That month didn’t load. (Show {month}) / The next clients didn’t load. (Show more). Each is followed by: Nothing was changed. Check the connection, then try again. | – |
| CH-69 | Choose services, when the assessment was corrected meanwhile | **The assessment no longer counts as done** It was changed a moment ago. Nothing was saved. Close this to see the latest. | – |
| CH-70 | Email | **Edit {parent}’s email** Email on file: {email} / none. **New email** [Save email] [Close] | – |
| CH-71 | Email | Booking emails for this family go to the new address. If you already gave {parent} an invite code, it stops working when you save. Create a new one after that. The change log keeps your name and the time. | C |
| CH-72 | Email error | Enter a full email address, like name@example.com. / This is already the email on file. | – |
| CH-73 | Email saved | **{Parent}’s email is saved** An invite code made before no longer works. Create a new one. (The last sentence goes once a new code is made.) | C |
| CH-74 | Account made | **{Parent} now has a portal account** {Parent} changes the email in the account. Nothing was changed just now. | – |
| CH-75 | Effects, off, when the step still counts. Replaces the "no longer counts" and "can’t be booked" lines of CH-51 and CH-54, the booked list and CH-52 | The {Initial Assessment or screening} still counts as done for {child}: another one was attended, or the clinic marked it as done. | S |
| CH-76 | Effects, AAC off: another screening was attended | {child}’s screening request stays in Done, with the other screening that was attended. | C |
| CH-77 | Effects, AAC off: a new screening is already booked | {child}’s screening request goes back to Booked, with the new screening already booked. | C |
| CH-78 | Effects, AAC off: the request is withdrawn | {child}’s screening request leaves the AAC screening page, because there is a newer request or the parent’s data was erased. | C |
| CH-79 | Saved, only the number changed, and it is now empty | **Changed: no session number** {date, time}. No email was sent. | – |
| CH-80 | AAC card, screening not done and no request to show | The screening isn’t done yet. | S, with the card (CH-24) |
| CH-81 | CH-41, therapist | The clinic office can then choose what {child}’s family can book. (second sentence; the rest as CH-41) | S |
| CH-82 | CH-51, therapist | {Services} can’t be booked until one is attended, unless the clinic office makes an exception. (second sentence; the rest as CH-51) | S |
| CH-83 | CH-52, therapist | Cancel it, or ask the clinic office to book it again with an exception. (last sentence; the rest as CH-52) | S |
| CH-84 | CH-53, therapist | The clinic office can then choose what {child}’s family can book. (second sentence; the rest as CH-53) | S |
| CH-85 | CH-54, therapist | {child}’s screening request goes back to Waiting in AAC screening, so the clinic office can book a new time. (request sentence; the rest as CH-54) | C |
| CH-86 | Effects, off, therapist, when the step stops counting | Sessions with other therapists are not listed here. (after the booked list, or alone when it is empty) | – |
| CH-87 | CH-24 and CH-48, therapist | The clinic office books the first session. (in place of "You book the first session." and "and you book the first session"; CH-48 then has no [Book a session]) | S |
| CH-88 | CH-21, therapist | After the Initial Assessment is recorded as attended, the clinic office can choose what {child}’s family can book. | S |

## 9. What each screen reads and writes

This was the list for the build. The endpoints as built are in `architecture/api-contracts.md`. All of them are staff only, behind the second sign-in step, and a therapist sees only their own clients and sessions (CLAUDE.md cases 5 and 10).

| Screen | Reads | Writes |
|---|---|---|
| Clients | Page of clients by status and search: name, age, linked people's names, newest record, next session | Nothing |
| One client | Profile, linked people (**without** phone or no-account email), coming sessions, 3 newest past, steps done, services open, AAC request ID and status | One access-log row |
| Show phone, show email | `guardian_contact()`. The phone endpoint exists; the email needs one | Access-log row |
| Session history | To record, then one month at a time; filter by client | With a client filter, an access-log row |
| Record, change | The record's version, suggested number, effects | Attendance and number, in one request |
| Edit email | Email on file (logged) | New `contact_email` |
| Choose services | Services needing the choice, current state | Insert or end `client_eligibility` rows |

**What the build had to add (done: migrations 0029 to 0036, ADR 0053). Each item describes the site before the build:**

1. **Time check.** Refuse attendance before the session starts (ADR 0053, `SKILL.md` §5.33), in the database, with its own code.
2. **Undoing a completed step.** An attended assessment or screening writes `client_step_done`. Nothing takes it back when the record becomes "Didn't attend", so the family would still count as having done it. It needs a way to end a step that keeps the old row (§4.20), leaves a `marked_by_staff` step alone, and checks whether another attended session still supports it. `rule_prerequisite_done` must ignore an ended step. The table's one-row-per-service rule must allow doing it again.
3. **AAC request.** Today a Done request can't go back, and a Waiting one can't go to Done. A correction needs both moves, with the links to the old screening restored or cleared (`../aac-requests/spec.md` item 9). Closed and withdrawn requests don't move.
4. **One transaction** for attendance, number, step and request: all or nothing.
5. **Version check.** Save names the version she saw. Changed since: refuse, and return the latest for CH-60 or CH-61. `Idempotency-Key` on every save (§11.5), so "Try again" can't save twice.
6. **Effects come from the server:** services that need the step, booked sessions, unpaid ones. The page doesn't work them out.
7. **A recorded session can't be moved or cancelled.** Nothing sets the appointment to `completed`, so Move and Cancel still work on it, and cancelling leaves an attended seat on a cancelled appointment. Block both in the database and hide the buttons. With several seats (kept for later, §5.30), block once any seat is recorded.
8. **An unconfirmed session that was recorded:** the seat changes but the appointment stays `pending`. Set it right without sending a "confirmed" email, and check that no reminder goes out.
9. **`contact_email`:** an endpoint that works only while the parent has no account, writes the change log, and clears the undelivered-email flag (ADR 0025).
10. **`client_eligibility`:** endpoints to open and end a service (ADR 0053). The table exists.
11. **`/staff/book?client=`** chooses the family and the client first.
12. **Tests:** through the API, therapist 2 and a parent get "not found" for another's client, history and record; a parent can't record. Against the database: unpaid seat, too early, undo of a step, both request moves, move and cancel of a recorded session.

## 10. Questions

**Project owner: all decided 2026-12-19** (ADR 0053, `SKILL.md` §5.33)
1. **When a session may be recorded:** from its start time. "To record" lists it once it ends. Not chosen: only after it ends.
2. **What a family can book:** the clinic owner chooses on the client's page, with a reminder after the assessment is recorded. Not chosen: the site opens every service automatically, or the clinic books everything.
3. **Correcting an assessment or screening to "Didn't attend" when later sessions are booked:** allowed. The booked sessions are listed and stay booked. Not chosen: refuse until they are cancelled.

Still open below (`SKILL.md` §16.88 for Q83 to Q85); numbers are from `clinic-questions.md`.

**Clinic owner**
1. **Q83.** May you correct an attendance record at any time, however old? Until you decide, yes; the change log keeps the old one.
2. Please check the AAC and email lines tagged C. Q16 (missed sessions), Q41 (unpaid seats) and Q58 (inactive clients) are still open and show on these screens.

**Licensed SLP**
1. Session number (Q40, S11 to S16): does a missed session use one of the 24? Does each service count on its own? What happens after the last one? The draft: each service counts on its own, the number is suggested, and you can change it.
2. **Q84.** After the Initial Assessment, do you choose which services the family can book, as in `clinical/booking-rules.md` §2?
3. **Q85.** Does one attended AAC Screening open AAC Intervention (§16.29)?

## 11. States, focus and keyboard

| State | Clients | Client | History | Dialogs |
|---|---|---|---|---|
| Loading | Grey shapes, "Loading clients." announced | "Loading the client." | "Loading sessions." | Open at once with the name and time; Save is off until the version loads |
| Empty | CH-04, CH-07 | CH-12, CH-15 | CH-31, CH-34 | – |
| No match, not found | CH-05 | CH-09 | CH-09 for a wrong client | – |
| Error | CH-08, CH-68 | CH-08 | CH-08, CH-68 | CH-44, CH-45, CH-72 at the field; CH-67, CH-68, CH-69 |
| Saving, saved | – | CH-23, CH-73 | CH-46 to 48, CH-56 | CH-58, then closes |
| Changed meanwhile | – | Reloads after a save | Reloads after a save | CH-60, CH-61, CH-74 |
| Not sure | – | – | – | CH-59; answers stay |
| Offline | A new page shows the generic offline page (§9.10) | Same | Same | CH-62; answers stay in memory only, nothing on the device (§9.9); Save works again when back online |

- **Page:** focus starts on the heading. Then search, tabs, cards; or back link, Book, then the cards in reading order.
- **Dialog:** focus on its heading, then Close (X), the two answers (arrow keys), number, Save, Close. Focus stays inside. Esc closes. Focus returns to the button that opened it; after saving it goes to the "Saved" box, because that button may be gone.
- **Errors:** focus goes to the field in error, with the message tied to it. Problem boxes are announced and take focus.
- Switching between the two answers doesn't move focus; "What this changes" is announced politely.
- "Saving…" keeps the button focusable (`aria-disabled`) and ignores a second press.

## 12. Build notes

- Reuse the app's `Dialog`, `StatusChip` (`attended`, `noshow`, `payment`), `Skeleton`, `LoadError`, `Banner`, the link tabs and the boxes. No new component except the record dialog.
- In the mockup the change dialogs open on the new answer to show the effects. The real one opens on the current answer.
- Menu: "Clients" and "Session history" replace `/staff/soon?page=clients` and `hist`.
- The orange flags are for reviewers only. They never ship as screen text, and nothing tagged C or S ships as approved (§14).

## 13. What changed from 12-08

| Then | Now | Why |
|---|---|---|
| List rows | Cards | Option B, 12-09 |
| "Parents" | "Family" | Grandparents and other relatives can be linked (ADR 0051) |
| Record only | Also "Change", with its effects | A wrong "attended" opens later bookings |
| Attended only said so | Says what it completes | AR-171 |
| Number always asked | Only for services with a program | The others have no length |
| Unpaid row explained | Also offers screenshot and cancel | Those pages exist now |
| – | Links to move, cancel, AAC request; Book with the client chosen | Built since |
| – | What the family can book | Found missing: no page opens the next service |
| – | Record from the calendar's session details | Shortest path, AR-171 |

## 14. Checks

- **slp-content-check (designer's pass, 2026-12-19):** no diagnosis, result, promise or review; no fees or credentials; "Didn't attend" doesn't blame; person-first; "client" covers adults. Clinical lines are tagged S and wait for the licensed SLP.
- **Measured in the mockup, all states, both sizes:** no sideways scroll; every link, button and answer is at least 44 px; body text 16 px, only chips, flags and small labels 14 px (§13.4).
- **Clicked through:** record with no answer, record and save, flip a correction, close, empty email, choose services. Focus landed as in §11.
- **Colour:** no red or green; status is icon plus word. Pairs are the Option B safe pairs.
- **Not checked:** a screen reader, a real phone, 200% zoom, contrast measured by a tool, forced colours, the real app.
