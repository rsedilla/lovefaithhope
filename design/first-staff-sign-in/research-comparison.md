# First staff sign-in: how real products do it

Research done 2026-12-11 by the UI/UX & Content Designer. This is the `SKILL.md` §13.14 step for the first staff sign-in (first password, authenticator app, recovery codes).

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
