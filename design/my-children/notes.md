# My children: options and notes

**Status:** three options for the owner to pick from. No spec yet. Made-up names only.
**Open:** `mockup.html`. The bar on top changes the view, the option and the state. Links and forms work.

**Goal:** a parent on a phone sees which children are linked and which wait for the clinic, adds a brother or sister in under two minutes, and knows what happens next.

## 1. The options

| | A. Cards | B. Plain list | C. One page |
|---|---|---|---|
| List | One card per child: status, next session, "Book for Mika" | One row per child: name and status | Grouped: Linked, Waiting for the clinic, Not approved |
| Details, edit | Details open in the card. Edit has its own page | All on the child's own page | No details for a linked child. Edit has its own page |
| Adding | One page, one send | Three steps: name, birth date and relationship, check | The form opens under the list |
| Taps from list to "sent", not counting typing | 2 | 4 | 2 |
| Good | Next session and booking at a glance. Shortest way to add | Shows least on a shared phone. Least on screen at once. Parent checks the details before sending | Everything in one place |
| Weak | Long page with four or more children. The form needs scrolling | Extra tap to see or do anything. More screens to build and test | Longest page. The form sits far down, under the children. No next session shown |

**Recommended: A.** Most families have one or two children, so cards stay short and answer the two likely questions: "when is the next session?" and "can I book yet?". The form is four fields and one optional one, so three steps add taps without making it easier.

One part of B can be added to A if the owner likes it: the "Check and send" step, which catches a wrong birth date before the clinic sees it. It costs one more tap.

"Add a child" is the filled button because it is this page's own action. "Book for Mika" is the outlined one; booking also has its own menu item.

## 2. Assumptions

- The list shows the everyday name and the first letter of the family name, as the booking page does. The full name and birth date show only after a tap.
- Birth dates are written day, month, year, to match "Mon 18 Jan 2027" elsewhere in the portal.
- "Nickname" is the stored preferred name. If empty, we show the given name.
- The relationship cannot be changed while waiting. The database lets a parent change only the names and birth date (migration 0007).
- A parent whose account is not linked yet is not offered "Add a child". Adding first would stop their invite code from working (`consume_invite()`).
- Nothing typed is kept on the phone (§9.9), so the form says so.

## 3. States and exact words

Every new sentence below needs clinic approval (**NEEDS CLINIC APPROVAL**) unless marked **COUNSEL** (**NEEDS COUNSEL REVIEW**). "Focus" is where the keyboard goes; "Says" is what a screen reader announces. Lia and Mika stand for the child's name.

### List

| State | Words | Focus | Says |
|---|---|---|---|
| Loading | Grey shapes | Stays | "Loading your children." |
| Could not load | **We couldn't load your children.** Check your signal or Wi-Fi, then try again. [Try again] | The message | The message |
| Account not linked yet | **Your account isn't linked yet.** Type the invite code from the clinic first. It links your account to your family's record, and your child shows here. [Type my invite code] | Page title | Title |
| No children now | **No children on your list.** Add a child you care for. The clinic checks each request before you can book. [Add a child] | Page title | Title |
| One linked | Mika H., Linked. Next session, date and time, service. [See this appointment] [Book for Mika] [Mika's details] | Page title | Title |
| Linked, nothing booked | Next session: None booked. [Book for Paolo] | Page title | Title |
| Several | Linked first, then waiting, then not approved | Page title | Title |
| Details of a linked child | Full name, Called, Birth date, You are the… Something not right? Message us and we'll correct it. | Stays on the button (A), page title (B) | Open or closed (A), title (B) |
| Waiting | Waiting for clinic. Sent Thu 17 Dec 2026. The clinic checks each request. You can book for Lia once the clinic confirms, and we'll email you then. [Edit Lia's details] [Withdraw request] | Page title | Title |
| Not approved | Not approved. The clinic didn't approve your request to add Tala. If you have a question, message or call us. [Message us on Messenger] [Call the clinic] | Page title | Title |
| Link ended | **A child is no longer linked to your account.** You can't see or book their sessions here now. If you have a question, message or call the clinic. (**COUNSEL** too) | Page title | Title |
| No connection on opening | The site's own offline page, with no names (§9.10) | As built | As built |

The "link ended" message gives no name on purpose: after a link ends, the account may no longer see anything about that child (§1.1).

### Adding

