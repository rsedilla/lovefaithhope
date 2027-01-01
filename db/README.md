# Database

PostgreSQL 18 schema for the Launch 2 booking system. The design source is `db/data-model.md` (draft 3.3). The rules behind it are in `SKILL.md` §4–§6, §10 and §12. This file explains only how to build and test the database.

## Layout

| Path | What it is |
|---|---|
| `infra/bootstrap.sql` | Runs once per environment as `postgres`. Creates the five logins (`lfh_owner`, `lfh_app`, `lfh_worker`, `lfh_auth`, `lfh_backup`) and the database, adds `btree_gist`, revokes `TEMP` and `CREATE`, and sets `log_statement = 'ddl'`. Passwords come only from psql variables (`-v owner_pw=...` and so on). |
| `db/migrations/` | dbmate migrations, run as `lfh_owner`; `db/data-model.md` §10 lists each. 0001–0006 create schemas, types, tables, constraints and triggers, with row-level security on and no table grants. 0007 adds the access layer: helper and callable functions, grants and policies. 0008 adds `lfh.check_invite()`, the yes/no invite check at sign-up for `lfh_auth` (ADR 0027). 0009 makes the database refuse a `set_password` code for an account that is claimed or is a parent (ADR 0035). |
| `db/seeds/` | Synthetic test cast for local, test and staging use only. Never use it in production. Each file has `-- migrate:up` / `-- migrate:down` markers so dbmate can run it on staging (below); psql reads them as comments. |
| `db/tests/` | Database tests as plain SQL (`psql`) and shell scripts. No pgTAP. |

## Down sections

0001–0006 have no automatic undo. Their down section is a recovery note that raises an error, because those migrations create history tables that an undo must never drop (`SKILL.md` §12.13, ADR 0015). 0007, 0008 and 0009 have a real down: 0007 drops only policies, functions, one trigger and the app logins' grants, 0008 drops only `check_invite()`, 0009 puts back 0007's one `auth_code` policy and `UPDATE` grant; never a table or a row. Later ones say in their own file what goes back and what stays; `30_undo_0007.sh` runs them all.

Tests never run undo steps. Every run builds a fresh database.

## Running the tests

You need the PostgreSQL 18 binaries and dbmate. The defaults are the local test cluster on port 5433. The runner refuses port 5432.

```bash
bash db/tests/run.sh          # everything
bash db/tests/run.sh 11       # only files whose name starts with 11
REPEAT=30 bash db/tests/run.sh 21   # the chosen files 30 times on one base (race tests; logs kept per round)
```

Settings (environment): `PG_BIN` (PostgreSQL 18 `bin`), `PGPORT` (default 5433), `DBMATE`, `LOGDIR` (default `C:/Users/SOIT/lfh-tools/logs`).

What a run does:

1. Drops leftover `lfh_t_*` databases.
2. Builds `lfh_t_base`: bootstrap with throwaway random passwords, then `dbmate up`, then seeds (as `lfh_owner`), then `_helpers.sql` (as `postgres`).
3. For each test file, clones the base (`CREATE DATABASE ... TEMPLATE`), runs the file, counts the results and drops the clone. Tests never share state.
4. Checks the migration files: no `DROP TABLE`, `DROP COLUMN` or `DROP SCHEMA` anywhere, up or down.
5. Prints `files: N  ok: X  not ok: Y` and exits 1 on any failure.

Each assertion prints `NOTICE:  ok - ...` or `NOTICE:  not ok - ...`. A failing assertion doesn't stop its file. An SQL error does, and counts as a failure. Each file has a log under `LOGDIR`.

## Test files

