# ADR 0070: Small ways sign-in can still show who has an account, accepted

- **Status:** Accepted (2026-12-31), project owner, for each of the five points under Decision. The change-of-email page is not one of them and is still open (`STATUS.md`).
- **Changes:** `SKILL.md` §3.15; `STATUS.md`. No code change.
- **Date:** 2026-12-31
- **Deciders:** Project owner, one point at a time.

## Context
- §3.15 says an answer must not show whether an email has an account. ADR 0067 and ADR 0068 closed the larger gaps. The Chief AI read the sign-in code and found small ones that remain. They were read in the code, not reproduced.
- Accounts are not open on production yet, so no family was affected.

## Decision
1. **A pause that comes early (accepted).** The pause of §3.18 counts everyone's failures on one account. If a parent has just mistyped a password, a stranger who then tries that email reaches the pause before the 5th try, which suggests that the email has an account. The stranger must try the right email within 15 minutes of the parent's own mistakes and can't cause them.
   - Not chosen: counting failures separately for each internet address. A stranger with many addresses would get many more guesses at one password.
2. **A restart forgets some pauses (accepted).** The pause of a real account is counted from the database. The pause of an email with no account is kept in the API's memory only (`apps/api/src/auth/limits.ts`), so a restart ends it and forgets the failures counted so far. A stranger who made failed tries less than 15 minutes before a restart can then see which emails are still paused, or pause sooner.
   - Not chosen: saving those failures in the database. It would keep a coded trace of emails typed by strangers, of people who are not clients, and needs a migration and a clean-up.
3. **A full list forgets the oldest pauses (accepted).** The memory list of Decision 2 holds at most 50,000 emails, so a flood of tries can't use up the server's memory. When it is full, the oldest entries go, with their pauses. A stranger would need more than 50,000 different emails within 15 minutes; at 20 tries per internet address (§3.18), that is about 2,500 addresses.
   - Not chosen: a bigger list. It makes this harder, does not end it, and lets a flood use more memory.
4. **A busy account answers differently at sign-in (accepted).** Tries on one account wait for each other. One that waits over 2 seconds gets "too many attempts" instead of "wrong password", and a shorter wait can make the answer late. An email with no account never waits this way. At most two sign-in transactions run at once, but other password work is not limited in the same way, so someone who floods the server from several addresses could cause this on purpose. Not tested or timed.
   - Not chosen: answering "wrong password" when the account is busy. The late answer would still show it, and a right password would sometimes be called wrong.
5. **An invite code with no email recorded (accepted).** Someone who holds such a live code can sign up with another person's email and then sign in with the same password. "Please confirm your email first" means the email had no account; "wrong email or password" means it had one. The answer is clear, not a guess. One code can test many emails until it is used, voided or expires (at most 72 hours, §3.21); with 20 tries per internet address in 15 minutes (§3.18), about 10 emails each time. The owner of an email with no account gets a code email they did not ask for. Only someone with a code from the clinic can do this.
   - Not chosen: an email on every invite. The clinic may have only a phone number.
   - Not chosen: "wrong email or password" until the email is confirmed. A parent who stopped halfway through sign-up would not be told what to do.

## Consequences
- **Good:** the limit of 5 failures per account stays as strong as it is.
- **Bad:** in the rare cases above, someone can learn that an email has, or probably has, an account with the clinic. In Decision 5 it is someone the clinic invited.
- None of the five gives access to an account or shows anything about a child.

## Cost
₱0.

## Sources
- Project owner in chat, 2026-12-31 ("Accept the risk", for each of Decisions 1 to 5).
- `SKILL.md` §3.15, §3.18, §3.20, §3.21; ADR 0015 Decision 2; ADR 0027; ADR 0067; ADR 0068.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version: Decisions 1 to 5 | Project owner / Chief AI |
