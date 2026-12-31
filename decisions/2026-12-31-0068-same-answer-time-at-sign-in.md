# ADR 0068: Sign-in, sign-up and code requests answer after at least 1 second

- **Status:** Accepted (2026-12-31): the project owner for Decision 1 (option A); the Chief AI for Decisions 2 to 5, which the project owner may overrule.
- **Changes:** `SKILL.md` §3.15 and §13.9; the PRD (API speed target); `architecture/api-contracts.md`; `apps/api`.
- **Date:** 2026-12-31
- **Deciders:** Project owner. Chief AI (Decisions 2 to 5).

## Context
- §3.15 says an answer must not show whether an email has an account. The words of the answers already match (ADR 0035, ADR 0067). The time they take does not: a real account causes extra database work, and tries sent together wait for each other.
- "Forgot password" shows it most clearly, because it does no slow password work that would hide the difference. Anyone can call it.
- The time differences were found by reading the code. They were not measured.
- Accounts are not open on production yet, so no family was affected.

## Options considered
- **A. Every such answer takes at least 1 second (chosen):** one small change covers all of them. A failed sign-in or a code request feels a little slower.
- **B. Only code requests wait:** the same change, but failed sign-ins, wrong codes and sign-up still show a difference.
- **C. Leave it:** a patient person can find out whether a family is a client.

## Decision
1. **Failed sign-ins, code requests, wrong codes and sign-up answer no sooner than 1 second** after the request arrives, whether or not the email has an account. A successful sign-in is not slowed.
2. **Six signed-out routes:** sign-in, sign-up, verify-email, resend, forgot-password and reset-password. A right emailed code that succeeds is not slowed either, because only its holder gets that answer. Unexpected errors wait too. A check that depends only on what was typed, or on the internet address, may answer at once. Change of email is not included: it needs a signed-in person, and the project owner decides it separately (`STATUS.md`).
3. **The wait holds nothing:** it starts after the database work is finished, so waiting answers don't block other people.
4. **The 1 second is fixed in the code,** not a server setting, so production can't run without it.
5. **Accepted leftover:** when the work itself takes over 1 second (a very busy server, or an account whose row is locked), a difference can still show.

## Consequences
- **Good:** answers that take under 1 second no longer show by their time who has an account.
- **Bad:** a person who mistypes a password or asks for a code waits about a second. In the leftover case of Decision 5 a difference remains. These answers can't meet the target of 500 ms (§13.9), so they are an exception to it. "Send a new code" can be tapped twice while it sends; the wait makes that more likely, and then only the newest code works and two of the 5 sends an hour are used.
- Other ways an account can show are not settled here; `STATUS.md` lists them until the project owner decides each one.

## Cost
₱0.

## Follow-ups
- Full-Stack Developer: build it, with API tests for each route that compare a real account and an email with no account.
- Full-Stack Developer, before Launch 2: "Send a new code" can't be tapped again while it sends.

## Sources
- Project owner in chat, 2026-12-31 ("Wait 1 second", for the time differences at sign-in, sign-up and code requests).
- `SKILL.md` §3.6, §3.15, §3.18; ADR 0015 Decision 2; ADR 0035 Decision 2; ADR 0067.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version | Project owner / Chief AI |
| 2026-12-31 | Guardian run 1: the six routes named, change of email left out, the speed target and the double tap added | Chief AI |
