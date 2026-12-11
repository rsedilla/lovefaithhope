# First staff sign-in: how real products do it

Research done 2026-12-11 by the UI/UX & Content Designer. This is the `SKILL.md` §13.14 step for the first staff sign-in (first password, authenticator app, recovery codes). Section 6 covers the "Make new recovery codes" screen (ADR 0044 Decision 3).

- **Method:** web search, then the products' own public help pages and published guidance. No sign-ups, trials, log-ins or forms.
- **Screenshots:** none taken. These set-up screens are behind log-ins; the help pages are text. `design/first-staff-sign-in/research/` stays empty.
- **Patterns only (§13.13).** No text, images, colours or logos are copied.
- Help pages can lag behind the live product. Rows read only as a search summary say so.
- Earlier research that still applies and is not repeated here: `design/parent-account/research-comparison.md` §1b (email codes), §1c (password rule), §1d (same answer on forgot password).

## 1. Comparison

| Product | Order of steps | Same-phone case (no second device to scan with) | Recovery codes | Lost phone | Source |
|---|---|---|---|---|---|
| **GitHub** | QR code and a "setup key" link on one screen, then "verify the code from the app", then recovery codes, then a button that says the codes are saved. Two-step sign-in is switched on only after that button. | The setup key is one click away, as text. Nothing says "on this phone". | 16 codes. Download on the set-up screen; the recovery page adds print and copy. Each works once. A new set voids the old one. | Recovery code. | [Configuring 2FA](https://docs.github.com/en/authentication/securing-your-account-with-two-factor-authentication-2fa/configuring-two-factor-authentication) · [Recovery methods](https://docs.github.com/en/authentication/securing-your-account-with-two-factor-authentication-2fa/configuring-two-factor-authentication-recovery-methods) |
| **Jane App** (clinic software, staff side) | Password asked again first, then QR code or setup key, Next, type the code, then save the recovery code. | "Scan the QR code or enter the setup key manually." The same-phone case is not named. | One code, shown at the end. Copy, or download as a PDF. | Recovery code; if none, another full-access staff member pauses the second step, or Jane's support team. | [Set up with an authenticator app](https://jane.app/guide/setting-up-2-step-verification-using-an-authenticator-app) · [Locked out](https://jane.app/guide/2-step-verification-locked-out-of-your-account) |
| **Microsoft account** | A wizard, one thing per screen: get the app first, then set up, then scan, then type the code. | "I can't scan the bar code" on the computer, "Enter code manually" on the phone. | Not covered on the page read. | Not covered on the page read. | [Set up an authenticator app](https://support.microsoft.com/en-us/account-billing/set-up-an-authenticator-app-as-a-two-step-verification-method-2db39828-15e1-4614-b825-6e2b524e7c95) |
| **1Password** | Scan the QR code, type the 6-digit code, confirm. | The secret is shown as text next to the QR code. | None. It tells people to keep the secret itself somewhere safe. | Turn the second step off from a device that is already signed in. | [Two-factor authentication](https://support.1password.com/two-factor-authentication/) |
| **Google account** | "Set up authenticator", then "follow the on-screen steps". | Not described on the help page. | Not on this page. | Not on this page. | [Get verification codes with Google Authenticator](https://support.google.com/accounts/answer/1066447) |
| **SimplePractice** (therapy practices) | Install an app (it names several), Next, type the code, Complete setup. | Not found. | Not found. | Not found. | [Managing your profile and 2-step verification](https://support.simplepractice.com/hc/en-us/articles/13828204033421-Managing-your-profile-and-2-step-verification) (search summary; the page blocks automated reading) |

### Published guidance

| Source | What it says | Link |
|---|---|---|
| **OWASP**, multifactor authentication | Give single-use recovery codes when the second step is first set up. Store the secret encrypted and never send it back after set-up. Changing a factor needs the person to prove who they are again. There is no single best way to reset a lost factor; it must not become a way round the second step. | [MFA Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) |
| **WCAG 2.2**, 3.3.8 Accessible Authentication | Code and password fields must take paste and password-manager fill. A code split over six boxes that can't take one paste fails. | [Understanding 3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html) |
| **`otpauth://` links** | The link format a QR code holds. Tapping it as a link on the same phone is unreliable: reports say it opens the chosen app on iPhone, but on Android Google Authenticator may not answer it, and Microsoft Authenticator may open without adding the account. The scheme is only provisionally registered. | [IANA provisional scheme](https://www.iana.org/assignments/uri-schemes/prov/otpauth) · [IETF draft](https://www.ietf.org/archive/id/draft-andesco-otpauth-uri-01.html) · [Google Authenticator bug report](https://redirect.github.com/google/google-authenticator/issues/686) · [Microsoft Q&A thread](https://learn.microsoft.com/en-us/answers/questions/1365528/authenticator-app-otpauth-protocol-does-not-add-ac) (search summaries; anecdotal) |

## 2. What most of them do

1. **Key, then first code, then recovery codes.** The second step is not on until the first code is confirmed. GitHub goes further and waits for "I have saved my recovery codes".
2. **QR code first, text key second.** Every product assumes a second device. None names the case of the app being on the same phone, which is our main case.
3. **Recovery codes are shown at set-up, with at least two ways to keep them** (download, copy, print), and a plain statement that each works once.
4. **A wizard with one thing per screen** when the audience is the general public (Microsoft). A denser single screen when the audience is technical (GitHub, 1Password).
5. **"Get the app first"** is a step of its own only in Microsoft's wizard. SimplePractice names apps that work.

## 3. Copy

| # | Pattern | From | Used by |
|---|---|---|---|
| R1 | A button the person presses to say the codes are saved, before going on. | GitHub | A, B, C |
| R2 | Three ways to keep the codes: copy, download, print. | GitHub | A, B, C |
| R3 | The setup key as text beside the QR code. We turn the order round for phones: key first, QR second. | GitHub, Jane, 1Password | A, B, C |
| R4 | One thing per screen for a non-technical person. | Microsoft | A (and C) |
| R5 | A "no app yet?" helper that names apps that work. | Microsoft, SimplePractice | A and B (a fold-out), C (a screen) |
| R6 | Ask the password again before the second step is set. `db/data-model.md` 1.1 already requires it. | Jane, OWASP | A, B, C |
| R7 | Say what to do about a lost phone at the moment the codes are shown. | Jane, GitHub | A, B, C (the done screen) |
| R8 | One single field for each 6-digit code, paste allowed. | WCAG 3.3.8 | A, B, C |

## 4. Avoid

| # | What | Why |
|---|---|---|
| X1 | QR code as the only or the first thing on a phone. | The phone showing the code can't scan it. This is our main case. |
| X2 | Relying on a tap-to-open `otpauth://` link. | Unreliable on Android (table above). It may be offered as a second way, never the only one, and only after a test on real phones. |
| X3 | Download as the only way to keep the codes. | A file in the phone's Downloads folder is lost with the phone. |
| X4 | One recovery code only (Jane). | `SKILL.md` §3.13 sets 10. |
| X5 | "Keep the secret key as your backup" (1Password). | We have recovery codes for that. A second copy of the key is a second way in. |
| X6 | A way to switch the second step off, or a colleague who pauses it (1Password, Jane). | §3.13 makes it compulsory, and there is one staff account (§4.23). A lost phone follows §3.16 and ADR 0022. |
| X7 | Six separate boxes for a code. | Fails paste (WCAG 3.3.8) and one-time-code fill. |

## 5. What could not be checked

- **The real set-up screens** of all six products are behind log-ins. The rows come from public help pages.
- **Google** and **SimplePractice** help pages say little about the steps; SimplePractice was read only as a search summary.
- **A Philippine bank or e-wallet** was not covered for authenticator apps: GCash and Maya use SMS codes and their own app, not an authenticator app (see the parent-account research for their code wording).
- **`otpauth://` behaviour** comes from bug reports and forum threads, not from the app makers, and was not tried on a phone here. It needs a test on the clinic owner's own phone and app before the link is kept.
- **How many non-technical people finish authenticator set-up unaided** was not found as a published figure, so none is quoted.

## 6. Make new recovery codes (added 2026-12-11)

Research for the new "Make new recovery codes" screen (ADR 0044 Decision 3, `SKILL.md` §3.13). The method is the same as above: public help pages and published guidance only, no sign-ups or log-ins, patterns only. No screenshots taken; `research/` stays empty.

### 6.1 Comparison

| Product | Where it lives | Asks who you are first? | Old codes | Ways to keep the new ones | Source |
|---|---|---|---|---|---|
| **GitHub** | Settings, "Password and authentication", Recovery codes, "Generate new recovery codes" | Yes. Viewing, downloading, printing and making new codes all need "sudo mode" (password or second factor), which then lasts 2 hours | "Generating a new set of recovery codes will invalidate any codes you previously generated." | Download, Print, Copy (for a password manager) | [Recovery methods](https://docs.github.com/en/authentication/securing-your-account-with-two-factor-authentication-2fa/configuring-two-factor-authentication-recovery-methods) · [Sudo mode](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode) |
| **Google account** | Security, 2-Step Verification, Backup codes, "Refresh" | "You may be asked to sign in" before the 2-Step settings | "The old set automatically becomes inactive." A set of 10 | Download or print; suggests keeping the paper with documents such as a passport | [Sign in with backup codes](https://support.google.com/accounts/answer/1187538) |
| **Microsoft account** | "Manage how I sign in", Recovery code, "Generate a new code" | You must be signed in; locked out people use a separate recovery form | Previous codes "will no longer work". One code, never shown again | Print it; don't keep it on a device you sign in with | [Get a recovery code](https://support.microsoft.com/en-us/accounts-billing/manage/how-to-get-a-microsoft-account-recovery-code) |
| **Dropbox** | Settings, Security, Recovery codes, "Show" | Password to see them | Codes reset when the second step is turned off or on; you are asked to make new ones after using the last | "Save the new codes each time you make changes" | [Two-step verification](https://help.dropbox.com/account-access/enable-two-step-verification) |
| **Bitwarden** | Settings, Security, Two-step login, "View recovery code" | Master password | One code; a new one is made each time it is used | No copy or print button named; suggests a printed copy in a safe place | [Two-step recovery code](https://bitwarden.com/help/two-step-recovery-code/) |

### 6.2 Published guidance

| Source | What it says | Link |
|---|---|---|
| **NIST SP 800-63B rev. 4** | Recovery codes ("look-up secrets") are made by an approved random generator, used once, stored hashed (§3.1.2). A replacement set may be asked for, and "the issuance of a replacement recovery code SHALL result in an account recovery notification" (§4.2.1), sent to the account's notification addresses (§4.6). Binding a new authenticator needs authentication at the account's level (§4.1.2.1). | [SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html) |
| **OWASP MFA Cheat Sheet** | Give single-use recovery codes at set-up. Before changing a factor, require authentication again, and tell the person through another channel when a factor changes. It says nothing specific about making a new set of codes. | [MFA Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) |

### 6.3 What most of them do

1. **It sits in the account's security settings**, one or two taps from the menu, not on the sign-in pages.
2. **They ask who you are again first**: a password (Dropbox, Bitwarden), a fresh sign-in (Google, Microsoft), or a timed "sudo" window (GitHub).
3. **They say plainly that the old codes stop working**, and the new set replaces them in one step.
4. **They offer at least two ways to keep the new set**: download and print (Google), download, print and copy (GitHub).
5. **No product shows the old codes again** once they are made, except GitHub, which keeps a "view" page. We can't: §3.13 stores them hashed.

### 6.4 Taken for this screen

| # | Pattern | From | Where in the design |
|---|---|---|---|
| N1 | The screen lives in a settings page reached from the menu ("Sign-in settings"), not on the sign-in pages. | GitHub, Google, Microsoft, Dropbox, Bitwarden | A-10, the menu's "Me" block |
| N2 | Password first, every time. ADR 0044 Decision 3 requires it; we don't use GitHub's 2-hour window. | Dropbox, Bitwarden, GitHub (sudo), NIST §4.1.2.1 | A-11 |
| N3 | Warn plainly, before the button, that the old codes stop working, even unused ones. | GitHub, Google, Microsoft | A-11 warning box |
| N4 | The same three ways to keep them as at first set-up: copy, download, print. | GitHub (Google: two of the three) | A-12 reuses A-07's codes block |
| N5 | Keep them off the phone you sign in with: paper, or a password manager. | Microsoft, Google, Bitwarden | W6, reused from A-07 |
| N6 | Say "made on {date}" in the downloaded file and the printout, so an old list can be told from the new one. Our own idea, from Google's "keep the paper with your documents" advice and the fact that a new set voids the old. | Google (indirectly) | Q9, W33 |

### 6.5 Avoid

| # | What | Why |
|---|---|---|
| Y1 | A "view my codes" page (GitHub). | The codes are stored hashed (§3.13); they can't be shown again, only replaced. |
| Y2 | A timed "you don't need your password again for 2 hours" window (GitHub). | ADR 0044 Decision 3: always re-checked. |
| Y3 | Replacing the codes as a side effect of something else, such as turning the second step off and on (Dropbox). | The second step can't be turned off here (§3.13), and a hidden replacement surprises people. |
| Y4 | One code only (Microsoft, Bitwarden). | §3.13 sets 10. |
| Y5 | A separate "Are you sure?" dialog before the button. | The password field and the warning already make it a deliberate act; a dialog would be one more step. A dialog is used only for leaving before the new codes are saved, when they are already replaced. |

### 6.6 Not settled by this research

- **Telling her by email when new codes are made.** NIST says a replacement set "SHALL" send a notification; OWASP says to tell the person when a factor changes. `SKILL.md` has no such rule for recovery codes (§3.17 has one for email changes). Decided yes by ADR 0045 Decision 1 (notes Q19, wording W37).
- **How many unused codes are left.** None of the help pages read here covers it. Decided yes by ADR 0045 Decision 2 (notes Q20, wording W36).
- The real screens are behind log-ins; the rows above come from help pages, which can lag the live product.
