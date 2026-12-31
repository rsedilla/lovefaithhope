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
2. **A restart forgets some pauses (accepted).** The pause of a real account is counted from the database. The pause of an email with no account is kept in the API's memory only (`apps/api/src/auth/limits.ts`), so a restart ends it. A stranger who caused the pauses less than 15 minutes before a restart can then see which emails are still paused.
   - Not chosen: saving those failures in the database. It would keep a coded trace of emails typed by strangers, of people who are not clients, and needs a migration and a clean-up.
3. **A full list forgets the oldest pauses (accepted).** The memory list of Decision 2 holds at most 50,000 emails, so a flood of tries can't use up the server's memory. When it is full, the oldest entries go, with their pauses. A stranger would need more than 50,000 different emails within 15 minutes; at 20 tries per internet address (§3.18), that is about 2,500 addresses.
   - Not chosen: a bigger list. It makes this harder, does not end it, and lets a flood use more memory.
4. **A busy account answers differently at sign-in (accepted).** Tries on one account wait for each other. One that waits over 2 seconds gets "too many attempts" instead of "wrong password", and a shorter wait can make the answer late. An email with no account never waits this way. At most two sign-in steps run at once, so this needs a very slow server. Not tested or timed.
   - Not chosen: answering "wrong password" when the account is busy. The late answer would still show it, and a right password would sometimes be called wrong.

## Consequences
- **Good:** the limit of 5 failures per account stays as strong as it is.
- **Bad:** in the rare cases above, a stranger can learn that an email probably has an account.

## Cost
₱0.

## Sources
- Project owner in chat, 2026-12-31 ("Accept the risk", for each of Decisions 1 to 4).
- `SKILL.md` §3.15, §3.18; ADR 0015 Decision 2; ADR 0067; ADR 0068.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version: Decisions 1 to 4 | Project owner / Chief AI |
