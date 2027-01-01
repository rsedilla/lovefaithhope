# Sign-up with the password last: spec

Status: **approved as drawn by the project owner (2027-01-01).** Words flagged C still wait for the clinic. Rule: `SKILL.md` §3.20, §3.21, ADR 0072 and ADR 0071. Parent pages, plus one line on the shared sign-in and password-reset pages.

- Mockup: `mockup.html`, with a "Mockup, screen" list (13 screens). The links, "Send a new code" and "Show" work. Names, emails, codes and passwords are made up (§1.3).
- Pictures: `screens/`, 390×844 and 1366×900, pages at full length. "Today" pictures are redrawn from the code, not the running site.
- Research: `../parent-account/research-comparison.md` §1b to §1d. New sources are in section 8.

## 1. Flow

| Step | Page | Asks for | Then |
|---|---|---|---|
| 1 | Create a parent account | Invite code, email | The API checks both together and answers the same whether or not the email has an account |
| 2 | Check your email | Emailed code, name, password | Saved together, only with the right code. The page then signs the parent in and links the account with the invite code, as today |
| Stopped halfway | Finish your account (`/sign-up/confirm`, today "Confirm your email") | Email, emailed code, name, password | The same save and sign-in, then the portal, which asks for the invite code ("Not linked yet", already built) |

**One form on page 2, not two steps.** "Code first, then name and password" looks simpler, but the page could not say if the code is right until the password is sent, so a wrong code would show up two screens late. To check the code first, the server would need a new answer and a short-lived proof, which is more to build and protect. The password reset page already asks for the code and the password together.

**"Finish your account" is still needed.** A phone can drop the page while the parent opens the email app. She then holds a working code but the page is empty. Starting again would send a new code, kill the one she holds, and send her back to the email app, where it can happen again. This page takes the code she has. It does not ask for the invite code, because a code can be sent without it, and the portal asks for it next.

## 2. States

| # | State | What shows | Picture |
|---|---|---|---|
| 1 | Page 1, empty | Two boxes, SP-01, SP-02, SP-03 | 03 (today: 01) |
| 2 | Page 1, code or email refused | SP-04 box above the form. Both boxes keep what was typed; neither is marked, because we don't say which is wrong | 04 |
| 3 | Page 2, empty | SP-05 to SP-10. "Send a new code" waits 1 minute, as today | 05 (today: 02) |
| 4 | Page 2, wrong or expired code | SP-11 on the code box. The code, name and password stay | 06 |
| 5 | Page 2, sending a new code | SP-07. Can't be pressed again | 07 |
| 6 | Page 2, new code sent | SP-12 box. The code box is emptied; name and password stay. The 1-minute wait starts | 08 |
| 7 | Finish your account | SP-13 to SP-15, and the parts of page 2. No wait at first, so a code can be asked for at once | 09 |
| 8 | Finish your account, new code sent | SP-16 box | 10 |
| 9 | Sign in | SP-17, always there | 11 |
| 10 | Sign in, refused | SP-18, the same words for everyone | 12 |
| 11 | Set a new password | SP-19 and a link. Not on the staff first-password version (`?first=1`) | 13 |

**As built, not drawn again:** empty boxes, a bad invite-code shape, a bad email, a short or leaked password, the "please wait" boxes, server and connection errors, "Setting up your account".

## 3. Words

**C** = `NEEDS CLINIC APPROVAL`, shown on the page. The other lines are plain page instructions, unflagged as today.

| ID | Where | Text | Flag | Replaces |
|---|---|---|---|---|
| SP-01 | Page 1, email hint | Use the email you gave the clinic. The invite code works only with that email. | C | New |
| SP-02 | Page 1, button | Email me a code (busy: Sending…) | | Create account |
| SP-03 | Page 1 and sign-in, link | Already started? Finish your account | | Page 1: Already have a code? Confirm your email |
| SP-04 | Page 1, error box | That invite code and email didn’t work together. Check both, and use the email you gave the clinic. Still not working? Ask the clinic for help. | C | That invite code didn’t work… |
| SP-05 | Page 2, under the title | Look for a 6-digit code in {email}. It works for 15 minutes. Type it here, then your name and a password. | | We sent a 6-digit code to… |
| SP-06 | Code hint (page 2, Finish) | 6 numbers. This is not your invite code. | | New |
| SP-07 | Resend button while it sends | Sending… | | New |
| SP-08 | Main button (page 2, Finish) | Create account (busy: Creating your account…) | | Confirm my email |
| SP-09 | Note under the code tips (page 2, Finish) | No code after a few minutes? None is sent if the email already has an account, or after many requests in an hour. Links: Sign in · Reset your password | | The "If this email already has an account…" sentence |
| SP-10 | Page 2, under the card, and last link | Can’t open this email? Call or message the clinic and we’ll help. Link: Back to the invite code | C | Wrong email? Change it |
| SP-11 | Code error | That code didn’t work, or it has expired. Check the email, or ask for a new code. | | Unchanged |
| SP-12 | Page 2, new code sent | If the email can get a code, a new one is on its way. Older codes stop working. | | Unchanged |
| SP-13 | Finish, title and page name | Finish your account | | Confirm your email |
| SP-14 | Finish, under the title | Type the email you started with and the 6-digit code from that email. A code works for 15 minutes. No code, or it’s too old? Ask for a new one below. | | Old text |
| SP-15 | Finish, above the button, and last link | Keep your invite code near. We ask for it after this, to link your account to your family’s record. Link: Start again with your invite code | | New |
| SP-16 | Finish, new code sent | If {email} can get a code, a new one is on its way. Older codes stop working. | | If {email} is waiting to be confirmed… |
| SP-17 | Sign in, third link | The same as SP-03 | | New |
| SP-18 | Sign in, refused | That email and password don’t match. Check them, or reset your password. Started an account but never chose a password? [Finish your account] | | The first two sentences stay |
| SP-19 | Set a new password, note and link | No code after a few minutes? If you started an account but never chose a password, finish that first. [Finish your account] | | New |
| SP-20 | Sign in, if the automatic sign-in fails after saving | Your account is ready. Sign in to continue. | | Your email is confirmed. Sign in to continue. |

