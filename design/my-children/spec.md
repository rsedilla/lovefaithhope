# My children: spec for the developer

**Status:** final design of option A (ADR 0051, project owner, 2026-12-17). The wording is not approved yet.
**Look:** `mockup.html` in this folder, option A. The clinic's side is in `../staff-dashboard/child-links-spec.md`. The two ship together (ADR 0051 Decision 8).
**Rules:** FR-21, FR-35; `SKILL.md` §1.1, §1.6, §2.4, §3.20–3.23, §8.9, §9.9, §9.10, §11.5, §13. This file adds no rule.

**Tags.** `C` = `NEEDS CLINIC APPROVAL`. `K` = `NEEDS COUNSEL REVIEW`. Show tags on staging, never to families.
**Placeholders.** `{child}` is the nickname, or the given name if there is none. `{initial}` is the first letter of the family name.

## 1. Pages

Route names are suggestions. An ID goes in the query string only (§2.4).

| Page | Route | Primary action |
|---|---|---|
| List | `/portal/children` | Add a child |
| Add | `/portal/children/add` | Send to the clinic |
| Edit a waiting request | `/portal/children/edit?id=` | Save changes |
| Withdraw a waiting request | `/portal/children/withdraw?id=` | Withdraw request |

- "My children" comes after "Book a session" in the menu, on phone and laptop, with the two-people icon.
- Edit and Withdraw exist only for a waiting request. For any other ID, including another family's, show MC-13. It must look the same in every case.
- An account that is not linked yet sees MC-05 only, with no "Add a child", on the list and on the Add page. Adding first would stop the invite code from working (`consume_invite()`).

## 2. The list

**Order:** linked, then waiting, then not approved. Inside each group, by name. The "link ended" box sits above the cards.

**Card.** Name, status chip (icon and word, neutral colours, §13.6), then the content for its state. One column on phones, two on laptops.

| ID | When it shows | Final wording | Tag |
|---|---|---|---|
| MC-01 | Page title; browser title | **My children**; "My children \| Love Faith Hope" | C |
| MC-02 | Button on top | Add a child | C |
| MC-03 | Loading, for screen readers; grey shapes on screen | Loading your children. | C |
| MC-04 | The list could not load | **We couldn't load your children.** Check your signal or Wi-Fi, then try again. [Try again] | C |
| MC-05 | Account not linked yet | **Your account isn't linked yet.** Type the invite code from the clinic first. It links your account to your family's record, and your child shows here. [Type my invite code] | C |
| MC-06 | Linked account, nothing to show | **No children on your list.** Add a child you care for. The clinic checks each request before you can book. [Add a child] | C |
| MC-07 | Linked: chip and lines | Linked. "Next session" with date, time, service and online or face-to-face. None: "Next session: None booked." | C |
| MC-08 | Linked: actions | See this appointment (only with a next session) · Book for {child} · {child}'s details | C |
| MC-09 | Details open in the card | Full name · Called · Birth date · You are the child's… Then: "Something not right? Message us and we'll correct it." | C |
| MC-10 | Waiting: chip and text | Waiting for clinic. "Sent {weekday, date}. The clinic checks each request. You can book for {child} once the clinic confirms, and we'll email you then." | C |
| MC-11 | Waiting: actions | Edit {child}'s details · Withdraw request | C |
| MC-12 | Not approved: chip, text, actions | Not approved. "The clinic didn't approve your request to add {child}. If you have a question, message or call us." [Message us on Messenger] [Call the clinic] | C |
| MC-13 | Edit, withdraw or details opened for something that isn't there | **We couldn't find that.** It may have changed. See your list for the latest. [See my children] | C |
| MC-14 | The clinic ended a link | **A child is no longer linked to your account.** You can't see or book their sessions here now. If you have a question, message or call the clinic. | C K |
| MC-15 | Details could not load | We couldn't load the details. [Try again] | C |

**Rules**
- **Not approved** shows for 30 days from the answer (a setting), or until that child is linked, whichever is first. It has no reason and no date of the answer.
- **MC-14 has no name on purpose.** After a link ends, the account may see nothing about that child (§1.1). It shows for 30 days (default, for counsel). Two ended links still show one box. It does not show when the parent withdrew the request.
- **Details** load on the tap, not with the list. The button has `aria-expanded`.
- A child linked directly by the clinic is an ordinary linked card. In one step the waiting card goes and the linked card appears: never both, and never "Not approved" in between. The name is now the one in the clinic's record, so a spelling can change. Nothing explains why.
- The list loads when the page opens and after an action. It does not refresh by itself.
- Offline on opening: the site's `/offline` page, with no names (§9.10).

## 3. Add and edit

Birth dates are written day, month, year. "Book for {child}" opens `/portal/book?child=` with the ID.

