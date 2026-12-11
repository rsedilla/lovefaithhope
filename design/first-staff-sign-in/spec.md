# First staff sign-in: build spec for Option A

Status: **Build spec for Option A.** The project owner picked Option A on 2026-12-11. It follows ADR 0034 (the first staff account is made by a setup step, with no password; its first password code goes by email) and ADR 0035 (`SKILL.md` §16.75(a): the "Forgot your password?" page also serves a staff account with no password yet). Chosen is not approved: nothing here is approved by the clinic, the open questions in `notes.md` stay open, and every flag below stays visible in every build (§2.7, §14.1). Q2, Q3, Q5 and Q7 are decided by ADR 0044 (2026-12-11); this spec follows them. **Redrawn for ADR 0044 on 2026-12-11:** A-05 without the open-app link, A-06 without the password field in the normal case, A-06's "password needed" and "set-up already finished elsewhere" states, and the new "Make new recovery codes" screens (A-10 to A-12, section 3b). Mockup, screenshots and this text now agree.

- Mockup: `design/first-staff-sign-in/mockup.html?o=a`. Screens: `screens/a-*.png`.
- Background: `research-comparison.md` (R1–R8, X1–X7; section 6, N1–N6 and Y1–Y5, for the new screen), `notes.md` (open questions Q6, Q8, Q9, Q11 and Q13–Q17; Q4 is decided by the Chief AI (2026-12-12, `architecture/api-contracts.md` part 4); Q1 and Q10 are decided by ADR 0035, Q18 by ADR 0036, Q12 by ADR 0041, Q2, Q3, Q5 and Q7 by ADR 0044, Q19–Q22 by ADR 0045; wording W1–W38 (W38 owner-approved 2026-12-12), of which W18–W35 are owner-approved by ADR 0045 Decision 5 except the clinic parts named there).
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
| A-10 | Sign-in settings (the staff account area) | `/staff/account` | yes, second step done | no (section 3b) |
| A-11 | Make new recovery codes: password | `/staff/account/recovery-codes` | yes, second step done | no (section 3b) |
| A-12 | New recovery codes shown once | `/staff/account/recovery-codes`, codes held in memory | yes, second step done | no (section 3b) |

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
- **API call on load:** *start authenticator set-up*. It answers with a new setup key, its QR content and a sealed copy of the key. Decided by the Chief AI on 2026-12-12 (Q4; `architecture/api-contracts.md` part 4, ADR 0044 history): nothing is stored before the first code is confirmed; the page holds the key and the sealed copy in memory only, never in browser storage (§1.6); each visit or reload gets a new key. While loading: a grey block in place of the key, and **Next** disabled.
- Numbered list (it is a real sequence):
  1. "**Copy this setup key.**" The key in groups of four, selectable text. Button **Copy setup key** (tonal). After the press, a `role="status"` line: "Setup key copied. Now open your authenticator app." If the clipboard is refused: "Couldn't copy. Press and hold the key to copy it."
  2. "**Open your authenticator app** on this phone. Tap + or Add account, then Enter a setup key."
  3. "**Paste the key.** For the account name, type "Love Faith Hope". Keep "Time based"."
- **No "Or try opening my authenticator app" (`otpauth://`) link.** Decided by ADR 0044 Decision 4 (Q7, `SKILL.md` §3.13): setup is by setup key or QR code only. Drawn without it (`a-05`, `a-05b`, `a-e6`). Adding it later needs a test on her phone and app, and a new decision.
- Fold-out 1, "The app is on another phone or tablet? Scan a QR code": instructions, the QR code (an SVG with `role="img"` and a `title`, "QR code to scan with your authenticator app"), and "Can't scan it? Type the setup key on this page into the app." The key is the QR code's text alternative.
  - The QR code is drawn in the browser from the key. No request to any outside service, ever. Decided by ADR 0036 (Q18): it is drawn with `qrcode.react`'s SVG component, with an accessible title.
  - **From 900 px wide** (probably a computer): the fold-out is open and comes first, and step 2 reads "on your phone" (W11).