| State | Words | Focus | Says |
|---|---|---|---|
| Empty | **Add a child.** A brother, a sister or another child you care for. Fields: Child's given name (All given names, like Maria Lia. No middle name.), Child's family name, Nickname (optional) (The name you use every day. We show it in this portal.), Child's birth date (For example, 3 May 2021.), You are the child's… Mother, Father, Grandparent, Legal guardian, Other relative, Someone else | Page title | Title |
| Privacy note | **Why we ask for the birth date.** It helps the clinic tell children with similar names apart, and shows the services for your child's age. Please don't send a diagnosis, school or medical details here. [Read our privacy notice] (**COUNSEL**) | | Read in order |
| Before the button | The clinic checks each request. You can book for this child once the clinic confirms. [Send to the clinic] We don't save what you type until you send it. If you reload this page, you start again. | | Read in order |
| Typing | No errors while typing. Checked on Send | Stays | Nothing |
| Any errors | **Please check 2 things**, then a link to each | The summary | The summary |
| Given name empty | Type the child's given name. | From its link: the box | With the box |
| Family name empty | Type the child's family name. | The box | With the box |
| Birth date empty | Enter the child's birth date. | First wrong box | With the group |
| Part missing | Add the year of the birth date. | The missing box | With the group |
| Year not 4 numbers, or before 1900 | Type the year with 4 numbers, like 2021. | Year | With the group |
| Not a real date | 30 February 2024 isn't on the calendar. Check the day, month and year. | Day | With the group |
| Future date | This date is after today. Check the year. | Year | With the group |
| 18 or older | This form is for children under 18. To add an adult, message us and we'll help. (open question 8) | Year | With the group |
| No relationship | Choose how you are related to the child. | First choice | With the group |
| Already on this parent's list | **Lia is already on your list.** You don't need to send this again. If these are two different children, message us and we'll help. [See my children] | The message | The message |
| Too many requests | **Please wait before you send another.** You've sent several requests today. You can send this one after 3:40 PM. What you typed is still here. [Message us on Messenger] | The message | The message |
| No connection | **You're offline.** What you typed is still here. Send it when you're back online. Button looks off and does nothing | Stays | The line |
| Sending | Sending… | Stays on the button | "Sending to the clinic." |
| Not sure it was sent | **We couldn't tell if this was sent.** The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won't add Lia twice. [Try sending again] | The message | The message |
| Sent | **Sent to the clinic.** The clinic will check the details you sent for Lia. You can book once the clinic confirms, and we'll email you then. We may call or message you first. Salamat po! | The message, on the list | The message |

**Sent is the same for every child.** A child the clinic already knows gets the same words, the same screen and the same kind of wait as any other (ADR 0023). "Already on your list" looks only at children this parent can already see as linked or waiting. It never looks at ended, not-approved or other families' records.

### Editing and withdrawing a waiting child

| State | Words | Focus | Says |
|---|---|---|---|
| Edit | **Edit Lia's details.** You can change these until the clinic checks your request. Same fields. You are the child's: Mother. To change this, withdraw the request and send a new one. [Save changes] | Page title | Title |
| Saved | **Changes saved.** The clinic will check the new details. | The message, on the list | The message |
| The clinic was faster | **The clinic has already checked this request.** So your changes weren't saved. See your list for the answer, or message us if a detail is wrong. [See my children] | The message | The message |
| Withdraw | **Withdraw the request for Lia?** The clinic won't check it any more, and Lia will be off your list. You can add Lia again later. [Withdraw request] [Keep the request] | Page title | Title |
| Withdrawn | **Request withdrawn.** The clinic won't check it any more, and the child is off your list. | The message, on the list | The message |

Errors, offline, sending and "not sure" work as in Adding.

**Do the rules allow withdrawing?** The database does (a parent may end their own waiting request, reason `guardian_request`). `SKILL.md` does not say. See question 2.

## 4. Questions

### For the owner

1. **Which option: A, B or C?** Default: A.
2. **May a parent withdraw a waiting request?** Default: yes, with one confirm page.
3. **How long does "Not approved" stay on the list?** Default: 30 days, then it goes. It also goes once the same child is linked.
4. **Should an email tell the parent it was not approved?** Default: yes, a short one that says there is an update and asks them to sign in, with no child's name and no answer in the email. Until that is decided, the page promises no such email.
5. **How many requests may one account send in a day?** Default: 10. A large family fits, and it slows misuse.