| ID | Where | Final wording | Tag |
|---|---|---|---|
| MC-20 | Title and line | **Add a child.** A brother, a sister or another child you care for. | C |
| MC-21 | Given name | Label: Child's given name. Help: All given names, like Maria Lia. No middle name. | C |
| MC-22 | Family name | Label: Child's family name | C |
| MC-23 | Nickname | Label: Nickname (optional). Help: The name you use every day. We show it in this portal. | C |
| MC-24 | Birth date | Group label: Child's birth date. Help: For example, 3 May 2021. Boxes: Day, Month, Year | C |
| MC-25 | Relationship | Group label: You are the child's… Choices: Mother, Father, Grandparent, Legal guardian, Other relative, Someone else | C |
| MC-26 | Privacy note | **Why we ask for the birth date.** It helps the clinic tell children with similar names apart, and shows the services for your child's age. Please don't send a diagnosis, school or medical details here. [Read our privacy notice] | C K |
| MC-27 | Above the button | The clinic checks each request. You can book for this child once the clinic confirms. | C |
| MC-28 | Button; under it | Send to the clinic. "We don't save what you type until you send it. If you reload this page, you start again." | C |
| MC-29 | Edit: title, line, button | **Edit {child}'s details.** You can change these until the clinic checks your request. [Save changes] | C |
| MC-30 | Edit: relationship, as text | You are the child's: {relationship}. To change this, withdraw the request and send a new one. | C |
| MC-31 | Back link, Add, Edit and Withdraw | My children | C |

**Field rules.** Check on Send, never while typing. Trim spaces at both ends.

| Field | Needed | Rule |
|---|---|---|
| Given name, family name | Yes | 1 to 80 characters. Any letters, hyphens, apostrophes. No pattern check |
| Nickname | No | Up to 80 |
| Day, Month, Year | Yes | Number boxes (`inputmode="numeric"`), month as a list. A real date, 1900 or later, not after today in Manila, and under 18 today |
| Relationship | Yes | None chosen at first. "Myself" is not offered (§16.35, §16.45) |

Boxes use `autocomplete="off"`: this is the child's data, not the parent's. Paste works everywhere. The API checks every rule again; the database accepts a future date today.

### Errors

Each error sits above its field with the alert icon, tied to it with `aria-describedby` and `aria-invalid`. Only the wrong date box is marked.

| ID | When | Final wording | Focus from the summary | Tag |
|---|---|---|---|---|
| MC-40 | Any error, at the top | **Please check 1 thing** / **Please check {n} things**, then a link to each | The summary itself | C |
| MC-41 | Given name empty | Type the child's given name. | Box | C |
| MC-42 | Family name empty | Type the child's family name. | Box | C |
| MC-43 | Any name over 80 characters | This is too long. Use 80 letters or fewer. | Box | C |
| MC-44 | Birth date empty | Enter the child's birth date. | Day | C |
| MC-45 | Part missing | Add the {day, month or year} of the birth date. | Missing box | C |
| MC-46 | Year not 4 numbers, or before 1900 | Type the year with 4 numbers, like 2021. | Year | C |
| MC-47 | Not a real date | {date} isn't on the calendar. Check the day, month and year. | Day | C |
| MC-48 | After today | This date is after today. Check the year. | Year | C |
| MC-49 | 18 or older | This form is for children under 18. To add an adult, message us and we'll help. | Year | C |
| MC-50 | No relationship | Choose how you are related to the child. | First choice | C |

### Sending

| ID | When | Final wording | Tag |
|---|---|---|---|
| MC-51 | Sending: button; screen reader | Sending…; "Sending to the clinic." Saving: Saving…; "Saving your changes." | C |
| MC-52 | Sent, on the list | **Sent to the clinic.** The clinic will check the details you sent for {child}. You can book once the clinic confirms, and we'll email you then. We may call or message you first. Salamat po! | C |
| MC-53 | Already on this parent's list, linked or waiting | **{child} is already on your list.** You don't need to send this again. If these are two different children, message us and we'll help. [See my children] | C |
| MC-54 | Over the daily limit | **Please wait before you send another.** You've sent several requests today. You can send this one after {time}. What you typed is still here. [Message us on Messenger] | C |
| MC-55 | Offline with the form open | **You're offline.** What you typed is still here. Send it when you're back online. | C |
| MC-56 | No clear answer, adding | **We couldn't tell if this was sent.** The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won't add {child} twice. [Try sending again] | C |
| MC-57 | No clear answer, editing | **We couldn't tell if your changes were saved.** What you typed is still here. Check your signal or Wi-Fi, then try again. [Try saving again] | C |
| MC-58 | The API clearly refused, no better text | **This wasn't sent.** What you typed is still here. Try again, or message us and we'll help. Editing: "Your changes weren't saved." | C |
| MC-59 | Edits saved, on the list | **Changes saved.** The clinic will check the new details. | C |
| MC-60 | Edit, but the clinic has answered | **The clinic has already checked this request.** So your changes weren't saved. See your list for the answer, or message us if a detail is wrong. [See my children] | C |

