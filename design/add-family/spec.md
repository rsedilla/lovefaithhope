# Add a family, and correct its details: spec

Status: **ready to build (2026-12-21).** The project owner chose Option A (ADR 0054, `SKILL.md` §5.34). Wording tagged C, S or K still waits for the clinic, the SLP or counsel and doesn't ship as approved. **The page isn't used on the live site until §16.84 and §16.89 are answered.** Launch 2, coordinator and admin only.

- Mockup: `mockup.html`, "Mockup: option and state" list. Option A comes first; B and C are kept for the record. All names are made up (§1.3).
- Options and research (§13.14): `options.md`, `research-comparison.md`. ADR 0054 wins where they differ.
- Checked against migration `0037_add_family.sql` as it stood on 2026-12-21. "The database" below means that file.
- User: the clinic owner, often on the phone with a parent.
- Changed 2026-12-22: ADR 0055 Decision 13 (`SKILL.md` §3.17). Correcting the name of an adult who is their own contact now changes the contact's name too (section 4, AF-88).
- Changed 2026-12-23: Move and Cancel say so when a contact's link to the client has ended (`SKILL.md` §8.25; AF-134, section 10.3).

## 1. Pages and where they link

| Page | Address | Opens from | Main action |
|---|---|---|---|
| Add a family | `/staff/clients/new?from=clients` or `from=book` | Clients, Book for a family | Save and book a session |
| Add another child | `/staff/clients/new?guardian=&from=` | Client's page, on a contact | Save and book a session |
| Add another parent or guardian | `/staff/clients/new?client=` | Client's page, end of Family | Save |
| Edit name and birth date; Edit name and phone | Dialogs, no address | Client's page | Save |

- The address holds IDs only. For another child, `from` is the ID of the client's page she came from. Typed names, emails, phones and search words never go in the address (§2.4), storage (§9.9) or a log (§10.8).
- The search words are **not** carried over to the new page. Every page change here is a full load, so carrying them would need the address or storage.
- Match screens are states of the same page, not new addresses. The browser's Back button there leaves the page, so it shows the leaving question (§8). "Back to what you typed" returns to the filled form.

**Ways in**

| From | What she sees |
|---|---|
| Clients | "Add a family" beside the title, always |
| Clients, search finds nobody | The same button in the "no match" box, with "Look in inactive" |
| Clients, none yet | AF-03 replaces CH-04 of `../clients-history/spec.md` |
| Book for a family, nobody matches, or no families yet | AF-04 or AF-05, with "Add a family" |
| Client's page | "Add another child for {contact}" on each contact; "Add another parent or guardian" once, at the end of Family |

**Ways out**

| She does | She lands on |
|---|---|
| Save and book a session | `/staff/book?client=&guardian=`, family and client chosen, at "Service", with AF-60 |
| Save only | `/staff/clients/client?id=`, with AF-61 |
| Save, after adding a parent or guardian | The same client's page, with AF-62 |
| Back | "All clients", "Book for a family", or the client's name, by where she came from |

`guardian=` is new on the booking page. Without it, booking picks the contact who has an account first, which can be the wrong parent. The "saved" box needs a flag with no personal data in the address (like `added=1`); remove it from the address once shown, so a reload doesn't repeat it.

## 2. The page

One column, 760 px at most. Order: summary of errors (when there are any), Contact, Client, the check (§5, only for a contact with an account), the privacy place, the buttons.

| # | Box | Type | Needed | Rules |
|---|---|---|---|---|
| 1 | Who is the contact for this client? | Radio: Mother, Father, Grandparent, Legal guardian, Other relative, Someone else, and "No one else. The client is an adult and is the contact." | Yes | Nothing chosen at first |
| 2 | Contact's full name | text | Yes, hidden for "No one else" | 160 letters |
| 3 | Email | `email`, `inputmode="email"`, no capitals, no spell check | Yes, unless box 4 is ticked | Trimmed, lower case. Shown large below, to read back (§7) |
| 4 | This family has no email | Tick box | No | Ticked: hides box 3, shows AF-21, makes box 5 needed. The typed email comes back if unticked, and isn't sent while ticked |
| 5 | Phone | `tel` | Only with box 4 ticked | See below |
| 6 | First name; Family name | text | Yes | 80 letters each |
| 7 | Birth date | Day and year `inputmode="numeric"`; month a list | Yes | Real date, not after today in Manila. The age shows below |

- **`autocomplete="off"` on every box.** These are another person's details, so the browser must not offer hers or the last family's. Pasting always works.
- **Phone.** Accept spaces, dashes and brackets. `09…`, `639…` and `+639…` become `+639…`; a landline such as `02…` becomes `+632…`; any other number must start with `+` and have 8 to 15 digits. Show it back in the everyday form.
- **Labels and hints are always visible**, never only inside the box.
- Boxes 1 to 5 are asked in any order. Nothing is checked until she leaves a box she has typed in, or presses a save button. An empty box shows no error before Save.
- **Email typing mistakes.** A short list kept in the code (such as gmial.com, gmail.con, yaho.com). It suggests; it never blocks. The check happens on the phone or laptop; no address goes to another service.
- "Save only" is an outlined button; "Save and book a session" is the filled one.
- **Not asked** (ADR 0054 Decision 8): nickname, address, health details, the reason for coming, a note. No free-text box.