### For the clinic

6. Is all the wording in section 3 right, above all "We may call or message you first"?
7. Who corrects a mistake in a linked child's name or birth date? Default: the parent messages, the coordinator corrects it.
8. How does an adult get added, such as a parent's own father, or the account holder (§16.35, §16.45)? Default: not in this form; they message the clinic. "Myself" is not offered. Counsel also has a part in §16.35.
9. Waiting requests are set to be deleted after 90 days (§16.27). Who makes sure each one gets an answer before then? Default: the coordinator's list shows the oldest first.

### For counsel

10. Is the birth date note right and complete?
11. Is the nameless "link ended" message right, and for how long? Default: 30 days. It matters most in custody cases (§16.28).
12. How long may we keep the details of a child whose request was withdrawn or never confirmed (§16.27)? Today the request is deleted after 90 days but the child's details stay. Default: delete both together.

## 5. Must be settled before the build

These came from reading the database. They are for the Chief AI and the developer.

1. **Possible Stop Condition: linking a child the clinic already holds.** §3.22 says this happens only by invite. But `create_invite()` needs a parent with no account, and `consume_invite()` sends anyone who already has one to staff. So a parent who already has an account cannot use an invite for a second child. Staff screen 23 ("Create an invite code for Nena") has the same problem. The parent's screens do not change either way.
2. **A parent could still open and edit a child after the request ends.** `is_own_pending_submission()` does not check for a live request. The `refused` migration should narrow it, so not approved, withdrawn and ended links give no access.
3. **"We'll email you then" is not true yet.** The `link_confirmed` email has no words and nothing in the API sends it. It must ship with this page, or the sentence comes out.
4. The routes for add, edit and withdraw do not exist. "We won't add Lia twice" needs the same `Idempotency-Key` as booking, and the key must be required.
5. The answer to "add" must take the same time whether or not the child matches a record.
6. If a parent edits while staff are looking, staff must confirm the newest details, and the match check runs again.
7. `GET /portal/children` needs the sent date, the not-approved state and, for "Mika's details", the full name, birth date and relationship. Load those three only on the tap.
8. "Book for Mika" needs the booking page to accept a child's ID in the address. The ID only (§2.4).
9. The API checks the date too. The database accepts a future birth date today.

## 6. Other design files to change after the pick

List only; nothing was changed.

- `design/app-shell/`: "My children" in the menu, phone and laptop.
- `design/parent-booking/spec.md`: opening with a child already chosen, and what "See my children" and "Add another child" open.
- `design/staff-dashboard/`: screen 21 says parents see nothing until the link is confirmed, but they see what they sent. Screen 23's invite button (section 5, item 1). How refused and withdrawn requests look to staff.
- `design/booking-emails/spec.md`: words for "link confirmed", and for "not approved" if the owner says yes.
- `design/parent-account/`: what a parent sees after the invite code, and the "not linked yet" case.

## 7. What was checked

| Check | Result |
|---|---|
| All 31 states in all 3 options (93 screens), 390 and 320 px wide | No sideways scrolling |
| Every link, button and box at those widths | At least 44 × 44 px |
| Text contrast, all 93 screens at 390 px | Lowest 4.88 to 1 (needs 4.5) |
| Text size | 16 px or more, except status labels, "Family portal" and approval tags at 14 px |
| Focus after each action, run by script: open, send empty, error links, send, same child twice, edit, withdraw, B's steps and Change | Went where section 3 says |
| Wrong date parts | Only the wrong box is marked |
| `slp-content-check` | No clinical claim, promise, review or invented fact. Nothing for the SLP to approve. Clinic and counsel tags are on the screens |

**Not checked:** a real phone, a slow connection, a screen reader, zoom to 200%, or tabbing through by hand. Contrast of borders was not measured again; it relies on the brand's earlier figures. The saved `mockup.html` was never opened as a file: the browser tool blocks local files and there was no local server. The same code was loaded into a blank page instead, with each later edit made in both places.

## 8. Screenshots

The browser tool could not save into this folder. The 21 pictures are in `C:\Users\SOIT\Desktop\Love Faith Hope Speech Therapy\.playwright-mcp\`, named `my-children-*.png`, and belong in `screens/` here. Names with "full" show the whole scrolling page; the others are exactly 390×844 or 1366×900.
