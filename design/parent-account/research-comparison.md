# Parent account screens: how real products do it

Research done 2026-12-08 by the UI/UX & Content Designer. This is the `SKILL.md` §13.14 (ADR 0021) research step for the parent account screens built in Launch 2 Increment 1 (Architecture Guardian finding 3). Here it comes **after** the build, so this file reviews the built screens against the evidence. It does not propose new options.

- **Screens reviewed (as built, phone captures at 390 px):**
  - sign-up with an invite code (`06`, `06b`) and the email-code check (`07`): `apps/web/src/components/account/SignUp.tsx`;
  - forgot password and reset (`09`, `10`): `ForgotPassword.tsx`;
  - portal home, linked (`08`) and not linked (`11`): `Portal.tsx`;
  - the parent path through sign-in `01` (`SignIn.tsx`). Sign-in itself was researched in `design/staff-dashboard/`.
- **Method:** web searches, then the products' own help pages and published design guidance. Public pages only: no sign-ups, trials, log-ins or forms (§13.14).
- **Screenshots:** none taken. The real sign-up and portal screens of these products are behind log-ins. Their help pages are text, so `design/parent-account/research/` stays empty.
- **Patterns only (§13.13).** Nothing here should be copied: no text, images, colours or logos from these products.
- Help pages can lag behind the live product. Where only a search summary could be read, the row says so.

---

## 1. Comparison

### 1a. Invite or activation codes, and linking to an existing record

