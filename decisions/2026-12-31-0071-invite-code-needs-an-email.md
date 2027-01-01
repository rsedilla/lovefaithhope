# ADR 0071: An invite code needs an email on the family's record first

- **Status:** Accepted (2026-12-31): the project owner for Decision 1 (option A); the Chief AI for Decisions 2 and 3, which the project owner may overrule. Built 2027-01-01 (branch `feat/invite-needs-email`, migration 0042).
- **Amends:** ADR 0027 Decision 2 (the email must match only "if the clinic recorded one").
- **Changes:** `SKILL.md` §3.20 and §3.21; `STATUS.md`. When built: a migration, the API, two staff screens, `db/data-model.md`, `architecture/api-contracts.md`.
- **Date:** 2026-12-31
- **Deciders:** Project owner. Chief AI (Decisions 2 and 3).

## Context
- Today the clinic can make an invite code for a contact with only a phone number. Such a code works with any email.
- Someone who holds one can sign up with another person's email and **their own password**. The account waits for its email to be confirmed, and nothing removes it.
- When the real parent is invited later and signs up, the page looks normal but nothing they typed is saved. If they then ask for a new code and type it, the account becomes active with the stranger's password. The stranger can sign in until the parent resets the password, and could change the account's email first. No child shows as long as the account is not linked to one.
- The same code also shows whether an email already has an account: sign up, then sign in with the same password.
- Found by the Architecture Guardian and confirmed by the Chief AI in the code (`apps/api/src/auth/auth.service.ts`, `sql.ts`, migrations 0007 and 0008). Not reproduced. Accounts are not open on production yet, so no family was affected.
- A parent needs an email to have an account, and staff can already add one to a family's record.

## Options considered
- **A. Record an email before a code can be made (chosen):** the code works only for that email. It ends both problems for every email except the one on that contact's record (Consequences). It needs a migration and a small change on the staff screens.
- **B. A new sign-up replaces an unconfirmed one:** nothing changes for the clinic, but a stranger can still sign up again just before the parent confirms.
- **C. Accept it:** nothing to build; a family's sign-up can be spoiled.

## Decision
1. **An invite code can be made only for a contact with an email on record,** and it works only with that email.
2. **The database refuses it, not only the screen:** no code is made without an email, and a live code whose contact has no email is no longer accepted, at sign-up or later.
3. **The staff screens say why** no code can be made and lead to "Add an email".

## Consequences
- **Good:** a person with a code can sign up only with the email the clinic recorded for them.
- **Not closed by this decision (settled by ADR 0072):** someone who sees a family's code and knows their email can still sign up first with that email and their own password. If the parent then types the emailed code, the stranger can sign in, use the code, and the account is linked to the family's record and its confirmed children. This is so today for every contact with an email. ADR 0072 must be built before accounts open on production too.
- **Bad:** the clinic must ask for an email before inviting a family. A mistyped email makes the code fail, and the answer does not say why (§3.15); staff correct the email. Until this is built, the problem stays; it must be built before accounts open on production.

## Cost
₱0.

## Follow-ups
- Designer: the two staff screens (the family's page, and the page after booking). The project owner sees them before the build.
- Full-Stack Developer, before Launch 2: the build, with tests over HTTP and directly against the database.

## Sources
- Project owner in chat, 2026-12-31 ("Record an email first").
- `SKILL.md` §3.15, §3.20, §3.21, §5.34; ADR 0027; ADR 0054; ADR 0070.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version | Project owner / Chief AI |
| 2026-12-31 | Guardian run 2: what this decision does not close; the Amends line | Chief AI |
| 2027-01-01 | Status note: the leftover is settled by ADR 0072 | Chief AI |
| 2027-01-01 | Built with ADR 0072. In the build: changing the contact's email also ends a live code, so a code given for the old address can't be used with the new one | Chief AI |