**Errors.** Save with something missing: the summary (AF-40) gets focus. Each line is a link to its box. Each box shows its own error under its label. Nothing typed is cleared. No error moves the page while she is typing.

## 3. Match screens

On Save, the API looks for likely matches before saving. With none, it saves. With any, nothing is saved and a match screen opens. Only a coordinator or admin sees this, and each match shown is logged (§10.5). **Nothing is merged or linked unless she chooses it.**

**Order when there is more than one kind:** first the child (a client on record or a waiting request), then the contact. Her first answer often settles the second.

**More than one of the same kind:** a list (AF-33, rows AF-114 to AF-116), each with "Compare". Compare opens the matching screen; its Back (AF-112) returns to the list.

### 3.1 The child

| Match | Choice | What it does |
|---|---|---|
| **Client on record:** same full name and birth date | Use this client (main) | Saves nothing she typed. Goes on with that client and the contact already on record. With several contacts, the booking page asks which. An inactive client, or one with no contact, opens the client's page instead of booking |
| | Add {contact} to {child}'s family | Saves the new contact and link, for the client on record. If the contact also matches someone: §3.2 next |
| | This is a different child, then Save as a new client | Continues as a new client. AF-35 warns that two clients will look the same |
| **Waiting request:** a parent asked for this child | Open the request (main) | Opens that request, not only the list: `/staff/child-links?request=`. What she typed is lost, and AF-36 says so first |
| | This is a different child, then Save as a new client | Continues. The request stays waiting |

### 3.2 The contact

