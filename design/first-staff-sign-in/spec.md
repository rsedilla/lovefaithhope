# First staff sign-in: build spec for Option A

Status: **Build spec for Option A.** The project owner picked Option A on 2026-12-11. It follows ADR 0034 (the first staff account is made by a setup step, with no password; its first password code goes by email) and ADR 0035 (`SKILL.md` §16.75(a): the "Forgot your password?" page also serves a staff account with no password yet). Chosen is not approved: nothing here is approved by the clinic, the open questions in `notes.md` stay open (Q4 in particular), and every flag below stays visible in every build (§2.7, §14.1). Q2, Q3, Q5 and Q7 are decided by ADR 0044 (2026-12-11); this spec follows them. The mockup and screenshots were not redrawn for ADR 0044: where they differ (A-05's open-app link, A-06's password field), this text wins.

- Mockup: `design/first-staff-sign-in/mockup.html?o=a`. Screens: `screens/a-*.png`.
- Background: `research-comparison.md` (R1–R8, X1–X7), `notes.md` (open questions Q4, Q6, Q8, Q9, Q11 and Q13–Q17; Q1 and Q10 are decided by ADR 0035, Q18 by ADR 0036, Q12 by ADR 0041, Q2, Q3, Q5 and Q7 by ADR 0044; wording flags W1–W16).
- Look: `design/emc-style/spec-option-b.md` §1–§2 and §3.3. No new tokens or colours.
- This spec decides no rule. Where a rule is missing it says "open" and points to `notes.md`.
- The API calls are named in words. The Chief AI writes the contracts.

## 1. The flow in one table

| # | Screen | Route (static path; state in the query string or in memory, §2.3–2.4) | Signed in? | Built today? |
|---|---|---|---|---|
| A-01 | Sign in | `/sign-in` | no | yes, unchanged |
| A-02 | Ask for the code | `/forgot-password?first=1` | no | yes; new wording when `first=1` |
| A-03 | Code and new password | `/forgot-password?first=1`, second step held in memory | no | yes; new wording when `first=1` |
| A-04 | Sign in with the new password | `/sign-in?done=set` | no | yes; one new notice |
| A-05 | Authenticator app: setup key (QR code folded) | `/sign-in/code?step=app` | yes, second step not done | no: replaces the "contact the project owner" text |
| A-06 | Confirm the first code | `/sign-in/code?step=confirm` | yes, second step not done | no |
| A-07 | Recovery codes | `/sign-in/code?step=codes` | yes | no |
| A-08 | Done | `/sign-in/code?step=done` | yes | no |
| A-09 | Staff home | `/staff` | yes | yes |

- `first=1` and `step=` change **what the page shows only**. Neither is sent to the API, and no ID, email, key or code ever goes in a URL (§2.4, §3.7).
- `step=` is a hint, not a permission. On load the page asks the API for the session and corrects itself:
  - signed out → `/sign-in`;
  - second step already set up and this session not yet confirmed → the existing 6-digit screen;
  - session ready and no recovery codes held in memory → `/staff`;
  - `step=confirm` with no setup key in memory → `step=app`;
  - `step=codes` or `step=done` with no codes in memory → `/staff`.
- Nothing from this flow goes into `localStorage`, `sessionStorage`, a cookie or a service-worker cache (§1.6, §3.7). The email (A-02 to A-03), the setup key (A-05 to A-06) and the recovery codes (A-07) live in page memory only.

## 2. Shared parts

- **Frame:** `AuthFrame` as built (logo, Home, centred card, optional foot line).
- **Step line** (new, A-02 to A-08): chip "Step n of 4" + the step name, and a 4-part bar.
  - Steps: 1 Password, 2 Authenticator app, 3 Recovery codes, 4 Done.
  - `role="progressbar"`, `aria-valuemin="1"`, `aria-valuemax="4"`, `aria-valuenow`, `aria-valuetext="Step 2 of 4: Authenticator app"`.
  - A-01 and A-04 (plain sign-in) have no step line.