| File | Covers |
|---|---|
| `00_catalog.sql` | Logins, grants against the expected lists, row-level security and `require_actor` on every table, security-invoker views, pinned `search_path`, no `PUBLIC` execute, change-log column classification, foreign-key indexes, key types, email CHECKs |
| `00b_grants.sql` | Every table and column grant of every login against an expected list, both ways (update the list in the same change as any grant) |
| `01`–`05` | API permission suite cases 1, 2, 3, 4, 5, 8, 9, 10 and 11, database half, plus guard and status-sync checks |
| `06_cooldown.sql` | Per-account cool-down (ADR 0015 Decision 2) |
| `07_case12_outbox.sql` | Case 12, database half: one notice per recipient, who may write which kind, payload limits, failed-delivery key |
| `08_case13_logins.sql` | Case 13: what `lfh_auth` and `lfh_worker` cannot read |
| `09_case14_logs.sql` | Case 14, database half: no link, password, code, session ID, name, email, phone, image or reference number in any audit or outbox row |
| `10_case15_payment_visibility.sql` | Case 15: payment proofs by ID, in the shared Dyad, and for therapists |
| `11_case16_confirm_gate.sql` | Case 16 and the confirm gate: no override, no owner bypass, upload limits |
| `12_fees_seeds.sql` | Fee visibility and redaction; the seeds are synthetic, with no fee amounts |
| `13_retention_erasure.sql` | Append-only audit, `run_retention()`, `delete_own_account()`, `anonymise_family()` |
| `14_guardian_findings.sql` | Fixes from the Guardian's review of 0001–0007: seat start statuses, slot copy, waitlist only for classes, column grants, account deletion, meeting-link scope, own `is_active`, link-in-email by seat, therapist seats only for the caseload (ADR 0014 Decision 8) |
| `15_check_invite.sql` | ADR 0027, ADR 0071: `check_invite()` for `lfh_auth` only (case 13), true only for a live invite with the email on record (not used, expired, voided, at the failure limit, for another email, or for a contact with no email), and it changes no row |
| `18_staff_therapist_setup.sql` | The one-time `staff-therapist` setup step (`infra/staff-therapist.sql`, ADR 0033): creates the rows, safe twice, every refusal changes nothing |
| `19_set_password_code.sql` | ADR 0035, migration 0009: as `lfh_auth`, a `set_password` code is refused for a claimed, parent, disabled, erased or missing account and allowed only for an unclaimed staff account; no way round it by `UPDATE` |
| `19b_first_staff_account_setup.sql` | The one-time `first-staff-account` and `first-staff-account-undo` setup steps (`infra/first-staff-account.sql`, `infra/first-staff-account-undo.sql`, ADR 0034): what they create and disable, every refusal per environment, safe twice, no code row written |
| `20`–`26` (`.sh`) | Concurrency: case 6 (therapist and room, also two reschedules at once), case 7 (same child, also two reschedules at once), last class seat, third payment proof, 10 parallel wrong codes, two admins removed at once, the booking key order with two seats (a Dyad set up in descending key order while another Dyad of the same pair is rescheduled) |
| `28_case3_email_link.sql` | Case 3, email side, straight against the database (migration 0014, `SKILL.md` §7.9, ADR 0046): `meeting_link_for_notification()` returns the link only to `lfh_worker`, only for a `sending` email row of a confirmation, reminder or changed-time email whose own seat is confirmed and belongs to the recipient, on an online, confirmed, not-ended appointment at the row's revision, with the setting on; NULL for a pending seat, face-to-face, a cancelled or ended appointment, other kinds, push, another guardian, an older revision or the setting off; a change of therapist deletes the override link and the changed-time email gets the new therapist's default (migration 0015, §7.12) |
| `32_parent_seat_reads.sql` | Migration 0018 (ADR 0047 Decisions 2, 5, 6; cases 4, 15): `parent_seat_proofs()` counts every proof on the seat (staff, portal, staff) and names the newest one's source and status only to the seat's own parent; `parent_notice_queued()` is true only for that parent's own seat, kind and current revision (a move makes `appointment_rescheduled` true and the old `booking_received` false); Parent B, a second guardian, a therapist, the coordinator, no actor, an unknown seat and a revoked link get nothing; only `lfh_app` may call them |
| `34_child_link_requests.sql` | Migrations 0019-0024 (ADR 0051; cases 1, 4, 5, 8, 9, 14): what a parent sees after a refusal, a withdrawal, a duplicate close and an ended link; who may answer; version, match, identity check, limit, emails, retention and erasure, each write that should fail failing |
| `35_link_answers_concurrent.sh` | Two connections at the same moment, six rounds: confirm against refuse, the same direct link twice, link against withdrawal, refuse against edit, the same child confirmed twice, two requests at the limit. Exactly one wins each time |
| `36_aac_screening_requests.sql` | Migrations 0025-0028 (ADR 0052; cases 1, 4, 5, 9, 13, 14): what a parent sends and sees, one open request per child, the derived fields, every step a request may take and each that may not, back to waiting after a cancelled or missed screening, closing with a reason the parent never reads, 18 today and 18 tomorrow (Decision 3), withdraw with the child (Decision 13), erasure of a guardian with booked and waiting requests (Decision 15), a seat whose link has ended (`LF044`), the worker's columns, each write that should fail failing |
| `37_aac_requests_concurrent.sh` | Two connections at the same moment: two sends for the same child, close against withdraw, book against close, the same request booked from two tabs. Exactly one wins each time |
| `40_add_family.sql` | Migration 0037 (ADR 0054; cases 1, 5, 8, 10, 14, 16): a family saved whole or not at all, what counts as a match and that an unjudged one stops the save, an adult as their own contact, the identity check for a contact with an account and that nothing goes round it, who may, corrections at the version seen, no change to an account holder's details, the coming sessions outside the age rule with no seat touched, and that such a waiting session can't be confirmed, no email, invite or personal value in the change log |
| `41_add_family_concurrent.sh` | Two connections at the same moment, nine rounds: the same family, child, phone, email or link twice, a new and a known contact with the same child, a request confirmed while the same child is added, two corrections of a client and of a contact. Exactly one wins each time |
| `46_invite_email_password_last.sql` | Migration 0042 (ADR 0071, ADR 0072; cases 13, 14): no code without an email on record at all three steps, a changed email voids the code, two contacts with one email; as `lfh_auth`, no way to activate a waiting parent account or give it a password but the live emailed code, and never a staff account |
| `47_invite_email_concurrent.sh` | Two connections at the same moment: a new code against an email change, a code used against an email change (both orders), the same emailed code from two tabs |
| `30_undo_0007.sh` | 0042's down first (0040's guard back, `finish_parent_sign_up()` gone, the invite rules and the policy kept), 0041's to 0038's, then 0037's (its functions gone, the stricter guards kept), then 0036's to 0029's, then 0028's to 0025's downs (columns, CHECKs and a closed request kept, the parent still can't read its reason, worker grant gone, `withdraw_own_request` and `anonymise_family` back to 0020's), then 0024's to 0019's downs (the three indexes of 0021-0023 gone, functions gone, a refused request and its answer kept, the parent still can't read it), then 0018's down (the two functions gone, 0017's functions, tables and rows kept), then 0017's, 0016's, 0015's down (trigger and function gone, nothing else), then 0014's (back to 0007's function body, setting off, nothing else changed), then 0009's, 0008's and then 0007's down sections once on their own clone: remove only the function, policies, grants and functions, keep every table and row; up restores exactly; 0006's down refuses. A test of the undo, not a reset |

### Concurrency tests

Each worker is its own `psql` process and transaction. A controller holds advisory lock 42 until every worker is waiting on it, then releases it. The workers write and keep their write uncommitted for one second, so the database rule decides, not the order the workers ran in. Each run also checks two things. First, the workers passed the barrier together. Second, every refused worker was blocked by another worker's uncommitted write. A test where the writes ran one after another would fail that check (CLAUDE.md, cases 6 and 7).

The refused worker must get `23P01` (which the API maps by constraint name to `409 slot_taken` or `409 child_already_booked`, `SKILL.md` §6.11); a deadlock (`40P01`) counts as a failure. The booking write keys (`db/data-model.md` 3.1, "Concurrent booking writers") make writers that enter or move within an exclusion queue before their exclusion check, in one lock order the database enforces (a write of two or more seats calls `lfh.lock_booking_clients()` first, or gets `55000`), so these tests must never see a deadlock. The keys don't cover every write: a status change of a row that stays live (for example a seat confirmed while a clashing booking runs) can still deadlock in a narrow window, and the API retries any `40P01` once (data model 3.1, 3.2a). A race test is only trusted after a repeated run, for example `REPEAT=30`.

## Seeds

On staging, the `migrate` job (`infra/db/lfh-db.sh`, in the `lfh-migrate` image) runs this folder with dbmate after the migrations, recording each file in its own table `public.seed_migrations`, so every seed file runs once per database. It does so only when `LFH_ENV=staging` and `compose.staging.yaml` sets `LFH_SEED_SYNTHETIC=yes`; production never gets seeds. A seed file is plain SQL (no psql backslash commands), and anything after `-- migrate:down` must be comments only, because the test runner reads the whole file with psql. `bash infra/db/test/run.sh` tests the job against the local test cluster: bootstrap, migrations, seeds once, no seeds outside staging, and a dump as `lfh_backup`.

The synthetic cast from CLAUDE.md:

- Parent A with child A1, Parent B with child B1, Therapist 1, Therapist 2, Coordinator and Admin.
- Extras: Admin 2 (for the two-admin rule), Parent A2 (a second guardian of A1) and Parent C (only a pending link to C1, for case 4).
- The shared online Dyad with Therapist 1, both seats pending.

Data rules for the seeds:

- Every email is `@example.invalid`, every phone number is in the fictional +1 555-0100 range, and meeting links are `https://example.invalid/...`.
- Password hashes are placeholders that verify nothing.
- Fee amounts are NULL.
- Booking rule values are suggestions and none is marked approved (`NEEDS SLP APPROVAL`, `NEEDS CLINIC APPROVAL`).
