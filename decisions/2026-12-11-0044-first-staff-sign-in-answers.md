# ADR 0044: First staff sign-in: sign in once after the first password, no third password, new recovery codes screen, no "open my app" link

- **Status:** Accepted (2026-12-11): the project owner for Decisions 1–4 (design questions Q2, Q3, Q5, Q7), Decision 2 re-confirmed by the owner after the risk below ("Bad / accepted risk") was explained; the Chief AI for how Decision 2 is checked (Decision 2's last two sentences), which the project owner may overrule; the Chief AI for design Q4, where the setup key waits before the first code (2026-12-12, `architecture/api-contracts.md` part 4).
- **Changes:** `SKILL.md` §3.13 and §3.15; `db/data-model.md` 1.1 (the first-enrolment row, the re-check rule and the enrolment sketch), 3.9, 4.7 and §10 (tests); `design/first-staff-sign-in/notes.md` §4 and `spec.md` (Q2, Q3, Q5, Q7 decided); `architecture/api-contracts.md` (part-4 note, `password_required`, `password_wrong`); ADR 0035 and ADR 0036 status notes. Settles part of ADR 0035 "Not decided" (first item) and the `otpauth://` point of `SKILL.md` §3.13.
- **Date:** 2026-12-11
- **Deciders:** Project owner (Decisions 1–4). Chief AI (how Decision 2 is checked; design Q4).

## Context
- The clinic owner's first sign-in uses option A (owner, 2026-12-11; `design/first-staff-sign-in/`). Four questions in its notes had to be answered before the build (part 4: set password, authenticator with QR code, recovery codes).
- Q2: nothing said whether saving the first password signs her in. "Forgot password" does not sign in today.
- Q3: DM 1.1 re-checks the current password at first authenticator set-up. With Decision 1 she would type her new password three times in a few minutes.
- Q5: recovery codes are shown once. If she closes the page before saving them, the second step is on and the codes are gone; DM 1.1 allows new recovery codes, but no screen was designed or planned, and the lost-phone reset (§16.71) is not built.
- Q7: the design drew an `otpauth://` "Or try opening my authenticator app" link. Research says it is unreliable on Android, it is not tested on her phone, and its label would put her email into the app (Q14).

## Options considered
| Question | Chosen | Other option |
|---|---|---|
| Q2 | **She signs in once with the new password** (proves the password manager saved it; the same as a reset; OWASP advises no automatic sign-in after a reset) | Signed in straight away (one step fewer; a badly saved password is found only at the next sign-in) |
| Q3 | **No re-check if she signed in with her password in the last 5 minutes** | Always ask (her third password in a few minutes) |
| Q5 | **Build a "Make new recovery codes" screen in this build** | Warnings only (if the codes are lost anyway, only the unbuilt lost-phone reset helps) |
| Q7 | **Leave the link out for now** (QR code and setup key only) | Keep it (one tap fewer when it works; an error page mid-setup when it doesn't) |

## Decision
1. **Saving a password with a code never signs anyone in.** After the first password (`set_password`) or a reset, she signs in with the new password. (Q2)
2. **At first authenticator set-up, the password is not asked again when the session was started by a password sign-in less than 5 minutes earlier;** otherwise it is asked, under the re-check rule (DM 1.1). This applies to first set-up only: password change, email change and new recovery codes always re-check. The check uses the session's own start time (`user_session.created_at`, which the API cannot set), in the same statement as the enrolment, and 5 minutes is fixed, not a setting. (Q3)
3. **A "Make new recovery codes" screen is part of this build,** in the staff account area: signed in with the second factor done, password re-checked (always), a new set of 10 shown once, and the old codes stop working in the same step. It uses the DM 1.1 "New recovery codes" row. The designer designs it in option A's style before the developer builds it. (Q5)
4. **No `otpauth://` link is offered for now.** Setup is by QR code or by typing the setup key. Adding the link later needs a test on the clinic owner's phone and app, and a new decision. (Q7)

## Consequences
- **Good:** the first sign-in asks for her password twice (set it, sign in), not three times; lost recovery codes can be replaced while she is signed in; no setup step depends on an untested link.
- **Bad / accepted risk (Decision 2):** for 5 minutes after a password sign-in, anyone holding her session cookie could finish the first authenticator set-up with their own app and take the recovery codes, without knowing her password. She would be locked out until the lost-phone reset (§16.71, not built) exists. The project owner accepted this on 2026-12-11 because the cookie is `HttpOnly`, `Secure`, limited to our own site and replaced at every sign-in, the window is 5 minutes during a one-time step, and she sets up the app right after signing in. If set-up was already finished elsewhere, the screen tells her to contact the project owner at once rather than quietly moving on (design notes). Always asking for the password would close it; the owner may switch to that by a new decision.
- **Owed:** the designer updates the notes (Q2, Q3, Q5, Q7 decided) and designs the new recovery codes screen; the developer updates DM 1.1 (the first-enrolment row) and builds Decisions 1–3 with part 4.
- **Tests (with part 4; the rules have none yet because nothing is built):** an API test that saving a first password or a reset returns no session; an API and a database test that first enrolment without a password succeeds only on a session less than 5 minutes old, fails on an older one, and that password change, email change and new recovery codes still refuse without it; an API test that new recovery codes replace the old ones (an old code then fails) and need the password.

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decisions |
| 2026-12-11 | Guardian run 1: Decision 2's accepted risk written down and re-confirmed by the owner; Changes line completed | Chief AI |
| 2026-12-12 | Design Q4 (where the setup key waits before the first code) ruled by the Chief AI: a sealed copy held in page memory, nothing stored until the code is confirmed, a new key per visit; written in `architecture/api-contracts.md` part 4 | Chief AI |
