# ADR 0035: First staff sign-in: one step per screen, and "Forgot your password?" also sends the first password code

- **Status:** Accepted. Decision 1: project owner, 2026-12-11 ("Yes, Option A"). Decision 2: Chief AI, 2026-12-11, as `SKILL.md` §16.75(a) assigned it.
- **Changes:** `SKILL.md` §3.15 and §16.75; `db/data-model.md` 1.1 (the `set_password` paragraph). Settles ADR 0034 "Not decided", first item.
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
   - The code is created on the sign-in login (`lfh_auth`, §3.19). The database already refuses a `set_password` code for an account that is claimed or is a parent (DM 1.1).
3. **Setting the first password with that code** verifies the email and makes the account active (§16.15). To a caller without a valid code, the answer must not show which kind of account the email is.

## Not decided
- The open questions in `design/first-staff-sign-in/notes.md` §4, among them: whether saving the first password signs her in; the password asked again at authenticator set-up (DM 1.1 requires it today); where the setup key waits before the first code is confirmed; a screen to make new recovery codes; the "open in authenticator app" link.
- `SKILL.md` §16.75(b): which inbox a staging staff account uses. Project owner.
- The Brevo account and plan (§16.2). The lost-phone reset (§16.71).

## Consequences
- **Good:** no new public call to protect; the existing page and its tested "same answer" are reused.
- **Bad:** the forgot-password call now has two outcomes behind one answer, so its tests must cover every case in Decision 2, the send limit included.
- Nothing is built by this record. The tests come with the build: the same answer for each case of Decision 2 through the API, and the database refusing a `set_password` code for a claimed or parent account.
- The wording in the design needs the owner's or the clinic's approval before production (`notes.md` §5).

## Cost
₱0. No change to the monthly estimate.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI / project owner |