- **MC-52 is the same for every child**, with the same screen and the same wait, whether or not the clinic holds a record (ADR 0023, §3.22).
- **MC-53** looks only at children this parent sees now as linked or waiting. It never looks at ended, not-approved or other families' records, because that would tell the parent something.
- **MC-54:** 10 requests per account in 24 hours (a setting, ADR 0051 Decision 5). Withdrawn ones count. Edits don't. `{time}` comes from `Retry-After`, in Philippine time. If it falls on the next day, write "{time} tomorrow".
- **Retrying** follows the key rules of `../parent-booking/spec.md` §4: same `Idempotency-Key` while the answers are unchanged, a new one after a change or a clear answer.
- Say "wasn't sent" or "weren't saved" only when the API refused. Otherwise use MC-56 or MC-57.
- Nothing typed is stored on the phone (§1.6, §9.9). If the session ends, the parent signs in and starts again.

## 4. Withdraw

| ID | When | Final wording | Tag |
|---|---|---|---|
| MC-70 | Confirm page | **Withdraw the request for {child}?** The clinic won't check it any more, and {child} will be off your list. You can add {child} again later. Only when {child} has an open AAC screening request, after that line: "Your AAC screening request for {child} will be withdrawn too." (ADR 0052; `../aac-requests/spec.md` §11 item 2) [Withdraw request] [Keep the request] | C |
| MC-71 | Working: button; screen reader | Withdrawing…; "Withdrawing the request." | C |
| MC-72 | Done, on the list | **Request withdrawn.** The clinic won't check it any more, and the child is off your list. | C |
| MC-73 | The clinic has answered | **The clinic has already checked this request.** So it can't be withdrawn here. See your list for the answer, or message us. [See my children] | C |
| MC-74 | No clear answer | **We couldn't tell if the request was withdrawn.** Check your signal or Wi-Fi, then try again. [Try withdrawing again] | C |
| MC-75 | Offline | **You're offline.** You can withdraw this when you're back online. | C |

## 5. Focus and announcements

| Moment | Focus goes to | Announced |
|---|---|---|
| A page opens | Page title | Title |
| Loading | Stays | MC-03, politely |
| Errors on Send | The summary (MC-40) | Summary, as an alert |
| A link in the summary | The box in the table above | Box with its error |
| MC-04, MC-53, 54, 56, 57, 58, 60, 73, 74 | The message | As an alert |
| MC-52, 59, 72 | The message, above the list | As a status |
| Sending, saving, withdrawing | Stays on the button, which ignores a second press (`aria-disabled`) | Once, politely |
| Going offline or online | Stays | MC-55 or MC-75, politely, once |
| Details open or close | Stays on the button | Expanded or collapsed |

Targets at least 44 × 44 px, links in a sentence too (§13.4). Text 16 px, chips 14 px. Colours only from the mockup's tokens.

## 6. What each part needs from the API

The API design is the developer's.

| Part | Needs |
|---|---|
| List | For each child: ID, name to show, state (linked, waiting, not approved), sent date, next session. Whether the account is linked at all. Whether a link ended in the last 30 days, with no name |
| Details | Full name, nickname, birth date and relationship, for one linked child, on request |
| Add | Create, with a required key. Clear answers for: sent, already on the list, too many (with the time), wrong field (which one) |
| Edit, Withdraw | Allowed only while waiting. Clear answers for: done, already answered, not found. Required key |
| Booking | `/portal/book?child=` chooses that child only if it is linked to this parent. Otherwise the page opens as normal, with no hint |

**Must be true before this ships**
1. "Add" answers the same, and takes the same time, with or without a matching record.
2. Refused, withdrawn and closed requests give the parent no access to the child, in the database too (ADR 0051 Decision 8). `is_own_pending_submission()` does not do this today.
3. Closing the request as a duplicate and linking the clinic's child happen together or not at all.
4. The "linked" email works, because MC-10 and MC-52 promise it. Words: `../booking-emails/spec.md` §6.7.
5. An edit made while the clinic is looking counts: the clinic can confirm only the newest details.

## 7. Settled here

| Open in `notes.md` | Now |
|---|---|
| "Check and send" step | Not used (owner) |
| Relationship while waiting | Not editable; withdraw and send again |
| Words for "couldn't tell" on edit and withdraw, for a clear refusal, and for something not found | MC-57, 58, 74, 13 |
| Withdraw after the clinic answered | MC-73 |
| Do withdrawn requests count to the limit | Yes |
| Name differs after a direct link | Show the clinic's record, explain nothing |
| What "See my children" opens | The list |

**Still open, with the default used here**

| Question | For | Default |
|---|---|---|
| All wording; "We may call or message you first"; how soon a request is answered (`clinic-questions.md` 68) | Clinic | As written. No time is promised |
| Who corrects a linked child's name or birth date (67–69) | Clinic | The parent messages, the clinic corrects |
| MC-26, MC-14 and its 30 days | Counsel | As written |
| How long to keep the details of a withdrawn or never-answered request (§16.27) | Counsel | Delete them with the request |

## Change history

| Date | Change | By |
|---|---|---|
| 2026-12-17 | First version, option A (ADR 0051) | UI/UX & Content Designer |
| 2026-12-18 | MC-70: line for a child with an open AAC screening request (ADR 0052) | UI/UX & Content Designer |