- **On every screen change:** focus goes to the `h1` (`tabindex="-1"`); `document.title` becomes "Step 2 of 4: Authenticator app | Love Faith Hope".
- **Fields:** `TextField` and `PasswordField` as built (label, hint, error tied with `aria-describedby`, `aria-invalid`, Show/Hide with `aria-pressed`). Paste is never blocked (§3.3).
- **Code fields:** one `input`, `inputmode="numeric"`, `autocomplete="one-time-code"`, `maxlength="6"`, no placeholder, spaces stripped before sending.
- **Boxes:** `FormAlert`, `Paused`, `alert-box ok` as built. Never red (§13.7).
- **Busy:** the primary button shows the spinner and a word ("Sending…", "Saving…", "Checking…") and is disabled against a double press.
- **Server or network failure, any screen:** "Something went wrong on our side. Please try again in a moment." / "We couldn't reach the clinic's server. Check your connection and try again." (as built). What she typed stays.
- **Offline:** the generic `/offline` page (§9). Nothing from this flow is cached.

## 3. Screens

### A-01 Sign in (`/sign-in`): no change
- The links stay as built: "Forgot your password?" and "New here? Create an account". No staff link is added.
- An account with no password answers like any wrong password: "That email and password don't match. Check them, or reset your password." (§3.15). That line already points her to the right page.

### A-02 Ask for the code (`/forgot-password?first=1`)
- Step line: Step 1 of 4, Password.
- H1 "Set your password". Sub: "Type the email the clinic set up for you. We'll send a 6-digit code to it."
- Field: Email (`type=email`, `autocomplete=username`, `inputmode=email`).
- Primary: **Send code**. Link: "Back to sign in".
- Without `first=1` the page is exactly as built ("Reset your password").
- **API call:** *ask for a password code* with the email. The same call the page makes today.
- **States:**
  - empty email: "Type the email you sign in with.";
  - not an email: "Check that this is a full email address.";
  - sent: go to A-03, **whatever the email was**;
  - too many requests from one network (the per-IP limit, §3.18): `Paused` with reason `tries`. An account over its own send limit is **not** shown here: it gets the same "sent" answer as every other email (ADR 0035 Decision 2).

### A-03 Code and new password
- Step line: Step 1 of 4.
- H1 "Choose your password". Sub: "If {email} has an account, we sent it a 6-digit code. It works for 15 minutes." (the built sentence, unchanged).
- Fields:
  - a hidden `username` field holding the email, so a password manager saves the pair;
  - Code from the email (code field);
  - New password (`autocomplete=new-password`). Hint: "At least 15 characters. A short sentence works well. You can use your password manager."
- Primary: **Save password**. Below: `ResendButton` (60-second wait, as built), `CodeTips`, "Wrong email? Change it".
- One more help line, **not drawn in the mockup**: "No email after a few minutes? Contact the project owner." (W8).
- **API call:** *set or reset the password* with the email, the code and the new password. The API decides whether the code is a first-password code or a reset code; the page does not know and is not told.
- **States:**

  | State | What shows | Screen |
  |---|---|---|
  | Code wrong, used, expired, or its 5 tries are gone (§3.6) | Under the code field: "That code didn't work, or it has expired. Check the email, or ask for a new code." One message for all four. | `a-e1` |
  | Password under 15 characters | Under the password field: "Your password has 9 characters. Add 6 more, or try a short sentence." Checked on the page first, then by the API. | `a-e2` |
  | Password on the breached list (§3.3) | "This password is on a list of leaked passwords. Please choose another." | `a-e3` |
  | Password over 256 characters | "Use 256 characters or fewer." (as built) | not drawn |
  | New code asked | `alert-box ok`: "If {email} has an account, a new code is on its way. Older codes stop working." The 60-second wait starts again. | not drawn (as built) |
  | Too many requests from one network (the per-IP limit, §3.18). An account over its own send limit gets the "new code asked" answer above instead (ADR 0035 Decision 2). | `Paused`, reason `resend`: "Please wait before asking for another code. … Your last code still works until it expires. You can ask again at 3:40 PM." | not drawn (as built) |
  | The API asks for the staff second step | Never with a first-password (`set_password`) code, so not in the first sign-in. With a reset code for an active staff account it follows §3.16, and the built field appears, unchanged. An active staff account with no authenticator app yet has no code to give: open, Q17 (`SKILL.md` §16.76). | as built |
  | Saved | Go to `/sign-in?done=set` when the page was opened with `first=1`, otherwise `/sign-in?done=reset` (as built). The page chooses by its own query string, not by anything the API says. | A-04 |

