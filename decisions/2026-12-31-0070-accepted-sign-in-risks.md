# ADR 0070: Small ways sign-in can still show who has an account, accepted

- **Status:** Accepted (2026-12-31), project owner, for each point listed under Decision. Points not listed there are still open (`STATUS.md`).
- **Changes:** `SKILL.md` §3.15; `STATUS.md`. No code change.
- **Date:** 2026-12-31
- **Deciders:** Project owner, one point at a time.

## Context
- §3.15 says an answer must not show whether an email has an account. ADR 0067 and ADR 0068 closed the larger gaps. The Chief AI read the sign-in code and found small ones that remain. They were read in the code, not reproduced.
- Accounts are not open on production yet, so no family was affected.

## Decision
1. **A pause that comes early (accepted).** The pause of §3.18 counts everyone's failures on one account. If a parent has just mistyped a password, a stranger who then tries that email reaches the pause before the 5th try, which suggests that the email has an account. The stranger must try the right email within 15 minutes of the parent's own mistakes and can't cause them.
   - Not chosen: counting failures separately for each internet address. A stranger with many addresses would get many more guesses at one password.

## Consequences
- **Good:** the limit of 5 failures per account stays as strong as it is.
- **Bad:** in the rare cases above, a stranger can learn that an email probably has an account.

## Cost
₱0.

## Sources
- Project owner in chat, 2026-12-31 ("Accept the risk", for Decision 1).
- `SKILL.md` §3.15, §3.18; ADR 0015 Decision 2; ADR 0067; ADR 0068.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version: Decision 1 | Project owner / Chief AI |