- Fold-out 2, "No authenticator app yet?": what the app is, "search for 'authenticator'", the two app names (W5), "Install one, then come back to this page." No store links.
- Primary: **Next: type the code** → `step=confirm`, key kept in memory. Link: "Stop for now and sign out" (*sign out on this device*, which an unconfirmed staff session may do, DM 1.1).
- **States:**
  - came back mid-way (signed out or closed after A-03, then signed in again): the same screen with an `alert-box ok` on top, "**Welcome back** Your password is already set. Two steps are left. Use the setup key shown here now. If "Love Faith Hope" is already in your app from an earlier try, delete that one first." (`a-e6`). Show it when the session is at the set-up stage and the page was not reached from A-04 in the same visit;
  - account in a cool-down (§3.18): `Paused`, reason `sign-in`, no key shown;
  - the key could not be loaded: `FormAlert` + **Try again**;
  - **setup key replaced** (the API answered 400 `setup_expired` on A-06: the sealed key was more than 10 minutes old, altered, or from another session; Q4 ruling in `architecture/api-contracts.md`): the page asks *start authenticator set-up* for a new key, drops the old key and sealed copy from memory, and comes back to this screen with the new key and an `alert-box ok` on top (info icon + words, `role="status"`, the same box as "Welcome back"): "**Here is a new setup key.** The earlier key stopped working. If "Love Faith Hope" is already in your authenticator app, delete it first. Then add the new key shown here." (W38, owner-approved 2026-12-12; `a-e7` in the mockup). Focus moves to the box (`tabindex="-1"`) so a screen reader reads it. The line names no cause and no blame: all three causes get the same answer, and it never says whether the key was altered or came from another session. The code she typed is not kept. If the new key cannot be loaded, show the "key could not be loaded" state instead. Whether `setup_expired` counts toward the cool-down (§3.18) is the API's to say; the contract does not say, and W38 does not depend on it.

