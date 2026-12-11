# ADR 0035: First staff sign-in: one step per screen, and "Forgot your password?" also sends the first password code

- **Status:** Accepted. Decision 1: project owner, 2026-12-11 ("Yes, Option A"). Decision 2: Chief AI, 2026-12-11, as `SKILL.md` §16.75(a) assigned it.
- **Changes:** `SKILL.md` §3.15, §4.23 (last sentence), §16.75 and §16.76 (new); `db/data-model.md` 1.1 (the `set_password` paragraph). Settles ADR 0034 "Not decided", first item.
- **Date:** 2026-12-11
- **Deciders:** Project owner (the screens); Chief AI (how the first code is asked for).

## Context
- ADR 0034: the one staff account is created by a setup step with no password, and its first password code goes only by email. How its holder asks for that code while signed out was open (`SKILL.md` §16.75a).
- The screens for the first password, the authenticator app and the recovery codes are not built. The designer researched how other products do it and drew three options (`design/first-staff-sign-in/`, `SKILL.md` §13.14).
- "Forgot password" answers the same whether or not an account exists (§3.15), and today sends a code only to an active account.

## Options considered
**The screens**
| Option | Good | Bad |
|---|---|---|
| **A. One step per screen, with a "Step n of 4" line (chosen)** | One short task each time she returns from her email or her authenticator app. Reuses the built sign-in and forgot-password pages; four new screens. | One more tap than C. |
| B. One checklist page | Progress always in view | The authenticator step is a very long screen on a phone. |
| C. Asks first where the authenticator app is | Shows only the steps that fit | An extra question before she starts. |

**How she asks for the first code**
| Way | Good | Bad |
|---|---|---|
| **1. The forgot-password page also sends the first code (chosen)** | No new public page or call. One "same answer" to keep. Still works if she comes back later. | She must be told to start there. |
| 2. A separate "first time here?" link and page | Easy to find | A second public call with its own "same answer". A dead end once her password is set. |
| 3. A page not linked from the site | Hidden from parents | Same as 2, and she must keep the address. |

## Decision
1. **The first staff sign-in is built as Option A** of `design/first-staff-sign-in/`, from its `spec.md`: one step per screen. The open questions and wording flags in that folder's `notes.md` stay open; picking the option decides none of them.
2. **The forgot-password request also serves a staff account that has no password yet.** There is no other way to ask for the first code and no new public page for it.
   - For a staff account that is `pending_verification` with no password, it sends a `set_password` code. For an active account it sends a reset code, as now. For anything else it sends nothing.
   - **The answer is the same in every case** (§3.15): no account, a parent account, a staff account with or without a password, a disabled account, and an account over its send limit. A reply that changed at the send limit would give away which emails exist.
   - The send limits of §3.18 apply to the first code as to any other code.
   - The code is created on the sign-in login (`lfh_auth`, §3.19).
   - **The database must refuse a `set_password` code for an account that is claimed or is a parent.** `db/data-model.md` 1.1 and 4.5 require that INSERT policy, but it was never built: in migration 0007 the policy `auth_code_auth` lets `lfh_auth` insert any code for any account, so today only application code would stop a first-password code being issued for an active account. The build adds the policy in a migration, with a test written directly against the database, before this request is changed. The statement that uses the code must also require `pending_verification` and no password.
3. **Setting the first password with that code** verifies the email and makes the account active (§16.15). To a caller without a valid code, the answer must not show which kind of account the email is.

## Not decided
- The open questions in `design/first-staff-sign-in/notes.md` §4, among them: whether saving the first password signs her in; the password asked again at authenticator set-up (DM 1.1 requires it today); where the setup key waits before the first code is confirmed; a screen to make new recovery codes; the "open in authenticator app" link. **Partly decided 2026-12-11 by ADR 0044:** saving the first password does not sign her in; no third password at first set-up after a recent sign-in; a new recovery codes screen; no `otpauth://` link for now. **Where the setup key waits decided 2026-12-12 by the Chief AI** (ADR 0044 history, `architecture/api-contracts.md` part 4): nothing is stored before the first code is confirmed.
- **A staff account with a password but no authenticator app yet, whose password is forgotten** (she stopped after setting the password, or after a lost-phone reset). A staff reset needs the authenticator code (§3.16), which she does not have. `SKILL.md` §16.76. Chief AI; project owner if it needs a new login.
- **How the QR code is drawn:** the web app has no QR library, and a new library needs its own decision record (§1.10, §15.3). Chief AI, before the build. **Decided 2026-12-11 by ADR 0036:** `qrcode.react`, drawn in the browser.
- `SKILL.md` §16.75(b): which inbox a staging staff account uses. Project owner. **Decided 2026-12-11 by ADR 0041.**
- The Brevo account and plan (§16.2). The lost-phone reset (§16.71).

## Consequences
- **Good:** no new public call to protect; the existing page and its tested "same answer" are reused.
- **Bad:** the forgot-password call now has two outcomes behind one answer, so its tests must cover every case in Decision 2, the send limit included.
- **A migration is needed** for the missing `auth_code` INSERT policy (Decision 2), with a full Guardian review like every migration.
- The built request is not yet "the same in every case": when the account's row is locked by another request it answers "too many requests", which only an email with an account can cause. The build makes that case answer like the others, with nothing sent.
- Nothing is built by this record. The tests come with the build: the same answer for each case of Decision 2 through the API, the row-lock case included, and the database refusing a `set_password` code for a claimed or parent account.
- The wording in the design needs the owner's or the clinic's approval before production (`notes.md` §5).

## Cost
₱0. No change to the monthly estimate.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI / project owner |
| 2026-12-11 | Guardian run 1: the `auth_code` policy is not built and needs a migration; the row-lock case; two more open points (§16.76, the QR code) | Chief AI |
| 2026-12-11 | Status note: how the QR code is drawn decided by ADR 0036 | Chief AI |
| 2026-12-11 | Status note: the staging inbox (§16.75b) decided by ADR 0041 | Chief AI |
| 2026-12-11 | Status note: four of the design questions decided by ADR 0044 | Chief AI |