Same email (on file, or the account's) or same phone. The table marks which one is the same. For an account, only the email **she typed** and the words "same" or "different" are shown, never another address.

| Match | Choice | What it does |
|---|---|---|
| **No account** | Add {child} to {contact}'s family (main) | Saves the client, linked to the contact on record. That contact's name, email and phone stay as they are (AF-37) |
| | Open {other child}'s page | Saves nothing. Asks the leaving question |
| | This is a different person, then Save as a new contact | Saves a second contact with the same email or phone. AF-38 says both get the emails |
| **Has an account, new child** | Add {child} to {contact}'s account | Needs the check in §5 |
| | This is a different person, then Save as a new contact | AF-39: the new contact can't sign up with that email |
| **Has an account, child on record, not linked to each other** | Use {child} without adding {contact} (main) | §3.22 still needs that parent's own request. AF-34 says what to ask the parent to do. It also appears when only the phone matches |
| | This is a different person, then Save as a new contact | Saves the new contact for the client on record. AF-39, or AF-38 when only the phone is the same |
| **Already linked to each other, another name** (account or not) | This is a different person, then Save as a new contact | Title as AF-37: {contact she typed} may already be in your records. No "Add" button, no check, and no "stay as they are" line for an account holder. AF-38 or AF-39. Two parents may share a phone |

**Already linked to each other, and the name is the same too:** no question. She goes on with that client and contact.

**An adult who is their own contact** (`SKILL.md` §5.34, ADR 0054 Decision 11): when the contact on record has a different name, there is no "Add" button, no check and no "stay as they are" line, only "This is a different person". The same where AF-34 would show. With the same name, the table above applies, with the words AF-130 to AF-133 in place of the child wording. If the contact was renamed while the match screen is open: AF-128.

**Before a contact on record is used,** AF-127 stands above the "Add" button and says who they will be saved as. It is on the contact match screen only. When a contact on record is added to a client found as a match, the comparison table shows the relationship instead.

**AF-34 without "This is a different person"** appears only after the API refused the save because that parent's own request is needed (`request_needed`).

### 3.3 Rules for the build
- Save sends the matches she has already answered "different" for. The API checks again; a **new** match opens a match screen instead of saving.
- The button she pressed first (book, or save only) is kept through the match screens. The line under the buttons says what opens next (AF-32).
- An answer is forgotten when she goes back and changes a box that the match was found by.
- The comparison table is stacked on a phone: each detail's name and its "Same" or "Different" sit above the two values. "Different" is blue with an info icon, not a warning.

## 4. The adult who is their own contact

- "No one else. The client is an adult and is the contact." hides the contact's name. The database makes the contact's name from the client's. Email and phone stay.
- Under 18 today: AF-47. Nothing is saved. She chooses a parent or guardian.
- Client's page: the relationship reads "The client." The add links read "Add a child for {name}" and **"Add another contact"**, not "parent or guardian".
- That page asks "Who is this person to {name}?" with the hint AF-72. There is no "son", "daughter" or "husband" in the database list, so "Other relative" covers them.
- **One person, one name** (ADR 0055 Decision 13, `SKILL.md` §3.17). Correcting the client's name also changes the contact's name and, if the contact has an account, the account's display name, so the same-name rule of ADR 0054 Decision 11 keeps holding. After saving the client's name, AF-88 says so. There is no link to the contact dialog. *Changed 2026-12-22 by ADR 0055 Decision 13: before, the two names were corrected apart and AF-88 said the contact's name wasn't changed.*
- A corrected birth date that makes this client under 18 is allowed. AF-89 asks for a parent or guardian.

## 5. A new child for a parent with an account

The same check as the direct link (`../staff-dashboard/child-links-spec.md` CL-46 to CL-49), in a "Check the parent" card. It appears on "Add another child" for that contact, and on the match screen.

1. The box AF-50 says to use a number already on record. "Show {contact}'s number" is a logged read. The number shows in the everyday form (0917 …); with none, or when it doesn't load: AF-119.
2. The tick box AF-51 names the parent, the child and the relationship. For "Someone else", and before a relationship is chosen: AF-52 ("may act for"). For an adult who is their own contact: AF-113, with AF-131 to AF-133 in place of the child wording.
3. **Never ticked in advance.** Cleared when the relationship, the child's name or the birth date changes.
4. Save without the tick: AF-53. The database refuses it too.
5. AF-54 says what is kept; AF-55 what the parent will see. No email goes out.

How the clinic checks a caller is open (§16.84, clinic question 90). The words don't invent a method.

## 6. Corrections on the client's page

| What | Who can be corrected | How |
|---|---|---|
| Client's first name, family name, birth date | Every client the clinic holds | "Edit name and birth date", under the name |
| Contact's name and phone | Only a contact with **no** account | "Edit name and phone" |
| Contact's email | Only a contact with no account | "Edit email", as built (CH-70 to CH-74) |
| Contact with an account | Nothing here | AF-84 instead of the links |

- Both dialogs open filled in, with the same rules and errors as §2, but no AF-40 summary: focus goes to the first wrong box. Contact details are read only when the dialog opens, and that read is logged (AF-125 while loading, AF-126 if it doesn't load).
- **No way left to reach them.** No email on file and the phone emptied: AF-87. The reverse can't happen, because an email can be changed but not emptied.
- **No change made:** the dialog closes with no "saved" box.
- **Changed meanwhile (409):** the dialog stays open, AF-90 takes focus, and the boxes show the latest. Her own typing isn't saved. She can change it again.
- **The contact signed up meanwhile:** AF-91, with Close only.
- Every correction is in the change log with her name and the time. No email goes out.
- When the client is linked to a parent's account, that parent sees the corrected name and birth date.

**Booked sessions that no longer fit.** After a birth-date change is saved, the client's page shows AF-81 and marks each session in "Upcoming" with AF-82 and the reason, with Move and Cancel.
- The mark stays until the session is moved, cancelled or has ended, so closing the page loses nothing.
- Not listed: cancelled and past sessions, and sessions booked with an age exception.
- **Nothing is moved or cancelled by itself** (ADR 0054 Decision 10). One still waiting for payment or an answer can't be confirmed: AF-83.
- The age used is the age on the day of the session, as in booking.

## 7. No email

| Where | What she sees |
|---|---|
| Add a family | AF-21, when the box is ticked |
| Book for a family, with the family chosen | AF-64, with "Add an email" |
| Booked | AF-65, in place of "An email is on its way" |
| Moved, Cancelled | AF-105, AF-108 |
| Client's page, on the contact | AF-66, with "Add an email" |

"Add an email" opens the client's page with the email dialog. How the clinic sends the Zoom link by itself is open (clinic question 89). An invite code for a contact with no email works with any email address the family signs up with, so the panel must not say "the email on file" for them.

## 8. Saving, leaving and trouble

| State | What happens |
|---|---|
| Loading (another child, another parent) | Grey shapes; "Loading the family." announced. No form until it is loaded. If it doesn't load: AF-118 |
| Saving | Both buttons are replaced by "Saving…". The boxes can't be changed. No second press |
| Not sure if saved | AF-56. "Try again" sends the same request with the same key, so one family is made. If she edits first, it is a new request; a family already saved then shows up as a match |
| Offline | AF-57, in a box just above the buttons, on the form and on the match screens. The save buttons are off; what she typed stays on the screen |
| Server refused | AF-58. Nothing saved, everything stays typed |
| Too many tries | These routes have no rate limit, so there is no message of its own; AF-58 covers it |
| Signed out | As everywhere: the sign-in page opens, and what she typed is lost. Switch the leaving question off first. Never keep the typing on the device to avoid this (§9.9) |
| Therapist | AF-59 (403). No "Add a family" button, no add links, no edit links on any page |
| Contact or client not found | The site's "not found" page, the same for "doesn't exist" and "not allowed" |

**Leaving.** Once anything is typed, Back, a menu link or the browser's Back asks AF-70. Closing or reloading the tab shows the browser's own question, whose words can't be changed. The question is off after a save. **Nothing typed is remembered** after leaving: not in the address, storage, the offline cache or a log. `useLeaveGuard` from `RecoveryCodes.tsx` fits, once its title and "stay" label can be set.

## 9. The privacy notice

A marked place stands between the last card and the buttons: AF-30, `NEEDS COUNSEL REVIEW`. It has no tick box, no link and no legal words yet, because whether the clinic must tell, read out or record something is the question (§16.89, clinic questions 86 and 87). Build it as its own block, so the final words, or a tick box, can go in without moving the page. The placeholder text never reaches the live site.

## 10. The booking pages and the calendar

### 10.1 "Comes in a later update" texts in `Booking.tsx`

| Line | Now | Change |
|---|---|---|
| 50 | `EMAIL_LATER` | Remove the constant |
| 563 | No match; no families yet | AF-04, AF-05, with the "Add a family" button |
| 844 | Under the Book button | With email AF-100, without AF-101. Keep the change-log sentence |
| 914 | Booked | With email AF-102, without AF-65 |
| 835, 863 | Payment, for a family with no account | AF-103; for a therapist AF-123. The last "later" sentence goes |
| 835 | Payment, under the chosen service, for a family with an account | AF-124 |
| 863 | The general payment note beside the form, for every other case | AF-111: the family or the clinic can add the screenshot (`SKILL.md` §5.24, ADR 0046 Decision 3). For a therapist AF-122, because only the office adds it for a family and approves it (§5.25) |
| 1093, 1188 | Moved; Move form | With email AF-104 and AF-106, without AF-105. Link ended: section 10.3 |
| 1225, 1289 | Cancelled; Cancel form | With email AF-107 and AF-109, without AF-108. Link ended: section 10.3 |
| 1093, 1188, 1225, 1289 | Move and Cancel, a therapist who no longer sees the contact | AF-129. The API answers "unknown", never "no email" |

- **Say "An email is on its way", never "sent".** The page can't know that it arrived.
- With several families in one session, use the line for each: one may have an email and another not.
- The API must tell these pages whether each contact has an email: yes or no, never the address.
- "Add payment screenshot" on the Booked page opens `/staff/payments/add?seat=`.

### 10.2 The "Now" label on the phone calendar
"Now" breaks because only 44 px are left for it. The hour stays on the first line and the label sits **under it, on one line**.

- `.day-grid li`: first column `4.5rem` instead of `64px`, so it grows with larger text.
- `.hr`: `padding: 10px 6px 0 12px`, stacked, left-aligned, 2 px apart.
- `.now-tag`: `white-space: nowrap; padding: 0 7px`.
- The navy line at the left of the row stays. Screenshot 30.

### 10.3 Move and Cancel: which line each contact gets
Added 2026-12-23 (`SKILL.md` §8.25). Check each seat that isn't cancelled, from the top; the first row that fits decides.

| # | What the API says about that seat's contact | Move form | Moved | Cancel form | Cancelled |
|---|---|---|---|---|---|
| 1 | Not known to this user (a therapist who no longer sees the contact) | AF-129 | AF-129 | AF-129 | AF-129 |
| 2 | Known, and the link to that seat's client has ended, **with or without an address** | AF-134 | AF-134 | AF-134 | AF-134 |
| 3 | Known, linked, no address on file | AF-105 | AF-105 | AF-108 | AF-108 |
| 4 | Known, linked, has an address | AF-106 | AF-104 | AF-109 | AF-107 |

- **The API must tell rows 2 and 3 apart:** link ended yes or no, as well as email yes or no. Never the address, or why the link ended.
- **One AF-134 line for each contact and client,** not for each first name. One parent can be linked to one client in the session and no longer to another; that parent then gets row 4 for the first and row 2 for the second.
- Order: the email line (row 4), then AF-134, then AF-105 or AF-108, then AF-129 once.
- **The boxes after use what is true after the change.** Moved and Cancelled take these facts from the answer to the move or the cancel, not from when the page opened, because a link can end in between. Cancelled covers the seats that were live before the cancel.
- AF-134 names no one to tell and gives no rule about it: the clinic decides. It is the same when the client has no other contact.

## 11. Words

Curly quotes as written. – = plain screen text, C = `NEEDS CLINIC APPROVAL`, S = `NEEDS SLP APPROVAL`, K = `NEEDS COUNSEL REVIEW`, O = open in `SKILL.md`. {contact} and {child} are first names unless "full name" is written. {they} is the first name again; the site never guesses he or she.

### Ways in

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-01 | Button | Add a family | – |
| AF-02 | Clients, no match | No clients match “{typed}” / Check the spelling, or search a parent’s name. This looks in active clients only. / [Add a family] [Look in inactive] | – |
| AF-03 | Clients, none yet (replaces CH-04) | No clients yet / They show here once you add a family. / [Add a family] | – |
| AF-04 | Booking, no match | No family matches that name. / [Add a family] | – |
| AF-05 | Booking, none yet | No families on record yet. / [Add a family] | – |

### The page

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-10 | Title, line | Add a family / For a family that isn’t in your records yet. They don’t need an account. | C |
| AF-11 | Contact | Contact / Who is the contact for this client? | – |
| AF-12 | Choices | Mother, Father, Grandparent, Legal guardian, Other relative, Someone else | – |
| AF-13 | Last choice | No one else. The client is an adult and is the contact. | C |
| AF-14 | Box | Contact’s full name | – |
| AF-15 | Box, hint | Email / Booking emails and the Zoom link go to this address. | – |
| AF-16 | Under the email | Read it back to the family / {email, large} | – |
| AF-17 | Likely mistake | Did you mean {gmail.com}? / You typed **{email}** / [Use {gmail.com}] / If it’s right as typed, leave it. | – |
| AF-18 | Tick box | This family has no email. Adding one person: This person has no email | – |
| AF-21 | No email | You’ll need to tell them everything yourself / Without an email, the site can’t send: the booking confirmation; reminders and changes; the Zoom link for online sessions. / You can add an email later on the client’s page. | C |
| AF-22 | Box, hint | Phone (optional) / Like 0917 000 0000. For a number outside the Philippines, start with +. | – |
| AF-23 | Client | Client / The person who will have the sessions. | – |
| AF-24 | Box, hint | First name / All given names, like Maria Lia. No middle name. | – |
| AF-25 | Box | Family name | – |
| AF-26 | Box, hint | Birth date / For example, 3 May 2021. / Day, Month, Year | – |
| AF-27 | Under the date | {n} years old today. Does that sound right? Under 2 years: {n} months old today. Does that sound right? | – |
| AF-28 | Buttons | [Save and book a session] [Save only]. Adding a parent: [Save] | – |
| AF-29 | Under the buttons | No email is sent when you save. | – |
| AF-30 | Privacy place | Before you save: the privacy notice / What to tell the family about their details, and how, goes here. The words come from the clinic and its lawyer. | K, O |

### Match screens

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-31 | Top | Back to what you typed / Possible match / Nothing is saved yet. Compare, then choose. | – |
| AF-32 | Under the buttons | Booking opens next. Or: The client’s page opens next. | – |
| AF-33 | Several records | {child} may be in your records more than once / Nothing is saved yet. Choose one to compare with what you typed. / [Compare] / None of these is the child. For contacts: {contact} may be in your records more than once / None of these is the contact | – |
| AF-34 | Account, child on record | {contact} has a portal account / {child} is already in your records, so {contact} has to ask for the link first. / Ask {contact} to add {child} in My children. Then link them in Child links. Nothing is saved yet. / [Use {child} without adding {contact}] / This is a different person: AF-38 or AF-39, except after the API's refusal (§3.2) | C |
| AF-35 | Client on record | {child} may already be in your records / “Use this client” saves nothing you typed. / [Use this client] [Add {contact} to {child}’s family] / This is a different child: You’ll have two clients with the same name and birth date. The site can’t join them later. / [Save as a new client] | C |
| AF-36 | Waiting request | {parent} already asked to add {child} / This request is waiting for your answer. Nothing is saved yet. / Answer it there, then book. What you typed here isn’t kept. / [Open the request] / This is a different child: The request stays in Child links. Answer it there too. / [Save as a new client] | C |
| AF-37 | Contact, no account | {contact} may already be in your records / The email and phone on record stay as they are. / [Add {child} to {contact}’s family] [Open {other child}’s page] | C |
| AF-38 | Different person | This is a different person / Two people can share one email. Booking emails for both will go to it. / [Save as a new contact]. Same phone only: Two people can share one phone number. | C |
| AF-39 | Different person, account | This email already belongs to {contact}’s account. The new contact can’t use it to sign up later. / [Save as a new contact] | C |
| AF-39a | Table | You typed / On record (request: In the request) / Same / Different | – |
| AF-39b | Bottom | The site logs each time a possible match is shown. | – |
| AF-112 | Top, when opened from a list | Back to the list | – |
| AF-114 | List row, client on record | {child full name} / Born {date}. Contact: {full name}, {relationship}. Several contacts: separated by “;”. Nobody: Contact: none. Inactive: Inactive client. | – |
| AF-115 | List row, waiting request | {child full name} / Born {date}. Asked for by {full name}, {relationship}. Waiting in Child links. | – |
| AF-116 | List row, contact | {contact full name} / Has a portal account. Or: No portal account yet. Then: Client: {child} {initial}. Or: Clients: {child} {initial}., {child} {initial}. | – |
| AF-117 | Child list, under “None of these is the child” | You’ll have clients with the same name and birth date. The site can’t join them later. / [Save as a new client]. Contact list: the texts and button of AF-38 and AF-39 | C |
| AF-127 | Above the “Add” button, contact on record | {contact} will be saved as {child}’s {relationship}. Someone else: {contact} will be saved as someone else who may act for {child}. Own contact: {contact} will be saved as the client’s own contact. | C |
| AF-128 | Own contact, renamed while the match screen is open | The contact on record has a different name from the client. Save again to compare them. | C |
| AF-130 | Button, own contact with the same name | No account: [Save with {contact}’s contact record]. With an account: [Save with {contact}’s account] | C |
| AF-120 | Table, row names and values | Detail / Client, Birth date, Contact, Email, Phone / None / Inactive client. A person: {full name}, {relationship}; own contact: {full name}, the client | – |

### Errors

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-40 | Summary | Please check 1 thing. Or: Please check {n} things | – |
| AF-41 | Contact choice | Choose who the contact is. | – |
| AF-42 | Names | Enter the contact’s full name. / Enter the client’s first name. / Enter the client’s family name. / This is too long. Use {80 or 160} letters or fewer. | – |
| AF-43 | Email | Enter an email, or tick “This family has no email”. Adding one person: Enter an email, or tick “This person has no email”. / Check the email. It should look like name@example.com. | – |
| AF-44 | Phone | Enter a phone number, so you can reach this family. / Type a full number, like 0917 000 0000, or start with + for another country. | – |
| AF-45 | Birth date, empty | Enter the client’s birth date. / Add the {day, month or year} of the birth date. | – |
| AF-46 | Birth date, wrong | Type the year with 4 numbers, like 2021. / {date} isn’t on the calendar. Check the day, month and year. / This date is after today. Check the year. | – |
| AF-47 | Own contact, under 18 | This client is under 18. Choose a parent or guardian as the contact. | C |

### The check

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-50 | Box | Check who {contact} is first / Use a number you already have on record, not one given to you now. / [Show {contact}’s number] / Not sure? Don’t add the child. A mistake shows the child’s name and sessions to the wrong person. | C, O §16.84 |
| AF-51 | Tick box | I checked who {contact full name} is, and that {contact} is {child}’s {relationship}. Before a name is typed: …is this child’s {relationship}. | C, O §16.84 |
| AF-52 | Tick box, Someone else, or no relationship chosen yet | I checked who {contact full name} is, and that {contact} may act for {child}. Before a name is typed: …may act for this child. | C, O §16.84 |
| AF-113 | Tick box, own contact | I checked who {contact full name} is, and that {contact} is the client. | C, O §16.84 |
| AF-131 | Box, own contact (instead of the last part of AF-50) | Not sure? Don’t save this yet. A mistake shows the client’s name and sessions to the wrong person. | C |
| AF-132 | Under the tick, own contact (instead of AF-55) | {contact} will see these sessions in {contact}’s account, and can book. No email is sent. | C |
| AF-133 | Not ticked, own contact (instead of AF-53) | Tick the box once you have checked. If you haven’t, don’t save this yet. | C |
| AF-119 | Show number | No number on file. / The number didn’t load. Try again. | – |
| AF-53 | Not ticked | Tick the box once you have checked. If you haven’t, don’t add the child yet. | C |
| AF-54 | Under the tick | We keep your name, the time, and that you confirmed this. | C |
| AF-55 | Under that | {contact} will see the child in {contact}’s account, and can book. No email is sent. | C |

### Saving, trouble, saved

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-56 | Not sure | We couldn’t tell if it was saved / Check the connection, then try again. It won’t be saved twice. / [Try again] | – |
| AF-57 | Offline | You’re offline / Nothing is saved yet. Keep this open, and save when you’re back online. | – |
| AF-58 | Refused | It wasn’t saved / Nothing was changed. Check the details, then try again. | – |
| AF-59 | Therapist | You can’t do this / Adding a family is handled by the clinic office / The coordinator or the clinic admin can do it. / [Back to Today] | C |
| AF-60 | Booking opens | {contact} and {child} are saved / No email was sent. Now choose the service. / [Open {child}’s page]. Own contact: {child} is saved | – |
| AF-61 | Client’s page opens | {contact} and {child} are saved / No email was sent. Book the first session when you’re ready. Own contact: {child} is saved | – |
| AF-62 | Parent added | {contact} is added to {child}’s family / No email was sent. When booking opens: No email was sent. Now choose the service. / [Open {child}’s page] | – |
| AF-63 | Client on record used | You’re using {child}’s record / Nothing you typed was saved. When booking opens, also: [Open {child}’s page] | – |
| AF-64 | Booking, no email | No email on file / Tell this family about the booking yourself. For an online session, send them the Zoom link yourself, after the booking is confirmed. / [Add an email] | C |
| AF-65 | Booked, no email | {contact} has no email on file / Tell the family yourself: the day and time, and how to pay. For an online session, send the Zoom link yourself, after the booking is confirmed. / [Add an email]. No payment needed: leave out “, and how to pay” | C |
| AF-66 | Client’s page, no email | No email on file / Tell this family about bookings yourself. Send the Zoom link yourself, after a booking is confirmed. / [Add an email] | C |
| AF-67 | Saving, loading | Saving… / Loading the family. | – |
| AF-118 | Another child or contact, didn’t load | The family didn’t load / Nothing was changed. Check the connection, then try again. / [Try again] | – |
| AF-70 | Leaving | Leave without saving? / What you typed isn’t saved anywhere. If you leave, it’s gone. / [Stay on this page] [Leave] | – |

### Another child, another contact

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-71 | Another child | Add another child / For a family already on record. / Contact: {full name} / No portal account yet. The email and phone on file are used. Or: Has a portal account. / Who is {contact} to this child? | – |
| AF-72 | Another contact | Add another parent or guardian / For a client already on record. / Client: {full name} / Who is this person to {child}? Adult: Add another contact / For an adult client already on record. / For a son, daughter, husband or wife, choose Other relative. | C |
| AF-121 | Another contact, under “Client: {full name}” | {n} years old. An adult who is their own contact, also: {name} is also a contact. | – |
| AF-73 | Both contacts | Booking emails go to the contact you choose when you book. | – |
| AF-74 | Links | Add another child for {contact} / Add another parent or guardian. Adult: Add a child for {name} / Add another contact | – |

### Corrections

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-80 | Client dialog | Edit {child}’s name and birth date / {boxes of AF-24 to AF-27} / The change log keeps your name and the time. / [Save] [Close] | – |
| AF-81 | Saved | {child}’s details are saved. With sessions: {n} booked sessions no longer fit {child}’s age. They stay booked until you move or cancel them. One: 1 booked session no longer fits {child}’s age. It stays booked until you move or cancel it. | S |
| AF-82 | Session | Age no longer fits / {child}’s age that day is outside the ages set for this service. | S |
| AF-83 | Session not confirmed | It’s still waiting for {payment, or your answer}. It can’t be confirmed while the age doesn’t fit, unless you book it again with an exception. | S |
| AF-84 | Contact with an account | {contact}’s name, phone and email can’t be changed here, because {contact} has an account. | C |
| AF-85 | Contact dialog | Edit {contact}’s name and phone / {boxes of AF-14 and AF-22} / The change log keeps your name and the time. / [Save] [Close] | – |
| AF-125 | Contact dialog, loading | Loading the name and phone. | – |
| AF-126 | Contact dialog, didn’t load | The name and phone didn’t load / Nothing was changed. Check the connection, then try again. / [Try again] | – |
| AF-86 | Saved | {contact}’s details are saved. | – |
| AF-87 | No way to reach | {contact} has no email on file, so keep a phone number. | C |
| AF-88 | Own contact, name changed (ADR 0055 Decision 13; before, “That name wasn’t changed”) | {name} is also the contact, so that name changed too. | C |
| AF-89 | Own contact, now under 18 | {name} is under 18 and has no parent or guardian on record. / [Add another parent or guardian] | C |
| AF-90 | Changed meanwhile | These details just changed / They were changed a moment ago, maybe in another tab. Yours weren’t saved. The boxes now show the latest. | – |
| AF-91 | Account meanwhile | {contact} now has a portal account / You can’t change {contact}’s name or phone here any more. Nothing was changed just now. / [Close] | C |

### Booking pages

| ID | Where | Text | Tag |
|---|---|---|---|
| AF-100 | Under Book | {contact} gets an email about this booking. The change log records that you booked it. | – |
| AF-101 | Under Book, no email | No email goes out, because {contact} has none on file. The change log records that you booked it. | – |
| AF-102 | Booked | Status: {status}. An email is on its way to {contact}. | – |
| AF-103 | Payment, no account | This booking waits until a payment screenshot is added and you approve it. / {contact} has no portal account, so ask for the screenshot, then add it yourself. | C |
| AF-104 | Moved | The status stays as it was. An email with the new time is on its way to {contact}. Old reminders are cancelled. | – |
| AF-105 | Moved; Move form, linked contact with no email | {contact} has no email on file. Tell the family the new time yourself. | C |
| AF-106 | Move form | {contact} gets an email with the new time. Old reminders are cancelled. The status stays as it is. | – |
| AF-107 | Cancelled | An email about this is on its way to {contact}. It doesn’t give the reason. The change log records that you cancelled it, with the reason. | – |
| AF-108 | Cancelled; Cancel form, linked contact with no email | {contact} has no email on file. Tell the family yourself. | C |
| AF-109 | Cancel form | {contact} gets an email about the cancellation. It doesn’t give the reason. | – |
| AF-129 | Move and Cancel, therapist who no longer sees the contact | You can’t see whether an email reaches this family. Ask the clinic office to tell them. | C |
| AF-134 | Move form; Moved; Cancel form; Cancelled: the contact’s link to the client has ended (section 10.3) | {contact}’s link to {child} has ended, so {contact} gets no email about {child}’s session, and nobody is emailed instead. Decide who needs to know, then tell them yourself. | C |
| AF-110 | Invite panel, no email | {contact} can sign up with any email and this code. | C |
| AF-111 | Payment note beside the form | If the service needs payment, the session waits until a payment screenshot is added and you approve it. The family can add it in the portal, or you can add it for them. There is no way to confirm it without that. | C |
| AF-122 | AF-111 for a therapist | If the service needs payment, the session waits until a payment screenshot is added and the clinic office approves it. The family can add it in the portal, or the office can add it for them. There is no way to confirm it without that. | C |
| AF-123 | AF-103 for a therapist | This booking waits until a payment screenshot is added and the clinic office approves it. {contact} has no portal account, so the office asks for the screenshot and adds it. | C |
| AF-124 | Payment, under the chosen service, family with an account | This session will wait for payment. / {service} needs payment. After you book, {child}’s session shows “Waiting for payment” until a payment screenshot is added and approved. It can’t be confirmed any other way. | C |

## 12. What each screen needs from the API

Every call is for a coordinator or admin only; the API refuses a therapist and a parent, not just the screen.

| Screen | Needs |
|---|---|
| Add a family, save | One request with all details, the matches answered "different", and whether the check was ticked. It doesn't need to know which button was pressed. Answers: saved (client and contact IDs); or the matches; or "needs the parent's request"; or "needs the check"; or "already linked"; or "under 18". Same key, one family. The API and the database refuse an own-contact link to a contact with another name (ADR 0054 Decision 11) |
| Match screen | Per match: what kind, the names, birth date, relationship, whether the email or phone is the same, whether there is an account, whether it is already linked. Never the email or phone itself. The API logs what it shows |
| Another child | The contact's name, whether there is an account, whether there is an email. No address, no number |
| Another contact | The client's name, age, and whether the client is an adult and their own contact |
| Show number | The existing logged contact read. It must also give the number for a contact **with** an account, and never the account's email |
| Client's page | A version for the client and for each contact; which upcoming sessions no longer fit the age; whether each contact has an email |
| Corrections | The new details and the version she saw. Answers: saved, no change, changed meanwhile (with the latest), has an account, no way left to reach them, not found |
| Book for a family | `guardian=` beside `client=`; email yes or no per contact; the family search as a POST, so a typed name never reaches an address or a server log |

## 13. Focus, keyboard and WCAG 2.2 AA

Points automation can't check. The PR says how each was met.

| Moment | Focus and announcement |
|---|---|
| Page opens | The page title |
| Save with errors | The summary, announced. Each line moves to its box |
| Tick "no email" | Focus stays on the box. The notice and the phone's new "needed" state follow it in reading order |
| Email typed | The read-back is announced politely, once, on leaving the box |
| "Use gmail.com" | Back to the email box |
| Match screen opens | Its title. Back returns to the save button she pressed |
| Dialog opens | Its title. Tab stays inside; Esc and Close return to the link that opened it |
| Corrected and saved | The "saved" box on the client's page |
| Trouble while saving | The message. What she typed stays |

- **3.3.7 Redundant entry:** nothing is asked twice. A match keeps everything typed; another child reuses the contact.
- **3.3.4 Error prevention:** matches are shown before saving; corrections can be corrected again.
- **3.3.8 and pasting:** no box blocks pasting or a password manager elsewhere on the site.
- **1.3.5 Identify input purpose** covers the user's own details only. These are someone else's, so `autocomplete="off"` is right.
- **2.5.8 Target size:** every button, link, radio and box is at least 44 px high (§13.4).
- **1.4.1 Colour:** Same, Different and "Age no longer fits" are always an icon and a word.
- **1.3.1:** the comparison is a real table with row and column headings; radios and the birth date are grouped with a legend; a "Compare" button's name says with whom.
- **1.4.10 Reflow:** one column at 320 px and at 400% zoom; the comparison table stays readable without sideways scrolling.

## 14. Open points

| # | Point | What this spec does |
|---|---|---|
| 1 | ADR 0054 says "the page lists the booked sessions", not before or after saving | After saving, as the database works today. The warning stays on the client's page. Showing them before saving is a possible later step |
| 2 | Decision 6 says a contact with an account changes their own name and phone. **No portal page or API does that yet** (checked 2026-12-21) | AF-84 only says she can't change it here. Until a portal page exists, nobody can correct it. Needs its own task |
| 3 | Child on record, new contact who has an account | The parent must ask first (§3.22, §3.2 here) |
| 4 | A corrected name and birth date can now equal another client's | No check asked for, none drawn. The site can't join the two. Worth a later decision |
| 5 | A wrong relationship, or a contact linked by mistake, can't be changed or ended on any page | Not drawn. Needs its own task before the live site |
| 6 | How to send the Zoom link without email; the privacy words; how to check a caller | Clinic questions 86 to 90; tags O and K |

No new question for the owner or the clinic changes this design.

## 15. Checks

**Words (`slp-content-check`):** no clinical claim, diagnosis, promise or outcome. The only wording about who a service is for is the age line (AF-81 to AF-83), tagged S; no age is written in a text. No fee, credential or legal wording is invented. Plain words, no blame on the family, no he or she guessed. The site says "client" for the person who has the sessions and "contact" for the one the clinic calls.

**Mockup (in a browser copy of the code, 44 states):** no sideways scrolling at 390 or 1366 px; every target 44 px or more; no button to a missing state. After that run the "sessions before saving" step was taken out of the mockup to match the database, and the saved file itself was **not** opened in a browser.

**Not checked:** a screen reader, a real phone, 200% and 400% zoom, sunlight, and any wording with the clinic.
