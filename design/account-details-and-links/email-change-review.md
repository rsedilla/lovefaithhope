# Review: the built "Change your email" pages

Written 2026-12-23 by the UI/UX & Content Designer. The page was built in PR #57 without a designer drawing (ADR 0055 Decision 15), on the API that already existed. This is the review owed before accounts open on the live site.

## What was reviewed, and how

- **Code, read only:** `apps/web/src/app/portal/account/email/page.tsx`, `apps/web/src/components/portal/Account.tsx` (`ChangeEmailPage`, `EmailForm`, `Details`, `TroubleBox`, `Summary`), `apps/web/src/lib/account-details.ts`, `apps/web/src/components/account/Fields.tsx`, `apps/api/src/auth/auth.service.ts` (`requestEmailChange`, `confirmEmailChange`), `apps/api/src/auth/crypto.ts`, `apps/api/src/notifications/code-emails.ts`.
- **The developer's screenshots, viewed:** `b-parent-12-change-email-phone.png`, `b-parent-13-email-code-phone.png`, `b-parent-14-email-saved-phone.png`, `b-parent-12-change-email-laptop.png` in `qa/dev-screens/account-details-and-links/`.
- **Not done:** the page was not run. No keyboard walk, screen reader, 200% zoom, real phone or real email was checked by me. Findings marked "from the code" were not seen on a screen.

**Verdict.** The structure is sound and can stay: two steps on one page, password asked again, a code sent to the new address, a notice to the old one (`SKILL.md` §3.17). **Nine things should change before the live site.** Findings 1 to 4 can mislead or strand a parent; 5 to 9 are polish. Every replacement text below is `NEEDS CLINIC APPROVAL` (ADR 0055, question K5; `SKILL.md` §16.90); none is approved.

The three steps are called **Step 1** (new email and password), **Step 2** (the code) and **Done** (the banner on Account).

**Owner, 2026-12-23 (two answers, written in below):** **add** the "I already have a code" link (finding 3); **use the fuller** "No email after a few minutes?" help line, the one that mentions an address another account already uses (finding 2). No question for the owner is left open.

