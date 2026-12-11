# First staff sign-in: design notes

Status: **Option A chosen by the project owner on 2026-12-11 ("Yes, Option A"). §16.75(a) decided by the Chief AI as way 1 (ADR 0035).** Options B and C are kept below as the options not chosen. Chosen is not approved: every open question in section 4 except Q1 and Q10 (both decided by ADR 0035), Q12 (decided by ADR 0041), Q18 (decided by ADR 0036) Q2, Q3, Q5 and Q7 (decided by ADR 0044), Q4 (decided by the Chief AI on 2026-12-12) and Q19 to Q22 (decided by ADR 0045), and every wording flag in section 5 except W18 to W35 (owner-approved by ADR 0045 Decision 5, clinic parts excepted), stays as it is. 2026-12-11, UI/UX & Content Designer. Launch 2.

**Redrawn for ADR 0044 (2026-12-11).** A-05 no longer has the "Or try opening my authenticator app" link (Q7). A-06 has no password field in the normal case; the field is drawn only in its "password needed" state (`a-06b`, Q3), and the "set-up already finished elsewhere" state is drawn (`a-06c`). The new "Make new recovery codes" screens are A-10 to A-12 (Q5, `spec.md` section 3b). Mockup, screenshots, this file and `spec.md` now agree. Options B and C are not redrawn: they stay as the record of what was compared, open-app link and password field included.

- Mockup: `mockup.html` (one file; Option A, B, C buttons at the top, a screen list, and "Next screen"). `mockup.html?view=all&o=a` shows every screen of one option on one page.
- Research: `research-comparison.md`. Build spec for Option A: `spec.md`.
- All data is made up: "Tala", `tala@example.invalid`, a sample setup key, a drawing that looks like a QR code, sample recovery codes (§1.3). The clinic owner's name and title appear nowhere.
- No separate `brief.md` was written: the Chief AI's task brief set the scope, and the assumptions are listed here.

## 1. Recommendation (chosen 2026-12-11)

**Option A (one step per screen), with answer 1 to §16.75(a): the existing "Forgot your password?" page also serves an account that has no password yet.**

The project owner picked Option A on 2026-12-11. The Chief AI decided §16.75(a) as answer 1, recorded in ADR 0035 and `SKILL.md`. Options B and C, and answers 2 and 3, are the ones not chosen; they stay in this file, the mockup and `screens/` as the record of what was compared.

Why A:
1. **She does this once, on her phone, switching between three apps** (browser, email, authenticator). Each time she comes back to the browser, A shows one short screen with one thing to do. B shows a long page she has to find her place in (the authenticator part is about 1,900 px tall on a phone). Research R4.
2. **"Step 2 of 4" tells her how much is left** without the reading that B's checklist needs.
3. **It adds the least to build and to test.** Screens A-01 to A-04 are the built sign-in and forgot-password pages with new wording. Only four screens are new. B needs a new page that mixes signed-out and signed-in parts; C needs one more screen and one more choice.
4. **Same-phone first, without asking her a question.** The setup key comes first; the QR code is one tap away, and comes first on a wide screen. C asks "Where is your authenticator app?", which is one more decision for someone who may not know what the app is yet.

What A takes from the others: C's "no app yet?" help, as a fold-out (R5). B's "finished steps stay finished" idea, as the "Welcome back" notice.

What A costs: one more tap than C between pasting the key and typing the code ("Next: type the code").

### The three options side by side

| | A: one step per screen **(chosen)** | B: one page, three parts (not chosen) | C: helper first (not chosen) |
|---|---|---|---|
| Shape | 4 steps with a progress line; one task per screen | One page `/staff-setup`; parts 1–3 open one at a time; done parts fold to a tick | Asks where the app is, then shows only that way (key or QR), with the code field on the same screen |
| How she asks for the first code (§16.75(a)) | Answer 1: the "Forgot your password?" page | Answer 2: a new link on Sign in, and a new page | Answer 3: a page that is not linked; the project owner sends her the address |
| Screens before her calendar (same phone) | 8, counting Sign in | 7, counting Sign in; the later ones are long | 6; she starts on the first-time page |
| New pages to build | 0 new routes; 4 new screens on `/sign-in/code` | 1 new route | 1 new route; 5 new screens |
| Same-phone case | Key first; QR folded | Key first; QR folded | She picks; sees only her way |
| End | A "Done" screen, then her calendar | The checklist, all ticked, then her calendar | Lands on her calendar with a notice |
| Weak point | Key and code are on two screens | Long page; key, QR code, code and password all on one screen; signed-out and signed-in content on one address | One more question; a page she must keep the address of |
| Research used | R1–R8 | R1–R3, R5–R8 | R1–R8 |

## 2. §16.75(a): how she asks for the first code (decided: way 1, ADR 0035)

Way 1 is decided (ADR 0035). Ways 2 and 3 were not chosen. All three ways keep §3.5 (email only, a code, no link), §3.6 and §3.18. They differ in what "the same answer" has to cover.

