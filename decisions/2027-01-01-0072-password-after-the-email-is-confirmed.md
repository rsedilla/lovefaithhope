# ADR 0072: A parent chooses the password only after confirming the email

- **Status:** Accepted (2027-01-01): the project owner for Decision 1 (option A) and Decision 7; the Chief AI for Decisions 2 to 6, which the project owner may overrule. Built 2027-01-01 (branch `feat/invite-needs-email`, migration 0042).
- **Amends:** ADR 0002 (parent sign-up: email and password first, then the code).
- **Changes:** `SKILL.md` §3.19, §3.20 and §12.4, §16.27 (a question); the PRD ("Done when: Launch 2"); `STATUS.md`. When built: the API, the parent sign-up pages, a migration, `db/data-model.md`, `architecture/api-contracts.md`.
- **Date:** 2027-01-01
- **Deciders:** Project owner (Decisions 1 and 7). Chief AI (Decisions 2 to 6).

## Context
- Today a parent types the invite code, their name, their email and a password, and then confirms the email with a 6-digit code we send.
- The password is saved before anyone has shown that the email is theirs. Someone who sees a family's invite code and knows their email can sign up first with **their own** password. If the parent then types the emailed code, the stranger's password is the one that works. The stranger can sign in, use the invite code, and see the details of the family's confirmed children.
- It needs a leaked code, the right email and good timing within 72 hours. ADR 0071 does not close it, because the stranger uses the email on record.
- Found by the Architecture Guardian and confirmed by the Chief AI in the code; not reproduced. Accounts are not open on production yet, so no family was affected.

## Options considered
- **A. The password is chosen after the email is confirmed (chosen):** only someone who can open that inbox can set it.
- **B. Accept it:** nothing to build, but it can show a child's details.

## Decision
1. **At sign-up, a parent's first password is saved only together with the right emailed code.** Nothing typed before that can become the password of the account. Later changes of password, name and email keep their own rules (§3.10, §3.17).
2. **The parent's name is taken in the same step,** so that nothing a stranger typed earlier stays on the account.
3. **Until then the account has no password.** Signing up again with the same email and a live invite code sends a new code, within the limit of §3.18. The answer stays the same whether or not the email has an account (§3.15).
4. **An account that still waits with a password from before this change** gets the new password in its place.
5. **ADR 0071 stays needed:** without it, a leaked code made for a contact with no email on record works with any email, the stranger's own included.
6. **The database refuses it too,** not only the API: a parent account can't become active with a password that was saved before its email was confirmed.
7. **One exception to `SKILL.md` §12.4, for migration 0042 only** (project owner, 2027-01-01). One step of the previous release, confirming the email at sign-up, does not work on the new schema: the database refuses it and the old API answers 500. Reasons: that step is the security hole itself, and accounts are not open on production, so no family is affected. The emailed code is not used up, and the person finishes once the new release runs. The rest of the previous release should keep working; this was read in the code, not run. **The exception ends when accounts open on production:** after that, no release from before this change may run there. The other way, the database rule in a second, later migration, was offered and not chosen.

## Consequences
- **Good:** nobody can prepare an account for someone else's email. Signing up and then signing in no longer shows whether an email had an account, because nobody can set a password without the emailed code.
- **Bad:** if staging goes back to the previous release after migration 0042, parents can't finish sign-up there until a newer release runs (Decision 7).
- **Bad:** a parent who stops before choosing a password can't sign in and is not told why at sign-in, because the answer must not show it (§3.15). They sign up again with the same invite code, or ask for a new code. The pages must make this easy to find.
- Until this is built, the problem stays. It must be built before accounts open on production.

## Cost
₱0.

## Follow-ups
- Designer: the parent sign-up pages. The project owner sees them before the build.
- Chief AI: ask the clinic owner how long an unfinished sign-up, which holds an email address, is kept (`SKILL.md` §16.27, `clinic-questions.md` item 105).
- Full-Stack Developer, before Launch 2: the build together with ADR 0071, with tests over HTTP that play the stranger and the parent.

## Sources
- Project owner in chat, 2027-01-01 ("Password after email"; "Allow it once").
- `SKILL.md` §3.2, §3.3, §3.5, §3.6, §3.15, §3.18, §3.20, §3.21; ADR 0002; ADR 0027; ADR 0035; ADR 0071.

## Change history
| Date | Change | By |
|---|---|---|
| 2027-01-01 | First version | Project owner / Chief AI |
| 2027-01-01 | Guardian run 3: limited to sign-up; Decision 6 (the database refuses it); Decision 5 corrected | Chief AI |
| 2027-01-01 | Built with ADR 0071: `finish_parent_sign_up()` saves the password, name and confirmed email in one step | Chief AI |
| 2027-01-01 | Decision 7: one exception to `SKILL.md` §12.4 for migration 0042 (Guardian run 1) | Project owner |
