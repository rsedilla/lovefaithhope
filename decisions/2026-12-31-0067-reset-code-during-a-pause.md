# ADR 0067: During a sign-in pause, only the right emailed code shows the pause

- **Status:** Accepted (2026-12-31): the project owner for Decision 1 (option A); the Chief AI for Decisions 2 to 4, which the project owner may overrule.
- **Amends:** ADR 0015 Decision 2 (the emailed code is now checked during a cool-down; how a lock wait is answered on two routes).
- **Changes:** `SKILL.md` §3.15 and §16.100; `architecture/api-contracts.md`; `db/data-model.md` (staff password reset, first password); `apps/api`.
- **Date:** 2026-12-31
- **Deciders:** Project owner. Chief AI (Decisions 2 to 4).

## Context
- After 5 failed sign-ins an account has a 15-minute cool-down (§3.18). During it, the reset-password step answered "too many attempts" to any code for an account with a live emailed code, and "wrong code" for every other email. Anyone can start the cool-down and ask for a code, so the answer showed who has an account with the clinic. That is what §3.15 is meant to prevent.
- Accounts are not open on production yet, so no family was affected.

## Options considered
- **A. Show the pause only to someone who types the right code (chosen):** only a person who can open that inbox has it. During a pause the emailed code is now checked, with its own limit of 5 wrong tries (§3.6).
- **B. Always say "wrong code" during a pause:** simpler, but a parent who types the right code is told it is wrong, and may keep asking for new codes.
- **C. Leave it:** anyone can check whether a family is a client.

## Decision
1. **During a cool-down, reset-password answers "too many attempts" only when the emailed code is right.** A wrong code gets the same answer as an email with no account: "wrong code". No password can be changed during a cool-down, as before.
2. **What is counted.** A wrong emailed code uses one of its 5 tries and is logged as at any other time; it does not extend the cool-down. The right code is not used up and loses no try, so it works after the cool-down if it has not expired. The authenticator or recovery code is not checked during a cool-down (ADR 0015).
3. **The first staff password (ADR 0035) follows the same rule,** because it goes through the same step.
4. **When the account is busy** (its row stays locked for over 2 seconds), reset-password and verify-email answer "wrong code" and write nothing. "Too many attempts" there could only come from a real account. The code keeps its tries, so typing it again works.

## Consequences
- **Good:** these two steps no longer show by their answer who has an account.
- **Bad:** a person who types a wrong code during a pause is not told about the pause until they type the right one. In the rare busy case, a right code is called wrong once.
- Small differences in response time stay; they are listed in `STATUS.md`.

## Cost
₱0.

## Follow-ups
- Full-Stack Developer: build it, with API tests that compare a real account and an email with no account.

## Sources
- Project owner in chat, 2026-12-31 ("Build option A. Only the right code shows the pause").
- `SKILL.md` §3.6, §3.15, §3.16, §3.18, §16.100; ADR 0015 Decision 2; ADR 0035 Decision 2.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version | Project owner / Chief AI |
| 2026-12-31 | Status note: the small differences in response time (Consequences) are settled by ADR 0068 for the signed-out routes; `STATUS.md` lists what is left | Chief AI |