| | 1. "Forgot your password?" serves both **(chosen, ADR 0035; drawn in A)** | 2. A new link on Sign in, new page **(not chosen; drawn in B)** | 3. A page that is not linked **(not chosen; drawn in C)** |
|---|---|---|---|
| What she does | Opens `/forgot-password` (the project owner can send her `/forgot-password?first=1`, which only changes the heading to "Set your password"), types her email | Taps "Clinic staff, first time here? Set your password" on Sign in | Opens an address the project owner sends her |
| New public way in | **None.** The same page and the same API call as today | One more public call that sends codes | One more public call that sends codes |
| What "the same answer" must cover | One answer for five cases: no account, a parent, staff with a password, staff without one, over the send limit. Four of the five are already built that way. | The new call needs its own same answer: "If this email has a staff account waiting for its first password, we sent a code". It must not differ for a parent, a claimed staff account or nobody. | As 2. |
| Wrong door | **There is none.** Whatever state her account is in, this page sends the right code. | If she uses the link after her password is set (say, a second try next week), she gets the same message and **no email, with no reason given**. The same if a parent taps it. | As 2. |
| What it shows the public | Nothing new | A staff link on a page parents use | Nothing, but hiding an address protects nothing; the call is still public |
| Send limits (§3.18) | One per-account count of sends, shared by reset and first-password codes | A second sender to limit and test | As 2. |
| To build and test | The password call learns to issue and accept a first-password code. No new page. | New page, new call, new tests | As 2, plus an address to hand over |

Why 1: with one door there is no wrong door, and the hardest part of "the same answer" is not having two places that can drift apart. An account with no password already answers a sign-in try with "…or reset your password", which points to this page.