**No text tells if an email has an account (§3.15).** Each line shows to everyone in the same case, and each says "if". SP-05 says where to look, not that something was sent. SP-04 does not say which part was wrong.

**Goes away:** name and password on page 1; "Confirm my email"; "Wrong email? Change it" on page 2 (another email can't work with the same invite code, ADR 0071); "Please confirm your email first…" at sign-in.

## 4. Behaviour

- **"Send a new code" can't be pressed twice.** The first press locks it at once, before the request leaves: SP-07, `aria-disabled="true"`, still focusable. It opens again only on an answer: success starts the 1-minute wait; an error or no connection lets her try again. Use a lock that works in the same moment (a ref), not only screen state. Put it in the shared `ResendButton`, so the reset page gets it too.
- **One request at a time.** While a code is being sent, "Create account" does nothing, and the other way round. Otherwise a new code could cancel the one just typed.
- **Nothing typed is lost** on any error. Name and password stay in page memory only, never in browser storage or the address (§3.7, §9.9), and are dropped on success or when she leaves. "Back to the invite code" keeps the invite code and email.
- **If the page reloads on page 2,** open "Finish your account", not page 1. Suggested: when page 2 opens, change the address to `/sign-up/confirm` with no email in it. The developer checks this with the Next.js docs and the Back button. If it does not work well, SP-03 on page 1 is the way back.
- **"Finish your account"** fills in the email when she comes from page 1 or from a refused sign-in on the same visit, as today.

## 5. Password managers and paste

| Box | `autocomplete` | Notes |
|---|---|---|
| Invite code | `off` | As today |
| Email, page 1 | `email` | Today `username`. No password is here to pair it with |
| Code from the email | `one-time-code` | `inputmode="numeric"`. Spaces are dropped. `maxLength` is 6 today and cuts a pasted "123 456": allow 12, and check for 6 numbers on submit |
| Your name | `name` | |
| Email, page 2 | `username` | Read-only and hidden, as on the reset page. In the same form, **just before the password**, after the name, so the manager saves the password with the email and not with the name |
| Email, Finish your account | `username` | Visible, in the same form |
| Password | `new-password` | One box with "Show". Paste is never blocked |

## 6. Focus, screen reader and WCAG 2.2 AA

| Point | How |
|---|---|
| Page 2 opens (2.4.3) | Focus on the title, as today, so the email is read first |
| SP-04, SP-18 (3.3.1, 4.1.3) | The box takes focus and is announced (`role="alert"`) |
| Wrong code | Focus on the code box; the error is tied to it (`aria-describedby`, `aria-invalid`) |
| Several mistakes | Focus on the first: email, code, name, password |
| Sending, then sent | Focus stays on the button while it sends, then goes to the emptied code box. SP-12 and SP-16 are `role="status"`. The countdown is not read every second |
| Order (1.3.2) | Code, send a new code, name, password, "Show", "Create account" |
| Redundant entry (3.3.7) | Within one visit nothing is asked twice: page 2 shows the email and remembers the invite code. After a reload or a later visit it must be asked again; the rule does not cover a new session |
| Accessible authentication (3.3.8) | No puzzle or memory test. The code can be pasted, the password can be pasted or filled in |
| Input purpose (1.3.5) | `email`, `name` as in section 5 |
| Target size (§13.4) | Every link and button is at least 44 px. The small "sign in" link inside a sentence is gone |
| Colour and text | 16 px, the brand's safe pairs, icon plus words, no red or green |

One new style: `.field + .resend { margin-top: -12px; }`, so "Send a new code" sits by the code box.

## 7. Notes for the build

- **Check the password before the code.** A short or leaked password must not use up the code or one of its 5 tries.
- **Sign-in must give the same answer** for an account with no password, and for one still waiting with an old password (ADR 0072 Decision 4). Today that last case gets its own answer, `email_not_verified`. The Chief AI confirms it goes.
- **Codes must now go to an account with no password.** Today "send a new code" and the code check skip it (`auth.service.ts`); staff accounts with no password must stay out.
- `invite_invalid` shows as SP-04 in the box, not on the invite code. `FormAlert` needs the flag that `Paused` already has.
- **Tests:** no name or password is sent from page 1; name and password survive a wrong code and a new code; two fast presses send one request; "Create account" while sending does nothing; sign-in reads the same for no account, a wrong password and an unfinished account; "Finish your account" ends at "Not linked yet"; the old "Confirm your email" tests change.

## 8. Checks

- **slp-content-check:** no clinical wording, promise, fee or credential. No child details are asked for.
- **In the mockup, all 13 screens, both sizes:** no sideways scroll; every link, button and box is at least 44 px, except the "sign in" link on today's page 2. Two fast presses gave one "Sending…", and the name and password stayed.
- **Not checked:** the real app, a real phone dropping the page, real password managers, a screen reader, 200% zoom, contrast with a tool.

**Sources (read 2027-01-01):** [W3C, redundant entry](https://www.w3.org/WAI/WCAG22/Understanding/redundant-entry.html) · [W3C, accessible authentication](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html) (a code must be pasteable) · [Chromium, password forms](https://www.chromium.org/developers/design-documents/create-amazing-password-forms/) (hidden username, `new-password`, one form) · [Stytch, verify before the password](https://stytch.com/docs/guides/passwords/email-verification/before-password-creation) (search summary).
