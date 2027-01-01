# An invite code needs an email on record: spec

Status: **approved as drawn by the project owner (2027-01-01), with option A of section 6.** Words flagged C still wait for the clinic. Rule: `SKILL.md` §3.20, §3.21, ADR 0071. Staff screens only.

- Mockup: `mockup.html`, with a "Mockup, screen" list (11 screens). The links and buttons this change touches work. All names, emails and codes are made up (§1.3).
- Pictures: `screens/`, 390×844 and 1366×900, pages at full length. "Today" pictures are redrawn from the code, not the running site. The running site is in `qa/dev-screens/add-family/13-*` and `16-*`.
- A small change to approved screens, so no new research or options (§13.14).

## 1. The idea

One box says there is no email, and the same box says why no code can be made. No button is shown that can't work. Once an email is saved, the page leads to the code.

## 2. States

"Office" is an admin or coordinator. {parent} is the contact's first name. "Has an email" below means the page's own data says so, or an email was saved on this page a moment ago.

| # | State | What shows | Picture |
|---|---|---|---|
| 1 | Client's page, no account, no email | The "No email on file" box, with IE-01 as a second paragraph before "Add an email". **No** "Create an invite code" | 02 (today: 01) |
| 2 | "Add an email" window, none on file | As built, with IE-02 as the hint | 03 |
| 3 | Email just added (there was none) | Saved box with IE-03 and a link to the code button | 04 |
| 4 | Email on file, no code yet | IE-04 above "Create an invite code" | 05 |
| 5 | Email on file, code made | Code box with IE-05. IE-04 goes, so the rule is said once in the block | 06 |
| 6 | After booking, no email, office | The "{parent} has no email on file" box, with IE-01 as a second paragraph. **No** "Family without a portal account?" card | 08 (today: 07) |
| 7 | After booking, email on file | The card, with IE-06 at the end of its first paragraph, before and after the code is made; IE-07 once it is made | 09 |

Unchanged: a contact with an account; changing an email that was already on file (CH-71, CH-73); the no-email box on the booking form before booking (AF-64); making the code, its loading state and its "The code wasn’t made" error; the copy that says how long a code works.

**Therapist, state 6:** the box as today, without IE-01 (a therapist can't make a code or add an email), and no card. If the page can't tell whether there is an email, it stays as today and the server decides.

## 3. Words

All tagged C = `NEEDS CLINIC APPROVAL`. One flag at the end of each box's text, as today.

| ID | Where | Text | Replaces |
|---|---|---|---|
| IE-01 | Both no-email boxes, second paragraph | To make an invite code for {parent}, add an email first. The code works only with that email. | New |
| IE-02 | Email window, hint, none on file | Booking emails for this family go to this address, and an invite code works only with it. Read it back to the family. The change log keeps your name and the time. | CH-71, only when none is on file |
| IE-03 | Saved box, first email | **{Parent}’s email is saved** You can now create an invite code for {parent}. The code works only with this email. [Go to “Create an invite code”] | CH-73, only for a first email |
| IE-04 | Client's page, above the code button | An invite code works only with the email on file. Check that email with {parent} first. | New |
| IE-05 | Client's page, code box | It works until {time} and stops after several wrong tries. It works only with the email on file, so tell {parent} which email to use. | "{parent} signs up with the email on file." and the "any email" line |
| IE-06 | After booking, card, end of the first paragraph | The code works only with the email on {parent}’s record. | New |
| IE-07 | After booking, "What to tell the family." | “Sign up on our website with this code and the email you gave us. Then you can see your booking in the portal.” | The quote, and the "any email" line |
| IE-08 | Error, if the server finds no email after all | No code was made, because {parent} has no email on file. Add an email, then try again. | New |

**Goes away:** "{parent} can sign up with any email and this code." on both pages (AF-110). The last sentence of `../add-family/spec.md` §7 is out of date too.

## 4. Behaviour

- **"Add an email"** goes where it goes today. From the page after booking it opens the client's page with the window open. The booking is already saved, so nothing is lost. The code is then made on the client's page.
- **After a first email is saved,** the code button, "Edit email" and "Show phone and email" appear at once, even if the reload fails, because the saved email is already known (`newEmail`). Otherwise the saved box would link to a button that isn't there.
- **"Go to “Create an invite code”"** moves the page and the focus to that button. It doesn't make a code. If a code is already shown, or the parent now has an account, leave the link out.
- **The email address is never shown by itself.** "Show phone and email" stays the one way to see it, and each look is logged (§10.5). The code box sits right under it.
- **IE-08** uses the error line under the code button that both pages have. The API needs its own answer for this case, apart from `invite_not_possible`; the developer names it. After it, the client's page reloads so state 1 shows.
- **Styles:** the client's page box also takes the existing class `bk-noemail`. One new rule: `.bk-noemail p + p { margin-top: 10px; }`.

## 5. Focus, screen reader and WCAG 2.2 AA

| Point | How |
|---|---|
| After saving (2.4.3, 4.1.3) | The saved box takes focus and is announced (`role="status"`), as today. Its link is the next stop |
| The link | Focus lands on the code button, scrolled to the middle so the sticky bar doesn't cover it (2.4.11). No smooth scroll |
| After the code is made | Client's page: the code box takes focus, as today. After booking: announced by the live region, as today |
| Closing the window without saving | Focus returns to "Add an email", or to the page title when it opened from a booking, as today |
| No disabled button | The reason is plain text before "Add an email", so it is read in order (1.3.2) |
| Names (2.4.4) | Hidden words stay: "Add an email for {full name}". The new link ends "for {parent}" |
| Target size (§13.4) | Every link and button is at least 44 px high and wide |
| Text and colour | 16 px, navy or deep sage on white or cream, the brand's safe pairs. No meaning by colour alone; no red or green |
| Keyboard | Links and buttons only, with the 3 px focus ring |

## 6. Choice for the project owner

**Should the page show the email address next to the code?**
- **A. No, as drawn (recommended).** Staff press "Show phone and email" on the client's page. Nothing new shows personal details, and each look is logged. On the page after booking, staff can't see the address without leaving, and leaving loses the code; the words there say "the email you gave us".
- **B. Yes, beside the code on both pages.** Easier when a parent asks "which email?". It needs more work: the address must come with the code, and that look must be logged too.

## 7. Checks

- **slp-content-check:** no clinical wording, promise, fee or credential. Privacy: no address shown without a press. Everything new is flagged for the clinic.
- **In the mockup, all 11 screens, both sizes:** no sideways scroll; every link, button and box to type in is at least 44 px. The saved box and code box take focus, and the new link lands on the code button.
- **For the build's tests:** no code button without an email on both pages; the "any email" line is gone; a first email shows IE-03 and a changed one shows CH-73; a therapist doesn't see IE-01; IE-08.
- **Not checked:** the real app, a screen reader, a real phone, 200% zoom, contrast with a tool.
