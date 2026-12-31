# ADR 0015: Undo steps keep history; wrong second-factor codes count toward the sign-in cool-down

- **Status:** Accepted (project owner, 2026-12-05: "Yes, always" for undo steps; "Same as sign-in" for wrong codes).
- **Changes:** `SKILL.md` §3.18, §12.13 and §16.44; ADR 0002 Rate limiting; ADR 0009 follow-up on §16.44.
- **Date:** 2026-12-05
- **Deciders:** Project owner. Chief AI wrote it up.

## Context
- **Undo steps:** `SKILL.md` §12.13 (ADR 0009) says a migration never drops a column or table that holds history. §16.44 left open whether that also covers the `-- migrate:down` (undo) sections, and migrations that haven't run in production yet, while the database is still empty before Launch 2. Data model draft 3 used recovery notes instead of DROP statements in the undo sections of 0001–0006 until this was decided.
- **Wrong codes:** the Architecture Guardian's fourth re-run of data model draft 3.2 (2026-12-05) found that the second-factor step has no attempt limit. §3.18 counts only failed sign-ins. Someone with a stolen staff password could guess TOTP or recovery codes for the whole 7-day session.

## Options considered
| Question | Option | Good | Bad |
|---|---|---|---|
| Undo steps | **A. Always keep history (chosen)** | One rule, no exception to remember; a mistaken undo after launch can't wipe history | Early testing can't use the undo to reset; developers rebuild a test database instead |
| | B. Allow DROP before launch | Easier early testing | Two rules; an undo written before launch could still run after launch |
| Wrong codes | **A. Count with failed sign-ins (chosen)** | Reuses the §3.18 cool-down; guessing a 6-digit code becomes practically impossible | A staff member who mistypes often waits 15 minutes |
| | B. End the session after 5 wrong codes | Stricter | More sign-ins for honest mistakes |

## Decision
1. **Undo steps keep history.** §12.13 covers `-- migrate:down` sections, and migrations that haven't run in production yet, including the first set written before Launch 2. An undo step that would drop a history column or table uses a written recovery note instead (§12.2). An undo that drops only non-history objects (policies, functions, grants, indexes) is fine. For tests and development, the developer rebuilds a fresh test database rather than running undo steps.
2. **Wrong second-factor codes count toward the sign-in cool-down.** Wrong TOTP codes and wrong recovery codes (`mfa_failed`) count together with failed sign-ins: 5 failures in 15 minutes give the account a 15-minute cool-down, counted from `audit.auth_event` (§3.18). During the cool-down the second-factor step refuses every code, even a correct one.
   - **Chief AI, 2026-12-05, following the owner's "same as sign-in":** a wrong current password in a signed-in re-check (TOTP enrolment, password change, new recovery codes, email change) is a failed password like at sign-in, so it counts too. Otherwise a staff session that hasn't enrolled TOTP yet could keep guessing the password through the enrolment re-check. A wrong first code while enrolling a new TOTP secret does not count, because whoever enrols already holds that secret.
   - **Chief AI, 2026-12-05 (Guardian re-run 5):**
     - The staff password reset's TOTP step (§3.16) follows the same rule.
     - A wrong re-check password is logged as its own kind (`recheck_failed`), which counts toward the cool-down, so the office can tell a stolen session from an outside sign-in attempt.
     - An attempt refused during a cool-down writes one audit row of a kind that doesn't count (`cooldown_refused`), so the office sees the guessing (§10.6) without the cool-down being stretched.
     - Every account-row lock on a path that checks the cool-down (sign-in, second factor, re-checks, enrolment, staff reset) has a short lock timeout, answered like a cool-down, so one targeted account can't slow every sign-in. Every writer of sign-in codes locks the account row first, in the same order.
3. **Still open:** §16.44 also asks about operational tables, such as the outbox, whose rows are deleted by retention (§10.13). This decision doesn't settle that; it stays open for the owner.

## Consequences
- **Good:**
  - History can't be lost through an undo step, before or after launch.
  - A stolen staff password alone gives at most 5 code guesses per 15 minutes.
- **Bad:**
  - Undo steps for history tables can't be run to reset a test database.
  - Anyone who knows an account's email can keep it in cool-down by failing 5 times every 15 minutes. That blocks new sign-ins for that account, staff included. Sessions already open keep working. This risk already existed with the ADR 0002 sign-in limit; the owner was told on 2026-12-05.
  - A staff member who mistypes their code 5 times waits 15 minutes.

## Cost
No money cost.

## Follow-ups
- Full-Stack Developer:
  - DM: count `mfa_failed` (TOTP and recovery codes) in the per-account cool-down, and refuse the second-factor step during it. Add a §10 test.
  - Undo sections: keep the recovery notes and remove the "WAITING §16.44" tags for undo sections.
  - State whether `notification_failed_ref_guard` runs with its owner's rights (Guardian re-run 4, Low).
- Full-Stack Developer, when CI exists: CI flags `DROP TABLE` / `DROP COLUMN` in up **and** down sections (ADR 0009 follow-up).
- Chief AI, when API work starts: `architecture/api-contracts.md` gets error `LF040` ("too many attempts, try again later") and the cool-down answer for sign-in, the second-factor step and re-checks.
- Tests: a database test that the 6th wrong code within 15 minutes is refused. API suite case 10 covers staff without the second factor.

## Sources
- Project owner in chat, 2026-12-05.
- `SKILL.md` §3.13, §3.18, §12.2, §12.13, §16.44; ADR 0002 Rate limiting; ADR 0009; Architecture Guardian re-run 4 (2026-12-05).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-05 | First version | Project owner / Chief AI |
| 2026-12-05 | Decision 2: password re-checks count; first enrolment code doesn't (DM draft 3.3 Q-R4a) | Chief AI |
| 2026-12-05 | Decision 2: staff reset TOTP step; `recheck_failed`; `cooldown_refused`; lock timeout (Guardian re-run 5) | Chief AI |
| 2026-12-05 | Lock timeout on every cool-down path; code writers lock the account row first (Guardian re-run 6) | Chief AI |
| 2026-12-31 | Status note: Decision 2 amended by ADR 0067 (the emailed reset code is checked during a cool-down; a lock wait on reset-password and verify-email answers "wrong code") | Chief AI |