**Correction, 2026-12-23 (from the Chief AI's read of finding 2).** The first version of this review proposed the Step 2 notice "A 6-digit code is on its way to {new email}". That is still untrue when the API sent nothing. **Rule for every line on these pages: no text may state or promise that an email or a code was sent, is on its way, or will be sent to the new address.** The page can't know. A line may say what to do next, where a code would arrive, and that the email changes once the code is typed. The proposed lines were all read again against this rule; the ones that broke it are reworded in findings 2, 3, 4, 6 and 7, each marked "Corrected". The list of what was checked is under "Lines checked against the no-promise rule" near the end.

---

## Findings, most important first

### 1. The Done banner says the wrong address was emailed

- **Where:** `Account.tsx`, `Details`: `We emailed <EmailText email={d.email} /> to let you know.` It is used for all three kinds (name, phone, email).
- **What happens:** after an email change `d.email` is the **new** address, so the banner reads "Your email is changed. We emailed ana.new@example.test to let you know." (seen in `b-parent-14-email-saved-phone.png`). The notice goes to the **old** address (`auth.service.ts`, `confirmEmailChange`: `JSON.stringify({ to: user.email })`; `SKILL.md` §3.17).
- **Why it matters:** the page states something untrue (`SKILL.md` §1.8). A parent looks in the new inbox for an email that never comes. And the one useful thing to say, that the sign-in email is now different, is missing.
- **Fix:** for the email kind only, the banner is:
  - Title: **Your email is changed** (as built)
  - Text: "**You now sign in with {new email}.** The clinic's emails go there from now on. We also told your old email about the change."
  - Name and phone keep "We emailed {email} to let you know."

### 2. Step 2 says "We sent a code" when sometimes no code was sent

- **Where:** `Account.tsx`, `EmailForm`, Step 2 notice: title "Check your email", text `We sent a code to {new email}. Your email changes once you type it here.`
- **What happens (from the code):** the API answers the same way and sends **nothing** when the new address already belongs to another account, or when the hourly limit on code emails is reached (`requestEmailChange`; `SKILL.md` §3.18). That is right: it must not reveal that an address has an account. But the page then says flatly that a code was sent, and gives the parent nothing to do when it doesn't come.
- **Why it matters:** a parent who typed an old address of their own, or their partner's, waits for an email that will never arrive. An anxious parent on mobile data will not guess why.
- **Fix:** keep the title ("Check your email" tells the parent what to do; it does not say an email was sent). Replace the text and add a help line under the code box:
  - Notice text (**Corrected 2026-12-23**; it promises no email): "**Look in {new email} for a 6-digit code, then type it here.** Your email changes only once you type the code."
  - Under the code box, plain small text, always shown (**Owner, 2026-12-23: use this fuller wording**): "**No email after a few minutes?** Check your spam folder and the spelling of the address. An address that another account already uses can't get a code. You can go back and try a different email."
  - Together these are true in both cases, and still don't say whether one particular address is taken.
  - One case the help line does not name: the hourly limit on code emails. A parent who hits it also gets no email, and "try a different email" will not help them. The line is left as the owner chose it; if this turns out to matter, the smallest addition is "…or wait an hour and try again." (not added; it would need the owner's word).

### 3. Leaving the page loses Step 2, with no way back to it

- **Where:** `Account.tsx`, `EmailForm`: Step 2 exists only while `sentTo` is held in the page's memory.
- **What happens (from the code):** the parent leaves the browser to open their email app. On a budget Android phone the browser often reloads the tab when they come back. The page is then at Step 1 again, the parent holds a good code, and there is nowhere to type it. Asking again needs the password again and makes a new code.
- **Why it matters:** this is the normal path on the phones we design for, not an edge case. Saving the step on the device is not the answer (`SKILL.md` §9.9, §1.6).
- **Fix (Owner, 2026-12-23: add the link):** on Step 1, under "Forgot your password?", add a link: **"I already have a code"**. It opens Step 2 without an address. In that case the Step 2 notice reads (**Corrected 2026-12-23**; the page can't know that an email was sent): "**Type the 6-digit code you have.** Your email changes only once you type it here." The "No email after a few minutes?" help line of finding 2 shows here too. The API already accepts this: the confirm call sends only the code. If the code is refused for any reason, finding 4's message covers it. (Whether a code works from a different device than the one that asked was not checked; the developer should say so in the PR.)

### 4. The code box is set up for letters, and the error has no way out

- **Where:** `Account.tsx`, Step 2 `TextField id="ad-code"`: `inputMode="text"`, `autoCapitalize="characters"`, label "Code from the email". Error text: "That code isn't right, or it has run out. Check it, or start again for a new one."
- **What happens:** the code is 6 digits (`crypto.ts`, `newEmailCode`), but the phone shows the letter keyboard in capitals. Every other code box on the site (`SignUp.tsx`, `ForgotPassword.tsx`, `ConfirmEmail.tsx`) uses the number keypad. An empty box is caught; a code of the wrong length is sent anyway and uses up one of the few tries a code has (`SKILL.md` §3.6). The error says "start again", but nothing on the page is called that: the link is "Use a different email".
- **Why it matters:** the wrong keyboard is slow and error-prone with a child on your lap; a wasted try on "12345" is unfair; an error must say how to fix it with a control the parent can find (`SKILL.md` §13.10).
- **Fix:**
  - Field: `inputMode="numeric"`, no `autoCapitalize`, class `code` as on the other code boxes, `autoComplete="one-time-code"` (as built). Let spaces be typed or pasted and strip them (as built); don't set `maxLength={6}`, so a pasted "123 456" is not cut.
  - Label: **"6-digit code from the email"**. Hint: "It works for 15 minutes." (The number must come from the same setting the email uses, not be typed in twice.)
  - Before sending, if what's left after removing spaces is not 6 digits: "The code has 6 digits. Check it and type it again." Nothing is sent.
  - Wrong or run-out code (400) (**Corrected 2026-12-23**: "get a new code" promised a code; "ask for" does not): "**That code isn't right, or it has run out.** Check it and type it again, or ask for a new one." and rename the link below the button from "Use a different email" to **"Ask for a new code or use a different email"**. It goes to Step 1 with the new address still filled in (it is not kept anywhere but the page's memory) and the password empty.

### 5. The lock message on Step 2 blames passwords

- **Where:** `Account.tsx`, `TroubleBox`, `locked`: title "Too many wrong passwords". Step 2 shows it for any 429 from the confirm call.
- **What happens (from the code):** on Step 2 the parent typed codes, not passwords.
- **Fix:** `TroubleBox` takes the step into account. On Step 2 the title is **"Too many tries"** and the text "You can try again at {time}. Your email hasn't changed." (or "Please wait a few minutes, then try again. Your email hasn't changed." when no time is given). Step 1 keeps "Too many wrong passwords".

### 6. "Try again" after an unclear send can't work, and its words don't fit

- **Where:** `Account.tsx`, `send()`: `setPassword('')` runs for every answer, then a server error shows `TroubleBox` "We couldn't tell if it was saved. Check your connection, then try again. It won't be changed twice." with a **Try again** button that calls `send()`.
- **What happens (from the code):** after a server error the password box is already empty, so Try again only produces "Type your password." Also nothing is "saved" at Step 1; a code is sent.
- **Fix:** on Step 1 the unclear case reads (**title corrected 2026-12-23**; the old one, "We couldn't tell if the code was sent", implied a code is always sent): title **"We couldn't tell if your request went through"**, text "Check your connection. If an email with a code arrives, choose 'I already have a code'. If not, type your password and press Send the code again." No Try again button in this box on Step 1 (the form's own button is the way). Step 2 keeps the built box and button, with the text "Check your connection, then try again. Your email won't be changed twice."

### 7. Step 1 doesn't say enough before the parent acts

- **Where:** `Account.tsx`, `ChangeEmailPage` and `EmailForm` Step 1. Lead: "The email you sign in with. The clinic's emails go here." First line: "Now: {email}". Password field has no hint. The explanation "We send a code to the new email, and tell your old email once it changes." sits **under** the button.
- **Why it matters:** the one sentence that explains what will happen is read after pressing the button. "Now:" is terse. The phone page explains why the password is asked; this one doesn't.
- **Fix (order and text):**
  1. Lead (Step 1 only): "This is the email you sign in with. The clinic's emails go to it too."
  2. "**Your email now:** {email}"
  3. A short line above the fields (**Corrected 2026-12-23**; the old line began "We'll send a code to your new email", a promise the API does not always keep): "You'll need a 6-digit code from your new email's inbox. Your email changes only after you type that code here."
  4. "New email" (as built).
  5. "Your password", hint: "We ask for it again to keep your child's details safe." (the same hint as the phone page).
  6. "Forgot your password?" and "I already have a code" (finding 3).
  7. Button **Send the code**; **Cancel** (as built).
  8. Under the buttons only: "We'll tell your old email once it changes." (This one is true every time: the notice to the old address is queued whenever the change is made.)
  - The built line under the button, "We send a code to the new email, and tell your old email once it changes.", has the same fault as finding 2 and is removed; items 3 and 8 replace it.
- On Step 2 the lead under the heading is not shown: the notice says what to do, and the old lead ("The clinic's emails go here") no longer describes the step.

### 8. "Cancel" on Step 2 doesn't say what happens

- **Where:** `Account.tsx`, `Actions` on Step 2: "Change my email" and "Cancel", both full-size (seen in `b-parent-13-email-code-phone.png`).
- **Why it matters:** a parent who presses Cancel after asking for a code may wonder whether the email half-changed.
- **Fix:** keep both buttons (one main, one secondary is within the rules). Under them add: "**Changed your mind?** Press Cancel. Your email stays {current email}."

### 9. The two emails are still the developer's draft

- **Where:** `apps/api/src/notifications/code-emails.ts`: `change_email_code` wording, and `NOTICE_SUBJECT`, `NOTICE_PREVIEW`, `NOTICE_WHAT`, `NOTICE_NOT_YOU`. The file itself says the words are a first draft and not approved.
- **Review:** the rules are kept as built. The subject and preview hold no code (`SKILL.md` §8.9), the code email has no link (`SKILL.md` §3.5), neither names a child or a parent (`SKILL.md` §8.10), and the notice never names the new address. Two wording points:
  - The notice says "call the clinic at {phone} or reply to this email". Good: a person who has lost the account can't sign in to fix it. Keep both ways.
  - "This address is no longer used to sign in." is right but stops short. Proposed notice body, same rules, `NEEDS CLINIC APPROVAL` (K5):
    > Hello,
    >
    > The email address for your Love Faith Hope account was changed on {date}. This address is no longer used to sign in, and the clinic's emails now go to the new address.
    >
    > If you did this, you don't need to do anything.
    >
    > If you didn't, call the clinic at {phone} or reply to this email straight away.
  - Adding the date needs the time of the change, which the details notice already carries (`detailsChangedNotice`). If that is more than a wording change for this notice, leave the date out; the rest stands.
- The code email's words are shared with the other three code emails and are fine as a draft. They wait for the clinic with the rest (`SKILL.md` §16.32).

---

## Fine as built (no change asked)

- **Asking for the password again** before any code is sent, with paste and password managers allowed (`autoComplete="current-password"`, the Show button), and "Forgot your password?" beside it (`SKILL.md` §3.3, §3.17).
- **Errors:** a summary at the top that takes focus and links to each box; each box has its own message; dark peach with an icon, never red, never colour alone (`SKILL.md` §13.5 to §13.7). "Type a full email address, like name@example.com." and "This is already your email." are clear. "That password isn't right. Type it again, or reset it." is clear.
- **"That email can't be used. Please choose another."** when the confirm finds the address taken: it sends the parent back to Step 1 and reveals nothing more than it must.
- **Tab title** "Change your email | Love Faith Hope" names nobody (`SKILL.md` §1.6).
- **Long addresses wrap** after the @ (`EmailText`), so nothing runs off a 375px screen in the screenshots.
- **Focus** moves to the heading on arrival and to the code box when Step 2 opens.
- **Offline:** the offline line shows and the button doesn't send.
- **Links and buttons** look at least 44px tall in the screenshots (`link-btn`, `btn`); not measured (`SKILL.md` §13.4).
- **Not-live flag** and wording flags are on the page, so nothing reads as approved.
- **The Account page row** "Email … Change" with the hidden "your email" for screen readers.
- **The laptop layout** (`b-parent-12-change-email-laptop.png`): one narrow column in the shell; nothing to change.

## For the developer: one list

| # | Change | File |
|---|---|---|
| 1 | Email-kind Done banner text | `Account.tsx` `Details` |
| 2 | Step 2 notice text (corrected wording); the fuller "No email after a few minutes?" help (Owner, 2026-12-23) | `Account.tsx` `EmailForm` |
| 3 | "I already have a code" link on Step 1 (Owner, 2026-12-23: add it); Step 2 without an address | `Account.tsx` `EmailForm` |
| 4 | Code box: numeric keypad, label, hint, 6-digit check, error text, link renamed | `Account.tsx` `EmailForm` |
| 5 | Step 2 lock title "Too many tries" | `Account.tsx` `TroubleBox` |
| 6 | Step 1 unclear-send box: new words, no Try again button | `Account.tsx` `TroubleBox`, `send()` |
| 7 | Step 1 order, lead, "Your email now:", password hint | `Account.tsx` `ChangeEmailPage`, `EmailForm` |
| 8 | "Changed your mind?" line on Step 2 | `Account.tsx` `EmailForm` |
| 9 | Notice email wording (after the clinic approves) | `code-emails.ts` |

None of these needs a new API route, a migration or a rule change. Finding 3 uses the confirm call as it is. The tests that look for the old sentences change with them.

## Decided (Owner, 2026-12-23)

1. **The page offers "I already have a code"** (finding 3). Without it a parent whose phone reloads the tab must start over.
2. **The "No email after a few minutes?" help uses the fuller wording**, which says that an address another account already uses can't get a code (finding 2). It is a general statement and does not say whether the address just typed is one of them. The shorter fallback wording is dropped.

No question for the owner remains. Wording approval for all of the above stays with the clinic (K5, `SKILL.md` §16.90).

## Lines checked against the no-promise rule (2026-12-23)

The rule is in the correction note at the top. Every proposed line, and the built lines this review keeps, were read again.

| Line | Where | Result |
|---|---|---|
| "A 6-digit code is on its way to {new email}." | Finding 2, notice | **Broke the rule. Reworded.** |
| "Type the 6-digit code from the email we sent to your new address." | Finding 3, notice | **Broke the rule** ("we sent"). **Reworded.** |
| "…or get a new code." and the link "Get a new code or use a different email" | Finding 4 | **Promised a code. Reworded** to "ask for". |
| "Check the email and type it again." (twice) | Finding 4 | Took an email for granted. **Reworded** to "Check it". |
| Title "We couldn't tell if the code was sent" | Finding 6 | Implied a code is always sent. **Reworded.** |
| "We'll send a code to your new email." | Finding 7, item 3 | **Broke the rule. Reworded.** |
| Built: "We send a code to the new email, and tell your old email once it changes." | Finding 7 | **Breaks the rule. Removed** (replaced by items 3 and 8). |
| Built: "We sent a code to {new email}." | Finding 2 | Breaks the rule; this was the finding. Replaced. |
| Title "Check your email" | Step 2, kept | Fine: an instruction, not a statement that something was sent. |
| "No email after a few minutes? …" | Finding 2 | Fine: it is about the case where nothing comes. |
| Label "6-digit code from the email"; hint "It works for 15 minutes." | Finding 4 | Fine: they describe a code, and promise none. |
| "If an email with a code arrives, choose 'I already have a code'." | Finding 6 | Fine: conditional. |
| Button "Send the code" | Step 1, kept | Kept: it names what the parent asks for. It is a request, and the lines around it now promise nothing. If the clinic or the Guardian wants it stricter, "Continue" is the alternative. |
| "We'll tell your old email once it changes." / "We also told your old email about the change." | Findings 7 and 1 | Fine: the notice to the old address is queued every time the change is made (`SKILL.md` §3.17). Whether it arrives is the mail system's matter, as for every email. |
| "You now sign in with {new email}. The clinic's emails go there from now on." | Finding 1 | Fine: states the saved change, not a sent email. |
| The notice email itself | Finding 9 | Not affected: it is the email. |

## Wording check (`slp-content-check`)

Run on every proposed line. No clinical claim, no fee, no promise, no child's name or condition; nothing reveals another account. All proposed text is `NEEDS CLINIC APPROVAL`.

## Not checked

- The page running in a browser: keyboard order, visible focus, what a screen reader says at each step, 200% zoom, a real budget Android phone, the number keypad actually appearing.
- A real email in a real inbox (subject, preview line, spam placement).
- What the confirm call answers after too many wrong codes, beyond reading the page's handling of it (finding 5 is from the page code).
- Target sizes were judged from screenshots, not measured.