Three things answer 1 needs from the API (for the Chief AI's contract):
1. **The answer to "send a code" is identical in status, body and timing** for all five cases above. That includes an account **over its send limit**: if that case answered "too many requests" only for emails that exist, it would give away which emails have accounts. Decided by ADR 0035 Decision 2, which also names a sixth case, a disabled account (Q10).
2. **The page never tells the API it is a first time.** `first=1` changes wording only. The API decides from the account.
3. **The second step (code + new password) answers the same** for a first-password code and a reset code, to a caller without a valid code (ADR 0035 Decision 3). It never asks for a second-step code with a first-password (`set_password`) code. A reset code for an active staff account follows §3.16 (the second-step code is needed too), which is what the built call does for every account that is not a parent. That leaves a gap, Q17.

## 3. Assumptions made (no questions could be asked mid-way)

1. Saving the first password does **not** sign her in; she signs in with it once, as after a reset today (Q2). **Decided by ADR 0044 Decision 1:** saving a password with a code never signs anyone in. Step 4 (A-04) stays.
2. ~~The password is asked again when the first authenticator code is confirmed, because `db/data-model.md` 1.1 says so (Q3).~~ **Replaced by ADR 0044 Decision 2:** the password is not asked again if she signed in with it less than 5 minutes before she confirms the first code. So the password field on A-06 normally does not show. It shows only when the API asks for it, because the page waited longer.
3. A new setup key is made each time the set-up screen is opened. The wording works either way (Q4).
4. Recovery codes are shown once, at the end of set-up, and never again (§3.13). If they are lost, she makes a new set on the "Make new recovery codes" screen (ADR 0044 Decision 3; designed as A-10 to A-12, Q5).
5. Setup is by setup key or QR code only. No "open my authenticator app" link (ADR 0044 Decision 4, Q7).
6. No SMS, no security questions, no links in emails (§1.4, §3.5).
7. The project owner tells her, outside the site, that her account is ready and where to start. The site itself never says an account exists.
8. Look: Option B of `design/emc-style`, the built `AuthFrame`, fields, alert boxes and "paused" box. The only new parts are the step line, the numbered how-to list, the key box, the fold-outs, the codes list and the tick row.
9. The "Make new recovery codes" screen sits in a new "Sign-in settings" page (`/staff/account`), reached from the "Signed in as" block of the built staff menu (`AppShell`). No staff account area existed; this is its first page, holding only the recovery codes card for now (Q21). The new parts there are the leave dialog and the warning box; everything else reuses A-07 and the built shell.

## 4. Open questions

| # | Question | Who | What the mockup does meanwhile |
|---|---|---|---|
| Q1 | §16.75(a): which way she asks for the first code. **Decided 2026-12-11: way 1 (ADR 0035).** | Chief AI (decision record + `SKILL.md`) | Section 2: answer 1, as drawn in Option A. **The `OPEN §16.75(a)` flag drawn at the foot of screen A-02 (`a-02-ask-code`, phone and laptop screenshots, and the mockup) is void since ADR 0035**; the build does not show it. The same flags on the B and C screens stay as the record of the options not chosen. |
| Q2 | Does saving the first password sign her in, or does she sign in afterwards? Not written anywhere. **Decided 2026-12-11 by the project owner (ADR 0044 Decision 1): she signs in once with the new password.** Saving a password with a code never signs anyone in. | Chief AI | Signs in afterwards (A-04). Matches the decision; step 4 stays. |
| Q3 | The password re-check at first authenticator set-up (DM 1.1). Following the rules as written she types her new password **three times in a few minutes**: to set it, to sign in, and to confirm the app. The rule guards against a stolen session; a password manager fills the field. Keep it, or count a sign-in made moments ago? **Decided 2026-12-11 by the project owner (ADR 0044 Decision 2): no re-check if she signed in with her password less than 5 minutes earlier.** First set-up only; password change, email change and new recovery codes always re-check. The owner accepted a risk with this (ADR 0044 "Bad / accepted risk"): someone with her session cookie could finish set-up first with their own app. So if set-up turns out to be finished already, A-06 does not move on quietly. It says so plainly. If it wasn't her, it tells her to contact the project owner straight away. If it was, it offers the 6-digit step (`spec.md` A-06, "Set-up already finished elsewhere"; drawn as `a-06c`). | Chief AI | Redrawn: no field on `a-06`; the field only on `a-06b`, shown when the API answers `password_required`. Its hint is now W18, which says why it appeared (W16 did not); W18 needs the owner's OK. |
| Q4 | Where the setup key waits between "show the key" and "confirm the first code": on the server with the session, or in page memory and sent back. Never in browser storage (§1.6). Does a reload make a new key? | Chief AI | **Decided by the Chief AI 2026-12-12** (`architecture/api-contracts.md` part 4, ADR 0044 history): nothing is stored before the first code is confirmed; the page holds the key and a sealed copy in memory only; each visit or reload gets a new key. A sealed key that is too old, altered or from another session gets `setup_expired` (W38). |
| Q5 | **If she closes the page on the recovery codes before saving them, the second step is on and the codes are gone.** `db/data-model.md` 1.1 allows "new recovery codes" (signed in, password re-checked), but no screen for it is designed or built, and the lost-phone reset is not built either (§16.71). Recommended: build a small "Make new recovery codes" screen in the staff account area with this flow. **Decided 2026-12-11 by the project owner (ADR 0044 Decision 3): the screen is part of this build.** Signed in with the second step done, password always re-checked, a new set of 10 shown once, the old codes stop working in the same step. | Chief AI / owner (scope) | **Designed 2026-12-11:** A-10 Sign-in settings, A-11 password and warning, A-12 the new codes (A-07's codes block reused), and a leave dialog for A-07 and A-12. `spec.md` section 3b; screens `a-10`, `a-11-*`, `a-12*`. |
| Q6 | Recovery code format: length, grouping, letters used. The built sign-in takes 8 to 24 characters and ignores spaces and dashes. | Chief AI / developer | 8 characters as `XXXX-XXXX`, sample values. |
| Q7 | The "Or try opening my authenticator app" link (`otpauth://`). Research says it is unreliable on Android. It needs a test on her phone and her app. If it stays, the label inside it puts her email into the authenticator app (Q14). **Decided 2026-12-11 by the project owner (ADR 0044 Decision 4): no link for now.** Setup is by QR code or setup key only. Adding it later needs a test on her phone and app, and a new decision. | Owner (test), Chief AI | Redrawn without it (`a-05`, `a-05b`, `a-e6`). Options B and C still draw it, as the record. |
| Q8 | Which authenticator apps we name. Naming one reads as a recommendation. | Owner | Google Authenticator and Microsoft Authenticator, flagged. No store links. |
| Q9 | The downloaded file: its name, what it says, and whether a file of codes on her phone is acceptable. §1.6 is about what the site stores; this is her own download, but it is worth a yes. | Chief AI / owner | `love-faith-hope-recovery-codes.txt`: clinic name, "Made on {date}." (added for new sets, W33, so an old list can be told from the new one), "Each code works once.", the codes. No email, no name. The same for A-07 and A-12. |
| Q10 | Does "send a code" answer the same when the account is over 5 sends an hour? And do first-password and reset sends share one count? **Decided, ADR 0035 Decision 2:** the same answer in every case, the send limit included; one count for every code type. | Chief AI | As decided. |
| Q11 | The first-password email: subject, preview line (§8.9) and text. Not written yet. | Designer, next brief; clinic approves | Not drawn. |
| Q12 | §16.75(b), which inbox a staging staff account uses. **Decided 2026-12-11 by ADR 0041:** a test inbox the project owner owns; the clinic owner's address only on production. | Owner | Not touched by this design. |
| Q13 | Who she contacts when the email never comes. If the address was mistyped at set-up, only the ADR 0034 undo fixes it, and the site must not say why. | Owner / clinic | A flagged line in the spec (W8), not drawn. |
| Q14 | The account name shown inside her authenticator app: "Love Faith Hope" alone, or with her email. | Chief AI | "Love Faith Hope" alone. |
| Q15 | May the recovery codes screens (A-07, A-12) ask the browser for its "Leave this page?" prompt? Inside the site the design uses its own leave dialog (W31, W32); the browser prompt covers close and reload only. | Chief AI | The spec asks for both. Known gap: the browser's Back button may leave without either, depending on the router (`spec.md` 3b). |
| Q16 | A walk-through on a real budget Android phone: switch to the email app and to the authenticator app, come back, and see whether the browser reloads the page and drops the email or the key from memory. The parent-account research flagged the same risk. | Persona Tester / QA after the build | The "Welcome back" state and the route rules in the spec are the answer if it does. |
| Q17 | **An active staff account that has a password but no authenticator app yet, and forgets the password, has no way in.** This is her state if she stops after A-03, or after a lost-phone reset. §3.16 says a staff password reset also needs the second-step code, and she has none to give. Now `SKILL.md` §16.76. | Chief AI | Nothing: the spec follows §3.16 as written and draws no screen for this case. |
| Q18 | How the QR code on A-05 is made. The web app has no QR library, and a new library needs an ADR (§1.10, §15.3). A QR library with its own ADR, or a hand-written encoder? Needed before the build. **Decided 2026-12-11, ADR 0036: `qrcode.react`, drawn in the browser.** | Chief AI | The mockup shows a drawing, not a real QR code. |
| Q19 | **An email notice when new recovery codes are made?** NIST SP 800-63B §4.2.1 says a replacement set "SHALL" send a notification; OWASP says to tell the person when a factor changes (`research-comparison.md` §6.2). `SKILL.md` has a notice for email changes (§3.17) but none for recovery codes. With one staff account it would tell her if someone else made a set in her session. It needs a rule (§3.13), an outbox email and its wording (§8). **Decided 2026-12-11 by the project owner (ADR 0045 Decision 1): yes**, an email notice every time new codes are made, not for the first set. | Chief AI / owner | The email text is W37 (`NEEDS CLINIC APPROVAL`); `spec.md` 3b "Notice email" and API row 8. Each replacement also writes one audit event, `recovery_codes_replaced` (no IP address, code or count; ADR 0045 Decision 1), with no new screen. No line on screen promises an email. |
| Q20 | Show how many unused codes are left on Sign-in settings ("7 of 10 left")? It would tell her when to make a new set. **Decided 2026-12-11 (ADR 0045 Decision 2): yes**, the number only. | Chief AI | Drawn on A-10 (`a-10`; low and empty states `a-10c`, `a-10d` in the mockup). Wording W36; API row 10. |
| Q21 | The account area's name and place: "Sign-in settings" in the menu's "Signed in as" block (next to Sign out), at `/staff/account`. **Decided 2026-12-11 (ADR 0045 Decision 3): as drawn.** | Owner | As drawn. |
| Q22 | The cool-down box on A-11 keeps the built heading "Sign-in is paused for 15 minutes", although she is signed in. **Decided 2026-12-11 (ADR 0045 Decision 4): keep the built box with W28's extra line.** | Chief AI / owner | As drawn (`a-11-e3`). |

## 5. Wording that needs approval

None of it is clinical: no claim, fee, credential or outcome. **Nothing here needs SLP approval.** It needs the owner, and the clinic where it makes a promise about what the clinic does.

| # | Text | Where | Needs |
|---|---|---|---|
| W1 | "Set your password" / "Type the email the clinic set up for you. We'll send a 6-digit code to it." | A-02, B, C | Owner |
| W2 | "Choose your password" | A-03, C | Owner |
| W3 | "Your password is set. Sign in to continue." | A-04, B, C | Owner |
| W4 | The app steps: "Tap + or Add account, then Enter a setup key", "Keep 'Time based'", "Scan a QR code". **These are the menu words of one app; other apps use other words.** | A-05, B, C | Owner, after Q8 |
| W5 | "Google Authenticator and Microsoft Authenticator both work." | "No authenticator app yet?" | `NEEDS OWNER APPROVAL` (Q8) |
| W6 | "Keep them somewhere that isn't only this phone: on paper in a locked drawer, or in a password manager." | Recovery codes | `NEEDS OWNER APPROVAL`; the clinic should agree, since it is advice about her clinic's access |
| W7 | "Don't share this code with anyone. Clinic staff will never ask for it." | Code tips (as built) | `NEEDS CLINIC APPROVAL` (already flagged in the build) |
| W8 | "No email after a few minutes? Contact the project owner." | A-03 (spec only) | `NEEDS CLINIC APPROVAL` (Q13) |
| W9 | "Lost your phone later? Use a recovery code. No codes? Contact the project owner for a reset." | Done screens | `NEEDS CLINIC APPROVAL` (as built; ADR 0022 awaits her confirmation) |
| W10 | "This protects children's records." and "You can finish setting up after the pause." | The paused box | Clinic (first sentence, as built); owner (second) |
| W11 | Wide-screen wording: "on your phone" in place of "on this phone". | A-05 from 900 px | Owner |
| W12 | "That password doesn't match." | A-06 (spec only) | Owner |
| W13 | "Clinic staff, first time here? Set your password"; "If … has a staff account that is waiting for its first password, we sent it a 6-digit code."; "The project owner sends you this page's address. It is not linked from the website." | B and C only | `OPEN §16.75(a)` |
| W14 | "A wrong code here doesn't lock you out." | First-code error | Owner. True today (§3.18); it must change if that rule does. |
| W15 | "This is the only time we show them." / "We can't show them again." | Recovery codes, Done | Owner. True by §3.13. |
| W16 | "We ask once more, to be sure it's you." | Password re-check (options B and C only now) | **Replaced in option A by W18** (2026-12-11), which says why the field appeared. Kept here as the record. |
| W17 | "An authenticator app is already set up for this account. Did you just set it up yourself, maybe in another tab or on another phone? Then go on and type the 6-digit code from your app. If it wasn't you, stop here. Contact the project owner straight away." | A-06 "Set-up already finished elsewhere" (`a-06c`) | `NEEDS CLINIC APPROVAL` (ADR 0044 "Bad / accepted risk") |
| W18 | "You signed in more than 5 minutes ago, so we ask for your password once more." | A-06 password hint, only when the API answers `password_required` (`a-06b`) | **Owner-approved 2026-12-11 (ADR 0045 Decision 5).** True by ADR 0044 Decision 2. |
| W19 | Menu entry and heading "Sign-in settings"; sub "Signed in as {email}." | Staff menu, A-10 | **Owner-approved 2026-12-11 (ADR 0045)** |
| W20 | Card "Recovery codes": "If you lose your phone, a recovery code signs you in. Each code works once. We show a set only once, when it is made." Button "Make new recovery codes". | A-10 | **Owner-approved 2026-12-11 (ADR 0045)** |
| W21 | "Make a new set if you lost your codes, used most of them, or think someone else has seen them." | A-11 sub | **Owner-approved 2026-12-11 (ADR 0045)** |
| W22 | "**Your current codes stop working straight away.** When you make new ones, every code you saved before stops working, even the ones you haven't used." | A-11 warning | **Owner-approved 2026-12-11 (ADR 0045)** |
| W23 | "We show the 10 new codes only once. Have pen and paper or your password manager ready." | A-11 tip | **Owner-approved 2026-12-11 (ADR 0045)** |
| W24 | "We ask for it every time you make new codes." | A-11 password hint | **Owner-approved 2026-12-11 (ADR 0045)** |
| W25 | Buttons and links: "Make new recovery codes", "Making codes…", "Keep my current codes", back link "Sign-in settings". | A-11 | **Owner-approved 2026-12-11 (ADR 0045)** |
| W26 | "That password doesn't match. Your recovery codes have not changed." | A-11, wrong password | **Owner-approved 2026-12-11 (ADR 0045)** |
| W27 | "Type your password." | A-11, empty password | **Owner-approved 2026-12-11 (ADR 0045)** |
| W28 | The built pause box plus "Your recovery codes have not changed. You can make new ones after the pause." | A-11 cool-down (`a-11-e3`) | **Owner-approved 2026-12-11 (ADR 0045)**, except the built "This protects children's records.", which stays `NEEDS CLINIC APPROVAL` (as W10; flagged on `a-11-e3`) |
| W29 | "**We couldn't reach the clinic's server.** We can't tell whether new codes were made. Check your connection and try again: a new set replaces any set made just now." | A-11, network or server failure | **Owner-approved 2026-12-11 (ADR 0045)** |
| W30 | "**New codes made.** Your old recovery codes no longer work."; heading "Save your new recovery codes"; button "Back to Sign-in settings". | A-12 | **Owner-approved 2026-12-11 (ADR 0045)** |
| W31 | Dialog: "Leave without saving these codes?" / "Your new codes are already made, and your old codes have stopped working. If you leave now, these new codes can't be shown again, and you'd need to make another set." / "Stay and save them" / "Leave anyway". | A-12 leave dialog (`a-12b`) | **Owner-approved 2026-12-11 (ADR 0045)** |
| W32 | "Your authenticator app is already on. If you leave now, these codes can't be shown again. You can make a new set later in Sign-in settings." | A-07 leave dialog (`a-07b`) | **Owner-approved 2026-12-11 (ADR 0045)** |
| W33 | "Made on {date}." | Downloaded file and printout (A-07, A-12) | **Owner-approved 2026-12-11 (ADR 0045)**; the rest of the file stays open with Q9 |
| W34 | "**New recovery codes saved.** Your old codes no longer work. If you kept the old list on paper or in a file, throw it away or delete it." | A-10 after saving (`a-10b`) | **Owner-approved 2026-12-11 (ADR 0045)** |
| W35 | Button "Type the 6-digit code" | A-06 "Set-up already finished elsewhere" | **Owner-approved 2026-12-11 (ADR 0045)** |
| W36 | Codes left: "**7 of 10 recovery codes left.**" (the number changes; 4 to 10 left: this line alone). 1 to 3 left: the same line, then "Running low. Make a new set soon." 0 left: "**No recovery codes left.**" then "Make a new set now, so you can still sign in if you lose your phone." | A-10 (`a-10`; `a-10c`, `a-10d` in the mockup) | **Owner-approved 2026-12-11**, all three states as written (ADR 0045 Decision 2) |
| W37 | Notice email, sent when new recovery codes are made (not for the first set). **Subject:** "A change to your Love Faith Hope sign-in" **Preview line:** "Please check that this was you." **Body:** "Hello, / New recovery codes were made for your Love Faith Hope staff account on {date} at {time} (Manila time). The codes you had before no longer work. / If this was you, you don't need to do anything. / If it wasn't you, contact the project owner straight away. / We will never ask you for your password, your recovery codes or the 6-digit code from your app. / Love Faith Hope Speech Therapy" (the slashes mark paragraphs). No code, no count, no IP address, no device, no link. The same replacement also writes one audit event, `recovery_codes_replaced` (no IP address, code or count; ADR 0045 Decision 1). | Email (outbox), `spec.md` 3b | `NEEDS CLINIC APPROVAL` (ADR 0045 Decision 5: an email the clinic sends; it names the project owner as the contact, like W8, W9 and W17) |
| W38 | "**Here is a new setup key.** The earlier key stopped working. If "Love Faith Hope" is already in your authenticator app, delete it first. Then add the new key shown here." Same answer for all three causes (older than 10 minutes, altered, another session); it names no cause. Replaces the developer's placeholder "This set-up has expired. Please start again with the new setup key below." | A-05 "setup key replaced", after `setup_expired` on A-06 (`a-e7` in the mockup; Q4 ruling) | **Owner-approved 2026-12-12** |

Flags drawn in the mockup: `NEEDS CLINIC APPROVAL`, `NEEDS OWNER APPROVAL`, `OPEN §16.75(a)`, `OPEN: CHIEF AI`. W18–W36 carry no flag on screen: they are owner-approved (W18–W35 by ADR 0045 Decision 5, W36 on 2026-12-11). Still flagged: W17 and W28's built line (clinic), and the reused W6 ("Keep them somewhere that isn't only this phone", owner, not part of ADR 0045) and W9 (clinic) lines. W37 is an email, so its flag is this table. W38 carries no flag on screen: it is owner-approved (2026-12-12).

## 6. Checks

### 6.1 Sizes (the "done when" check)
Checked with a script in the browser, on the `?view=all` page of each option, not by eye:
- **Controls:** the bounding box of every visible `a`, `button`, `input`, `select` and `summary` was measured. **None is under 44 × 44 px.** Run at 390 px for A, B and C (16, 14 and 16 screens; 114 controls on C's page), and again for A at 1366 px with every fold-out opened and every hidden error shown (109 controls). The mockup's own top bar was measured too (in the single-screen view).
- **Text:** the computed font size of every visible text node was read. **None is under 16 px except the label token (14 px)**, which is used only by the step chip, the "Now / Done / After step n" tag in B, the flags, and the line under the clinic name in the header. Nothing is under 14 px.
- **Reflow:** no sideways scroll at 390 px or 1366 px.
- Not run: axe, 200% zoom, 320 px. Those are QA's on the built screens (§13.1).

### 6.2 WCAG 2.2 AA by hand

| Point | A | B | C |
|---|---|---|---|
| **Keyboard and focus order** | The order is the reading order; one task per screen keeps it short. On each new screen focus goes to the heading. A blocked "Continue" moves focus to the checkbox and shows why. | Same order, but one long page: after a part is done, focus must be moved to the next part's heading, or a keyboard user is left at the folded part. More to get right. | As A. The three choices are real radio buttons in a `fieldset` with a legend; arrow keys move between them. |
| **Focus visible** | 3 px navy ring, 3 px offset, on every control. The tick row and the radio cards show the ring on the whole row. | Same | Same |
| **44 px targets** | Fields and buttons 52 px, links 44 px, fold-out headers 52 px, tick row 56 px, Show/Hide 44 px. | Same | Same; radio cards 64 px |
| **16 px text** | Yes (6.1) | Yes | Yes |
| **Paste and password managers** | Every code and password field is one plain field with a standard `autocomplete` value. Nothing blocks paste. A hidden username field lets a password manager save the first password against the email. | Same | Same |
| **One-time-code fill** | `autocomplete="one-time-code"` and `inputmode="numeric"` on both code fields. | Same. The email code and the authenticator code are on the same address, in different parts; they are never on screen together. | Same as A |
| **No timed step without warning** | "It works for 15 minutes" before she types; "changes every 30 seconds" under the app code; the resend wait is written out; the pause says the clock time it ends. No screen times out by itself. | Same | Same |
| **Errors** | Under the field, icon + words, dark peach on white (5.2:1), tied to the field, never red. | Same | Same |
| **Status not by colour** | Steps: number + name + bar. Notices: icon + words. | Parts: tick icon + the word "Done" / "Now" / "After step n". | Icon + words |

**What was actually tested:** the click path of Option A from Sign in to the calendar, the copy button, the blocked "Continue" and the focus move, by script in the browser. **Not tested by hand:** a full Tab-key walk and a screen reader. The tab order above is read from the page structure.

### 6.3 slp-content-check

| Section | Result |
|---|---|
| 1 Claims and outcomes | PASS. None. |
| 2 Credentials (RA 11249) | PASS. No name, title or licence appears; the sample user is "Tala". |
| 3 Respectful language | PASS. "Authenticator app", "setup key" and "recovery codes" are each explained where they first appear. |
| 4 Milestones, 5 Red flags, 6 Bilingual, 7 Services | Not applicable: no clinical or service content. |
| 8 Privacy in wording | PASS. The flow asks for an email, a password and codes only. |
| 9 Approval status | PASS. Nothing clinical, so nothing needs SLP sign-off. Section 5 lists what needs the owner or the clinic. |

Language: English only. A Taglish line was considered for the app steps and left out, because the words she has to find on her phone ("Add account", "Enter a setup key") are English in the apps themselves (§13.11).

### 6.3b Checks on the ADR 0044 redraw and the new screens (2026-12-11)
Run by script in the browser on the 19 changed or new option-A screens together (A-05, A-05b, A-06, A-06b, A-06c, A-07b, A-e4 to A-e6, A-10, A-10b, A-11 and its five states, A-12, A-12b), with every fold-out opened and every hidden error shown:
- **Targets (§13.4):** every visible `a`, `button`, `input`, `summary` and tick row measured: **none under 44 × 44 px** (110 controls at 390 px; 230 at 1366 px, where the sidebar shows).
- **Text:** nothing under 16 px except the 14 px label token (step chip, flags, the "Staff" line under the logo).
- **Contrast:** the lowest text pair is dark peach on cream, 4.88:1 (the flags); errors are dark peach on white, 5.21:1; white on deep sage (buttons, sidebar) 6.37:1; navy on mist (tonal button) 5.71:1. The content under the dialog's scrim is left out on purpose.
- **Focus visible:** focus moved by script to the back link, password field, Show, both buttons, the "Keep my current codes" link, the tick row, the tonal button, the dialog's "Leave anyway" and the settings card button: each shows the 3 px navy ring (`:focus-visible`). In the sidebar the ring is peach on deep sage (about 3.6:1).
- **Reflow:** no sideways scroll at 390 or 1366 px.
- **Not checked:** a screen reader (the dialog's announcement and the `role="status"` notices), 200% zoom and 320 px, a real Tab walk, the browser's own leave prompt (it can't be drawn), and the Back-button gap (`spec.md` 3b). These are QA's on the built screens (§13.1).
- **ui-ux-pro-max** `quick-reference.md` §1–§3 pass: escape routes (back link, "Keep my current codes", "Stay and save them"), error next to the field, loading button disabled, no hover-only action, paste allowed. Its "confirm before irreversible actions" rule is met by the password step plus the warning, not by an extra dialog (research Y5).
- **slp-content-check:** sections 1–3, 8 and 9 PASS (no claims, names or credentials; "recovery codes" is explained on A-10 and A-11); sections 4–7 not applicable. Nothing needs SLP approval.

### 6.4 Rules kept
- The same answer whether or not an account exists (§3.15), in all three options.
- Codes by email only, typed in; no link, no SMS, no security question (§1.4, §3.5).
- Nothing from the flow in browser storage or a URL (§1.6, §2.4, §3.7).
- A wrong first authenticator code is not a counted failure; a wrong password is (§3.18, ADR 0015).
- Neutral colours for errors and pauses; status as icon + word (§13.6, §13.7).
- One staff account; no role or title shown (§4.23, §14.2).

## 7. What could not be checked
- **A real phone and a real authenticator app.** The app steps (W4) and the tap-to-open link (Q7, now left out by ADR 0044) are written from help pages, not from a device.
- **The browser dropping the page** when she switches apps on a budget Android phone (Q16).
- **The mockup loads its two fonts from Google Fonts.** The built site hosts them itself (`design/emc-style/spec-option-b.md` §1.2).
- **The QR code is a drawing**, so its real size and scan distance are not tested. 216 px is the drawn size.
- **Laptop wording.** On a wide screen Option A opens the QR code first, but steps 1 to 3 still say "on this phone" in the mockup (W11).
- **Print.** The print style is in the mockup but was not printed.

## 8. Screens
Saved in the main checkout's `.playwright-mcp\first-staff-sign-in\` for the Chief AI to copy into `screens/`. Each is one whole screen taken from the `?view=all` page: 390 px wide at a 390 × 844 window (taller when the screen is longer), and 1366 px wide at a 1366 × 900 window.

**Option A, phone (16):** `a-01-sign-in`, `a-02-ask-code`, `a-03-code-and-password`, `a-04-sign-in-again`, `a-05-app-setup-key`, `a-05b-app-qr`, `a-06-confirm-code`, `a-07-recovery-codes`, `a-08-done`, `a-09-calendar`, `a-e1-email-code-wrong`, `a-e2-password-too-short`, `a-e3-password-leaked`, `a-e4-app-code-wrong`, `a-e5-paused`, `a-e6-back-midway` (each `-phone.png`).
**Option A, laptop (4):** `a-02-ask-code`, `a-05b-app-qr`, `a-07-recovery-codes`, `a-08-done` (each `-laptop.png`).

**Option B, phone (14):** `b-01-sign-in`, `b-02-ask-code`, `b-03-code-and-password`, `b-04-sign-in-part`, `b-05-app-part`, `b-06-recovery-codes`, `b-07-done`, `b-08-calendar`, `b-e1-email-code-wrong`, `b-e2-password-too-short`, `b-e3-password-leaked`, `b-e4-app-code-wrong`, `b-e5-paused`, `b-e6-back-midway`.
**Option B, laptop (4):** `b-02-ask-code`, `b-05-app-part`, `b-06-recovery-codes`, `b-07-done`.

**Option C, phone (16):** `c-01-sign-in`, `c-02-ask-code`, `c-03-code-and-password`, `c-04-sign-in-again`, `c-05-where-is-your-app`, `c-05b-get-an-app`, `c-06-this-phone`, `c-06b-other-device`, `c-07-recovery-codes`, `c-08-calendar`, `c-e1-email-code-wrong`, `c-e2-password-too-short`, `c-e3-password-leaked`, `c-e4-app-code-wrong`, `c-e5-paused`, `c-e6-back-midway`.
**Option C, laptop (5):** `c-02-ask-code`, `c-05-where-is-your-app`, `c-06b-other-device`, `c-07-recovery-codes`, `c-08-calendar`.

59 files. Error states not drawn (they reuse built boxes and are listed in `spec.md` §3): "new code sent", "wait before asking for another code", wrong password at the re-check, copy refused, loading.

**ADR 0044 redraw and new screens (2026-12-11), option A.** Same method (one whole screen from the gallery view). The browser tool could only save into the main checkout's `.playwright-mcp\`, under automatic names; the Chief AI copies them into `screens/` with the names below (the mapping is in the designer's hand-off). Replacing the old files: `a-05-app-setup-key-phone`, `a-05b-app-qr-phone`, `a-05b-app-qr-laptop`, `a-06-confirm-code-phone`, `a-e4-app-code-wrong-phone`, `a-e5-paused-phone`, `a-e6-back-midway-phone` (the old ones drew the open-app link or the password field). New: `a-05-app-setup-key-laptop`, `a-06-confirm-code-laptop`, `a-06b-password-needed` (phone, laptop), `a-06c-finished-elsewhere` (phone, laptop), `a-11-new-codes` (phone, laptop), `a-11-e1-password-wrong` (phone, laptop), `a-12-new-codes-shown` (phone, laptop), `a-12b-leave-before-saving` (phone, laptop). From 900 px A-05 opens the QR code first, so `a-05-app-setup-key-laptop` and `a-05b-app-qr-laptop` are the same picture. After ADR 0045: `a-10-sign-in-settings` (phone, laptop) with the codes-left line, and `a-06b-password-needed` (phone, laptop) taken again without the W18 approval flag. Drawn in the mockup but not saved as files: `a-07b`, `a-10b`, `a-10c`, `a-10d`, `a-11-e2`, `a-11-e3`, `a-11-e4`, `a-11-l` (open `mockup.html?o=a&view=all`).

## 9. Next
1. Done 2026-12-11: the owner picked A, and the Chief AI settled §16.75(a) as way 1 (ADR 0035). Q10 is decided too (ADR 0035 Decision 2). Q18 is decided by ADR 0036 (`qrcode.react`, drawn in the browser). Q12 is decided by ADR 0041 (a test inbox the project owner owns on staging).
2. Done 2026-12-11: the project owner answered Q2, Q3, Q5 and Q7 (ADR 0044). She signs in once with the new password; no password re-check at first set-up within 5 minutes of signing in; a "Make new recovery codes" screen is part of the build; no "open my authenticator app" link for now.
3. Still open: Q6, Q8, Q9, Q11 and Q13 to Q17. Q4 is decided by the Chief AI (2026-12-12, `architecture/api-contracts.md` part 4). Q19 to Q22 are decided (ADR 0045). Q17 stays open but does not block the build: it is `SKILL.md` §16.76, to be decided with the lost-phone reset, and until then the reset call keeps asking every staff account for the second factor.
4. Done 2026-12-11: **the "Make new recovery codes" screen** (A-10 to A-12, the leave dialog; `spec.md` section 3b), and the A-05 / A-06 redraw (no open-app link; the password field only in its one case; "set-up already finished elsewhere" drawn). W18 to W35 owner-approved (ADR 0045 Decision 5); W17 and W28's built line still need the clinic.
5. Done 2026-12-11 (ADR 0045): the codes-left line on A-10 (W36, owner-approved 2026-12-11) and the notice email text (W37, needs the clinic).
6. On the next brief: a `ui-design-review:review` pass on the whole of option A, fixes, and the first-password email text (Q11).
