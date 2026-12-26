# ADR 0033: The owner database login may run named, reviewed one-time setup steps

- **Status:** Accepted (project owner, 2026-12-10: "Yes, allow it").
- **Changes:** `SKILL.md` §4.7 and the wording of §16.71; `db/data-model.md` 4.1 (the `lfh_owner` row) and 1.11 (the `actor_role` label note). Amends ADR 0003 "Database roles".
- **Date:** 2026-12-10
- **Deciders:** Project owner.

## Context
- `SKILL.md` §4.23 says Launch 2 has one staff account with a `therapist` row. Nothing creates that row on a real database: only the test seed does. Without it the Availability, calendar and booking screens show an empty state.
- The row cannot be made through the app: no screen or route creates a therapist, and the first account has to exist before anyone can sign in.
- No database login was allowed to do it (`SKILL.md` §4.7):
  - `lfh_owner` was for migrations only;
  - `lfh_app` needs a signed-in user, so using it would mean faking an actor (§4.13, §10.2);
  - `lfh_auth` and `lfh_worker` have no grant on these tables, and giving them one would widen what a leaked credential can reach (§5.29).
- A migration is the wrong tool: this is data for one environment, with values (an email, a display name) that must not be in the repository.

## Decision
1. `lfh_owner` may run a **named, reviewed one-time setup step**, as well as migrations. Nothing else.
2. A setup step is allowed only when all of these hold:
   - it is a script in the repository, run through the database job (`lfh-db`), never typed by hand into a database prompt;
   - it went through the Architecture Guardian and a pull request like any other change;
   - it changes data only: no schema, role, grant or policy (those stay migrations, `SKILL.md` §12);
   - it is safe to run twice, and it refuses rather than guesses when what it finds is not what it expects;
   - it takes personal values (an email, a name) at run time, so they are in no file, command line or shell history, and it prints none of them back;
   - it never deletes or rewrites history (§12.13);
   - the runbook (`infra/README.md`) has its exact command, what it prints, and how to undo it, and each run is noted in `RELEASE.md`.
3. The change-log rows a setup step causes keep the label the login already gets, `migration`, with no actor (§10.2: the label comes from the login, never from a setting). In the change log, `migration` therefore means "the owner login, during a deploy job": a migration or a setup step. The run noted in `RELEASE.md` says which.
4. The first step under this rule is `staff-therapist`: the one staff account's `therapist` record and its links to the services it delivers (§4.23).
5. **Which services the step links (project owner, 2026-12-11: "Yes, record default").** Every active booking type that seats one client and is not a class. With one therapist (§4.23) she delivers everything the site offers, and the site offers only one-client sessions (§5.30).
   - The step only adds links. It never switches an existing link back on, so a service the office switched off for her stays off on a re-run.
   - This does not open any service to parents: a booking type still needs its rules approved before a parent can book it (§5.12).
   - It is a default for the one-therapist setup, not a clinical statement about what she offers. The clinic owner can ask for any link to be switched off.

## Not decided
- **Creating the first staff account** on a real database (ADR 0018 follow-up). It is the same kind of step, but it sets a credential, so it is the owner's separate decision. **Decided 2026-12-11 by ADR 0034:** a setup step creates it with no password, and the first password code goes by email.
- **The server-only lost-phone reset** (`SKILL.md` §16.71). It stays open: it changes a credential on a live account and needs its own auth-event kind. This record does not settle it.
- **How production gets its booking types.** Only the staging seed creates them today; the real list waits for the clinic owner's signed booking rules (§16.22).

## Options considered
- **An admin screen instead.** Better in the long run for adding a second therapist, and it belongs to the multi-therapist feature (§4.23). It cannot create the first record before anyone can sign in.
- **A new, narrower login for setup steps.** Least privilege on paper, but it is a new role, new grants and a new secret to keep, for a step run a handful of times. Not worth it now; this record can be replaced if setup steps multiply.
- **Doing it by hand at a database prompt.** Refused: unreviewed, unrepeatable, and it puts personal values in shell history.

## Consequences
- **Good:** the staff account can be set up on staging and production by one reviewed command; no new login, grant or secret.
- **Bad:** `lfh_owner` is not subject to row-level security, so a wrong setup step could change anything. The conditions in Decision 2 and the review are the guard, not the database.
- **Bad:** the change-log label `migration` now covers two things (Decision 3).
- Each later setup step is a new pull request that cites this record.

## Cost
₱0. No change to the monthly estimate.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | First version | Chief AI / project owner |
| 2026-12-11 | Decision 5: the default set of services the first step links (Guardian run 1, finding 2) | Chief AI / project owner |
| 2026-12-11 | Status note: "creating the first staff account" decided by ADR 0034 | Chief AI |
| 2026-12-26 | Status note: `lfh_owner` also runs the restore of a backup into an empty database (ADR 0058 Decision 6) | Chief AI |