- A failed save keeps both fields as typed, and focus goes to the first field with an error.

### A-04 Sign in again (`/sign-in?done=set`)
- The built sign-in screen with one new notice: "Your password is set. Sign in to continue." (`alert-box ok`, `role="status"`).
- **API call:** *sign in* (as built). The answer says the session is at the "set up the second step" stage, and the page goes to `/sign-in/code?step=app`.
- Saving the first password does not sign her in; she signs in once with it here. Decided by ADR 0044 Decision 1 (Q2): saving a password with a code never signs anyone in.

### A-05 Authenticator app: setup key (`/sign-in/code?step=app`)
- Step line: Step 2 of 4, Authenticator app.
- H1 "Set up your authenticator app" (the built heading). Sub: "Clinic staff confirm each sign-in with a 6-digit code from an authenticator app. You set it up once."
- **API call on load:** *start authenticator set-up*. It answers with a new setup key and the account label for the app. Where the key is kept until A-06 is open (Q4). While loading: a grey block in place of the key, and **Next** disabled.
- Numbered list (it is a real sequence):
  1. "**Copy this setup key.**" The key in groups of four, selectable text. Button **Copy setup key** (tonal). After the press, a `role="status"` line: "Setup key copied. Now open your authenticator app." If the clipboard is refused: "Couldn't copy. Press and hold the key to copy it."
  2. "**Open your authenticator app** on this phone. Tap + or Add account, then Enter a setup key."
  3. "**Paste the key.** For the account name, type "Love Faith Hope". Keep "Time based"."
- **No "Or try opening my authenticator app" (`otpauth://`) link.** Decided by ADR 0044 Decision 4 (Q7): setup is by setup key or QR code only. The mockup still draws the link; do not build it. Adding it later needs a test on her phone and app, and a new decision.
- Fold-out 1, "The app is on another phone or tablet? Scan a QR code": instructions, the QR code (an SVG with `role="img"` and a `title`, "QR code to scan with your authenticator app"), and "Can't scan it? Type the setup key on this page into the app." The key is the QR code's text alternative.
  - The QR code is drawn in the browser from the key. No request to any outside service, ever. Decided by ADR 0036 (Q18): it is drawn with `qrcode.react`'s SVG component, with an accessible title.
  - **From 900 px wide** (probably a computer): the fold-out is open and comes first, and step 2 reads "on your phone" (W11).
- Fold-out 2, "No authenticator app yet?": what the app is, "search for 'authenticator'", the two app names (W5), "Install one, then come back to this page." No store links.
- Primary: **Next: type the code** → `step=confirm`, key kept in memory. Link: "Stop for now and sign out" (*sign out on this device*, which an unconfirmed staff session may do, DM 1.1).
- **States:**
  - came back mid-way (signed out or closed after A-03, then signed in again): the same screen with an `alert-box ok` on top, "**Welcome back** Your password is already set. Two steps are left. Use the setup key shown here now. If "Love Faith Hope" is already in your app from an earlier try, delete that one first." (`a-e6`). Show it when the session is at the set-up stage and the page was not reached from A-04 in the same visit;
  - account in a cool-down (§3.18): `Paused`, reason `sign-in`, no key shown;
  - the key could not be loaded: `FormAlert` + **Try again**.