| Product | How the account gets tied to the person's record | If there is no code, or it expired | Source |
|---|---|---|---|
| **Epic MyChart** (patient portal used by many US hospitals) | An **activation code** from the hospital: on the after-visit summary, by email or by text. The code is typed on a "Sign up" page. Duke shows the format `XXXXX-XXXXX-XXXXX`. UConn says the code is **not case sensitive**. | Many hospitals offer **"Sign up without a code"**, with an identity check instead. For an expired code, Johns Hopkins says to phone the help desk for a new one. | [MyChart help: sign up](https://www.mychart.org/l/en-us/help/sign-up/) · [Duke: create account](https://www.dukehealth.org/duke-mychart/guides/create-account) · [UConn sign-up page](https://mychart.uconn.edu/MyChart/Signup) (search summary) · [Hopkins FAQ](https://www.hopkinsmedicine.org/patient_care/mychart/mychart-faqs.html) (search summary) · [Cleveland Clinic activation help](https://my.clevelandclinic.org/resources/mychart-login-and-activation-issues) (search summary) |
| **SimplePractice client portal** (therapy practices, US) | The **practice sends an invitation email** when it saves the client's email. The client follows it and sets a password. Help pages give the practice a "Resend" option. | The practice can share its portal address, and the client asks for a sign-in email themselves. | [Portal invite troubleshooting](https://support.simplepractice.com/hc/en-us/articles/17128873739277) (search summary; the page blocks automated reading) · [Third-party walkthrough](https://www.docsie.io/tutorials/simplepractice/send-a-client-portal-link/) |
| **Jane App** (clinics, CA/US/UK/AU) | A **Welcome Email** sent from the patient's existing profile links the new login to that profile. **Staff can't create the login for the patient.** | Patients who never had a login create a new one first. | [Helping patients log in](https://jane.app/guide/helping-patients-log-in) (search summary) |
| **Expressable** (online speech therapy, US) | Its public pages describe the portal's contents (home practice, notes, messaging the therapist) but **not how families sign up or link**. Our saved screenshots in `research/expressable/` show only marketing pages. | Not public. | [Expressable portal article](https://expressable.com/learning-center/expressable/our-expressable-portal-helps-you-make-faster-progress-in-speech-therapy) |

**What most of them do**
1. A code or invitation from the clinic ties the account to the record. **We do the same.**
2. Their codes ignore capitals and are often grouped with dashes. **Ours already accepts any case, spaces and dashes, and reads O, I and L as 0 and 1** (`apps/api/src/auth/crypto.ts`).
3. They name **where the code came from** (after-visit summary, email, text). We say "the clinic gave you".
4. They **always offer a route for people with no code**, either by phone or with an identity check. We say "call or message the clinic", but give no number or link.

### 1b. Email-code verification

| Product or guide | Pattern | Source |
|---|---|---|
| **Google account** | If you sign up with an existing email, Google sends a **code to that email** before you set the password. Any email works; Gmail isn't needed. | [Create a Google Account](https://support.google.com/accounts/answer/27441?hl=en) |
| **Microsoft account** | Help for "didn't get the code" starts with: **check junk**, search for the sender, check filters. | [Troubleshoot verification codes](https://support.microsoft.com/account-billing/troubleshooting-verification-code-issues-409090c4-92b5-42b9-8ae6-bcc97e62fc48) (search summary) |
| **Jane App** | The code is valid 10 minutes. If it doesn't arrive, check spam or junk. If it expires, sign in again for a new one. | [Why am I asked to verify my email](https://jane.app/guide/why-am-i-being-asked-to-verify-my-email-when-logging-in) (search summary) |
| **GCash** (PH e-wallet) | A 6-digit code by SMS. If you ask too often, it tells you to **wait before asking for another**. It warns: **never share your code or MPIN with anyone, even people claiming to be GCash.** | [GCash: can't log in](https://help.gcash.com/hc/en-us/articles/900006273543) and [Change my MPIN](https://help.gcash.com/hc/articles/35221433022361) (search summaries; the pages block automated reading) |
| **Maya** (PH e-wallet) | Warns never to share a password or OTP, "even our representatives". | [Maya help](https://www.maya.ph/help) (search summary) |
| **GOV.UK Design System**, confirm an email address | The "check your email" page **shows the address it sent to**, lets people **resend or change to a different address**, and explains why a used or expired code no longer works. | [Confirm an email address](https://design-system.service.gov.uk/patterns/confirm-an-email-address/) |
| **web.dev**, one-time code fields | **One text field** with `inputmode="numeric"` and `autocomplete="one-time-code"`, not `type="number"`. Typing the code by hand must always work. | [SMS OTP form best practices](https://web.dev/articles/sms-otp-form) |
| **GOV.UK**, text input | **No placeholder text** used as a hint or example: it vanishes on typing, some screen readers skip it, and default styles fail contrast. | [Text input](https://design-system.service.gov.uk/components/text-input/) |

**What most of them do:** show the address the code went to; offer resend **and** change email; send people to spam or junk first; space out resends with a visible wait; and, in the Philippines, warn plainly against sharing codes. Codes are scam bait there.

### 1c. Password rule shown up front

| Source | What it says | Source link |
|---|---|---|
| **NIST SP 800-63B rev 4**, §3.1.1.2 | A password used on its own must be at least **15 characters**. No other composition rules. Allow password managers and autofill; **should** allow paste. **Should** offer a "show password" option. Check against a blocklist, and **give the reason** when a password is rejected. | [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html) |
| **GOV.UK Design System**, passwords | **Tell people the rules before they start**, and keep them the same everywhere a password is set. Allow paste. Block common passwords. | [Passwords pattern](https://design-system.service.gov.uk/patterns/passwords/) |
| **OWASP**, forgot password | The new password follows the same policy as everywhere else. OWASP suggests typing it twice; a Show toggle is the usual modern alternative (NIST above). | [Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) |

**Built version against this:** it already meets all of it: 15 characters shown up front, a "short sentence" tip, Show, paste and password managers allowed, a breached-list check with the reason given, and the same hint on sign-up and reset. The one gap is in the error state (§2, screen 06b).

### 1d. Forgot password without revealing whether an account exists (§3.15)

| Product or guide | Pattern | Source |
|---|---|---|
| **OWASP** | The **same message and the same response time** whether or not the account exists. Change nothing until a valid code is given. Single-use, time-limited codes. **Don't sign the person in automatically** after a reset. End other sessions. **Email a notice that the password was changed.** | [Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) |
| **Jane App** | "Forgot username or password": type the email or mobile number, then check the inbox. | [How to reset your Jane password](https://jane.app/guide/how-to-reset-your-jane-password) (search summary) |
| **GCash** | Starts from "Forgot MPIN?" on the log-in screen, sends a 6-digit code, then the new MPIN. The new MPIN can't match the last 3. **Biometric log-in is switched off after a reset**, and the app says so. | GCash help pages above (search summaries) |
| **GOV.UK passwords** | A failed sign-in doesn't say which part was wrong. | [Passwords pattern](https://design-system.service.gov.uk/patterns/passwords/) |

**Built version against this:** it already meets §3.15 and OWASP. The answer is the same for every email, a code is typed into the app (no link), there is no automatic sign-in, and sessions end (§3.11). Missing: telling the person that **other devices are signed out**, and a **"password changed" email** (a notification decision, not a screen one: §8, Chief AI).

### 1e. The empty state before a child is linked

| Product or guide | Pattern | Source |
|---|---|---|
| **NN/g**, empty states | Never leave the space blank. **Say what state the person is in**, **explain how the space gets filled**, and **give a direct way to do it** (a button or link). | [Designing empty states](https://www.nngroup.com/articles/empty-state-interface-design/) |
| **GOV.UK**, confirm an email (non-blocking loop) | Let people use what they can while one step is still pending, with a reminder of what's left. | [Confirm an email address](https://design-system.service.gov.uk/patterns/confirm-an-email-address/) |
| **MyChart** | With no code, the portal points to the hospital's help line, or to signing up with an identity check. | MyChart rows above |

**Built version against this:** the not-linked portal (`11`) is a bare form. The state isn't named ("not linked yet"), nothing explains what the code is for or how to get one, and there is no contact route.

---

## 2. Screen by screen: keep and change

Each list of changes is in priority order. All stay within `SKILL.md` §3 and §13 and `design/brand/brand.md`. Body text stays at least 16 px (§13.4, ADR 0024).

### Screen 06: Create a parent account

**Already good**
- The invite code comes first, so a parent without one finds out before typing anything else. The hint says spaces and dashes don't matter (matches MyChart).
- Only 4 fields. No password confirm field; Show is offered instead (NIST).
- The password rule is shown before typing, in plain words: "A short sentence works well" (GOV.UK, NIST).
- `autocomplete` is set for name, email and new password, so password managers work (§3.3).
- Errors are tied to their fields and focus moves to the first one (§13.4).

**Change**
1. **Make "No invite code?" an action, not a dead end.** Under the card, give the clinic phone `+63 960 842 3741` as a `tel:` link and the Messenger link, each at least 44 px tall. Use the NAP exactly as in `00 Project Brief.md`. Every product above gives people without a code a route. **Text NEEDS CLINIC APPROVAL** (who gives codes, and how).
2. **Say where the code comes from.** Describe the real delivery, e.g. "It's in the email from the clinic" or "The clinic sends it by email or Messenger." The clinic hasn't decided this yet. **NEEDS CLINIC APPROVAL; depends on §16.48** ("invite-only from the clinic's email").
3. **Add a privacy notice link** under the button ("How we use your details"). It's a link, not a forced checkbox. The Data Privacy Act expects a notice where details are collected. **Wording and page: NEEDS CLINIC APPROVAL / counsel** (§10.15–10.16).
4. **Email field:** use `autocomplete="username"` with the `new-password` field, so the browser saves the pair correctly. Consider a gentle "Did you mean …@gmail.com?" check for common typos, because a wrong address only shows up at the code step.
5. **Name field hint:** "The name the clinic knows you by." It helps the clinic match the account. No new data is asked.

### Screen 06b: Password too short

**Already good:** a warning icon plus words, in peach or navy rather than red (§13.7). Focus goes to the field. The reason is given (NIST).

**Change**
1. **Don't show the rule twice.** The hint ("At least 15 characters…") and the error currently say the same thing one under the other. Keep the hint, and make the error say what is new: "Your password has 9 characters. Add 6 more, or use a short sentence." Better still, add a quiet live count under the field ("9 of 15 characters") so most people never see the error. The count goes in an `aria-live="polite"` region, announced on a pause, not on every key.

### Screen 07: Check your email (code)

**Already good**
- It shows the address the code went to and says how long the code works (GOV.UK).
- One numeric field with `autocomplete="one-time-code"` (web.dev).
- "If this email already has an account, no code is sent" keeps the answer the same for every email.

**Change, most important first**
1. **The flow breaks if the browser tab reloads.** On a budget Android phone, switching to the Gmail app often makes Chrome drop the tab from memory. When the parent comes back, the page reloads at step 1 with empty fields. What happens then:
   - Signing up again with the same email "succeeds" but sends nothing, because the pending account exists (`auth.service.ts` signUp).
   - The copy then sends them to "sign in".
   - Sign-in answers "Open Create a parent account to get a new code" (`SignIn.tsx`), so they go round in a loop.
   - Fix: a **"Confirm your email" screen reachable on its own**, with email + code + "Send a new code". Link to it from sign-in when the email isn't confirmed yet, and from the sign-up page ("Already have a code? Confirm your email"). Nothing goes into browser storage (§3.7). The invite is then redeemed in the portal, which already works (`?invite=retry`).
   - Developer and Chief AI to confirm the API side; the resend endpoint already serves pending accounts.
2. **Add "Wrong email? Change it".** It goes back to step 1 with the fields kept in memory (GOV.UK). Today a typo can only be fixed by reloading.
3. **Add a short help line:** "Can't find it? Check Spam or Promotions. It comes from Love Faith Hope." (Microsoft, Jane). The exact sender name follows the Brevo setup.
4. **Add a code-safety line:** "Don't share this code. Clinic staff will never ask for it." (GCash, Maya). OTP scams are common in the Philippines. **NEEDS CLINIC APPROVAL**, because it is a promise the clinic must keep. The same line belongs in the code email (§3.5, §8).
5. **Space out "Send a new code".** After a send, show "You can ask for a new code in 0:45", then turn the link back on (GCash's wait message). Today a fast double tap uses up the 5 sends per hour (§3.18) and lands on the "Sign-in is paused" box, which is the wrong message (see §3 below).
6. **Remove the `000000` placeholder.** At grey 40 px it looks like a filled-in value (GOV.UK: no placeholder as an example). The label already says "Code from the email". The field can keep its wide spacing.

### Screens 09 and 10: Reset your password, and Set a new password

**Already good**
- Screen 10 says "If … has an account, we sent it a 6-digit code". That is §3.15 exactly (OWASP).
- A hidden `username` field lets password managers save the new password against the right email.
- After saving, it goes to sign-in with "Your password is changed" and does not sign in automatically (OWASP).
- The staff authenticator step appears only when the API asks for it, so parents never see it.

**Change**
1. **The "Send a new code" label on screen 10 doesn't match what it does.** It goes back to the email step and sends nothing. Either send a new code to the same email directly, with the same wait timer as on screen 07 (preferred: one tap), or rename it "Use a different email".
2. **Add the same spam help line and code-safety line as screen 07** (the second one NEEDS CLINIC APPROVAL).
3. **Say what the reset does**, near the button: "You'll be signed out on your other phones and computers." That is true because of §3.11. GCash tells users what a reset switches off.
4. **Remove the `000000` placeholder** (as on screen 07).
5. **A "password changed" email** to the account (OWASP). This is a notification decision, not a screen change: **for the Chief AI** (§8 / §3.17 sets the pattern for email changes).

### Screen 11: Portal, not linked yet (empty state)

**Already good:** it says who is signed in. The invite field is on the first screen. Error messages for bad, locked and staff-only codes are plain and point to the clinic.

**Change, most important first**
1. **Name the state and explain it** (NN/g). Use a status line with an icon and a word, in a neutral token (§13.6): "Not linked yet". Under it, one sentence: "Type the invite code from the clinic to see your child's sessions here." The clinic's family record is meant here, not a judgement about the child.
2. **Give a direct route for parents without a code:** Call and Messenger links, the same as on screen 06. **NEEDS CLINIC APPROVAL** for the wording and for any time promise ("the clinic will link you within …" must not be invented).
3. **Make sign-out quieter.** Two equal links under the main button compete with it. Keep "Sign out" and move "Sign out on all devices" to an account or settings area once one exists (§3.10 needs it somewhere). One primary action per screen.
4. **Depends on §16.48** (see §4): with open sign-up, this screen becomes "Add your child" with a "Waiting for the clinic to confirm" status (§3.20, §3.22), not only an invite box.
5. **My children (2026-12-17, ADR 0051):** a parent who isn't linked yet and opens "My children" sees "Your account isn't linked yet", with a button to this screen and no "Add a child" (`design/my-children/spec.md`, MC-05). After the code works, the child shows there as linked.

### Screen 08: Portal, linked

**Already good:** the success is shown as an icon plus words in a neutral box (§13.6), and focus moves to it after linking.

**Change**
1. **Replace the build-speak.** "Booking and your child's sessions come to this page in a later update" tells a parent nothing they can act on. Use a next step instead: "To book a session for now, message us on Messenger or call +63 960 842 3741," with both as links. **NEEDS CLINIC APPROVAL** (how parents book until portal booking ships).
2. **Greeting:** use the first word of the display name only ("Hello, Ana"). A long full name wraps to 2–3 lines at 360 px and pushes the content down. This is optional; the name is what the parent typed.
3. **Sign-out links:** as on screen 11.

### Sign-in 01: the parent path

**Coherent:** "For families and clinic staff" with one form; "Create a parent account" is one tap away; the "email confirmed" and "password changed" notices land here. These match screens 06–10.

**Change**
1. **Fix the loop for an unconfirmed email** (see screen 07, change 1). "Please confirm your email first. Open Create a parent account to get a new code" should become a link to the stand-alone Confirm your email screen.
2. **Label the sign-up link for the invite model:** "Have an invite code? Create a parent account". Then a parent without a code doesn't fill in the form for nothing. **Depends on §16.48.**

---

## 3. Shared wording issue: the "paused" box

`Paused` (`SignIn.tsx`) always says **"Sign-in is paused for 15 minutes. There were too many wrong tries on this account."** It is reused on sign-up, the code step, reset and the invite box. There the cause and the wait are different:

| Where | Real limit (§3.18, §3.21) | What the box says |
|---|---|---|
| Send a new code (screens 07, 10) | 5 sends per hour per account | "Sign-in is paused for 15 minutes" |
| Too many requests from one network | 20 per 15 minutes per IP | "…wrong tries on this account" |
| Invite code (screen 11) | 5 failures per account per 24 hours | "…paused for 15 minutes" |

**Change:** give each place its own sentence, with the time from `Retry-After`, e.g. "You've asked for a lot of codes. You can ask again at 3:40 PM." Keep the lock icon and neutral colours (§13.7). Keep "This protects children's records" only where it is true for that limit.

---

## 4. What depends on the owner's open choice (§16.48)

| If the owner picks… | What changes on these screens |
|---|---|
| **Invite-only from the clinic's email** (as built) | Keep the invite code as the first field. Screen 06 says the code is in the clinic's email (change 2). Sign-in says "Have an invite code?". The not-linked screen stays an invite box with contact links. **Option to check with the Chief AI:** the invite email could carry a link that fills in the code. §3.5 bans links only in verification and reset emails, but a code in a URL can end up in logs and browser history, so it needs an architecture decision. |
| **Open sign-up** (§3.20–3.22) | The invite code becomes optional ("Have a code from the clinic? Type it here"). The not-linked state becomes "Add your child", with a "Waiting for the clinic to confirm" status and the same answer whether or not the child matches (§3.22). The sign-in link becomes plain "Create a parent account". |
| **"See free times → sign up → confirm"** (booking first, PRD J4–J5) | Sign-up opens with the chosen time at the top ("You're booking Tue 10:00 AM, online") and the button reads "Create account and continue". After the email code, the parent goes straight back to confirm the booking, not to the portal home. |

Per §16.48 the Designer mocks both. Those mockups are a separate brief.

---

## 5. Recommended changes (summary, priority order)

1. **Fix the reload loop on the email-code step:** add a stand-alone "Confirm your email" screen (email + code + resend), linked from sign-in and sign-up. *Screens 07, 01. Developer + Chief AI (API check).*
2. **Give every dead end a way out:** Call (`tel:`) and Messenger links on sign-up "No invite code?", on the not-linked portal, and on the linked portal in place of "comes in a later update". *Screens 06, 11, 08. Wording NEEDS CLINIC APPROVAL.*
3. **Name the not-linked state:** "Not linked yet" as icon + word, one sentence on what the code does, then the field. Move "Sign out on all devices" out of the main card. *Screen 11.*
4. **Make the code screens kinder:** "Wrong email? Change it", a spam/Promotions tip, a resend timer, a code-safety line, and no `000000` placeholder. *Screens 07, 10. The safety line NEEDS CLINIC APPROVAL.*
5. **Correct mismatched messages:** context-specific "paused" text (§3 above); "Send a new code" on reset that really sends one; a password error that doesn't repeat the hint (better: a live count). *Shared, screens 10, 06b.*
6. Smaller ones: say "where the code comes from" (depends on §16.48); a privacy notice link (counsel); `autocomplete="username"` on sign-up email; "you'll be signed out elsewhere" on reset; a "password changed" email (Chief AI, §8).

---

## 6. Wording that needs clinic approval (§14, §1.9)

- How invite codes are given out, and the "No invite code?" text (screen 06, sign-in). NEEDS CLINIC APPROVAL.
- "Clinic staff will never ask for this code" (screens 07, 10 and the code emails). NEEDS CLINIC APPROVAL.
- How parents book until portal booking ships (screen 08). NEEDS CLINIC APPROVAL.
- Any time promise for linking or replies. **Do not write one** until the clinic gives it.
- The privacy notice link text and page. NEEDS CLINIC APPROVAL / counsel.
- No fees, credentials or clinical claims appear on these screens, and none are proposed.

## 7. Checks

- **slp-content-check:** no clinical claims, outcomes, credentials, fees, reviews or milestones on these screens or in this file (sections 1–4, 7: PASS). §8 Privacy in wording: PASS; the forms ask only email, name, password and code, and no child details. Section 9: nothing here needs SLP sign-off; the items in §6 need **clinic** approval.
- **Sample data:** none added. The screenshots reviewed use synthetic names (`Ana Halimbawa (synthetic)`, `@example.test`).
- **Rules kept:** the same answer whether or not an account exists (§3.15); no browser storage for the flow (§3.7); a code, not a link, in verification and reset emails (§3.5); 16 px body text (§13.4); status as icon + word in neutral tokens (§13.6, §13.7).

## 8. What could not be checked

- **Real in-app screens** of MyChart, SimplePractice, Jane, Expressable, GCash and Maya are behind log-ins or in apps. The rows above come from public help pages.
- **Blocked or summary-only pages:** SimplePractice, GCash and the Microsoft help pages refused automated reading or were read only as search summaries; the Jane, UConn, Hopkins and Cleveland Clinic rows are search summaries. These are marked in the tables.
- **Expressable's sign-up and portal flow** isn't public. The saved screenshots in `research/expressable/` are marketing pages only.
- **A Philippine bank app** (e.g. BPI) wasn't covered. GCash and Maya stand in for the money apps families use.
- **The Android tab-reload behaviour** (screen 07, change 1) is known platform behaviour (Chrome drops background tabs when memory is low). It wasn't reproduced on a device here. The Persona Tester or QA should try it on a budget Android phone: sign up, switch to Gmail, come back.
- **Laptop captures** weren't reviewed in detail. The card layout is the same at 1366 px.