### A-06 Confirm the first code (`/sign-in/code?step=confirm`)
- Step line: Step 2 of 4.
- H1 "Type the 6-digit code from the app". Sub: "Open your authenticator app and find "Love Faith Hope"."
- Fields:
  - Code from your authenticator app (code field). Hint: "The code changes every 30 seconds. Type the newest one."
  - Your password (`autocomplete=current-password`). **Not shown by default** (drawn without it, `a-06`). Decided by ADR 0044 Decision 2 (Q3): no re-check if her session started with a password sign-in less than 5 minutes before the code is confirmed. The field is added only when the API answers `password_required` (the page waited longer; `a-06b`). Its hint then says why it appeared: "You signed in more than 5 minutes ago, so we ask for your password once more." (W18; it replaces W16's "We ask once more, to be sure it's you.", which did not say why).
- Primary: **Confirm code**. Link: "Back to the setup key".
- **API call:** *finish authenticator set-up* with the first code, plus the current password only when the field is shown and the sealed copy of the key from memory (Q4, decided 2026-12-12). The API decides from the session's start time; the page never sends a time or a "recent" flag. On success the answer carries the 10 recovery codes, once, and this session becomes usable.
- **States:**

  | State | What shows | Screen |
  |---|---|---|
  | Code not 6 digits | "Type the 6 numbers from your authenticator app." (as built) | not drawn |
  | First code wrong | Under the code field: "That code didn't work. Check that your phone sets its time automatically, then type the newest code. A wrong code here doesn't lock you out." It does not count toward the cool-down (§3.18). The field is cleared and focused; the password is kept. | `a-e4` |
  | Password needed (API answers `password_required`: session started 5 minutes or more ago) | The password field is added under the code field, with its hint (W18). Focus moves to it; the code stays as typed. If the code has gone stale meanwhile, the next try gets the "first code wrong" message. The page never sends a time or a "recent" flag (§3.13). | `a-06b` |
  | Password wrong (`password_wrong`, only when the field is shown) | Under the password field: "That password doesn't match." (W12). This **does** count toward the cool-down (ADR 0015). The code is kept. | not drawn (the error line as on `a-11-e1`) |
  | Cool-down (§3.18, `too_many_attempts`) | `Paused`: "**Sign-in is paused for 15 minutes** There were too many wrong tries on this account. This protects children's records. Try again at 10:55 AM. You can finish setting up after the pause." The code field (and the password field, if it is shown) disabled, with the hint "You can type a code again after the pause."; the button is `aria-disabled`. The time comes from `Retry-After`. | `a-e5` |
  | Session ended meanwhile (`unauthorized`) | Go to `/sign-in`. | A-01 |
  | Setup key expired (`setup_expired`) | Fetch a new key and go back to `step=app`, which shows the "setup key replaced" notice (W38; see A-05 states). | `a-e7` |
  | Set-up already finished elsewhere | **New, not as built.** Do not move on quietly. The same screen (step line, heading and sub stay) shows a `FormAlert` (alert icon + words, dark peach border, never red), and focus moves to it (`tabindex="-1"`, `role="alert"`): "**An authenticator app is already set up for this account.** Did you just set it up yourself, maybe in another tab or on another phone? Then go on and type the 6-digit code from your app. **If it wasn't you, stop here. Contact the project owner straight away.**" (W17, `NEEDS CLINIC APPROVAL`). The code and password fields are removed. Primary: **Type the 6-digit code** (W35), which goes to the existing 6-digit sign-in step. Link: "Stop for now and sign out". Why: ADR 0044 "Bad / accepted risk" (someone with her session cookie could finish set-up first with their own app). How the page learns this: from the session read on load (the session is at "second step set up, not yet confirmed") or from the answer to *finish authenticator set-up*; the error code is the Chief AI's to name in the contract. | `a-06c` |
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
  - leaving before ticking: a link or button inside the site ("Home", the logo) opens the **leave dialog** (section 3b, "Leave dialog") with the A-07 text: "Your authenticator app is already on. If you leave now, these codes can't be shown again. You can make a new set later in Sign-in settings." (W32; `a-07b`). Close, reload or typing an address asks the browser for its standard "Leave this page?" prompt, which the site can't word (Q15). If she leaves anyway the second step is already on and the codes are gone; she makes a new set on A-11 (ADR 0044 Decision 3);
  - no codes in memory (she reloaded): go to `/staff`, **with no notice**. The page can't tell a reload before saving from one after, and keeps nothing to tell it (§1.6). "Sign-in settings" is always in the menu, and the leave dialog has already named it;
  - copy refused: "Couldn't copy. Press and hold the codes to copy them."

### A-08 Done (`/sign-in/code?step=done`)
- Step line: Step 4 of 4, Done.
- H1 "Your sign-in is ready". Sub: "From now on you sign in with your email, your password, then the 6-digit code from your app."
- List, icon + word: Password: Saved. Authenticator app: Added on your phone. Recovery codes: Saved by you. We can't show them again.
- Primary: **Open my calendar** → `/staff`.
- Foot: "Lost your phone later? Use a recovery code. No codes? Contact the project owner for a reset." (the built line, ADR 0022; W9).

### A-09 Staff home (`/staff`)
- As built. The mockup draws a stub only.

## 3b. Make new recovery codes (ADR 0044 Decision 3)

She replaces lost or used-up recovery codes while signed in. `SKILL.md` §3.13: "A signed-in staff user can make new recovery codes (password re-checked); the old ones stop working at once." DM 1.1 "New recovery codes" row and statement. One design (it extends option A); research findings used: N1–N6, avoided Y1–Y5 (`research-comparison.md` §6).

**Steps from the staff home: 4 taps and her password** (Menu on a phone, Sign-in settings, Make new recovery codes, password + Make new recovery codes), then saving the codes and ticking the box.

### Shared parts
- **Frame:** the built `AppShell` (deep-sage sidebar from 900 px; top bar with Menu below 900 px). No step line: this is not part of first sign-in.
- **New menu entry:** in the `Me` block of `AppShell`, between "Signed in as …" and "Sign out": **Sign-in settings** (key icon + word, `href="/staff/account"`, `aria-current="page"` on A-10 to A-12). Staff only; the parent shell does not get it in this build. In the phone drawer it sits in the same place.
- **Route rules** (as section 1): `/staff/account` and `/staff/account/recovery-codes` are static paths. On load the page reads the session: signed out → `/sign-in`; staff session whose second step isn't done → the existing 6-digit screen (or `/sign-in/code?step=app` while still enrolling). Codes live in page memory only, never in storage, the URL or a cache (§1.6, §3.7). A reload of A-12 lands on A-11's start state with nothing remembered (and is preceded by the browser's leave prompt).
- **Fields, boxes, busy and focus:** as section 2. On each screen change focus goes to the `h1`; `document.title` is "Make new recovery codes | Love Faith Hope" (A-11, A-12) and "Sign-in settings | Love Faith Hope" (A-10).

### A-10 Sign-in settings (`/staff/account`)
- H1 **Sign-in settings**. Sub: "Signed in as {email}." (W19)
- Card "Recovery codes" (`h2`, key tile): "If you lose your phone, a recovery code signs you in. Each code works once. We show a set only once, when it is made." (W20)
- **Codes left** (ADR 0045 Decision 2; W36, owner-approved 2026-12-11): a cream panel inside the card, icon + words, the number only, never a code:
  - 4 to 10 left: key icon, "**7 of 10 recovery codes left.**" (`a-10`);
  - 1 to 3 left: key icon, "**2 of 10 recovery codes left.**" and under it "Running low. Make a new set soon." (`a-10c`, mockup only);
  - 0 left: alert icon, "**No recovery codes left.**" and "Make a new set now, so you can still sign in if you lose your phone." (`a-10d`, mockup only).
  - Neutral colours only (navy text, sage icon); the low and empty states change the icon and words, not to a warning colour. Plain text, not a live region (the number doesn't change while she is on the page). If the count can't be read, the panel is left out and the rest of the page works.
- Primary button **Make new recovery codes** (link to A-11). (W20)
- Under the card: the built lost-phone line (W9, `NEEDS CLINIC APPROVAL`).
- Nothing else in this build: no password change, email change or session list here yet, and no "coming soon" items.
- **States:** loading = `ShellLoading` as built; after saving new codes (A-12 → here) an `alert-box ok` (`role="status"`) above the card: "**New recovery codes saved.** Your old codes no longer work. If you kept the old list on paper or in a file, throw it away or delete it." (W34; `a-10b`). The notice shows once and is not kept on reload; the count then reads "10 of 10". **API call on load:** *read my recovery codes count* (row 10 in section 4). No empty state; on an error the count panel is left out, as above.

### A-11 Make new recovery codes (`/staff/account/recovery-codes`)
- Back link at the top: "Sign-in settings" (chevron icon + words, 44 px).
- H1 **Make new recovery codes**. Sub: "Make a new set if you lost your codes, used most of them, or think someone else has seen them." (W21)
- Card:
  1. Warning box (alert icon, dark peach border, navy text; static, not a live region): "**Your current codes stop working straight away.** When you make new ones, every code you saved before stops working, even the ones you haven't used." (W22)
  2. Tip (info icon): "We show the 10 new codes only once. Have pen and paper or your password manager ready." (W23)
  3. A hidden `username` field with her email (`autocomplete=username`), so a password manager fills the right entry.
  4. Your password (`PasswordField` as built, `autocomplete=current-password`, Show/Hide). Hint: "We ask for it every time you make new codes." (W24)
  5. Primary **Make new recovery codes**; link **Keep my current codes** → A-10. (W25)
- **API call:** *make new recovery codes* with the current password. Always the password, at any session age (ADR 0044 Decision 2 and 3). One transaction (DM 1.1): the old set is deleted and 10 new ones are stored hashed. The answer carries the 10 codes once; it must be `Cache-Control: no-store`. No idempotency key: a second press after a lost answer is a new replacement, makes another set and sends its own notice email, which is what the network-error wording below tells her (ADR 0045).
- **Notice email (ADR 0045 Decision 1; W37, `NEEDS CLINIC APPROVAL`):** in the same transaction as the new codes, `lfh_auth` writes one outbox row for the "new recovery codes" notice to her account email; the outbox worker sends it like the code emails. The same replacement also writes one `audit.auth_event` row, `recovery_codes_replaced` (no IP address, code or count; ADR 0045 Decision 1); no new screen. Only on success: a wrong or missing password, a cool-down or a rolled-back attempt queues nothing. Never for the first set at first set-up (A-06/A-07). `payload` is always NULL; the email's date and time come from the row's `created_at` (DM 1.1, 1.9). So no code, no count, no IP address and no device can be in it (§8.9, permission case 14). The screen says nothing about the email (an environment without email sending sends none, ADR 0045 "Bad").
- **States:**

  | State | API answer | What shows | Screen |
  |---|---|---|---|
  | Start | none | As above. Focus on the `h1`. | `a-11` |
  | Password missing | none (checked on the page first); `400 password_required` if it reaches the API | Under the field: "Type your password." (W27). Focus to the field. | `a-11-e2` |
  | Password wrong | `400 password_wrong` (counts toward the cool-down, ADR 0015) | Under the field: "That password doesn't match. Your recovery codes have not changed." (W26). The field keeps what she typed, is selected and focused, `aria-invalid="true"`. | `a-11-e1` |
  | Cool-down or per-IP limit | `429 too_many_attempts` (one answer for both), `Retry-After` | The built `Paused` box (reason `sign-in`, lock icon) at the top of the card, focused: "**Sign-in is paused for 15 minutes** There were too many wrong tries on this account. This protects children's records. Try again at 10:55 AM. Your recovery codes have not changed. You can make new ones after the pause." (W28). Password field disabled; button `aria-disabled`; "Keep my current codes" stays a working link. Time in Manila time from `Retry-After`; without it, the built "Please try again later." | `a-11-e3` |
  | Making | in flight | Button: spinner + "Making codes…", disabled, `aria-busy`; the password field read-only. | `a-11-l` |
  | Server not reached, or a 5xx | network failure, `503`, other 5xx | `FormAlert` at the top of the card, focused: "**We couldn't reach the clinic's server.** We can't tell whether new codes were made. Check your connection and try again: a new set replaces any set made just now." (W29). The password stays typed. Why this wording: the request may have succeeded with the answer lost; then the old codes are already gone and only a new try shows her a set. | `a-11-e4` |
  | Session ended | `401 unauthorized` | Go to `/sign-in`. | A-01 |
  | Second step not done on this session | `401 second_factor_required` | Go to the existing 6-digit screen. | as built |
  | Success | `200` with 10 codes | Go to A-12 with the codes in memory. | `a-12` |

### A-12 New codes shown once (`/staff/account/recovery-codes`, codes in memory)
- `alert-box ok` (`role="status"`, check icon) at the top: "**New codes made.** Your old recovery codes no longer work." (W30)
- H1 **Save your new recovery codes**. Sub: the A-07 sub, unchanged ("… **This is the only time we show them.**").
- Card: **A-07's codes block, reused as one component**: the 10 codes as an ordered list (`aria-label="Your 10 recovery codes"`), Copy all codes / Download as a file / Print, the W6 note, the "I saved my recovery codes" tick row, and the primary button, here labelled **Back to Sign-in settings** (W30). The button is `aria-disabled` until the box is ticked, with A-07's blocked message and focus move. Pressed after ticking: go to A-10 with the W34 notice; the codes leave page memory.
- Download and print: as A-07 (Q9). The file and the printout also say "Made on {date}." in Manila time (W33, Q9), so she can tell the new list from an old one.
- No back link and no "Keep my current codes": the old codes are already gone.
- **States:** copy refused, as A-07; leaving before ticking: the leave dialog below (`a-12b`).

### Leave dialog (A-07 and A-12)
- When: the codes are on screen, the box is not ticked, and she uses any link or button that leaves the page inside the site: a menu item, the logo, "Home", "Sign-in settings", "Sign out". (Ticked: no dialog.)
- A native `<dialog>` opened with `showModal()`, `role="alertdialog"`, `aria-labelledby` the title, `aria-describedby` the body. Focus starts on **Stay and save them**; Escape and the backdrop also mean Stay; focus returns to the control she pressed.
- Title: "Leave without saving these codes?" Buttons: **Stay and save them** (primary), **Leave anyway** (ghost, then the navigation she asked for). (W31)
- Body on A-12: "Your new codes are already made, and your old codes have stopped working. If you leave now, these new codes can't be shown again, and you'd need to make another set." (W31). Body on A-07: W32.
- Close, reload and typed addresses: the browser's own `beforeunload` prompt (Q15). **Known gap:** the browser's Back button inside a client-routed page may leave without either prompt, depending on the router; the developer states in the PR which of the two catches it, or that neither does.

## 4. API calls this flow needs, in words

| # | Call | Signed in? | Exists? | What this flow needs from it |
|---|---|---|---|---|
| 1 | Ask for a password code (email) | no | yes | Also issues a first-password code when the email is a staff account that has no password yet. **One answer, the same status, body and timing** for: no account, a parent, a staff account with a password, a staff account without one, a disabled account, and an account over its send limit (§3.15; decided, ADR 0035 Decision 2). One send count for every code type (§3.18). |
| 2 | Set or reset the password (email, code, new password) | no | yes | Accepts a first-password code too. The same answers for a bad code and a refused password as today. To a caller without a valid code, the answer does not show which kind of account the email is (ADR 0035 Decision 3). Never asks for a second-step code with a first-password (`set_password`) code. A reset code for an active staff account follows §3.16, unchanged. Open: an active staff account with a password and no authenticator app yet (Q17, `SKILL.md` §16.76). |
| 3 | Sign in | no | yes | Unchanged. An account with no password answers like a wrong password. The answer already carries the "set up the second step" stage. |
| 4 | Read the current session | yes | yes | Unchanged. |
| 5 | Start authenticator set-up | yes, second step not done | **no** | Gives a new setup key and the label. Refused in a cool-down. Also gives the sealed copy, kept in page memory only; nothing stored until the first code is confirmed (Q4, decided by the Chief AI 2026-12-12). |
| 6 | Finish authenticator set-up (first code; current password only if the session started 5 minutes or more ago) | yes, second step not done | **no** | No password needed when the session started with a password sign-in less than 5 minutes earlier, checked by the API from the session's own start time (ADR 0044 Decision 2). Otherwise it answers "password needed". Wrong first code: not counted. Wrong password: counted. Cool-down: refused with the time it ends. Success: the 10 recovery codes, once; this session becomes usable (DM 1.1 "First enrolment"). |
| 7 | Sign out on this device | yes | yes | Unchanged. |
| 8 | Make new recovery codes (current password) | yes, second step done | **no** | Section 3b. Password always re-checked, at any session age (ADR 0044). Answers: `200` with the 10 codes once (`Cache-Control: no-store`); `400 password_required` (no password); `400 password_wrong` (counted toward the cool-down); `429 too_many_attempts` with `Retry-After`; `401 unauthorized`; `401 second_factor_required`. The old set is deleted and the new one stored in one transaction (DM 1.1), **with one outbox row for the notice email (W37, ADR 0045 Decision 1)**; a failed or refused attempt queues none. No log, audit row or outbox payload holds a code, the count, an IP address or a device (§10, permission case 14). |
| 9 | Read the current session, set-up stage | yes | yes | A-06 needs to tell "set-up already finished elsewhere" (the session is at "second step set up, not confirmed") from "still enrolling"; the contract names how (Chief AI). |
| 10 | Read my recovery codes count | yes, second step done | **no** | A-10. Two numbers only, for the signed-in user only: the unused codes and the size of the set (ADR 0045 Decision 2); never a code. The screen's "of 10" comes from the set size, not a fixed 10; under the second-factor gate (ADR 0045 Decision 2, DM 1.1 H1). Refused to a parent and to an unverified staff session (case 10). `Cache-Control: no-store`. |

Not in this flow and not in this build: the lost-phone reset (§16.71).

## 5. Accessibility checklist for the PR

- Keyboard: tab order is the reading order on every screen. A-05: Copy, fold-out 1, fold-out 2, Next, Sign out. A-07: Copy, Download, Print, checkbox, Continue. A-11: back link, password, Show, Make new recovery codes, Keep my current codes. A-12: Copy, Download, Print, checkbox, Back to Sign-in settings. The leave dialog traps focus (native modal `<dialog>`) and starts on "Stay and save them". The fold-outs are native `details`, so Enter and Space work. The 3 px navy focus ring shows on every control, the checkbox row included.
- Targets: every control at least 44 × 44 px (§13.4): fields and buttons 52 px, links 44 px, fold-out headers 52 px, checkbox row 56 px, Show/Hide 44 px.
- Text: 16 px or more everywhere. The one 14 px size is used only for the step chip and the flags.
- Paste, password managers and one-time-code fill work on all six fields (code from email, new password, sign-in password, authenticator code, password re-check on A-06 when shown, password on A-11). No `onpaste` handler, no split code boxes (WCAG 3.3.8).
- Timing (WCAG 2.2.1): the page sets no time limit. The email code's 15 minutes is said before she starts; an expired code costs nothing but a new one. The 30-second authenticator code is said under its field. The 60-second wait before "Send a new code" is written under the link and is not read out every second.
- Errors: text under the field, an alert icon, dark peach on white (5.2:1), `aria-invalid`, focus moved to the field. Pauses and notices are icon + words, never colour alone.
- Status lines ("copied", "new code sent") use `role="status"`.
- Reflow: no sideways scroll at 320 px or at 200% zoom. The setup key and the codes wrap.
- `prefers-reduced-motion`: the spinner does not spin; nothing else moves.

## 6. Not changed by this spec

- Sign-in for parents, sign-up, the existing 6-digit screen, the recovery-code screen at sign-in, reset for accounts that have a password.
- Every rule in `SKILL.md` §3 and §4.23, ADR 0014, 0015, 0022, 0034 and 0035, and `db/data-model.md` 1.1. In particular §3.16 stands: a staff password reset also needs the second-step code.
- API permission cases 8, 10, 11 and 14 still apply; the developer adds the tests for calls 5, 6 and 8 with the build (ADR 0044 "Tests": an old recovery code fails after a new set, and call 8 refuses without the password).