### A-06 Confirm the first code (`/sign-in/code?step=confirm`)
- Step line: Step 2 of 4.
- H1 "Type the 6-digit code from the app". Sub: "Open your authenticator app and find "Love Faith Hope"."
- Fields:
  - Code from your authenticator app (code field). Hint: "The code changes every 30 seconds. Type the newest one."
  - Your password (`autocomplete=current-password`). Hint: "We ask once more, to be sure it's you." (W16, needs the owner's OK). **Not shown by default.** Decided by ADR 0044 Decision 2 (Q3): no re-check if her session started with a password sign-in less than 5 minutes before the code is confirmed. The field shows only when the API answers that the password is needed (the page waited longer). The mockup still draws it; build it hidden.
- Primary: **Confirm code**. Link: "Back to the setup key".
- **API call:** *finish authenticator set-up* with the first code, plus the current password only when the field is shown (and the key, if Q4 says the page holds it). The API decides from the session's start time; the page never sends a time or a "recent" flag. On success the answer carries the 10 recovery codes, once, and this session becomes usable.
- **States:**

  | State | What shows | Screen |
  |---|---|---|
  | Code not 6 digits | "Type the 6 numbers from your authenticator app." (as built) | not drawn |
  | First code wrong | Under the code field: "That code didn't work. Check that your phone sets its time automatically, then type the newest code. A wrong code here doesn't lock you out." It does not count toward the cool-down (§3.18). The field is cleared and focused; the password is kept. | `a-e4` |
  | Password needed (session started 5 minutes or more ago) | The password field appears with its hint (W16). Focus moves to it; the code stays as typed. If the code has gone stale meanwhile, the next try gets the "first code wrong" message. | not drawn |
  | Password wrong (only when the field is shown) | Under the password field: "That password doesn't match." (W12). This **does** count toward the cool-down (ADR 0015). | not drawn |
  | Cool-down (§3.18) | `Paused`: "**Sign-in is paused for 15 minutes** There were too many wrong tries on this account. This protects children's records. Try again at 10:55 AM. You can finish setting up after the pause." Both fields disabled, with the hint "You can type a code again after the pause."; the button is `aria-disabled`. The time comes from the API's answer. | `a-e5` |
  | Session ended meanwhile | Go to `/sign-in`. | A-01 |
  | Set-up already finished elsewhere | **New, not as built.** Do not move on quietly. The same screen shows a `FormAlert` (icon + words, never red) and focus moves to it: "**An authenticator app is already set up for this account.** Did you just set it up yourself, maybe in another tab or on another phone? Then go on and type the 6-digit code from your app. If it wasn't you, stop here. Contact the project owner straight away." Both fields are hidden. Primary: **Type the 6-digit code**, which goes to the existing 6-digit sign-in step. Link: "Stop for now and sign out". Why: ADR 0044 "Bad / accepted risk" (someone with her session cookie could finish set-up first with their own app). Like W8 and W9, the contact line needs the clinic's OK (`NEEDS CLINIC APPROVAL`). | not drawn |
  | Confirmed | Go to `step=codes` with the codes in memory. Focus the `h1`. | A-07 |

### A-07 Recovery codes (`/sign-in/code?step=codes`)
- Step line: Step 3 of 4, Recovery codes.
- H1 "Save your recovery codes". Sub: "If you lose your phone, one of these codes signs you in. Each code works once. **This is the only time we show them.**"
- The 10 codes as an ordered list (`aria-label="Your 10 recovery codes"`), two columns, selectable text. Their format is open (Q6).
- Three ways to keep them, each a full-width button, icon + word:
  - **Copy all codes** (tonal): one code per line. Status line: "Codes copied. Paste them somewhere safe."
  - **Download as a file**: a text file made in the browser, never fetched from the server. Its name and contents are open (Q9).
  - **Print**: the browser's print, with a print style that shows only the clinic name, the heading, the codes and "Each code works once."
- Note: "Keep them somewhere that isn't only this phone: on paper in a locked drawer, or in a password manager." (W6).
- Checkbox **I saved my recovery codes**, in a 56 px row.
- Primary: **Continue**. It is `aria-disabled` until the box is ticked. Pressed before that, it shows "Tick the box once your codes are saved. We can't show them again." under the checkbox (tied with `aria-describedby`) and moves focus to the checkbox.
- No time limit on this screen. Nothing is sent when she continues; the codes leave page memory.
- **States:**
  - leaving the page (close, back, reload) before ticking: ask the browser for its standard "Leave this page?" prompt. If she leaves anyway the second step is already on and the codes are gone. She can make a new set on the "Make new recovery codes" screen (ADR 0044 Decision 3, Q5);
  - no codes in memory (she reloaded): go to `/staff`. The "Make new recovery codes" screen is part of this build (ADR 0044) but **not designed yet**; the designer owes it before the developer builds it. Whether `/staff` then points her to it is for that design;
  - copy refused: "Couldn't copy. Press and hold the codes to copy them."

### A-08 Done (`/sign-in/code?step=done`)
- Step line: Step 4 of 4, Done.
- H1 "Your sign-in is ready". Sub: "From now on you sign in with your email, your password, then the 6-digit code from your app."
- List, icon + word: Password: Saved. Authenticator app: Added on your phone. Recovery codes: Saved by you. We can't show them again.
- Primary: **Open my calendar** → `/staff`.
- Foot: "Lost your phone later? Use a recovery code. No codes? Contact the project owner for a reset." (the built line, ADR 0022; W9).

### A-09 Staff home (`/staff`)
- As built. The mockup draws a stub only.

## 4. API calls this flow needs, in words

| # | Call | Signed in? | Exists? | What this flow needs from it |
|---|---|---|---|---|
| 1 | Ask for a password code (email) | no | yes | Also issues a first-password code when the email is a staff account that has no password yet. **One answer, the same status, body and timing** for: no account, a parent, a staff account with a password, a staff account without one, a disabled account, and an account over its send limit (§3.15; decided, ADR 0035 Decision 2). One send count for every code type (§3.18). |
| 2 | Set or reset the password (email, code, new password) | no | yes | Accepts a first-password code too. The same answers for a bad code and a refused password as today. To a caller without a valid code, the answer does not show which kind of account the email is (ADR 0035 Decision 3). Never asks for a second-step code with a first-password (`set_password`) code. A reset code for an active staff account follows §3.16, unchanged. Open: an active staff account with a password and no authenticator app yet (Q17, `SKILL.md` §16.76). |
| 3 | Sign in | no | yes | Unchanged. An account with no password answers like a wrong password. The answer already carries the "set up the second step" stage. |
| 4 | Read the current session | yes | yes | Unchanged. |
| 5 | Start authenticator set-up | yes, second step not done | **no** | Gives a new setup key and the label. Refused in a cool-down. Open: where the key waits (Q4). |
| 6 | Finish authenticator set-up (first code; current password only if the session started 5 minutes or more ago) | yes, second step not done | **no** | No password needed when the session started with a password sign-in less than 5 minutes earlier, checked by the API from the session's own start time (ADR 0044 Decision 2). Otherwise it answers "password needed". Wrong first code: not counted. Wrong password: counted. Cool-down: refused with the time it ends. Success: the 10 recovery codes, once; this session becomes usable (DM 1.1 "First enrolment"). |
| 7 | Sign out on this device | yes | yes | Unchanged. |

Not in this flow but needed beside it: **make new recovery codes** (DM 1.1; part of this build by ADR 0044 Decision 3; password always re-checked; screen owed by the designer, not designed yet), and the lost-phone reset (§16.71, not in this build).

## 5. Accessibility checklist for the PR

- Keyboard: tab order is the reading order on every screen. A-05: Copy, fold-out 1, fold-out 2, Next, Sign out. A-07: Copy, Download, Print, checkbox, Continue. The fold-outs are native `details`, so Enter and Space work. The 3 px navy focus ring shows on every control, the checkbox row included.
- Targets: every control at least 44 × 44 px (§13.4): fields and buttons 52 px, links 44 px, fold-out headers 52 px, checkbox row 56 px, Show/Hide 44 px.
- Text: 16 px or more everywhere. The one 14 px size is used only for the step chip and the flags.
- Paste, password managers and one-time-code fill work on all five fields (code from email, new password, sign-in password, authenticator code, password re-check when shown). No `onpaste` handler, no split code boxes (WCAG 3.3.8).
- Timing (WCAG 2.2.1): the page sets no time limit. The email code's 15 minutes is said before she starts; an expired code costs nothing but a new one. The 30-second authenticator code is said under its field. The 60-second wait before "Send a new code" is written under the link and is not read out every second.
- Errors: text under the field, an alert icon, dark peach on white (5.2:1), `aria-invalid`, focus moved to the field. Pauses and notices are icon + words, never colour alone.
- Status lines ("copied", "new code sent") use `role="status"`.
- Reflow: no sideways scroll at 320 px or at 200% zoom. The setup key and the codes wrap.
- `prefers-reduced-motion`: the spinner does not spin; nothing else moves.

## 6. Not changed by this spec

- Sign-in for parents, sign-up, the existing 6-digit screen, the recovery-code screen at sign-in, reset for accounts that have a password.
- Every rule in `SKILL.md` §3 and §4.23, ADR 0014, 0015, 0022, 0034 and 0035, and `db/data-model.md` 1.1. In particular §3.16 stands: a staff password reset also needs the second-step code.
- API permission cases 8, 10 and 11 still apply; the developer adds the tests for calls 5 and 6 with the build.
