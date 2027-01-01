# Data model: Launch 2 (draft 3.5)

- **Status:** Draft 3, Guardian re-check applied, with the Guardian re-run fixes G1–G10 ("Draft 3.1 changes") and the third re-run fixes H1, M1, M3, L1–L3 ("Draft 3.2 changes"), and ADR 0015 with the fourth re-run's findings ("Draft 3.3 changes"), and the migrations as built plus the Guardian's full review of migrations 0001–0007 ("Draft 3.4 changes"). Migrations 0001–0007 implement this draft (`db/migrations/`, tests in `db/tests/`); where the SQL sketches below and the migrations differ, the "Draft 3.4 changes" list and the migrations are current.
- **Date:** 2026-12-02 (drafts 1 and 2), 2026-12-05 (draft 3)
- **Author:** Full-Stack Developer (AI-assisted), owner of `db/` since ADR 0008. Drafts 1 and 2 were written before ADR 0008 merged the agent team.
- **Reviewers:** Architecture Guardian (`architecture/data-model-recheck-2026-12-05.md`: 19 findings on draft 2; re-run on draft 3 on 2026-12-05: findings G1–G10; third re-run on 2026-12-05: findings H1, M1, M3, L1–L3; fourth re-run on 2026-12-05: 3 findings, answered in draft 3.3; fifth re-run on 2026-12-05: 1 Medium and Chief AI decisions, also in draft 3.3; sixth re-run on 2026-12-05: 1 Low, fixed in draft 3.3; seventh re-run on 2026-12-05: verdict PASS on the design, only status text to fix), Chief AI (decides §16.11–16.16), then project owner. Clinic owner / licensed SLP for every value marked `NEEDS CLINIC APPROVAL` / `NEEDS SLP APPROVAL`; counsel for `NEEDS COUNSEL REVIEW`. Draft 1's review: `db/data-model-review.md`.
- **Inputs:** `SKILL.md` Version 1 (the rule book; wins over this file), especially §3, §4, §5.15–5.29, §6, §7, §8, §10, §12, §14.5 and §16. ADR 0001 (stack, PG 18, `uuidv7()`, `EXCLUDE ... WHERE`, `set_config`, section 4.4 role cross-check), ADR 0002 (sign-in, sessions, RLS, as amended 2026-12-02), ADR 0003 (logins `lfh_owner`, `lfh_app`, `lfh_worker`, `lfh_auth`, `lfh_backup`; bootstrap; dbmate), ADR 0005 (email outbox, section 8 key, no SMS), ADR 0006 (push subscription tied to the session), ADR 0008 (agent team; this file now belongs to the Full-Stack Developer), ADR 0009 (rule book approved; never drop history), ADR 0010 (clinic owner's needs: adults, programs), ADR 0011 (payment proof upload, 24-session programs), ADR 0012 (payment never overridable; approving confirms the seat; Dyad goes ahead for the paid family), ADR 0013 (fee list by email, amount due in the portal), ADR 0015 (undo steps keep history; wrong second-factor codes count toward the sign-in cool-down), PRD FR-19 to FR-41 and FR-30a–c, `clinical/booking-rules.md` (DRAFT, all values `NEEDS SLP APPROVAL`), `db/data-model-review.md` (draft 1 findings M1–M5, S1–S12, N1–N12, answers A1–A7), `architecture/data-model-recheck-2026-12-05.md` (draft 2 findings 1–19), the Chief AI's decisions on §16.11–16.16 and the interim defaults for open Stop Conditions (task brief, 2026-12-05), CLAUDE.md "API permission test suite" cases 1–16.
- **Engine:** PostgreSQL 18. Syntax checked against the PG 18 manual on 2026-12-02: CREATE TABLE `EXCLUDE ... WHERE (predicate)` and `WITHOUT OVERLAPS`, the btree_gist type list (includes `uuid` and enums), `uuidv7()`, multirange functions, `generate_series(timestamptz, timestamptz, interval [, timezone])`, CREATE POLICY, FORCE ROW LEVEL SECURITY. Added for draft 2: CREATE VIEW `WITH (security_invoker = true)` (caller's RLS and permissions apply), `ALTER DEFAULT PRIVILEGES FOR ROLE ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` (global form; per-schema defaults can't revoke), CREATE FUNCTION "Writing SECURITY DEFINER functions safely" (`pg_temp` last in `search_path`; create, revoke and grant in one transaction), column-level GRANT.

**Channels:** email (always) and Web Push (opt-in). There is no SMS channel anywhere in this model. Phone numbers stored for guardians are for the clinic to **call**, never to send messages.

**Rule values are data.** Ages, lengths, group sizes, who may book, prerequisites, time windows, whether a seat needs payment and program length are rows in `booking_type`, editable by an admin. Triggers read them; no number from `booking-rules.md` is hard-coded in a constraint.

**Waiting on a Stop Condition.** Where `SKILL.md` §16 is still open, this draft builds the interim default the Chief AI set and marks it `WAITING §16.n`. Search for that tag to find every one: §16.14 (admin only disables parents), §16.23 (therapists don't see guardian phone or email), §16.25 (no overlapping seats), §16.32 (no payment-proof notice of its own until the wording and recipients are approved), §16.35 / §16.45 (adult clients), §16.44 (only its still-open part: an undo step that would drop an operational table such as the outbox; none does. Undo steps and pre-launch migrations keeping history were decided in ADR 0015), §16.46 (program minimum only), §16.58 (no automatic cancel), §16.59 (image retention placeholder), §16.61 (only confirmed seats count toward a class minimum), §16.64 (no fee amount sent or shown while the list is empty), §16.65 (an approved proof can't be undone; staff cancel the seat instead), §16.66 (amount due = the current fee when the screen is shown), §16.67 (whether a seat needs payment is fixed at booking; changing a type affects only new bookings), §16.68 (a proof the family withdrew before review counts toward the 3 per seat; clinic Q57).

### Draft 3 changes (Guardian re-check applied)
One line per finding in `architecture/data-model-recheck-2026-12-05.md`.
- **F1** Payment proofs added. New tables `lfh.payment` (the payment record per upload) and `lfh.payment_proof` (the image, 1:1) in 1.6a; `booking_type.requires_payment` (1.3) copied onto each seat as `appointment_participant.payment_required` (1.6); confirm gate trigger for every login, never overridable (3.11, 3.5); 5 MB and file-type CHECKs, 3 per seat with the seat row locked (3.11); office-only `approve_payment()` that confirms the seat in the same transaction and rolls back on refusal, `reject_payment()`, `payment_proof_image()` (4.7); RLS and 4.5 rows (parent reads only own uploads, never through `can_see_client`; no therapist, worker or auth grant; no DELETE); `audit.access_resource` `payment_proof` and `access_log.payment_id` (1.11); change-log classification with `reference_no` redacted and the image table not change-logged (1.11); retention placeholder (6.1, `WAITING §16.59`) and erasure (6.2); approval-list index, soonest appointment first (7); rows in 1.13, 3.9, 3.10, 8, 9 and 10.
- **F2** Coordinators can no longer change parent account status: `app_user_guard` is admin only (4.6), matrix row fixed (4.5), the S12 test uses an admin (4.6, 10), and the M4 reply is corrected (12). `WAITING §16.14`.
- **F3** Migrations 0001–0006 get a written recovery note instead of DROP statements on history tables; only 0007's down revokes and drops policies and functions (10). Was waiting on §16.44; decided by ADR 0015 Decision 1, tag removed in draft 3.3.
- **F4** Appointment status now follows seat status (3.2a): a seat becoming `confirmed` confirms its `pending` non-class appointment once it is set up; a Dyad's minimum is checked once at set-up (`appointment.setup_complete_at`, 1.6), not at confirmation; `join_link()` still needs both the seat and the appointment confirmed (4.7). Parents now always insert an appointment as `pending` (3.6).
- **F5** Program minimum (§5.28): `booking_type.program_length` (default 24, 1.3) and `appointment_participant.session_number` (1.6), set by the therapist or office (3.6). The rest `WAITING §16.46`.
- **F6** Change-of-email delivery: new kind `change_email_code` (to the new address) next to `change_email_notice` (to the old address); both carry the address in `payload.to`, written by `lfh_auth`, cleared after sending; the auth-code unique key now includes `kind` (1.9, 3.7, 4.5).
- **F7** `consume_invite()` returns `needs_staff` for **any** existing guardian row of the actor, locks the actor's account row first, and the staff merge path is named (4.7).
- **F8** Staff accounts without a password: `disabled` allowed with no hash (1.1); new code purpose `set_password` that also sets `email_verified_at` (1.1, 4.6); `actor_role()` returns NULL for a staff user with no enrolled TOTP, so the account sees nothing on `lfh_app` until enrolment (4.2).
- **F9** `lfh_app` has **no grant at all** on `link_invite.code_hash` (column grants, 4.6, as `SKILL.md` §3.19 now says): a coordinator creates an invite through the definer function `lfh.create_invite()`, which writes the hash, and only `consume_invite()` compares hashes (4.7). Q-F6 decided: `SKILL.md` §3.19 now names `create_invite()` (ADR 0014 Decisions 6 and 7).
- **F10** `lfh_app` has no column SELECT on `guardian.mobile_phone` / `contact_email`; parents (own row) and office read them through `lfh.guardian_contact()`, therapists get nothing (4.5, 4.6, 4.7). `WAITING §16.23`.
- **F11** Fee list modelled as its own table `lfh.fee` (1.3a; why: 1.3a), RLS and 4.5 row, `label` and `amount_php` redacted in `column_policy` (1.11), NULL amount = nothing sent or shown (`WAITING §16.64`), outbox `payload` limited by CHECK to the keys `code` and `to` so a fee can never be copied into it (1.9), amount due for a seat from `lfh.seat_amount_due()` (4.7, current fee, `WAITING §16.66`).
- **F12** `telepractice_consent.booking_type_id` is kept whatever C4 decides; the §9 row and C4 no longer suggest dropping it (9, 11). A later drop was tagged as waiting on §16.44; since draft 3.3 it is ruled out by §12.13 (ADR 0015 Decision 1).
- **F13** Header updated: author and reviewers per ADR 0008, inputs include `SKILL.md` and ADR 0008–0013; this section added.
- **F14** `idempotency_key.state`, `privacy_request.status` and `privacy_request.outcome_code` are now enums (`idempotency_state`, `privacy_request_status`, `privacy_outcome`) (1.1, 1.10, 1.12).
- **F15** Plain child-side indexes added on `guardian_client_link (guardian_id)` and `telepractice_consent (client_id)`; also `mfa_recovery_code (user_id)`, which had the same gap (7).
- **F16** Adding a therapist row is admin only, everywhere (4.5, 4.6); office may update it.
- **F17** `lfh_worker` column grants on `appointment` and `appointment_participant` listed (4.6).
- **F18** Adults: "adult client (route per §16.45)"; an adult who is their own client signs in with role `parent`, open with §16.35 (1.2, 1.8, 11).
- **F19** `Idempotency-Key` scope: booking, reschedule, cancel, payment-proof upload, approve and reject (1.1).
- **Chief AI decisions applied:** §16.11 (`lfh_auth` runs signed-in credential changes and finds the user only through the current session hash, 1.1, 4.1); §16.12 (who writes outbox rows, and that the internal booking, seat, link and screening triggers enqueue `staff_new_request`; no payment-proof notice yet, 3.7); §16.13 (two HMAC keys, 1.1, 1.2); §16.15 (R3 with F8, R4 with F7, R5 with an explicit preview line, no worker grant on child names; 1.9, 4.6); §16.16 (`https://`, at most 500 characters, no host CHECK, 1.8).

### Draft 3.1 changes (Guardian re-run of draft 3, 2026-12-05)
One line per finding G1–G10 of the re-run, plus ADR 0014 as updated the same day (Decisions 6 and 7) and `SKILL.md` §3.16, §3.19, §4.7, §5.24, §8.2 and §16.65–16.67.
- **G1** `admin_reset_mfa()` now, in one transaction, deletes the target's TOTP row, sessions (push subscriptions cascade) and recovery codes, stamps the new column `app_user.mfa_reset_at`, and logs `mfa_reset_by_admin` (4.7 sketch, `SKILL.md` §3.16). TOTP enrolment needs a live session created after the last reset (checked in the statement and by an `lfh_auth` INSERT policy on `staff_mfa`) and the current password, re-checked by the auth module (1.1, 4.5). New §10 tests: after a reset the old session can't enrol and reads nothing.
- **G2** `participant_status_sync` step 2 confirms a set-up, still `pending` non-class appointment when **any** confirmed seat exists, not only when the current row became `confirmed`; so a Dyad whose seat A was confirmed before seat B was added is confirmed when B arrives (3.2a, 1.6, 3.9). New §10 test.
- **G3** Sign-out, "sign out everywhere" and "your sessions" (list and revoke) run on `lfh_auth` **for every user**, found through the current session hash; `lfh_app` has no grant on `user_session` any more and no INSERT on `audit.auth_event`. Sessions get a non-secret handle `public_id` for revoking another device. Push subscription registration checks the session through the new helper `lfh.session_is_actors()` (1.1, 1.9, 1.11, 3.8, 4.3, 4.5, 4.7, 7). New §10 tests.
- **G4b** 4.1: `lfh_worker` also reads `lfh.fee` for the public request confirmation, a direct send with no outbox row (ADR 0014 Decision 7, `SKILL.md` §4.7); 1.3a says the same.
- **G5** `appointment_participant.payment_required` frozen at booking is tagged `WAITING §16.67` (1.6, 3.11), and the §10 test wording says "interim".
- **G6** Q-F1, Q-F2 and Q-F6 marked decided; Q-F3 → `WAITING §16.65`, Q-F4 → `WAITING §16.66`; cross-references fixed (F9 and F11 lines above, 1.1, 1.3a, 1.6a, 3.11, 11, 12); §16.32, §16.65, §16.66, §16.67 added to the "Waiting on a Stop Condition" list; the withdrawn-proof rule tagged (now `WAITING §16.68`, draft 3.2 L1) (1.6a, 3.11, C18).
- **G7** "Staff notices" written by `lfh_worker` now read "job notices (class cut-off, failed deliveries)"; `staff_new_request` comes only from the internal triggers (1.6, 1.9, 3.7, 3.9, 4.1, 4.5).
- **G8** `lfh_auth` INSERT on `lfh.notification` (code and change-of-email kinds) shown in 4.1, 4.5 and as a column grant in 4.6, next to `lfh_worker`'s.
- **G10** New §10 test for case 14: the change-log rows for a `payment` insert and update hold `"[redacted]"` for `reference_no` and nothing of the image or a file name.
- **Optional (done):** `audit.access_log.guardian_id` (nullable): `guardian_contact()` writes one row per guardian ID asked for, so the log shows whose contact details were read (1.11, 4.7).

### Draft 3.2 changes (Guardian third re-run, 2026-12-05)
One line per finding H1, M1, M3, L1, L2, L3, plus ADR 0014 Decision 6 as updated the same day (sign-out and "your sessions" on `lfh_auth` for everyone; an unverified staff session may only enrol a first TOTP and sign out of the current device; the push endpoint move designed now) and `SKILL.md` §3.13, §8.3, §8.22, §15.9 and §16.68.
- **H1** Every `lfh_auth` self-service statement now has a **second-factor gate**: for `role <> 'parent'` it needs `s.mfa_verified_at IS NOT NULL`. The only exceptions are first TOTP enrolment, the second-factor check at sign-in, and signing out the current device (`SKILL.md` §3.13, ADR 0014 Decision 6), plus creating the session and the per-request lookup, which aren't user actions. One table in 1.1 lists every statement and its gates. New recovery codes also need an enrolled `staff_mfa` row, a session created after the last reset and the current password, checked in the statement and by the rewritten policy `recovery_code_auth_insert` (1.1, 4.5). Enrolment sets `mfa_verified_at` on the enrolling session in the same transaction (1.1). New `lfh_auth` UPDATE policy `session_auth_update`: `mfa_verified_at` can only be set for a user who has an enrolled TOTP (4.5). New §10 tests: with an unverified staff session, new recovery codes, list, revoke, sign out everywhere, a password change and both email-change steps each affect 0 rows; signing out this device and first enrolment still work.
- **M1** Job notices can now be de-duplicated. `lfh_worker` gets INSERT on `appointment_id` and `appointment_revision`, and on the new column `notification.failed_notification_id` (FK to the failed outbox row, ON DELETE CASCADE) (1.9, 4.6). `notification_worker_insert` needs `appointment_id` at the appointment's current revision for `staff_class_below_minimum`, and `failed_notification_id` for `staff_delivery_failed` (4.5); the internal trigger `notification_failed_ref_guard` checks that the referenced row is `failed` and is not itself a `staff_delivery_failed`, so failed notices can't loop (1.9, 4.7). Table CHECKs tie each worker kind to its key column, for every writer (1.9). The new unique index `notification_failed_once` covers `staff_delivery_failed`, and `notification_appt_once` covers `staff_class_below_minimum` (3.7). New §10 test: running each job twice gives one row per recipient.
- **M3** Push on a shared device. The new definer function `lfh.register_push()` is the only way to add a subscription. For the actor's live (and, for staff, second-factor-verified) session, it deletes any row with the same endpoint and inserts the actor's row (1.9, 4.7). `lfh_app` has no INSERT or UPDATE on `push_subscription` any more. The policy `push_own_insert` and the "upsert" wording are gone. `session_is_actors()` is now internal, with no grant (4.3, 4.5, 4.6, 7). At sign-in, `lfh_auth` deletes the browser's previous session by its old cookie hash, if the browser sends one (push subscriptions cascade) (1.1). New §10 shared-device test.
- **L1** `WAITING clinic Q57` → `WAITING §16.68` everywhere (header, 1.6a, 3.9, 3.11, C18). Q-G1 closed as decided, because §16.68 was opened (11).
- **L2** "Sign out everywhere" checks that the current session is live (`idle_expires_at`, `absolute_expires_at`), like list and revoke (1.1). New §10 test with an expired session.
- **L3** `lfh_auth` INSERT on `user_session` has a column list without `created_at` (also without `updated_at`, `public_id` and `mfa_verified_at`), so the G1 backstop (`s.created_at > mfa_reset_at`) can't be faked, and a session always starts with its second factor not done (4.6). New §10 test.

### Draft 3.3 changes (ADR 0015 and the Guardian's fourth re-run, 2026-12-05)
One line per item: ADR 0015 Decisions 1 and 2 (`SKILL.md` §3.18, §12.13 and §16.44 as updated the same day) and the fourth re-run's findings on draft 3.2.
- **Wrong codes count toward the cool-down (ADR 0015 Decision 2, `SKILL.md` §3.18; fourth re-run M1).** Wrong TOTP codes (also a replayed time-step) and wrong recovery codes are logged as `mfa_failed` and count together with `signin_failed`: 5 in 15 minutes give the account a 15-minute cool-down, counted from `audit.auth_event`. One definition, the new function `lfh.auth_cooldown_until(user_id)` (invoker, `EXECUTE` for `lfh_auth` only, 4.7), which both the auth module and the database use. During the cool-down the second-factor step refuses every code, even a correct one, without checking it; so does recovery-code use, first TOTP enrolment, and sign-in (1.1). Every sign-in and code attempt locks the account row first, so concurrent guesses are counted one after the other and can't all pass the count (1.1). Database backstops: the statement that sets `mfa_verified_at` carries the cool-down condition; the new internal trigger `session_verify_cooldown_guard` refuses setting `mfa_verified_at` during a cool-down for any `lfh_auth` statement (`LF040`, 3.10); the policy `session_auth_insert` refuses a new session during a cool-down (4.5). Changed: 1.1 (gate table, new "Second factor at sign-in and the cool-down" sketch, enrolment step 1), 1.11, 3.9, 3.10, 4.5, 4.7, 7, §10 (three new tests).
- **Password re-checks count too (ADR 0015 Decision 2, Chief AI clarification; Q-R4a decided).** A wrong current password in a signed-in re-check (TOTP enrolment, password change, new recovery codes, email change request) is logged as `signin_failed` and counts toward the cool-down (since the fifth re-run: its own kind `recheck_failed`, see the line below). Each re-check locks the account row and is refused during a cool-down without checking the password; the change statements repeat the condition, and so do the policies `staff_mfa_auth_insert` and `recovery_code_auth_insert`. A wrong first code from a new secret at enrolment still doesn't count (confirmed). Changed: 1.1 (gate table, password-change sketch, new "Signed-in password re-checks", enrolment and recovery-code statements), 1.11, 3.9, 4.5, 4.7, 10, 11, 12.
- **Undo steps keep history (ADR 0015 Decision 1, `SKILL.md` §12.13).** The recovery notes in the `-- migrate:down` sections of 0001–0006 stay; their §16.44 waiting tags are removed, because the owner decided that §12.13 covers down sections and migrations not yet run in production. Tests and development rebuild a fresh test database instead of running undo steps (10). `WAITING §16.44` stays only for the still-open part: an undo step that would drop an operational table such as the outbox. No down in this plan drops one (10). Changed: header, 3 (intro), 9 (consent row), 10, 11 (C4), 12 (F3 note).
- **`notification_failed_ref_guard` rights (fourth re-run L3).** (The re-run's L2, `SKILL.md` §8.22, was fixed by the Chief AI and needs no data model change.) It is a **SECURITY DEFINER** trigger function owned by `lfh_owner`, with `SET search_path = pg_catalog, lfh, pg_temp` and no `EXECUTE` grant: it follows section 3's rule for integrity triggers that read other rows, so its answer never depends on the writer's grants and RLS. It does the lookup only for `lfh_worker` (the only login a policy lets write `staff_delivery_failed`) and for `lfh_owner` (migrations, tests), testing `session_user`; from any other login a set `failed_notification_id` is refused with `23514` without a lookup, so a widened grant could never turn the errors into a way to tell whether a given outbox row exists or has failed (1.9). On the CI expected list of SECURITY DEFINER functions (new CI check, 10); the 4.7 internal row now points to 1.9 as well as section 3.
- **Enrolment step 3 (fourth re-run, optional).** The auth module runs step 3 (mark the enrolling session verified) and step 4 (first recovery codes) only when step 2 reports exactly 1 row inserted; otherwise it rolls back. This closes the case where another enrolment of the same user committed with the same `now()` value (1.1). §10 test.
- **Guardian fifth re-run (2026-12-05) and the Chief AI's decisions under ADR 0015 Decision 2.** M1: the TOTP / recovery-code step of a **staff password reset** (§3.16) is now under the cool-down: the user and code rows are locked through the `reset_password` code, the cool-down is read before any check, a wrong code is logged `mfa_failed` (plus `lockout_started`) **and** uses one of the email code's 5 tries, and a right code is spent through `last_used_step` / `used_at`; the password statement repeats the condition (1.1 new "Staff password reset" part, 3.9). A wrong re-check password is now its own kind `recheck_failed`, counted by `auth_cooldown_until()` (1.1, 1.11, 1.12). A refused attempt writes one non-counting `cooldown_refused` row (no IP, password or code) (1.1, 1.11, 1.12). Every cool-down path starts with `SET LOCAL lock_timeout = '2s'`; a timeout (`55P03`) is answered like a cool-down and writes nothing (1.1, 3.9). §10 tests for each.
- **Guardian sixth re-run (2026-12-05), L1.** Every `auth_code` writer (send, verify, set-password, email change, reset) locks the `app_user` row first, so a reset and a code send can't deadlock and the 5-sends-per-hour count is race-proof; the staff reset now locks the user row and then the code row in two statements; `40P01` is answered like `55P03` (`LF040` wording, nothing written, no retry) (1.1, 1.1 `auth_code`, 10). Wording: the reset's password statement repeats "every condition the database can see; the TOTP check itself is the app's". (The re-run's other Low was ADR-only, fixed by the Chief AI.)

### ADR 0067 change (password reset during a cool-down, 2026-12-31)
- **Only the right emailed code shows the cool-down (ADR 0067, `SKILL.md` §3.15).** Password reset and first password check the emailed code before they read the cool-down, which changes the order in the fifth re-run line above. A locked account row (`55P03`, `40P01`) on these and on the email verification check answers "code invalid or expired", which changes the sixth re-run line above. No migration: the database functions, policies and statement conditions are unchanged. Changed: 1.1, 3.9, 10.

### ADR 0044 change (first staff sign-in, 2026-12-11)
- **First TOTP enrolment without a third password (ADR 0044 Decision 2, `SKILL.md` §3.13).** The current password is not re-checked at first enrolment when the session was started by a password sign-in less than 5 minutes earlier: step 1 reports `s.created_at > now() - interval '5 minutes'` as `fresh`, and enrolment step 2 carries `AND ($3 OR s.created_at > now() - interval '5 minutes')`, so a skipped re-check works only on a fresh session (`created_at` can't be set by `lfh_auth`, L3). The cool-down still applies; password change, email change and new recovery codes always re-check. Changed: 1.1 (gate table, re-check rule, enrolment conditions and sketch, `staff_mfa`), 3.9, 4.7 (`admin_reset_mfa()` comment), §10 (enrolment re-check test on an older session, new fresh-session test; "after `set_password` and sign-in" wording).

### ADR 0045 change (new recovery codes notice and code count, 2026-12-11)
- **Notice email for a replaced set (ADR 0045 Decision 1, `SKILL.md` §3.13, §8.2).** New `notification_kind` value **`recovery_codes_notice`**. The "new recovery codes" step 2 becomes one statement that deletes the old set and, from the deleted rows, queues one notice (`WITH old AS (DELETE ... RETURNING) INSERT ... SELECT DISTINCT ... FROM old`): the database decides from what it deleted, the API passes no flag, so the first 10 codes at enrolment (nothing to delete) queue nothing. `payload` is always NULL (new CHECK `notification_recovery_notice`, case 14); the recipient is the account itself and the worker reads `app_user.email` at send time. `notification_auth_insert` gets a second branch for the kind; no new grant. One notice per account per transaction (new unique index `notification_recovery_once`). Backstop: deferred constraint triggers (`recovery_codes_notice_guard`, definer) refuse at commit an `lfh_auth` transaction that deletes recovery codes without queuing the notice, or queues the notice without a new set. The worker sends it like `change_email_notice` (no code: the whole §8.6 schedule, 24 hours; not under §8.24). Needs part-4 migrations, the enum value in a migration of its own (1.12).
- **Audit event for a replaced set (ADR 0045, Chief AI on the owner's behalf, 2026-12-11).** New `audit.auth_event_kind` value **`recovery_codes_replaced`**: the same step 2 statement also writes one `audit.auth_event` row (`user_id`, `actor_user_id`, `request_id`; the table has no IP column; no code or count) from the deleted rows, so none at first enrolment. The commit guard also requires it. Its `ADD VALUE` goes in the first part-4 migration with the other one (1.12).
- **Count of unused codes (ADR 0045 Decision 2).** A session-keyed `lfh_auth` read under both gates, for an enrolled staff user only, returning the number of unused codes and the size of the set, never a code; no row when a gate fails. New row in the gate table.
- Changed: 1.1 (gate table, "New recovery codes" statement, new "Count of unused recovery codes", `mfa_recovery_code` shows its `created_at`), 1.9, 1.11 (`audit.auth_event`), 1.12, 3.7 (writer table, unique key, worker), 4.1, 4.5, 4.6 (comment only), 4.7, 7, §10 (migration order pointer, CI lists, tests).

### ADR 0046 step (a) change (booking emails, 2026-12-12)
- **The worker sends the booking emails** (`booking_received`, `booking_confirmed`, `appointment_rescheduled`, `appointment_cancelled`, `reminder`; email channel only) in the wording of `design/booking-emails/spec.md`, to a family with or without a portal account (`SKILL.md` §8.10, ADR 0046 Decision 2). No new table, column, kind or grant: the rows were already queued by 0006's triggers, and the worker reads only its 4.6 columns. Changed: 3.7 (new "booking emails, as built" part; "What it picks" and "Not built here").
- **Migration `0014_booking_email_meeting_link`** (`SKILL.md` §7.9, ADR 0046 Decision 4 and its amendment): `lfh.meeting_link_for_notification()` also serves `appointment_rescheduled`, judges the row's own seat **and** its recipient guardian, needs the appointment `confirmed` (was "not cancelled or completed") and not yet ended; and `clinic_setting.email_includes_meeting_link` is turned on. Changed: 1.3, 1.9 (payload note), 4.7, 4.8, §10 (migration list, tests `28_case3_email_link.sql` and the 0014 down in `30_undo_0007.sh`).

- **Guardian run 1 fixes:** every cancellation is emailed (§8.1; spec D4 not adopted, neutral lead E68); a received, confirmation, changed-time or cancellation email past its time ends `failed` (`expired`) so the clinic sees it (§8.15); **migration `0015_therapist_change_drops_override`** deletes an appointment's override link when its therapist changes (`SKILL.md` §7.12, ADR 0046 amendment 2). Changed: 1.8, 1.9 (`last_error_code`), 3.7, §10 (migration list now in order, with 0010–0013 added).

### ADR 0047 change (staff add a family's payment screenshot, ADR 0046 step (b), 2026-12-14)
- **Migration `0016_staff_payment_proof`** (ADR 0046 Decision 3, ADR 0047 Decisions 1-3 and 5; `SKILL.md` §5.24-5.27; cases 13, 15, 16). New column **`payment.source`** (`lfh.payment_source`: `portal`, `staff`), set by the database from the uploader's role at insert whatever the statement sent, never changed (`LF034`), logged in the change log. A coordinator or admin may insert a payment for any seat as themselves, `submitted` only, and its image (policies `payment_office_insert`, `payment_proof_office_insert`; the scope trigger lets the office through). A therapist is never the uploader, for any login (`42501`). Staff uploads go through the same upload checks as a parent's, so they count toward one waiting proof and 3 per seat (ADR 0047 Decision 3), and an insert never confirms a seat (only `approve_payment()` does). New definer function **`lfh.staff_proof_status(participant_id)`** for `lfh_app`: the seat's own parent reads only the status of the latest staff-added proof on that seat (ADR 0047 Decision 2); everyone else gets NULL. Rejecting any proof queues no message (no such notice kind exists; ADR 0047 Decision 5). Changed: 1.6a, 1.12, 3.11, 4.5, 4.7, §10 (migration list, tests `29_case15_16_staff_proof.sql`, `29_staff_parent_upload_concurrent.sh`, the 0016 down in `30_undo_0007.sh`).
- **Migration `0017_seat_functions_confirmed_link`** (Architecture Guardian run 1, L2; cases 4, 15). `staff_proof_status()` and `seat_amount_due()` answer a parent only with a confirmed link to the seat's child (`can_see_client()`), not only because the seat names them as guardian. Changed: 4.7, §10 (migration list, test `31_parent_link_seat_functions.sql`, the 0017 down in `30_undo_0007.sh`).

### ADR 0046 step (c) change (parent booking screens, 2026-12-15)
- **Migration `0018_parent_seat_reads`** (ADR 0047 Decisions 2, 5 and 6; `SKILL.md` §4.4, §5.24-5.26; cases 4, 15). Two read-only definer functions for `lfh_app`, both answering only the seat's own parent with a confirmed link to the seat's child (`can_see_client()`), and nothing (empty / false) for anyone else: **`lfh.parent_seat_proofs(participant_id)`** returns the number of proofs on the seat whoever added them (the PP-08 count, so it matches the 3-per-seat limit) and the source and status of the newest one (no image, method, reference number, uploader or ID); **`lfh.parent_notice_queued(participant_id, kind)`** says whether a booking email of one of four kinds (`booking_received`, `booking_confirmed`, `appointment_rescheduled`, `appointment_cancelled`) is queued or sent for that seat's guardian at the appointment's current revision (S3 "We emailed you", S4 "We emailed you the new time"). No table, column, policy or grant on a table changes; parent RLS on `payment` and `notification` stays as it is. Changed: 4.7, §10 (migration list, test `32_parent_seat_reads.sql`, the 0018 down in `30_undo_0007.sh`).

### My children and child link requests (ADR 0051, ADR 0023, 2026-12-17)
- **Migrations `0019_child_link_enums`, `0020_child_link_requests`, `0021_link_closed_by_index`, `0022_link_identity_checked_by_index`, `0023_link_open_pair_index`, `0024_validate_link_requests`** (`SKILL.md` §3.22, §3.23, §4.16, §5.11, §8.8-8.10; cases 1, 4, 5, 8, 9, 14). A request now ends as `refused`, `withdrawn` or `duplicate`, with who and when, and the clinic's reason from the fixed list; it carries a version, and a direct link keeps who confirmed the identity check and when (1.2). Requests are answered only through functions that lock the request, then check the actor, the status and the version (3.6a, 4.7).
- **A parent's access to a child they added ends with the request** (ADR 0051 Decision 8). Before 0020, `is_own_pending_submission()` stayed true after a confirmed link was ended, for reading **and** editing the child and for screening requests; it now needs an own waiting request. `client_created_by_actor()` also needs that no link row exists for the child, and `link_parent_select` shows only waiting and confirmed rows (4.3, 4.5).
- **Emails:** `link_confirmed` goes only to a parent who sent a request; new kind `link_request_update` for a request not approved; none for a withdrawal or a duplicate (3.7).
- **Settings** for how long "Not approved" and "a link ended" show, and requests per account in 24 hours (1.3). A birth date after today (Manila) is refused by the database (1.2).
- Changed: 1.2, 1.3, 1.12, 3.6a (new), 3.7, 3.9, 3.10 (`LF041`, `LF042`), 4.3, 4.5, 4.7, 6.1, 7, §10. Tests: `db/tests/34_child_link_requests.sql`, `35_link_answers_concurrent.sh`, the 0024 to 0019 downs in `30_undo_0007.sh`.

### AAC screening requests (ADR 0052, ADR 0023, 2026-12-18)
- **Migrations `0025_aac_screening_requests`, `0026_screening_one_open_index` (CONCURRENTLY), `0027_screening_previous_index` (CONCURRENTLY), `0028_validate_screening_requests` (VALIDATE).** New columns `version`, `close_reason` (new enum `lfh.aac_close_reason`), `closed_at`, `previous_appointment_id` on `aac_screening_request`; `clinic_setting.aac_teen_from_age` (default 13, CHECK 1-17, `OPEN §16.87`); languages CHECK widened to 6; new enum `lfh.screening_answer` for the functions' answers. Insert, answers-fixed and transition triggers, back-to-waiting on a cancelled or missed screening, the office and parent functions and the narrowed parent and therapist read policies (1.7 "Rules"). `lfh_worker` may read `previous_appointment_id` (for the cancelled-screening email line E67a). The new columns are classified in `audit.column_policy` (1.11). Notices: a parent's request queues `staff_new_request` (still queued, never sent, `WAITING §16.85`); closing queues `screening_update` with the §6.8 nameless text, only if the guardian has an account and still sees the child; withdrawing and "contacted" queue nothing.
- **Fixes after Guardian run 1 (2026-12-19; 0025 edited in place, it had run only on a developer's machine).** H1: a client of 18 or over on the Manila date gets no request, whatever the relationship (`aac_may_ask()`, so `LF043`; §5.32, ADR 0052 Decision 3). M1: the steps out of `scheduled` look for the child's seat whoever its guardian is, so a screening whose seat moved to the other guardian in an erasure can still be marked attended; no seat at all is refused instead of passing as NULL. ADR 0052 Decision 15: `anonymise_family()` withdraws the erased guardian's own waiting requests, and a booked one ends as `withdrawn` if its screening is later cancelled or missed (6.2).
- **Down sections** remove the triggers, functions, worker grant and the two indexes, and restore 0006's `enqueue_screening` and 0020's `withdraw_own_request` and `anonymise_family`; they **keep** the columns, CHECKs, setting, types, rows and the narrower read policies (§12.13).
- Changed: 1.3, 1.7, 1.11, 3.10 (`LF043`, `LF044`), 4.5, 4.6 (worker column), 4.7, 6.2, 7, §10. Tests: `db/tests/36_aac_screening_requests.sql`, `37_aac_requests_concurrent.sh`, the 0028 to 0025 downs in `30_undo_0007.sh`.

### Clients and Session history (ADR 0053, ADR 0025, 2026-12-19)
- **Migrations `0029_session_record_columns` to `0036_session_record_rules`.** New columns `appointment_participant.recorded_at`, `recorded_by_user_id` and `client_step_done.ended_at`. The two unique indexes on `client_step_done` are replaced by partial ones in force only (`step_live`) and plain FK indexes, each index in its own CONCURRENTLY file (0030-0035): no window without a unique rule, because the new one exists before the old one goes. 0036 holds the rules: attendance only from the session's start (`LF045`); a recorded seat is only corrected, and a session with a recorded seat isn't moved or cancelled, by any login (`LF046`); a step no attended session supports any more is ended, not deleted; the AAC request follows a correction both ways; `record_effects()`; `set_contact_email()`; `join_link()` also answers for a seat recorded `attended` or `no_show` while the session still runs (§7.4, Decision 9).
- **Down sections** remove the two triggers and the new functions and restore 0025's `screening_transition()`, 0005's `appointment_seat_checks()` and `participant_status_sync()`, and 0007's `join_link()`; they **keep** the columns, the rows and the new `rule_prerequisite_done()` and `step_guard()` (an ended step must not count again, §12.13).
- Changed: 1.4, 1.6, 1.7, 3.2a, 3.4, 3.9, 3.10 (`LF045`, `LF046`), 4.7, 4.8, 7, §10. Tests: `db/tests/33_case3_join_window_edges.sql`, `38_session_records.sql`, `39_records_concurrent.sh`, the 0036 to 0029 downs in `30_undo_0007.sh`.

### Add a family (ADR 0054, 2026-12-21)
- **Migration `0037_add_family`** (`SKILL.md` §3.17, §3.22, §4.16, §5.34, §10.5; cases 1, 5, 8, 10, 12, 14, 16). Functions only: no table, column or index changes. `family_matches()` finds likely matches for details not saved yet; `add_family()` saves the contact, the client and their confirmed link together or not at all; `correct_client()` and `correct_contact()` correct them at the version the page showed (`row_version()`); `sessions_outside_age()` lists the coming sessions the age rule refuses at the birth date on file; `guardian_has_email()` answers yes or no (4.7).
- **The identity check has no way round it** (ADR 0054 Decision 4). `link_guard` refuses every direct insert of a link for a guardian with an account; 0020 let one through for a child made in the same transaction, with no check (3.6a).
- **An adult is their own contact only on a record with their own name** (ADR 0054 Decision 11): `add_family()` and `link_guard`.
- **The office can't change the name, phone or email of a contact with an account** (ADR 0054 Decision 6): `guardian_guard` (4.6).
- **Two saves of one family at the same moment** run one after the other: `add_family()` takes advisory locks on the child (`confirm_link_request()`'s key), the email and the phone, in that order, then the guardian row, then the client row.
- **Down section** drops the seven functions and **keeps** the two stricter guards and every row (§12.13).
- Changed: 1.2, 3.6a, 4.6, 4.7, §10. Tests: `db/tests/40_add_family.sql`, `41_add_family_concurrent.sh`, `34_child_link_requests.sql`, the 0037 down in `30_undo_0007.sh`.

### Account details and link fixes (ADR 0055, 2026-12-22)
- **Migrations `0038_account_details_enums` to `0041_validate_account_details`** (`SKILL.md` §3.17, §3.18, §3.19, §3.24, §8.25, §10.3; cases 1, 3, 8, 9, 10, 12, 14), in the four steps of 1.12: the enum values alone (0038: `notification_kind` + `details_changed_notice`, `auth_event_kind` + `phone_recheck_passed`); the unique index `notification_details_once` alone, CONCURRENTLY (0039); the rest (0040); the three `VALIDATE`s (0041).
- **New column `guardian.phone_changed_by_parent_at`** (1.2): when the parent last changed their own phone. No login has a grant on it; set only by `change_own_phone()`; the office reads it through `phone_changed_by_parent()`; logged in full in the change log (a date).
- **A parent's own name and phone (§3.17, Decisions 2-5, 10, 13).** `change_own_name()` changes `guardian.full_name` and `app_user.display_name` together (one name), and refuses a parent who is their own contact (`own_contact`; the clinic corrects that name with the client's). `change_own_phone()` needs an `audit.auth_event` `phone_recheck_passed` of this very request (`app.request_id`, at most 5 minutes old), which only `lfh_auth` can write after the password re-check on the session hash (§3.19); it never empties a phone (`23514`) and sets `phone_changed_by_parent_at`. A wrong password is `recheck_failed` and counts (§3.18). Both find the parent by the signed-in actor, never by an ID from the request. `guardian_guard` and `app_user_guard` now refuse a parent's plain `UPDATE` of their name, phone or display name (`LF018`). One `details_changed_notice` per change, queued by the internal trigger `enqueue_details_changed` (3.7) with no payload (CHECK `notification_details_notice`, case 14). `my_details()` reads the parent's own name and whether they are their own contact.
- **The office fixes a confirmed link (§3.24, Decisions 7, 8, 9, 11, 12, 14).** `correct_link_relationship()`: never to or from `self`; for a contact with an account only with the identity check ticked again, recorded in `identity_checked_by_user_id` / `identity_checked_at`; the change log keeps the old relationship. `end_link()`: a reason from `link_revoke_reason` (no free text), `revoked` with who and when; nothing is deleted, no account is disabled; the last link may end. New guard `link_end_fixed`: an ended link's who, when, why and relationship never change. `link_guard` keeps it ended (0020).
- **An ended link stops every email and push about that client (§8.25, Decision 6).** `link_ended(guardian, client)`: a revoked link and no confirmed one. At queue time `enqueue_one()` queues nothing for such a pair (it first takes a share lock on the pair's confirmed link, so `end_link()` and a notice being queued run one after the other, or, in one interleaving, deadlock and fail safe: 3.7 "Ended links"); a link-request notice is about its own request, and nothing is queued about the ended link itself. When a link ends, by any route, the trigger `link_end_effects` cancels that person's pending notices about the client and withdraws their waiting AAC requests for it (Decision 14); `screening_back_to_waiting()` withdraws a booked one later cancelled or missed. At send time `meeting_link_for_notification()` returns nothing for them and the worker asks `notification_link_ended()` (worker login only) before each family email or push. Sessions booked with them stay booked.
- **`correct_client()`** also corrects the name of an adult who is their own contact, and their account's display name (Decision 13; ADR 0054 Decision 11 keeps holding). `correct_contact()` answers `own_contact` for a name change of such a contact without an account (the phone alone can still be corrected), so the client's correction is the one route that renames them. No notice: an office correction sends none.
- **Down sections** drop the new functions and triggers and restore 0006's `enqueue_one()`, 0014's `meeting_link_for_notification()`, 0025's `screening_back_to_waiting()`, 0037's `correct_client()` and 0037's `correct_contact()`; they **keep** the column, the three CHECKs, the stricter guards and every row (§12.13). 0038's values stay (recovery note).
- Changed: 1.2, 1.9, 1.11, 1.12, 3.7, 4.6, 4.7, §10. Tests: `db/tests/42_account_details_links.sql`, `43_end_link_concurrent.sh`, `44_end_link_deadlock.sh`, `00_catalog.sql`, `03_case8_roles_guards.sql`, `09_case14_logs.sql`, `40_add_family.sql`, the 0041 to 0038 downs in `30_undo_0007.sh`.

### Backups and restore (ADR 0058, 2026-12-26)
- **No migration: no table, function, grant or policy changes.** The job and its SQL are in `infra/backup/`, their tests in `infra/backup/test/run.sh`.
- `lfh_owner` also restores a backup into an empty database. In the same transaction it ends every session (one `session_revoked` event per account), spends unused codes, voids open invites (a change-log row each, `actor_role` `migration`, no actor) and cancels unsent notices except reminders still ahead.
- Backups are also kept for every run of the last 3 days.
- Changed: 1.11, 3.8 (residual risk), 4.1, 6.1.

### Parent sign-up: an email first, the password last (ADR 0071, ADR 0072, 2027-01-01)
- **Migration `0042_invite_email_password_last`** (`SKILL.md` §3.15, §3.20, §3.21, §4.23; cases 8, 13, 14), one transaction: functions, one trigger and one policy. No column, no row and no grant on a table changes.
- **An invite code needs an email on record (ADR 0071).** `create_invite()` gives NULL for a contact with no email; `check_invite()` is true only if the email on record is the one typed; `consume_invite()` takes only a contact whose email on record is the account's verified email (its no-email branch is gone). The trigger `void_invite_on_email_change` on `guardian` voids the live code when `contact_email` changes, whoever changes it. `create_invite()` and `consume_invite()` lock the contact row first and then the invite, the same order as an email change, so the three run one after the other and don't deadlock.
- **Two contacts with the same email** (allowed, e.g. a record entered twice): `check_invite()` is true for either live code; `consume_invite()` still looks only at the newest live invite for the verified email, so the older code is `invalid` and counts as a wrong try on the newer one. This was so before 0042.
- **A parent's password is saved only with the emailed code (ADR 0072).** `lfh.finish_parent_sign_up()` is the one way for `lfh_auth`: it checks the live `verify_email` code row, the role, the status and the cool-down itself, and saves the password, the name, `email_verified_at` and `active` in one statement. `app_user_guard` refuses (`LF018`) any other change by `lfh_auth` of the status, password or confirmed email of a parent account that waits. `auth_code_auth_insert` takes a `verify_email` code only for such an account, so an unclaimed staff account (§4.23) is out on every side.
- **Why a function and not a grant on `display_name`:** a column grant would let the sign-in login rename any account. The function can write one name, on one account that waits, with its live code.
- `lfh_auth` keeps its INSERT grant on `password_hash` and `password_changed_at`: the release before this one still writes them at sign-up while a deploy runs or after a rollback. Such a password can no longer become active. The grant can go in a later migration (§12.4).
- Changed: 1.1, 1.2, 3.7, 3.9, 4.1, 4.5, 4.6, 4.7, 6.1, §10. Tests: `db/tests/46_invite_email_password_last.sql`, `47_invite_email_concurrent.sh`, `00_catalog.sql`, `08_case13_logins.sql`, `15_check_invite.sql`, the 0042 down in `30_undo_0007.sh`.

### Draft 3.5 changes (ADR 0027, invite-only parent sign-up, 2026-12-09)
Since 0042 a code works only with the email on record (above); this entry is how 0008 was built.
- New definer function `lfh.check_invite(code_hmac bytea, email text) RETURNS boolean`, migration `0008`, `EXECUTE` for **`lfh_auth` only**. At sign-up the API asks whether the code is live for this email before it makes the account; the function answers only true or false, uses nothing up, counts nothing and writes nothing. It matches **by hash first**: the live invite with this hash, whose guardian has no account and either no recorded `contact_email` or one equal to the typed email; it never looks up other invites by the typed email, so the answer can't reveal whether an email belongs to an invited family (Guardian run 2, High; §3.15, §3.20). Accepted difference from `consume_invite()` step 4, which takes the invite recorded for the verified email first: a person whose email is recorded on invite X who signs up with another unbound live code Y passes the check, then the redemption compares Y with X and answers `invalid`; the parent sees the "not linked yet" screen (ADR 0027 Decision 4). Its first check is the calling login (`session_user = 'lfh_auth'`), because there is no actor yet at sign-up; every other caller gets false (the same pattern as `run_retention()`). `lfh_auth` still has no grant on `link_invite` or `guardian` (`SKILL.md` §4.10). Changed: credential rule (1.1), 1.2 `link_invite`, 4.1, 4.5, 4.7, §10 (migration 8, tests `db/tests/15_check_invite.sql`, undo test).

### Draft 3.4 changes (migrations 0001–0007 as built, and the Guardian's full review of them, 2026-12-06)
Source: `architecture/migrations-0001-0007-review-2026-12-06.md` (13 findings, Chief AI decisions). The migrations
were edited in place (nothing has run in production). Each line names the finding or the deviation.

**Fixes from the review**
- **Finding 1 (Blocker)** From `lfh_app` a seat is INSERTed only as `pending`, `confirmed` or `waitlisted` (LF018), for every role; `attended` / `no_show` are reached only by an UPDATE of a live seat (`pending`, `confirmed`, `attended`, `no_show`; LF018); a therapist can't move a seat out of `cancelled` (LF018). Interim for §16.23: `can_see_client()` ignores a therapist's cancelled seats (3.6, 4.7).
- **Finding 2 (High)** `participant_set_copies` sets the seat's `slot` from the appointment on every INSERT and UPDATE, read under the appointment row lock (`FOR UPDATE`, the capacity check's lock), so no login writes its own slot copy and an insert during a reschedule copies the new slot; an unknown appointment is `23503` (3.1). `lfh_app` UPDATE on `appointment_participant` is column-limited to `status, telepractice_consent_id, override_rules, rule_override_reason, session_number, cancelled_at` (4.6).
- **Finding 3 (High)** A waitlisted seat only in a class booking type, for every login (LF018, `participant_rules`). Found while fixing it: the parent's allowed start status (pending, waitlisted, or confirmed only for an unpaid self-book type while §16.24 allows it) was checked in the invoker `participant_guard`, where the parent's own new appointment is not yet visible, so the booking-type lookup was empty and the check failed open; it now runs in the definer `participant_rules` (3.4).
- **Finding 4 (High)** `run_retention()` skips a past waitlisted seat that has a `booking_override`, `client_step_done` or `payment` row (FKs `RESTRICT`), so one dependent row no longer fails the nightly run (6.1).
- **Finding 5 (Medium)** Column-level UPDATE: `client (given_name, family_name, preferred_name, date_of_birth, status)`, `guardian_client_link (status, confirmed_by_user_id, confirmed_at, revoked_by_user_id, revoked_at, revoke_reason)` (4.6). Guards repeat it: `client_guard` refuses changing `created_by_user_id` / `anonymised_at`, `link_guard` refuses changing `guardian_id`, `client_id`, `requested_by_user_id` (LF018).
- **Finding 6 (Medium)** `infra/bootstrap.sql` turns off statement logging for its own session (`log_statement = 'none'`, `log_min_error_statement = 'panic'`, `log_min_duration_statement = -1`) and uses SCRAM, so a re-run never writes the `ALTER ROLE ... PASSWORD` lines to the server log (3.0).
- **Finding 7 (Medium, Chief AI decision)** Account deletion follows 6.2: `guardian.user_id = NULL`, new column `guardian.account_deleted_at` (1.2) accepted by `guardian_reachable`, pending notices to the login and its guardian record cancelled, `last_signin_at` and `email_verified_at` cleared (6.2). `anonymise_family()` finds payment proofs through the family's seats as well (6.2).
- **Finding 8 (Medium)** CI compares every table and column grant of every login with an expected list, both ways (`db/tests/00b_grants.sql`; 4.6, §10).
- **Finding 9** New tests for each item listed (`db/tests/14_guardian_findings.sql`, `13_retention_erasure.sql`, `25_two_admins_concurrent.sh`, `30_undo_0007.sh`); every test now names one exact error code.
- **Finding 10 (Low)** New invoker trigger `a_guard_meeting_link_scope` (`lfh.meeting_link_scope()`) runs the `meeting_link` policy's test first and answers `42501` like RLS, before the definer `b_meeting_link_check` (3.6).
- **Finding 11 (Low)** `app_user_min_admins` takes a transaction-scoped advisory lock before counting, so two concurrent admin removals are judged one after the other (3.9).
- **Finding 12 (Low)** `therapist_guard`: nobody changes `is_active` on their own therapist row (LF018; §4.19).
- **Finding 13 (Low)** `meeting_link_for_notification()` judges the notice's own seat (`participant_id`, seat `confirmed`), includes `seat_confirmed`, and refuses a cancelled or completed appointment (4.7). The 0007 undo is tested once per run on its own clone. Stale file name in 0002 fixed.
- **ADR 0014 Decision 8 (Chief AI, `SKILL.md` §4.2)** A therapist adds a seat to their own appointment only for a client already on their caseload: new definer helper `lfh.on_actors_caseload(client_id, exclude_seat_id)` (a live, not cancelled, seat in one of the therapist's appointments, or eligibility the therapist granted and hasn't revoked; narrower than `can_see_client()`, which still counts revoked eligibility for visibility, `WAITING §16.23`), with the seat being added excluded so it never counts toward itself. It is checked in three places, each refusing with the RLS `42501`: the `participant_therapist_insert` policy (4.5), the invoker `participant_guard` (first, so no definer trigger answers a probe), and first in the definer `participant_rules` (3.4), where the new row is visible AFTER INSERT. Granted to `lfh_app` (4.7). Tests in `14_guardian_findings.sql`, including the definer layer alone; a hand-run negative control showed that without the exclusion `LF022` leaks there.
- **Sections 4.3–4.7 brought in line with the code (Guardian re-run, 2026-12-06):** 4.3 (helpers, numbered 4.4 in the review) now shows `can_see_client()` ignoring a therapist's cancelled seats and the office branch checking that the client exists, and defines `on_actors_caseload(uuid, uuid)`; 4.5 shows the narrowed `participant_therapist_insert`; 4.6 adds the `client`, `guardian_client_link` and `appointment_participant` UPDATE column grants and `account_deleted_at` in the `guardian` SELECT grant, and counts six tables; 4.7 has the EXECUTE row for `on_actors_caseload`. These sections now match the migrations and `db/tests/00b_grants.sql`.

**Other fix found while testing (reported 2026-12-06)**
- Information leak: `participant_guard` (INSERT) and the new invoker trigger `a_guard_payment_insert` (`lfh.payment_insert_scope()`) run the insert policy's own test first and answer `42501`, so the definer checks after them (capacity LF001, upload limits) never answer a probe of another family's appointment or seat (3.6, 3.11).
- `audit.log_change()`: for an actor whose own login was erased in the same transaction (`delete_own_account()`), the stored role is used, because `actor_role()` returns NULL once the account is `erased` (3.8).
- Deadlock in concurrent same-child bookings (case 7a, 2026-12-07): two clashing inserts into an exclusion constraint could deadlock (`40P01`) instead of giving `23P01`; the same could happen to case 6 (therapist, room). New booking write keys with one lock order (appointment row → therapist key → room key → client keys, ascending): invoker triggers `y_lock_appointment_keys` and `y_lock_participant_keys`, and `appointment_sync` takes its seats' client keys in order first (3.1, 3.2a). New tests 6d and 7c (two reschedules at once); `REPEAT=n bash db/tests/run.sh <prefix>` repeats race tests on one base.
- Guardian review of the deadlock fix (2026-12-07), F1–F3: **F1** a write of two or more seats could take two children's client keys crosswise against a reschedule of another appointment of the same children (a deadlock even without a time overlap). New `lfh.lock_booking_clients(uuid[])` (invoker, `EXECUTE` for `lfh_app`, 4.7) takes client keys in ascending order and is the only place they are taken; the database refuses a client key below one already held and a therapist or room key after a client key (`55000`); the API calls it before any multi-seat write (3.1). **F2** wording: the keys don't cover status UPDATEs of rows that stay live, nor the AFTER rule checks; 3.2a's one retry covers every booking write (3.1, 3.2a). **F3** a seat whose client changes takes the key. New test `26_multi_seat_lock_order.sh`; the seed and the two-seat test set-ups call `lock_booking_clients()` first.

**Accepted deviations (Guardian review, "Deviations from DM 3.3")**
- Tables moved between migrations: `meeting_link` and `client_step_done` in 0005, `telepractice_consent_text` in 0004 (10). The 0005 guards call 0007 helpers, resolved at run time (no app grant exists before 0007).
- `tsrange` over a fixed anchor date instead of the range type `lfh.timerange` for weekly hours (1.5, 3.1).
- `audit.column_policy()` defined once, in 0002, classifying every audited column of 0002–0006; `log_change` ignores an UPDATE that changes only ignored columns and `updated_at`; `link_invite` logs `updated_at` (1.11).
- Extra guards make `created_by_user_id`, `booked_by_user_id` and `updated_by_user_id` equal the actor (3.6).
- A coordinator changing a role, a status or a fee matches 0 rows (no UPDATE policy) instead of raising the guard's LF018; the API treats 0 rows as a refusal (4.5). The two-admin rule raises LF018.
- Office `can_see_client()` checks that the client exists instead of returning true (4.7).
- The office reads the outbox through a column grant without `payload`; audit INSERT grants list their columns, so no login sets `id` or `occurred_at` (4.6).
- `clinic_setting`: SELECT and UPDATE only for `lfh_app`; `updated_by_user_id` nullable (NULL = migration default) and the migration inserts the one row (1.3).
- `kill_sessions_on_change` also fires on `pending` → `active`; `notification_screening_once` allows one screening update per request (3.7).
- `run_retention()` periods are placeholders for build and test only (`WAITING §16.27`, `§16.59`); it must not be scheduled in production until they are approved. Pending clients without links are not purged yet (6.1).
- `payment` and `payment_proof` are inserted as two statements in one transaction, never one CTE statement (a policy helper does not see a row inserted earlier in the same statement) (1.6a).
- dbmate's `schema_migrations` table is in schema `public` (10).

### Draft 2 changes (review applied)
- **Separate database logins** `lfh_worker` (outbox worker, Brevo webhook, nightly jobs) and `lfh_auth` (sign-in, sign-up, codes, sessions, credential changes) replace draft 1's pseudo-roles in `app.role`. `lfh.actor_role()` now knows human roles only and returns NULL for any login other than `lfh_app` (M1; 4.1, 4.2).
- **Every view in `lfh` is `WITH (security_invoker = true)`**, with a CI query that fails on any view without it. No materialized views in `lfh`/`audit` (M2; 4.4).
- **Function catalogue (4.7):** every function pins `SET search_path = pg_catalog, lfh, pg_temp`; every SECURITY DEFINER function the API can call checks the actor first and returns nothing (NULL, false or an empty set) otherwise; `EXECUTE` is revoked from `PUBLIC` by default (`ALTER DEFAULT PRIVILEGES`) and granted function by function; internal functions have no grant. CI checks all three (M3, S1).
- **Column-level grants + guard triggers** on `app_user`, `guardian` and `therapist`: no one can change their own role, status, user link or `is_active`; credential columns are written only by `lfh_auth` (M4; 4.6).
- **Change-log redaction is an allow-list per table** (`audit.column_policy()`): a value is logged only if its column is listed; every other column is stored as `"[redacted]"`; Zoom URLs are stored as host + 12-hex SHA-256 fingerprint (M5, S9; 1.11, 3.8).
- **Zoom links moved to the staff-only table `lfh.meeting_link`** (no parent policy). Parents get a link only from `lfh.join_link()` (VOLATILE, returns NULL on deny, always logs). The worker gets it only from `lfh.meeting_link_for_notification()` (S8, S10, A4; 1.8, 4.8).
- **Overrides are data:** `override_rules` + `rule_override_reason` columns on `appointment` and `appointment_participant` replace the `app.override_rules` setting; `booking_override` is written once per rule (S11, A7; 3.5).
- **Participant and appointment policies tightened:** SELECT / INSERT / UPDATE split; no DELETE on history tables; a parent may add a seat only to an appointment they just created or an open class; no "created by me, no participants yet" read clause (a deferred trigger, `LF024`, rejects a parent's appointment without a participant at commit); parent INSERT guard on `appointment` (S2 to S5; 3.6, 4.5).
- Parents may request links only for children they added (S6). Invite codes: 50+ bits, 72 h, 5 attempts per invite and per account, email must match (S7). Session-kill trigger is SECURITY DEFINER (S12).
- **Notices are enqueued by database triggers** in the same transaction as the change, not by API inserts. Found while applying M1/M3: draft 1 gave parents no INSERT on `notification` but expected the API to insert in the parent's transaction (3.7).
- Smaller: HMAC-SHA-256 for code hashes (N5); `participant_id` in the outbox key (N6); `log_statement = 'ddl'` instead of an event trigger (N7, A5); `free_slots()` capped at 31 days and active therapist/type (N8); `reports` schema and `lfh_readonly` deferred (N4); `infra/bootstrap.sql` (A3); a staff account may wait for its first password (`pending_verification`, no hash); unused override enum values dropped.
- **Section 12 "Review responses"** has one line per finding and answer.

---

## 0. Conventions

| Topic | Rule |
|---|---|
| Schemas | `lfh` = application data. `audit` = change log, access log, auth events (append-only). No `reports` schema in Launch 2 (N4). Nothing in `public` (`CREATE` on `public` revoked from `PUBLIC` at bootstrap). |
| Keys | `id uuid PRIMARY KEY DEFAULT uuidv7()` on every entity table. Audit tables use `bigint GENERATED ALWAYS AS IDENTITY` (internal only, never exposed). |
| Time | Every instant is `timestamptz`. Every booked period is a `tstzrange` with `[)` bounds. Clinic time zone `Asia/Manila` (UTC+8, no DST) is applied only when converting **local wall-clock** values (weekly hours) to instants, and when working out a client's age on the session date. |
| Local times | Therapist weekly hours are `time` (local wall clock) + ISO weekday. They are the only non-instant time values. |
| Status | PostgreSQL enums in schema `lfh` (list in 1.12). Adding a value is `ALTER TYPE ... ADD VALUE` (safe, not reversible: see section 10). |
| Text | `text`, no `varchar(n)`. Length limits are CHECKs where an external limit exists. |
| Emails | Stored lowercased; `CHECK (email = lower(email))`, unique index on `email`. No `citext` extension needed. |
| Deletes | Live tables are not soft-deleted. People are **anonymised** in place (section 6) so history keeps its foreign keys; operational rows (sessions, codes, subscriptions, outbox) are hard-deleted. `lfh_app` has **no DELETE** on history tables (S2). |
| ON DELETE | Every FK states it. Default `RESTRICT`. `CASCADE` only for rows that have no meaning without their parent (sessions, codes, subscriptions, outbox rows, meeting links). |
| Common columns | `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()` (maintained by a `BEFORE UPDATE` trigger) on mutable tables. Not repeated in every table below. |
| Logins | Three API pools, three logins (ADR 0003 amended): `lfh_app` (request handlers for a signed-in, active user), `lfh_worker` (outbox worker, Brevo webhook, nightly jobs, and the fee list for the public request confirmation), `lfh_auth` (sign-in, sign-up, codes, sessions including sign-out and "your sessions", and the signed-in user's own credential changes, found only through the current session hash, §16.11, `SKILL.md` §4.7). Section 4.1. |
| Actor context | Each `lfh_app` transaction starts with `select set_config('app.user_id', $1, true), set_config('app.role', $2, true), set_config('app.request_id', $3, true)` (ADR 0001). `app.role` carries a **human** role only (`parent`, `therapist`, `coordinator`, `admin`) and is cross-checked against `app_user` (`LF902`). `lfh_worker` and `lfh_auth` set no actor. There are no other `app.*` settings (overrides are columns, 3.5). |
| Functions | Every function: `SET search_path = pg_catalog, lfh, pg_temp` (`pg_temp` last) and schema-qualified table names. `EXECUTE` is revoked from `PUBLIC` by default and granted function by function (4.7). SECURITY DEFINER functions are owned by `lfh_owner`; those the API can call check the actor first and return nothing otherwise. |
| Views | Every view in `lfh` is `WITH (security_invoker = true)` (4.4). |
| Error codes | Business-rule triggers raise custom SQLSTATEs `LF0xx` so the API can map them to RFC 9457 `code`s (list in 3.10). Exclusion violations are the standard `23P01`. |

---

## 1. Tables by area

39 tables (36 in `lfh`, 3 in `audit`) + 2 views in `lfh`, all views `security_invoker` (no `reports` views in Launch 2, N4). Type shorthand: `uuid7` = `uuid NOT NULL DEFAULT uuidv7()`; "null" column = NULL allowed, with the meaning stated.

### 1.1 Accounts and auth (ADR 0002)

**Credential rule (M1, M4, §16.11):** password hashes, sign-in code hashes, recovery code hashes and TOTP secrets are read and written **only through the `lfh_auth` login**, also for a signed-in user (password change, email change, TOTP enrolment, recovery codes). `lfh_app` has no column grant on them. A user whose status is not `active` (for example `pending_verification`) never gets an `lfh_app` transaction; until then the API uses `lfh_auth` only. The exceptions are SECURITY DEFINER functions only, never a grant to `lfh_app` (`SKILL.md` §3.19): `lfh.consume_invite()` reads invite code hashes, `lfh.admin_reset_mfa()` clears another staff member's TOTP rows and, in the same transaction, their sessions and recovery codes (4.7, §3.16, G1), and `lfh.create_invite()` writes a new invite's hash (F9; named in §3.19 since ADR 0014 Decision 6). One more, granted to **`lfh_auth` only**: `lfh.check_invite()` compares an invite code hash at sign-up, before any account exists, and answers only true or false (ADR 0027, migration 0008, 4.7).

**Signed-in credential changes on `lfh_auth` (§16.11, R2 accepted).** The auth module finds the user **only through the current session hash** from the cookie, never through a user ID in the request body, path or query. Every such statement has this shape (one statement, so there is no window between lookup and write):

```sql
-- $1 = SHA-256 of the session cookie, $2 = new Argon2id hash (the current password was checked first,
-- under the re-check rule below: account row locked, no cool-down, a wrong password logged recheck_failed)
UPDATE lfh.app_user u
SET password_hash = $2, password_changed_at = now()
FROM lfh.user_session s
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()      -- live gate
  AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)            -- second-factor gate (H1, §3.13)
  AND u.id = s.user_id
  AND u.status = 'active'
  AND lfh.auth_cooldown_until(u.id) IS NULL;                           -- re-check rule (ADR 0015, below)
```

Signed-out flows (verify, reset, set-password) find the user through a live `auth_code` row matched by HMAC, never by an ID from the request. Code review and an API test (a body `user_id` is ignored) check it; the database can't tell a request ID from a session ID, so this part is an app rule.

**The two gates (H1, ADR 0014 Decision 6, `SKILL.md` §3.13).** Every self-service statement on `lfh_auth` names the two conditions in its own `WHERE`, against the session row `s` found by `s.id_hash = $1` and its user `u`:
- **Live gate:** `s.idle_expires_at > now() AND s.absolute_expires_at > now()`.
- **Second-factor gate:** `(u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)`. A staff session that hasn't passed its second factor may only enrol a first TOTP, pass the second factor, and sign out of the current device. Everything else matches 0 rows, so a stolen password alone (staff session before TOTP) can't make recovery codes, see or end other sessions, or change the password or email. Parent sessions never have `mfa_verified_at` set (policy `session_auth_update`, 4.5), so the gate names the parent role instead.

| `lfh_auth` statement (keyed by `$1` = current session hash) | Live gate | Second-factor gate (staff) | Other conditions |
|---|---|---|---|
| Sign-in: delete the browser's previous session by its old cookie hash, then insert the new session (M3, below) | n/a (old session: any state) | n/a | account row locked and **no cool-down** (`auth_cooldown_until()` NULL, read before the password is checked, ADR 0015); only after the password matched; new session starts with `mfa_verified_at` NULL (no INSERT grant on it, 4.6); the policy `session_auth_insert` refuses a new session during a cool-down (4.5) |
| Look up and extend the session on each request (`last_seen_at`, `idle_expires_at`) | yes | no (the API then refuses everything but the exceptions below for an unverified staff session, app rule) | never past `absolute_expires_at` |
| Pass the second factor at sign-in (TOTP or one recovery code): sets `mfa_verified_at = now()` | yes | **exception**: this sets it | account row locked and **no cool-down**, checked before the code and again in the statement (below; trigger `session_verify_cooldown_guard`, ADR 0015, §3.18); `staff_mfa` row exists (also policy `session_auth_update`); TOTP step newer than `last_used_step`, or an unused recovery code (`used_at` set in the same transaction); a wrong code is logged `mfa_failed` |
| First TOTP enrolment, which also sets `mfa_verified_at` on the enrolling session (below) | yes | **exception** | `role <> 'parent'`; no `staff_mfa` row yet; session created after `mfa_reset_at`; **no cool-down** (step 1, and `session_verify_cooldown_guard` on step 3); current password re-checked under the re-check rule (below), **unless** the session was started by a password sign-in less than 5 minutes earlier (`s.created_at > now() - interval '5 minutes'`, checked in the enrolment statement, ADR 0044 Decision 2); first code from the new secret verified by the app (a wrong one is not counted); step 3 only if step 2 inserted 1 row |
| Sign out (this device) | no (deleting an expired row is harmless) | **exception** | — |
| Sign out everywhere (L2) | yes | yes | — |
| "Your sessions" list; revoke one other device | yes | yes | revoke matches only the same user's `public_id` |
| Password change | yes | yes | current password re-checked by the app, under the re-check rule (cool-down, below) |
| Email change request (insert `change_email` code and `change_email_code` row, 3.7) | yes | yes | as before (F6); current password re-checked under the re-check rule (below, `SKILL.md` §3.17) |
| Email change confirm (code matched by HMAC, `app_user.email` changes, `change_email_notice` row) | yes | yes | the code's `user_id` equals the session's user |
| New recovery codes (below) | yes | yes | enrolled `staff_mfa` row; session created after `mfa_reset_at`; current password re-checked under the re-check rule (below); the delete step queues one `recovery_codes_notice` row and writes one `recovery_codes_replaced` auth event when it deleted an old set, never at first enrolment (ADR 0045) |
| Count of unused recovery codes for Sign-in settings (below) | yes | yes | read only: `role <> 'parent'`, enrolled `staff_mfa` row; returns numbers only, and no row when a gate fails; no lock, no cool-down check (it checks nothing secret, ADR 0045 Decision 2) |

The rows without the second-factor gate are the two user actions ADR 0014 Decision 6 allows (first enrolment and this-device sign-out), the second-factor step itself (it is what ends the unverified state, so it can't require it), and the two that aren't user actions (creating the session at sign-in, and the per-request lookup the API needs before it can refuse anything). A CI check reads every SQL text in the auth module that contains `id_hash = $1` and fails if one lacks `mfa_verified_at IS NOT NULL` unless it is tagged in the source as one of those five rows; §10 tests each gated row with an unverified staff session.

**The per-account cool-down (ADR 0015 Decision 2, `SKILL.md` §3.18, ADR 0002 Rate limiting as amended).** Failed sign-ins (`signin_failed`), wrong current passwords in a signed-in re-check (`recheck_failed`, ADR 0015 Decision 2, Chief AI) and wrong second-factor codes (`mfa_failed`: a wrong TOTP code, a TOTP time-step not newer than `last_used_step`, or a recovery code that matches no unused code of the user, at the sign-in second-factor step or at a staff password reset, below) count **together**: 5 failures within 15 minutes start a 15-minute cool-down for the account. A wrong recovery code is logged as `mfa_failed`, the same kind as a wrong TOTP code; `recovery_code_used` is written only when a recovery code is accepted. A wrong first code from a **new** secret during TOTP enrolment does not count (ADR 0015 Decision 2, Chief AI clarification). The count is read from `audit.auth_event` (no counter table). One definition, used by the auth module and by the database:

```sql
-- Internal helper, SECURITY INVOKER (lfh_auth already reads audit.auth_event), EXECUTE for lfh_auth only (4.7).
-- Returns when the account's cool-down ends, or NULL when there is none. A cool-down exists when some failure
-- in the last 15 minutes was at least the 5th failure within the 15 minutes up to it; it ends 15 minutes after
-- that failure. The values are SKILL.md §3.18's (a rule-book value, not clinic data); changing §3.18 means a
-- new migration that replaces this function, and the API reads the end time from here, so there is one copy.
CREATE FUNCTION lfh.auth_cooldown_until(p_user uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT max(f.occurred_at) + interval '15 minutes'
  FROM audit.auth_event f
  WHERE f.user_id = p_user
    AND f.kind IN ('signin_failed', 'mfa_failed', 'recheck_failed')     -- never cooldown_refused
    AND f.occurred_at > now() - interval '15 minutes'
    AND (SELECT count(*) FROM audit.auth_event e
         WHERE e.user_id = p_user
           AND e.kind IN ('signin_failed', 'mfa_failed', 'recheck_failed')
           AND e.occurred_at >  f.occurred_at - interval '15 minutes'
           AND e.occurred_at <= f.occurred_at) >= 5
$$;
```

Served by the index `(user_id, kind, occurred_at)` on `audit.auth_event` (7). An attempt refused because of the cool-down checks no password or code (one exception: the emailed code of a password reset or first password is checked first, below, ADR 0067) and writes **no** failure row: it writes one `cooldown_refused` row (`user_id`, `actor_user_id` where known, `request_id`; no IP, no password, no code; ADR 0015 Decision 2, Chief AI), a kind `auth_cooldown_until()` leaves out, so guessing during the cool-down can't stretch it, and the 5 failures that started it are all older than 15 minutes when it ends (the next failure starts a fresh count). When a failure makes `auth_cooldown_until()` non-NULL, the auth module also writes one `lockout_started` row in the same transaction, for the office's view; the check itself never reads `lockout_started` or `cooldown_refused`. The `cooldown_refused` rows are bounded by the per-IP limit (20 attempts per 15 minutes, API) and purged with the other auth events (6.1).

**Every attempt locks the account row first.** Without it, 100 guesses sent at the same moment would each read "4 failures" and all be checked. Sign-in (when the email matches an account), the second-factor step, recovery-code use, the staff password reset (below) and every signed-in password re-check (below) start with `SELECT ... FOR UPDATE OF u` on the `app_user` row (the same lock `admin_reset_mfa()` and enrolment take), and read `auth_cooldown_until()` in a **separate, later statement**: under READ COMMITTED each statement takes a new snapshot, so it sees the failure rows of the attempt that held the lock before it (a function call inside the locking statement would use that statement's older snapshot and miss them). The transactions are short; at sign-in the lock is held for one Argon2id verify.

**Short lock wait (ADR 0015 Decision 2, Chief AI).** Each of these transactions starts with `SET LOCAL lock_timeout = '2s'`. If the account row stays locked longer (a burst of attempts on one account, each holding the lock for an Argon2id verify), PostgreSQL raises `55P03` (`lock_not_available`): the auth module rolls back and answers exactly like a cool-down ("too many attempts, try again later", `LF040` wording); a deadlock (`40P01`) gets the same answer (one lock order for `auth_code` writers, below). The rolled-back transaction writes **no** failure row and no `cooldown_refused` row, nothing is checked, and the auth pool (2 connections, 4.1) is not tied up by a queue of waiters. The value is an app setting next to the per-IP limit, not a rule value. **The exception: four signed-out requests whose answer must not show who has an account (`SKILL.md` §3.15).** On `55P03` or `40P01` each rolls back and writes nothing in the same way, but never gives the cool-down answer, because only an email that has an account can meet a locked row. Forgot-password and "send the verification code again" answer "accepted", like every other case of that request (ADR 0035 Decision 2). Password reset (a first password included) and the email verification check answer "code invalid or expired", like an email with no account (ADR 0067 Decision 4); the code keeps its tries, so it works when sent again.

**Signed-in password re-checks (ADR 0015 Decision 2, Chief AI clarification; `SKILL.md` §3.18).** TOTP enrolment, password change, new recovery codes and the email change request each re-check the current password. One exception (ADR 0044 Decision 2, `SKILL.md` §3.13): first TOTP enrolment skips steps 3 and 4 when the session was started less than 5 minutes earlier (`s.created_at > now() - interval '5 minutes'`; `lfh_auth` can't set `created_at`, L3); steps 1, 2 and 5 still run, and enrolment step 2 repeats the condition (below). The other re-checks always ask. Today a `user_session` row is created in only two ways: a password sign-in, and the new session issued after a signed-in password change (`SKILL.md` §3.10). A role or status change deletes the user's sessions (`SKILL.md` §3.11, S12); the new session ID that §3.10 asks for comes from their next sign-in, so no session is issued without a password. Both check the current password first, so a session younger than 5 minutes always followed a password check. Any future way of creating a session would widen this skip, so it must be reviewed against `SKILL.md` §3.13 (ADR 0044) before it ships. A wrong one is a failed password like at sign-in: it is logged as **`recheck_failed`** (own kind, so the office view can tell it from a failed sign-in; ADR 0015 Decision 2, Chief AI) and counts toward the cool-down. Each re-check is one `lfh_auth` transaction with this order:
1. `SET LOCAL lock_timeout = '2s'`, then lock the account row through the current session hash (timeout: answered like a cool-down, nothing written), with the statement's own gates (`SELECT u.id ... WHERE s.id_hash = $1 AND <live gate> AND <second-factor gate, except for enrolment> ... FOR UPDATE OF u`).
2. Read `lfh.auth_cooldown_until(:user)` in a separate statement. Not NULL: write one `cooldown_refused` row, commit and stop. The password is **not** checked, nothing else is written, the API answers "too many attempts, try again later" (`LF040` wording).
3. Read `password_hash` and verify the password (Argon2id) in the auth module.
4. Wrong: `INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id) VALUES (:user, 'recheck_failed', :user, $n)`, then read `auth_cooldown_until()` again and add one `lockout_started` row if it is now set; commit (the row must stay), and change nothing else.
5. Right: run the change statement of 1.1, which repeats `AND lfh.auth_cooldown_until(u.id) IS NULL` in its `WHERE` (password change `UPDATE`, email change `auth_code` insert, enrolment step 2, recovery codes insert), so a statement sent without steps 1–4 still does nothing during a cool-down.

The unverified staff session doing the enrolment re-check is covered too: it can guess the password at most 5 times per 15 minutes per account, then gets nothing until the cool-down ends. The policies `staff_mfa_auth_insert` and `recovery_code_auth_insert` also require `lfh.auth_cooldown_until(user_id) IS NULL` (4.5).

**Second factor at sign-in (TOTP or one recovery code).** One `lfh_auth` transaction. `$1` = SHA-256 of the session cookie; `:user` is the ID returned by step 1 in this transaction (from the session row, never from the request).

```sql
-- 1. Lock the account row of the session's user (live session, active staff user with an enrolled TOTP).
SELECT u.id FROM lfh.user_session s
JOIN lfh.app_user  u ON u.id = s.user_id
JOIN lfh.staff_mfa m ON m.user_id = u.id
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND u.status = 'active' AND u.role <> 'parent'
FOR UPDATE OF u;                         -- no row: stop (answered as for a signed-out session)
-- 2. Read the cool-down (separate statement, see above). Not NULL: write one 'cooldown_refused' row, commit and
--    stop. The code is not checked, nothing else is written, and the API answers "too many attempts, try again
--    later" (same answer for a right or wrong code). Step 1 runs after SET LOCAL lock_timeout = '2s'; a timeout
--    gets the same answer and writes nothing.
SELECT lfh.auth_cooldown_until(:user);
-- 3. The auth module checks the code: TOTP (decrypt totp_secret_enc, verify, time-step > last_used_step), or a
--    recovery code (HMAC with RECOVERY_HMAC_KEY, matched against the user's unused rows).
-- 4a. Wrong code: log it, then check whether this failure started a cool-down; commit (the row must stay).
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id) VALUES (:user, 'mfa_failed', :user, $2);
SELECT lfh.auth_cooldown_until(:user);  -- not NULL now: INSERT one 'lockout_started' row too
-- 4b. Right code: spend it (1 row, else treat as wrong), then verify the session. The cool-down condition is
--     repeated in the statement, and the trigger session_verify_cooldown_guard (below) backstops any other UPDATE.
UPDATE lfh.staff_mfa SET last_used_step = $3
WHERE user_id = :user AND (last_used_step IS NULL OR last_used_step < $3);           -- TOTP
UPDATE lfh.mfa_recovery_code SET used_at = now()
WHERE id = $4 AND user_id = :user AND used_at IS NULL;                                -- or recovery code,
                                                                                      -- then 'recovery_code_used'
UPDATE lfh.user_session s SET mfa_verified_at = now()
FROM lfh.app_user u
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()                     -- live gate
  AND u.id = s.user_id AND u.status = 'active' AND u.role <> 'parent'
  AND lfh.auth_cooldown_until(u.id) IS NULL;                                           -- cool-down (ADR 0015)
```

**Staff password reset: the TOTP step (`SKILL.md` §3.16, §3.18; ADR 0015 Decision 2; fifth re-run M1).** A staff password reset needs the emailed `reset_password` code **and** the staff member's TOTP code (or one unused recovery code). That second-factor check is under the same cool-down rule as the sign-in step. The emailed code is checked **before** the cool-down is read (ADR 0067): only the right code learns of a cool-down, and a wrong one gets the same answer as an email with no account. Signed out, so the user is found through the code, never through an ID in the request. One `lfh_auth` transaction; the request carries the account email, the 6-digit email code, the TOTP or recovery code and the new password (Argon2id-hashed by the API).

```sql
-- 0. SET LOCAL lock_timeout = '2s';   -- timeout (55P03) or deadlock (40P01): roll back, write nothing, answer
--                                       "code invalid or expired" (sixth re-run L1, ADR 0067 Decision 4)
-- 1. Lock the user row first (the one lock order of every auth_code writer, below), then the live code row.
SELECT u.id, u.role FROM lfh.app_user u
WHERE u.email = lower($1) AND u.status = 'active'
FOR UPDATE OF u;                         -- no row: the usual "code invalid or expired" answer
SELECT c.id, c.code_hash, c.attempts FROM lfh.auth_code c
WHERE c.user_id = :user
  AND c.purpose = 'reset_password' AND c.consumed_at IS NULL
  AND c.expires_at > now() AND c.attempts < 5
FOR UPDATE OF c;                         -- no row: the same answer
-- 2. Email code: HMAC($2, CODE_HMAC_KEY) compared with c.code_hash. Wrong: attempts + 1 and 'code_failed', also
--    during a cool-down (email codes keep their own limit and never start or stretch one); commit; stop, with
--    the same answer as in step 1.
-- 3. Right code: the cool-down (separate statement, as above). Not NULL → one 'cooldown_refused' row, commit,
--    stop, "too many attempts, try again later". The TOTP / recovery code is not checked, and the email code is
--    not used up and loses no try, so it works after the cool-down if it has not expired.
SELECT lfh.auth_cooldown_until(:user);
-- 4. Staff only (role <> 'parent'): the auth module checks the TOTP code (step > last_used_step) or a recovery
--    code, as in the sign-in step.
-- 4a. Wrong TOTP or recovery code: it is a failed try of this reset code too (Chief AI's choice, fifth re-run),
--     and a cool-down failure.
UPDATE lfh.auth_code SET attempts = attempts + 1 WHERE id = :code_id;
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id) VALUES (:user, 'mfa_failed', NULL, $n);
SELECT lfh.auth_cooldown_until(:user);   -- not NULL now: INSERT one 'lockout_started' row too; commit, stop
-- 4b. Right code: spend it exactly as at sign-in (1 row, else treat as wrong).
UPDATE lfh.staff_mfa SET last_used_step = $3
WHERE user_id = :user AND (last_used_step IS NULL OR last_used_step < $3)
  AND lfh.auth_cooldown_until(:user) IS NULL;                                         -- TOTP
UPDATE lfh.mfa_recovery_code SET used_at = now()
WHERE id = $4 AND user_id = :user AND used_at IS NULL
  AND lfh.auth_cooldown_until(:user) IS NULL;                                         -- or recovery code,
                                                                                      -- then 'recovery_code_used'
-- 5. Set the password and consume the code, repeating every condition the database can see, including the
--    cool-down; the TOTP check itself is the app's (step 4).
UPDATE lfh.app_user u SET password_hash = $5, password_changed_at = now()
FROM lfh.auth_code c
WHERE c.id = :code_id AND c.user_id = u.id
  AND c.purpose = 'reset_password' AND c.consumed_at IS NULL AND c.expires_at > now() AND c.attempts < 5
  AND u.status = 'active'
  AND lfh.auth_cooldown_until(u.id) IS NULL;
UPDATE lfh.auth_code SET consumed_at = now() WHERE id = :code_id;  -- then 'password_reset'; kill_sessions_on_change
                                                                   -- ends every session of the user (1.1 (a))
```

`actor_user_id` is NULL here (signed out). Because a wrong TOTP code also uses one of the email code's 5 tries, one emailed code allows at most 5 second-factor guesses, and the account at most 5 failures per 15 minutes across sign-in, re-checks, the sign-in second factor and resets. Parents' resets have no step 4 and are limited by the email code's 5 tries, as before. **The first password of an unclaimed staff account** (a `set_password` code, sent through the same request, ADR 0035) follows the same order: lock the account row, check the code, then read the cool-down (ADR 0067 Decision 3); there is no step 4, because no authenticator is set up yet.

**One lock order for every `auth_code` writer (sixth re-run L1).** Every `lfh_auth` transaction that writes `lfh.auth_code` takes `SELECT ... FOR UPDATE OF u` on the user's `app_user` row **first**, before it reads, updates or inserts any `auth_code` row: sending a code (verify, reset, set-password, email change; consuming the old live code and inserting the new one), checking a code (verify, set-password, email change confirm, and the reset above), and counting attempts. Without it, a reset (user row, then code row) and a send (old code row first, then the new row's foreign key taking `FOR KEY SHARE` on the user row) take the two locks in opposite orders and can deadlock (`40P01`) before the 2-second `lock_timeout` fires. With one order they queue instead. It also makes the "5 sends per hour per account" count (`created_at`) race-proof: two sends at once are counted one after the other. These transactions also start with `SET LOCAL lock_timeout = '2s'`. The auth module answers `40P01` exactly like `55P03`: roll back, nothing written, no retry, and "too many attempts, try again later" (`LF040` wording) except on the four signed-out requests named under "Short lock wait" above. The user is still found as before (email for signed-out sends and checks, the current session hash for the email change, the admin's new account for `set_password`), never through an ID in the request.

**Database backstops.**
- `session_verify_cooldown_guard`: internal `BEFORE UPDATE OF mfa_verified_at` trigger on `lfh.user_session`, `WHEN (OLD.mfa_verified_at IS NULL AND NEW.mfa_verified_at IS NOT NULL)`, SECURITY INVOKER (the only login that updates sessions is `lfh_auth`, which may execute `auth_cooldown_until()`), path pinned, no grant. If `auth_cooldown_until(NEW.user_id)` is not NULL it raises `LF040` (3.10). It covers the second-factor step, enrolment step 3 and any hand-written `UPDATE`. It is a trigger and not part of `session_auth_update` because a policy can't compare the old and new row: a `WITH CHECK` on "verified and in cool-down" would also refuse the per-request extend of a session that was verified **before** the cool-down began, so someone guessing on an account would sign its owner out. An already verified session keeps working during a cool-down (the cool-down limits guessing; ending sessions is `admin_reset_mfa()` or a password change).
- Policy `session_auth_insert` (4.5): `WITH CHECK (lfh.auth_cooldown_until(user_id) IS NULL)`, so no session is created for an account in cool-down, even by a statement that skipped the app's check.
- Email codes (`code_failed`, at most 5 attempts per code in `auth_code.attempts`; a wrong TOTP or recovery code at a staff reset also uses one, above) and invite codes (`invite_failed`, 1.2) keep their own limits and don't count toward this cool-down (§3.18 names failed sign-ins, wrong second-factor codes and wrong re-check passwords). The per-IP limit (20 attempts per 15 minutes) stays in the API (Caddy logs IPs, the database doesn't, ADR 0003).

**TOTP enrolment (G1, §3.16).** Conditions, all required:
- **App:** the auth module re-checks the current password (an `lfh_auth` read of `password_hash`, Argon2id verify) in the enrolment request itself, under the re-check rule (account row locked, refused during a cool-down, a wrong password logged `recheck_failed`, ADR 0015), and verifies one code from the new secret. **Exception (ADR 0044 Decision 2):** the password is not asked when the session was started by a password sign-in less than 5 minutes earlier (`s.created_at > now() - interval '5 minutes'`); the 5 minutes are fixed, not a setting. The cool-down still applies. A stolen session cookie alone can't enrol, except within those 5 minutes of the sign-in that created it.
- **Database:** the session that enrols was created **after** the user's last admin MFA reset. `admin_reset_mfa()` deletes every session of the user anyway (4.7), so a session left on a lost phone no longer exists; the check below is the backstop that keeps holding if a future change forgets that delete. `created_at` can't be chosen by `lfh_auth` (no INSERT or UPDATE grant on it, L3, 4.6), so the backstop can't be faked.
- **Enrolment verifies the session that enrols (H1):** step 3 sets `mfa_verified_at = now()` on that session only, in the same transaction. The person has just shown the password and a code from the new secret, so asking for a second code at once would add nothing. Their other sessions (if any) stay unverified.

```sql
-- One lfh_auth transaction. $1 = SHA-256 of the session cookie, $2 = TOTP secret encrypted by the API
-- The current password is re-checked under the re-check rule (after steps 1 and 1b, before step 2; a wrong one
-- is logged recheck_failed and the transaction commits with nothing else changed), unless step 1 reports the
-- session as fresh (started by a password sign-in less than 5 minutes ago, ADR 0044 Decision 2); and a first
-- code from the new secret is verified by the app before step 2 (a wrong first code is not counted).
-- $3 = true only when the password was re-checked in this transaction; step 2 accepts false only on a fresh session.
-- 1. Lock the user row. admin_reset_mfa() locks the same row, so a reset and an enrolment run one after
--    the other; under READ COMMITTED the WHERE is re-checked against the reset's new mfa_reset_at, so a
--    session older than a reset that just committed matches nothing.
SELECT u.id,
       s.created_at > now() - interval '5 minutes' AS fresh   -- ADR 0044 Decision 2: false → the password is asked
FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND u.status = 'active' AND u.role <> 'parent'
  AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
FOR UPDATE OF u;                       -- no row: stop (the API answers as for a signed-out session)
-- 1b. Cool-down (ADR 0015, separate statement as in the second-factor step above): not NULL → one
--     'cooldown_refused' row, commit, stop. SELECT lfh.auth_cooldown_until(<user from step 1>);
--     (Step 1 runs after SET LOCAL lock_timeout = '2s'; a timeout is answered like a cool-down, nothing written.)
-- 2. Enrol, with the same conditions again (one source: the session hash, never a request user ID).
--    No second-factor gate here: this is the first factor-two step (exception, ADR 0014 Decision 6).
INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
SELECT s.user_id, $2, now()
FROM lfh.user_session s
JOIN lfh.app_user u ON u.id = s.user_id
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND u.status = 'active' AND u.role <> 'parent'
  AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
  AND lfh.auth_cooldown_until(u.id) IS NULL                          -- re-check rule (ADR 0015)
  AND ($3 OR s.created_at > now() - interval '5 minutes')           -- no re-check only on a fresh session (ADR 0044)
ON CONFLICT (user_id) DO NOTHING;      -- an enrolled user can't overwrite their TOTP here; only after a reset
-- 3. Only if step 2 reported exactly 1 row inserted (else roll back; draft 3.3): mark this session verified.
--    The m.enrolled_at = now() match alone would also find a row that another enrolment of the same user
--    committed with the same now() value (same microsecond); the row count from step 2 closes that.
--    A separate statement, so the staff_mfa row from step 2 is visible to the policy session_auth_update
--    (4.5); the trigger session_verify_cooldown_guard refuses it during a cool-down (LF040).
UPDATE lfh.user_session s SET mfa_verified_at = now()
FROM lfh.staff_mfa m
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND m.user_id = s.user_id AND m.enrolled_at = now();
-- 4. The first 10 recovery codes (§3.13): the "new recovery codes" statements below, now passing both gates.
--    Also only after step 2 inserted 1 row.
```

A wrong first code from the **new** secret at enrolment is not a guess against an existing second factor (whoever enrols holds the new secret), so it is not logged as `mfa_failed`; the person scans again. Enrolment is still refused during a cool-down (step 1b and the trigger).

The `lfh_auth` INSERT policy on `staff_mfa` repeats the session condition (`staff_mfa_auth_insert`, 4.5), so even a hand-written `INSERT ... VALUES` on the auth pool can't enrol a user who has no live session created after the last reset.

**New recovery codes (H1, §3.13).** Both gates, plus an enrolled TOTP, a session created after the last reset and the current password (re-checked by the app in the same request). One transaction; the old set is replaced:

```sql
-- $1 = SHA-256 of the session cookie, $2 = bytea[] of 10 HMAC-SHA-256 hashes (RECOVERY_HMAC_KEY).
-- Steps 1 and 2 use the same WHERE as step 3; if step 3 inserts 0 rows the API rolls back.
-- 1. Lock the user row (same lock as admin_reset_mfa(), as in enrolment).
-- 2. Delete the old set and, in the same statement, queue the notice and write the auth event for a
--    replaced set (ADR 0045). $2 here = the API request ID (text).
WITH old AS (
  DELETE FROM lfh.mfa_recovery_code c
  USING lfh.user_session s, lfh.app_user u, lfh.staff_mfa m
  WHERE s.id_hash = $1 AND c.user_id = s.user_id AND u.id = s.user_id AND m.user_id = s.user_id
    AND <the other conditions of step 3>
  RETURNING c.user_id
), who AS (
  SELECT DISTINCT user_id FROM old     -- one row for a replacement, none at first enrolment
), notice AS (
  INSERT INTO lfh.notification (kind, channel, recipient_user_id, status)
  SELECT 'recovery_codes_notice'::lfh.notification_kind, 'email'::lfh.notification_channel,
         user_id, 'pending'::lfh.notification_status
  FROM who
  ON CONFLICT DO NOTHING               -- one per account per transaction (notification_recovery_once, 3.7).
                                       -- No conflict target: with one, PostgreSQL 18 needs SELECT on the table
                                       -- (CREATE POLICY docs), which lfh_auth has not and must not get.
                                       -- No RETURNING either (it would need SELECT); a data-modifying WITH
                                       -- part runs once whether or not it is referenced.
)
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)   -- lfh_auth's column grant (4.6)
SELECT user_id, 'recovery_codes_replaced'::audit.auth_event_kind, user_id, $2
FROM who;
-- 3. Insert the new set.
INSERT INTO lfh.mfa_recovery_code (user_id, code_hash)
SELECT s.user_id, h
FROM lfh.user_session s
JOIN lfh.app_user  u ON u.id = s.user_id
JOIN lfh.staff_mfa m ON m.user_id = s.user_id                         -- an enrolled TOTP
CROSS JOIN unnest($2::bytea[]) AS h
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()      -- live gate
  AND s.mfa_verified_at IS NOT NULL                                   -- second-factor gate (staff only here)
  AND u.status = 'active' AND u.role <> 'parent'
  AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
  AND lfh.auth_cooldown_until(u.id) IS NULL;                          -- re-check rule (ADR 0015)
```

The policy `recovery_code_auth_insert` (4.5) repeats these conditions for any live, verified session of the same user, so a hand-written `INSERT ... VALUES` can't add codes for a user who has no enrolled TOTP or no verified session.

**The notice for a replaced set (ADR 0045 Decision 1, `SKILL.md` §3.13, §8.2).** Step 2 queues one `recovery_codes_notice` outbox row exactly when it deleted at least one old code row, in the same transaction as the new set:
- **Replacement or first set, told apart by the database.** Enrolment step 4 runs these same statements. A user who is enrolling has no code rows: there is no `staff_mfa` row before step 2 of enrolment, codes are inserted only in the transaction that has one, and `admin_reset_mfa()` deletes the codes together with the `staff_mfa` row (4.7). An enrolled user always has rows: used codes keep their row (`used_at` set), and nothing deletes code rows except step 2, `admin_reset_mfa()` and the account's own deletion (`run_retention()` does not touch them, 6.1). So "step 2 deleted something" means "an old set existed". The API sends no flag that could be set wrongly; the notice comes from the `RETURNING` rows of the delete.
- **A refused or failed attempt queues nothing.** A wrong password commits only `recheck_failed` (re-check rule step 4), a cool-down only `cooldown_refused` (step 2 of that rule); step 2 here is never sent. Sent anyway, it deletes nothing (the cool-down condition and both gates are in its `WHERE`), so it queues nothing. If step 3 inserts 0 rows, the API rolls back and the notice goes with it.
- **The row:** `channel = 'email'`, `recipient_user_id` = the account (from the session, never the request), `payload` NULL (CHECK `notification_recovery_notice`, 1.9; it holds no code, number of codes, IP address or device: the worker reads `app_user.email` at send time and has no grant on `mfa_recovery_code` or `user_session`, 4.6, so a template can't add either; permission case 14). `created_at` and `not_before` are the database's `now()`, the time of the new set, which the email shows. The subject and preview line are generic (§8.9); the body is W37, `NEEDS CLINIC APPROVAL` until the clinic approves it (ADR 0045 Decision 5).
- **The auth event (ADR 0045, Chief AI):** the same statement writes one `audit.auth_event` row of kind `recovery_codes_replaced` from the same deleted rows, so it exists exactly when the notice does: one per replacement, none at first enrolment (enrolment has its own `mfa_enrolled`), none on a refused or failed attempt. Columns: `user_id` and `actor_user_id` = the account, `request_id`; `occurred_at` is the database's `now()` (no INSERT grant on it). `audit.auth_event` has no IP column at all, and nothing in the row is a code or a count (`SKILL.md` §10.6, permission case 14). It is not one of the kinds `auth_cooldown_until()` counts. `lfh_auth` already has INSERT on these columns (4.6); no new grant.
- **Rights:** the column grant `lfh_auth` already has on `lfh.notification` covers the row (4.6); `notification_auth_insert` gets a branch for this kind that repeats the conditions of `recovery_code_auth_insert` for the recipient (4.5).
- **Backstop at commit:** two deferred constraint triggers call the internal definer function `lfh.recovery_codes_notice_guard()` (4.7). `AFTER DELETE ON lfh.mfa_recovery_code`: when `session_user = 'lfh_auth'`, a `recovery_codes_notice` row for `OLD.user_id` with `created_at = now()` (this transaction) **and** a `recovery_codes_replaced` auth event for it with `occurred_at = now()` must exist at commit, else `23514`. `AFTER INSERT ON lfh.notification ... WHEN (NEW.kind = 'recovery_codes_notice')`: a `mfa_recovery_code` row of `NEW.recipient_user_id` with `created_at = now()` must exist at commit, else `23514`. So a future `lfh_auth` statement can't replace codes without the notice and the auth event, nor queue a notice without a new set. `session_user`, not `current_user`, as in `notification_failed_ref_guard` (1.9): `admin_reset_mfa()` and `delete_own_account()` run with `session_user = 'lfh_app'` and are not asked for a notice. `now()` is the transaction's start time in both rows, so "this transaction" is exact. Definer because `lfh_auth` has no SELECT on `lfh.notification` (section 3's rule for integrity triggers that read other rows); it reads `audit.auth_event` as owner for the same reason.
- **A repeat makes another set and another notice.** The screen sends no idempotency key (spec §3b: a retry after a lost answer makes a new set, which she then sees). Each replacement is its own event, so each gets its notice; two inside one transaction can't happen, and the unique key would keep one.

**Count of unused recovery codes (ADR 0045 Decision 2, `SKILL.md` §3.13).** Sign-in settings shows "7 of 10 recovery codes left". One `lfh_auth` read keyed by the current session hash, under both gates (credential rule: `lfh_app` has no grant on `mfa_recovery_code`, and a count is no reason to give it one):

```sql
-- $1 = SHA-256 of the session cookie. Returns one row of numbers, or no row (the API then answers as for a
-- signed-out or unverified session). Never a hash, an id or a used_at time.
SELECT count(c.id) FILTER (WHERE c.used_at IS NULL) AS unused,    -- "7"
       count(c.id)                                AS set_size     -- "of 10" (§3.13), from the rows, not the page
FROM lfh.user_session s
JOIN lfh.app_user  u ON u.id = s.user_id
JOIN lfh.staff_mfa m ON m.user_id = s.user_id                         -- an enrolled TOTP
LEFT JOIN lfh.mfa_recovery_code c ON c.user_id = s.user_id
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()      -- live gate
  AND s.mfa_verified_at IS NOT NULL                                   -- second-factor gate (staff only here)
  AND u.status = 'active' AND u.role <> 'parent'
GROUP BY s.id_hash;   -- without GROUP BY a failed gate would still return one row of zeros
```

Only the signed-in user's own rows: the user comes from the session row, never from the request. A parent session matches no row (`role <> 'parent'`, and a parent has no `staff_mfa` row); an unverified staff session matches no row. The read is not locked and does not read the cool-down: it checks no password or code. The partial index `(user_id) WHERE used_at IS NULL` and `(user_id)` serve it (7).

**Sign-out and "your sessions" on `lfh_auth`, for every user (G3, ADR 0014 Decision 6, `SKILL.md` §4.7).** A staff member without enrolled TOTP (after `set_password` and sign-in, or after an admin MFA reset) gets no `lfh_app` access at all (4.2), so a sign-out on `lfh_app` would silently do nothing for them. One path for everyone is simpler than two and leaves `lfh_app` with **no grant on `user_session`**. Each statement starts from the current session hash:

```sql
-- Sign out (this device). No gate: allowed for every session, verified or not (exception). The API clears
-- the cookie whatever the result.
DELETE FROM lfh.user_session WHERE id_hash = $1 RETURNING user_id;   -- then auth_event 'signout' for that user
-- Sign out everywhere: every session of the user found through the current one (live gate L2, second-factor gate H1).
DELETE FROM lfh.user_session o
USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
WHERE s.id_hash = $1
  AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)
  AND o.user_id = s.user_id RETURNING o.user_id;                     -- then one 'session_revoked'
-- "Your sessions": list (no hash leaves the database; public_id is the handle).
SELECT o.public_id, o.device_label, o.created_at, o.last_seen_at, (o.id_hash = $1) AS is_current
FROM lfh.user_session s
JOIN lfh.app_user u     ON u.id = s.user_id
JOIN lfh.user_session o ON o.user_id = s.user_id
WHERE s.id_hash = $1 AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL);
-- Revoke one other device, chosen by its public_id ($2); a public_id of another user matches nothing.
DELETE FROM lfh.user_session o
USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
WHERE s.id_hash = $1 AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
  AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)
  AND o.user_id = s.user_id AND o.public_id = $2 RETURNING o.user_id; -- then 'session_revoked'
```

Deleting a session cascades its push subscriptions (1.9). The `audit.auth_event` rows are written by `lfh_auth` in the same transaction, with `user_id` and `actor_user_id` both set to the user from `RETURNING`.

**Sign-in replaces the browser's previous session (M3, ADR 0014 Decision 6, `SKILL.md` §8.22).** If the browser still sends an old `__Host-lfh_session` cookie when someone signs in (a shared phone where the last user never signed out, or the same person signing in again), the sign-in transaction deletes that session first, whoever it belonged to, then creates the new one:

```sql
-- One lfh_auth transaction, only after the password matched. $1 = SHA-256 of the old cookie (skipped if
-- none was sent), $2 = SHA-256 of the new cookie value (new 256-bit random ID, §3.7, §3.10).
DELETE FROM lfh.user_session WHERE id_hash = $1 RETURNING user_id;   -- push subscriptions of that session cascade;
                                                                     -- then 'signout' for that user, actor_user_id NULL
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, device_label)
VALUES ($2, $3, now(), $4, $5, $6);                                  -- $3 = the user whose password matched; created_at,
                                                                     -- public_id by default; mfa_verified_at NULL (L3)
```

Holding the old cookie is enough to sign that session out anyway (this-device sign-out has no gate), so deleting it here gives nobody a new power. It means the previous user's push subscriptions on that browser end at once, even before the new user subscribes; `lfh.register_push()` (4.7) then moves the endpoint itself (1.9).

**HMAC keys (§16.13).** Two keys from the server env, never in the database: `CODE_HMAC_KEY` for short-lived codes (`auth_code`, 15 minutes; `link_invite`, at most 72 hours) and `RECOVERY_HMAC_KEY` for MFA recovery codes. Rotation is a `RELEASE.md` step (Chief AI): rotating `CODE_HMAC_KEY` voids live codes and invites (users ask for a new one); rotating `RECOVERY_HMAC_KEY` needs every staff member to make new recovery codes.

#### `lfh.app_user`: one sign-in identity (parent, therapist, coordinator, admin)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| email | text | | lowercased; UNIQUE; CHECK `email = lower(email) AND position('@' in email) > 1`. Written only by `lfh_auth` (and by an admin when creating a staff account, or the ADR 0034 setup step on `lfh_owner` for the first one) |
| role | `user_role` | | `parent`, `therapist`, `coordinator`, `admin`. The access level. Being on the calendar is the separate `therapist` row, so an admin who also treats clients has `role = admin` + a `therapist` row. Changed only by an admin, never on their own row (4.6) |
| status | `user_status` | | `pending_verification`, `active`, `disabled`, `erased`. Changes: `lfh_auth` pending → active through `finish_parent_sign_up()` (parents, 0042) or after the first password is set with a `set_password` code (staff, F8); admin any (not own row, never to or from `erased`); `erased` only through `lfh.delete_own_account()` / `lfh.anonymise_family()` (4.6, 6.2). A coordinator can't change any account's status (`WAITING §16.14`, F2). `lfh_owner`, ADR 0034 setup steps only: the create step inserts the first staff account as `pending_verification`; its separate undo step sets every unclaimed staff account (no password) to `disabled` |
| display_name | text | | CHECK length 1..120. Changed only by the user on their own row, and set once by `finish_parent_sign_up()`. A parent account that waits holds the words "Name not given yet" (ADR 0072) |
| password_hash | text | null | Argon2id string. CHECK `password_hash IS NOT NULL OR status IN ('pending_verification', 'disabled', 'erased')`: a staff account (created by an admin, or the first one by the ADR 0034 setup step) has no password until the person sets one with a `set_password` code, and an admin can disable such an unclaimed account (F8, R3 accepted). A parent account has none until the emailed code comes with it (ADR 0072); one that waits since before 0042 may hold an old one, which opens nothing and is replaced. `active` always has a hash |
| password_changed_at | timestamptz | null | NULL = no password set yet. CHECK `(password_hash IS NULL) = (password_changed_at IS NULL)` |
| email_verified_at | timestamptz | null | NULL = not verified. CHECK `status <> 'active' OR email_verified_at IS NOT NULL` |
| last_signin_at | timestamptz | null | written by `lfh_auth`; not logged in the change log (ignored column, 1.11) |
| erased_at | timestamptz | null | CHECK `(status = 'erased') = (erased_at IS NOT NULL)` |
| mfa_reset_at | timestamptz | null | Time of the last admin MFA reset (G1). Written **only** by `lfh.admin_reset_mfa()` (no column grant to any login). NULL = never reset. TOTP enrolment needs a session created after it (above) |

Why: one table for everyone who signs in keeps sessions, codes, push and audit uniform.
Triggers:
- (a) `kill_sessions_on_change` `AFTER UPDATE OF role, status, password_hash`: deletes all the user's `user_session` rows (which cascades their push subscriptions) and writes `audit.auth_event` (`role_changed` / `status_changed` / `session_revoked`). **SECURITY DEFINER** with pinned `search_path`, so it works whoever makes the change (S12; an admin disabling a parent has no delete right on that parent's sessions).
- (b) Deferred constraint trigger: a change may not leave fewer than 2 active admins once 2 exist (ADR 0002).
- (c) `app_user_guard` `BEFORE INSERT OR UPDATE` (SECURITY INVOKER on purpose): the column rules above (M4, 4.6).

#### `lfh.user_session`: server-side sessions
| Column | Type | Null | Notes |
|---|---|---|---|
| id_hash | bytea | | PK. SHA-256 of the cookie value (256-bit random, so a plain hash is enough); CHECK `octet_length(id_hash) = 32`. Never sent to the browser |
| public_id | uuid7 | | UNIQUE. Non-secret handle for "your sessions": the browser names another device by it when revoking (G3). Knowing it gives no access; a revoke only matches sessions of the user behind the current session hash |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| last_seen_at | timestamptz | | |
| idle_expires_at | timestamptz | | parents +30 d, staff +12 h (tunable in app) |
| absolute_expires_at | timestamptz | | parents +90 d, staff +7 d; CHECK `absolute_expires_at > created_at` |
| created_at | timestamptz | | DEFAULT now(). **No INSERT or UPDATE grant to any login** (L3, 4.6): the TOTP-enrolment backstop compares it with `app_user.mfa_reset_at` (1.1), so `lfh_auth` must not be able to back-date it |
| mfa_verified_at | timestamptz | null | NULL = second factor not done in this session. Always NULL at insert (no INSERT grant, L3); set only by `lfh_auth` when the second factor passes or at first enrolment on the enrolling session (1.1), and only for a user with an enrolled TOTP (policy `session_auth_update`, 4.5), so parent sessions keep NULL. Staff sessions are unusable until set: the API allows only the exceptions in 1.1, and every other `lfh_auth` self-service statement checks it (second-factor gate, H1) |
| device_label | text | null | user-visible in "your sessions" |

Why: opaque cookie, instant revocation by deleting the row. The role is **not** copied here; it is read from `app_user` on each request. `lfh_auth` creates, looks up, extends, lists and deletes sessions, always starting from the current session hash (sign-out, "your sessions", G3), with the live and second-factor gates of 1.1 (H1); at sign-in it first deletes the browser's previous session by its old cookie hash, if one is sent (M3, 1.1). `lfh_app` has **no grant** on this table. Other people's sessions end only through the definer trigger `kill_sessions_on_change` (S12) or `admin_reset_mfa()` (G1).

#### `lfh.auth_code`: email verification / password reset / first password / email change codes
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| purpose | `auth_code_purpose` | | `verify_email`, `reset_password`, `set_password` (first password of a staff account that has none yet, F8), `change_email` |
| code_hash | bytea | | **HMAC-SHA-256** of the 6 digits with `CODE_HMAC_KEY` (server env, never in the DB) (N5, §16.13); CHECK `octet_length(code_hash) = 32`. Never the code |
| new_email | text | null | CHECK `(purpose = 'change_email') = (new_email IS NOT NULL)`; lowercased |
| expires_at | timestamptz | | created + 15 min |
| attempts | smallint | | DEFAULT 0, CHECK `attempts BETWEEN 0 AND 5` |
| consumed_at | timestamptz | null | NULL = unused |

Partial unique `(user_id, purpose) WHERE consumed_at IS NULL` (a new code first consumes the old one). Send limit (5/hour) is a count on `created_at`. `lfh_auth` only. Every writer locks the `app_user` row first (one lock order, 1.1, sixth re-run L1).

**`set_password` (F8, R3 accepted).** The outbox worker relies on the one-statement rule below (the first password and `status = 'active'` are set together) to tell a still-unclaimed staff account from `role` and `status` alone: see 3.7 and ADR 0038. The first staff account is created by an ADR 0034 setup step on `lfh_owner` (`pending_verification`, no password); the step issues no code, no admin exists yet to send one, and its holder asks for the code through the forgot-password request, which issues a `set_password` code on `lfh_auth` for an unclaimed staff account and answers the same in every case (`SKILL.md` §3.15, ADR 0035). For any later staff account: an admin creates a staff account on `lfh_app` (`pending_verification`, no password, 4.6). After that transaction commits, the API asks the auth module to issue a `set_password` code: one `lfh_auth` transaction inserts the `auth_code` row and its `set_password_code` email (3.7). The `lfh_auth` INSERT policy on `auth_code` allows purpose `set_password` only for a user who is `pending_verification`, has no `password_hash` and whose role is not `parent`, so the path can't be used to take over a claimed account. If the second transaction fails, the admin presses "send again". Consuming the code (`lfh_auth`, matched by HMAC) sets `password_hash`, `password_changed_at`, `email_verified_at = now()` (the code proves the address) and `status = 'active'` in one statement, and logs `password_set`. The new account still sees nothing on `lfh_app` until TOTP is enrolled (4.2, F8) and every staff session stays unusable until its second factor is done (`mfa_verified_at`, app rule, §3.13).

**`verify_email` (ADR 0072, migration 0042).** Only for a parent account that waits (`pending_verification`), by the INSERT policy. The API checks the code (HMAC, tries, expiry) and then calls `finish_parent_sign_up(code id, hash, name)`, which saves everything and uses the code up in one transaction. It logs `email_verified` and `password_set`. No statement confirms the email alone.

#### `lfh.staff_mfa`: TOTP enrolment
| Column | Type | Null | Notes |
|---|---|---|---|
| user_id | uuid | | PK, FK `app_user` ON DELETE CASCADE |
| totp_secret_enc | bytea | | encrypted by the API (key in server env); the DB never sees the plain secret |
| enrolled_at | timestamptz | | |
| last_used_step | bigint | null | last accepted TOTP time-step, blocks replay (ignored column in the change log) |

`lfh_auth` only; enrolment as in 1.1 (session created after the last reset, current password re-checked unless the session is less than 5 minutes old, ADR 0044; the enrolling session becomes second-factor verified, H1). An admin resets another staff member's second factor through `lfh.admin_reset_mfa(user_id)` (4.7), which in the same transaction deletes this row, all the person's sessions (and so their push subscriptions) and recovery codes, sets `app_user.mfa_reset_at` and logs `mfa_reset_by_admin` (§3.16, G1).

#### `lfh.mfa_recovery_code`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| code_hash | bytea | | HMAC-SHA-256 with `RECOVERY_HMAC_KEY` (N5, §16.13), 32 bytes |
| used_at | timestamptz | null | NULL = unused |
| created_at | timestamptz | | DEFAULT now() (in migration 0002 already). `recovery_codes_notice_guard` reads it to tell a set made in this transaction (ADR 0045, 1.1) |

`lfh_auth` only. A new set needs a live, second-factor-verified session created after the last reset, an enrolled TOTP and the current password (1.1, policy `recovery_code_auth_insert`, H1). Replacing a set queues one `recovery_codes_notice` (1.1, ADR 0045). Sign-in settings reads only the number of unused codes and the set size (1.1 "Count of unused recovery codes").

#### `lfh.idempotency_key`: `Idempotency-Key` header (ADR 0001, §11.5, §5.24, §5.25)
Required on booking, reschedule, cancel, payment-proof upload, payment approve and payment reject (F19). The key row is written in the **same transaction** as the change it protects, so a crash can't record success without the change or the reverse.

| Column | Type | Null | Notes |
|---|---|---|---|
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| key | uuid | | sent by the web app |
| request_hash | bytea | | SHA-256 of method + path + body; reused key with another body → 422. For a proof upload the body includes the base64 image, so the hash covers it; the image itself is never stored here |
| state | `idempotency_state` | | `in_progress`, `done` (F14) |
| response_status | smallint | null | NULL while in progress |
| resource_id | uuid | null | e.g. the appointment id. **No response body stored** (no personal data) |
| expires_at | timestamptz | | created + 24 h |

PK `(user_id, key)`.

### 1.2 People and links

#### `lfh.guardian`: a parent/guardian (with or without an account)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | null | FK `app_user` ON DELETE RESTRICT, UNIQUE. NULL = family known to the clinic but no account yet (coordinator booked after a phone call, FR-30) |
| full_name | text | | CHECK length 1..160 |
| contact_email | text | null | only when there is no account (then the account email is used). CHECK `user_id IS NULL OR contact_email IS NULL`; lowercased |
| mobile_phone | text | null | **for the clinic to call**; CHECK E.164 `^\+[1-9][0-9]{7,14}$` |
| created_by_user_id | uuid | | FK `app_user` |
| anonymised_at | timestamptz | null | set by erasure (section 6) |
| account_deleted_at | timestamptz | null | set when the parent deletes their own login (6.2 item 1, draft 3.4); `user_id` is then NULL |
| phone_changed_by_parent_at | timestamptz | null | 0040 (ADR 0055 Decision 5): when the parent last changed their own phone in the portal. Set only by `change_own_phone()`; no login has a column grant; the office reads it through `phone_changed_by_parent()`, shown as "Changed by the parent on {date}" next to the phone and in the identity-check box |

CHECK `anonymised_at IS NOT NULL OR account_deleted_at IS NOT NULL OR user_id IS NOT NULL OR contact_email IS NOT NULL OR mobile_phone IS NOT NULL` (draft 3.4: a guardian whose login was deleted and who has no phone is still a valid record).
Column rights (M4, 4.6): `user_id`, `created_by_user_id`, `anonymised_at` and `account_deleted_at` have **no UPDATE grant**; an account is attached only by `lfh.consume_invite()` and anonymisation only by `lfh.anonymise_family()`. The parent changes `full_name` and `mobile_phone` on their own row only through `lfh.change_own_name()` and `lfh.change_own_phone()` (0040: a plain `UPDATE` by a parent is `LF018`; one name with `app_user.display_name`; the phone after the password re-check, §3.19; never emptied); office may change `full_name`, `mobile_phone` and `contact_email` only while the guardian has no account (0037, `LF018`). Guard trigger `guardian_guard` (4.6).
**Contact columns (F10, `WAITING §16.23`):** `lfh_app` has **no column SELECT** on `mobile_phone` and `contact_email`. A parent (own row) and office read them only through `lfh.guardian_contact()` (4.7); a therapist gets nothing, until the clinic decides whether therapists see guardian phone numbers.
Why: separates "a person the clinic serves" from "a login", so phone bookings and invites work. An adult client (route per §16.45) who manages their own account is their own guardian (`relationship = 'self'`) and signs in with role `parent` (the role name is kept; when an adult manages their own account is open, `WAITING §16.35`) (F18).

#### `lfh.client`: the person receiving therapy (a child, or an adult client, route per §16.45)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| given_name | text | | |
| family_name | text | | |
| preferred_name | text | null | |
| date_of_birth | date | null | needed for age rules. NULL only after anonymisation: CHECK `anonymised_at IS NOT NULL OR date_of_birth IS NOT NULL`; CHECK `date_of_birth >= date '1900-01-01'`; "not in the future" (Manila date) is the trigger `b_client_dob_not_future`, for every writer (0020; a CHECK can't use `current_date`) |
| status | `client_status` | | `active`, `inactive` |
| created_by_user_id | uuid | | FK `app_user`. A parent who adds a child (FR-21) is the creator |
| anonymised_at | timestamptz | null | |

**No diagnosis, notes, school, gender or history** (clinical notes are out of scope; minimum data under the DPA).

#### `lfh.guardian_client_link`: who may see which client (ADR 0002)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| guardian_id | uuid | | FK `guardian` ON DELETE RESTRICT |
| client_id | uuid | | FK `client` ON DELETE RESTRICT |
| relationship | `guardian_relationship` | | `mother`, `father`, `grandparent`, `legal_guardian`, `other_relative`, `self`, `other` |
| status | `link_status` | | `pending`, `confirmed`, `revoked` (a confirmed link ended); since 0019 also `refused`, `withdrawn`, `duplicate` (a request closed without this link) |
| requested_by_user_id | uuid | | FK `app_user`. A row is a **parent's request** when this is the guardian's own account |
| confirmed_by_user_id | uuid | null | FK `app_user`; staff only (RLS) |
| confirmed_at | timestamptz | null | |
| revoked_by_user_id | uuid | null | FK `app_user` |
| revoked_at | timestamptz | null | |
| revoke_reason | `link_revoke_reason` | null | `custody_change`, `entered_in_error`, `guardian_request`, `other`. No free text (custody details are sensitive) |
| request_version | integer | | DEFAULT 1 (0020). Goes up with every change to the child's names or birth date while the request waits; each answer names the version it was looking at |
| closed_by_user_id, closed_at | uuid, timestamptz | null | who refused, withdrew or closed the request, and when (0020) |
| refuse_reason | `link_revoke_reason` | null | only for `refused`; never `custody_change`. Office only: no parent policy shows the row (4.5) |
| identity_checked_by_user_id, identity_checked_at | uuid, timestamptz | null | direct link only (§3.22): who confirmed the identity check and when. On the new confirmed link, not on the closed request |

CHECKs: `status <> 'confirmed' OR (confirmed_at IS NOT NULL AND confirmed_by_user_id IS NOT NULL)`; `(status = 'revoked') = (revoked_at IS NOT NULL AND revoked_by_user_id IS NOT NULL AND revoke_reason IS NOT NULL)`.
0020 adds (validated in 0024): closed fields set exactly when the status is `refused`, `withdrawn` or `duplicate`; `refuse_reason` set exactly when `refused`; the two identity-check columns together, and only on a link that was confirmed.
Partial unique `(guardian_id, client_id) WHERE status IN ('pending', 'confirmed')` (`link_open_pair`, 0023; it replaced `link_live_pair`, so a closed request never blocks a later link).
Fixing a confirmed link (0040, ADR 0055, §3.24): the relationship only through `correct_link_relationship()` (no login has UPDATE on `relationship`; never to or from `self`; an account holder needs the identity check again, written to the two identity-check columns); ending only to `revoked` with a reason from the list (`end_link()`, or the office's `UPDATE`); guard `link_end_fixed` keeps an ended link's `revoked_*`, `revoke_reason` and `relationship` as they were; trigger `link_end_effects` cancels that person's waiting notices about the client and withdraws their waiting AAC requests for it (§8.25).

#### `lfh.link_invite`: coordinator-created invite code (ADR 0002 step 3)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| guardian_id | uuid | | FK `guardian` ON DELETE CASCADE; the guardian record the new account takes over |
| code_hash | bytea | | HMAC-SHA-256 of the code with `CODE_HMAC_KEY` (N5, §16.13), 32 bytes. The code is **10 characters from a 32-character alphabet without look-alikes (50 bits)**, generated by the API, shown once to the coordinator, never stored in plain (S7). `lfh_app` has **no grant** on this column (F9, §3.19): it is written only by `lfh.create_invite()` and compared only by `lfh.consume_invite()` and, at sign-up on `lfh_auth`, by `lfh.check_invite()` (yes or no only, ADR 0027) |
| expires_at | timestamptz | | CHECK `expires_at > created_at AND expires_at <= created_at + interval '72 hours'` (S7) |
| failed_attempts | smallint | | DEFAULT 0, CHECK `failed_attempts BETWEEN 0 AND 5`. The 5th failure voids the invite |
| voided_at | timestamptz | null | set at 5 failed attempts or by a coordinator; a voided invite can't be consumed |
| consumed_at | timestamptz | null | CHECK `consumed_at IS NULL OR voided_at IS NULL` |
| consumed_by_user_id | uuid | null | FK `app_user`; CHECK `(consumed_at IS NULL) = (consumed_by_user_id IS NULL)` |
| created_by_user_id | uuid | | FK `app_user` |

Partial unique `(guardian_id) WHERE consumed_at IS NULL AND voided_at IS NULL` (one live invite per guardian record). Consumed **only** through `lfh.consume_invite()` (4.7), which counts attempts per invite and per account (5 failures per account in 24 h, counted from `audit.auth_event`), logs every attempt, and succeeds only if the guardian record has a `contact_email` and it is the signed-in account's verified email (S7, ADR 0071). When `contact_email` changes, the trigger `void_invite_on_email_change` voids the live invite (0042). Consuming sets `guardian.user_id` and clears `contact_email` in the same transaction.

#### `lfh.therapist`: a staff user who appears on the calendar
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE RESTRICT, UNIQUE. Trigger: user role must not be `parent`. **No UPDATE grant**: set once at INSERT. **Only an admin inserts a therapist row** (policy + `therapist_guard`, F16); office may update it as below (M4) |
| display_name | text | | shown to parents in the portal. The therapist (own row) or office may change it |
| accepts_new_clients | boolean | | DEFAULT true. The therapist (own row) or office may change it |
| is_active | boolean | | DEFAULT true. Office only, never the therapist on their own row (M4) |

The therapist's default Zoom link is **not** a column here any more: it is a row in `lfh.meeting_link` (1.8, S8). Public profile data (title, photo, PRC number) stays in the repo for the static site (ADR 0001).

### 1.3 Booking types and rules

The website shows 5 **services**; booking uses 7 **booking types** (`booking-rules.md` section 1). `public_service_code` maps them back (e.g. AAC Screening and AAC Intervention both belong to the public "AAC" service; Initial Assessment belongs to none).

#### `lfh.booking_type`: one row per booking type, rules as editable data (FR-25)
Seed rows (codes): `initial_assessment`, `parent_coaching`, `play_group`, `speech_therapy`, `social_dyad`, `aac_screening`, `aac_intervention`. Every value in the seed is from `booking-rules.md` and stays `NEEDS SLP APPROVAL` until `rules_approved_at` is set.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| code | text | | UNIQUE, stable key (list above) |
| name | text | | display name |
| public_service_code | text | null | `parent_coaching`, `play_group`, `speech_therapy`, `social_dyad`, `aac`; NULL for Initial Assessment |
| min_age_months | smallint | null | NULL = no lower limit (AAC "all ages") |
| max_age_months | smallint | null | NULL = no upper limit; inclusive. CHECK `min_age_months IS NULL OR max_age_months IS NULL OR min_age_months <= max_age_months` |
| online_allowed | boolean | | Play Group: false |
| face_to_face_allowed | boolean | | CHECK `online_allowed OR face_to_face_allowed` |
| duration_face_to_face_min | smallint | null | CHECK `face_to_face_allowed = (duration_face_to_face_min IS NOT NULL)`, range 10..240 |
| duration_online_min | smallint | null | CHECK `online_allowed = (duration_online_min IS NOT NULL)`. Two columns because online length may differ (S2); seed both with the same value |
| min_clients | smallint | | clients needed: 1 for individual types; Dyad 2; Play Group 3 (the **run minimum**). CHECK `min_clients >= 1` |
| max_clients | smallint | | 1 for individual; Dyad 2; Play Group 6 (suggested). CHECK `max_clients >= min_clients` |
| is_class | boolean | | true = coordinator-created class with seats, seat requests, waitlist and a go/no-go cut-off (Play Group). CHECK `NOT is_class OR NOT online_allowed` is **not** added: Play Group being in-person is data (`online_allowed = false`), not a structural rule |
| distinct_families_required | boolean | | Dyad: the clients must come from different guardians/families |
| booking_mode | `booking_mode` | | `parent_self_book`, `parent_request` (parent asks for a seat/slot, coordinator confirms), `coordinator_only` |
| first_booking_by_coordinator | boolean | | AAC Intervention: coordinator books the first session, family may self-book after (S10) |
| requires_eligibility | boolean | | the client needs an active `client_eligibility` row for this type (set by the therapist after the Initial Assessment). False for Initial Assessment and AAC Screening |
| prerequisite_type_id | uuid | null | FK `booking_type` ON DELETE RESTRICT; CHECK `prerequisite_type_id <> id`. The client needs a `client_step_done` row for that type (AAC Intervention → AAC Screening; Parent Coaching/Speech/Play Group/Dyad → Initial Assessment) |
| min_lead_time | interval | | earliest a parent may book before start (e.g. 24 h) |
| max_advance | interval | | how far ahead a parent may book (e.g. 4 weeks) |
| cancel_window | interval | | parents may cancel/reschedule until `start − cancel_window` (FR-27); for classes this equals the cut-off |
| class_cutoff_before | interval | null | default go/no-go cut-off for new classes (e.g. 48 h). CHECK `is_class = (class_cutoff_before IS NOT NULL)` |
| buffer_after_min | smallint | | DEFAULT 0; used by the slot finder (3.1 note) |
| slot_step_min | smallint | | granularity of offered start times, DEFAULT 30 |
| requires_payment | boolean | | DEFAULT false. A seat of this type needs an approved payment proof before it can be confirmed (§5.23, ADR 0011 Decision 4). Seed: **true for `initial_assessment` only**, false for the others, until BR S19/S23 are answered (`NEEDS CLINIC APPROVAL`). Copied onto each new seat as `appointment_participant.payment_required` (1.6), so changing it later never changes an existing seat's obligation (F1) |
| program_length | smallint | null | Sessions in a program of this type (§5.28, ADR 0011 Decision 8). DEFAULT 24; CHECK `program_length IS NULL OR program_length BETWEEN 1 AND 200`. NULL = this type is not a program. Seed: 24 for every type except `initial_assessment` and `aac_screening` (single visits), `NEEDS SLP APPROVAL`; which services are programs is `WAITING §16.46` (F5) |
| is_active | boolean | | |
| rules_source_version | text | null | which version of `booking-rules.md` the values came from |
| rules_approved_by_user_id | uuid | null | FK `app_user`; NULL = not approved: parents can't book this type (RLS WITH CHECK) |
| rules_approved_at | timestamptz | null | CHECK both NULL or both set |

Why: every per-type rule the Advisor listed is a typed column the triggers read, so a changed value is an `UPDATE` by an admin (logged in the change log), not a migration.

Not modelled as data: caregiver-attendance rules and "how to prepare" guidance (section 6 of `booking-rules.md`) are page content, not booking constraints.

#### `lfh.therapist_booking_type`: which therapist delivers which booking type
PK `(therapist_id, booking_type_id)`: `therapist_id uuid` FK `therapist` ON DELETE CASCADE, `booking_type_id uuid` FK `booking_type` ON DELETE RESTRICT, `is_active boolean`. Why: "therapist or any" (FR-23).

#### `lfh.room`: clinic rooms (clinic Q19)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| name | text | | UNIQUE, e.g. "Room 1" |
| is_active | boolean | | |

At least one active room must exist before face-to-face booking opens (every face-to-face appointment needs a room, 1.5).

#### `lfh.booking_type_room`: rooms a booking type may use (optional restriction)
PK `(booking_type_id, room_id)`, both FKs ON DELETE CASCADE. If a booking type has **no** rows here, any active room is fine; if it has rows, face-to-face appointments of that type must use one of them (e.g. Play Group needs the big room, S6). Data, not a hard-coded rule.

#### `lfh.clinic_setting`: single-row clinic policy switches
| Column | Type | Null | Notes |
|---|---|---|---|
| id | boolean | | PK DEFAULT true, CHECK `id` (only one row) |
| parent_bookings_start_pending | boolean | | DEFAULT **true**: parent bookings start `pending` until a coordinator confirms. Clinic question Q14 decides; `booking-rules.md` 1C suggests pending until then |
| reminder_offsets | interval[] | | DEFAULT `'{24 hours}'` (`NEEDS CLINIC APPROVAL`) |
| join_window_before | interval | | DEFAULT `'15 minutes'` (FR-32) |
| email_includes_meeting_link | boolean | | DEFAULT false in 0004; **turned on by migration 0014** (`SKILL.md` §7.9, ADR 0046 Decision 4: the confirmation, reminder and changed-time emails of a confirmed online seat carry the Zoom link, for families with and without an account). Off = no link in any email (E10a / E10b). An admin may turn it off again; the change is in the change log |
| current_consent_version | text | null | FK `telepractice_consent_text(version)`; NULL = online booking closed |
| link_refused_shown, link_ended_shown | interval | | DEFAULT `'30 days'` each (0020, ADR 0051): how long a parent sees "Not approved" and the notice that a link ended. 1 to 366 days |
| link_requests_per_day | smallint | | DEFAULT 10 (0020, ADR 0051 Decision 5): requests per account in 24 hours. 1 to 100 (both CHECKs `NOT VALID` in 0020, validated in 0024) |
| aac_teen_from_age | smallint | | DEFAULT 13 (0025, `OPEN §16.87`, clinic Q76): from what age an AAC screening request's `age_group` is `teen`. CHECK 1 to 17 (`NOT VALID` in 0025, validated in 0028). 18 and over is the law's, not a setting |
| updated_by_user_id | uuid | | FK `app_user` |

`clinic_setting` holds **no fee list** (F11): every signed-in actor can read this row (reference table, 4.4), and fees are visible only to office, the worker and, for their own seat, the parent. See 1.3a.

#### 1.3a `lfh.fee`: the clinic's fee list (ADR 0013, §14.5, F11)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| label | text | | the line as the clinic writes it (clinic-authored, no personal data). CHECK length 1..120 |
| booking_type_id | uuid | null | FK `booking_type` ON DELETE RESTRICT, UNIQUE. Set = this line is the fee for seats of that type (used for the amount due, FR-30a). NULL = a line on the emailed list that is not a bookable type |
| amount_php | numeric(10,2) | null | CHECK `amount_php IS NULL OR amount_php > 0`. **NULL = no amount**: the line is not sent and not shown (`WAITING §16.64`) |
| sort_order | smallint | | order in the email |
| is_active | boolean | | DEFAULT true |
| updated_by_user_id | uuid | | FK `app_user` |

**Why a table and not a `clinic_setting` column** (ADR 0013 Decision 3 leaves the choice to the developer):
- The amount due for a seat (FR-30a) needs "the fee for this booking type". A table has a real foreign key to `booking_type` and a typed `numeric(10,2)` amount; a column would be JSON keyed by type code that no constraint can check.
- `clinic_setting` is readable by every signed-in actor. A table can have its own RLS: parents and therapists read nothing from it, and a parent gets only their own seat's amount through `lfh.seat_amount_due()` (4.7).
- Each line has its own change-log row, and the amount is redacted there (1.11).
- Cost: one more table with RLS, a 4.5 matrix row and grants (done below).

**Rules (§14.5):**
- **No amount while unapproved.** Seeds and a new database have no rows, or rows with `amount_php = NULL`. While no active line has an amount, the confirmation email says the clinic will reply with its fees and the portal shows no amount (`WAITING §16.64`). The admin enters the amounts only after the clinic owner approves them.
- **Never in a log.** `label` and `amount_php` are redacted in the change log (1.11); the API never logs them (§10.8).
- **Never in the outbox.** The worker reads the list at send time. `notification.payload` has a CHECK that allows only the keys `code` and `to` (1.9), so a fee can't be copied into it.
- **Amount due for a seat** = `amount_php` of the active `fee` row whose `booking_type_id` is the seat's appointment type, read at the time the screen is shown (`WAITING §16.66`: the clinic owner decides whether it should be frozen at booking instead; until then the current fee, so a fee change also changes what unpaid families see), and only when the seat has `payment_required`. No row, an inactive row or a NULL amount = no amount shown. How program sessions are priced is `WAITING §16.46`; until then a seat's amount is the line for its booking type. The payment record has no amount field (§5.24).
- **Launch 1** (no database, ADR 0013 Decision 3): the list is a server env value until Launch 2's database exists; from Launch 2 this table is the only source. **Public request confirmation (Q-F2 decided, ADR 0014 Decision 7, `SKILL.md` §4.7):** the public form has no signed-in user, so `lfh_app` can't read `fee`. The form module calls a send service exported by the worker module; that service reads the active lines on the `lfh_worker` pool (column grant 4.6, policy `fee_worker_read`) and sends the confirmation at once. It is a **direct send with no outbox row**: the fees are read at send time and never stored, and the worker pool stays inside its module (§4.9, §15.5).

### 1.4 Client eligibility and completed steps (`booking-rules.md` section 2)

Two separate questions, two tables:
- **Has the client done the step that must come first?** (Initial Assessment, AAC Screening) → `client_step_done`.
- **Has the therapist said this client may book this type?** (Parent Coaching, Speech Therapy, Play Group seats, Dyad = "ready for dyad") → `client_eligibility`.

#### `lfh.client_step_done`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| client_id | uuid | | FK `client` ON DELETE RESTRICT |
| booking_type_id | uuid | | FK `booking_type` ON DELETE RESTRICT |
| source | `step_source` | | `attended_appointment` (automatic) or `marked_by_staff` (existing clients before launch, S1) |
| participant_id | uuid | null | FK `appointment_participant` ON DELETE RESTRICT. CHECK `(source = 'attended_appointment') = (participant_id IS NOT NULL)` |
| marked_by_user_id | uuid | | FK `app_user`; the therapist who marked attendance, or the coordinator who marked "assessment done" |
| marked_at | timestamptz | | |
| ended_at | timestamptz | null | When a correction made the step unsupported (0029). Only a row without it counts |

Partial UNIQUE `(client_id, booking_type_id) WHERE ended_at IS NULL` (`step_live`, 0030): one step in force, any number of ended ones. **A correction to "didn't attend" (0036, ADR 0053 Decision 3)** sets `ended_at` on the `attended_appointment` step, unless the client has another attended session of the type (whichever session the row points to). A `marked_by_staff` step is never ended by a record. Attending again inserts a new row. `lfh_app` can't update a step or insert an ended one (`step_guard`, `LF018`).

A trigger inserts a row (`ON CONFLICT DO NOTHING`) when a participant of that type is set to `attended`. **"Assessment done" for existing clients** = a coordinator inserts a `marked_by_staff` row for `initial_assessment`. **AAC gate:** a completed AAC Screening is the `attended` participant row of an `aac_screening` appointment; the screening request (1.6) is then set `completed`.

#### `lfh.client_eligibility`: per-client bookable types, set by a therapist
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| client_id | uuid | | FK `client` ON DELETE RESTRICT |
| booking_type_id | uuid | | FK `booking_type` ON DELETE RESTRICT |
| basis | `eligibility_basis` | | `after_initial_assessment`, `after_aac_screening`, `existing_client`, `clinical_decision` |
| granted_by_user_id | uuid | | FK `app_user` (therapist, coordinator or admin; RLS) |
| granted_at | timestamptz | | |
| revoked_by_user_id | uuid | null | FK `app_user` |
| revoked_at | timestamptz | null | CHECK both NULL or both set |

Partial unique `(client_id, booking_type_id) WHERE revoked_at IS NULL`.
**"Ready for dyad"** is an active eligibility row for the `social_dyad` booking type (`requires_eligibility = true`). It is not a separate boolean on `client`, so it has the same who/when/revoke history as every other eligibility. A view `lfh.client_ready_for_dyad` (`security_invoker = true`, M2) lists them for the coordinator's pairing screen; a parent querying it sees only rows RLS allows (none for other families).

### 1.5 Availability

#### `lfh.therapist_weekly_hours`: recurring working hours (local wall clock)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| therapist_id | uuid | | FK `therapist` ON DELETE CASCADE |
| iso_weekday | smallint | | CHECK `BETWEEN 1 AND 7` (1 = Monday) |
| start_local | time | | Asia/Manila wall clock |
| end_local | time | | CHECK `end_local > start_local` |
| allows_online | boolean | | DEFAULT true |
| allows_face_to_face | boolean | | DEFAULT true; CHECK `allows_online OR allows_face_to_face` |
| valid_from | date | | |
| valid_to | date | null | NULL = open-ended; CHECK `valid_to IS NULL OR valid_to >= valid_from` |

Exclusion (3.1) on therapist, weekday, time range and validity range. Two range dimensions, so `WITHOUT OVERLAPS` (one range column) doesn't fit.

#### `lfh.therapist_time_off`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| therapist_id | uuid | | FK `therapist` ON DELETE CASCADE |
| period | tstzrange | | bounds `[)`, finite (CHECK) |
| kind | `time_off_kind` | | `leave`, `training`, `holiday`, `other`. No free-text reason |
| created_by_user_id | uuid | | FK `app_user` |

`UNIQUE (therapist_id, period WITHOUT OVERLAPS)` (PG 18 temporal key; no cancelled state, so it fits, per ADR 0001).

#### `lfh.clinic_closure`
`id`, `period tstzrange`, `label text`; `EXCLUDE USING gist (period WITH &&)`. Public holidays, clinic events.

### 1.6 Appointments, participants and Play Group

**Shape:** one `appointment` row = one block of a therapist's time (and, face-to-face, a room). The clients in it are `appointment_participant` rows, **1..n**, each tied to the client **and** that client's own guardian. There is no `client_id` on `appointment`.
- Individual types: exactly 1 participant (`max_clients = 1`).
- Dyad: exactly 2 to confirm, from 2 different families (`min_clients = max_clients = 2`, `distinct_families_required`).
- Play Group class: a coordinator-created appointment with status `tentative`, room, capacity and cut-off; seats are participants (`pending` = requested, `confirmed`, `waitlisted`).

Therapist and room double booking stay on the appointment row, so one exclusion constraint covers sessions, dyads and classes alike; a per-client exclusion on the participant row stops a child being in two overlapping appointments (3.1).

#### `lfh.appointment`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK. For parent bookings the API generates it first (`SELECT uuidv7()`) and inserts **without `RETURNING`** (S4) |
| booking_type_id | uuid | | FK `booking_type` ON DELETE RESTRICT |
| therapist_id | uuid | | FK `therapist` ON DELETE RESTRICT |
| mode | `session_mode` | | `online`, `face_to_face` |
| room_id | uuid | null | FK `room` ON DELETE RESTRICT. CHECK `(mode = 'face_to_face') = (room_id IS NOT NULL)`: every face-to-face appointment has a room, online never has one |
| slot | tstzrange | | CHECK `NOT isempty(slot) AND lower_inc(slot) AND NOT upper_inc(slot) AND NOT lower_inf(slot) AND NOT upper_inf(slot) AND upper(slot) - lower(slot) <= interval '4 hours'` |
| status | `appointment_status` | | `pending` (waiting for coordinator approval), `tentative` (class not yet go), `confirmed`, `cancelled`, `completed`. Attendance (`attended` / `no_show`) is per participant |
| revision | integer | | DEFAULT 1; +1 on every change of `slot`, `mode`, `therapist_id`, `room_id` (trigger). Part of the outbox key |
| class_capacity | smallint | null | classes only; copied from `booking_type.max_clients`, editable per class |
| class_min_to_run | smallint | null | classes only; copied from `booking_type.min_clients` |
| class_cutoff_at | timestamptz | null | go/no-go time (default `lower(slot) − class_cutoff_before`). CHECK `(class_capacity IS NULL) = (class_min_to_run IS NULL) AND (class_capacity IS NULL) = (class_cutoff_at IS NULL)`, `class_min_to_run <= class_capacity`, `class_cutoff_at < lower(slot)` |
| setup_complete_at | timestamptz | null | **Non-class types only** (F4). Set once, by the internal participant sync trigger (3.2a), when the appointment first holds `booking_type.min_clients` non-cancelled seats (1 for single-client types; 2 for a Dyad, from 2 families). Never cleared, never written by any login (column guard). NULL = not set up yet. CHECK `setup_complete_at IS NULL OR class_capacity IS NULL`. The Dyad minimum is checked here, at set-up, not at confirmation (§6.8, ADR 0012 Decision 1) |
| override_rules | `override_rule[]` | | DEFAULT `'{}'`. Appointment-level rules a coordinator/admin bypassed (S11). CHECK `override_rules <@ '{duration,class_min_to_run}'` |
| rule_override_reason | `rule_override_reason` | null | CHECK `cardinality(override_rules) = 0 OR rule_override_reason IS NOT NULL` |
| created_by_user_id | uuid | | FK `app_user` |
| confirmed_by_user_id | uuid | null | FK `app_user` |
| confirmed_at | timestamptz | null | |
| cancelled_by_user_id | uuid | null | FK `app_user` |
| cancelled_at | timestamptz | null | |
| cancellation_reason | `cancellation_reason` | null | `parent_request`, `clinic_declined`, `therapist_unavailable`, `class_below_minimum`, `client_erased`, `other`. CHECK `(status = 'cancelled') = (cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL)` |

The per-appointment Zoom link override is **not** a column: it is a `lfh.meeting_link` row (1.8, S8).
Trigger rules (3.3): mode allowed for the type, `tentative` and class columns only for class types, therapist delivers the type, room allowed for the type, duration matches the type and mode, parent booking window and working hours, confirmation needs set-up plus a confirmed seat (non-class) or the class minimum of confirmed seats (3.2, 3.2a). Column guard (3.6): what a parent may set on INSERT and change on UPDATE (S5); parents always insert `pending`. Deferred constraint trigger `appointment_needs_participant` (3.6): an appointment a parent created must have a non-cancelled participant at commit (`LF024`, S4).
**Status follows the seats (F4, G2, 3.2a):** a non-class appointment that is still `pending` is confirmed in the same transaction as soon as it is set up **and** holds a confirmed seat, whichever comes last: a seat being confirmed after set-up, or the set-up itself (second Dyad seat added) when a seat was already confirmed. So approving a payment proof on a single-client appointment confirms both, and in a Dyad the paid family's seat confirms the appointment while the unpaid seat stays `pending` with no Join link.
Reschedule = update `slot` in place (revision +1; the change log keeps the old value). Decline = `cancelled` with `clinic_declined`. No DELETE grant (S2).

#### `lfh.appointment_participant`: one client (and their family) in an appointment
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| appointment_id | uuid | | FK `appointment` ON DELETE RESTRICT |
| client_id | uuid | | FK `client` ON DELETE RESTRICT |
| guardian_id | uuid | | FK `guardian` ON DELETE RESTRICT. **The family this seat belongs to.** Trigger: must have a `confirmed` link to `client_id`. Notices for this participant go to this family (C5) |
| status | `participant_status` | | `pending` (requested, awaiting coordinator), `confirmed`, `waitlisted` (classes only, holds no seat), `cancelled`, `attended`, `no_show` |
| slot | tstzrange | | **copy** of `appointment.slot`, set and kept in sync by triggers; exists only for the per-client overlap constraint |
| booked_by_user_id | uuid | | FK `app_user`: the parent, or the coordinator booking on their behalf (FR-30) |
| telepractice_consent_id | uuid | null | FK `telepractice_consent` ON DELETE RESTRICT. Required when online (trigger) |
| override_rules | `override_rule[]` | | DEFAULT `'{}'`. Participant-level rules a coordinator/admin bypassed for this seat (S11). CHECK `override_rules <@ '{age,prerequisite,eligibility}'`. Kept on the row, so a later confirmation by another coordinator does not fail the rule again or log it twice |
| rule_override_reason | `rule_override_reason` | null | `clinical_exception`, `existing_arrangement`, `clinic_decision`. CHECK `cardinality(override_rules) = 0 OR rule_override_reason IS NOT NULL` |
| waitlisted_at | timestamptz | null | orders the waitlist; CHECK `status <> 'waitlisted' OR waitlisted_at IS NOT NULL` |
| cancelled_at | timestamptz | null | CHECK `(status = 'cancelled') = (cancelled_at IS NOT NULL)` |
| payment_required | boolean | | **Copy** of `booking_type.requires_payment`, set by a BEFORE INSERT trigger whatever the statement sends; a BEFORE UPDATE trigger refuses any change, for every login (`LF034`) (F1). **`WAITING §16.67`** (clinic owner): whether a seat's need for payment is fixed at booking or follows the type's current setting is open; the interim is "fixed at booking; changing a type's setting affects only new bookings" (clinic Q56). The confirm gate (3.11) reads it. Also lets a later automatic-cancel job (`WAITING §16.58`, not built) find unpaid seats without any grant on the payment tables |
| session_number | smallint | null | Program session number recorded by the therapist or office (§5.28, F5). CHECK `session_number IS NULL OR (session_number >= 1 AND status IN ('attended', 'no_show'))`: a number is given to a session that happened ("attended or not"). The date is `lower(slot)`. No uniqueness yet: how numbering works across programs, missed sessions and repeats is `WAITING §16.46`. Parents can't set it (guard 3.6) |
| recorded_at, recorded_by_user_id | timestamptz, uuid | null | Who last recorded or corrected attendance or the number, and when (0029). Set by the database whatever the statement sends; NULL for rows no signed-in user recorded. FK `app_user` ON DELETE RESTRICT, index `participant_recorded_by` |

Constraints: partial unique `(appointment_id, client_id) WHERE status <> 'cancelled'`; per-client overlap exclusion; capacity trigger; payment gate (3.11); rules trigger (eligibility, prerequisite, age, consent, distinct families, link check, who may book); column guard (3.6).
Sync triggers: appointment `slot` change updates participants' `slot`; appointment `cancelled` cancels its participants; participant set to `attended` inserts `client_step_done`; participant status changes set `appointment.setup_complete_at` and confirm a `pending` non-class appointment (3.2a). For a Dyad, one family cancelling does **not** cancel the appointment (the therapist decides, `booking-rules.md` section 3); for single-client types, cancelling the only participant cancels the appointment. No DELETE grant (S2): a seat ends as `cancelled`.
**Recording (0036, §5.33).** `b_participant_record_rules` (BEFORE INSERT OR UPDATE, every login, no bypass): `attended` or `no_show` before the session's start is `LF045`; a recorded seat changes only between those two and in its number, else `LF046`. `b_appointment_recorded` (BEFORE UPDATE of slot, mode, therapist, room, type, or to `cancelled`): `LF046` once any seat is recorded. The payment gate (`LF031`) runs first. Both run under the appointment's row lock, so a record and a move at the same moment can't both pass. An unrecorded seat beside a recorded one can still be cancelled on its own.
"Session N of [program length]" in the portal = `session_number` of the client's own seat and `booking_type.program_length` of its type (current value; `WAITING §16.46` for whether a program keeps its starting length).

#### `lfh.booking_override`: log of every rule a staff member bypassed
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| participant_id | uuid | null | FK `appointment_participant` ON DELETE RESTRICT |
| appointment_id | uuid | null | FK `appointment` ON DELETE RESTRICT (for class-level / duration overrides). CHECK `num_nonnulls(participant_id, appointment_id) = 1` |
| rule | `override_rule` | | `age`, `prerequisite`, `eligibility`, `duration`, `class_min_to_run` |
| reason | `rule_override_reason` | | copied from the row's `rule_override_reason` |
| approved_by_user_id | uuid | | FK `app_user`: the coordinator/admin whose statement first relied on the override (the change log also shows who set `override_rules`) |
| created_at | timestamptz | | |

Partial unique `(participant_id, rule) WHERE participant_id IS NOT NULL` and `(appointment_id, rule) WHERE appointment_id IS NOT NULL`: each override is logged **once**, on its first use (S11). Written **only** by the internal function `lfh.check_override()` from the rules triggers (3.5). No INSERT/UPDATE/DELETE grant to any login.

#### `lfh.play_group_class` (view, `security_invoker = true`)
Class appointments with `seats_taken` (participants `pending` + `confirmed`), `seats_confirmed`, `seats_left`, `waitlist_count`, `below_minimum` (`seats_confirmed < class_min_to_run`; only confirmed seats count, so an unpaid seat never counts toward the minimum, `WAITING §16.61`), `cutoff_passed` (`now() >= class_cutoff_at`), and `needs_decision` (`below_minimum AND cutoff_passed AND status = 'tentative'`). Because it runs with the **caller's** RLS (M2), office users see full counts and a parent would see only their own seats; parents get counts only through `lfh.class_seats()` (4.7). `lfh_worker` reads it for the cut-off job (its own policies give it all class rows) and enqueues the job notice `staff_class_below_minimum` when `needs_decision` becomes true (one of the two job notices `lfh_worker` writes, 3.7).

### 1.6a Payment proofs (§5.22–5.29, ADR 0011, ADR 0012; F1)

**Shape.** Payment belongs to the **seat** (`appointment_participant`), never to the appointment, so one family's payment never touches another family's seat in a Dyad or class (§5.23). Each upload is one `payment` row (the payment record: method, reference, status, who reviewed it, when) with exactly one `payment_proof` row (the image). Retention deletes the image row and keeps the record (§5.27). The website takes no money (§5.22): these tables only hold what the family reports and what staff decided.

#### `lfh.payment`: one row per uploaded proof (the payment record)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK. The API generates it first and inserts **without `RETURNING`**, like appointments (S4) |
| participant_id | uuid | | FK `appointment_participant` ON DELETE RESTRICT. The seat this payment is for. Trigger (3.11): the seat has `payment_required`, is `pending`, its appointment is not `cancelled`, and it has no approved payment yet (`LF032`) |
| uploaded_by_user_id | uuid | | FK `app_user` ON DELETE RESTRICT. The parent who uploaded it in the portal, or the coordinator or admin who added the screenshot a family sent by message or email (ADR 0046 Decision 3, ADR 0047; migration 0016); never a therapist (`42501`, every login). RLS pins it to the actor for both (4.5). Parents read **only** rows where this is themselves (never through `can_see_client`), so the second guardian of the same child and the other Dyad family see nothing; of a staff-added proof on their own seat they read only its status, through `staff_proof_status()` (4.7, ADR 0047 Decision 2) |
| source | `payment_source` | | `portal` (the family uploaded it) or `staff` (a coordinator or admin added it). Set by `payment_insert_guard` from the uploader's role at insert, whatever the statement sent (no column grant); never changes (`payment_guard`, `LF034`). Logged in the change log. The review screen shows "Added by" from it (ADR 0047 Decision 4). Migration 0016 |
| method | `payment_method` | | `gcash`, `bank_transfer`. No cash value exists: payment is online only (§5.23, ADR 0012 Decision 2). A new method needs a clinic decision and an ADR first |
| reference_no | text | null | optional reference number the family types. CHECK `reference_no ~ '^[A-Za-z0-9 -]{1,40}$'` (letters, digits, spaces and dashes only, so it can't hold a sentence). **Redacted** in the change log (1.11), never in API logs, outbox, email or push (§5.27). Set to NULL by `anonymise_family()`; how long it is kept after the image is `WAITING §16.59` |
| status | `payment_status` | | `submitted` (waiting for staff), `approved`, `rejected`, `withdrawn` (the parent took it back before review, §5.29) |
| reject_reason | `payment_reject_reason` | null | `unclear`, `amount_mismatch`, `not_found`, `not_a_payment`, `other_booking` (the designer's list, `design/payment-proof/notes.md`, `NEEDS CLINIC APPROVAL`). No free text (§10.10). CHECK `(status = 'rejected') = (reject_reason IS NOT NULL)` |
| reviewed_by_user_id | uuid | null | FK `app_user` ON DELETE RESTRICT; the coordinator or admin who approved or rejected |
| reviewed_at | timestamptz | null | CHECK `(status IN ('approved', 'rejected')) = (reviewed_at IS NOT NULL AND reviewed_by_user_id IS NOT NULL)` |
| withdrawn_at | timestamptz | null | CHECK `(status = 'withdrawn') = (withdrawn_at IS NOT NULL)` |
| image_deleted_at | timestamptz | null | set when `run_retention()` or `anonymise_family()` deletes the `payment_proof` row. NULL = the image still exists |

Partial unique `(participant_id) WHERE status = 'approved'` (at most one approved payment per seat) and `(participant_id) WHERE status = 'submitted'` (one proof waiting per seat at a time; the family withdraws or waits for a decision before sending another; Q-F1 decided, ADR 0014 Decision 7, `SKILL.md` §5.24).
**Limits (3.11):** at most 3 `payment` rows per seat, counted with the seat row locked (`LF030`). Every row counts, whatever its status and whoever uploaded it (ADR 0047 Decision 3); the one-waiting index is shared by parent and staff uploads too. **`WAITING §16.68`** (clinic Q57): whether a proof withdrawn before review still counts toward the 3 (the designer's assumption, design O3) is the clinic owner's call; until she answers, it counts. If the answer is "it doesn't count", only the count's `WHERE` changes (3.11).
**Final states:** `approved`, `rejected` and `withdrawn` rows never change again, for any login (`LF034`). There is no un-approve path: **`WAITING §16.65`** (project owner with the clinic owner, clinic Q54; design O9). Until decided, staff fix a mistaken approval by cancelling the seat.
**No amount column** (§5.24): the amount is on the screenshot; the amount due comes from `lfh.fee` (1.3a). **No file name** is stored anywhere: the upload DTO doesn't accept one (§5.27).

#### `lfh.payment_proof`: the image, 1:1 with `payment`
| Column | Type | Null | Notes |
|---|---|---|---|
| payment_id | uuid | | PK, FK `payment` ON DELETE RESTRICT |
| content_type | text | | CHECK `content_type IN ('image/png', 'image/jpeg', 'image/webp')`, the type the API found from the first bytes (§5.24) |
| image | bytea | | the decoded file after the API removed the personal-data blocks (§5.24). CHECK `octet_length(image) BETWEEN 1 AND 5242880` (5 MB). CHECK that the first bytes match `content_type` (PNG `\x89504e470d0a1a0a`; JPEG `\xffd8ff`; WebP `RIFF` at byte 1 and `WEBP` at byte 9), a database backstop for the API's own check. `ALTER COLUMN image SET STORAGE EXTERNAL` (already-compressed images; no pointless compression) |
| created_at | timestamptz | | DEFAULT now(). No `updated_at`: the row is write-once |

- **No SELECT grant to any login except `lfh_backup`.** The image is read only through `lfh.payment_proof_image(payment_id)` (4.7): the uploading parent or an office user, never a therapist, and every call writes an `audit.access_log` row, also when denied (§5.26). A later broad grant or a `SELECT *` on `payment` can't return image bytes, because they are not in that table.
- `lfh_app` may INSERT it once, for its own `submitted` payment: a parent's own upload, or an office user's own staff-added payment (RLS 4.5, migration 0016). No UPDATE for any login: an image is never replaced. No DELETE for any login: only `run_retention()` and `anonymise_family()` remove it (definer rights).
- Deferred constraint trigger `payment_needs_image` (3.11): a `payment` row inserted in a transaction must have its `payment_proof` row at commit (`LF033`).
- Not change-logged (1.11): `to_jsonb()` of a 5 MB `bytea` would be built in memory on every insert, and the event is already in the change log through the `payment` row. `audit.column_policy()` still classifies its columns, with `image` redacted, so adding the trigger later can't log the bytes.

### 1.7 AAC screening (`booking-rules.md` section 5)

Flow: family submits `aac_screening_request` → coordinator books an `aac_screening` appointment and links it → therapist marks the participant `attended` → `client_step_done` row for `aac_screening` → AAC Intervention unlocks (its `prerequisite_type_id`). No pass/fail outcome is stored: the screening "helps plan support" (ASHA note in `booking-rules.md`); the gate is "completed".

#### `lfh.aac_screening_request`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| client_id | uuid | | FK `client` ON DELETE RESTRICT |
| guardian_id | uuid | | FK `guardian` ON DELETE RESTRICT (contact person; contact details come from guardian/account, not repeated) |
| submitted_by_user_id | uuid | | FK `app_user` |
| for_whom | `aac_for_whom` | | `my_child`, `myself`, `family_member` |
| age_group | `aac_age_group` | | `child`, `teen`, `adult` |
| communication_methods | `aac_comm_method[]` | | tick-any: `speech`, `sounds`, `gestures`, `pointing`, `pictures`, `device_or_app`, `writing`, `other`. CHECK `cardinality(...) >= 1` |
| uses_aac_tool | boolean | | |
| aac_tool_name | text | null | optional, CHECK length <= 100 |
| preferred_mode | `preferred_mode` | | `online`, `face_to_face`, `either` |
| home_languages | text[] | | CHECK `cardinality(home_languages) BETWEEN 1 AND 6` (`screening_languages_6`, 0025: the SLP's list has 6 choices, spec §11 item 3) |
| note | text | null | optional, CHECK length <= 500; form warns not to type medical details (`NEEDS SLP APPROVAL` wording). Cleared on erasure |
| status | `screening_status` | | `submitted`, `under_review`, `scheduled`, `completed`, `declined`, `withdrawn` |
| screening_appointment_id | uuid | null | FK `appointment` ON DELETE RESTRICT, UNIQUE. CHECK `status NOT IN ('scheduled','completed') OR screening_appointment_id IS NOT NULL`. Trigger: appointment type must be `aac_screening` |
| handled_by_user_id | uuid | null | FK `app_user` (coordinator). Set by the database to the acting office user on each answer; never a free value (`LF018`) |
| version | integer | | default 1, CHECK `>= 1`. Raised by the database on every step except "contacted"; every office action names the version it was made on (0025) |
| close_reason | `aac_close_reason` | null | `family_asked`, `not_reached`, `duplicate`, `other` (ADR 0023). CHECK `screening_close_fields`: set, with `closed_at`, iff `status = 'declined'`. Never in a parent's answer, the outbox payload or an email (§5.31) |
| closed_at | timestamptz | null | set by the database when closed |
| previous_appointment_id | uuid | null | FK `appointment` ON DELETE RESTRICT, index `screening_previous_appointment` (0027). The screening that didn't go ahead (cancelled or no-show), kept when the request goes back to waiting (ADR 0052 follow-ups); the change log keeps every earlier one |

**Rules (migrations 0025-0028, ADR 0052, 2026-12-18).** One open request per child (partial UNIQUE index `screening_one_open` on `client_id` WHERE status IN `submitted`, `under_review`, `scheduled`, 0026; the insert trigger refuses first with the same constraint name, the index catches the race). Insert (`c_screening_insert_rules`, invoker): a request always starts `submitted`, version 1, nothing answered (`LF018`); for a parent on `lfh_app` the child must be visible or the parent's own pending submission and the guardian the actor's (`42501`), the link's relationship must not be `self` and `lfh.aac_may_ask()` true (`LF043`): no open or done request, none closed within `link_refused_shown`, and the client **not 18 or over today in Manila** (§5.32, ADR 0052 Decision 3; no birth date on file counts as a child; someone born on 29 February turns 18 on 1 March). An open request whose child turns 18 stays as it is; `for_whom` and `age_group` are derived from the link and the birth date (teen from `clinic_setting.aac_teen_from_age`, default 13, `OPEN §16.87`; no birth date = child), so `adult` is never written for a parent. Form answers never change on `lfh_app` (`c_screening_answers_fixed`, `LF018`). Steps (`c_screening_transition`, definer, every writer): `submitted → under_review` (contacted); waiting → `scheduled` only with this family's live seat in an `aac_screening` appointment still to come (`LF018`) and a confirmed link (`LF044`); `scheduled → under_review` when that seat is cancelled or no-show (trigger `screening_back_to_waiting` on `appointment_participant`, previous appointment kept); `scheduled → completed` when attended; both look for the child's seat whoever its guardian is now, because an erasure can move the seat to the child's other guardian, and a child with no seat there is refused (`LF018`); waiting → `declined` (with reason) or `withdrawn`. Functions for `lfh_app` (4.7): `aac_may_ask`, `screening_may_book`, `schedule_screening`, `mark_screening_contacted`, `close_screening_request`, `withdraw_screening_request`, `my_closed_screenings`; `withdraw_own_request` also withdraws the child's open screening request (ADR 0052 Decision 13), and `anonymise_family` the erased guardian's own waiting ones (Decision 15, 6.2); a booked one of an erased guardian whose screening is cancelled or missed goes on from `under_review` to `withdrawn` in the same trigger. A parent reads no `declined` row (the reason stays with the clinic); "Closed" is shown from `my_closed_screenings()` (request, child, shown until), for `clinic_setting.link_refused_shown` days.

**A corrected screening (0036, ADR 0053 Decision 6).** "Attended" made "didn't attend" moves the `completed` request: to `completed` with another attended screening of the child that has no request of its own; else to `withdrawn` when the child has another open request (one open request per child) or the guardian was erased (ADR 0052 Decision 15); else to `scheduled` with the screening booked meanwhile, if it still stands; else to `under_review`, the missed screening kept in `previous_appointment_id`. "Didn't attend" made "attended" moves the open request that waited because of this screening to `completed`; a screening booked meanwhile stays booked and is kept as the previous one, so a second correction finds it again. `declined` and `withdrawn` never move. `screening_transition()` lets these steps pass only with a matching seat record.

No diagnoses, history or reports (they belong to the clinical intake, out of scope). `NEEDS COUNSEL REVIEW`: `communication_methods` describes how a person communicates; treat the whole row as sensitive personal information. Every form answer is redacted in the change log (allow-list, 1.11), and `lfh_worker` can read only the row's IDs, status and `previous_appointment_id`.

### 1.8 Teleconsult and consent

#### `lfh.meeting_link`: Zoom links, staff-only (S8, answer A4)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| therapist_id | uuid | null | FK `therapist` ON DELETE CASCADE, UNIQUE. Set = the therapist's **default** link. No row = no online sessions for that therapist until set |
| appointment_id | uuid | null | FK `appointment` ON DELETE CASCADE, UNIQUE. Set = **override** for one appointment |
| url | text | | CHECK `url ~ '^https://[^\s]+$' AND length(url) <= 500`. No host CHECK in the database (§16.16, decided as DM 1.8); the staff screen may warn when the host is not `zoom.us` |
| updated_by_user_id | uuid | | FK `app_user` |

CHECK `num_nonnulls(therapist_id, appointment_id) = 1`. Trigger: an override row only for an `online` appointment; when an appointment changes to `face_to_face` (0005's `appointment_sync`) **or to another therapist** (0015's `appointment_therapist_link`, `SKILL.md` §7.12, ADR 0046 amendment 2), its override row is deleted (SECURITY DEFINER triggers), so after a change of therapist the family gets the new therapist's default link (§7.6).
Why a table and not hidden columns: RLS on this table has **no parent policy at all**, so it fails closed. A later broad `GRANT SELECT` or a `SELECT *` can't expose links, and `therapist` / `appointment` can be read normally (the brief's "keep sensitive fields separate").
Who reads it: therapist (own default + overrides on own appointments), office (all). Parents only through `lfh.join_link()`; `lfh_worker` only through `lfh.meeting_link_for_notification()` (4.8). Changes are in the change log as **host + fingerprint**, never the full URL (S9, 1.11).

The link a parent gets is `coalesce(override, default)`.

#### `lfh.telepractice_consent_text`: versioned wording
`version text` PK (e.g. `2027-01-v1`), `body text` (`NEEDS SLP APPROVAL`; must mention dyad sessions include another family), `approved_by_user_id uuid null` FK `app_user`, `approved_at timestamptz null`. Trigger: `body` can't change once approved; an unapproved version can't become `clinic_setting.current_consent_version`.

#### `lfh.telepractice_consent`: per client, per booking type, per wording version
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| client_id | uuid | | FK `client` ON DELETE RESTRICT |
| booking_type_id | uuid | | FK `booking_type` ON DELETE RESTRICT: consent is asked again "when a new service starts online" (`booking-rules.md` section 6) |
| guardian_id | uuid | | FK `guardian` ON DELETE RESTRICT (person consenting; the `self` guardian for an adult client who manages their own account, `WAITING §16.35`) |
| consent_version | text | | FK `telepractice_consent_text(version)` ON DELETE RESTRICT |
| method | `consent_method` | | `portal` (parent ticked) or `recorded_by_staff` (verbal, coordinator booking on behalf) |
| recorded_by_user_id | uuid | | FK `app_user` |
| consented_at | timestamptz | | DEFAULT now() |
| withdrawn_at | timestamptz | null | NULL = in force. Withdrawal is an UPDATE of this column; no DELETE grant (S2) |

Partial unique `(client_id, booking_type_id, consent_version) WHERE withdrawn_at IS NULL`. Booking check: an online participant needs an in-force consent for that client and booking type **at the current version** (3.4). New wording = new version = parents asked once more.

### 1.9 Notifications outbox and push (ADR 0005, 0006)

#### `lfh.notification`: outbox, one row per message per channel per recipient
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| kind | `notification_kind` | | list in 1.12 |
| channel | `notification_channel` | | `email`, `push`. **No other channel exists** |
| recipient_user_id | uuid | null | FK `app_user` ON DELETE CASCADE (staff notices: `staff_new_request` from the internal triggers and the job notices from `lfh_worker`; auth codes; `recovery_codes_notice`, ADR 0045; `details_changed_notice`, ADR 0055). The worker emails `app_user.email`, except for `change_email_code` and `change_email_notice`, which go to `payload.to` (F6) |
| recipient_guardian_id | uuid | null | FK `guardian` ON DELETE CASCADE (family notices; email to the account email, else `contact_email`; push to `guardian.user_id`'s devices) |
| appointment_id | uuid | null | FK `appointment` ON DELETE CASCADE |
| appointment_revision | integer | null | CHECK `(appointment_id IS NULL) = (appointment_revision IS NULL)` |
| participant_id | uuid | null | FK `appointment_participant` ON DELETE CASCADE. Set for seat-level kinds (`seat_confirmed`, `seat_waitlisted`, `seat_offered`, a family's own cancellation), so a family that cancels, asks again and cancels again within one revision gets both notices (N6). CHECK `participant_id IS NULL OR appointment_id IS NOT NULL` |
| reminder_offset | interval | null | CHECK `(kind = 'reminder') = (reminder_offset IS NOT NULL)` |
| auth_code_id | uuid | null | FK `auth_code` ON DELETE SET NULL |
| link_id | uuid | null | FK `guardian_client_link` ON DELETE CASCADE |
| screening_request_id | uuid | null | FK `aac_screening_request` ON DELETE CASCADE |
| failed_notification_id | uuid | null | FK `notification(id)` ON DELETE CASCADE (M1). Set only on `staff_delivery_failed`: the outbox row whose delivery failed. It is that notice's unique key (`notification_failed_once`, 3.7), so the failed-deliveries job can run any number of times and queue one notice per failed row, recipient and channel. CHECK `(kind = 'staff_delivery_failed') = (failed_notification_id IS NOT NULL)`. Internal BEFORE INSERT trigger `notification_failed_ref_guard`: the referenced row is `failed` and its kind is not `staff_delivery_failed` (no notice about a failed notice), else `23514`. **SECURITY DEFINER**, owned by `lfh_owner` (not subject to RLS, 4.1), `SET search_path = pg_catalog, lfh, pg_temp`, no `EXECUTE` grant (draft 3.3, fourth re-run Low 3). Why definer: section 3's rule that every integrity trigger that reads other rows is SECURITY DEFINER (3.2), so the answer never depends on what the writer's grants and RLS let it see (today `lfh_worker` reads every outbox row, but a narrower worker policy later must not change what the guard decides). Only `lfh_worker` (column grant, 4.6) and `lfh_owner` can set `failed_notification_id` at all; `lfh_auth` and `lfh_app` are stopped by column privileges before the trigger runs. It returns at once when `failed_notification_id` is NULL; it does the lookup only when `session_user = 'lfh_worker'` (the only login `notification_worker_insert` lets write `staff_delivery_failed`) or `session_user = 'lfh_owner'` (migrations and database tests). It tests `session_user`, not `current_user`, because inside a definer function `current_user` is always `lfh_owner`. No internal trigger writes `staff_delivery_failed`. From any other login a set `failed_notification_id` raises `23514` without a lookup, so even if a column grant were widened by mistake, a caller couldn't learn from the error whether some outbox row exists or has failed. It reads only `kind` and `status` of that one row and returns nothing but the unchanged `NEW` |
| payload | jsonb | null | **only** values that can't be read back at send time (§8.8): the plain 6-digit `code`, and for the two change-of-email kinds the address `to` (F6). CHECK `payload IS NULL OR (jsonb_typeof(payload) = 'object' AND (payload - '{code,to}'::text[]) = '{}'::jsonb)`: no other key can exist, so a fee amount, name, file name, reference number or Zoom link can't be copied into it (F11, §5.27, §7.8). CHECK `payload IS NULL OR (payload ? 'to') = (kind IN ('change_email_code', 'change_email_notice'))`. CHECK `status <> 'pending' OR kind NOT IN ('verify_email_code', 'reset_password_code', 'set_password_code', 'change_email_code', 'change_email_notice') OR payload IS NOT NULL` (a pending code or address mail always has what it needs). CHECK `notification_recovery_notice`: `kind <> 'recovery_codes_notice' OR (payload IS NULL AND auth_code_id IS NULL)` (ADR 0045; it never holds a code, a count, an IP address or a device, case 14). CHECK `notification_details_notice` (0040): `kind <> 'details_changed_notice' OR` no payload, code, appointment, link or screening request (ADR 0055 Decision 4: no old or new name or phone can be in it, case 14). NULL once sent, failed or cancelled (the worker clears it at every ending, 3.7). The Zoom link (ADR 0046 Decision 4, `SKILL.md` §7.9; setting on since 0014) is never stored here: it is fetched at send time by `lfh.meeting_link_for_notification()` (S10) |
| not_before | timestamptz | | DEFAULT now(); reminders = start − offset |
| status | `notification_status` | | `pending`, `sending`, `sent`, `failed`, `cancelled` |
| attempts | smallint | | DEFAULT 0. Tries that reached for the mail server (3.7) |
| next_attempt_at | timestamptz | | backoff 1, 5, 15, 60 min, then hourly to 24 h. A kind that carries a code is retried only inside the code's 15 minutes (`SKILL.md` §8.24, 3.7) |
| locked_at | timestamptz | null | set while `sending`; stale (> 10 min) is reclaimed by the next claim (3.7) |
| last_error_code | text | null | short code only (`smtp_550`, `smtp_esocket`, `push_410`; `bad_row` for a row the worker could not use, `no_address` for a family with no address, `expired` for a booking email past its time, 3.7). Never the provider's reply text |
| provider_message_id | text | null | Brevo message id |
| sent_at | timestamptz | null | CHECK `(status = 'sent') = (sent_at IS NOT NULL)` |

CHECKs: `num_nonnulls(recipient_user_id, recipient_guardian_id) = 1`; `num_nonnulls(appointment_id, auth_code_id, link_id, screening_request_id, failed_notification_id) <= 1`; `kind <> 'staff_class_below_minimum' OR appointment_id IS NOT NULL` (M1: the cut-off notice is keyed by its class, `notification_appt_once`); code and change-of-email kinds, and `recovery_codes_notice`, only on `email` (`notification_code_email`); `recovery_codes_notice` among the kinds with `recipient_user_id` set (`notification_staff_or_code`); `notification_recovery_notice` (above); `status <> 'sent' OR payload IS NULL`. Unique keys: 3.7. **Who writes rows (§16.12, R1 accepted):** booking, seat, link and screening notices, **including `staff_new_request`**, are enqueued by internal SECURITY DEFINER triggers in the same transaction as the change (3.7); auth-code and change-of-email emails by `lfh_auth` with the `auth_code` row or the email change; the new recovery codes notice by `lfh_auth` in the statement that deletes the replaced set (1.1, ADR 0045); job notices only (class cut-off `staff_class_below_minimum`, failed deliveries `staff_delivery_failed`) by `lfh_worker` (`SKILL.md` §8.2). `lfh_app` has no INSERT. The public request confirmation is not an outbox row at all (direct send, 1.3a, ADR 0014 Decision 7). Payment-proof events (upload, approve, reject) enqueue **no** notice of their own for now (`WAITING §16.32`: wording and recipients wait on the clinic and designer); approving still sends the ordinary seat confirmation, because it confirms the seat. Text is rendered by the worker from current data; every email has an **explicit preview line** (generic, §8.9), so the greeting with the guardian's name never becomes the inbox preview (R5 accepted). Push text stays generic (FR-37). For a Dyad or class, each family's notices mention only their own child. The worker has no grant on child names (`client`), so no template can name a child; adding one needs an ADR (§16.15).

#### `lfh.notification_preference`
PK `user_id` (FK `app_user` ON DELETE CASCADE), `push_enabled boolean DEFAULT false` (opt-in, FR-38), `push_reminders boolean DEFAULT true`, `push_changes boolean DEFAULT true`. **No email switch** (booking emails always go, ADR 0005). No SMS column.

#### `lfh.push_subscription`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| session_id_hash | bytea | | FK `user_session(id_hash)` ON DELETE CASCADE: sign-out, session expiry, an admin MFA reset, or a new sign-in on the same browser (old cookie, 1.1) deletes the subscription in the DB (ADR 0006, G1, M3); the page re-posts it after the next sign-in. Written only by `lfh.register_push()` (4.7), which checks it is a live session of the actor (and second-factor verified for staff) through the internal helper `lfh.session_is_actors()` (4.3) |
| endpoint | text | | UNIQUE; CHECK `~ '^https://'`. On a shared phone the endpoint moves to the newly signed-in user through `lfh.register_push()` (M3, ADR 0014 Decision 6): it deletes any row with that endpoint, whoever it belonged to, and inserts the actor's row |
| p256dh | text | | |
| auth_secret | text | | |
| device_label | text | null | |
| last_success_at | timestamptz | null | |
| last_failure_at | timestamptz | null | |
| failure_count | smallint | | DEFAULT 0 |

404/410 from the push service deletes the row (worker).

**Registering a subscription (M3, `SKILL.md` §8.22).** `lfh_app` has **no INSERT or UPDATE** on this table; the browser's `POST` goes to `lfh.register_push(session_id_hash, endpoint, p256dh, auth_secret, device_label)` (definer, 4.7). A plain upsert can't work: the endpoint is UNIQUE, and when it still belongs to the previous user of the phone, `ON CONFLICT DO UPDATE` would have `lfh_app` update another user's row, which RLS refuses (and must). The function does the move as the table owner, for the actor's own live session only, so one browser endpoint belongs to at most one user at a time and the previous user gets no push on that device. Parents and staff still read and delete their own rows directly (unsubscribe, 4.5).

#### `lfh.email_delivery_issue`: Brevo bounce/block flags
PK `email` (lowercased), `issue email_issue` (`soft_bounce`, `hard_bounce`, `blocked`, `invalid`), `first_seen_at`, `last_seen_at`, `event_count integer`. Keyed by address so it covers account emails and guardian `contact_email`. The dashboard shows "email not reaching this family, please call".

### 1.10 Privacy requests

#### `lfh.privacy_request`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| kind | `privacy_request_kind` | | `access`, `correction`, `erasure`, `account_deletion` |
| guardian_id | uuid | null | FK `guardian` ON DELETE SET NULL |
| requested_by_user_id | uuid | null | FK `app_user` ON DELETE SET NULL; NULL when received on paper/phone |
| received_at | timestamptz | | |
| identity_checked_by_user_id | uuid | null | FK `app_user` |
| status | `privacy_request_status` | | `received`, `in_progress`, `completed`, `refused` (F14) |
| outcome_code | `privacy_outcome` | null | `anonymised`, `deleted`, `retained_legal_hold`, `access_provided`, `corrected`, `refused` (`NEEDS COUNSEL REVIEW`) (F14). CHECK `(status IN ('completed', 'refused')) = (outcome_code IS NOT NULL)` |
| completed_at | timestamptz | null | CHECK `(status IN ('completed', 'refused')) = (completed_at IS NOT NULL)` |

### 1.11 Audit and access logs (schema `audit`, append-only)

No foreign keys on audit tables, on purpose: rows must survive anonymisation, and the access log must accept IDs from denied probes. People appear only as UUIDs.

#### `audit.change_log`: written only by AFTER triggers
| Column | Type | Null | Notes |
|---|---|---|---|
| id | bigint | | PK, identity |
| occurred_at | timestamptz | | DEFAULT now() |
| txid | xid8 | | DEFAULT `pg_current_xact_id()` |
| actor_user_id | uuid | null | from `app.user_id`; NULL for `lfh_worker`, `lfh_auth` and migrations |
| actor_role | text | | `parent` / `therapist` / `coordinator` / `admin` from `lfh.actor_role()` when `session_user = 'lfh_app'`; **`system`** when `session_user = 'lfh_worker'`; `auth` when `lfh_auth`; `migration` when `lfh_owner` (M1): a migration, an ADR 0033 setup step or the clean-up after a restore (ADR 0058: it voids open invites), and `RELEASE.md` says which. These labels are set from the login, never from a setting |
| db_user | text | | `session_user` |
| request_id | text | null | `app.request_id` |
| table_name | text | | |
| row_id | uuid | null | the row's `id` when it is a uuid (NULL for composite or text keys; key then in the JSON) |
| operation | text | | CHECK `IN ('INSERT','UPDATE','DELETE')` |
| old_row | jsonb | null | **allow-listed values only** (below) |
| new_row | jsonb | null | same |
| changed_columns | text[] | null | every changed column is named, including redacted ones |

Tables with the trigger: `app_user`, `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist`, `meeting_link`, `therapist_booking_type`, `booking_type`, `booking_type_room`, `room`, `clinic_setting`, `fee`, `client_eligibility`, `client_step_done`, `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure`, `appointment`, `appointment_participant`, `booking_override`, `payment`, `aac_screening_request`, `telepractice_consent_text`, `telepractice_consent`, `staff_mfa`, `privacy_request`. Not on high-churn operational tables (`user_session`, `notification`, `push_subscription`, `idempotency_key`, `notification_preference`, `email_delivery_issue`), on `auth_code` / `mfa_recovery_code` (secrets; their events go to `audit.auth_event`), or on `payment_proof` (image bytes; the event is logged on `payment`, 1.6a). A CI test fails if `payment_proof` gets a change-log trigger without `image` in its redacted list.

**Redaction is an allow-list per table (M5).** `audit.log_change()` stores a column's value only if the column is on the table's **logged** list in `audit.column_policy()` (one SQL function next to the trigger, 3.8). Every other column, including any column added later and not yet classified, is stored as `"[redacted]"` (NULL stays NULL) and is still named in `changed_columns`. **Fingerprinted** columns are stored as `{"host": ..., "sha256_12": ...}` (S9). An UPDATE that changes only **ignored** columns writes no row. CI fails if any column of an audited table is not classified in exactly one list.

| Table | Logged with value | Redacted | Fingerprinted / ignored |
|---|---|---|---|
| `app_user` | `id, role, status, email_verified_at, password_changed_at, erased_at, mfa_reset_at, created_at, updated_at` | `email, display_name, password_hash` | ignored: `last_signin_at` |
| `staff_mfa` | `user_id, enrolled_at, created_at, updated_at` | `totp_secret_enc` | ignored: `last_used_step` |
| `guardian` | `id, user_id, created_by_user_id, anonymised_at, created_at, updated_at` | `full_name, contact_email, mobile_phone` | |
| `client` | `id, status, created_by_user_id, anonymised_at, created_at, updated_at` | `given_name, family_name, preferred_name, date_of_birth` | |
| `guardian_client_link` | all columns (IDs, enums, timestamps) | none | |
| `link_invite` | `id, guardian_id, expires_at, failed_attempts, voided_at, consumed_at, consumed_by_user_id, created_by_user_id, created_at` | `code_hash` | |
| `therapist` | `id, user_id, accepts_new_clients, is_active, created_at, updated_at` | `display_name` | |
| `meeting_link` | `id, therapist_id, appointment_id, updated_by_user_id, created_at, updated_at` | none | fingerprinted: `url` |
| `aac_screening_request` | `id, client_id, guardian_id, submitted_by_user_id, status, screening_appointment_id, handled_by_user_id, version, close_reason, closed_at, previous_appointment_id, created_at, updated_at` (the four before the dates: 0025) | `for_whom, age_group, communication_methods, uses_aac_tool, aac_tool_name, preferred_mode, home_languages, note` (every form answer) | |
| `appointment`, `appointment_participant`, `booking_override`, `client_eligibility`, `client_step_done`, `telepractice_consent`, `privacy_request` | all columns (IDs, enums, ranges, timestamps, booleans, counts; no free text). Includes the new `setup_complete_at`, `payment_required` and `session_number` | none | |
| `payment` | `id, participant_id, uploaded_by_user_id, method, status, reject_reason, reviewed_by_user_id, reviewed_at, withdrawn_at, image_deleted_at, created_at, updated_at` | `reference_no` (§5.27) | |
| `payment_proof` (not audited; classified so a later trigger fails closed) | `payment_id, content_type, created_at` | `image` | |
| `fee` | `id, booking_type_id, sort_order, is_active, updated_by_user_id, created_at, updated_at` | `label, amount_php` (§14.5: never in a log) | |
| `booking_type`, `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting`, `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure`, `telepractice_consent_text` | all columns (clinic rules and clinic-authored text, no personal data). Includes `requires_payment` and `program_length` | none | |

So erasure never needs to rewrite an append-only log: names, contact details, dates of birth, form answers and display names are never in it. `NEEDS COUNSEL REVIEW` (O2: is "column changed, value redacted" enough for DPA accountability; S9: is host + fingerprint enough evidence for FR-40).

#### `audit.access_log`: one row per view of a child's record, written by the API in the same transaction
`id bigint` identity, `occurred_at`, `actor_user_id uuid null`, `actor_role text null`, `request_id text null`, `action audit.access_action` (`view`, `list`, `join_link`, `export`), `resource audit.access_resource` (`client`, `appointment`, `guardian_link`, `consent`, `screening`, `eligibility`, `meeting_url`, `payment_proof`, `guardian_contact`), `client_id uuid null`, `appointment_id uuid null`, `payment_id uuid null` (F1; the payment whose image was asked for), `guardian_id uuid null` (draft 3.1; the guardian whose contact details were asked for), `outcome audit.access_outcome` (`allowed`, `denied`, `not_found`). `lfh.payment_proof_image()` writes one `payment_proof` row per call, allowed or not (§5.26); `lfh.guardian_contact()` writes one `guardian_contact` row **per guardian ID asked for**, with that `guardian_id` and its own outcome, so the log shows whose phone and email were read, and denied probes keep only the probed ID (4.7). For denied/not-found the API still commits (a 404 is not a DB error), so the row is kept. `lfh.join_link()` writes its own row and returns NULL on deny instead of raising, so the denied row is never rolled back (S10). Any `client_id` is accepted on insert so denied probes are logged; the policy only pins `actor_user_id` to the actor (N9).

#### `audit.auth_event`: sign-in and account security events
`id bigint` identity, `occurred_at`, `user_id uuid null` (NULL when the email matched no account; no email stored then), `kind audit.auth_event_kind` (list in 1.12), `actor_user_id uuid null`, `request_id text null`. The per-account cool-down (`signin_failed` and `mfa_failed` counted together; a wrong current password in a signed-in re-check is logged as `recheck_failed`, wrong TOTP and wrong recovery codes (sign-in second factor and staff password reset) both as `mfa_failed`; an attempt refused during a cool-down writes one `cooldown_refused` row, which doesn't count: 5 in 15 minutes give 15 minutes, read through `lfh.auth_cooldown_until()`, 1.1; ADR 0015 Decision 2, `SKILL.md` §3.18) and the per-account invite limit (5 `invite_failed` in 24 h) are counts here; `invite_needs_staff` does not count toward the invite limit (F7). No IP addresses (Caddy keeps them 14 days, ADR 0003). Written by `lfh_auth` (sign-in, codes, credentials, `password_set`, `recovery_codes_replaced` for a replaced set of recovery codes (ADR 0045, 1.1; none for the first set), `signout` / `session_revoked` for the user's own sessions, G3, and `phone_recheck_passed` after a right password in the phone-change re-check, with the request's ID, ADR 0055) and by definer functions and the definer trigger (`role_changed`, `status_changed`, `session_revoked` from `kill_sessions_on_change`, `mfa_reset_by_admin`, invite events). `lfh_app` only reads it (office), and has no INSERT.

### 1.12 Enum list

```
lfh.user_role              parent | therapist | coordinator | admin
lfh.user_status            pending_verification | active | disabled | erased
lfh.auth_code_purpose      verify_email | reset_password | set_password | change_email
lfh.idempotency_state      in_progress | done
lfh.client_status          active | inactive
lfh.guardian_relationship  mother | father | grandparent | legal_guardian | other_relative | self | other
lfh.link_status            pending | confirmed | revoked | refused | withdrawn | duplicate   (last three: migration 0019)
lfh.link_revoke_reason     custody_change | entered_in_error | guardian_request | other
lfh.link_answer            done | not_found | changed | withdrawn | answered | match_found |
                           check_required | record_not_found | already_linked      (migration 0020; never stored)
lfh.invite_result          linked | invalid | locked | needs_staff
lfh.booking_mode           parent_self_book | parent_request | coordinator_only
lfh.step_source            attended_appointment | marked_by_staff
lfh.eligibility_basis      after_initial_assessment | after_aac_screening | existing_client | clinical_decision
lfh.time_off_kind          leave | training | holiday | other
lfh.session_mode           online | face_to_face
lfh.appointment_status     pending | tentative | confirmed | cancelled | completed
lfh.participant_status     pending | confirmed | waitlisted | cancelled | attended | no_show
lfh.cancellation_reason    parent_request | clinic_declined | therapist_unavailable | class_below_minimum | client_erased | other
lfh.rule_override_reason   clinical_exception | existing_arrangement | clinic_decision
lfh.override_rule          age | prerequisite | eligibility | duration | class_min_to_run
lfh.aac_for_whom           my_child | myself | family_member
lfh.aac_age_group          child | teen | adult
lfh.aac_comm_method        speech | sounds | gestures | pointing | pictures | device_or_app | writing | other
lfh.preferred_mode         online | face_to_face | either
lfh.screening_status       submitted | under_review | scheduled | completed | declined | withdrawn
lfh.consent_method         portal | recorded_by_staff
lfh.payment_method         gcash | bank_transfer
lfh.payment_status         submitted | approved | rejected | withdrawn
lfh.payment_reject_reason  unclear | amount_mismatch | not_found | not_a_payment | other_booking
lfh.payment_source         portal | staff                                  (migration 0016, ADR 0047)
lfh.notification_kind      booking_received | booking_confirmed | reminder | appointment_rescheduled |
                           appointment_cancelled | seat_confirmed | seat_waitlisted | seat_offered |
                           class_confirmed | class_cancelled | link_confirmed |
                           link_request_update (migration 0019) | screening_update |
                           verify_email_code | reset_password_code | set_password_code |
                           change_email_code | change_email_notice | recovery_codes_notice |
                           details_changed_notice (migration 0038) |
                           staff_new_request | staff_class_below_minimum | staff_delivery_failed
lfh.notification_channel   email | push
lfh.notification_status    pending | sending | sent | failed | cancelled
lfh.email_issue            soft_bounce | hard_bounce | blocked | invalid
lfh.privacy_request_kind   access | correction | erasure | account_deletion
lfh.privacy_request_status received | in_progress | completed | refused
lfh.privacy_outcome        anonymised | deleted | retained_legal_hold | access_provided | corrected | refused
audit.access_action        view | list | join_link | export
audit.access_resource      client | appointment | guardian_link | consent | screening | eligibility | meeting_url |
                           payment_proof | guardian_contact
audit.access_outcome       allowed | denied | not_found
audit.auth_event_kind      signin_ok | signin_failed | lockout_started | signout | session_revoked |
                           code_sent | code_failed | email_verified | password_reset | password_changed |
                           password_set | email_changed | mfa_enrolled | mfa_failed | mfa_reset_by_admin |
                           recovery_code_used | recovery_codes_replaced | recheck_failed | cooldown_refused | role_changed | status_changed |
                           invite_consumed | invite_failed | invite_voided | invite_needs_staff |
                           phone_recheck_passed (migration 0038)
```

ADR 0055 (2026-12-22): `notification_kind` gains `details_changed_notice` and `audit.auth_event_kind` gains `phone_recheck_passed`, in the same four steps as ADR 0045's below: 0038 the values alone, 0039 the unique index `notification_details_once` alone (CONCURRENTLY), 0040 the CHECKs `NOT VALID` with everything else, 0041 the `VALIDATE`s.

Draft 2: `override_rule` lost `booking_window`, `availability` and `first_booking_by_coordinator` (those checks apply to parents only, and staff are never blocked by them, so nothing can be overridden); `invite_result` and the `status_changed` / `invite_*` auth events are new. No migration has run, so this is not an enum change in production.

ADR 0045 (2026-12-11): `notification_kind` gains `recovery_codes_notice` (1.1, 3.7) and `audit.auth_event_kind` gains `recovery_codes_replaced` (1.1, 1.11). Migrations 0001–0009 have run, so these **are** enum changes on live types, made in the part-4 build (`SKILL.md` §12.6), in this order:
1. A migration with only `ALTER TYPE lfh.notification_kind ADD VALUE 'recovery_codes_notice';` and `ALTER TYPE audit.auth_event_kind ADD VALUE 'recovery_codes_replaced';`, and a recovery note instead of a down (PostgreSQL can't drop an enum value; the values are left unused, §12.6). Two `ADD VALUE`s may share a file: neither value is used in it. PostgreSQL 18 runs `ADD VALUE` inside a transaction block, but the new value can't be used until that transaction commits (`ALTER TYPE` docs, Notes). dbmate runs each migration in one transaction, and a multi-statement file sent with `transaction:false` still runs as one implicit transaction (protocol docs, "Multiple Statements in a Simple Query"); so nothing that names the value may share its file.
2. A migration with only `CREATE UNIQUE INDEX CONCURRENTLY notification_recovery_once ...` (3.7), `-- migrate:up transaction:false` (a live table, §12.6; `CONCURRENTLY` can't run in a transaction block, so alone in its file for the same reason). Down: `DROP INDEX CONCURRENTLY`.
3. A transactional migration with the rest: `notification_staff_or_code` and `notification_code_email` replaced with the kind added, and the new `notification_recovery_notice`, each added `NOT VALID` (§12.6); `ALTER POLICY notification_auth_insert` (4.5); `lfh.recovery_codes_notice_guard()` and its two constraint triggers (4.7; the guard names `recovery_codes_replaced`, so it can't be in step 1's file); the CI expected lists (10). Down: the old CHECKs and policy back, the triggers and function dropped (nothing here holds history, §12.13).
4. A migration with the three `VALIDATE CONSTRAINT`s (in its own transaction, so it takes only the weaker lock; inside step 3's transaction the add's lock would be held to the end anyway). Down: nothing to undo.
The worker's pick list and send rules (3.7) are code in `apps/api/src/notifications/`, not migration.

Draft 3.3: `audit.auth_event_kind` gains `recheck_failed` (a wrong current password in a signed-in re-check; counts toward the cool-down) and `cooldown_refused` (an attempt refused during a cool-down; does not count) (ADR 0015 Decision 2, Chief AI; fifth re-run). No migration has run, so these are part of the first enum, not an `ALTER TYPE`.
Draft 3: new enums `idempotency_state`, `privacy_request_status`, `privacy_outcome` (F14), `payment_method`, `payment_status`, `payment_reject_reason` (F1); new values `set_password` (F8), `set_password_code`, `change_email_code` (F6, F8), `payment_proof`, `guardian_contact` (F1, F10), `password_set`, `invite_needs_staff` (F7, F8). Draft 3.1: no enum change (new columns only: `app_user.mfa_reset_at`, `user_session.public_id`, `access_log.guardian_id`). Draft 3.2: no enum change (new column `notification.failed_notification_id`, M1). **`override_rule` gets no `payment` value, ever** (§5.18, ADR 0012 Decision 2): payment is not overridable, so there is nothing to put on the row.

### 1.13 Table count

| Area | Tables |
|---|---|
| Accounts and auth | `app_user`, `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code`, `idempotency_key` (6) |
| People and links | `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist` (5) |
| Booking types and rules | `booking_type`, `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting`, `fee` (6) |
| Eligibility | `client_step_done`, `client_eligibility` (2) |
| Availability | `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure` (3) |
| Appointments and Play Group | `appointment`, `appointment_participant`, `booking_override` (3) + views `play_group_class`, `client_ready_for_dyad` (both `security_invoker`) |
| Payment proofs | `payment`, `payment_proof` (2) |
| AAC screening | `aac_screening_request` (1) |
| Teleconsult and consent | `meeting_link`, `telepractice_consent_text`, `telepractice_consent` (3) |
| Notifications and push | `notification`, `notification_preference`, `push_subscription`, `email_delivery_issue` (4) |
| Privacy | `privacy_request` (1) |
| Audit | `audit.change_log`, `audit.access_log`, `audit.auth_event` (3) |
| **Total** | **39 tables** (draft 2's 36 + `fee`, `payment`, `payment_proof`): 36 in `lfh`, 3 in `audit`; 2 views in `lfh`. No `reports` schema in Launch 2 (N4) |

---

## 2. ER diagram (main tables)

Auth helper tables, settings, outbox details and audit tables are left out for readability.

```mermaid
erDiagram
    APP_USER ||--o| GUARDIAN : "may have"
    APP_USER ||--o| THERAPIST : "may be"
    APP_USER ||--o{ USER_SESSION : "signs in with"
    USER_SESSION ||--o{ PUSH_SUBSCRIPTION : "owns (cascade)"
    GUARDIAN ||--o{ GUARDIAN_CLIENT_LINK : "requests"
    CLIENT ||--o{ GUARDIAN_CLIENT_LINK : "is linked by"
    BOOKING_TYPE |o--o{ BOOKING_TYPE : "prerequisite of"
    THERAPIST ||--o{ THERAPIST_BOOKING_TYPE : "delivers"
    BOOKING_TYPE ||--o{ THERAPIST_BOOKING_TYPE : "delivered by"
    BOOKING_TYPE ||--o{ BOOKING_TYPE_ROOM : "may use"
    ROOM ||--o{ BOOKING_TYPE_ROOM : "allowed for"
    CLIENT ||--o{ CLIENT_ELIGIBILITY : "may book"
    BOOKING_TYPE ||--o{ CLIENT_ELIGIBILITY : "for"
    CLIENT ||--o{ CLIENT_STEP_DONE : "has done"
    BOOKING_TYPE ||--o{ CLIENT_STEP_DONE : "step"
    THERAPIST ||--o{ THERAPIST_WEEKLY_HOURS : "works"
    THERAPIST ||--o{ THERAPIST_TIME_OFF : "is away"
    BOOKING_TYPE ||--o{ APPOINTMENT : "of type"
    THERAPIST ||--o{ APPOINTMENT : "runs"
    ROOM |o--o{ APPOINTMENT : "hosts (face-to-face)"
    APPOINTMENT ||--|{ APPOINTMENT_PARTICIPANT : "has 1..n"
    CLIENT ||--o{ APPOINTMENT_PARTICIPANT : "attends"
    GUARDIAN ||--o{ APPOINTMENT_PARTICIPANT : "family of seat"
    APPOINTMENT_PARTICIPANT ||--o{ BOOKING_OVERRIDE : "overrides logged"
    THERAPIST ||--o| MEETING_LINK : "default link"
    APPOINTMENT ||--o| MEETING_LINK : "override link"
    APPOINTMENT_PARTICIPANT |o--o| CLIENT_STEP_DONE : "completes"
    TELEPRACTICE_CONSENT |o--o{ APPOINTMENT_PARTICIPANT : "covers"
    CLIENT ||--o{ TELEPRACTICE_CONSENT : "for"
    TELEPRACTICE_CONSENT_TEXT ||--o{ TELEPRACTICE_CONSENT : "version"
    CLIENT ||--o{ AAC_SCREENING_REQUEST : "requested for"
    AAC_SCREENING_REQUEST |o--o| APPOINTMENT : "scheduled as"
    APPOINTMENT ||--o{ NOTIFICATION : "triggers"
    GUARDIAN ||--o{ NOTIFICATION : "receives"
    APPOINTMENT_PARTICIPANT ||--o{ PAYMENT : "paid through (max 3)"
    PAYMENT ||--o| PAYMENT_PROOF : "image (until retention)"
    BOOKING_TYPE ||--o| FEE : "priced by"

    BOOKING_TYPE {
        uuid id PK
        text code UK
        smallint min_age_months
        smallint max_age_months
        bool online_allowed
        bool face_to_face_allowed
        smallint min_clients
        smallint max_clients
        booking_mode booking_mode
        uuid prerequisite_type_id FK
        interval cancel_window
    }
    APPOINTMENT {
        uuid id PK
        uuid booking_type_id FK
        uuid therapist_id FK
        uuid room_id FK "required if face_to_face"
        tstzrange slot
        session_mode mode
        appointment_status status
        int revision
    }
    APPOINTMENT_PARTICIPANT {
        uuid id PK
        uuid appointment_id FK
        uuid client_id FK
        uuid guardian_id FK
        participant_status status
        tstzrange slot "copy for client overlap"
    }
    CLIENT {
        uuid id PK
        text given_name
        date date_of_birth
    }
    GUARDIAN {
        uuid id PK
        uuid user_id FK "nullable"
        text full_name
    }
    CLIENT_ELIGIBILITY {
        uuid id PK
        uuid client_id FK
        uuid booking_type_id FK
        uuid granted_by_user_id FK
        timestamptz revoked_at
    }
    CLIENT_STEP_DONE {
        uuid id PK
        uuid client_id FK
        uuid booking_type_id FK
        step_source source
    }
    THERAPIST_TIME_OFF {
        uuid id PK
        uuid therapist_id FK
        tstzrange period "WITHOUT OVERLAPS"
    }
```

---

## 3. Key constraints as SQL

Sketches for review. Final DDL goes into dbmate migrations, each with a `-- migrate:down` section or a written recovery note (§12.2); for tables that hold history it is a recovery note, not a DROP (section 10; `SKILL.md` §12.13, ADR 0015 Decision 1).

### 3.0 Bootstrap, extensions and helper types

**`infra/bootstrap.sql`** (answer A3): run **once** per environment as `postgres`, reviewed like a migration, not a dbmate file. Passwords come from psql variables filled from the server env at run time; they are never in Git. After this script no running service uses the superuser.

```sql
-- infra/bootstrap.sql  (psql -v owner_pw=... -v app_pw=... etc.)
CREATE ROLE lfh_owner  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'owner_pw';
CREATE ROLE lfh_app    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';
CREATE ROLE lfh_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'worker_pw';
CREATE ROLE lfh_auth   LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'auth_pw';
CREATE ROLE lfh_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS   PASSWORD :'backup_pw';
-- lfh_readonly: deferred until someone needs reports (N4, ADR 0003 amended).

CREATE DATABASE lfh OWNER lfh_owner;
\connect lfh
REVOKE CONNECT, TEMPORARY ON DATABASE lfh FROM PUBLIC;              -- S1: no temp schemas for app logins
GRANT CONNECT ON DATABASE lfh TO lfh_owner, lfh_app, lfh_worker, lfh_auth, lfh_backup;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;                          -- default since PG 15; stated anyway
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;        -- GiST equality for uuid and enums
ALTER SYSTEM SET log_statement = 'ddl';                              -- N7 / A5: every DDL in the server log
SELECT pg_reload_conf();
```

Everything else (schemas `lfh` and `audit`, types, tables, functions, grants) is owned by `lfh_owner` and created by dbmate. `lfh_owner` owns the database (so it can create schemas) but is not superuser, so it can't create roles or grant `BYPASSRLS`.

```sql
-- 0001: helper type for local wall-clock ranges
CREATE TYPE lfh.timerange AS RANGE (subtype = time);
```

### 3.1 No double booking: therapist, room, client (DB-enforced)

The participants design keeps therapist and room on the **appointment** row: a Dyad or a class is still one row holding one therapist slot and one room, so the exclusions below work unchanged however many clients it has. The per-client guard lives on the **participant** row.

```sql
-- Therapist: one non-cancelled appointment at any instant.
-- Not WITHOUT OVERLAPS: it has no WHERE clause, so a cancelled row would keep
-- blocking its slot (ADR 0001).
ALTER TABLE lfh.appointment
  ADD CONSTRAINT appointment_therapist_no_overlap
  EXCLUDE USING gist (therapist_id WITH =, slot WITH &&)
  WHERE (status <> 'cancelled');

-- Room: same rule. Online rows have room_id NULL and are outside the predicate.
ALTER TABLE lfh.appointment
  ADD CONSTRAINT appointment_room_no_overlap
  EXCLUDE USING gist (room_id WITH =, slot WITH &&)
  WHERE (room_id IS NOT NULL AND status <> 'cancelled');

-- Client: a child can't hold two overlapping seats. Waitlisted seats don't block
-- (they hold no seat). participant.slot is a trigger-kept copy of appointment.slot.
ALTER TABLE lfh.appointment_participant
  ADD CONSTRAINT participant_client_no_overlap
  EXCLUDE USING gist (client_id WITH =, slot WITH &&)
  WHERE (status IN ('pending', 'confirmed', 'attended', 'no_show'));

-- Time off: no cancelled state, so the PG 18 temporal key fits.
ALTER TABLE lfh.therapist_time_off
  ADD CONSTRAINT time_off_no_overlap UNIQUE (therapist_id, period WITHOUT OVERLAPS);

-- Weekly hours: two range dimensions, so EXCLUDE.
ALTER TABLE lfh.therapist_weekly_hours
  ADD CONSTRAINT weekly_hours_no_overlap
  EXCLUDE USING gist (
    therapist_id WITH =,
    iso_weekday  WITH =,
    lfh.timerange(start_local, end_local) WITH &&,
    daterange(valid_from, valid_to, '[]') WITH &&
  );
```

Keeping the participant `slot` copy correct (the per-client guard depends on it):

```sql
-- BEFORE INSERT OR UPDATE OF appointment_id ON appointment_participant:
SELECT slot INTO NEW.slot FROM lfh.appointment WHERE id = NEW.appointment_id;

-- AFTER UPDATE OF slot ON appointment (SECURITY DEFINER, so it reaches every family's rows):
UPDATE lfh.appointment_participant SET slot = NEW.slot WHERE appointment_id = NEW.id;
```

A reschedule that would make one of the children overlap another of their appointments fails with `23P01` on `participant_client_no_overlap`, inside the same statement, so the whole reschedule rolls back.

- Second parent on the same therapist slot (or the last free room) → SQLSTATE `23P01`, constraint name tells which; the API maps it to `409 {"code":"slot_taken"}` (FR-24).
- Exclusion constraints check the whole index, **not** the rows the user can see under RLS, so a parent is blocked by another family's booking without seeing it.
- **Concurrent booking writers (one lock order).** An exclusion constraint is checked after the new index entry is added. Two transactions that write clashing rows at the same moment can each add their entry and then each wait for the other's uncommitted row ("while checking exclusion constraint"); PostgreSQL then fails one with `40P01` (deadlock) instead of `23P01`, so the API could not give its `409` answer (`slot_taken` or `child_already_booked`, `SKILL.md` §6.11). Seen once in five full runs of case 7 and reproduced on a bare two-column table. So every writer that can clash first takes a transaction-scoped advisory key for what it books, and clashing writers queue there; the loser runs its check after the winner committed and gets `23P01`:
  - `y_lock_appointment_keys` (`lfh.appointment_lock_keys()`, BEFORE INSERT OR UPDATE on `appointment`): the therapist key, then the room key (face to face), when a row enters the two exclusions (insert, out of `cancelled`) or moves (slot, therapist, room).
  - `lfh.lock_booking_clients(client_ids uuid[])` (SECURITY INVOKER, `EXECUTE` for `lfh_app`, 4.7): takes the client keys of the given children in ascending key order, skipping a key the transaction already holds. It is the one place client keys are taken.
  - `y_lock_participant_keys` (`lfh.participant_lock_keys()`, BEFORE INSERT OR UPDATE on `appointment_participant`): calls `lock_booking_clients(ARRAY[client_id])` when a seat enters `participant_client_no_overlap` (new live seat, made live again, its slot copy moves, or, defence in depth, its client changes; Guardian F3). It runs after `participant_set_copies` and the capacity check, which hold the appointment row.
  - `appointment_sync` calls `lock_booking_clients()` with all the appointment's live seats before it moves their slot copies.

  **Lock order for booking writers (per transaction):** appointment row (an UPDATE of an existing appointment, or the seat triggers' `FOR UPDATE`) → therapist key → room key → client keys (ascending). The auth paths (account row first, ADR 0015) take none of these keys. The seat-row exception of 3.2a is unchanged.

  **The database enforces the key order, not only the API (Guardian F1, 2026-12-07).** A client key is per child, not per slot, so two transactions that take the same two children's keys in opposite orders deadlock even when their appointments never overlap (seen every time in a test: a Dyad set up B1-then-A1 while another Dyad of the same pair is rescheduled). So, reading only this backend's own rows of `pg_locks`: `lock_booking_clients()` refuses a new client key that is lower than one the transaction already holds, and `appointment_lock_keys()` refuses a new therapist or room key while the transaction holds any client key, both with SQLSTATE `55000` ("booking keys out of order"; nothing is written, the statement rolls back). A key already held passes (advisory locks are re-entrant). A one-seat booking and a reschedule are always in order. **A write of two or more seats in one transaction** (a staff Dyad or class set-up, promoting several waitlisted seats) **calls `SELECT lfh.lock_booking_clients(<every client it will seat>)` first**, after the appointment INSERT or UPDATE and before the first seat write; writing the seats in ascending `hashtext(client_id::text)` order also works. A `55000` therefore means an API bug: the API logs it and answers a generic 500, never a retry. Not enforced: the order among several therapist or room keys; the API writes one appointment per transaction, and a future series booking (`WAITING §16.30`) must take its therapist keys in ascending order before its first insert.

  The keys are `pg_advisory_xact_lock(hashtext('lfh.booking_key.<therapist|room|client>'), hashtext(id))`: no table read (the trigger functions are SECURITY INVOKER and internal; `lock_booking_clients()` is SECURITY INVOKER with `EXECUTE` for `lfh_app` only, and gives no read path: it takes locks, returns nothing, and reads only the caller's own `pg_locks` rows), released at commit or rollback; two ids with the same hash only queue briefly.

  **What the keys guarantee, and what they don't (Guardian F2).** Two writers that each *enter or move* within an exclusion (a new booking, a seat or appointment made live again, a reschedule, a therapist or room change) queue on the keys, and the loser gets `23P01`. Not covered: a status UPDATE of a row that stays live takes no key (taking one there would reverse the order against `participant_status_sync`, which locks the appointment row after the seat), but the new row version still re-checks the exclusion: a seat moving `pending` → `confirmed` (`approve_payment()`, staff confirm) or an appointment moving `pending` → `confirmed`, at the same moment as a clashing booking of the same child or therapist, can still end in `40P01` in a narrow window. The AFTER rule checks (`participant_rules_guard`, `appointment_override_checks`) also run after the key is taken, so a write they refuse has queued first. So the rule of 3.2a covers **every** booking write: on `40P01` the API retries the transaction once with the same `Idempotency-Key`, and if that retry gets `23P01`, the API maps it by constraint name: `409 slot_taken` for a therapist or room clash, `409 child_already_booked` for a child clash (`SKILL.md` §6.11); otherwise a generic "try again". Booking transactions set no `lock_timeout` of their own (the 2 s of 1.1 is for the auth paths); if one is ever set, a `55P03` while waiting for a key is answered like that `40P01`. The triggers are named `y_` so they run after the BEFORE guards and rule checks: those refusals never queue. Tests: `db/tests/20_case6_concurrent.sh` (6a–6d, including two reschedules at once), `21_case7_concurrent.sh` (7a–7c) and `26_multi_seat_lock_order.sh` (26a–26d: a two-seat Dyad set up in descending key order while another Dyad of the same pair is rescheduled, with and without `lock_booking_clients()` first; the order rules one by one; F3), which count only `23P01` (or the expected `55000`) as the refusal and any `40P01` as a failure.
- **Room choice:** for face-to-face parent bookings the API picks the first allowed free room in the same transaction (slot finder returns only times with at least one free allowed room); if two bookings race for the last room, one gets `23P01` on `appointment_room_no_overlap` → `slot_taken`.
- **Buffers** are not in the constraint: a generated `tstzrange(lower(slot), upper(slot) + buffer)` is impossible because `timestamptz + interval` is STABLE, not IMMUTABLE. The slot finder respects `buffer_after_min`. If the clinic wants hard buffers, add a trigger-maintained `busy` column and move the therapist constraint onto it (C8).

### 3.2 Capacity: Dyad = 2, Play Group = up to capacity, others = 1 (DB-enforced, trigger)

```sql
CREATE FUNCTION lfh.participant_capacity_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt  lfh.appointment;
  v_bt    lfh.booking_type;
  v_cap   integer;
  v_taken integer;
BEGIN
  -- Only seat-holding statuses count. Waitlisted and cancelled rows hold no seat.
  IF NEW.status NOT IN ('pending', 'confirmed') THEN
    RETURN NEW;
  END IF;

  -- Lock the appointment: parallel seat requests for one class/dyad queue here.
  SELECT * INTO v_appt FROM lfh.appointment WHERE id = NEW.appointment_id FOR UPDATE;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  v_cap := coalesce(v_appt.class_capacity, v_bt.max_clients);

  SELECT count(*) INTO v_taken
  FROM lfh.appointment_participant
  WHERE appointment_id = NEW.appointment_id
    AND status IN ('pending', 'confirmed', 'attended', 'no_show')
    AND id <> NEW.id;

  IF v_taken + 1 > v_cap THEN
    RAISE EXCEPTION 'appointment is full' USING ERRCODE = 'LF001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER participant_capacity
  BEFORE INSERT OR UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_capacity_guard();
```

- When a class is full the API inserts the seat as `waitlisted` instead (or the parent sees "full, join the waitlist"). Offering a freed seat = coordinator moves the oldest `waitlisted` row to `pending`/`confirmed`, which re-runs this check.
- **Why SECURITY DEFINER:** statements inside a trigger run under the caller's RLS. Under a parent's RLS the count would see only that family's seats and overfill the class. Every integrity trigger that reads other rows is `SECURITY DEFINER` (owned by `lfh_owner`) with `SET search_path = pg_catalog, lfh, pg_temp` and no `EXECUTE` grant to any login (4.7).

**Minimums** are checked at **set-up** (non-class) or on the **go decision** (class), not as a standing constraint: a class legitimately sits below minimum until its cut-off, and a set-up Dyad goes ahead for the paid family while the other seat is still unpaid or later cancelled (§6.8, ADR 0012 Decision 1).

```sql
-- BEFORE UPDATE OF status ON appointment, when NEW.status = 'confirmed' AND OLD.status <> 'confirmed'
-- (internal, SECURITY DEFINER: it counts every family's seats):
SELECT count(*) FILTER (WHERE status = 'confirmed') INTO v_confirmed
FROM lfh.appointment_participant WHERE appointment_id = NEW.id;
IF NOT v_bt.is_class THEN
  -- Single-client and Dyad: set up once (setup_complete_at, 3.2a) and at least one confirmed seat.
  -- A paid Dyad seat confirms the appointment; the unpaid seat stays pending (ADR 0012 Decision 1).
  IF NEW.setup_complete_at IS NULL OR v_confirmed < 1 THEN
    RAISE EXCEPTION 'appointment not set up or no confirmed seat' USING ERRCODE = 'LF011';
  END IF;
END IF;
-- Classes: the minimum counts confirmed seats only (WAITING §16.61), checked in the AFTER trigger
-- appointment_overrides (3.3) so the office override 'class_min_to_run' can be logged once (3.5).
```

Also on `appointment`: `class_capacity` can't be set below current seat count (`LF012`).
Distinct families (Dyad) is in the participant rules trigger (3.4), so set-up can only be reached with 2 families.

### 3.2a Appointment status follows seat status (F4)

One internal AFTER trigger on `appointment_participant` (`participant_status_sync`, SECURITY DEFINER, path pinned, no grant), fired `AFTER INSERT OR UPDATE OF status`. Since 0036 it also handles a record: the appointment of a recorded, still `pending` seat becomes `confirmed` **with no "confirmed" email and no reminder** and its unsent notices are cancelled; it ends an unsupported step (1.4) and calls `screening_follow_record()` (1.7). The code below is the version of 0005:

```sql
SELECT * INTO v_appt FROM lfh.appointment WHERE id = NEW.appointment_id FOR UPDATE;
SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

IF NOT v_bt.is_class THEN
  -- 1. Set-up: first time the appointment holds min_clients non-cancelled seats.
  IF v_appt.setup_complete_at IS NULL
     AND (SELECT count(*) FROM lfh.appointment_participant p
          WHERE p.appointment_id = v_appt.id
            AND p.status IN ('pending', 'confirmed')) >= v_bt.min_clients THEN
    UPDATE lfh.appointment SET setup_complete_at = now() WHERE id = v_appt.id;
    v_appt.setup_complete_at := now();
  END IF;

  -- 2. Follow (G2): a set-up appointment that is still pending is confirmed as soon as ANY of its
  --    seats is confirmed, whichever statement made that true: a seat confirmed after set-up, or the
  --    set-up itself (second Dyad seat added) when seat A was already confirmed. Deliberately NOT
  --    keyed on NEW.status (draft 3 was, and missed "seat A confirmed before seat B was added").
  --    An AFTER row trigger sees this statement's own row change, so NEW is counted.
  IF v_appt.status = 'pending' AND v_appt.setup_complete_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM lfh.appointment_participant p
                 WHERE p.appointment_id = v_appt.id AND p.status = 'confirmed') THEN
    UPDATE lfh.appointment
    SET status = 'confirmed', confirmed_at = now(), confirmed_by_user_id = lfh.actor_id()
    WHERE id = v_appt.id;                     -- runs the 3.2 check; a refusal rolls everything back
  END IF;

  -- 3. Single-client: cancelling the only seat cancels the appointment (unchanged from draft 2).
END IF;
```

What this gives:
- **Single-client** (`min_clients = max_clients = 1`): the appointment's status is its seat's. Approving a payment proof confirms the seat, and through this trigger the appointment, in one transaction, so `join_link()` (which needs both) works at once (§5.25, §7.4).
- **Dyad:** set up when the second family's seat is added (pending or confirmed). The appointment is confirmed by whichever comes last: set-up, or the first confirmed seat. So if Parent A's seat was paid and confirmed while the Dyad had only one seat, adding Parent B's seat sets it up **and** confirms it in that same statement (G2); `confirmed_by_user_id` is then the actor who added the second seat. The unpaid family's seat stays `pending`: no Join link, no confirmation notice (§6.8). If the unpaid seat is cancelled **before** set-up, the Dyad was never set up and can't be confirmed (the therapist or coordinator re-pairs or cancels, BR §3). If it is cancelled **after** set-up, the paid seat still confirms the appointment.
- **Classes:** unchanged. Seats are confirmed one by one; the class itself goes from `tentative` to `confirmed` only by a coordinator's go decision, with the minimum counted from confirmed seats only (`WAITING §16.61`).
- **Direct staff confirmation** of an appointment still works, through the same 3.2 check (`LF011` when not set up or no seat confirmed).
- **Notices** are queued per seat (3.7): `booking_confirmed` (single-client) or `seat_confirmed` (Dyad, class) when a seat becomes `confirmed`, plus its reminders. Confirming the appointment itself queues nothing for non-class types (no duplicate), and `class_confirmed` for a class go.
- `confirmed_by_user_id` is the actor whose statement confirmed the appointment (the approving coordinator, the parent for an instant self-booking, or the coordinator who added the second Dyad seat).
- **Notice for the late set-up case (G2):** the confirmation notice is per seat and was already queued when seat A was confirmed; confirming the appointment at set-up queues nothing more (no duplicate), as above.

Locks: functions that will touch both rows lock in the order **appointment → seat → payment** (`approve_payment()`, 3.11, takes the appointment row `FOR UPDATE` first). Plain statements can't always follow that order (a seat UPDATE holds the seat before its triggers lock the appointment, while a reschedule holds the appointment before the sync trigger updates its seats). PostgreSQL detects such a rare deadlock and fails one transaction with `40P01`; the API retries that transaction once with the same `Idempotency-Key` (one retry layer) and otherwise returns a generic "try again". Nothing is half-done, because each side is one transaction. Two bookings that clash on a therapist, room or child usually don't end here: writes that enter or move within an exclusion queue on the booking write keys first and the loser gets `23P01` (3.1 "Concurrent booking writers", which also gives the one lock order for those keys and the narrow cases the keys don't cover). This one retry rule covers every booking write: if the retry gets `23P01`, the API maps it by constraint name: `409 slot_taken` for a therapist or room clash, `409 child_already_booked` for a child clash (`SKILL.md` §6.11).

### 3.3 Appointment rules: mode, room, therapist, duration, parent window (DB-enforced, trigger)

```sql
-- Internal trigger function: no EXECUTE grant to any login (trigger functions can't be called directly).
CREATE FUNCTION lfh.appointment_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt lfh.booking_type;
BEGIN
  SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;

  IF NEW.mode = 'online' AND NOT v_bt.online_allowed THEN
    RAISE EXCEPTION 'online not allowed for this booking type' USING ERRCODE = 'LF002';
  END IF;
  IF NEW.mode = 'face_to_face' AND NOT v_bt.face_to_face_allowed THEN
    RAISE EXCEPTION 'face-to-face not allowed for this booking type' USING ERRCODE = 'LF002';
  END IF;

  -- Class columns and 'tentative' only for class types.
  IF v_bt.is_class <> (NEW.class_capacity IS NOT NULL)
     OR (NEW.status = 'tentative' AND NOT v_bt.is_class) THEN
    RAISE EXCEPTION 'class fields only for class booking types' USING ERRCODE = 'LF013';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM lfh.therapist_booking_type t
                 WHERE t.therapist_id = NEW.therapist_id
                   AND t.booking_type_id = NEW.booking_type_id AND t.is_active) THEN
    RAISE EXCEPTION 'therapist does not deliver this booking type' USING ERRCODE = 'LF009';
  END IF;

  -- Room must be allowed for this type, if the type restricts rooms.
  IF NEW.room_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM lfh.booking_type_room r WHERE r.booking_type_id = NEW.booking_type_id)
     AND NOT EXISTS (SELECT 1 FROM lfh.booking_type_room r
                     WHERE r.booking_type_id = NEW.booking_type_id AND r.room_id = NEW.room_id) THEN
    RAISE EXCEPTION 'room not suitable for this booking type' USING ERRCODE = 'LF014';
  END IF;

  -- Parent-only checks. actor_role() is NULL for every login except lfh_app (M1).
  IF lfh.actor_role() = 'parent' THEN
    IF lower(NEW.slot) < now() + v_bt.min_lead_time
       OR lower(NEW.slot) > now() + v_bt.max_advance THEN
      RAISE EXCEPTION 'outside booking window' USING ERRCODE = 'LF005';
    END IF;
    IF NOT lfh.slot_within_availability(NEW.therapist_id, NEW.mode, NEW.slot, NEW.id) THEN
      RAISE EXCEPTION 'outside working hours or during time off' USING ERRCODE = 'LF010';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER appointment_rules
  BEFORE INSERT OR UPDATE OF booking_type_id, mode, status, slot, therapist_id, room_id
  ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_rules_guard();

-- Duration and class minimum can be overridden, and booking_override.appointment_id is a FK,
-- so these two checks run AFTER the row exists (internal, SECURITY DEFINER, same search_path):
--   duration:          IF upper(NEW.slot) - lower(NEW.slot) <> expected length for type + mode THEN
--                        PERFORM lfh.check_override('duration', NEW.override_rules,
--                                                   NEW.rule_override_reason, NULL, NEW.id);  -- LF015
--   class_min_to_run:  on status -> 'confirmed' with too few confirmed seats (3.2)
--                        PERFORM lfh.check_override('class_min_to_run', ...);                  -- LF011
CREATE TRIGGER appointment_overrides
  AFTER INSERT OR UPDATE OF slot, mode, status, override_rules ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_override_checks();
```

The trigger fires only on insert and on changes to these columns, so editing a `booking_type` value later (e.g. a new session length) never invalidates past appointments.
Staff booking outside working hours or the parent window is not blocked (phone bookings), but the app shows a warning; staff never bypass the exclusion constraints.
`lfh.slot_within_availability()` is the `working − blocked` part of section 5 with `slot <@ mr`, excluding the appointment being rescheduled. Internal (no grant).

### 3.4 Participant rules: link, who may book, eligibility, prerequisite (AAC gate), age, consent, distinct families

Runs **AFTER INSERT OR UPDATE** (so override rows can reference the participant row), SECURITY DEFINER.

```sql
CREATE FUNCTION lfh.participant_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_bt   lfh.booking_type;
  v_role text := lfh.actor_role();
  v_dob  date;
  v_age_months integer;
  v_session_date date;
BEGIN
  -- Draft 3.4: this early return is safe only because a seat can't START in another status: from lfh_app an
  -- INSERT is pending / confirmed / waitlisted only, and attended / no_show only follow a live seat
  -- (participant_guard). The waitlist-only-for-classes check and the parent's allowed start status live in
  -- this definer trigger, where the booking type is always visible.
  IF NEW.status NOT IN ('pending', 'confirmed', 'waitlisted') THEN RETURN NULL; END IF;
  SELECT * INTO v_appt FROM lfh.appointment  WHERE id = NEW.appointment_id;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  -- 1. The seat's guardian must have a confirmed link to the client. No override.
  IF NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = NEW.guardian_id AND l.client_id = NEW.client_id
                   AND l.status = 'confirmed') THEN
    RAISE EXCEPTION 'guardian not linked to client' USING ERRCODE = 'LF022';
  END IF;

  -- 2. Who may book (parents only; staff may always book).
  IF v_role = 'parent' THEN
    IF v_bt.booking_mode = 'coordinator_only' THEN
      RAISE EXCEPTION 'this booking type is booked by the clinic' USING ERRCODE = 'LF023';
    END IF;
    IF v_bt.booking_mode = 'parent_request' AND NEW.status = 'confirmed' THEN
      RAISE EXCEPTION 'parents can only request this booking type' USING ERRCODE = 'LF023';
    END IF;
    IF v_bt.rules_approved_at IS NULL THEN
      RAISE EXCEPTION 'booking type not yet open' USING ERRCODE = 'LF023';
    END IF;
    IF v_bt.first_booking_by_coordinator AND NOT EXISTS (
         SELECT 1 FROM lfh.appointment_participant p
         JOIN lfh.appointment a ON a.id = p.appointment_id
         WHERE p.client_id = NEW.client_id AND p.id <> NEW.id
           AND a.booking_type_id = v_bt.id
           AND p.status IN ('confirmed', 'attended')) THEN
      RAISE EXCEPTION 'first session is booked by the clinic' USING ERRCODE = 'LF020';
    END IF;
  END IF;

  -- 3. Eligibility set by the therapist (Parent Coaching, Speech, Play Group, Dyad = "ready for dyad").
  IF v_bt.requires_eligibility AND NOT EXISTS (
       SELECT 1 FROM lfh.client_eligibility e
       WHERE e.client_id = NEW.client_id AND e.booking_type_id = v_bt.id
         AND e.revoked_at IS NULL) THEN
    PERFORM lfh.check_override('eligibility', NEW.override_rules,
                               NEW.rule_override_reason, NEW.id, NULL);    -- LF019
  END IF;

  -- 4. Prerequisite step: Initial Assessment done, or AAC Screening completed (AAC gate).
  IF v_bt.prerequisite_type_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM lfh.client_step_done s
       WHERE s.client_id = NEW.client_id
         AND s.booking_type_id = v_bt.prerequisite_type_id
         AND s.ended_at IS NULL) THEN                                        -- 0036, rule_prerequisite_done()
    PERFORM lfh.check_override('prerequisite', NEW.override_rules,
                               NEW.rule_override_reason, NEW.id, NULL);    -- LF016
  END IF;

  -- 5. Age on the session date (Manila), from date of birth.
  SELECT date_of_birth INTO v_dob FROM lfh.client WHERE id = NEW.client_id;
  v_session_date := (lower(v_appt.slot) AT TIME ZONE 'Asia/Manila')::date;
  v_age_months := (extract(year FROM age(v_session_date, v_dob)) * 12
                 + extract(month FROM age(v_session_date, v_dob)))::integer;
  IF (v_bt.min_age_months IS NOT NULL AND v_age_months < v_bt.min_age_months)
     OR (v_bt.max_age_months IS NOT NULL AND v_age_months > v_bt.max_age_months) THEN
    PERFORM lfh.check_override('age', NEW.override_rules,
                               NEW.rule_override_reason, NEW.id, NULL);    -- LF004
  END IF;

  -- 6. Online: in-force consent for this client and booking type, current wording version.
  IF v_appt.mode = 'online' AND NOT EXISTS (
       SELECT 1 FROM lfh.telepractice_consent c
       WHERE c.id = NEW.telepractice_consent_id
         AND c.client_id = NEW.client_id
         AND c.booking_type_id = v_bt.id
         AND c.withdrawn_at IS NULL
         AND c.consent_version = (SELECT current_consent_version FROM lfh.clinic_setting)) THEN
    RAISE EXCEPTION 'telepractice consent required' USING ERRCODE = 'LF007';   -- no override
  END IF;

  -- 7. Dyad: clients from different families.
  IF v_bt.distinct_families_required AND EXISTS (
       SELECT 1 FROM lfh.appointment_participant p
       WHERE p.appointment_id = NEW.appointment_id AND p.id <> NEW.id
         AND p.status IN ('pending', 'confirmed')
         AND (p.guardian_id = NEW.guardian_id
              OR EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                         WHERE l.client_id = p.client_id AND l.guardian_id = NEW.guardian_id
                           AND l.status = 'confirmed'))) THEN
    RAISE EXCEPTION 'dyad clients must come from different families' USING ERRCODE = 'LF021';
  END IF;

  RETURN NULL;   -- AFTER trigger
END $$;

CREATE TRIGGER participant_rules
  AFTER INSERT OR UPDATE OF status, client_id, guardian_id, telepractice_consent_id
  ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_rules_guard();
```

A companion trigger on `appointment` re-runs the consent check for all active participants when `mode` changes to `online`. The screening-request trigger checks that `screening_appointment_id` points at an `aac_screening` appointment for the same client.
The age, eligibility, prerequisite and who-may-book tests above are written once as internal predicates (`lfh.rule_*`) and called both here and by `lfh.bookable_types()`, so the UI list and this backstop can't drift (A6, 4.9). All trigger functions here are internal: no `EXECUTE` grant to any login.

### 3.5 Staff overrides, stored on the row and logged once (S11, answer A7)

A coordinator who has agreed an exception (for example with the family by phone) sets the override **in the data**:

```sql
-- API, office actor: confirm a seat although the child is 2 months over the age band.
UPDATE lfh.appointment_participant
SET override_rules = '{age}', rule_override_reason = 'clinical_exception', status = 'confirmed'
WHERE id = $1;
```

- `override_rules` and `rule_override_reason` sit on `appointment_participant` (`age`, `prerequisite`, `eligibility`) and on `appointment` (`duration`, `class_min_to_run`). CHECKs (1.6) limit the rules per level and require a reason when the list is not empty.
- Only an office actor may set or change `override_rules` (column guard 3.6, `LF017`). A therapist or parent can't, and `lfh_worker` / `lfh_auth` have no grant on these tables.
- The override survives later changes: a second coordinator confirming the seat next week doesn't fail the age rule again, and nothing is hidden in a transaction setting. Changes to the list are in the change log with values (enum array).

```sql
-- Internal: no EXECUTE grant to any login; called only by the SECURITY DEFINER rule triggers.
CREATE FUNCTION lfh.check_override(p_rule lfh.override_rule,
                                   p_rules lfh.override_rule[],
                                   p_reason lfh.rule_override_reason,
                                   p_participant_id uuid, p_appointment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF p_rule = ANY (p_rules) THEN
    -- First use of this override on this row: log it once (partial unique indexes, 1.6).
    INSERT INTO lfh.booking_override (participant_id, appointment_id, rule, reason, approved_by_user_id)
    VALUES (p_participant_id, p_appointment_id, p_rule, p_reason, lfh.actor_id())
    ON CONFLICT DO NOTHING;
    RETURN;
  END IF;
  RAISE EXCEPTION 'rule % not met', p_rule
    USING ERRCODE = CASE p_rule WHEN 'age'              THEN 'LF004'
                                WHEN 'prerequisite'     THEN 'LF016'
                                WHEN 'eligibility'      THEN 'LF019'
                                WHEN 'duration'         THEN 'LF015'
                                WHEN 'class_min_to_run' THEN 'LF011' END;
END $$;
REVOKE ALL ON FUNCTION lfh.check_override(lfh.override_rule, lfh.override_rule[],
                                          lfh.rule_override_reason, uuid, uuid) FROM PUBLIC;
```

`approved_by_user_id` is NOT NULL, so a first use without a human actor (no `app.user_id`) fails instead of logging an anonymous override.
Never overridable (§5.18): the exclusion constraints, capacity, consent, the guardian–client link, distinct families, and **an approved payment on a seat that needs payment** (ADR 0012 Decision 2). The payment gate (3.11) never calls `check_override()` and never reads `override_rules` or `rule_override_reason`; `override_rule` has no `payment` value and the CHECKs on `override_rules` (1.6) can't hold one. No role, login or reason confirms an unpaid seat. "Booked on behalf" is recorded by `booked_by_user_id` ≠ the guardian's own user, `consent_method = 'recorded_by_staff'` and the change log (FR-30).

### 3.6 Column guards, parent windows and "appointment needs a participant" (DB-enforced)

Guard functions on `appointment` and `appointment_participant` are **SECURITY INVOKER on purpose**: `current_user = 'lfh_app'` means a statement straight from the API; inside a reviewed SECURITY DEFINER function (sync triggers, erasure) `current_user` is `lfh_owner` and the guard lets it through. `lfh_app` can never become `lfh_owner`. The guard trigger name sorts first (`a_guard_...`) so it runs before the other BEFORE triggers.

```sql
-- BEFORE INSERT OR UPDATE ON lfh.appointment  (sketch; SET search_path = pg_catalog, lfh, pg_temp)
IF current_user = 'lfh_app' THEN
  -- Overrides: office only (S11).
  IF NEW.override_rules IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.override_rules END)
     AND cardinality(NEW.override_rules) > 0 AND NOT lfh.is_office() THEN
    RAISE EXCEPTION 'only the clinic office can override a booking rule' USING ERRCODE = 'LF017';
  END IF;

  -- setup_complete_at is written only by the internal sync trigger (3.2a), never by a login.
  IF NEW.setup_complete_at IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.setup_complete_at END) THEN
    RAISE EXCEPTION 'set-up time is set by the database' USING ERRCODE = 'LF018';
  END IF;

  IF lfh.actor_role() = 'parent' THEN
    SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
    IF TG_OP = 'INSERT' THEN                                                   -- S5
      -- Draft 3 (F4): a parent always inserts 'pending'. If the seat may be confirmed at once
      -- (self-book, not start-pending, no payment), the seat is inserted 'confirmed' and the
      -- appointment follows it through the sync trigger (3.2a).
      IF NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.class_capacity IS NOT NULL OR NEW.class_min_to_run IS NOT NULL
         OR NEW.class_cutoff_at IS NOT NULL
         OR cardinality(NEW.override_rules) > 0 OR NEW.rule_override_reason IS NOT NULL
         OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL
         OR NEW.cancelled_at IS NOT NULL
         OR NEW.status <> 'pending' THEN
        RAISE EXCEPTION 'parents may not set this' USING ERRCODE = 'LF018';
      END IF;
    ELSE                                                                       -- UPDATE
      -- Only slot (reschedule) and status -> cancelled, single-client types only.
      IF (to_jsonb(NEW) - '{slot,status,revision,cancelled_by_user_id,cancelled_at,cancellation_reason,updated_at}'::text[])
         IS DISTINCT FROM
         (to_jsonb(OLD) - '{slot,status,revision,cancelled_by_user_id,cancelled_at,cancellation_reason,updated_at}'::text[])
         OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled')
         OR v_bt.max_clients <> 1 THEN
        RAISE EXCEPTION 'parents may not change this' USING ERRCODE = 'LF018';
      END IF;
      IF (NEW.status = 'cancelled' OR NEW.slot IS DISTINCT FROM OLD.slot)
         AND now() > coalesce(OLD.class_cutoff_at, lower(OLD.slot) - v_bt.cancel_window) THEN
        RAISE EXCEPTION 'inside cancellation window, please message the clinic' USING ERRCODE = 'LF006';
      END IF;
    END IF;
  END IF;
END IF;
RETURN NEW;
```

`appointment_participant` has the same shape of guard:
- **Office only:** setting or changing `override_rules` (`LF017`).
- **Every login:** `payment_required` is set by its own BEFORE INSERT trigger and can't change (`LF034`); the confirm gate (3.11) is a separate SECURITY DEFINER trigger that applies to every login, including office and therapists (who may UPDATE seats in their own appointments, 4.5), which is why it is a trigger and not a policy.
- **Parent INSERT:** `status` in `pending` / `waitlisted`, or `confirmed` only when the type is `parent_self_book`, `clinic_setting.parent_bookings_start_pending` is false **and the type does not require payment** (S5, §5.23); `override_rules` empty, `rule_override_reason` NULL, `session_number` NULL. RLS (4.5) already pins `guardian_id`, `booked_by_user_id` and the target appointment (S3). The payment gate refuses a paid seat inserted as `confirmed` anyway, whoever sends it.
- **Parent UPDATE:** only `status` → `cancelled` (+ `cancelled_at`), and only before `coalesce(class_cutoff_at, lower(slot) − cancel_window)` (`LF006`). Anything else `LF018`. This works for a seat a coordinator booked for the family and for the second guardian (S2), because RLS on UPDATE checks `can_see_client`, not who booked.
- **Therapist UPDATE (own appointments):** `status` → `attended` / `no_show` and `session_number` (§5.28); nothing else (`LF018`). Office may change them too.
- A parent can never reschedule or cancel a Dyad or class appointment as a whole (other families).

`payment` has a guard of the same kind (`payment_guard`, SECURITY INVOKER, 3.11): from `lfh_app`, only a parent may change a row, only their own, only `submitted` → `withdrawn` with `withdrawn_at`; every other change from `lfh_app` is `LF034`. Approve and reject happen only inside `approve_payment()` / `reject_payment()` (definer, `current_user = lfh_owner`), and even there a row leaves `submitted` once and never changes again (checked for every login).

**An appointment a parent creates must have a participant (S4).** The parent flow is: `SELECT uuidv7()` → `INSERT INTO lfh.appointment (...)` **without `RETURNING`** → `INSERT INTO lfh.appointment_participant (...)`, one transaction. A deferred constraint trigger closes the gap where a parent inserts an appointment alone (it would block the therapist's slot through the exclusion constraint):

```sql
CREATE FUNCTION lfh.appointment_needs_participant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF (SELECT u.role FROM lfh.app_user u WHERE u.id = NEW.created_by_user_id) = 'parent'
     AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant p
                     WHERE p.appointment_id = NEW.id AND p.status <> 'cancelled') THEN
    RAISE EXCEPTION 'appointment has no participant' USING ERRCODE = 'LF024';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER appointment_needs_participant
  AFTER INSERT ON lfh.appointment
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_needs_participant();
```

The check reads the creator's role from `app_user` (data), not from the session, so it holds whichever login commits. Staff-created appointments (classes, a Dyad time being held) may exist without participants.

### 3.6a Child link requests (0020, ADR 0051)

- **`link_guard`** (from `lfh_app`): a parent only inserts `pending`; nobody updates a waiting or closed request directly; version, answer and identity-check columns are never set by the caller (`LF018`). The functions in 4.7 run as the owner and pass it. Since 0037 every direct insert of a link for a guardian **with an account** is refused (`LF018`), a new child included: only `link_request_to_client()` and `add_family()` make one, with the identity check. (0020 allowed the office one exception, a child it made in the same transaction, with no check. `b_client_created_now` (0020), which refuses any `created_at` from `lfh_app` but the transaction's start, stays.) Also since 0037, an own-contact link (`self`) needs a guardian with the client's name, compared as `child_name_key()` does, and a parent can't ask for one at all (`LF018`; ADR 0054 Decision 11). The functions that answer a request copy its relationship, so with no such request they make no own-contact link; `add_family()` is the only function that does. A link the office inserts names the office user as `requested_by_user_id` (`LF018` otherwise), so the office can never make a row that looks like a parent's request. A request is a waiting link whose `requested_by_user_id` is the guardian's own account **and** the user who added the child (`lock_link_request()`, and the API's list).
- **`b_link_request_limit`**: a parent's request over `clinic_setting.link_requests_per_day` in 24 hours is `LF041`. It locks the guardian row first, so requests sent at once are counted one by one. Withdrawn ones count, edits don't.
- **`link_request_new_version`** (AFTER UPDATE of a child's names or birth date): raises the waiting request's version. If the request was answered meanwhile, a parent's edit fails as a whole (`LF042`), so it never reaches a record the clinic now holds.
- **Lock order for an existing request:** the link row, then the guardian row, then the client row.

### 3.7 Outbox: who enqueues, and unique keys (DB-enforced)

**Who writes outbox rows (§16.12, R1 accepted).** Always in the same transaction as the change:

| Writer | Kinds | Source of the change |
|---|---|---|
| Internal SECURITY DEFINER AFTER triggers on `appointment`, `appointment_participant`, `guardian_client_link`, `aac_screening_request` | every family notice (`booking_*`, `appointment_*`, `seat_*`, `class_*`, `reminder`, `link_confirmed`, `link_request_update`, `screening_update`) and **`staff_new_request`** | the booking, seat, link or screening change itself, whoever made it |
| `lfh_auth` | `verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`, `change_email_notice`; `recovery_codes_notice` (ADR 0045) | the `auth_code` row or the email change, in the same `lfh_auth` transaction; for `recovery_codes_notice`, the statement that deletes the replaced set (1.1), never at first enrolment |
| Internal SECURITY DEFINER AFTER trigger `enqueue_details_changed` on `guardian` (0040) | `details_changed_notice` (ADR 0055) | an account holder's own change of name or phone, through `change_own_name()` / `change_own_phone()`; one per transaction (`notification_details_once`), no payload; not for an office correction |
| `lfh_worker` | job notices only: `staff_class_below_minimum` (class cut-off; `appointment_id` + current `appointment_revision` set), `staff_delivery_failed` (failed deliveries; `failed_notification_id` set). Never `staff_new_request` and never a family notice (policy `notification_worker_insert`, 4.5) | its own jobs (cut-off check, failed deliveries), with `ON CONFLICT DO NOTHING`, so a job run twice queues nothing new (M1) |

- Family notices: one `email` row per recipient always, plus a `push` row when the recipient's `notification_preference.push_enabled` (and the matching kind switch) is on. When a **seat** becomes `confirmed`, one `reminder` row per `clinic_setting.reminder_offsets` value is queued for that seat's family with `not_before = lower(slot) − offset`, plus `booking_confirmed` (single-client) or `seat_confirmed` (Dyad, class). Confirming a non-class appointment through 3.2a adds nothing, so there is no duplicate.
- **`staff_new_request`** is enqueued by the same internal triggers when a parent's statement creates something the office must act on: a seat inserted as `pending` (booking request or class seat request), a `pending` link request, or a new screening request. Recipients: every active `coordinator`; if there is none, every active `admin` (`recipient_user_id`, email always, push per preference). Keyed by the appointment, link or screening request (unique indexes below).
- **Child links (0020, ADR 0051):** `link_confirmed` (a request confirmed, or a direct link) and `link_request_update` (not approved) are queued only when the link's requester is the guardian's own account, so a family linked by invite or added by staff gets none. A withdrawal and a duplicate close queue nothing. An unsent `link_confirmed` is cancelled when its link ends. The rows hold no name, answer or reason; the worker reads only the guardian's name and account.
- **Ended links (0040, ADR 0055 Decision 6, `SKILL.md` §8.25):** `enqueue_one()` queues no family notice (email or push) for a guardian whose link to the notice's client has ended (`link_ended()`: a `revoked` link and no `confirmed` one), whichever trigger calls it; it takes `FOR SHARE` on the pair's confirmed link first, so a notice queued while `end_link()` runs is either seen and cancelled by the end, or waits and sees the link ended. **Lock order, and the deadlock it allows (Guardian run 1, finding 5).** `end_link()` locks the person's waiting AAC requests for the client, then the link, then (`link_end_effects`) their pending notices about the client; a booking of a screening locks the request, the seat, then the link, the same order. But a move of a session (`enqueue_appointment` cancels the older notices first), a seat change or cancellation (`enqueue_participant` cancels the seat's notices first; a cancelled screening seat then locks its request in `screening_back_to_waiting`) and a session record (0036: the seat's notices, then the child's requests) lock a pending notice or a request of that person before they reach `enqueue_one()`'s share lock on the link. So such a writer and an `end_link()` for the same person and client at the same moment can deadlock (`40P01`). It fails safe: PostgreSQL rolls one whole transaction back, nothing is half-done, and the one saved keeps the rule (`enqueue_one()` or `link_end_effects`). Each of these API routes runs in `idempotentWrite()`, which tries a `40P01` once more and then answers `503 try_again` (3.2a). Accepted rather than made cycle-free: the link lock would have to come first in every seat and appointment write, ahead of the booking write keys (3.1), for a race of one office action against one booking change of the same family. Test: `db/tests/44_end_link_deadlock.sh` (forces the interleaving; one rolled back with `40P01`, the try more succeeds, nothing left queued). A link-request notice is judged by its own link: nothing about an ended link, but a request sent again after the end gets its answer (§3.23). The trigger `link_end_effects` cancels the pending notices about the client when a link ends; the worker asks `notification_link_ended()` again just before sending, and `meeting_link_for_notification()` gives no link.
- **Payment proofs get no notice of their own yet** (upload, approve, reject): recipients and wording wait on the clinic and designer (`WAITING §16.32`, ADR 0014 Decision 2). Approving still sends the normal seat confirmation through the seat trigger above.
- Why in the database: a parent's transaction has no INSERT right on `notification` (a parent must not be able to queue messages to other families), and a trigger can't forget a notice. `lfh_app` has no INSERT at all.
- **Change of email (F6):** when the signed-in user asks to change their email, `lfh_auth` inserts the `change_email` code and a `change_email_code` row with `payload = {"code": ..., "to": <new address>}` (the worker can't read `auth_code.new_email`). When the code is confirmed and `app_user.email` changes, the same `lfh_auth` transaction inserts `change_email_notice` with `payload = {"to": <old address>}` (§3.17), because the old address can't be read back after the change. Both share the `auth_code_id`; the unique key includes `kind`, so neither drops the other. Payloads are cleared after sending (§8.8).

ADR 0005 section 8 (amended) key: appointment, **revision**, kind, **reminder offset**, channel, **recipient**. Draft 2 adds `participant_id` for seat-level kinds (N6).

```sql
CREATE UNIQUE INDEX notification_appt_once
  ON lfh.notification (appointment_id, appointment_revision, kind, reminder_offset,
                       participant_id, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT
  WHERE appointment_id IS NOT NULL;

-- Draft 3 (F6): kind added, so change_email_code (new address) and change_email_notice
-- (old address) for the same auth_code both survive.
CREATE UNIQUE INDEX notification_auth_code_once
  ON lfh.notification (auth_code_id, kind, channel)
  WHERE auth_code_id IS NOT NULL;

CREATE UNIQUE INDEX notification_link_once
  ON lfh.notification (link_id, kind, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE link_id IS NOT NULL;

CREATE UNIQUE INDEX notification_screening_once
  ON lfh.notification (screening_request_id, kind, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE screening_request_id IS NOT NULL;

-- Draft 3.2 (M1): one failed-delivery notice per failed outbox row, recipient and channel.
CREATE UNIQUE INDEX notification_failed_once
  ON lfh.notification (failed_notification_id, kind, channel, recipient_user_id)
  WHERE failed_notification_id IS NOT NULL;

-- ADR 0045 (part-4 migration, CONCURRENTLY, 1.12): one new recovery codes notice per account per
-- transaction. created_at is the database's now() (lfh_auth has no INSERT grant on it, 4.6), so the
-- key is "this replacement" and can't be chosen by the writer.
CREATE UNIQUE INDEX CONCURRENTLY notification_recovery_once
  ON lfh.notification (recipient_user_id, kind, channel, created_at)
  WHERE kind = 'recovery_codes_notice';
```

**Every kind falls under a unique key (M1, `SKILL.md` §8.3, §15.9).** The table CHECKs (1.9) make each kind carry its key column, for every writer:

| Kinds | Key column (CHECK or policy) | Unique index |
|---|---|---|
| `booking_*`, `appointment_*`, `seat_*`, `class_*`, `reminder`, `staff_new_request` for a booking or seat | `appointment_id` (+ revision; `participant_id` for seat kinds) | `notification_appt_once` |
| `staff_class_below_minimum` (worker) | `appointment_id` at the current revision (CHECK + `notification_worker_insert`) | `notification_appt_once` |
| `staff_delivery_failed` (worker) | `failed_notification_id` (CHECK + `notification_worker_insert`) | `notification_failed_once` |
| `link_confirmed`, `link_request_update`, `staff_new_request` for a link | `link_id` | `notification_link_once` |
| `screening_update`, `staff_new_request` for a screening | `screening_request_id` | `notification_screening_once` |
| code and change-of-email kinds (`lfh_auth`) | `auth_code_id` (`notification_auth_insert`) | `notification_auth_code_once` |
| `recovery_codes_notice` (`lfh_auth`, ADR 0045) | `recipient_user_id` (CHECK `notification_staff_or_code`) + `created_at` (default `now()`, no INSERT grant) | `notification_recovery_once` |

§10 enqueues every kind twice and expects one row; CI fails if a `notification_kind` value has no such test.

The enqueue triggers insert with `ON CONFLICT DO NOTHING`, so a retried request or a repeated status write is a no-op. On reschedule (revision +1), a trigger cancels older-revision `pending` rows; the worker also skips rows whose revision is no longer current.

Worker pick (ADR 0005), as first sketched. It shows the shape; the statement the worker runs is `CLAIM_DUE` in `apps/api/src/notifications/outbox.sql.ts` (below, "The outbox worker for code emails"):

```sql
WITH due AS (
  SELECT id FROM lfh.notification
  WHERE status = 'pending' AND next_attempt_at <= now() AND not_before <= now()
  ORDER BY next_attempt_at
  LIMIT 20
  FOR UPDATE SKIP LOCKED
)
UPDATE lfh.notification n
SET status = 'sending', locked_at = now(), attempts = n.attempts + 1
FROM due WHERE n.id = due.id
RETURNING n.id, n.kind, n.channel, n.recipient_user_id, n.recipient_guardian_id,
          n.appointment_id, n.appointment_revision, n.participant_id, n.payload;
```

Where the worker gets each address at send time (F6): family notices → the account email of `guardian.user_id`, else `guardian.contact_email` (worker column grants, 4.6); staff notices (`staff_new_request` and the two job notices) and `verify_email_code` / `reset_password_code` / `set_password_code` / `recovery_codes_notice` (ADR 0045) → `app_user.email`; `change_email_code` / `change_email_notice` → `payload.to`. The worker never reads `auth_code`.

**The outbox worker for code emails, as built (ADR 0038, `SKILL.md` §8.24; 2026-12-11).** Code: `apps/api/src/notifications/` (the only module that holds the `lfh_worker` pool, `SKILL.md` §4.9); tests: `apps/api/test/outbox.test.ts`, against a fake SMTP server on the test machine. No migration was needed: no new status, column or grant (ADR 0038 Decision 7).

- **Where it runs.** Inside the API process, only when `MAIL_TRANSPORT` is `smtp`; the API then needs `DB_WORKER_PASSWORD`. With `memory` no pool is opened on `lfh_worker`, rows stay queued, and the API logs `outbox.not_started` once. One pass every 10 seconds, one pass at a time.
- **What it picks.** Only `channel = 'email'` and the five kinds `lfh_auth` writes: `verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`, `change_email_notice`. Every other kind stays `pending` until build plan row 7 (ADR 0038 Decision 2). Part 4 adds the sixth, `recovery_codes_notice` (ADR 0045, below); ADR 0046 step (a) adds the five booking kinds (below).
- **Claim.** One statement that commits on its own: rows that are `pending` and due, **or** `sending` with `locked_at` more than 10 minutes old (a worker that stopped half-way), `FOR UPDATE SKIP LOCKED`, 10 rows at a time, set to `sending` with `attempts + 1`. Two workers never claim the same row. Every closing statement names the claim it closes (`status = 'sending' AND attempts = <the claim's count>`), so a row another worker reclaimed is not closed twice.
- **A row's time.** A row of a kind that carries a code is worked on for **15 minutes from `notification.created_at`**, the same 15 minutes as `auth_code.expires_at` (1.1), because both rows are written in one `lfh_auth` transaction and the worker never reads `auth_code`. `change_email_notice` carries no code and gets the whole §8.6 schedule, 24 hours. The database clock decides, never the API host's.
- **Outcomes** (each ending clears `payload`, §8.8):

  | Found at the claim, or after the try | Sent? | Row ends as | `attempts` |
  |---|---|---|---|
  | Its time ran out, or a newer row replaced its code (below), and it was never tried | no | `cancelled` | 0 |
  | Its time ran out, or a newer row replaced its code, and it was tried before (also a reclaimed `sending` row) | no | `failed`; `last_error_code` of the last try kept | unchanged |
  | The account no longer fits the email (below) | no | `cancelled` | unchanged |
  | The mail server accepted it | yes | `sent`, `sent_at` set, `last_error_code` cleared | counts the try |
  | SMTP `5xx` | no | `failed` at once, `last_error_code` such as `smtp_550` | counts the try |
  | SMTP `4xx`, no connection, a timeout | no | `pending` again, `next_attempt_at` = now + 1, 5, 15, 60 minutes, then hourly (§8.6), **if that next try still falls inside the row's time**; otherwise `failed` now | counts the try |

  `attempts` counts tries that reached for the mail server; a claim that sent nothing gives its count back. A sending-limit refusal is whatever its reply class is (ADR 0038 Decision 6).
- **A newer request replaces the code** (Guardian run 1, finding 1). Asking for a new code makes the earlier live code of that purpose unusable (`CONSUME_LIVE_CODE`, 1.1), but the earlier outbox row is not touched by `lfh_auth` (it has no UPDATE on the outbox). So the worker skips a code row when **a newer outbox row of the same kind exists for the same `recipient_user_id`**, whatever that newer row's status: two requests inside one pass, or "send again" during an outage, email only the newest code. It reads only the outbox for this, never `auth_code`. "Newer" is by `id` (uuidv7, made at insert, after the account row is locked), not `created_at` (the transaction's start time). The rule covers the four code kinds, `change_email_code` included (a second change request replaces the first code even when it names another address). It does not cover `change_email_notice`: it carries no code, and each notice tells an old address about its own change, so two notices both go.
- **Checked twice** (Guardian run 1, finding 3). "Time ran out" and "replaced" are decided in the claim statement and again, for each row, in the statement that reads the account just before its send (`BEFORE_SEND`), so a row that waited behind slow sends in its batch is judged as things are at that moment. What remains is the instant between that statement and the mail server's answer (one SMTP exchange, bounded by the mailer's timeouts).
- **The account still fits the email** (ADR 0038 Decision 3), read just before sending from the columns the worker may read (`role`, `status`, 4.6):

  | Kind | Sent only if the account is |
  |---|---|
  | `set_password_code` | `pending_verification` and not a `parent` (a staff account still unclaimed) |
  | `reset_password_code`, `change_email_code` | `active` |
  | `verify_email_code` | `pending_verification` and a `parent` (ADR 0072) |
  | `change_email_notice` (no code) | anything but `erased` |
  | `recovery_codes_notice` (no code; part 4, ADR 0045) | anything but `erased` |

  **Why `role` and `status` are enough for "still unclaimed"** (the point the earlier draft left open, since the worker has no grant on `password_hash`): a `set_password_code` row can only be queued for an account that is `pending_verification`, not a parent and has no password (policy `auth_code_auth_insert`, migration 0009). From there only `lfh_auth` can write a password (4.6), and its statements give such an account one in one way only: the `set_password` code is consumed, which sets `password_hash` **and** `status = 'active'` in one statement (1.1; the reset and change statements act only on an `active` account). `app_user_guard` lets `lfh_auth` change a status only that way. This is a rule of the auth module's statements: no constraint forbids a password on a staff account that is still `pending_verification`. The undo step makes it `disabled` (ADR 0034). An admin can change its role or status. Each of these changes `role` or `status`, which the worker reads. So a staff account that is still `pending_verification` still has no password. This rests on 1.1's one-statement rule for consuming the code; the statement that does it is not built yet (part 4 of the first staff sign-in) and must keep it. If it did not, the worker would at worst email a code that the consuming statement must refuse anyway (it checks for no password itself).
- **Addresses** are as in the paragraph above: `app_user.email`, or `payload.to` for the two change-of-email kinds. The worker checks that `payload.code` is six digits and that an address from `payload` is one plain address before using it; a row that fails that check ends `failed` with `last_error_code = 'bad_row'` and nothing sent.
- **`last_error_code`** holds `smtp_<reply code>` (`smtp_451`, `smtp_550`), or `smtp_<nodemailer code in lower case>` when the server gave no reply (`smtp_esocket`, `smtp_etimedout`), or `bad_row`. Never the reply text, which can quote the address (`SKILL.md` §10.8).
- **Counts (§8.7).** In memory since start-up: sent, failed, retries, cancelled. The API logs one line per row (`outbox.sent`, `outbox.retry`, `outbox.failed`, `outbox.cancelled`: row ID, kind, tries, short code) and `outbox.stats` every 5 minutes with those counts, the number of code emails still unsent and the age of the oldest. No endpoint exposes them. The 30-minute reminder alert belongs to row 7.
- **The new recovery codes notice (ADR 0045; built with part 4, a code change here, no worker grant).** The worker adds `recovery_codes_notice` to the kinds it picks and treats it like `change_email_notice`, because it carries no code:
  - **Only where email is sent:** with `MAIL_TRANSPORT=memory` nothing claims it and the row stays `pending` (as for the code kinds); nothing is sent on that environment (ADR 0045 Consequences).
  - **Its time is the §8.6 schedule, not §8.24.** §8.24 ("only while the code can still be used") is about code emails; this row has no code. It is worked on for **24 hours from `notification.created_at`**, with the 1, 5, 15, 60 minutes then hourly backoff (§8.6). A temporary error (`4xx`, no connection, a timeout) is retried while the next try falls inside the 24 hours, else it ends `failed`; SMTP `5xx` ends it `failed` at once; both keep `last_error_code`, and a `failed` row is what the staff dashboard's failed list and, with row 7, `staff_delivery_failed` show (§8.6). Not tried within 24 hours (for example a server switched from `memory` to `smtp` later): `cancelled`, not sent late. Its `payload` is already NULL, so the §8.8 clearing changes nothing, and `run_retention()`'s 1-day cancel (it looks for a payload, 6.1) leaves it to the worker.
  - **Not replaced by a newer row.** Each notice tells of its own replacement, so two replacements send two notices (as `change_email_notice`).
  - **The account still fits:** anything but `erased` (as `change_email_notice`): a notice about a security change should reach her even if the office disabled the account or reset her second factor meanwhile.
  - **Address:** `app_user.email`, read just before the send. A row whose `payload` is not NULL ends `failed` with `bad_row` and nothing sent (it can't happen past the CHECK; the worker checks anyway, as for the other kinds).
  - **Logs:** the per-row lines as above (row ID, kind, tries, short code); never the address.
- **Not built here** (row 7): `provider_message_id` (the `Mailer` interface returns nothing), the Brevo webhook and `email_delivery_issue`, `staff_delivery_failed`, push, the external 30-minute reminder alert, and every kind not named in this section (`seat_offered`, `seat_confirmed`, `class_cancelled`, `staff_*`, `link_*`, `screening_*`).

**The booking emails, as built (ADR 0046 step (a), `SKILL.md` §8; 2026-12-12).** Code: `apps/api/src/notifications/booking-emails.ts` (wording, `design/booking-emails/spec.md` E1-E75), `manila-time.ts`, and the worker; tests: `apps/api/test/booking-emails.test.ts`, `db/tests/28_case3_email_link.sql`.

- **What it picks.** `channel = 'email'` rows of `booking_received`, `booking_confirmed`, `appointment_rescheduled`, `appointment_cancelled` and `reminder` that are due (`next_attempt_at <= now()`, which for a reminder is never before its `not_before`), in their own claim after the code emails. These rows are queued by 0006's triggers only (3.7 writer table); the worker adds none.
- **Reminders** are queued by `enqueue_reminders` when a seat is confirmed or a confirmed seat's appointment moves: one row per entry of `clinic_setting.reminder_offsets` (default 24 hours, `NEEDS CLINIC APPROVAL`), `not_before = start − offset`. Nothing in code holds the offset. The unique key `notification_appt_once` (with `reminder_offset` and the revision) keeps one per seat, offset and revision (FR-39); an older revision's pending rows are cancelled by the reschedule trigger (§8.4).
- **Read just before the send** (`BOOKING_BEFORE_SEND`, worker columns of 4.6 only): the row's own seat and appointment (status, mode, slot, revision, cancellation reason), the booking type's `name` and `cancel_window`, the guardian's `full_name` and `contact_email`, and through `guardian.user_id` the account's `email`, `role` and `status`. Never `client`, `meeting_link` or `payment*`.
- **Past its time** (more than 24 hours after it was due, `greatest(created_at, not_before)`): a received, confirmation, changed-time or cancellation email ends `failed` with `last_error_code = 'expired'`, tried or not, so the clinic sees it on the failed list and tells the family (§8.6, §8.15); a reminder ends `cancelled` if never tried (else `failed` with its last code), so it is never sent a day late.
- **Skipped, not sent** (ended `cancelled` if never tried, else `failed` with the last code kept): an older revision than the appointment's (§8.4); a row whose seat or appointment no longer matches the email (a "received" email for a seat already confirmed, a confirmation or reminder for a seat no longer confirmed, a cancellation for a seat not cancelled); any but a cancellation once the session has begun.
- **Every cancellation is emailed**, whatever the reason (§8.1); a reason with no lead of its own (`client_erased`, `class_below_minimum`, any other) gets the neutral E68. An erased family is not emailed in practice: `anonymise_family()` cancels the family's pending rows in the same transaction, and a row that still reached the worker finds no address (`no_address`).
- **Address:** the account email when the guardian has an account that is not erased, else `guardian.contact_email`; neither = `failed` with `no_address` and nothing sent, so the clinic sees it in the failed list. **"Has an account"** (the "Open in portal" link, `SKILL.md` §8.10) = `guardian.user_id` set and that account an `active` parent.
- **Staging list (ADR 0043):** checked before the Zoom link is read; an unlisted address ends `cancelled` (`not_on_staging_list`), nothing sent.
- **The Zoom link** comes only from `meeting_link_for_notification()` (4.7), for an online confirmation, reminder or changed-time email, and only if it is one `https://` address of at most 500 characters; it is held in memory for the one send. Never in `payload`, a subject, the preview line or a log (§7.8).
- **Time** follows §8.6: 24 hours from when the row is due, backoff 1, 5, 15, 60 minutes then hourly; SMTP `5xx` ends it `failed` at once. A booking row's `payload` must be NULL; one that isn't ends `failed` with `bad_row`.
- **Counts (§8.7):** `outbox.stats` now counts only due rows as unsent, ages them from when they were due, and adds `lateReminders`, the reminders more than 30 minutes past due and still unsent. The alert on it is row 7.
- **Logs:** row ID, kind, tries, short code; never an address, a name, a service or the link (§10.8).
- **Switching `memory` to `smtp`.** Code emails queued more than 15 minutes earlier are ended as `cancelled` on the first pass, not sent late. Where no worker runs (`memory`), nothing ends them today: `lfh.run_retention()` (6.1) would end and clear any that are a day old, but nothing calls it until the nightly job exists (build plan row 7). Until then, queued code rows on a `memory` server keep their plain codes (all dead after 15 minutes, 1.1).

Sending happens after commit (no network call inside a transaction). Worst case is at-least-once: a crash after Brevo accepted but before `sent` is recorded resends once. Accepted: a rare duplicate email, never a lost reminder.

### 3.8 Append-only audit tables and the change-log trigger

```sql
REVOKE ALL ON ALL TABLES IN SCHEMA audit FROM PUBLIC;
GRANT INSERT, SELECT ON audit.access_log TO lfh_app;            -- RLS: insert as self; office reads
GRANT SELECT         ON audit.auth_event TO lfh_app;            -- RLS: office reads. No INSERT (G3): sign-out
                                                                --      and session events are written by lfh_auth
GRANT INSERT, SELECT ON audit.auth_event TO lfh_auth;           -- inserts and counts (cool-down, invites, sign-out)
GRANT SELECT ON audit.change_log TO lfh_app;                    -- RLS: office only
-- No UPDATE, DELETE or TRUNCATE for any login. change_log rows come only from audit.log_change().
-- lfh_worker has no grant on audit tables; its changes are logged by the trigger (owner rights).

CREATE FUNCTION audit.block_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$     -- S1: path pinned
BEGIN
  -- The only allowed DELETE: lfh.run_retention(), i.e. definer rights (current_user = lfh_owner)
  -- inside an lfh_worker session, with the purge flag that run_retention() sets.
  IF TG_OP = 'DELETE'
     AND current_user = 'lfh_owner'
     AND session_user = 'lfh_worker'
     AND current_setting('audit.retention_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit.% is append-only (% refused)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'LF900';
END $$;

CREATE TRIGGER change_log_append_only
  BEFORE UPDATE OR DELETE ON audit.change_log
  FOR EACH ROW EXECUTE FUNCTION audit.block_mutation();
CREATE TRIGGER change_log_no_truncate
  BEFORE TRUNCATE ON audit.change_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit.block_mutation();
-- same pair on audit.access_log and audit.auth_event
```

The change-log trigger with the allow-list (M5, S9):

```sql
-- The allow-list, one place (table in 1.11). A table with no entry gets NULL lists, so every value is
-- redacted (fails closed).
CREATE FUNCTION audit.column_policy(p_table text,
                                    OUT logged text[], OUT redacted text[],
                                    OUT fingerprinted text[], OUT ignored text[])
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT v.logged, v.redacted, v.fingerprinted, v.ignored
  FROM (VALUES
    ('app_user', '{id,role,status,email_verified_at,password_changed_at,erased_at,created_at,updated_at}'::text[],
                 '{email,display_name,password_hash}'::text[], '{}'::text[], '{last_signin_at}'::text[]),
    ('meeting_link', '{id,therapist_id,appointment_id,updated_by_user_id,created_at,updated_at}',
                     '{}', '{url}', '{}'),
    ('client', '{id,status,created_by_user_id,anonymised_at,created_at,updated_at}',
               '{given_name,family_name,preferred_name,date_of_birth}', '{}', '{}'),
    ('payment', '{id,participant_id,uploaded_by_user_id,method,status,reject_reason,reviewed_by_user_id,
                  reviewed_at,withdrawn_at,image_deleted_at,created_at,updated_at}',
                '{reference_no}', '{}', '{}'),                                   -- §5.27
    ('payment_proof', '{payment_id,content_type,created_at}', '{image}', '{}', '{}'),   -- not audited; fails closed
    ('fee', '{id,booking_type_id,sort_order,is_active,updated_by_user_id,created_at,updated_at}',
            '{label,amount_php}', '{}', '{}')                                    -- §14.5
    -- ... one row per audited table, exactly as in 1.11
  ) AS v(tbl, logged, redacted, fingerprinted, ignored)
  WHERE v.tbl = p_table
$$;

CREATE FUNCTION audit.redact(p_row jsonb, p_logged text[], p_fingerprinted text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT jsonb_object_agg(e.k,
    CASE
      WHEN e.k = ANY (p_logged) OR e.v = 'null'::jsonb THEN e.v
      WHEN e.k = ANY (p_fingerprinted) THEN jsonb_build_object(
             'host',      substring(e.v #>> '{}' FROM '^https://([^/:?#]+)'),
             'sha256_12', left(encode(sha256(convert_to(e.v #>> '{}', 'UTF8')), 'hex'), 12))
      ELSE to_jsonb('[redacted]'::text)          -- unknown or personal: value never stored
    END)
  FROM jsonb_each(p_row) AS e(k, v)
$$;

CREATE FUNCTION audit.log_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  p         record;
  v_old     jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_new     jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_changed text[];
  v_role    text;
  v_id      text;
BEGIN
  SELECT * INTO p FROM audit.column_policy(TG_TABLE_NAME);
  SELECT array_agg(k ORDER BY k) INTO v_changed
  FROM jsonb_object_keys(coalesce(v_new, v_old)) AS k
  WHERE TG_OP <> 'UPDATE' OR v_new -> k IS DISTINCT FROM v_old -> k;
  IF TG_OP = 'UPDATE' AND (v_changed IS NULL OR v_changed <@ coalesce(p.ignored, '{}')) THEN
    RETURN NULL;                                      -- only ignored columns changed
  END IF;

  v_role := CASE session_user
              WHEN 'lfh_app'    THEN lfh.actor_role()
              WHEN 'lfh_worker' THEN 'system'
              WHEN 'lfh_auth'   THEN 'auth'
              ELSE 'migration' END;                   -- from the login, never from a setting (M1)
  IF session_user = 'lfh_app' AND v_role IS NULL THEN
    RAISE EXCEPTION 'app.user_id / app.role not set' USING ERRCODE = 'LF901';
  END IF;

  v_id := coalesce(v_new, v_old) ->> 'id';
  INSERT INTO audit.change_log (actor_user_id, actor_role, db_user, request_id, table_name,
                                row_id, operation, old_row, new_row, changed_columns)
  VALUES (lfh.actor_id(), v_role, session_user, nullif(current_setting('app.request_id', true), ''),
          TG_TABLE_NAME,
          CASE WHEN v_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v_id::uuid END,
          TG_OP,
          audit.redact(v_old, p.logged, p.fingerprinted),
          audit.redact(v_new, p.logged, p.fingerprinted),
          v_changed);
  RETURN NULL;
END $$;
-- audit.column_policy, audit.redact, audit.log_change, audit.block_mutation: no EXECUTE grant to any login.
```

CI check for the allow-list (M5): every column of every audited table appears in exactly one of `logged`, `redacted`, `fingerprinted`, `ignored`:

```sql
SELECT c.table_name, c.column_name
FROM information_schema.columns c
JOIN unnest(:audited_tables::text[]) AS t(name) ON t.name = c.table_name
CROSS JOIN LATERAL audit.column_policy(c.table_name) p
WHERE c.table_schema = 'lfh'
  AND (  (c.column_name = ANY (coalesce(p.logged, '{}')))::int
       + (c.column_name = ANY (coalesce(p.redacted, '{}')))::int
       + (c.column_name = ANY (coalesce(p.fingerprinted, '{}')))::int
       + (c.column_name = ANY (coalesce(p.ignored, '{}')))::int) <> 1;
-- must return 0 rows (the CI job runs as lfh_owner, which can execute the function)
```

Residual risk: `lfh_owner` can still `DROP` or `DISABLE TRIGGER` (DDL). Controls: DDL only through reviewed migrations and the restore of a backup into an empty database (ADR 0058), `log_statement = 'ddl'` writes every DDL to the server log (N7, A5; no event trigger, which would need superuser), and dbmate's `schema_migrations` table. `lfh.booking_override` has no write grant for any login (trigger-only).

### 3.9 What is enforced where

| Rule | Where | Why |
|---|---|---|
| No therapist / room overlap (ignoring cancelled) | **DB** exclusion on `appointment` | FR-24, concurrency |
| No client in two overlapping seats | **DB** exclusion on `appointment_participant` (slot copy kept by trigger) | coordinator request; concurrency |
| Face-to-face has a room, online has none | **DB** CHECK | coordinator request 7 |
| Room allowed for the booking type | **DB** trigger | Play Group room (S6) |
| No overlapping time off, weekly hours, closures | **DB** `WITHOUT OVERLAPS` / exclusion | |
| Slot shape, enums, status ⇔ timestamps, URL format, lowercased email | **DB** CHECK | |
| Max clients (1 / Dyad 2 / class capacity) | **DB** trigger + row lock | concurrency |
| Dyad set up only with 2 (`setup_complete_at`); a pending non-class appointment is confirmed as soon as it is set up and holds any confirmed seat (G2); class go only at min of confirmed seats (override on the row, logged) | **DB** triggers (3.2, 3.2a) | §6.8, ADR 0012 D1, `WAITING §16.61` |
| A seat that needs payment is confirmed (or marked attended / no-show) only with an approved payment; never overridable; every login | **DB** SECURITY DEFINER gate trigger (3.11) | §5.18, §5.23, case 16 |
| Approving a proof confirms that seat (and a single-client appointment) in the same transaction; a refused confirm rolls the approval back | **DB** `approve_payment()` (3.11, 4.7) | §5.25, §16.63 |
| At most 3 proofs per seat (seat row locked; a withdrawn one counts, `WAITING §16.68`); one waiting at a time; one approved; image ≤ 5 MB, PNG / JPEG / WebP by first bytes; final states never change (no undo, `WAITING §16.65`) | **DB** trigger + partial uniques + CHECKs + guard (1.6a, 3.11) | §5.24, §5.25 |
| Parent sees only own uploads; image only via `payment_proof_image()` (logged); no therapist, worker or auth access; no DELETE | **DB** RLS, grants, definer function | §5.25, §5.26, §5.29, cases 13, 15 |
| Fee amount never in the outbox payload | **DB** CHECK on `payload` keys (1.9) | §14.5 |
| Therapists don't see guardian phone or email | **DB** column grants + `guardian_contact()` | `WAITING §16.23` |
| Dyad clients from different families | **DB** trigger | |
| Seat guardian linked to the client | **DB** trigger + RLS | |
| Mode allowed per type; therapist delivers type; duration | **DB** trigger (duration overridable) | FR-23, FR-25 |
| Who may book (self / request / coordinator-only; first AAC Intervention by coordinator) | **DB** trigger | FR-25 |
| Eligibility ("ready for dyad" included), prerequisite step (AAC gate), age on session date | **DB** trigger (overridable via `override_rules`, logged once) | booking-rules section 2, Q13 |
| Online needs consent at current version for that type | **DB** trigger | FR-26 |
| Parent booking window, working hours | **DB** trigger, parents only | staff need phone flexibility |
| Parent cancel/reschedule window; which columns a parent may set or change (INSERT and UPDATE) | **DB** column guard trigger | FR-27, S5 |
| Parent bookings start `pending` when `clinic_setting.parent_bookings_start_pending` | **DB** column guard (draft 1 left this to the app) | Q14, S5 |
| A child link request is answered once, for the version the office saw; a new confirmed link to a held child only with the identity check; requests per account per day | **DB** functions, guard and trigger (3.6a; `LF018`, `LF041`, `LF042`) | ADR 0051, §3.22, §3.23 |
| Birth date not in the future | **DB** trigger | My children spec §3 |
| Attendance only from the session's start, never without the approved payment; a recorded seat is only corrected; a recorded session isn't moved or cancelled | **DB** triggers, every login (1.6; `LF045`, `LF031`, `LF046`) | §5.33, §5.23, ADR 0053; concurrency |
| A step and an AAC request follow a corrected record; old rows kept | **DB** `participant_status_sync` (1.4, 1.7) | §5.33, §4.20, ADR 0053 |
| Parent adds a seat only to their own new appointment or an open class | **DB** RLS `WITH CHECK` + `parent_may_join_appointment()` | S3 |
| An appointment a parent creates has a participant at commit | **DB** deferred constraint trigger (`LF024`) | S4 |
| No one changes their own role, status, user link, `is_active`; credentials only via `lfh_auth` | **DB** column grants + guard triggers | M4 |
| Overrides only by office, stored on the row | **DB** CHECK + column guard + trigger | S11 |
| Parent link requests only for children they added | **DB** RLS `WITH CHECK` | S6 |
| Invite code: 72 h, 5 tries per invite and per account, email match; checked at sign-up before the account is made (ADR 0027) | **DB** CHECK + `consume_invite()`; at sign-up `check_invite()` (yes or no, `lfh_auth`) | S7, ADR 0027 |
| Invite code only with an email on record; a changed email ends the code (ADR 0071) | **DB** `create_invite()`, `check_invite()`, `consume_invite()`, trigger `void_invite_on_email_change` | ADR 0071 |
| A parent's password, name and active status only with the live emailed code (ADR 0072) | **DB** `finish_parent_sign_up()`, `app_user_guard`, policy `auth_code_auth_insert` | ADR 0072 |
| Outbox: notices enqueued, no duplicates; request idempotency | **DB** triggers + unique indexes / PK | FR-39 |
| Audit append-only, actor required, allow-list redaction, overrides logged | **DB** privileges + triggers | DPA, FR-30 |
| At least two admins; sessions killed on role/status/password change | **DB** triggers (session kill is SECURITY DEFINER) | ADR 0002, S12 |
| Only confirmed links open child data; each family sees only its own seat | **DB** RLS + **API** scoped queries | ADR 0002 |
| Zoom link only to linked parent, from 15 min before; staff-only table | **DB** table RLS + SECURITY DEFINER `join_link()` | FR-32, S8 |
| Class below minimum at cut-off is flagged | **DB** view + `lfh_worker` job enqueues the job notice `staff_class_below_minimum`, keyed by appointment and revision so a repeated run adds nothing (M1); decision is a coordinator action | FR-28 |
| Bookable types and free slots shown in the UI | **DB** functions `bookable_types()` / `free_slots()`, called by the API (same rule predicates as the triggers) | A6 |
| Password rules, Argon2id, TOTP, HMAC of codes | **App only** (`lfh_auth` pool) | crypto and secrets |
| Per-account cool-down: failed sign-ins, wrong re-check passwords (`recheck_failed`) and wrong TOTP / recovery codes (`mfa_failed`, at the sign-in second factor **and at a staff password reset**) count together (5 in 15 min → 15 min); during it no password or code is checked, even a right one, and one non-counting `cooldown_refused` row is written; the emailed code of a password reset or first password is the exception: it is checked first, and only the right one gets the cool-down answer and that row (ADR 0067); a lock wait over 2 s is answered the same way and writes nothing, except on four signed-out requests, which answer as for an email with no account (1.1) | **App** (account row locked with `lock_timeout` 2 s, `auth_cooldown_until()` read before any password, TOTP or recovery-code check, 1.1); **DB** backstops: the statement that sets `mfa_verified_at`, every re-check change statement and the staff-reset statements (spend the code, set the password) carry the condition, policies `staff_mfa_auth_insert` / `recovery_code_auth_insert`, trigger `session_verify_cooldown_guard` (`LF040`), policy `session_auth_insert` (1.1, 4.5). Per-IP limit: **App only** | §3.18, ADR 0015 |
| Staff must complete TOTP in a session | **App** (`mfa_verified_at`, API refuses an unverified staff session); **DB** backstops: no `lfh_app` access at all for a staff user with no enrolled TOTP (4.2); every `lfh_auth` self-service statement except first enrolment, the second-factor check and this-device sign-out needs `mfa_verified_at` for staff (1.1, H1); `mfa_verified_at` only for a user with an enrolled TOTP (`session_auth_update`) and never set at insert (4.6); `register_push()` needs it for staff (4.7) | §3.13, F8, H1 |
| Admin MFA reset ends the person's sessions, push subscriptions and recovery codes in the same step; enrolment needs a session created after the last reset | **DB** `admin_reset_mfa()` (4.7) + enrolment statement and `staff_mfa_auth_insert` policy (1.1, 4.5); **App** re-checks the current password at enrolment, except on a session less than 5 minutes old, which the enrolment statement repeats (ADR 0044 Decision 2) | §3.16, G1 |
| Sign-out and "your sessions" work for every user, also staff without TOTP | **DB** `lfh_auth` statements keyed by the session hash, with the live gate (also on sign out everywhere, L2) (1.1); `lfh_app` has no grant on `user_session`. An unverified staff session may only sign out this device (H1) | §4.7, G3 |
| One browser push endpoint belongs to one user; a new sign-in on the browser ends the old session's pushes | **DB** `register_push()` (4.7) + sign-in deletes the old cookie's session (1.1) | §8.22, M3 |
| Job notices (class cut-off, failed deliveries) are queued once, however often the job runs | **DB** CHECKs, `notification_worker_insert`, unique indexes (1.9, 3.7) | §8.3, §15.9, M1 |
| Signed-in credential changes find the user through the session hash only | **App** (one-statement shape in 1.1, code review, API test) | §16.11 |
| Image cleaning (personal-data blocks removed, colour blocks kept), type check by first bytes, 7 MB body limit, upload rate limit | **App** (DB re-checks size and first bytes) | §5.24 |
| Generic push/email text, other dyad child never named | **App** (templates) + QA | content rule (S3) |
| Rule errors on another family's row look like "not found" (RLS `42501`, `LF001`, `LF021` → 404 for parents) | **App** error mapping | N1 |
| `23P01` mapped by constraint name: `child_already_booked` vs `slot_taken` | **App** error mapping (`architecture/api-contracts.md`) | N2 |
| Parents get the therapist's `display_name` only, never staff user IDs (`therapist.user_id`, `*_by_user_id`) | **App** response shaping | N12 |
| The worker and auth pools are injected only into the worker / auth modules | **App** (dependency injection rule, code review) | M1 |
| Time off added over existing bookings | **App** warns, lists conflicts; DB allows | sick leave must be recordable |
| Date of birth not in the future | **App** | CHECK can't use `current_date` |
| Caregiver attendance rules | **Content only** | not a booking constraint |

### 3.10 Custom error codes

`LF001` full · `LF002` mode not allowed · `LF004` age · `LF005` booking window · `LF006` cancel window · `LF007` consent required · `LF009` therapist doesn't deliver type · `LF010` outside availability · `LF011` not enough clients to confirm · `LF012` capacity below seats · `LF013` class fields mismatch · `LF014` room not suitable · `LF015` wrong duration · `LF016` prerequisite missing · `LF017` override only by office · `LF018` may not set / change this field (parents, self-updates, sign-up) · `LF019` not eligible · `LF020` first session by clinic · `LF021` dyad needs two families · `LF022` guardian not linked · `LF023` booking mode / type not open · `LF024` appointment created without a participant · `LF030` three proofs already sent for this seat · `LF031` seat needs an approved payment to be confirmed · `LF032` this seat can't take a payment (not required, not pending, cancelled, or already paid) · `LF033` payment record without its image at commit · `LF034` payment record or `payment_required` can't be changed · `LF040` account in its sign-in cool-down (second factor not set, ADR 0015; the API answers "too many attempts, try again later") · `LF900` audit append-only · `LF901` actor not set · `LF902` role mismatch. Plus `23P01` (overlap), `23505`, `23503`, `23514`, and `42501` (RLS `WITH CHECK` refused: mapped to 404 for parents, N1). Callable functions don't raise on "not allowed"; they return nothing (4.7). For parents, `LF030`–`LF034` on a seat or payment that isn't theirs never happen (RLS refuses first with `42501`, mapped to 404, N1); on their own seat they map to friendly messages (`architecture/api-contracts.md`, Chief AI). For office, `approve_payment()` passes the refusing rule's code through so the screen can say why (§5.25). `LF041` too many child link requests in 24 hours (0020) · `LF042` this request no longer waits (a parent's edit that met an answer, 0020) · `LF043` this client can't get an AAC screening request now (18 or over, a done one, one closed lately, or a link to oneself, 0025) · `LF044` a screening can be booked only for a child whose link is confirmed (0025) · `LF045` this session hasn't started yet, so attendance can't be recorded · `LF046` a recorded session can't be moved, cancelled or un-recorded.

### 3.11 Payment proofs: gate, limits, approval (DB-enforced; F1, F4)

**The confirm gate.** Internal, SECURITY DEFINER (it must read `payment`, which most callers can't), path pinned, no grant. It applies to **every login and every role**, including `lfh_owner` inside other definer functions: there is no `current_user` bypass and no override.

```sql
CREATE FUNCTION lfh.participant_payment_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  -- Any status that means "this seat was confirmed" is gated, so pending -> attended / no_show
  -- (therapists may UPDATE seats in their own appointments) can't skip payment either.
  IF NEW.payment_required
     AND NEW.status IN ('confirmed', 'attended', 'no_show')
     AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('confirmed', 'attended', 'no_show'))
     AND NOT EXISTS (SELECT 1 FROM lfh.payment p
                     WHERE p.participant_id = NEW.id AND p.status = 'approved') THEN
    -- override_rules and rule_override_reason are deliberately not read (§5.18).
    RAISE EXCEPTION 'seat needs an approved payment' USING ERRCODE = 'LF031';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER b_participant_payment_gate          -- after a_guard_..., before capacity and rules
  BEFORE INSERT OR UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_payment_gate();
```

- On INSERT a seat has no payment yet (the payment's foreign key needs the seat to exist first), so **a seat that needs payment can never be inserted as `confirmed`**, by a parent (closing draft 2's gap where a parent could insert `confirmed`), a coordinator, a therapist or a function.
- `payment_required` is the seat's own copy (1.6). A BEFORE INSERT trigger (`a_set_payment_required`, SECURITY DEFINER, named so it runs after `a_guard_...` and before `b_participant_payment_gate`) sets it from `booking_type.requires_payment` and ignores what the statement sent; a BEFORE UPDATE trigger refuses any change for every login (`LF034`). Nobody can clear the flag on one seat (there is no per-seat waiver, ADR 0012 Decision 2). **`WAITING §16.67`** (clinic owner, Q56): freezing the flag at booking is the interim default, so changing a type's `requires_payment` affects only new bookings: switching it off doesn't free existing unpaid seats, and switching it on doesn't put a payment on seats already booked. If the clinic decides seats follow the type's current setting, the copy trigger and `LF034` guard change (and the gate reads the type); nothing else in this file depends on it.
- A seat that was confirmed and later `cancelled` stays cancelled; re-booking is a new seat with a new obligation.

**Upload checks.** `payment_insert_guard`, internal BEFORE INSERT trigger on `payment`, SECURITY DEFINER (it counts every row of the seat, also rows the caller can't see), every login:

```sql
-- Lock the appointment, then the seat (lock order, 3.2a): parallel uploads for one seat queue here.
SELECT a.* INTO v_appt FROM lfh.appointment a
  JOIN lfh.appointment_participant p ON p.appointment_id = a.id
  WHERE p.id = NEW.participant_id FOR UPDATE OF a;
SELECT * INTO v_seat FROM lfh.appointment_participant WHERE id = NEW.participant_id FOR UPDATE;

IF NOT v_seat.payment_required OR v_seat.status <> 'pending' OR v_appt.status = 'cancelled'
   OR EXISTS (SELECT 1 FROM lfh.payment WHERE participant_id = NEW.participant_id AND status = 'approved') THEN
  RAISE EXCEPTION 'this seat cannot take a payment' USING ERRCODE = 'LF032';
END IF;
-- Every status counts, also 'withdrawn' (WAITING §16.68; interim: a withdrawn proof counts).
IF (SELECT count(*) FROM lfh.payment WHERE participant_id = NEW.participant_id) >= 3 THEN
  RAISE EXCEPTION 'three proofs already sent for this seat' USING ERRCODE = 'LF030';   -- §5.24
END IF;
IF NEW.status <> 'submitted' OR NEW.reviewed_by_user_id IS NOT NULL OR NEW.withdrawn_at IS NOT NULL
   OR NEW.image_deleted_at IS NOT NULL THEN
  RAISE EXCEPTION 'a new payment starts as submitted' USING ERRCODE = 'LF034';
END IF;
```

**As built in 0016:** the guard also sets `NEW.source` from the uploader's `app_user.role` (`parent` → `portal`, `coordinator` / `admin` → `staff`) and refuses any other uploader with `42501` (a therapist never uploads, `SKILL.md` §5.24), for every login. From `lfh_app` the invoker trigger `payment_insert_scope` runs first and lets through only a parent for a seat `parent_may_pay_seat()` allows, or an office user, each as themselves (case 15).

The count runs with the seat row locked, so two uploads sent at the same moment can't both be the third (the second waits, then sees 3 rows, `LF030`). The partial unique on `submitted` (1.6a: one proof waiting per seat, ADR 0014 Decision 7, `SKILL.md` §5.24) is a second, race-proof backstop: a second upload while one waits fails with `23505` on that index (friendly message: `architecture/api-contracts.md`, Chief AI; wording by the designer).

**Image at commit.** `payment_needs_image`, a `DEFERRABLE INITIALLY DEFERRED` constraint trigger `AFTER INSERT ON lfh.payment`: at commit a `payment_proof` row with that `payment_id` must exist (`LF033`). So the API's two inserts (`payment`, then `payment_proof`, both without `RETURNING`) are all or nothing.

**Final states.** `payment_guard`, BEFORE UPDATE on `payment`, every login: `OLD.status <> 'submitted'` → `LF034` (approved, rejected and withdrawn rows never change), except setting `image_deleted_at` / clearing `reference_no` when `current_user = 'lfh_owner'` (retention and erasure only). From `lfh_app` (SECURITY INVOKER part, 3.6): only a parent, only their own row, only `submitted` → `withdrawn`. `payment_proof` has no UPDATE grant for any login.

**Approval: one transaction, refused confirm rolls back (§5.25, ADR 0012 Decision 4).**

```sql
CREATE FUNCTION lfh.approve_payment(p_payment_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_pay  lfh.payment;
  v_seat lfh.appointment_participant;
BEGIN
  IF NOT lfh.is_office() THEN
    RETURN false;                                  -- parents, therapists, unknown actors: nothing happens
  END IF;
  -- Lock order appointment -> seat -> payment (3.2a).
  PERFORM 1 FROM lfh.appointment a JOIN lfh.appointment_participant s ON s.appointment_id = a.id
    JOIN lfh.payment p ON p.participant_id = s.id WHERE p.id = p_payment_id FOR UPDATE OF a;
  SELECT s.* INTO v_seat FROM lfh.appointment_participant s
    JOIN lfh.payment p ON p.participant_id = s.id WHERE p.id = p_payment_id FOR UPDATE OF s;
  SELECT * INTO v_pay FROM lfh.payment WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_pay.status <> 'submitted' OR v_seat.status <> 'pending' THEN
    RAISE EXCEPTION 'payment is not waiting or seat is not pending' USING ERRCODE = 'LF032';
  END IF;

  UPDATE lfh.payment
  SET status = 'approved', reviewed_by_user_id = lfh.actor_id(), reviewed_at = now()
  WHERE id = v_pay.id;

  -- Confirms THIS seat only (never another family's seat in a Dyad or class). Runs the gate
  -- (now satisfied), capacity, the rules trigger (consent at the current version, link, age ...)
  -- and the sync trigger, which confirms a set-up non-class appointment (3.2a).
  -- Any refusal raises here and rolls back the approval too: the proof stays 'submitted'.
  UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = v_seat.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.approve_payment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.approve_payment(uuid) TO lfh_app;
```

- The API calls it inside the request transaction (with the `Idempotency-Key` row, 1.1). `false` → 404. A raised `LFxxx` → the "not approved: the seat couldn't be confirmed" screen with the reason; the transaction rolls back, so no approval, no confirmation and no email exist (the outbox rows were in the same transaction).
- `lfh.reject_payment(p_payment_id uuid, p_reason lfh.payment_reject_reason) RETURNS boolean`: same actor check and locks; `submitted` → `rejected` with the reason, reviewer and time; the seat stays `pending` (§5.25). Not office → `false`.
- Neither function takes an actor parameter; the reviewer is `actor_id()` (§4.13).
- There is no un-approve function: **`WAITING §16.65`** (project owner with the clinic owner, clinic Q54). Until decided, an approved proof can't be changed by any login (`LF034`), and staff fix a mistaken approval by cancelling the seat. If an undo is approved, it needs its own definer function, rule and review (who, what happens to the confirmed seat and the confirmation already sent).

**Not built (`WAITING §16.58`):** no automatic cancel of unpaid seats at the start time, no `lfh_worker` UPDATE policy on `appointment_participant`, no worker path through the column guard. Staff cancel unpaid seats by hand. When the clinic owner confirms, `payment_required` + `status = 'pending'` + `lower(slot)` is all the job needs (no payment grant, §5.29).

---

## 4. Access control: logins, row-level security, grants, functions

### 4.1 Database logins (ADR 0003, amended; answer A1)

| Login | Used by | Rights | RLS |
|---|---|---|---|
| `postgres` | `infra/bootstrap.sql`, once (3.0) | superuser; password only in the owner's password manager, not in any app env | n/a |
| `lfh_owner` | dbmate `migrate` step during deploy, and a named, reviewed one-time setup step run through the same job (ADR 0033; `SKILL.md` §4.7), and the restore of a backup into an empty database, live or throwaway (one-shot `restore` service and the monthly restore test, ADR 0058); nothing else, and never by hand | owns the database, schemas `lfh` and `audit`, every table, view and function; DDL | owner, not subject to RLS (no `FORCE`); the SECURITY DEFINER functions rely on that |
| `lfh_app` | API request handlers, for a signed-in **active** user | table and column grants per 4.5 / 4.6, `EXECUTE` per 4.7. No DDL, no `TRUNCATE`, no DELETE on history tables, not owner, `NOBYPASSRLS` | **subject**; every transaction sets the actor (4.2); restrictive `require_actor` policy |
| `lfh_worker` | outbox worker, Brevo bounce webhook, nightly jobs (retention, class cut-off), and reading `lfh.fee` for the public request confirmation: a send service in the worker module, called by the public form module, reads the active fee lines at send time and sends at once, a **direct send with no outbox row**, the fees never stored (ADR 0014 Decision 7, `SKILL.md` §4.7, 1.3a); own pool (2 connections) | read what notices need (listed column by column in 4.6: appointment, participant, guardian and account contact columns, therapist name, booking type, settings, preferences, the fee list); update outbox rows it sends; **insert only job notices** (class cut-off `staff_class_below_minimum`, keyed by appointment and revision; failed deliveries `staff_delivery_failed`, keyed by the failed row; never `staff_new_request` or a family notice, `SKILL.md` §8.2, M1); write push subscriptions and email issues; `EXECUTE` `run_retention()` and `meeting_link_for_notification()` only. **No grant on `client` (no child names, §16.15), `meeting_link`, `aac_screening_request` form answers, consent, eligibility, `payment` or `payment_proof`** (§4.10, §5.29). No UPDATE on `appointment_participant` (`WAITING §16.58`) | **subject**; only policies `TO lfh_worker` (no actor; change log shows `system`) |
| `lfh_auth` | sign-in, sign-up, verification, reset and set-password codes, sessions (create, look up, extend, **sign-out, sign out everywhere, "your sessions" list and revoke**, for every user, G3), and the signed-in user's own password / email / TOTP / recovery-code changes, finding the user only through the current session hash, with the live and second-factor gates (§16.11, `SKILL.md` §3.13, §4.7, 1.1, H1); own pool (2 connections) | `app_user` (read all columns; insert parent sign-ups; update credential columns; never `mfa_reset_at`), `user_session` (INSERT without `created_at` or `mfa_verified_at`, L3; `mfa_verified_at` only for a user with an enrolled TOTP, H1), `auth_code`, `staff_mfa` (INSERT only with a session created after the last reset, G1), `mfa_recovery_code`, `audit.auth_event` (insert, read for the per-account cool-down through `auth_cooldown_until()`, ADR 0015), **`notification`: INSERT of the code and change-of-email kinds only** (`verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`, `change_email_notice`), **and the new recovery codes notice** (`recovery_codes_notice`, ADR 0045); column grant 4.6, policy `notification_auth_insert` 4.5; no SELECT, UPDATE or DELETE. **No grant on `client`, `guardian`, links, invites, appointments, participants, consent, screening, meeting links, `payment`, `payment_proof` or `fee`**; the one read of invites is `lfh.check_invite()` at sign-up, which answers true or false (ADR 0027, 4.7) | **subject**; only policies `TO lfh_auth` |
| `lfh_backup` | `pg_dump`, nightly and before each production deploy (ADR 0058) | `SELECT` on everything in `lfh` and `audit`; `BYPASSRLS` | bypass (complete dumps) |
| `lfh_readonly` | deferred (N4) | not created in Launch 2 | |

All logins are `NOSUPERUSER NOCREATEDB NOCREATEROLE`; only `lfh_backup` has `BYPASSRLS`. Each has its own password in the server env file and the owner's password manager (ADR 0003).
Why logins and not an `app.role` value: a login can't be claimed with `set_config`, and its grants physically bound what it can touch. A request handler that wrongly "runs as the worker" would need the worker pool, which is injected only into the worker module (app rule, 3.9), and even then it gets no child data.

### 4.2 Actor context: `app.user_id` and `app.role`

```sql
-- NULL when unset. (After a transaction-local set_config the setting can read back
-- as '' in a later transaction on the same pooled connection, hence nullif.)
CREATE FUNCTION lfh.actor_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- Effective human role: derived from app_user and cross-checked with app.role.
-- No pseudo-role branch any more (M1): jobs and auth are separate logins.
CREATE FUNCTION lfh.actor_role() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_claimed text := nullif(current_setting('app.role', true), '');
  v_db      text;
BEGIN
  IF session_user <> 'lfh_app' THEN
    RETURN NULL;                         -- lfh_worker, lfh_auth, lfh_owner: no human actor
  END IF;
  SELECT u.role::text INTO v_db FROM lfh.app_user u
  WHERE u.id = lfh.actor_id() AND u.status = 'active';
  IF v_db IS NULL THEN
    RETURN NULL;                         -- unknown / pending / disabled / erased: sees nothing
  END IF;
  IF v_claimed IS DISTINCT FROM v_db THEN
    RAISE EXCEPTION 'app.role does not match user role' USING ERRCODE = 'LF902';
  END IF;
  -- F8 / §3.13 backstop: a staff account with no enrolled TOTP sees nothing on lfh_app.
  -- Enrolment runs on lfh_auth, so such an account has nothing to do here yet. Per-session
  -- verification (user_session.mfa_verified_at) is an app rule on lfh_app (which can't read
  -- user_session); lfh_auth's own statements check it in SQL (1.1, H1), and so does register_push().
  IF v_db <> 'parent' AND NOT EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = lfh.actor_id()) THEN
    RETURN NULL;
  END IF;
  RETURN v_db;
END $$;

CREATE FUNCTION lfh.is_office() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() IN ('coordinator', 'admin'), false)
$$;
```

`app.role` only ever holds `parent`, `therapist`, `coordinator` or `admin`. Policies call helpers as `(SELECT lfh.actor_role())` so they are evaluated once per statement (initPlan), not per row.

### 4.3 Helper predicates (SECURITY DEFINER, about the actor only)

All are `STABLE SECURITY DEFINER`, owned by `lfh_owner`, `SET search_path = pg_catalog, lfh, pg_temp`, `EXECUTE` granted to `lfh_app` only (policies run with the caller's rights), except `session_is_actors()`, which is internal since draft 3.2 (no grant; only `register_push()` calls it, M3). The actor always comes from `app.user_id`, **never from a parameter**. Each returns a boolean or the actor's own ID, so it can't reveal another family's data; an unknown ID gives `false`, the same as "not allowed".

```
lfh.actor_guardian_id()                     guardian.id of the actor (parent); NULL otherwise
lfh.actor_therapist_id()                    therapist.id of the actor; NULL otherwise
lfh.can_see_client(client_id)               office: the client exists
                                            parent: confirmed link from the actor's guardian
                                            therapist: client has a seat that is not cancelled in one of
                                              the therapist's appointments, or an eligibility the
                                              therapist granted (revoked or not) (caseload rule, C6 / N3;
                                              cancelled seats: interim for WAITING §16.23, finding 1)
lfh.on_actors_caseload(client_id,           therapist only: client has a seat that is not cancelled in one
                       exclude_seat_id)       of the therapist's appointments (the seat exclude_seat_id
                                              never counts), or an eligibility the therapist granted and
                                              hasn't revoked. Used by participant_therapist_insert,
                                              participant_guard and participant_rules (ADR 0014
                                              Decision 8, SKILL.md §4.2)
lfh.is_own_pending_submission(client_id)    parent created it AND has a pending link to it AND nobody has a
                                              confirmed one: "sees what they submitted" (ADR 0002), and
                                              only while the request waits (0020, ADR 0051 Decision 8)
lfh.client_created_by_actor(client_id)      client.created_by_user_id = actor AND no link row exists for
                                              it yet (S6; 0020: no second request on a closed one)
lfh.can_see_appointment(appointment_id)     office: true; therapist: own; parent: a participant row in it
                                              for a client they can see
lfh.parent_may_join_appointment(appt_id)    parent only: the appointment was created by the actor, is not a
                                              class and is pending/confirmed; OR it is an open class
                                              (is_class, tentative/confirmed, now() < class_cutoff_at) (S3)
lfh.parent_may_pay_seat(participant_id)     parent only: the seat's guardian_id is the actor's guardian, the
                                              seat is pending and payment_required, its appointment is not
                                              cancelled (F1). Not can_see_client: a second guardian of the
                                              same child can't pay for a seat that isn't theirs
lfh.payment_uploaded_by_actor(payment_id)   parent only: payment.uploaded_by_user_id = actor and status
                                              'submitted' (used by the payment_proof INSERT policy) (F1)
lfh.session_is_actors(session_id_hash)      true when a live user_session with this hash belongs to the
                                              actor and, for staff, has mfa_verified_at set (H1). Internal,
                                              no grant (M3): called only inside register_push(), because
                                              lfh_app has no grant on user_session (G3). Reveals nothing:
                                              another user's hash and an unknown hash both give false
```

`can_see_client()` for therapists: any seat with the therapist that is not cancelled (interim for §16.23, migrations review finding 1), or an eligibility they granted, revoked or not, no time limit; how long a therapist keeps seeing past clients, and whether they see guardian phone numbers, is `WAITING §16.23` (CLAUDE.md case 5).

```sql
CREATE FUNCTION lfh.can_see_client(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(CASE lfh.actor_role()
    WHEN 'coordinator' THEN EXISTS (SELECT 1 FROM lfh.client c WHERE c.id = p_client_id)
    WHEN 'admin'       THEN EXISTS (SELECT 1 FROM lfh.client c WHERE c.id = p_client_id)
    WHEN 'parent' THEN EXISTS (
      SELECT 1 FROM lfh.guardian_client_link l
      JOIN lfh.guardian g ON g.id = l.guardian_id
      WHERE l.client_id = p_client_id AND l.status = 'confirmed' AND g.user_id = lfh.actor_id())
    WHEN 'therapist' THEN EXISTS (
      SELECT 1 FROM lfh.appointment_participant p
      JOIN lfh.appointment a ON a.id = p.appointment_id
      WHERE p.client_id = p_client_id AND a.therapist_id = lfh.actor_therapist_id()
        AND p.status <> 'cancelled')
      OR EXISTS (SELECT 1 FROM lfh.client_eligibility e
                 WHERE e.client_id = p_client_id AND e.granted_by_user_id = lfh.actor_id())
  END, false)
$$;

-- Caseload for adding seats (ADR 0014 Decision 8, SKILL.md §4.2). Narrower than can_see_client: revoked
-- eligibility doesn't count, and the seat being added (p_exclude_seat_id) never counts toward itself, because
-- the AFTER rules trigger already sees it.
CREATE FUNCTION lfh.on_actors_caseload(p_client_id uuid, p_exclude_seat_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'therapist' AND (
    EXISTS (SELECT 1 FROM lfh.appointment_participant p
            JOIN lfh.appointment a ON a.id = p.appointment_id
            WHERE p.client_id = p_client_id AND a.therapist_id = lfh.actor_therapist_id()
              AND p.status <> 'cancelled'
              AND p.id IS DISTINCT FROM p_exclude_seat_id)
    OR EXISTS (SELECT 1 FROM lfh.client_eligibility e
               WHERE e.client_id = p_client_id AND e.granted_by_user_id = lfh.actor_id()
                 AND e.revoked_at IS NULL)), false)
$$;

CREATE FUNCTION lfh.parent_may_join_appointment(p_appointment_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent' AND EXISTS (
    SELECT 1 FROM lfh.appointment a JOIN lfh.booking_type b ON b.id = a.booking_type_id
    WHERE a.id = p_appointment_id
      AND (   (NOT b.is_class AND a.created_by_user_id = lfh.actor_id()
               AND a.status IN ('pending', 'confirmed'))
           OR (b.is_class AND a.status IN ('tentative', 'confirmed')
               AND now() < a.class_cutoff_at))), false)
$$;
```

Draft 1's `lfh.appointment_has_participants()` is gone (S4).

### 4.4 Default deny everywhere; views run as the caller

```sql
-- In the migration that creates each table (no policy yet = only the owner sees rows):
ALTER TABLE lfh.appointment_participant ENABLE ROW LEVEL SECURITY;

-- In 0007, for every lfh and audit table:
CREATE POLICY require_actor ON lfh.appointment_participant AS RESTRICTIVE TO lfh_app
  USING ((SELECT lfh.actor_role()) IS NOT NULL)
  WITH CHECK ((SELECT lfh.actor_role()) IS NOT NULL);
```

RLS is enabled on every `lfh` and `audit` table (ADR 0002 amended), including `payment`, `payment_proof` and `fee`, each in the migration that creates it (§12.5). `lfh_worker` and `lfh_auth` have no actor, so they get no `require_actor` policy; they see only what their own narrow `TO lfh_worker` / `TO lfh_auth` policies allow, on the few tables they have grants on. Reference tables (`booking_type`, `room`, `booking_type_room`, `therapist_booking_type`, `clinic_setting`, `telepractice_consent_text`, `clinic_closure`) get "any actor reads, office (admin for rules and settings) writes". `fee` is **not** a reference table: office reads, admin writes, parents and therapists have no policy (4.5).

**Views (M2).** A view normally reads its tables with its owner's rights, and the owner (`lfh_owner`) is not subject to RLS. So every view in `lfh` is created as security invoker, and the caller's grants and policies apply:

```sql
CREATE VIEW lfh.play_group_class      WITH (security_invoker = true) AS ...;
CREATE VIEW lfh.client_ready_for_dyad WITH (security_invoker = true) AS ...;
GRANT SELECT ON lfh.play_group_class, lfh.client_ready_for_dyad TO lfh_app;
GRANT SELECT ON lfh.play_group_class TO lfh_worker;     -- cut-off job; worker policies on appointment/participant
```

CI check, must return 0 rows (materialized views can't be security invoker, so any in `lfh`/`audit` also fails):

```sql
SELECT c.oid::regclass AS view_without_security_invoker
FROM pg_class c
WHERE c.relkind IN ('v', 'm')
  AND c.relnamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
  AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(c.reloptions, '{}')) AS o
                  WHERE lower(o) ~ '^security_invoker=(true|on|yes|1)$');
```

### 4.5 Policy matrix (permissive policies, OR-combined)

Parent / therapist / office columns are policies `TO lfh_app`; the last two columns are policies `TO lfh_worker` / `TO lfh_auth`. "none" = no policy **and** no grant. S = SELECT, I = INSERT, U = UPDATE, D = DELETE. Column-level limits are in 4.6 and the column guards in 3.6.

| Table | Parent | Therapist | Coordinator / admin | `lfh_worker` | `lfh_auth` |
|---|---|---|---|---|---|
| `app_user` | S own (no `password_hash`); U `display_name` own | same | S all (no `password_hash`); I staff accounts (admin); U `role` and `status` (**admin only**, `WAITING §16.14`, F2); never own `role`/`status` | S `id, email, role, status, display_name` | S all; I parent sign-up; U credential columns, `last_signin_at`, `status` pending → active (staff, with `set_password`; a waiting parent only through `finish_parent_sign_up()`, 0042) |
| `user_session` | **none** (sign-out and "your sessions" run on `lfh_auth`, G3) | none | none (others' sessions end only through the S12 trigger or `admin_reset_mfa()`) | none (expiry purge in `run_retention()`) | S/I/U/D, every statement keyed by the current session hash with the live and second-factor gates (1.1, H1); at sign-in also D of the browser's old session (M3); I without `created_at` / `mfa_verified_at` (L3); U of `mfa_verified_at` only for a user with an enrolled TOTP (policy `session_auth_update`, H1) and never during a cool-down (trigger `session_verify_cooldown_guard`, ADR 0015); I refused during a cool-down (policy `session_auth_insert`, ADR 0015) |
| `auth_code`, `staff_mfa`, `mfa_recovery_code` | none | none | none (admin MFA reset via `admin_reset_mfa()`, which also deletes the person's sessions and recovery codes, G1) | none | S/I/U/D (`auth_code` INSERT of `set_password` only for an unclaimed staff account and of `verify_email` only for a parent account that waits, 1.1, policy `auth_code_auth_insert`, migrations 0009 and 0042; on `auth_code` UPDATE only `attempts` and `consumed_at`, so a code of another purpose is never turned into a `set_password` code or moved to another account, 4.6; `staff_mfa` INSERT only with a live session of that user created after `app_user.mfa_reset_at`, policy `staff_mfa_auth_insert`, G1; `mfa_recovery_code` INSERT only with an enrolled TOTP and a live, second-factor-verified session created after the reset, policy `recovery_code_auth_insert`, H1; on `staff_mfa` UPDATE only `last_used_step` and no DELETE, so a TOTP secret is never swapped in place, 4.6) |
| `idempotency_key` | own | own | own | none | none |
| `guardian` | S own row (no `mobile_phone`, `contact_email` columns: own contact via `guardian_contact()`); I own row once (`user_id` = actor); U own `full_name`, `mobile_phone` | S guardians of visible clients, **without** `mobile_phone` / `contact_email` (column grant; `guardian_contact()` returns nothing to therapists, `WAITING §16.23`, F10) | S/I/U (`user_id` only NULL on insert; linking accounts only via `consume_invite()`); contact columns via `guardian_contact()` | S `id, user_id, full_name, contact_email` | none |
| `client` | S `can_see_client` or `is_own_pending_submission`; I (creator = self); U own pending submission | S `can_see_client` | S/I/U; no D (erasure function only) | none | none |
| `guardian_client_link` | S own `pending` and `confirmed` rows; I `pending`, own guardian, **client the actor created and nobody asked for yet** (S6); no U: edits and withdrawals go through 4.7 (0020) | S links of visible clients | S/I/U | none | none |
| `link_invite` | none (only `consume_invite()`) | none | S (every column **except `code_hash`**, F9); I only through `create_invite()` (no INSERT grant); U `voided_at` | none | none (only `check_invite()`, yes or no, ADR 0027) |
| `therapist` | S active rows | S all; U own `display_name`, `accepts_new_clients` | S; U (office; `is_active` office only); **I admin only** (F16) | S `id, display_name` | none |
| `meeting_link` | **none** (only `join_link()`) | S/I/U/D own default and overrides on own appointments | S/I/U/D | none (only `meeting_link_for_notification()`) | none |
| `client_step_done` | S visible clients | S/I visible clients | S/I | none | none |
| `client_eligibility` | S visible clients | S/I visible clients; U revoke columns | S/I/U | none | none |
| `therapist_weekly_hours`, `therapist_time_off` | none (free slots via function) | S/I/U/D own | S/I/U/D | none | none |
| reference tables (4.4) | S | S | S; I/U/D office (admin only for `booking_type`, `clinic_setting`) | S `booking_type`, `clinic_setting`, `room` | none |
| `fee` (F11) | none (own seat's amount only via `seat_amount_due()`) | none | S office; I/U admin; no D (`is_active = false` instead) | S `label, amount_php, sort_order, is_active, booking_type_id` (renders the list at send time; never copied into the outbox) | none |
| `appointment` | S `can_see_appointment`; I `created_by_user_id` = actor, status `pending` (guard 3.6); U `can_see_appointment` (guard: single-client, slot / cancel only) | S/I/U own | S/I/U | S (columns in 4.6, F17) | none |
| `appointment_participant` | S `can_see_client`; I see example below (S3); U `can_see_client` (guard: cancel only) | S/U own appointments; I own appointments and only a client on the caseload (`on_actors_caseload`, ADR 0014 Decision 8; repeated in `participant_guard` and first in `participant_rules`, all `42501`) (guard: `attended` / `no_show`, `session_number`, never out of `cancelled`; payment gate 3.11) | S/I/U (payment gate 3.11, no override) | S (columns in 4.6, F17); no U (`WAITING §16.58`) | none |
| `payment` (F1) | S **own uploads only** (`uploaded_by_user_id` = actor; never via `can_see_client`); of a staff-added proof on the own seat only its status, via `staff_proof_status()` (ADR 0047 Decision 2); I `parent_may_pay_seat(participant_id)`, `uploaded_by_user_id` = actor, status `submitted`; U own `submitted` → `withdrawn` (guard) | **none** (no I: a therapist never uploads, §5.24) | S all; I for any seat, `uploaded_by_user_id` = actor, status `submitted` (`payment_office_insert`, 0016; never confirms a seat); approve / reject **only** through `approve_payment()` / `reject_payment()` (no direct U) | **none** | **none** |
| `payment_proof` (F1) | I once, `payment_uploaded_by_actor(payment_id)`; **no S** (image only via `payment_proof_image()`) | **none** | I once, for the actor's own `submitted` payment (`payment_proof_office_insert`, 0016); **no S** (image only via `payment_proof_image()`) | **none** (removed only by `run_retention()`) | **none** |
| `booking_override` | none | S own appointments | S | none | none |
| `aac_screening_request` | S visible client or own pending submission, not `declined` (closed ones through `my_closed_screenings()`); I own family, rules above; U only through `withdraw_screening_request()` / `withdraw_own_request()` | S only through their own screening appointment (0025; the caseload clause of 0007 is gone) | S/I/U (U through the office functions, version-checked) | S `id, guardian_id, client_id, status, screening_appointment_id, previous_appointment_id` | none |
| `telepractice_consent` | S/I `can_see_client` and `guardian_id` = actor's guardian; U `withdrawn_at` own | S visible clients | S/I/U | none | none |
| `notification` | none | none | S (failed deliveries) | S/U; **I job notices only** (`staff_class_below_minimum` with `appointment_id` at the current revision, `staff_delivery_failed` with `failed_notification_id` of a `failed` row that is not itself a `staff_delivery_failed` (trigger `notification_failed_ref_guard`); policy `notification_worker_insert`, M1); D via `run_retention()` | **I** code and change-of-email kinds only (`verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`, `change_email_notice`; `auth_code_id` set), and `recovery_codes_notice` (no `auth_code_id`, no payload, for a recipient with an enrolled TOTP and a live verified session, ADR 0045); policy `notification_auth_insert`; no S/U/D |
| `notification_preference` | S/I/U own | own | own | S | none |
| `push_subscription` | S/D own; **no I/U**: added or moved only through `register_push()` (4.7, M3) | S/D own; same | S/D own; same | S/U/D | none |
| `email_delivery_issue` | none | none | S | S/I/U/D | none |
| `privacy_request` | S/I own | none | S/I/U | none | none |
| `audit.change_log` | none | none | S | none | none |
| `audit.access_log` | I (actor = self) | I | I, S | none | none |
| `audit.auth_event` | none (sign-out events are written by `lfh_auth`, G3) | none | S | none | I, S |

**No DELETE grant to `lfh_app`** on `appointment`, `appointment_participant`, `telepractice_consent`, `client_eligibility`, `client_step_done`, `guardian_client_link`, `booking_override` (S2) nor on `client`, `guardian`, `app_user`, `payment`, `payment_proof`, `fee` (§4.20, §5.29). Those change through status columns; removal happens only in `run_retention()` / `anonymise_family()`.

Example policies:

```sql
-- Each family sees only its own seat in a Dyad or class (S2: split per command, no DELETE).
CREATE POLICY participant_parent_select ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id));

CREATE POLICY participant_parent_insert ON lfh.appointment_participant FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND lfh.can_see_client(client_id)
              AND guardian_id       = (SELECT lfh.actor_guardian_id())
              AND booked_by_user_id = (SELECT lfh.actor_id())
              AND lfh.parent_may_join_appointment(appointment_id));          -- S3

CREATE POLICY participant_parent_update ON lfh.appointment_participant FOR UPDATE TO lfh_app
  USING      ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id));
  -- Which values a parent may change: column guard (3.6), status -> 'cancelled' only.
  -- Works for a seat the coordinator booked and for the second guardian (S2).

CREATE POLICY participant_therapist_select ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING (EXISTS (SELECT 1 FROM lfh.appointment a
                 WHERE a.id = appointment_participant.appointment_id
                   AND a.therapist_id = (SELECT lfh.actor_therapist_id())));
-- (+ participant_therapist_update: role 'therapist' and the same predicate in USING and WITH CHECK)

-- Own appointment, and only a client already on this therapist's caseload: adding a seat never puts a new
-- client on a caseload (ADR 0014 Decision 8, SKILL.md §4.2). The new row's own id is excluded.
CREATE POLICY participant_therapist_insert ON lfh.appointment_participant FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist'
              AND EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = appointment_participant.appointment_id
                          AND a.therapist_id = (SELECT lfh.actor_therapist_id()))
              AND lfh.on_actors_caseload(client_id, id));

CREATE POLICY participant_office_select ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING ((SELECT lfh.is_office()));
-- (+ INSERT, UPDATE; never DELETE)

CREATE POLICY participant_worker_read ON lfh.appointment_participant FOR SELECT TO lfh_worker
  USING (true);                          -- grant is column-limited; no client names reachable

CREATE POLICY appt_parent_read ON lfh.appointment FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_appointment(id));   -- S4: no orphan clause

CREATE POLICY appt_parent_insert ON lfh.appointment FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND created_by_user_id = (SELECT lfh.actor_id()));
  -- INSERT without RETURNING needs no SELECT policy; guard 3.6 and LF024 do the rest.

CREATE POLICY link_parent_insert ON lfh.guardian_client_link FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND status = 'pending'
              AND guardian_id = (SELECT lfh.actor_guardian_id())
              AND requested_by_user_id = (SELECT lfh.actor_id())
              AND lfh.client_created_by_actor(client_id));                    -- S6

CREATE POLICY eligibility_staff_insert ON lfh.client_eligibility FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin')
              AND lfh.can_see_client(client_id)
              AND granted_by_user_id = (SELECT lfh.actor_id()));

CREATE POLICY access_log_insert ON audit.access_log FOR INSERT TO lfh_app
  WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT lfh.actor_id()));     -- N9: any client_id

CREATE POLICY notification_auth_insert ON lfh.notification FOR INSERT TO lfh_auth
  WITH CHECK (auth_code_id IS NOT NULL AND channel = 'email'
              AND kind IN ('verify_email_code', 'reset_password_code', 'set_password_code',
                           'change_email_code', 'change_email_notice')
              AND recipient_user_id IS NOT NULL AND status = 'pending');
  -- payload keys are limited to {code, to} by a table CHECK for every writer (1.9).
-- ADR 0045 (part-4 migration, ALTER POLICY; 1.12): the WITH CHECK becomes
--   channel = 'email' AND recipient_user_id IS NOT NULL AND status = 'pending'
--   AND (   (auth_code_id IS NOT NULL AND kind IN (<the five kinds above>))
--        OR (kind = 'recovery_codes_notice' AND auth_code_id IS NULL AND payload IS NULL
--            AND not_before <= now()                                   -- a notice can't be put off
--            AND EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = recipient_user_id)
--            AND EXISTS (SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
--                        WHERE s.user_id = recipient_user_id
--                          AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
--                          AND s.mfa_verified_at IS NOT NULL
--                          AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
--                          AND u.status = 'active' AND u.role <> 'parent')
--            AND lfh.auth_cooldown_until(recipient_user_id) IS NULL))
-- (the conditions of recovery_code_auth_insert, for the recipient; "only with a new set in this
-- transaction" is the deferred guard recovery_codes_notice_guard, 1.1, 4.7).

-- G7: the worker inserts job notices only; staff_new_request and family notices come from the
-- internal definer triggers (3.7), never from a login.
-- M1: each job notice carries its unique key, so a job run twice queues one row (3.7).
CREATE POLICY notification_worker_insert ON lfh.notification FOR INSERT TO lfh_worker
  WITH CHECK (recipient_user_id IS NOT NULL AND payload IS NULL AND status = 'pending'
              AND (   (kind = 'staff_class_below_minimum'
                       AND failed_notification_id IS NULL
                       AND EXISTS (SELECT 1 FROM lfh.appointment a           -- worker reads id, revision (4.6)
                                   WHERE a.id = appointment_id
                                     AND a.revision = appointment_revision))
                   OR (kind = 'staff_delivery_failed'
                       AND appointment_id IS NULL
                       AND failed_notification_id IS NOT NULL)));
-- A policy on lfh.notification can't query lfh.notification (PostgreSQL stops it as policy recursion), so
-- "the referenced row is failed, and is not itself a staff_delivery_failed" (no notice about a notice)
-- is the internal BEFORE INSERT trigger notification_failed_ref_guard (raises 23514), for every writer
-- (SECURITY DEFINER, path pinned, no grant; lookup only when session_user is lfh_worker or lfh_owner, 1.9).
-- (+ notification_worker_select / _update USING (true): pick, mark sent / failed, clear payload)

-- G1: TOTP enrolment only with a live session created after the last reset. No second-factor gate:
-- first enrolment is one of the exceptions (ADR 0014 Decision 6).
CREATE POLICY staff_mfa_auth_insert ON lfh.staff_mfa FOR INSERT TO lfh_auth
  WITH CHECK (EXISTS (SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
                      WHERE s.user_id = staff_mfa.user_id
                        AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
                        AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
                        AND u.status = 'active' AND u.role <> 'parent')
              AND lfh.auth_cooldown_until(staff_mfa.user_id) IS NULL);       -- ADR 0015 re-check rule
-- (+ staff_mfa_auth_select / _update USING (true) for sign-in checks and last_used_step)

-- ADR 0035 Decision 2 (migration 0009): a set_password code only for an unclaimed staff account (1.1).
-- ADR 0072 (migration 0042): a verify_email code only for a parent account that waits.
CREATE POLICY auth_code_auth_insert ON lfh.auth_code FOR INSERT TO lfh_auth
  WITH CHECK (CASE purpose
                WHEN 'set_password' THEN EXISTS (SELECT 1 FROM lfh.app_user u
                                                 WHERE u.id = auth_code.user_id
                                                   AND u.status = 'pending_verification'
                                                   AND u.password_hash IS NULL
                                                   AND u.role <> 'parent')
                WHEN 'verify_email' THEN EXISTS (SELECT 1 FROM lfh.app_user u
                                                 WHERE u.id = auth_code.user_id
                                                   AND u.status = 'pending_verification'
                                                   AND u.role = 'parent')
                ELSE true END);
-- (+ auth_code_auth_select / _update / _delete USING (true); 0007's one FOR ALL policy auth_code_auth is gone)

-- H1: new recovery codes only for a user with an enrolled TOTP and a live, second-factor-verified
-- session created after the last reset (the statement in 1.1 also requires it to be the current session).
CREATE POLICY recovery_code_auth_insert ON lfh.mfa_recovery_code FOR INSERT TO lfh_auth
  WITH CHECK (EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = mfa_recovery_code.user_id)
              AND EXISTS (SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
                          WHERE s.user_id = mfa_recovery_code.user_id
                            AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
                            AND s.mfa_verified_at IS NOT NULL
                            AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
                            AND u.status = 'active' AND u.role <> 'parent')
              AND lfh.auth_cooldown_until(mfa_recovery_code.user_id) IS NULL); -- ADR 0015 re-check rule
-- (+ recovery_code_auth_select / _update / _delete USING (true); every statement keyed by the session, 1.1)

-- H1: a session can be marked second-factor verified only for a user with an enrolled TOTP, so parent
-- sessions keep NULL and an unenrolled staff session can't be "verified" by a stray UPDATE.
CREATE POLICY session_auth_update ON lfh.user_session FOR UPDATE TO lfh_auth
  USING (true)
  WITH CHECK (mfa_verified_at IS NULL
              OR EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = user_session.user_id));
-- (+ session_auth_select / _delete USING (true); the column grant keeps created_at and mfa_verified_at
--  out of INSERT, L3, 4.6)
-- Setting mfa_verified_at during a cool-down is refused by the trigger session_verify_cooldown_guard (1.1),
-- not here: a policy can't compare old and new, and must not block extending an already verified session.

-- ADR 0015 Decision 2 (§3.18): no new session for an account in its cool-down, even from a statement that
-- skipped the auth module's check (1.1).
CREATE POLICY session_auth_insert ON lfh.user_session FOR INSERT TO lfh_auth
  WITH CHECK (lfh.auth_cooldown_until(user_id) IS NULL);

-- M3: no INSERT or UPDATE policy (and no grant) for lfh_app on push_subscription: register_push() (4.7)
-- adds or moves a subscription; push_own_insert is removed.
CREATE POLICY push_own_select ON lfh.push_subscription FOR SELECT TO lfh_app
  USING (user_id = (SELECT lfh.actor_id()));
CREATE POLICY push_own_delete ON lfh.push_subscription FOR DELETE TO lfh_app
  USING (user_id = (SELECT lfh.actor_id()));

-- Payment proofs (F1). A parent reads only what they uploaded: never through can_see_client,
-- so the other Dyad family and a second guardian of the same child see and count nothing.
CREATE POLICY payment_parent_select ON lfh.payment FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND uploaded_by_user_id = (SELECT lfh.actor_id()));

CREATE POLICY payment_parent_insert ON lfh.payment FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND uploaded_by_user_id = (SELECT lfh.actor_id())
              AND status = 'submitted'
              AND lfh.parent_may_pay_seat(participant_id));

CREATE POLICY payment_parent_withdraw ON lfh.payment FOR UPDATE TO lfh_app
  USING      ((SELECT lfh.actor_role()) = 'parent' AND uploaded_by_user_id = (SELECT lfh.actor_id()))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND uploaded_by_user_id = (SELECT lfh.actor_id()));
  -- payment_guard (3.11): only submitted -> withdrawn.

CREATE POLICY payment_office_select ON lfh.payment FOR SELECT TO lfh_app
  USING ((SELECT lfh.is_office()));
  -- no office UPDATE policy: approve / reject only inside the definer functions.
  -- no therapist policy, no lfh_worker / lfh_auth policy or grant.

-- Migration 0016 (ADR 0046 Decision 3, ADR 0047): the office adds a family's screenshot, as itself, waiting.
CREATE POLICY payment_office_insert ON lfh.payment FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office()) AND uploaded_by_user_id = (SELECT lfh.actor_id()) AND status = 'submitted');
CREATE POLICY payment_proof_office_insert ON lfh.payment_proof FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office())
              AND EXISTS (SELECT 1 FROM lfh.payment p WHERE p.id = payment_proof.payment_id
                            AND p.uploaded_by_user_id = (SELECT lfh.actor_id()) AND p.status = 'submitted'));

CREATE POLICY payment_proof_parent_insert ON lfh.payment_proof FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND lfh.payment_uploaded_by_actor(payment_id));
  -- no SELECT policy and no SELECT grant for any login but lfh_backup: image via payment_proof_image().

CREATE POLICY fee_office_select ON lfh.fee FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY fee_admin_write   ON lfh.fee FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'admin' AND updated_by_user_id = (SELECT lfh.actor_id()));
-- (+ matching admin UPDATE policy; fee_worker_read FOR SELECT TO lfh_worker USING (true), column-limited)
```

Linking a child the clinic already holds goes one of two ways, by whether the guardian has an account: **without one**, the office links the child and the parent claims the record with an invite (`consume_invite()`); **with one**, only from the parent's own waiting request, through `link_request_to_client()` with the identity check confirmed (`SKILL.md` §3.22, ADR 0051, 3.6a, 4.7). The clinic's link screen shows the child's existing guardians before linking (S6). Not found and not allowed look the same (zero rows or `42501` → 404), matching ADR 0002.

### 4.6 Column grants and self-update guards (M4)

Column privileges add to table privileges, so these six tables (`app_user`, `guardian`, `therapist`, `client`, `guardian_client_link`, `appointment_participant`) **never get a table-level UPDATE grant** for `lfh_app`; neither does any other table whose grant below lists columns. CI compares every table- and column-level grant of every login with an expected list, both ways (`db/tests/00b_grants.sql`).

```sql
-- app_user
GRANT SELECT (id, email, role, status, display_name, email_verified_at, password_changed_at,
              last_signin_at, erased_at, created_at, updated_at) ON lfh.app_user TO lfh_app;  -- no password_hash
GRANT INSERT (id, email, role, status, display_name)  ON lfh.app_user TO lfh_app;   -- staff accounts (admin policy)
GRANT UPDATE (display_name, role, status)             ON lfh.app_user TO lfh_app;
GRANT SELECT                                          ON lfh.app_user TO lfh_auth;
GRANT INSERT (id, email, role, status, display_name, password_hash, password_changed_at)
                                                      ON lfh.app_user TO lfh_auth;
GRANT UPDATE (email, email_verified_at, password_hash, password_changed_at, last_signin_at, status)
                                                      ON lfh.app_user TO lfh_auth;
GRANT SELECT (id, email, role, status, display_name)  ON lfh.app_user TO lfh_worker;
-- mfa_reset_at (G1): no INSERT or UPDATE grant for any login; only admin_reset_mfa() (definer) writes it.

-- Sessions and second factor (G1, G3): lfh_app has NO grant on user_session, staff_mfa or
-- mfa_recovery_code. lfh_auth keys every session statement by the current session hash (1.1).
-- L3: INSERT has a column list. No created_at (the enrolment backstop compares it with mfa_reset_at, so it
-- must be the database's now()), no updated_at, no public_id (defaults), no mfa_verified_at (a session
-- always starts with its second factor not done; it is set later by UPDATE, under session_auth_update, 4.5).
GRANT SELECT, INSERT (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, device_label),
              UPDATE (last_seen_at, idle_expires_at, mfa_verified_at, device_label), DELETE
                                                      ON lfh.user_session TO lfh_auth;
GRANT SELECT, INSERT, UPDATE (last_used_step)         ON lfh.staff_mfa TO lfh_auth;   -- no DELETE: only the reset
GRANT SELECT, INSERT, UPDATE (used_at), DELETE        ON lfh.mfa_recovery_code TO lfh_auth;  -- DELETE: new set replaces old
-- Migration 0009 (ADR 0035): UPDATE has a column list, so purpose, user_id, code_hash and expires_at of a
-- stored code never change (0007 granted UPDATE on the whole table).
GRANT SELECT, INSERT, UPDATE (attempts, consumed_at), DELETE
                                                      ON lfh.auth_code TO lfh_auth;

-- Outbox inserts (G7, G8). lfh_app: no grant at all (triggers enqueue, 3.7).
GRANT INSERT (id, kind, channel, recipient_user_id, auth_code_id, payload, not_before, status)
                                                      ON lfh.notification TO lfh_auth;    -- code + change-of-email kinds (policy);
                                                      -- also recovery_codes_notice (ADR 0045): no new column
GRANT INSERT (id, kind, channel, recipient_user_id, appointment_id, appointment_revision,
              failed_notification_id, not_before, status)
                                                      ON lfh.notification TO lfh_worker;  -- job notices only (policy);
                                                      -- the key columns let ON CONFLICT DO NOTHING de-duplicate (M1)
GRANT SELECT, UPDATE (status, attempts, next_attempt_at, locked_at, last_error_code, provider_message_id,
                      sent_at, payload)               ON lfh.notification TO lfh_worker;  -- send loop
-- payload: a BEFORE UPDATE guard lets lfh_worker only clear it (NEW.payload IS NULL OR NEW.payload = OLD.payload).

-- Push subscriptions (M3): lfh_app reads and deletes its own rows (policies push_own_select / _delete);
-- no INSERT or UPDATE: only lfh.register_push() (definer, 4.7) adds a row or moves an endpoint.
GRANT SELECT (id, endpoint, device_label, last_success_at, last_failure_at, created_at), DELETE
                                                      ON lfh.push_subscription TO lfh_app;
GRANT SELECT, UPDATE (last_success_at, last_failure_at, failure_count), DELETE
                                                      ON lfh.push_subscription TO lfh_worker; -- send, 404/410

-- guardian: user_id, created_by_user_id, anonymised_at have no UPDATE grant at all.
-- F10 (WAITING §16.23): no column SELECT on mobile_phone / contact_email for lfh_app, so a therapist
-- can't read them by any query; parents (own row) and office use lfh.guardian_contact() (4.7).
-- UPDATE ... WHERE id = $1 without RETURNING needs no SELECT on the updated columns.
GRANT SELECT (id, user_id, full_name, created_by_user_id, anonymised_at, account_deleted_at, created_at, updated_at)
                                                      ON lfh.guardian TO lfh_app;   -- account_deleted_at: 6.2
GRANT INSERT (id, user_id, full_name, contact_email, mobile_phone, created_by_user_id) ON lfh.guardian TO lfh_app;
GRANT UPDATE (full_name, contact_email, mobile_phone) ON lfh.guardian TO lfh_app;
GRANT SELECT (id, user_id, full_name, contact_email) ON lfh.guardian TO lfh_worker;

-- client and guardian_client_link (migrations review finding 5): no creator, anonymisation or re-pointing of a
-- link through the API. Guards repeat it (client_guard, link_guard, LF018).
GRANT SELECT, INSERT                                  ON lfh.client TO lfh_app;
GRANT UPDATE (given_name, family_name, preferred_name, date_of_birth, status) ON lfh.client TO lfh_app;
GRANT SELECT, INSERT                                  ON lfh.guardian_client_link TO lfh_app;
GRANT UPDATE (status, confirmed_by_user_id, confirmed_at, revoked_by_user_id, revoked_at, revoke_reason)
                                                      ON lfh.guardian_client_link TO lfh_app;

-- appointment_participant (finding 2): no UPDATE of slot (copied from the appointment), payment_required, the
-- booker, appointment, client or guardian. The guards (3.6) narrow it further per role.
GRANT SELECT, INSERT                                  ON lfh.appointment_participant TO lfh_app;
GRANT UPDATE (status, telepractice_consent_id, override_rules, rule_override_reason, session_number, cancelled_at)
                                                      ON lfh.appointment_participant TO lfh_app;

-- therapist: user_id has no UPDATE grant; INSERT is admin only (policy + therapist_guard, F16)
GRANT SELECT ON lfh.therapist TO lfh_app;
GRANT INSERT (id, user_id, display_name, accepts_new_clients, is_active) ON lfh.therapist TO lfh_app;  -- admin only
GRANT UPDATE (display_name, accepts_new_clients, is_active)             ON lfh.therapist TO lfh_app;
GRANT SELECT (id, display_name) ON lfh.therapist TO lfh_worker;

-- link_invite (F9, §3.19): no grant at all on code_hash for lfh_app. Invites are created only by
-- lfh.create_invite() (definer, office only, 4.7); hashes are compared only inside consume_invite().
GRANT SELECT (id, guardian_id, expires_at, failed_attempts, voided_at, consumed_at, consumed_by_user_id,
              created_by_user_id, created_at, updated_at)          ON lfh.link_invite TO lfh_app;
GRANT UPDATE (voided_at)                                          ON lfh.link_invite TO lfh_app;

-- Worker reads (F17): only what notices and the cut-off job need. No override columns, no
-- *_by_user_id, no client_id (no route to child names), no consent link, no session_number.
GRANT SELECT (id, booking_type_id, therapist_id, mode, room_id, slot, status, revision,
              class_capacity, class_min_to_run, class_cutoff_at, cancellation_reason)
                                                      ON lfh.appointment TO lfh_worker;
GRANT SELECT (id, appointment_id, guardian_id, status, slot, payment_required)
                                                      ON lfh.appointment_participant TO lfh_worker;
-- No UPDATE on appointment_participant for lfh_worker (WAITING §16.58).
GRANT SELECT (id, label, amount_php, sort_order, is_active, booking_type_id) ON lfh.fee TO lfh_worker;
-- AAC screening requests: IDs and status only, never an answer or the close reason (1.7). 0025 added
-- previous_appointment_id, for the cancelled-screening line of the email (E67a).
GRANT SELECT (id, guardian_id, client_id, status, screening_appointment_id, previous_appointment_id)
                                                      ON lfh.aac_screening_request TO lfh_worker;

-- Payments (F1): lfh_app only; nothing for lfh_worker or lfh_auth (§5.29). No DELETE anywhere.
GRANT SELECT                                          ON lfh.payment TO lfh_app;   -- RLS: own uploads / office
GRANT INSERT (id, participant_id, uploaded_by_user_id, method, reference_no) ON lfh.payment TO lfh_app;
GRANT UPDATE (status, withdrawn_at)                   ON lfh.payment TO lfh_app;   -- guard: parent withdraw only
GRANT INSERT (payment_id, content_type, image)        ON lfh.payment_proof TO lfh_app;  -- no SELECT, no UPDATE

-- fee: lfh_app reads and writes per policy (office reads, admin writes); parents have no policy.
GRANT SELECT, INSERT (id, label, booking_type_id, amount_php, sort_order, is_active, updated_by_user_id),
              UPDATE (label, booking_type_id, amount_php, sort_order, is_active, updated_by_user_id)
                                                      ON lfh.fee TO lfh_app;
```

`play_group_class` is security invoker, so the worker's column grants above must cover every column the view reads; the view uses only `appointment` class columns, `slot`, `status` and the participants' `appointment_id` and `status`.

Guard triggers (`BEFORE INSERT OR UPDATE`, **SECURITY INVOKER** so `current_user` shows whether the statement came straight from a login or from a reviewed definer function; path pinned; internal, no grant):

```sql
CREATE FUNCTION lfh.app_user_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user = 'lfh_auth' THEN
    IF TG_OP = 'INSERT' AND (NEW.role <> 'parent' OR NEW.status <> 'pending_verification') THEN
      RAISE EXCEPTION 'sign-up creates parent accounts only' USING ERRCODE = 'LF018';
    END IF;
    -- 0042: a parent account that waits gets its status, password and confirmed email only from
    -- finish_parent_sign_up(), which runs as the owner.
    IF TG_OP = 'UPDATE' AND OLD.role = 'parent' AND OLD.status = 'pending_verification'
       AND (NEW.status, NEW.password_hash, NEW.password_changed_at, NEW.email_verified_at)
           IS DISTINCT FROM (OLD.status, OLD.password_hash, OLD.password_changed_at, OLD.email_verified_at) THEN
      RAISE EXCEPTION 'a parent account becomes active only with its emailed code' USING ERRCODE = 'LF018';
    END IF;
    -- Staff (F8): pending -> active only when the set_password code sets the first password and
    -- email_verified_at in the same statement.
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending_verification' AND NEW.status = 'active'
                AND NEW.email_verified_at IS NOT NULL AND NEW.password_hash IS NOT NULL) THEN
      RAISE EXCEPTION 'status change not allowed here' USING ERRCODE = 'LF018';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'role change not allowed here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;                          -- lfh_owner: migrations, delete_own_account(), anonymise_family()
  END IF;

  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role IS DISTINCT FROM 'admin' OR NEW.status <> 'pending_verification' THEN
      RAISE EXCEPTION 'only an admin creates accounts here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND NEW.id <> lfh.actor_id() THEN
    RAISE EXCEPTION 'display name: own account only' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     AND (v_role IS DISTINCT FROM 'admin' OR NEW.id = lfh.actor_id()) THEN
    RAISE EXCEPTION 'role: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  -- Admin only, never own row, never to or from 'erased' (F2). Whether a coordinator may disable
  -- parent accounts is WAITING §16.14; until the clinic decides, only an admin changes any status.
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       v_role = 'admin'
       AND NEW.id <> lfh.actor_id()
       AND 'erased' NOT IN (OLD.status, NEW.status)) THEN
    RAISE EXCEPTION 'status: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
```

The CHECKs on `app_user` (1.1) still hold under any status change: `active` needs a password and a verified email, so an admin can disable an unclaimed staff account (no password) but can't make it `active`; it becomes active only through `set_password` (F8).

- `guardian_guard`: on `lfh_app` INSERT, a parent may insert only `user_id = actor`, `created_by_user_id = actor`, `contact_email` NULL, and only if they have no guardian row yet; an office user may insert only `user_id IS NULL` (an account is attached only by `consume_invite()`). Updates are limited by the column grant + "own row / office" policy; `contact_email` changes are office-only, and since 0037 nobody but the account holder changes the name, phone or email of a guardian with an account (`LF018`). Since 0040 a parent's plain `UPDATE` of their own `full_name` or `mobile_phone` is `LF018` too: only `change_own_name()` and `change_own_phone()` (ADR 0055), and `app_user_guard` refuses a parent's plain change of `display_name` the same way.
- `link_end_fixed` (0040): on `lfh_app` UPDATE of a `revoked` link, `revoked_by_user_id`, `revoked_at`, `revoke_reason` and `relationship` never change (`LF018`; ADR 0055 Decision 9).
- `therapist_guard`: on `lfh_app` INSERT, the actor must be an **admin** and the target user must not be a parent (F16, same rule as the policy); on UPDATE, `is_active` changes need an office actor, and a therapist on their own row may change `display_name` and `accepts_new_clients` only.

Tests (synthetic users): parent `UPDATE app_user SET role = 'admin' WHERE id = <self>` → `LF018`; parent `UPDATE guardian SET user_id = ...` → permission denied (no column grant); therapist `UPDATE therapist SET user_id = ...` → permission denied; therapist sets own `is_active = false` → `LF018`; coordinator sets another coordinator's status → `LF018`; **coordinator disables a parent → `LF018`** (F2, `WAITING §16.14`); **admin disables a parent → allowed, and that parent's sessions and push subscriptions are gone (S12)**; admin disables an unclaimed staff account with no password → allowed; admin sets that account `active` → `23514` (CHECK); coordinator inserts a `therapist` row → refused (F16); therapist `SELECT mobile_phone FROM lfh.guardian` → permission denied (F10); coordinator `SELECT code_hash FROM lfh.link_invite` or a direct `INSERT INTO lfh.link_invite` → permission denied; `create_invite()` by a coordinator → an invite id, by a parent or therapist → NULL (F9); any `lfh_app` actor `UPDATE app_user SET mfa_reset_at = ...` or `SELECT ... FROM lfh.user_session` → permission denied (G1, G3); `lfh_auth` `UPDATE lfh.staff_mfa SET totp_secret_enc = ...` → permission denied (G1); `lfh_auth` `INSERT INTO lfh.user_session (..., created_at)` or `(..., mfa_verified_at)` → permission denied (L3); any `lfh_app` actor `INSERT` or `UPDATE` on `lfh.push_subscription` → permission denied (M3).

### 4.7 Function catalogue and EXECUTE rights (M3, S1)

In migration `0001` (before any function exists):

```sql
-- PostgreSQL grants EXECUTE to PUBLIC on new functions. Turn that off for everything lfh_owner creates.
-- (Global form: a per-schema default can only add privileges, not remove the PUBLIC default.)
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner GRANT SELECT ON TABLES    TO lfh_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner GRANT SELECT ON SEQUENCES TO lfh_backup;
REVOKE ALL ON SCHEMA lfh, audit FROM PUBLIC;
GRANT USAGE ON SCHEMA lfh   TO lfh_app, lfh_worker, lfh_auth, lfh_backup;
GRANT USAGE ON SCHEMA audit TO lfh_app, lfh_auth, lfh_backup;
```

Each function below is created, `REVOKE ALL ... FROM PUBLIC`'d (belt and braces) and granted in **one** migration transaction, so there is no window where it is open. Every function has `SET search_path = pg_catalog, lfh, pg_temp`.

| Function | Rights | `EXECUTE` granted to | Actor check (first statement) | When not allowed | Volatility |
|---|---|---|---|---|---|
| `lfh.actor_id()` | invoker | `lfh_app` | reads `app.user_id` | NULL | STABLE |
| `lfh.actor_role()` | definer | `lfh_app` | `session_user = 'lfh_app'`; active user; `LF902` on mismatch | NULL | STABLE |
| `lfh.is_office()` | invoker | `lfh_app` | via `actor_role()` | false | STABLE |
| `lfh.actor_guardian_id()`, `lfh.actor_therapist_id()` | definer | `lfh_app` | no parameter; actor's own row only | NULL | STABLE |
| `lfh.on_actors_caseload(client_id, exclude_seat_id)` | definer | `lfh_app` | therapist only; the function **is** the check, for `actor_id()` (ADR 0014 Decision 8) | false | STABLE |
| `lfh.lock_booking_clients(client_ids uuid[])` | invoker | `lfh_app` (granted in `0005` with the function, because `y_lock_participant_keys` calls it as the writer; kept through 0007's undo, like the 0002 actor helpers) | none: takes advisory keys only, reads no table (only the caller's own `pg_locks` rows), returns nothing (3.1) | `55000` when a key below one already held would be taken (3.1 lock order) | VOLATILE |
| `lfh.can_see_client(id)`, `lfh.is_own_pending_submission(id)`, `lfh.client_created_by_actor(id)`, `lfh.can_see_appointment(id)`, `lfh.parent_may_join_appointment(id)`, `lfh.parent_may_pay_seat(id)`, `lfh.payment_uploaded_by_actor(id)` | definer | `lfh_app` | the function **is** the check, for `actor_id()` | false | STABLE |
| `lfh.free_slots(therapist, type, mode, from, to)` | definer | `lfh_app` | actor not NULL; therapist active and delivers the type; type active (and approved, for parents); `to − from` ≤ 31 days, `from` not before today (N8) | empty set | STABLE |
| `lfh.bookable_types(client_id)` | definer | `lfh_app` | `can_see_client(client_id)` first (M3b) | empty set | STABLE |
| `lfh.class_seats(appointment_id)` | definer | `lfh_app` | actor not NULL; appointment is a class (`is_class`) in `tentative`/`confirmed` (M3c) | empty set | STABLE |
| `lfh.join_link(appointment_id)` | definer | `lfh_app` | parent: a **`confirmed`, `attended` or `no_show` seat of a client they can see** (the last two since 0036: recording during the session doesn't take the link away; never an unpaid seat, 3.11), appointment online + **confirmed**, inside the join window; therapist: own appointment; office: any | NULL, and the `denied` / `not_found` row is still written to `audit.access_log` (S10) | **VOLATILE** |
| `lfh.consume_invite(code_hmac bytea)` | definer | `lfh_app` | parent actor with active account; account row locked; any existing guardian row → `needs_staff` (F7); per-account and per-invite limits; the email on record is the verified email (S7, ADR 0071) | `invalid` / `locked` / `needs_staff`, never child data | VOLATILE |
| `lfh.create_invite(guardian_id, code_hmac bytea, expires_at)` | definer | `lfh_app` | `is_office()`; guardian has no account (`user_id IS NULL`) and has an email on record (0042); `expires_at` ≤ now + 72 h (CHECK too); voids any live invite for that guardian first; `created_by_user_id = actor_id()` (F9) | NULL (else the new invite's `id`, never the hash) | VOLATILE |
| `lfh.approve_payment(payment_id)` | definer | `lfh_app` | `is_office()`; payment `submitted`, seat `pending` (3.11) | false (not office / not found); raises the refusing `LFxxx` for office so the transaction rolls back (§5.25) | VOLATILE |
| `lfh.reject_payment(payment_id, reason)` | definer | `lfh_app` | `is_office()`; payment `submitted` | false | VOLATILE |
| `lfh.payment_proof_image(payment_id)` | definer | `lfh_app` | parent: `payment.uploaded_by_user_id = actor`; office: any; **therapist: never** (§5.26) | empty set; one `audit.access_log` row (`payment_proof`, with `payment_id`) is written on every call, allowed or not, and the API commits (like `join_link()`) | **VOLATILE** |
| `lfh.parent_seat_proofs(participant_id)` (0018) | definer | `lfh_app` | parent only: the seat's `guardian_id` is the actor's guardian **and** the actor has a confirmed link to the seat's child (`can_see_client()`). One row: `proofs` (every proof on the seat, whoever added it: the PP-08 count, ADR 0047 Decision 6), `latest_source` and `latest_status` of the newest proof (`created_at DESC, id DESC`), never its image, method, reference number, uploader or ID (Decision 2) | no row (the office, a therapist, another family, a second guardian of the same child, a revoked or unconfirmed link, an unknown seat, no actor) | STABLE |
| `lfh.parent_notice_queued(participant_id, kind)` (0018) | definer | `lfh_app` | parent only, the same test as above. True when an email of `kind` (only `booking_received`, `booking_confirmed`, `appointment_rescheduled`, `appointment_cancelled`) for the seat, to the seat's guardian, at the appointment's current `revision`, is not `cancelled`. Reads nothing else of the row | false (any other kind, anyone else) | STABLE |
| `lfh.staff_proof_status(participant_id)` (0016) | definer | `lfh_app` | parent only: the seat's `guardian_id` is the actor's guardian **and** the actor has a confirmed link to the seat's child (`can_see_client()`, 0017). Returns the status (`submitted`, `approved`, `rejected`) of the latest proof with `source = 'staff'` on that seat, never its image, method, reference number, uploader or count (ADR 0047 Decision 2) | NULL (also for the office, a therapist, another family, a second guardian of the same child, a parent whose link to the child was revoked or never confirmed, or no staff-added proof) | STABLE |
| `lfh.seat_amount_due(participant_id)` | definer | `lfh_app` | parent: the seat's `guardian_id` is the actor's guardian, the actor has a confirmed link to the seat's child (`can_see_client()`, 0017) and `payment_required`; office: any. Returns the **current** fee line's amount (`WAITING §16.66`: current fee vs frozen at booking, clinic owner, Q55) | NULL (also when the fee line has no amount, `WAITING §16.64`, and for a parent whose link to the child was revoked or never confirmed) | STABLE |
| `lfh.confirm_link_request(link_id, version, different uuid[])` (0020) | definer | `lfh_app` | `is_office()`; locks the request; waiting, at this version; no possible match outside `different` (advisory lock on name + birth date) | a `link_answer` other than `done`, nothing changed | VOLATILE |
| `lfh.link_request_to_client(link_id, version, client_id, identity_checked)` (0020) | definer | `lfh_app` | `is_office()`; as above; the check confirmed; `clinic_holds_client()`; no open link yet. In one statement's transaction: the new confirmed link with the check, the request closed as `duplicate`, the email queued | as above | VOLATILE |
| `lfh.refuse_link_request(link_id, version, reason)` (0020) | definer | `lfh_app` | `is_office()`; waiting, at this version; reason from the fixed list | as above | VOLATILE |
| `lfh.lock_own_request(client_id)`, `lfh.withdraw_own_request(client_id)` (0020) | definer | `lfh_app` | the actor's own request for this child | `not_found` (another family's, withdrawn, ended, unknown) or `answered` | VOLATILE |
| `lfh.my_refused_requests()`, `lfh.my_link_ended()`, `lfh.child_request_wait()` (0020) | definer | `lfh_app` | no parameter; the actor's own rows. The ID and name of requests not approved lately; yes or no for an ended link, never which child; seconds until the next request is allowed | empty / false / 0 | STABLE |
| `lfh.clinic_holds_client(client_id)`, `lfh.possible_matches(client_id)` (0020) | definer | `lfh_app` | `is_office()`. Held = made by staff, or ever linked, or has a seat. A match = held, same full name (capitals and spaces ignored) and birth date | false / empty set | STABLE |
| `lfh.child_name_key(given, family)`, `lfh.link_request_kept()` (0020) | invoker | `lfh_app` | read nothing: text in, text out; the 90 days of 6.1 | - | IMMUTABLE |
| `lfh.aac_may_ask(client_id)` (0025) | definer | `lfh_app` | parent only; the child is linked to the actor or the actor's own pending submission, and the link isn't `self`; then the rules of 1.7 (not 18 or over, no open, done or lately closed request) | false | STABLE |
| `lfh.my_closed_screenings()` (0025) | definer | `lfh_app` | parent only; children the actor sees. Request ID, child and until when "Closed" shows; never the reason or the closing time | empty set | STABLE |
| `lfh.withdraw_screening_request(id)` (0025) | definer | `lfh_app` | parent only; the actor's own request for a child the actor still sees; locks it; only while it waits | `not_found`, or `answered` once booked, done or closed | VOLATILE |
| `lfh.screening_may_book(id, version)`, `lfh.schedule_screening(id, version, appointment_id)` (0025) | definer | `lfh_app` | `is_office()`; locks the request; waiting, at this version, and the link confirmed. The step trigger checks the appointment and the seat | a `screening_answer` other than `done` (`not_found`, `withdrawn`, `answered`, `not_linked`), nothing changed | VOLATILE |
| `lfh.mark_screening_contacted(id, version)`, `lfh.close_screening_request(id, version, reason)` (0025) | definer | `lfh_app` | `is_office()`; locks the request; waiting, at this version; the reason from the enum | as above | VOLATILE |
| Internal, no grant (0025): `lfh.guardian_sees_client()`, `lfh.screening_seat()`, `lfh.lock_screening_request()`, and the trigger functions `screening_insert_rules()`, `screening_answers_fixed()` (both invoker), `screening_transition()`, `screening_back_to_waiting()` | definer | none | called only by the functions and triggers above | - | - |
| `lfh.record_effects(participant_id)` (0036) | definer | `lfh_app` | `is_office()`, or the therapist of that session. What a correction would do: the step now and after "didn't attend", where the AAC request would go each way, and if a newer screening is booked | empty set | STABLE |
| `lfh.set_contact_email(guardian_id, email)` (0036, ADR 0025 Decision 4) | definer | `lfh_app` | `is_office()`; locks the guardian row; only a parent with no account; clears the old address's `email_delivery_issue` row unless another guardian or account uses it | `not_found`, `has_account` or `same`, nothing changed | VOLATILE |
| `lfh.family_matches(given_name, family_name, date_of_birth, email, phone)` (0037, ADR 0054) | definer | `lfh_app` | `is_office()`. `client`: held, same full name and birth date as `possible_matches()` compares them; `request`: a waiting request of a parent, the same way; `contact`: same email (the account's, else the one on file) or phone. IDs and same or not; never an email or phone | no rows | STABLE; the caller logs each match it shows |
| `lfh.add_family(guardian_id, contact_name, email, phone, client_id, given_name, family_name, date_of_birth, relationship, identity_checked, different)` (0037) | definer | `lfh_app` | `is_office()`. Saves all or nothing. Answers `done` with the link, `match_found` (a match not in `different`), `check_required`, `request_needed` (held child, guardian with an account: §3.22), `already_linked`, `not_adult` (`self` needs 18 today in Manila, §16.35), `not_same_person` (`self` on a contact on record whose name isn't the client's, with or without an account, for a new or a held client: ADR 0054 Decision 11), `not_found`. Keeps who checked and when for an account. Advisory locks: child, email, phone | `not_found` | change log; no email, no invite |
| `lfh.correct_client(client_id, version, given_name, family_name, date_of_birth)`, `lfh.correct_contact(guardian_id, version, full_name, phone)` (0037) | definer | `lfh_app` | `is_office()`; held clients only; contacts without an account only. `done`, `same`, `changed` (another version), `not_found`; for a contact also `has_account`, `unreachable`, and (0040) `own_contact`: the name of a client's own contact (a confirmed `self` link) changes only through `correct_client()`, which renames both (ADR 0055 Decision 13); their phone alone still can | `not_found` | change log; no seat is touched |
| `lfh.my_details()` (0040, ADR 0055) | definer | `lfh_app` | the signed-in parent's own guardian row: id, full name, and whether they are their own contact (a confirmed `self` link) | no row | STABLE; the phone is read through `guardian_contact()`, which logs |
| `lfh.change_own_name(full_name)` (0040) | definer | `lfh_app` | `actor_role() = 'parent'`, own row by the actor. `done`, `same`, `own_contact` (Decision 13), `not_found`. Sets `guardian.full_name` and `app_user.display_name` together; `23514` for a name over 120 | `not_found` | change log (redacted); the notice by trigger |
| `lfh.change_own_phone(phone)` (0040) | definer | `lfh_app` | `actor_role() = 'parent'`, own row by the actor, **and** an `audit.auth_event` `phone_recheck_passed` for the actor with this `app.request_id`, at most 5 minutes old (only `lfh_auth` writes it, after the password re-check, §3.19). `done`, `same`, `recheck_needed`, `not_found`; `23514` for NULL, empty or not E.164 (Decision 10). Sets `phone_changed_by_parent_at` | `not_found` | change log (phone redacted, date logged); the notice by trigger |
| `lfh.phone_changed_by_parent(guardian_id)` (0040) | definer | `lfh_app` | `is_office()` | NULL | STABLE |
| `lfh.correct_link_relationship(link_id, relationship, identity_checked)` (0040) | definer | `lfh_app` | `is_office()`. Confirmed links only. `done`, `same`, `self` (to or from `self`, Decision 12), `check_required` (a contact with an account without the check ticked, Decision 7), `not_confirmed`, `ended`, `not_found`. Locks the link; records who checked and when for an account | `not_found` | change log keeps the old relationship |
| `lfh.end_link(link_id, reason)` (0040) | definer | `lfh_app` | `is_office()`. Confirmed links only. `done`, `already_ended`, `not_confirmed`, `not_found`; a NULL reason `23514`. Locks the person's waiting AAC requests for the client, then the link, then (trigger) their pending notices (lock order; a move, seat change or record at the same moment can deadlock and fails safe, 3.7 "Ended links"). `revoked` with the actor and now; the effects are `link_end_effects`'s | `not_found` | change log; nothing deleted; no account touched |
| `lfh.notification_link_ended(notification_id)` (0040) | definer | `lfh_worker` | `session_user = 'lfh_worker'`. True when the row's recipient guardian no longer has a link to the client the row is about (a link-request row: its own link ended) | NULL | STABLE; yes or no only |
| `lfh.link_ended(guardian_id, client_id)` (0040) | invoker, internal | none | called by the definer functions above as the owner | n/a | STABLE |
| `lfh.row_version(updated_at)` (0037) | invoker | `lfh_app` | the version a page sends back: the row's last change in microseconds | n/a | STABLE, reads nothing |
| `lfh.sessions_outside_age(client_id)` (0037) | definer | `lfh_app` | `is_office()`. Seats `pending` or `confirmed` in sessions not cancelled and not over, where `rule_age_ok()` is false on the session's date and no `age` exception was booked. Such a pending seat can't be confirmed (`LF004`, 3.4) | no rows | STABLE |
| `lfh.guardian_has_email(guardian_id)` (0037) | definer | `lfh_app` | office, or a therapist for a contact with a confirmed link to a client they see: the contacts `guardian_therapist_select` shows them. A cancelled seat or an ended link gives nothing. True when the outbox worker would find an address | NULL | STABLE; never the address |
| `lfh.rule_prerequisite_done(client_id, booking_type_id)` (granted in 0036) | invoker | `lfh_app` | reads the steps row-level security shows the caller | false | STABLE |
| Internal, no grant (0036): `lfh.attended_elsewhere()`, `lfh.screening_after_missed()`, `lfh.screening_reopened_by()`, `lfh.screening_follow_record()`, and the trigger functions `participant_record_rules()` (invoker), `appointment_recorded_guard()` | definer | none | called only by the functions and triggers above | - | - |
| `lfh.guardian_contact(guardian_ids uuid[])` | definer | `lfh_app` | parent: own guardian row only; office: any; **therapist: none** (`WAITING §16.23`, F10); at most 50 IDs per call | empty set; writes one `guardian_contact` access-log row **per guardian ID asked for**, with `guardian_id` and that ID's outcome (more than 50 IDs: empty set and one `denied` row with `guardian_id` NULL) | VOLATILE |
| `lfh.register_push(session_id_hash bytea, endpoint text, p256dh text, auth_secret text, device_label text)` (M3) | definer | `lfh_app` | `actor_role()` not NULL and `session_is_actors(session_id_hash)` (a live session of the actor; for staff, second-factor verified). Then, in one call: deletes **any** row with this endpoint (another user's row on a shared browser, or the actor's own older row), inserts the actor's row tied to that session | false, nothing changed | VOLATILE |
| `lfh.delete_own_account()` | definer | `lfh_app` | parent actor; acts on `actor_id()` only (no parameter) | false | VOLATILE |
| `lfh.admin_reset_mfa(user_id)` | definer | `lfh_app` | admin; target is staff and not the actor. In the same transaction: deletes the target's `staff_mfa` row, every `user_session` row (push subscriptions cascade) and every `mfa_recovery_code` row, sets `app_user.mfa_reset_at = now()`, logs `mfa_reset_by_admin` (sketch below; §3.16, G1) | false, nothing changed | VOLATILE |
| `lfh.anonymise_family(guardian_id, privacy_request_id)` | definer | `lfh_app` | admin; the `privacy_request` is `erasure`, `in_progress`, `identity_checked_by_user_id` set, and its `guardian_id` equals the parameter (M3e) | false, nothing changed | VOLATILE |
| `lfh.auth_cooldown_until(user_id)` (draft 3.3, ADR 0015) | invoker | **`lfh_auth` only** (the auth module, and the policies `session_auth_insert`, `staff_mfa_auth_insert`, `recovery_code_auth_insert` and trigger `session_verify_cooldown_guard`, which run as `lfh_auth`) | none needed: it reads only `audit.auth_event` with the caller's own rights, and `lfh_auth` already reads that table; it returns a time, never event rows (1.1) | NULL = no cool-down | STABLE |
| `lfh.check_invite(code_hmac bytea, email text)` (draft 3.5, ADR 0027, migration 0008) | definer | **`lfh_auth` only** (sign-up, before the account exists) | `session_user = 'lfh_auth'` (no actor exists yet at sign-up; like `run_retention()`); hash is 32 bytes; email is lowercase. Then by hash only: a live invite with this hash whose guardian has no account and whose `contact_email` is the typed email (0042); other invites are never looked up by email (no account or family discovery, Guardian run 2). Differs from `consume_invite()` step 4 when two contacts share the email (0042 entry above). Live = not consumed, not voided, not expired, `failed_attempts` < 5. Reads only: counts nothing, uses nothing up, writes no row | false (also for every reason the code isn't live: one answer, §3.20) | STABLE |
| `lfh.run_retention()` | definer | **`lfh_worker` only** | `session_user = 'lfh_worker'` (answer A2) | returns without doing anything | VOLATILE |
| `lfh.meeting_link_for_notification(notification_id)` | definer | **`lfh_worker` only** | `session_user = 'lfh_worker'`; row is `email`, kind `booking_confirmed`, `seat_confirmed`, `reminder` or `appointment_rescheduled` (0014, ADR 0046 amendment), status `sending`; the row's own seat (`participant_id`) is `confirmed` and belongs to the row's `recipient_guardian_id`; appointment online, `confirmed`, at the row's revision, not yet ended; `clinic_setting.email_includes_meeting_link` on (S10, `SKILL.md` §7.9). The link is the appointment override, else the therapist's usual link | NULL | STABLE |
| **Internal, no grant to any login:** all trigger functions (`*_guard` incl. `notification_failed_ref_guard` (definer, 1.9), `session_verify_cooldown_guard` (invoker, 1.1) and `recovery_codes_notice_guard` (definer, owned by `lfh_owner`, path pinned; two deferred constraint triggers, on `mfa_recovery_code` delete and on `notification` insert of `recovery_codes_notice`; acts only when `session_user = 'lfh_auth'` and raises `23514`; a deleted code needs the notice and the `recovery_codes_replaced` auth event of this transaction; part 4, ADR 0045, 1.1), `*_sync`, `enqueue_*`, `kill_sessions_on_change`, `appointment_needs_participant`, `participant_status_sync`, `participant_payment_gate`, `payment_insert_guard`, `payment_guard`, `payment_needs_image`, `appointment_lock_keys` and `participant_lock_keys` (invoker, 3.1), `appointment_therapist_link` (definer, migration 0015: deletes the appointment's override link when its therapist changes, 1.8, `SKILL.md` §7.12), `audit.log_change`, `audit.block_mutation`), `lfh.check_override` (draft 1's `require_override`, M3f), `lfh.session_is_actors` (draft 3.2, M3: only `register_push()` calls it), `lfh.slot_within_availability`, the rule predicates `lfh.rule_*` (4.9), `audit.column_policy`, `audit.redact` | definer or invoker as noted in sections 1 and 3 | nobody | not callable from SQL by `lfh_app` (`permission denied`); trigger functions can't be called directly at all | n/a | |

Draft 1's `lfh.meeting_link_for_staff(p_therapist_id)` is **removed** (M3a): a therapist reads their own `meeting_link` row through RLS, and office users read any row the same way. Draft 1's `lfh.appointment_has_participants()` is removed (S4, M3d).

Sketches of the two parent-facing functions that write logs:

```sql
CREATE FUNCTION lfh.join_link(p_appointment_id uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text := lfh.actor_role();
  v_appt lfh.appointment;
  v_ok   boolean := false;
  v_url  text;
BEGIN
  SELECT * INTO v_appt FROM lfh.appointment WHERE id = p_appointment_id;
  IF FOUND AND v_role IS NOT NULL AND v_appt.mode = 'online' AND v_appt.status = 'confirmed' THEN
    v_ok := CASE v_role
      WHEN 'coordinator' THEN true
      WHEN 'admin'       THEN true
      WHEN 'therapist'   THEN v_appt.therapist_id = lfh.actor_therapist_id()
      -- Own seat confirmed, or recorded, either way, while the session still runs (0036). An unpaid seat
      -- is never either (gate 3.11), so it gets no link even when the other Dyad family's seat confirmed
      -- the appointment (case 3, §6.8).
      WHEN 'parent'      THEN EXISTS (SELECT 1 FROM lfh.appointment_participant p
                                      WHERE p.appointment_id = v_appt.id AND p.status IN ('confirmed', 'attended', 'no_show')
                                        AND lfh.can_see_client(p.client_id))
                         AND now() >= lower(v_appt.slot)
                                      - (SELECT s.join_window_before FROM lfh.clinic_setting s)
                         AND now() <  upper(v_appt.slot)
      ELSE false END;
  END IF;
  IF v_ok THEN
    SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = v_appt.id),
                    (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = v_appt.therapist_id))
      INTO v_url;
  END IF;
  INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource,
                                appointment_id, outcome)
  VALUES (lfh.actor_id(), v_role, nullif(current_setting('app.request_id', true), ''),
          'join_link', 'meeting_url', p_appointment_id,
          CASE WHEN v_url IS NOT NULL THEN 'allowed'
               WHEN v_appt.id IS NULL THEN 'not_found' ELSE 'denied' END);
  RETURN v_url;            -- NULL on deny; the API answers 404 and COMMITS, so the log row stays
END $$;
REVOKE ALL ON FUNCTION lfh.join_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.join_link(uuid) TO lfh_app;
```

`lfh.consume_invite(p_code_hmac bytea) RETURNS lfh.invite_result` (the API computes the HMAC; the key never reaches the DB):
1. `actor_role() = 'parent'`, else `invalid`. Lock the actor's `app_user` row `FOR UPDATE`, so two invites redeemed at once by one account run one after the other.
2. Per account: 5 or more `invite_failed` events for this user in the last 24 h in `audit.auth_event` → write `invite_failed`, return `locked`.
3. **If the actor already has a guardian row, with or without links, return `needs_staff`** and log `invite_needs_staff` (F7, R4 accepted). This runs before any code is compared, so it reveals nothing about any invite and touches no counter; it doesn't count toward the per-account limit. Draft 2 returned `needs_staff` only when that row had links, so an existing row without links reached step 6 and failed with `23505` on `guardian.user_id` UNIQUE.
4. Candidate: the newest live invite (not consumed, not voided, not expired) whose guardian has no account and whose `contact_email` equals the actor's verified email (0042). The guardian row is locked, then the invite, and both are read again under the lock. The hash is compared only here, inside the definer function (F9).
5. No candidate, or hash mismatch → `failed_attempts + 1` on the email-matched candidate (if any; at 5 set `voided_at` and log `invite_voided`), log `invite_failed`, return `invalid` (or `locked`).
6. Match → `guardian.user_id = actor`, `contact_email = NULL`, invite consumed, log `invite_consumed`, return `linked`. Step 3 guarantees the actor has no guardian row, so the UNIQUE on `guardian.user_id` can't fire.
It always commits (no raise), so failed attempts are counted and logged. It returns nothing about the child or guardian.

**Staff merge path for `needs_staff` (F7).** There is no merge function in Launch 2. The portal tells the parent to contact the clinic; the coordinator then, with ordinary office rights:
- asks the parent to add the child in My children and answers that request with `link_request_to_client()`, after the identity check (§3.22, §16.28). Since 0020 `link_guard` refuses (`LF018`) a direct INSERT of a link between a guardian **with an account** and a child, and since 0037 a brand-new child too, which goes through `add_family()` with the check (3.6a); a family without an account is linked as before;
- voids the invite (`link_invite.voided_at`);
- leaves the clinic-held guardian row (no account) in place: its past seats keep pointing at it (history), new bookings use the account's guardian row, and the coordinator may later revoke that row's links (`guardian_request`) or erase it through a privacy request.
An automatic `merge_guardian()` would re-point history rows and needs its own design review; it is not planned.

`lfh.payment_proof_image(p_payment_id uuid) RETURNS TABLE (content_type text, image bytea)`, same pattern as `join_link()` (F1, §5.26):

```sql
v_role := lfh.actor_role();
SELECT p.*, s.client_id, s.appointment_id INTO v_pay FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id WHERE p.id = p_payment_id;
v_ok := FOUND AND (   (v_role = 'parent' AND v_pay.uploaded_by_user_id = lfh.actor_id())
                   OR v_role IN ('coordinator', 'admin'));        -- therapists: never
INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource,
                              client_id, appointment_id, payment_id, outcome)
VALUES (lfh.actor_id(), v_role, nullif(current_setting('app.request_id', true), ''), 'view', 'payment_proof',
        CASE WHEN v_ok THEN v_pay.client_id END, CASE WHEN v_ok THEN v_pay.appointment_id END,
        p_payment_id,
        CASE WHEN v_ok AND v_pay.image_deleted_at IS NULL THEN 'allowed'
             WHEN v_pay.id IS NULL OR (v_ok AND v_pay.image_deleted_at IS NOT NULL) THEN 'not_found'
             ELSE 'denied' END);
IF v_ok THEN
  RETURN QUERY SELECT i.content_type, i.image FROM lfh.payment_proof i WHERE i.payment_id = p_payment_id;
END IF;
-- Empty set on deny or after retention: the API answers 404 with the same body and COMMITS (log row stays).
```

The API then serves the bytes with the stored `content_type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: no-store` (§5.26). A denied probe logs only the probed ID, never the other family's client or appointment.

Other actor checks in code form:

```sql
-- anonymise_family(p_guardian_id, p_privacy_request_id), first statement:
IF lfh.actor_role() IS DISTINCT FROM 'admin' OR NOT EXISTS (
     SELECT 1 FROM lfh.privacy_request r
     WHERE r.id = p_privacy_request_id AND r.guardian_id = p_guardian_id
       AND r.kind = 'erasure' AND r.status = 'in_progress'
       AND r.identity_checked_by_user_id IS NOT NULL) THEN
  RETURN false;                                 -- nothing done, nothing revealed
END IF;

-- admin_reset_mfa(p_user_id) (G1, §3.16). The identity check of the person happens before this call,
-- outside the system (ADR 0002 Account recovery). One transaction: all or nothing.
IF lfh.actor_role() IS DISTINCT FROM 'admin' OR p_user_id = lfh.actor_id() THEN
  RETURN false;
END IF;
PERFORM 1 FROM lfh.app_user WHERE id = p_user_id AND role <> 'parent' FOR UPDATE;  -- staff only; same row lock
IF NOT FOUND THEN                                                                -- as enrolment (1.1)
  RETURN false;
END IF;
UPDATE lfh.app_user SET mfa_reset_at = now() WHERE id = p_user_id;   -- enrolment needs a session newer than this
DELETE FROM lfh.user_session      WHERE user_id = p_user_id;         -- every device signed out; push subs cascade
DELETE FROM lfh.mfa_recovery_code WHERE user_id = p_user_id;         -- old recovery codes void
DELETE FROM lfh.staff_mfa         WHERE user_id = p_user_id;         -- TOTP cleared (change-logged, secret redacted)
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
VALUES (p_user_id, 'mfa_reset_by_admin', lfh.actor_id(), nullif(current_setting('app.request_id', true), ''));
RETURN true;
-- After this, the person signs in again with their password (new session, created after mfa_reset_at),
-- re-enters the password at enrolment (not within 5 minutes of that sign-in, ADR 0044) and enrols a new TOTP (1.1). Until then actor_role() is NULL for
-- them on lfh_app (4.2), and the old session cookie finds no row anywhere.

-- register_push(p_session_id_hash, p_endpoint, p_p256dh, p_auth_secret, p_device_label) (M3, §8.22,
-- ADR 0014 Decision 6). The API passes the SHA-256 of the request's own session cookie, never a value
-- from the body. Runs as the table owner, so it may remove another user's row with the same endpoint.
IF lfh.actor_role() IS NULL OR NOT lfh.session_is_actors(p_session_id_hash) THEN
  RETURN false;                                  -- nothing done, nothing revealed
END IF;
DELETE FROM lfh.push_subscription WHERE endpoint = p_endpoint;   -- whoever had it: one endpoint, one user
INSERT INTO lfh.push_subscription (user_id, session_id_hash, endpoint, p256dh, auth_secret, device_label)
VALUES (lfh.actor_id(), p_session_id_hash, p_endpoint, p_p256dh, p_auth_secret, p_device_label)
ON CONFLICT (endpoint) DO UPDATE                 -- a parallel call for the same endpoint: last one wins,
  SET user_id = EXCLUDED.user_id, session_id_hash = EXCLUDED.session_id_hash,    -- never a 23505
      p256dh = EXCLUDED.p256dh, auth_secret = EXCLUDED.auth_secret, device_label = EXCLUDED.device_label,
      last_success_at = NULL, last_failure_at = NULL, failure_count = 0;
RETURN true;
-- Not change-logged (operational table, 1.11). Knowing someone's endpoint URL lets a caller only take
-- that endpoint over for their own account: pushes are encrypted to the keys the caller sent, so the
-- other browser can't read them, and the endpoint's owner re-registers on their next visit.

-- run_retention(), first statement (EXECUTE is granted to lfh_worker only):
IF session_user <> 'lfh_worker' THEN RETURN; END IF;
PERFORM set_config('audit.retention_purge', 'on', true);   -- the only flag block_mutation() honours (3.8)
```

CI checks (M3, S1), each must return 0 rows:

```sql
-- 1. Every function in lfh / audit pins search_path, with pg_temp last.
SELECT p.oid::regprocedure FROM pg_proc p
WHERE p.pronamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
  AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) AS c
                  WHERE c LIKE 'search_path=%' AND c ~ 'pg_temp\s*$');

-- 2. No function is executable by PUBLIC (proacl NULL means the PUBLIC default).
SELECT p.oid::regprocedure FROM pg_proc p
WHERE p.pronamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
  AND (p.proacl IS NULL
       OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a
                  WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'));

-- 3. EXECUTE grants equal the table above (expected list kept in db/tests/expected_function_grants.csv).
```

Tests (synthetic): `meeting_link_for_notification()` and `run_retention()` called by `lfh_app` → permission denied; `join_link()` by a parent outside the window → NULL and one `denied` access-log row after commit; `bookable_types(<other family's child>)` → 0 rows; `class_seats(<single-client appointment>)` → 0 rows; `check_override(...)` called by `lfh_app` → permission denied; `anonymise_family()` by a coordinator → false, no rows changed; `approve_payment()` by a parent or therapist → false, nothing changed; `payment_proof_image(<Parent B's payment>)` by Parent A or by any therapist → empty set and a committed `denied` row; `seat_amount_due(<Parent B's seat>)` by Parent A → NULL; `guardian_contact(<any id>)` by a therapist → empty set and one `denied` access-log row per ID, each holding that `guardian_id`; `admin_reset_mfa()` by a coordinator, by an admin on their own account, or on a parent → false, nothing changed; `session_is_actors()` called by `lfh_app` → permission denied (internal since M3); `register_push()` with another user's session hash, an expired hash, or (staff) an unverified session → false, no row changed; `consume_invite()` by an account that already has a guardian row without links → `needs_staff`, no error (F7).

### 4.8 Meeting links: one guarded read path per reader (S8, S10, answer A4)

- **Storage:** `lfh.meeting_link` (1.8), staff-only RLS, no parent policy, no worker or auth grant.
- **Therapist / office:** ordinary SELECT / INSERT / UPDATE / DELETE through RLS (own default and own appointments' overrides; office all). Settings page = `SELECT url FROM lfh.meeting_link WHERE therapist_id = lfh.actor_therapist_id()`.
- **Parent:** `lfh.join_link()` only (4.7), from `join_window_before` (default 15 min) before start until the end, every call logged. A seat recorded `attended` or `no_show` during the session keeps it until the end (0036, ADR 0053 Decision 9); `meeting_link_for_notification()` still needs a `confirmed` seat.
- **Email (ADR 0046 Decision 4, `SKILL.md` §7.9; on since migration 0014):** the worker calls `lfh.meeting_link_for_notification(notification_id)` at send time, only for an online confirmation, reminder or changed-time email. The link is never written to `payload` or any other column of the outbox, nor to a subject, preview line or log (§7.8). With the setting off, or no link set, the function returns NULL and the email says how the link will come (E10a / E10b).
- **Online Dyads:** both families get the same link (one Zoom meeting); the consent wording says so.
- **Change log:** host + 12-hex SHA-256 fingerprint only (S9).

### 4.9 One source of truth for booking rules (answer A6)

The API calls `lfh.bookable_types(client_id)` and `lfh.free_slots(...)` for what the UI offers and maps `LFxxx` SQLSTATEs to RFC 9457 codes; it does not re-implement the rules in TypeScript. Inside the database, the age, eligibility, prerequisite and booking-mode tests are small internal functions (`lfh.rule_age_ok(client_id, booking_type_id, session_date)`, `lfh.rule_eligible(...)`, `lfh.rule_prerequisite_done(...)`, `lfh.rule_parent_may_book(...)`) used by **both** `bookable_types()` and the participant rules trigger (3.4), so the list and the backstop can't drift. The triggers stay as the race-proof backstop.

**Accepted duplication (Increment 3, Guardian finding 5):** what a parent's seat starts as (`pending` or `confirmed`) is decided by the participant rules trigger (3.4; migration 0005). The API repeats that one test in `TYPE_FOR_BOOKING` and `PORTAL_SERVICES` (`apps/api/src/booking/booking.sql.ts`) to say it before the booking; the trigger stays the source. The test "predicted status = stored status" in `apps/api/test/booking.test.ts` fails if the two drift. A later migration can replace both copies with one internal function.

### 4.10 `lfh_backup`; reports deferred

- **`lfh_backup`:** everything in `lfh` and `audit`, read-only, `BYPASSRLS` (a backup must be complete). Dumps encrypted by restic before leaving the VPS (ADR 0003).
- **Reports (N4):** no `reports` schema, no `lfh_readonly` login in Launch 2. The notification health numbers (sent, failed, oldest pending) are a staff-dashboard query on `lfh.notification` through the office policy. When someone asks for a report, add `reports` views that return aggregates only (no names, emails, dates of birth or row IDs; counts under 5 shown as `<5`) and the `lfh_readonly` login, with a new review.

---

## 5. Free slots in SQL (multirange)

Free = working hours (weekday, converted to instants in Asia/Manila) − time off − clinic closures − the therapist's non-cancelled appointments (plus buffer); for face-to-face, keep only starts where at least one allowed room is free. Wrapped as `lfh.free_slots(p_therapist_id, p_booking_type_id, p_mode, p_from date, p_to date) RETURNS SETOF tstzrange`, `STABLE SECURITY DEFINER`, `SET search_path = pg_catalog, lfh, pg_temp`, `EXECUTE` for `lfh_app` only (4.7).

Guard before the query (N8, M3): it returns an **empty set** unless the actor is known (`actor_role()` not NULL), `p_to − p_from` ≤ 31 days and `p_from` is not before today (Manila), the therapist is active, the therapist delivers the type (`therapist_booking_type.is_active`), the type is active, and, for a parent, the type's rules are approved. It returns time ranges only, never names or IDs of other bookings.

```sql
-- $1 therapist_id, $2 booking_type_id, $3 mode, $4 from_date, $5 to_date (inclusive, Manila dates)
WITH bt AS (
  SELECT CASE $3::lfh.session_mode WHEN 'online' THEN b.duration_online_min
                                   ELSE b.duration_face_to_face_min END AS dur_min,
         b.slot_step_min, b.buffer_after_min, b.min_lead_time, b.max_advance
  FROM lfh.booking_type b
  WHERE b.id = $2
),
win AS (
  SELECT tstzrange($4::date::timestamp AT TIME ZONE 'Asia/Manila',
                   ($5::date + 1)::timestamp AT TIME ZONE 'Asia/Manila') AS w
),
days AS (
  SELECT d::date AS day FROM generate_series($4::date, $5::date, interval '1 day') AS d
),
working AS (   -- local weekly hours -> instants -> one multirange
  SELECT coalesce(
           range_agg(tstzrange((d.day + h.start_local) AT TIME ZONE 'Asia/Manila',
                               (d.day + h.end_local)   AT TIME ZONE 'Asia/Manila')),
           '{}'::tstzmultirange) AS mr
  FROM days d
  JOIN lfh.therapist_weekly_hours h
    ON h.therapist_id = $1
   AND h.iso_weekday  = extract(isodow FROM d.day)
   AND d.day >= h.valid_from
   AND (h.valid_to IS NULL OR d.day <= h.valid_to)
   AND CASE $3::lfh.session_mode WHEN 'online' THEN h.allows_online
                                 ELSE h.allows_face_to_face END
),
blocked AS (
  SELECT coalesce(range_agg(b), '{}'::tstzmultirange) AS mr
  FROM (
    SELECT t.period AS b FROM lfh.therapist_time_off t, win
    WHERE t.therapist_id = $1 AND t.period && win.w
    UNION ALL
    SELECT c.period FROM lfh.clinic_closure c, win
    WHERE c.period && win.w
    UNION ALL
    SELECT tstzrange(lower(a.slot), upper(a.slot) + make_interval(mins => b2.buffer_after_min))
    FROM lfh.appointment a
    JOIN lfh.booking_type b2 ON b2.id = a.booking_type_id, win
    WHERE a.therapist_id = $1 AND a.status <> 'cancelled' AND a.slot && win.w
  ) x
),
free AS (
  SELECT unnest(working.mr - blocked.mr) AS r     -- multirange difference, one row per gap
  FROM working, blocked
),
allowed_rooms AS (   -- rooms this type may use: its list, or every active room if no list
  SELECT rm.id FROM lfh.room rm
  WHERE rm.is_active
    AND (NOT EXISTS (SELECT 1 FROM lfh.booking_type_room r WHERE r.booking_type_id = $2)
         OR EXISTS (SELECT 1 FROM lfh.booking_type_room r
                    WHERE r.booking_type_id = $2 AND r.room_id = rm.id))
)
SELECT tstzrange(s, s + make_interval(mins => bt.dur_min)) AS slot
FROM free, bt,
     generate_series(lower(free.r),
                     upper(free.r) - make_interval(mins => bt.dur_min + bt.buffer_after_min),
                     make_interval(mins => bt.slot_step_min)) AS s
WHERE s >= now() + bt.min_lead_time
  AND s <= now() + bt.max_advance
  AND ($3::lfh.session_mode = 'online'
       OR EXISTS (
            SELECT 1 FROM allowed_rooms ar
            WHERE NOT EXISTS (
              SELECT 1 FROM lfh.appointment a2
              WHERE a2.room_id = ar.id
                AND a2.status <> 'cancelled'
                AND a2.slot && tstzrange(s, s + make_interval(mins => bt.dur_min)))))
ORDER BY s
LIMIT 200;
```

Notes:
- `(date + time) AT TIME ZONE 'Asia/Manila'` reads a local wall-clock timestamp as Manila time and returns `timestamptz`.
- Starts step from the start of each free gap. To align to the clock (:00/:30 only) after an odd-length booking, round `lower(free.r)` up to the next step (C11).
- "Any therapist" = the same query `LATERAL`-joined over `therapist_booking_type` for the type, returning `(therapist_id, slot)`.
- Play Group classes and coordinator-only types (Dyad, AAC Screening) don't use this for parents: parents pick an existing class seat, or the coordinator books. The coordinator's screens use the same function to find times for a Dyad (both families then get a seat).
- Overlap filters use the GiST indexes behind the exclusion constraints and the `WITHOUT OVERLAPS` index on time off.
- Free slots are a hint; the exclusion constraints are the truth (`slot_taken`).

---

## 6. Retention and erasure

**All periods below are placeholders for discussion: `NEEDS CLINIC APPROVAL` and `NEEDS COUNSEL REVIEW`.** The Full-Stack Developer implements whatever is approved; nothing here is a legal opinion. They are approved before accounts open on production (Launch 2) and before its database holds any family data (`SKILL.md` §10.11, ADR 0059).

### 6.1 Retention table

| Record | Suggested period (placeholder) | How it ends |
|---|---|---|
| `user_session` | until idle/absolute expiry | hard delete nightly (cascades push subscriptions) |
| `auth_code` | 24 h after expiry or use | hard delete |
| `idempotency_key` | 24 h | hard delete |
| `link_invite` | 30 days after expiry, use or voiding | hard delete |
| `notification` | sent/cancelled 30 days; failed 90 days; `payload` cleared at send/fail/expiry | hard delete |
| `push_subscription` | until sign-out, session expiry, 404/410, or 90 days without success | hard delete |
| `email_delivery_issue` | until the address changes or a send succeeds; max 1 year | hard delete |
| `app_user` (parent, sign-up never finished) | **no period decided** (`WAITING §16.27`): an account that still waits for its emailed code holds only the email (ADR 0072) | nothing removes it yet; the person can finish at any time |
| `app_user` (parent) | while used; deletion on request (FR-22); inactive N years | anonymise |
| `app_user` (staff) | employment + N years | anonymise |
| `guardian`, `client`, `guardian_client_link` | **N years after the client's last appointment** (clinic/counsel set N from health-record and DPA duties) | anonymise |
| `client_step_done`, `client_eligibility` | same as the client record | kept with anonymised client |
| `appointment`, `appointment_participant`, `booking_override` | same as the client record | kept, pointing at anonymised rows (statistics) |
| `meeting_link` overrides | with the appointment; defaults while the therapist is active | cascade / hard delete |
| `telepractice_consent` | same as the appointments it covered (evidence) | kept with anonymised parties |
| `payment_proof` (the image) | **placeholder, `WAITING §16.59`**: e.g. 90 days after the payment is approved, rejected or withdrawn (`NEEDS CLINIC APPROVAL`, `NEEDS COUNSEL REVIEW`) | hard delete of the row by `run_retention()`; sets `payment.image_deleted_at` in the same statement batch |
| `payment` (the record: method, status, reviewer, time) | same as the client record (§5.27: the record stays) | kept; `reference_no` cleared on erasure. Whether `reference_no` is kept longer or shorter than the image is `WAITING §16.59` (placeholder: same as the record) |
| `fee` | while the clinic uses the line (`is_active`) | kept (history in the change log, amount redacted) |
| `aac_screening_request` | completed: with the client record; declined/withdrawn: shorter (e.g. 1 year) | anonymise (every form answer cleared or set to a neutral value) / hard delete |
| Pending links / submissions never confirmed | e.g. 90 days | hard delete (no clinic relationship started), by `run_retention()`; since 0020 the child's details the parent typed go too, unless anything else in the records names the child (`WAITING §16.27`). Requests refused, withdrawn or closed as duplicate: no period decided yet (counsel), kept |
| Waitlisted seats on past classes | e.g. 30 days after the class | hard delete (never attended) |
| `audit.change_log` | at least as long as the records it describes | purge by date |
| `audit.access_log` | e.g. 2 to 5 years | purge by date |
| `audit.auth_event` | e.g. 1 year | purge by date |
| `privacy_request` | e.g. 5 years after completion | hard delete |
| Encrypted backups (restic, B2) | 14 daily, 8 weekly, 12 monthly, and every backup of the last 3 days (`SKILL.md` §2.18, ADR 0003, ADR 0058) | expire with snapshots, and a removed one can be recovered for 14 days more (§2.18, ADR 0062); erased data lives there until then (privacy notice must say so) |

Images held in backups stay there until those snapshots expire (up to 12 months, and about 14 days more, §10.15, ADR 0011 Decision 6, ADR 0062).

Retention runs nightly as `lfh.run_retention()` (answer A2): SECURITY DEFINER, owned by `lfh_owner`, `EXECUTE` granted to **`lfh_worker` only**, first statement `IF session_user <> 'lfh_worker' THEN RETURN`. The API's nightly job calls it on the worker pool; there is no cron container with owner credentials, and the DDL-capable password stays in one-shot jobs started for a deploy, a setup step or a restore (`SKILL.md` §4.7). Periods are constants in the function, changed only by a reviewed migration. For audit tables it sets `set_config('audit.retention_purge', 'on', true)` and deletes by `occurred_at < cutoff`, the only DELETE the append-only trigger allows (3.8: owner rights + `lfh_worker` session + flag).

### 6.2 Three different requests

1. **Account deletion (FR-22, parent):** `lfh.delete_own_account()` (definer; acts only on `actor_id()`, parent only). Removes the **login**, not the clinic's records (§10.14): `app_user` → `status = 'erased'`, email `erased+<id>@invalid`, `password_hash = NULL`, `password_changed_at = NULL`, `display_name = 'Erased user'`, `last_signin_at = NULL`, `email_verified_at = NULL` (draft 3.4); sessions, codes, push subscriptions, preferences, idempotency keys deleted (cascade); pending notices to the login or to its guardian record cancelled (draft 3.4); `guardian.user_id = NULL` and `guardian.account_deleted_at = now()` (draft 3.4: the CHECK accepts it, so a guardian without a phone can be unlinked; the clinic can re-invite the parent or record a new contact email). Future seats: the parent is asked to cancel first, or a coordinator handles them. Payment records and images they uploaded stay under the clinic's retention (`uploaded_by_user_id` now points at the erased user); images go on their normal retention date or with family erasure (2). A `privacy_request` row (`account_deletion`, `completed`) records it.
2. **Erasure of a family (privacy request, approved by the DPO):** `lfh.anonymise_family(p_guardian_id, p_privacy_request_id)`, one transaction. **Actor check first (M3e):** the actor is an admin, the request is `erasure`, `in_progress`, has `identity_checked_by_user_id`, and belongs to that guardian; otherwise it returns false and changes nothing.
   - If the family was never served (no participant rows, no consents), it **hard-deletes** the pending links, the clients only this guardian is linked to, the screening requests and the guardian (`outcome_code = 'deleted'`). FK `RESTRICT` makes this fail if any history exists, so history can't be removed by mistake.
   - Otherwise, for each client linked to this guardian **and to no other active guardian**: cancel future seats (single-client appointments → `cancellation_reason = 'client_erased'`; in a Dyad or class only this family's participant row is cancelled, the other family's booking stays), cancel pending notifications, then `given_name = 'Erased'`, `family_name = 'Client'`, `preferred_name = NULL`, `date_of_birth = NULL`, `anonymised_at = now()`; screening requests: `note`, `aac_tool_name` = NULL, `home_languages = '{und}'`, `communication_methods = '{other}'` (neutral values that satisfy the CHECKs).
   - Clients shared with another guardian: only this guardian's link is revoked (`guardian_request`); participant rows where this guardian was the seat's family are re-pointed to the remaining guardian (`NEEDS CLINIC APPROVAL`, custody cases).
   - **The guardian's own waiting AAC screening requests are withdrawn** (0025, ADR 0052 Decision 15), also one that waits again because this erasure cancelled its screening, and one whose link had already ended: they leave the clinic's list, and the child's other parent can ask. No email. A booked request stays with its appointment; if that screening is later cancelled or missed, `screening_back_to_waiting()` sees `guardian.anonymised_at` and ends the request as `withdrawn` (previous appointment kept, no email) instead of leaving it waiting.
   - The guardian: `full_name = 'Erased guardian'`, `contact_email = NULL`, `mobile_phone = NULL`, `anonymised_at = now()`; their account as in (1).
   - **Payment proofs (§5.27, F1):** for every seat of this family (found through the seats, because after an account deletion `user_id` is already NULL; draft 3.4), every seat of this family's erased clients, and every payment this guardian's account uploaded, the `payment_proof` rows (images) are deleted, `payment.reference_no = NULL` and `payment.image_deleted_at = now()`. The payment records (method, status, reviewer, time) stay as history. Pending unpaid seats are cancelled with the other future seats above.
   - Past appointments, participants, eligibility, overrides, payment records and consents stay, pointing at anonymous rows.
   - `email_delivery_issue` rows for the family's addresses deleted.
   - Audit logs are not rewritten: they hold UUIDs and allow-listed non-personal values only (1.11, M5).
   - `privacy_request` → `completed`, `outcome_code = 'anonymised'`.
3. **Retained:** if the clinic must keep a treated child's record for a set period, an erasure request in that period is answered "retained until <date>" (`outcome_code = 'retained_legal_hold'`) and anonymisation runs when it ends. `NEEDS COUNSEL REVIEW`.

---

## 7. Indexes

Rule: every FK gets a btree on the child side (PostgreSQL doesn't create one) unless another index already starts with that column. Indexes ship in the same migration as their table (new, empty tables: plain `CREATE INDEX`; later additions to live tables use `CONCURRENTLY`).

| Table | Index | Serves |
|---|---|---|
| `app_user` | UNIQUE `(email)`; `(role) WHERE status = 'active'` | sign-in; admin-count trigger, staff lists |
| `user_session` | PK `(id_hash)`; UNIQUE `(public_id)`; `(user_id)`; `(absolute_expires_at)` | FK, revoke by handle (G3), "your sessions", purge |
| `auth_code` | UNIQUE `(user_id, purpose) WHERE consumed_at IS NULL`; `(user_id, created_at)`; `(expires_at)` | FK + live code, send-rate count, purge |
| `staff_mfa` | PK `(user_id)` | FK |
| `mfa_recovery_code` | `(user_id)`; `(user_id) WHERE used_at IS NULL` | FK (plain, found with F15: the partial index alone can't serve the FK check), lookup |
| `idempotency_key` | PK `(user_id, key)`; `(expires_at)` | FK, purge |
| `guardian` | UNIQUE `(user_id)`; `(created_by_user_id)`; `(lower(full_name) text_pattern_ops)`; `(contact_email) WHERE contact_email IS NOT NULL` | FK, staff name search, invite email match (`consume_invite`) |
| `client` | `(created_by_user_id)`; `(family_name, given_name)` | FK, staff search |
| `guardian_client_link` | UNIQUE `(guardian_id, client_id) WHERE status IN ('pending', 'confirmed')` (0023); `(closed_by_user_id)` (0021) and `(identity_checked_by_user_id)` (0022), both `WHERE ... IS NOT NULL`, `CONCURRENTLY`; **`(guardian_id)`** (F15: plain FK index; the partial unique can't serve `WHERE guardian_id = $1` for closed and revoked rows); `(client_id, status)`; `(requested_by_user_id)`, `(confirmed_by_user_id)`, `(revoked_by_user_id)`; `(created_at) WHERE status = 'pending'` | `can_see_client`, FKs, link queue |
| `link_invite` | UNIQUE `(guardian_id) WHERE consumed_at IS NULL AND voided_at IS NULL`; `(code_hash) WHERE consumed_at IS NULL AND voided_at IS NULL`; `(guardian_id)`; `(consumed_by_user_id)`, `(created_by_user_id)`; `(expires_at)` | FKs, live invite, code lookup, purge |
| `therapist` | UNIQUE `(user_id)` | FK, `actor_therapist_id()` |
| `meeting_link` | UNIQUE `(therapist_id)`; UNIQUE `(appointment_id)`; `(updated_by_user_id)` | FKs, `join_link()` lookups |
| `booking_type` | UNIQUE `(code)`; `(prerequisite_type_id)`; `(rules_approved_by_user_id)` | lookup, FKs |
| `therapist_booking_type` | PK `(therapist_id, booking_type_id)`; `(booking_type_id, therapist_id)` | "any therapist for type" |
| `booking_type_room` | PK `(booking_type_id, room_id)`; `(room_id)` | room check, FK |
| `clinic_setting` | `(current_consent_version)`, `(updated_by_user_id)` | FKs (one row) |
| `fee` | UNIQUE `(booking_type_id)` (NULLs allowed, many); `(updated_by_user_id)`; `(sort_order) WHERE is_active` | amount due lookup + FK, FK, email list order |
| `client_step_done` | UNIQUE `(client_id, booking_type_id) WHERE ended_at IS NULL` (`step_live`); `(client_id)`; `(participant_id)` not NULL; `(booking_type_id)`; `(marked_by_user_id)` | prerequisite check, FKs |
| `client_eligibility` | UNIQUE `(client_id, booking_type_id) WHERE revoked_at IS NULL`; `(client_id)`; `(booking_type_id) WHERE revoked_at IS NULL`; `(granted_by_user_id)`, `(revoked_by_user_id)` | eligibility check, "ready for dyad" list, FKs |
| `therapist_weekly_hours` | GiST from `weekly_hours_no_overlap`; btree `(therapist_id, iso_weekday)` | FK, slot finder |
| `therapist_time_off` | GiST from `time_off_no_overlap` `(therapist_id, period)`; `(created_by_user_id)` | FK, slot finder |
| `clinic_closure` | GiST from the exclusion `(period)` | slot finder |
| `appointment` | GiST `appointment_therapist_no_overlap` `(therapist_id, slot) WHERE status <> 'cancelled'`; GiST `appointment_room_no_overlap` `(room_id, slot) WHERE ...` | double booking, slot finder, room check |
| | btree `(therapist_id, lower(slot))` | therapist day/week view incl. cancelled; FK |
| | btree `(booking_type_id, lower(slot))` | class list per type, FK |
| | btree `(room_id)`, `(created_by_user_id)`, `(confirmed_by_user_id)`, `(cancelled_by_user_id)` | FKs |
| | btree `(lower(slot)) WHERE status IN ('pending','tentative')` | coordinator pending queue |
| | btree `(class_cutoff_at) WHERE status = 'tentative'` | cut-off job and flags |
| | btree `(lower(slot))` | whole-clinic schedule (FR-35) |
| `appointment_participant` | GiST `participant_client_no_overlap` `(client_id, slot) WHERE status IN (...)`; UNIQUE `(appointment_id, client_id) WHERE status <> 'cancelled'` | per-client guard |
| | btree `(appointment_id, status)` | capacity count, FK |
| | btree `(client_id, slot)` | portal "per child, upcoming and past" (FR-31), FK |
| | btree `(guardian_id)`, `(booked_by_user_id)`, `(telepractice_consent_id)` | FKs, erasure |
| | btree `(appointment_id, waitlisted_at) WHERE status = 'waitlisted'` | waitlist order |
| | btree `(lower(slot)) WHERE status = 'pending' AND payment_required` | **payment approval list, soonest appointment first** (§5.23, FR-30c): join to `payment` waiting rows below |
| `payment` | UNIQUE `(participant_id) WHERE status = 'approved'`; UNIQUE `(participant_id) WHERE status = 'submitted'`; `(participant_id)` (plain FK index, also the 3-per-seat count); `(uploaded_by_user_id, created_at)` (FK, parent's own list); `(reviewed_by_user_id)` | gate check, one waiting per seat, FKs, count |
| `payment_proof` | PK `(payment_id)` | FK, image lookup |
| `booking_override` | UNIQUE `(participant_id, rule) WHERE participant_id IS NOT NULL`; UNIQUE `(appointment_id, rule) WHERE appointment_id IS NOT NULL`; `(approved_by_user_id)`; `(created_at)` | log once per rule (S11) + FKs, override report |
| `aac_screening_request` | `(client_id, status)`; UNIQUE `(screening_appointment_id)`; partial UNIQUE `screening_one_open (client_id)` WHERE open (0026); `screening_previous_appointment (previous_appointment_id)` (0027); `(guardian_id)`, `(submitted_by_user_id)`, `(handled_by_user_id)`; `(created_at) WHERE status IN ('submitted','under_review')` | FKs, coordinator queue |
| `telepractice_consent_text` | PK `(version)`; `(approved_by_user_id)` | FK |
| `telepractice_consent` | UNIQUE `(client_id, booking_type_id, consent_version) WHERE withdrawn_at IS NULL`; **`(client_id)`** (F15: plain FK index); `(guardian_id)`; `(booking_type_id)`; `(consent_version)`; `(recorded_by_user_id)` | consent check, FKs |
| `notification` | `(next_attempt_at) WHERE status = 'pending'`; `(locked_at) WHERE status = 'sending'`; `(created_at) WHERE status = 'failed'`; the 5 unique indexes in 3.7, 6 from part 4 with `notification_recovery_once` (ADR 0045) (incl. `notification_failed_once`, which leads with `failed_notification_id` and so also serves its FK, M1); `(recipient_user_id)`, `(recipient_guardian_id)`, `(participant_id)`, `(auth_code_id)`, `(link_id)`, `(screening_request_id)`; `(created_at)` | worker, reclaim, dashboard, idempotency + FKs, erasure, purge |
| `notification_preference` | PK `(user_id)` | FK |
| `push_subscription` | UNIQUE `(endpoint)`; `(user_id)`; `(session_id_hash)` | `register_push()` endpoint move (M3), FKs |
| `email_delivery_issue` | PK `(email)` | webhook upsert, dashboard |
| `privacy_request` | `(guardian_id)`, `(requested_by_user_id)`, `(identity_checked_by_user_id)`; `(received_at) WHERE status <> 'completed'` | FKs, DPO queue |
| `audit.change_log` | `(table_name, row_id, occurred_at)`; `(actor_user_id, occurred_at)`; BRIN `(occurred_at)` | record history, actor history, purge |
| `audit.access_log` | `(client_id, occurred_at)`; `(actor_user_id, occurred_at)`; `(payment_id, occurred_at) WHERE payment_id IS NOT NULL`; `(guardian_id, occurred_at) WHERE guardian_id IS NOT NULL` ("who read this family's contact details"); `(occurred_at) WHERE outcome <> 'allowed'`; BRIN `(occurred_at)` | "who viewed this child", "who opened this proof", denied review, purge |
| `audit.auth_event` | `(user_id, kind, occurred_at)`; BRIN `(occurred_at)` | cool-down count (`auth_cooldown_until()`, `signin_failed` and `mfa_failed`, ADR 0015), invite count, purge |

Expected size: ~300 families, ~400 appointments/month (ADR 0005). Every table stays under a few hundred thousand rows for years; the audit tables are the largest by rows, `payment_proof` by bytes (worst case 3 × 5 MB per seat, usually under 1 MB per screenshot; bounded by the §16.59 retention period). Monthly partitioning of audit tables is a later option past a few million rows.

---

## 8. FR → table map (Launch 2)

| FR | Where it lives |
|---|---|
| FR-19 sign-in, staff 2nd factor | `app_user`, `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code`, `audit.auth_event` |
| FR-20 role + ownership | RLS (section 4), `guardian_client_link`, helper functions |
| FR-21 add child, link after confirmation | `client`, `guardian_client_link`, `link_invite` |
| FR-22 own details, delete account | `app_user`, `guardian` (column-limited self-updates, 4.6), `privacy_request`, `lfh.delete_own_account()`, 6.2 |
| FR-23 booking flow, offered slots | `booking_type`, `therapist_booking_type`, `client_eligibility`, `client_step_done`, availability tables, `appointment`, `appointment_participant`, `lfh.free_slots()`, `lfh.bookable_types()` |
| FR-24 no double booking (therapist, room) | exclusions on `appointment`; per-client exclusion on `appointment_participant`; `room`, `booking_type_room` |
| FR-25 per-type rules | `booking_type` columns (7 rows), `clinic_setting`, rule triggers |
| FR-26 telepractice consent | `telepractice_consent_text`, `telepractice_consent`, `appointment_participant.telepractice_consent_id` |
| FR-27 reschedule/cancel window | `booking_type.cancel_window`, `appointment.class_cutoff_at`, `revision`, cancellation columns, parent guard trigger |
| FR-28 Play Group | `appointment` (class type, `tentative`, `room_id`, `class_capacity`, `class_min_to_run`, `class_cutoff_at`), `appointment_participant` (`pending`/`confirmed`/`waitlisted`), view `play_group_class`, `lfh.class_seats()`, staff notice `staff_class_below_minimum` |
| FR-29 AAC screening | `aac_screening_request` → `aac_screening` appointment → `client_step_done` → AAC Intervention `prerequisite_type_id` |
| FR-30 act for parents, changes logged | `booked_by_user_id`, `created_by_user_id`, `cancelled_by_user_id`, `consent_method = 'recorded_by_staff'`, `booking_override`, `audit.change_log` |
| FR-30a paid seats, proof upload and approval | `booking_type.requires_payment`, `appointment_participant.payment_required`, `payment`, `payment_proof`, confirm gate and upload checks (3.11), `approve_payment()`, `reject_payment()`, `payment_proof_image()`, `audit.access_log` (`payment_proof`), amount due via `fee` + `seat_amount_due()` |
| FR-30b programs, "session N of [length]" | `booking_type.program_length`, `appointment_participant.session_number` (rest `WAITING §16.46`) |
| FR-30c approval list, soonest first | `payment` (`submitted`) joined to `appointment_participant` on the `(lower(slot)) WHERE status = 'pending' AND payment_required` index |
| FR-05 / FR-10 fee list (Launch 2 onward) | `fee` (1.3a), read by the worker at send time; never in `payload` |
| FR-31 portal appointments per child | `appointment_participant` (own seat only), `appointment`, `therapist`, `room` via RLS |
| FR-32 Join on Zoom | `meeting_link` (default + override), `lfh.join_link()`, `clinic_setting.join_window_before`, `audit.access_log` |
| FR-33 availability, time off, Zoom link | `therapist_weekly_hours`, `therapist_time_off`, `meeting_link` (therapist RLS on own rows) |
| FR-34 therapist day/week view | `appointment (therapist_id, lower(slot))` index |
| FR-35 coordinator views | `appointment` (`pending`, `tentative`), `play_group_class`, `client_ready_for_dyad`, `guardian_client_link` (`pending`), `aac_screening_request`, `notification` (`failed`). Launch 1 forms are emailed, not stored (FR-35 aligned, N10) |
| FR-36 email always + push opt-in, no SMS | `notification` (`email`/`push`), `notification_preference`, `push_subscription` |
| FR-37 generic text | worker templates; `payload` holds no personal data; `clinic_setting.email_includes_meeting_link`, `lfh.meeting_link_for_notification()` |
| FR-38 push opt-in/off | `notification_preference`, `push_subscription` (added or moved only through `lfh.register_push()`, M3) |
| FR-39 no duplicates on retry | `notification` unique indexes, `idempotency_key` |
| FR-40 audit of views and changes | `audit.change_log` (allow-list, Zoom URL fingerprint), `audit.access_log`, `lfh.join_link()` logging, `booking_override` |
| FR-41 sign-out clears device data | DB side: deleting `user_session` cascades `push_subscription` |

---

## 9. Changes vs. the ADRs, the agent file and the brief

"Review" = the architect's decision in `db/data-model-review.md` (drafts 1–2), or the Chief AI's decision on the Guardian re-check (draft 3).

| Item | Before | This draft | Why | Review |
|---|---|---|---|---|
| Services vs booking types | 5 services (brief, agent file) | 7 booking types in `booking_type` (`booking-rules.md`), mapped to 5 public services | Initial Assessment, AAC Screening and AAC Intervention book differently | Accepted (Chief AI updates brief / agent wording) |
| Rule values | columns on `service` | editable data in `booking_type`; triggers read them, no hard-coded numbers | values change after SLP review | Accepted |
| Appointment ↔ client | single client per appointment (agent file "client") | `appointment_participant` 1..n, each with its own `guardian_id`; no `client_id` on `appointment` | Dyad (2 families), Play Group seats, per-family privacy | Accepted |
| Play Group | separate class + enrolment tables (agent file) | class = appointment of a class type; seat = participant (`pending`/`confirmed`/`waitlisted`); view `play_group_class` (security invoker) | one exclusion covers sessions and classes for therapist and room | Accepted |
| Appointment statuses | requested, confirmed, cancelled, completed, no_show (agent file) | appointment: `pending`, `tentative`, `confirmed`, `cancelled`, `completed`; attendance `attended`/`no_show` per participant | `pending` = coordinator approval (Q14); attendance differs per child in a Dyad/class | Accepted (`pending` default still C1) |
| AAC screening outcome | (first draft had proceed / not proceed) | no outcome stored; gate is "screening completed" | `booking-rules.md`: screening is not pass/fail | Accepted |
| Room | optional | required for every face-to-face appointment (CHECK); allowed rooms per type as data | coordinator request 7 | Accepted |
| Telepractice consent | per client | per client **and booking type**, at the current wording version | `booking-rules.md` section 6 | Accepted as built. Whatever C4 decides, `booking_type_id` is kept: if consent becomes per client only, the column stays in place and is no longer checked (§12.13 rules out a drop, also in a down section, ADR 0015 Decision 1) (F12) |
| Overrides | change log only | explicit `booking_override` rows, logged once, from an `override_rules` **column** on the row (draft 1: transaction setting) | coordinator request 6; S11 | Accepted, mechanism changed (S11, A7) |
| Outbox unique key | `(appointment_id, kind, channel)` (ADR 0005) | adds `appointment_revision`, `reminder_offset`, recipient, and `participant_id` (N6) | reschedules need new reminders; each family gets its own copy | Accepted; ADR 0005 section 8 amended (`participant_id` is a further detail of the same key) |
| Who enqueues notices | the API, in the booking transaction (ADR 0005) | internal DB triggers (booking, seat, link, screening, incl. `staff_new_request`), in the same transaction; `lfh_auth` for code and change-of-email emails; `lfh_worker` for job notices | parents must not insert outbox rows; a trigger can't forget a notice | **Accepted by the Chief AI (§16.12, R1)**; ADR 0005 §8 and SKILL §8.2 reworded by the Chief AI |
| `lfh_auth` scope | "before a user is known" (ADR 0001 §4.4) | also the signed-in user's own credential changes, user found only through the session hash | `lfh_app` never touches credential columns | **Accepted by the Chief AI (§16.11, R2)**; ADR 0001 §4.4 and ADR 0003 widened by the Chief AI |
| Payment | none (ADR 0010: site takes no payment) | `payment` + `payment_proof` per seat, `requires_payment` per type copied to the seat, confirm gate trigger for every login, office-only approval that confirms the seat in one transaction | ADR 0011, ADR 0012, §5.22–5.29 | **New in draft 3** (F1) |
| Appointment vs seat status | appointment confirmed by staff, Dyad only with 2 confirmed-or-pending seats | appointment follows its seats; Dyad minimum checked at set-up (`setup_complete_at`) | ADR 0012 Decisions 1 and 4, §6.8 | **New in draft 3** (F4) |
| Fee list | none | `lfh.fee` table, office reads, admin writes, amount redacted in change log, never in payload | ADR 0013, §14.5 | **New in draft 3** (F11) |
| Programs | none | `booking_type.program_length`, `appointment_participant.session_number` | ADR 0011 Decision 8, §5.28 | **New in draft 3** (F5), rest `WAITING §16.46` |
| Code HMAC key | one key (draft 2) | two keys: `CODE_HMAC_KEY`, `RECOVERY_HMAC_KEY` | §16.13 | **Accepted by the Chief AI**; ADR 0003 secrets list updated by the Chief AI |
| `app.role` | set by the app (ADR 0001/0002) | DB derives the role from `app_user`, raises `LF902` if `app.role` differs; human roles only | a wrong role fails loudly | Accepted; ADR 0001 section 4.4 and ADR 0002 amended |
| Jobs and pre-sign-in auth | draft 1: pseudo-roles in `app.role` | separate logins `lfh_worker` and `lfh_auth` with their own grants and policies | a login can't be claimed by `set_config` (M1) | Draft 1 rejected; ADR 0003 role table amended; owner approved the two logins on 2026-12-02 |
| RLS scope | child-related tables (ADR 0002) | all `lfh` and `audit` tables, default-deny restrictive policy; views `security_invoker` | fails closed (M2) | Accepted; ADR 0002 amended |
| Function rights | not specified | `EXECUTE` revoked from `PUBLIC` by default; callable definer functions check the actor; path pinned with `pg_temp` last | M3, S1 | ADR 0002 amended |
| Self-service updates | "S/U own row" | column grants + guard triggers on `app_user`, `guardian`, `therapist` | M4 | ADR 0002 amended |
| Sessions | session stores role (ADR 0002) | no role column; sessions deleted on role/status/password change (definer trigger) | one source of truth; S12 | Accepted; ADR 0002 amended |
| Lockout counters | "counters in the database" | counted from `audit.auth_event` | no extra mutable table | Accepted; ADR 0002 amended |
| Push subscription | per user per device (ADR 0006) | also FK to session with cascade | sign-out deletes it in the DB too | Accepted; ADR 0006 amended |
| Meeting link | text columns (ADR 0001); draft 1 hid them with column grants | staff-only table `lfh.meeting_link`; parents via `join_link()`, worker via `meeting_link_for_notification()` | fails closed (S8, A4) | Accepted, storage changed; ADR 0002 amended |
| Audit content | old/new rows (agent file) | **allow-list** per table; everything else `"[redacted]"`; Zoom URL as host + fingerprint | erasure never rewrites an append-only log (M5, S9) | Accepted with allow-list; ADR 0002 amended; counsel O2 open |
| DDL audit | draft 1 asked about an event trigger | `log_statement = 'ddl'` set at bootstrap; no event trigger | N7, A5 | Accepted |
| Code hashes | "stored hashed" (ADR 0002) | HMAC-SHA-256 with server-side keys (two keys since draft 3) | short codes can't be brute-forced from a stolen dump (N5) | Accepted (§16.13) |
| New tables | | `idempotency_key`, `email_delivery_issue`, `privacy_request`, `room`, `booking_type_room`, `clinic_setting`, `clinic_closure`, `client_step_done`, `client_eligibility`, `booking_override`, `meeting_link`; draft 3: `fee`, `payment`, `payment_proof` | needed by stated requirements | Accepted; `reports` views deferred (N4) |
| DB roles / double booking / no SMS | agent file: app/migrator/readonly; WITHOUT OVERLAPS; SMS prefs | `lfh_*` logins; `EXCLUDE ... WHERE`; push only + email always; no SMS anywhere | corrections already decided | Accepted (ADR 0001, 0003, 0005) |

---

## 10. Migration plan outline (later; each file reviewed with `review-migration` before it runs)

0. **`infra/bootstrap.sql`** (once per environment, as `postgres`, reviewed): the five logins, database owned by `lfh_owner`, `BYPASSRLS` for `lfh_backup`, `btree_gist`, revoke `CONNECT`/`TEMP` on the database and `CREATE` on `public` from `PUBLIC`, `log_statement = 'ddl'` (3.0). Recovery plan: drop and recreate the empty database; nothing else depends on it yet.
1. `0001_schemas_types_privileges`: schemas `lfh`, `audit`; `lfh.timerange`; enums (incl. the draft 3 enums, 1.12); `ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`; default `SELECT` for `lfh_backup`; schema `USAGE` (4.7). Must run before any function exists.
2. `0002_accounts_audit`: auth tables (incl. `app_user.mfa_reset_at`, `user_session.public_id`); actor helpers (`actor_id`, `actor_role` with the TOTP backstop, `is_office`) with their grants; audit tables (incl. `access_log.payment_id`, `access_log.guardian_id`); `audit.block_mutation`, `audit.column_policy`, `audit.redact`, `audit.log_change`; `app_user_guard`; `kill_sessions_on_change` (definer).
3. `0003_people_links`: `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist`, `meeting_link`; guards and change-log triggers.
4. `0004_booking_types_availability`: `booking_type` (incl. `requires_payment`, `program_length`), `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting`, `fee`, eligibility tables, hours, time off, closures.
5. `0005_appointments_payments`: `appointment` (incl. `setup_complete_at`), `appointment_participant` (incl. `payment_required`, `session_number`), `booking_override`, `payment`, `payment_proof`, consent tables, screening requests; exclusion constraints; rule predicates `lfh.rule_*`, `check_override`, rule and column-guard triggers, `appointment_needs_participant` (deferred), sync triggers incl. `participant_status_sync` (3.2a); payment gate, upload checks, `payment_guard`, `payment_needs_image` (deferred) (3.11); booking write keys `appointment_lock_keys`, `participant_lock_keys` and `lock_booking_clients` (granted to `lfh_app` here, 3.1, 4.7); views `WITH (security_invoker = true)`.
6. `0006_notifications_privacy`: outbox (incl. the `payload` key CHECK, `failed_notification_id` and the job-notice key CHECKs, M1) and its unique indexes (incl. `notification_failed_once`), enqueue triggers (incl. `staff_new_request`), `notification_failed_ref_guard`, preferences, push, email issues, privacy requests.
7. `0007_access`: table and column grants for `lfh_app`, `lfh_worker`, `lfh_auth`, `lfh_backup` (4.5, 4.6); all policies; the callable functions of 4.7 (`free_slots`, `bookable_types`, `class_seats`, `join_link`, `create_invite`, `consume_invite`, `delete_own_account`, `admin_reset_mfa`, `anonymise_family`, `run_retention`, `meeting_link_for_notification`, `approve_payment`, `reject_payment`, `payment_proof_image`, `seat_amount_due`, `guardian_contact`, `register_push`), each created, revoked from `PUBLIC` and granted in the same transaction; the internal helper `session_is_actors` is created there with no grant (M3); `auth_cooldown_until` (`EXECUTE` for `lfh_auth` only) and, after it, the trigger `session_verify_cooldown_guard` on `user_session` (draft 3.3, ADR 0015), both in 0007 so the function is created and granted in one transaction before anything uses it.
7a. `0008_check_invite` (ADR 0027): `lfh.check_invite()` for `lfh_auth` only (4.7). Down: drops only the function (no table, column or row). Tests: `db/tests/15_check_invite.sql`; `30_undo_0007.sh` runs 0008's down before 0007's.
7b. `0009_set_password_code_policy` (ADR 0035 Decision 2): on `lfh.auth_code`, for `lfh_auth` only, 0007's one `FOR ALL` policy becomes one policy per command, with `auth_code_auth_insert` (4.5), and the table-level `UPDATE` grant becomes `UPDATE (attempts, consumed_at)` (4.6). Down: puts back 0007's policy and grant (no table, column or row). Tests: `db/tests/19_set_password_code.sql`; `30_undo_0007.sh` runs 0009's down first. The ADR 0034 setup steps (`infra/first-staff-account.sql`, `infra/first-staff-account-undo.sql`) are not migrations; their test is `db/tests/19b_first_staff_account_setup.sql`.
7c. `0010_recovery_codes_notice_enum` (ADR 0045): the enum values `recovery_codes_notice` and `recovery_codes_replaced` (1.12 step 1). Down: recovery note only (an enum value has no honest down; left unused).
7d. `0011_notification_recovery_once` (ADR 0045): the unique index `notification_recovery_once`, built `CONCURRENTLY` (1.12 step 2, 3.7). Down: drops only the index.
7e. `0012_recovery_codes_notice` (ADR 0045 Decision 1): the kind's CHECKs (`NOT VALID`), the `lfh_auth` insert policy and the commit guard (1.12 step 3, 4.5, 4.7). Down: 0006's CHECKs and 0007's policy back, the guard gone; queued rows stay.
7f. `0013_validate_recovery_notice_checks` (ADR 0045): validates 0012's three CHECKs in their own transaction (1.12 step 4). Down: nothing to undo.
7g. `0014_booking_email_meeting_link` (ADR 0046 Decision 4, `SKILL.md` §7.9): `CREATE OR REPLACE` of `lfh.meeting_link_for_notification()` (4.7: adds `appointment_rescheduled`, the recipient guardian check, `confirmed` and not ended) and one `UPDATE` turning `clinic_setting.email_includes_meeting_link` on. Chosen over a one-time step because it is a clinic policy value with no personal data that must be the same in every environment and in a fresh database (§12.12). No table DDL; locks: one function and one row. Down: puts back 0007's function body and turns the setting off. Tests: `db/tests/28_case3_email_link.sql`; `30_undo_0007.sh` runs 0014's down first.
7h. `0015_therapist_change_drops_override` (`SKILL.md` §7.12, ADR 0046 amendment 2): the trigger `appointment_therapist_link` (AFTER UPDATE OF `therapist_id`, only when it really changes) and its SECURITY DEFINER function delete the appointment's override link (1.8). No existing row is touched; locks: one instant SHARE ROW EXCLUSIVE on `appointment` for CREATE TRIGGER. Down: drops only the trigger and the function. Tests: `db/tests/28_case3_email_link.sql`; `30_undo_0007.sh` runs 0015's down after 0016's.
7i. `0016_staff_payment_proof` (ADR 0046 Decision 3, ADR 0047): the enum `lfh.payment_source` and the column `payment.source` (`ADD COLUMN ... NOT NULL DEFAULT 'portal'`, a catalog-only change, then `DROP DEFAULT`; existing rows were all parent uploads); `CREATE OR REPLACE` of `audit.column_policy()` (logs `source`, §10.4), `payment_insert_scope`, `payment_insert_guard` (sets `source`, refuses a therapist uploader) and `payment_guard` (`source` never changes); policies `payment_office_insert` and `payment_proof_office_insert`; the function `lfh.staff_proof_status()` (4.7). Locks: a short ACCESS EXCLUSIVE on `payment` for the catalog change, no rewrite or scan. Down: drops the function and the two policies, puts back 0005's scope and insert triggers and the `'portal'` default; recovery note: the column and its type stay (§12.13), and so do the `column_policy()` and `payment_guard` versions that name it. The up section runs again on top of the down. Tests: `db/tests/29_case15_16_staff_proof.sql`, `29_staff_parent_upload_concurrent.sh`; `30_undo_0007.sh` runs 0016's down first and its up again.
7j. `0017_seat_functions_confirmed_link` (Architecture Guardian run 1 on 0016, L2): `CREATE OR REPLACE` of `lfh.staff_proof_status()` and `lfh.seat_amount_due()` with one more condition on the parent branch, `lfh.can_see_client(s.client_id)` (a confirmed link to the seat's child), so a parent still named as a seat's guardian after the link was revoked, or with a link never confirmed, gets NULL (4.7; cases 4, 15). Same arguments, result, volatility, definer and `search_path`, so the grants stay. No lock on a table, no scan. Down: the 0016 and 0007 bodies again. A new migration rather than an edit of 0016, because 0016 has already run on the branch's developer and test databases. Tests: `db/tests/31_parent_link_seat_functions.sql`; `30_undo_0007.sh` runs 0017's down first and its up again.
7k. `0018_parent_seat_reads` (ADR 0046 step (c), ADR 0047 Decisions 2, 5, 6): two new SECURITY DEFINER functions, `lfh.parent_seat_proofs()` and `lfh.parent_notice_queued()` (4.7), `search_path` pinned, `EXECUTE` revoked from `PUBLIC` and granted to `lfh_app` only. Read-only; no table, column, policy or row changes; no lock on a table beyond the reads of a call. Chosen over widening parent RLS on `payment` or `notification`, which would show a parent staff-added rows or outbox payloads. Down: drops only the two functions. Tests: `db/tests/32_parent_seat_reads.sql`; `30_undo_0007.sh` runs 0018's down first and its up again.
7l. `0019_child_link_enums` (ADR 0051, ADR 0023): three `link_status` values and one `notification_kind` value, alone in their file (§12.6). Down: nothing to undo (an enum value can't be dropped).
7m. `0020_child_link_requests`: columns and CHECKs (`NOT VALID`) on `guardian_client_link`, three settings and their two CHECKs (`NOT VALID`), the narrower access, the guard, limit, version and birth date rules, the functions of 4.7, the emails, and `anonymise_family()` / `run_retention()` for closed and expired requests. Locks: short ACCESS EXCLUSIVE on `guardian_client_link` and `clinic_setting`, no rewrite, no index build; `lock_timeout` 5 s. Down: the functions, triggers and type go and 0003's / 0006's bodies come back; the columns (who answered what), the settings and the narrower access stay.
7n. `0021_link_closed_by_index`: partial index `link_closed_by` on the new FK, `CONCURRENTLY`, outside a transaction, the one statement in its file. Down: drops it.
7o. `0022_link_identity_checked_by_index`: partial index `link_identity_checked_by`, the same way. Down: drops it.
7p. `0023_link_open_pair_index`: unique index `link_open_pair`, `CONCURRENTLY`, outside a transaction. Down: drops it.
7q. `0024_validate_link_requests`: validates 0020's six CHECKs (four on `guardian_client_link`, two on `clinic_setting`) and drops `link_live_pair`. Down: `link_live_pair` back by name, with the newer predicate.
7r. `0025_aac_screening_requests` (ADR 0052, ADR 0023): the columns, setting, CHECKs (`NOT VALID`), triggers, functions, policies, worker column and emails of 1.7 and 4.7, and `anonymise_family()` with Decision 15. Locks for one short transaction (`lock_timeout` 5 s): ACCESS EXCLUSIVE on `aac_screening_request` and `clinic_setting`; SHARE ROW EXCLUSIVE on `appointment` (the new foreign key) and `appointment_participant` (the new trigger). Down: the functions, triggers and worker grant go; 0006's `enqueue_screening()` and 0020's `withdraw_own_request()` and `anonymise_family()` are back; every column, CHECK, type, row and the narrower read policies stay.
7s. `0026_screening_one_open_index`: partial unique index `screening_one_open`, `CONCURRENTLY`, outside a transaction. Down: drops it.
7t. `0027_screening_previous_index`: partial index `screening_previous_appointment`, the same way. Down: drops it.
7u. `0028_validate_screening_requests`: validates 0025's CHECKs. Down: nothing to undo.
7v. `0029_session_record_columns` (ADR 0053): three nullable columns, the recorded-by FK (the new column is empty), and the new columns in `audit.column_policy`. `0030`-`0032` (CONCURRENTLY): `step_live`, `step_client`, `step_participant`. `0033`, `0034` (CONCURRENTLY): drop `step_client_type` and `step_participant_key`, replaced by the three before. `0035` (CONCURRENTLY): `participant_recorded_by`. `0036_session_record_rules`: the functions and two triggers; `lock_timeout` 5 s, the triggers take SHARE ROW EXCLUSIVE on the two booking tables for this short transaction, no row rewritten or scanned.
7w. `0037_add_family` (ADR 0054): `CREATE OR REPLACE FUNCTION` only (seven new functions, `link_guard()` and `guardian_guard()` stricter). No table lock, no row read or rewritten; safe to run again; the previous API release works with it.
7x. `0038_account_details_enums` (ADR 0055): the two `ADD VALUE IF NOT EXISTS` alone; recovery-note down. `0039_details_notice_once` (`transaction:false`): `CREATE UNIQUE INDEX CONCURRENTLY notification_details_once`; down drops it CONCURRENTLY. `0040_account_details_and_links`: `ADD COLUMN guardian.phone_changed_by_parent_at` (nullable, no default: no rewrite), `column_policy()`, the three notification CHECKs `NOT VALID`, three triggers, the functions; `lock_timeout` 5 s. `0041_validate_account_details`: the three `VALIDATE`s. The previous API release works with all four (it changes no name or phone and ends no link).
7y. `0042_invite_email_password_last` (ADR 0071, ADR 0072): `CREATE OR REPLACE FUNCTION` for `create_invite()`, `check_invite()`, `consume_invite()` and `app_user_guard()`, the new `finish_parent_sign_up()`, the new trigger on `guardian`, and the policy `auth_code_auth_insert` replaced; `lock_timeout` 5 s, no row read or rewritten, safe to run again. The previous API release works with it except one step: its email check gets `LF018` and answers 500, the code isn't used up, and the person finishes on the new page. This is the one exception to `SKILL.md` §12.4, approved by the project owner for this migration only (ADR 0072 Decision 7). Production accounts are off until Launch 2 (ADR 0042).
8. Seeds (local/staging only, separate from migrations, §12.12): 7 booking types with the `booking-rules.md` suggestions (`rules_approved_at = NULL`; `requires_payment` true for `initial_assessment` only; `program_length` as in 1.3), 2 rooms, 2 synthetic therapists ("Therapist A", "Therapist B") with `https://example.invalid/...` meeting links, synthetic families ("Guardian Test 01", "Client Test 01"), the test cast of CLAUDE.md (Parent A / A1, Parent B / B1, Therapist 1 and 2, Coordinator, Admin), synthetic payment images (a generated 1×1 PNG, never a real receipt), and `fee` lines with labels only and `amount_php = NULL` (no real or invented fees, §1.8); never real people.

**Down sections and recovery notes (F3; decided by ADR 0015 Decision 1, `SKILL.md` §12.13).** §12.13 says a migration never drops a table or column that holds history, and the owner decided on 2026-12-05 that this covers `-- migrate:down` sections and migrations not yet run in production, including this first set written before Launch 2:
- **0001 to 0006** have **no DROP statements** in their `-- migrate:down` sections for tables that hold history (audit tables; `app_user`, `guardian`, `client`, `guardian_client_link`, `therapist`, `appointment`, `appointment_participant`, `booking_override`, `payment`, `payment_proof`, consent tables, eligibility and step tables, screening requests, privacy requests). Each has a **written recovery note** instead (§12.2): what to do if the deploy is bad (restore the pre-deploy dump taken by the deploy, §2.15; or, before Launch 2 opens, recreate the empty database from `infra/bootstrap.sql` and re-run the migrations), and a `-- migrate:down` that raises a clear error rather than dropping anything.
- **Operational tables** (rows deleted by retention, §10.13: for example `user_session`, `auth_code`, `idempotency_key`, `notification`, `push_subscription`, `email_delivery_issue`) are created in 0001–0006 too, whose downs drop nothing at all. Whether an undo step may drop an operational table such as the outbox is the still-open part of §16.44 (owner); no down in this plan does, so nothing here waits on it. A later down that would drop one is a Stop Condition for the owner (`WAITING §16.44`).
- **0007** keeps a real down: it revokes grants and drops policies and functions, and touches no data. ADR 0015 Decision 1 allows an undo that drops only non-history objects. **0008**'s down drops only `check_invite()`. **0009**'s down puts back 0007's one `auth_code` policy and its table-level `UPDATE` grant. **0042**'s down puts back 0040's `app_user_guard()` and drops `finish_parent_sign_up()`; the stricter invite functions, trigger and policy stay, because every earlier release works with them.
- **Tests and development don't run undo steps.** To reset, the developer rebuilds a fresh test database (`infra/bootstrap.sql`, then `dbmate up`, then the synthetic seeds); CI does the same for every run (§12.11). A test that needs an earlier schema builds a fresh database migrated only up to that migration.
- CI flags `DROP TABLE` and `DROP COLUMN` in up **and** down sections (ADR 0009 and ADR 0015 follow-ups; check list below).

Fail-closed order: every table is created with `ENABLE ROW LEVEL SECURITY` in its own migration (§12.5), and no app login has a table grant before `0007`, so a half-applied set exposes nothing. All of 0001 to 0007 ship in one deploy before Launch 2 opens, so there is no live traffic between them.

The first migrations create empty tables, so lock budget is not a concern. The part-4 order for the `recovery_codes_notice` kind (ADR 0045) is in 1.12. Later: `ALTER TYPE ... ADD VALUE` has no honest `down` (recovery note: leave the value unused); new CHECKs on live tables use `NOT VALID` then `VALIDATE`; new indexes on live tables use `CONCURRENTLY` with `-- migrate:up transaction:false`; every new column on an audited table is added to `audit.column_policy()` in the same migration (CI fails otherwise); a history column that is no longer used stays in place (§12.13).

**CI checks** (run against a freshly migrated database, §12.11): views without `security_invoker` (4.4); functions without a pinned `search_path` or executable by `PUBLIC` (4.7); `EXECUTE` grants vs the expected list; table/column grants vs 4.5 / 4.6 (no table-level UPDATE on `app_user`, `guardian`, `therapist`; no `lfh_app` SELECT on `guardian.mobile_phone`, `guardian.contact_email`, and no `lfh_app` grant of any kind on `link_invite.code_hash`; no grant at all on `payment` / `payment_proof` for `lfh_worker` and `lfh_auth`; no `lfh_app` grant on `user_session`, `staff_mfa`, `mfa_recovery_code` or INSERT on `audit.auth_event` / `lfh.notification`; no grant of any kind on `app_user.mfa_reset_at` (G1, G3); no INSERT or UPDATE grant on `notification.created_at` for any login (the key of `notification_recovery_once`, ADR 0045); no INSERT or UPDATE grant of any kind on `user_session.created_at`, and no INSERT on `user_session.mfa_verified_at` (L3, H1); no `lfh_app` INSERT or UPDATE on `push_subscription` and no `EXECUTE` on `session_is_actors` (M3); every `lfh_auth` session-keyed statement not tagged as one of the five ungated rows of the 1.1 table carries the second-factor gate (1.1, H1); no SELECT on `payment_proof` for any login but `lfh_backup`); every audited column classified exactly once (3.8); `payment_proof` has no change-log trigger, or has one with `image` redacted (1.11). **Draft 3.3:** the set of SECURITY DEFINER functions (`pg_proc.prosecdef`, schemas `lfh` and `audit`) equals an expected list kept with the tests: every function marked definer in 4.7 and the definer trigger functions named in sections 1 and 3, **including `notification_failed_ref_guard`** (and, from part 4, `recovery_codes_notice_guard`, ADR 0045) (1.9); a definer function not on the list, or a listed one that is invoker, fails CI (`session_verify_cooldown_guard` and `auth_cooldown_until` are on the invoker side); `EXECUTE` on `auth_cooldown_until` for `lfh_auth` only (4.7). **File check on the migration files (not the database):** `DROP TABLE` or `DROP COLUMN` in an up **or** a `-- migrate:down` section is flagged and fails CI until the PR shows the object holds no history (§12.13) and is not an operational table while §16.44 is open (ADR 0009, ADR 0015 follow-ups).

**Database tests** (plain SQL or pgTAP in CI; synthetic users and families only; each test sets `app.user_id`/`app.role` for a synthetic actor, or connects as the named login; every "must fail" write is sent **straight to the database**, bypassing the API, per CLAUDE.md Definition of Done). Case numbers are the CLAUDE.md API permission test suite; the API tests for the same cases are written with the endpoints.

*Rows and roles*
- Per role, visible rows on every table; Parent A asks for Parent B's child → 0 rows; in the synthetic Dyad each family sees exactly 1 participant row (cases 1, 2).
- A parent sees 0 rows in `client_ready_for_dyad`, and in `play_group_class` only what RLS allows (M2).
- `bookable_types(<other family's child>)` → 0 rows; `join_link()` for a parent outside the window → NULL and a committed `denied` row; `check_override()` / `run_retention()` / `meeting_link_for_notification()` called by `lfh_app` → permission denied (M3).
- A parent tries `UPDATE app_user SET role = 'admin'` on self → `LF018`; a therapist tries to change `therapist.user_id` → permission denied (M4, case 8).
- A coordinator changes a parent's status → `LF018` (F2, `WAITING §16.14`); an admin disables a synthetic parent → that parent's `user_session` rows and push subscriptions are gone (S12, case 11).
- A coordinator inserts a `therapist` row → refused; an admin → allowed (F16).
- A therapist `SELECT mobile_phone` or `contact_email` from `lfh.guardian` → permission denied; `guardian_contact()` by a therapist → empty set; by Parent A for Parent B's guardian row → empty set (F10, cases 1, 5).
- A coordinator `SELECT code_hash FROM lfh.link_invite` → permission denied; a direct `INSERT INTO lfh.link_invite` → permission denied; `create_invite()` as a coordinator → an invite id (never the hash), as a parent or therapist → NULL (F9).
- A staff user with no `staff_mfa` row: `actor_role()` → NULL and every table returns 0 rows on `lfh_app` (F8, case 10 database half).

*Admin MFA reset and enrolment (G1, §3.16; cases 10, 11)*
- Synthetic Therapist 1 has an enrolled TOTP, two live sessions (S-old-1, S-old-2), a push subscription on S-old-1 and 10 recovery codes. Admin calls `admin_reset_mfa(<Therapist 1>)` → true; in the same committed transaction: 0 `user_session`, 0 `push_subscription`, 0 `mfa_recovery_code` and 0 `staff_mfa` rows for Therapist 1, `app_user.mfa_reset_at` set, exactly one `audit.auth_event` row `mfa_reset_by_admin` with `user_id` = Therapist 1 and `actor_user_id` = Admin.
- **Old session can't enrol:** as `lfh_auth`, the 1.1 enrolment statements with S-old-1's hash → the lock step returns no row and the INSERT inserts 0 rows; a hand-written `INSERT INTO lfh.staff_mfa VALUES (<Therapist 1>, ...)` on `lfh_auth` while Therapist 1 has no session newer than `mfa_reset_at` → `42501` (policy `staff_mfa_auth_insert`); the same for `mfa_recovery_code` (`recovery_code_auth_insert`).
- **Old session reads nothing:** the sign-in lookup with S-old-1's hash finds no row; on `lfh_app` with `app.user_id` = Therapist 1, `actor_role()` → NULL and `appointment`, `appointment_participant`, `client`, `meeting_link` return 0 rows; `join_link(<Therapist 1's appointment>)` → NULL.
- **Race:** `admin_reset_mfa()` and an enrolment with S-old-1's hash started together from two connections → in either order, Therapist 1 ends with no `staff_mfa` row (the row lock on `app_user` serialises them, 1.1).
- **New session can enrol:** Therapist 1 signs in again (new session created after `mfa_reset_at`) → the enrolment statements insert one `staff_mfa` row; a second enrolment on the same session → 0 rows (`ON CONFLICT DO NOTHING`, no overwrite).
- `admin_reset_mfa()` by a coordinator, by an admin on their own account, or on a parent → false, no row changed, no event logged.

*Sign-out and "your sessions" on `lfh_auth` (G3; case 11)*
- Synthetic staff user after `set_password` and sign-in (no TOTP yet, so `actor_role()` is NULL on `lfh_app`): sign-out on `lfh_auth` with their session hash deletes that session, writes one `signout` event, and the next lookup with that hash finds nothing. The same right after an admin MFA reset, with the new pre-enrolment session.
- Parent A, two sessions: "your sessions" with session 1's hash lists 2 rows with `public_id` and no `id_hash`; revoke by session 2's `public_id` → deleted, its push subscription gone, one `session_revoked` event; revoke with Parent B's `public_id` → 0 rows deleted, Parent B's session untouched; "sign out everywhere" → 0 sessions left for Parent A only.
- As `lfh_app` (any actor): `SELECT` / `DELETE` on `lfh.user_session` → permission denied; `INSERT INTO audit.auth_event` → permission denied. `INSERT INTO lfh.push_subscription` as Parent A → permission denied (no grant, M3); `register_push()` with Parent B's session hash as Parent A → false, no row changed.
- **Expired session can't sign out everywhere (L2):** Parent A with session 1 past `idle_expires_at` (or past `absolute_expires_at`) and a live session 2 → "sign out everywhere" with session 1's hash deletes 0 rows; session 2 still exists; no `session_revoked` event. "Sign out (this device)" with session 1's hash still deletes session 1.
- **`created_at` can't be faked (L3):** as `lfh_auth`, `INSERT INTO lfh.user_session (id_hash, user_id, ..., created_at) VALUES (..., now() + interval '1 day')` → permission denied; the same with `mfa_verified_at` → permission denied; `UPDATE lfh.user_session SET created_at = ...` → permission denied. A session inserted with the allowed columns has `created_at` = the transaction time and `mfa_verified_at` NULL.

*Unverified staff sessions (H1, ADR 0014 Decision 6, `SKILL.md` §3.13; cases 10, 11)*
Synthetic Therapist 1 has an enrolled TOTP, 10 recovery codes, a password, and two live sessions: S-unv (signed in, second factor **not** done, `mfa_verified_at` NULL) and S-ok (verified). Each statement below is the 1.1 statement sent as `lfh_auth` with S-unv's hash, straight to the database:
- New recovery codes (delete and insert steps) → 0 rows each, 0 `notification` rows and 0 `recovery_codes_replaced` events; the 10 old codes are unchanged. The count of unused codes (1.1) → no row. A hand-written `INSERT INTO lfh.mfa_recovery_code` for Therapist 1 while S-unv is their only live session → `42501` (`recovery_code_auth_insert`).
- "Your sessions" list → 0 rows; revoke S-ok by its `public_id` → 0 rows, S-ok still exists; "sign out everywhere" → 0 rows, both sessions still exist.
- Password change → 0 rows, `password_hash` and `password_changed_at` unchanged, no `password_changed` event; email change request → 0 `auth_code` and 0 `notification` rows; email change confirm with a valid `change_email` code made earlier from S-ok → 0 rows, `app_user.email` unchanged.
- Still allowed: "sign out (this device)" with S-unv's hash → 1 row deleted. The second-factor check with S-unv's hash → `mfa_verified_at` set on S-unv only.
- The same statements with S-ok's hash → each succeeds (positive control, so the 0-row results above come from the gate, not a broken statement).
- **New recovery codes replace the old ones (ADR 0044 Decision 3, `SKILL.md` §3.13):** with S-ok's hash, the 1.1 "new recovery codes" transaction (password re-checked) commits 10 new hashes. Then, as `lfh_auth`, the second-factor step on a new unverified session with one of the **old** codes → no unused code matches, `mfa_failed` logged, `mfa_verified_at` stays NULL; the same with one of the **new** codes → accepted, its `used_at` set, `recovery_code_used` logged; that same new code again on another unverified session → refused (`mfa_failed`), so single use still holds. Exactly 10 `mfa_recovery_code` rows exist for Therapist 1 after the replace, none of them old.
- **First enrolment:** a synthetic staff user after `set_password` and sign-in (no `staff_mfa` row, one unverified session S-new, a second unverified session S-other) → the 1.1 enrolment steps with S-new's hash insert one `staff_mfa` row and set `mfa_verified_at` on S-new only; S-other stays NULL. A second enrolment run → 0 rows in steps 2 and 3, `mfa_verified_at` on S-new unchanged.
- **Who can be verified:** as `lfh_auth`, `UPDATE lfh.user_session SET mfa_verified_at = now()` on a parent's session, or on a staff session whose user has no `staff_mfa` row → `42501` (`session_auth_update`).
- Parent A (role `parent`, `mfa_verified_at` NULL) → list, revoke, sign out everywhere and password change all work (the gate names the parent role).
- `register_push()` on `lfh_app` as Therapist 1 with S-unv's hash → false, no row (`session_is_actors()` needs a verified staff session).
- **Enrolment step 3 only after step 2 inserted a row (draft 3.3, optional finding):** a synthetic staff user after `set_password` and sign-in with two unverified sessions S-new and S-other; the auth module's enrolment run with S-new and with S-other from two connections at the same moment → exactly one `staff_mfa` row; the other run's step 2 reports 0 rows, the module rolls back without sending steps 3 and 4 (integration test of the auth module against the real database), so only the winning session has `mfa_verified_at` set and only one set of 10 recovery codes exists.

*New recovery codes notice and code count (ADR 0045, `SKILL.md` §3.13, §8.2; cases 10, 14). Part 4; database tests unless marked API*
Synthetic Therapist 1 has an enrolled TOTP, 10 recovery codes, a password and a verified session S-ok; each transaction is the 1.1 one, sent as `lfh_auth` straight to the database.
- **One notice per replacement, in the same transaction:** the "new recovery codes" transaction with S-ok's hash (password re-checked) → after commit exactly one `recovery_codes_notice` row: `channel = 'email'`, `recipient_user_id` = Therapist 1, `status = 'pending'`, `payload` NULL, `auth_code_id` NULL, `created_at` equal to the new codes' `created_at`. The same transaction rolled back after step 3 → no notice and the 10 old codes still there. Replaced a second time (a new transaction) → two notice rows in all, one per replacement.
- **One auth event per replacement, in the same transaction:** the same committed replacement → exactly one `audit.auth_event` row of kind `recovery_codes_replaced`: `user_id` and `actor_user_id` = Therapist 1, `request_id` = the one sent, `occurred_at` equal to the notice's `created_at`. Rolled back after step 3 → no event. Two replacements in two transactions → two events. The table's columns (from `information_schema.columns`) are exactly `id`, `occurred_at`, `user_id`, `kind`, `actor_user_id`, `request_id`: there is no IP column to fill; searched as text, the row holds no code and no count. `auth_cooldown_until()` is unchanged by 5 such events (it doesn't count them).
- **None at first enrolment:** a synthetic staff user after `set_password` and sign-in, the 1.1 enrolment steps 1–4 with a fresh session → one `staff_mfa` row, 10 codes, **0** `recovery_codes_notice` rows and **0** `recovery_codes_replaced` events (step 2 of "new recovery codes" deleted nothing; one `mfa_enrolled`). The same after an admin MFA reset and a new enrolment (the reset deleted the codes): 0 notices from the enrolment.
- **None on a refused or failed attempt:** (a) wrong current password → one `recheck_failed`, 0 notices, 0 `recovery_codes_replaced` events, old codes unchanged; (b) during a cool-down → one `cooldown_refused`, 0 notices, 0 events; step 2 sent anyway during the cool-down → 0 rows deleted, 0 notices, 0 events; (c) with an unverified session S-unv → 0 rows, 0 notices, 0 events (block above); (d) with a parent's session → 0 rows, 0 notices, 0 events.
- **Enqueued twice → one row (`SKILL.md` §8.3, §15.9; the CI "every kind" test, 3.7):** as `lfh_auth`, in one transaction with a new set for Therapist 1, the notice inserted twice with `ON CONFLICT DO NOTHING` → one row (`notification_recovery_once`); without `ON CONFLICT` the second insert → `23505`.
- **The database refuses what the statements must not do:** as `lfh_auth`, a transaction that deletes Therapist 1's codes and inserts a new set **without** the notice, or with the notice but **without** the `recovery_codes_replaced` event → `23514` at `COMMIT` (`recovery_codes_notice_guard`), codes unchanged; an `audit.auth_event` insert naming `occurred_at` → permission denied; a transaction that inserts a `recovery_codes_notice` for Therapist 1 with no new set → `23514` at `COMMIT`; a `recovery_codes_notice` with a payload (`{"code":"000000"}`) or an `auth_code_id` → `23514` (`notification_recovery_notice`), with `not_before` in the future, for a parent, for a staff user with no verified live session, or during a cool-down → `42501` (`notification_auth_insert`); naming `created_at` → permission denied (4.6). `admin_reset_mfa()` (as an admin on `lfh_app`) deletes the codes and commits with no notice (the guard acts only for `lfh_auth`).
- **Payload holds nothing (case 14):** after the replacement, the notice row's `payload` is NULL; searched as text, no `notification` row, `audit.auth_event` row or `audit.change_log` row holds any of the 10 new codes or an old code, a number of codes, an IP address or the session's `device_label`. After the worker sends it (fake SMTP, API test), the email body and subject hold no code, count, IP address or device; the subject and preview line are the generic ones (§8.9).
- **Worker (API test, fake SMTP, `MAIL_TRANSPORT=smtp`):** the notice is sent to `app_user.email` and ends `sent`; with a `4xx` it is retried on the §8.6 schedule and is still tried after 16 minutes (not cut off like a code row); a row created more than 24 hours earlier and never tried ends `cancelled`, not sent; `5xx` → `failed`, `last_error_code` kept; the account `disabled` → still sent; `erased` → `cancelled`. With `MAIL_TRANSPORT=memory` it stays `pending`.
- **The count (API test, through `/api/v1`, and the 1.1 read as `lfh_auth`):** Therapist 1 with 10 new codes → `unused = 10`, `set_size = 10`; one code used at a second-factor step → 9; a wrong recovery code (`mfa_failed`) → still 9; a new set → 10 again. The answer holds two numbers only (no code, hash, id or time). Therapist 2's session reads Therapist 2's numbers only; a body or query `user_id` is ignored.
- **Who can't read the count (case 10):** a parent session → refused through the API (staff route) and no row from the 1.1 read; an unverified staff session (S-unv) → `401 second_factor_required` through the API and no row from the read (the `GROUP BY` returns no row, not zeros); a signed-out or expired session → `401` and no row (case 11). As `lfh_app` (any actor), `SELECT count(*) FROM lfh.mfa_recovery_code` → permission denied.

*Per-account cool-down: sign-in and second-factor failures together (ADR 0015 Decision 2, `SKILL.md` §3.18; cases 10, 11)*
Synthetic Therapist 1 has an enrolled TOTP with a test-only secret, 10 recovery codes and one live unverified session S-unv. Each attempt is the 1.1 second-factor transaction sent as `lfh_auth` straight to the database; earlier failures are inserted by the test setup as `lfh_owner` with chosen `occurred_at` values where a test needs past times.
- **The 6th wrong code within 15 minutes is refused:** 5 attempts with wrong TOTP codes → 5 `mfa_failed` rows and one `lockout_started` row after the 5th; a 6th attempt with a wrong code → step 2 returns a time (5th failure + 15 minutes), the code is not checked, no 6th `mfa_failed` row is written (one `cooldown_refused` row is). The same with wrong recovery codes: each is logged as `mfa_failed` (never another kind), and the 6th is refused.
- **A correct code during the cool-down is refused:** after the 5 failures, the right TOTP code for the current step → step 2 returns a time and the transaction stops; `staff_mfa.last_used_step` unchanged, S-unv's `mfa_verified_at` still NULL. Sent anyway, step 4b's `UPDATE lfh.user_session ... SET mfa_verified_at` → 0 rows (statement condition), and a hand-written `UPDATE lfh.user_session SET mfa_verified_at = now() WHERE id_hash = <S-unv>` → `LF040` (`session_verify_cooldown_guard`). A correct unused recovery code → refused the same way and stays unused (`used_at` NULL). First enrolment of a synthetic unenrolled staff user in cool-down → step 1b stops it, and step 3 sent anyway → `LF040`.
- **Mixed failures count together:** 3 `signin_failed` and then 2 `mfa_failed` within 15 minutes → `auth_cooldown_until()` returns a time; a sign-in with the right password → the session `INSERT` is refused (`42501`, policy `session_auth_insert`), and a second-factor attempt with the right code is refused as above. Also in the other order (2 `mfa_failed`, then 3 `signin_failed`). Positive control: 2 `signin_failed` and 2 `mfa_failed` → NULL, and the right code verifies S-unv.
- **Window and end:** 5 failures with the 5th 14 minutes ago → cool-down until the 5th + 15 minutes; with the 5th 16 minutes ago → NULL and the right code verifies S-unv; 5 failures spread over 20 minutes, never 5 within 15 → NULL. `code_failed` and `invite_failed` rows don't count (5 of them → NULL).
- **Concurrent guesses:** no earlier failures; 10 wrong-code attempts sent from 10 connections at the same moment → exactly 5 `mfa_failed` rows; the other 5 attempts stop at step 2 (the account row lock serialises them, 1.1).
- **A verified session keeps working:** Therapist 1's other session S-ok, verified before the failures → during the cool-down the per-request extend (`last_seen_at`, `idle_expires_at`) on S-ok updates 1 row, no `LF040`.
- **Parents too:** Parent A with 5 `signin_failed` in 15 minutes → a new session `INSERT` for Parent A → `42501` (`session_auth_insert`); Parent B unaffected.
- **Only `lfh_auth` may call it:** `lfh.auth_cooldown_until()` as `lfh_app` or `lfh_worker` → permission denied.
- **Wrong re-check passwords lock the account (Q-R4a, ADR 0015 Decision 2 clarification):** Therapist 1 with verified session S-ok sends 5 password changes with a wrong current password (the 1.1 re-check transaction as `lfh_auth`) → 5 `recheck_failed` rows, one `lockout_started`, `password_hash` unchanged; a 6th password change with the **right** current password → step 2 returns a time, the password is not checked, one `cooldown_refused` row and nothing else written; the change `UPDATE` sent anyway → 0 rows. The same 5-then-refused pattern for new recovery codes (insert sent anyway → 0 rows, and a hand-written `INSERT INTO lfh.mfa_recovery_code` → `42501`, policy `recovery_code_auth_insert`) and for the email change request (0 `auth_code` and 0 `notification` rows).
- **Enrolment re-check on an unverified staff session:** a synthetic staff user after `set_password` and sign-in (no `staff_mfa` row, one unverified session S-new created 6 minutes earlier, back-dated by the test as `lfh_owner` because `lfh_auth` can't set `created_at`, L3; so the password is asked, ADR 0044 Decision 2) sends 5 enrolment requests with a wrong current password → 5 `recheck_failed` rows; a 6th with the right password and a right first code → refused at step 1b, no `staff_mfa` row; enrolment step 2 sent anyway → 0 rows; a hand-written `INSERT INTO lfh.staff_mfa` for that user → `42501` (`staff_mfa_auth_insert`). Control: 5 wrong first codes from the new secret with the right password → no `mfa_failed`, `recheck_failed` or `signin_failed` rows, and the next enrolment with a right code succeeds.
- **No re-check on a fresh session, only at first enrolment (ADR 0044 Decision 2, `SKILL.md` §3.13):** a synthetic staff user after `set_password` and sign-in (no `staff_mfa` row). (a) Session S-fresh created 1 minute earlier: step 1 reports `fresh` true; the enrolment steps with `$3 = false` (no password sent) and a right first code insert one `staff_mfa` row and set `mfa_verified_at` on S-fresh; no `recheck_failed` row. (b) Session S-old created 6 minutes earlier (back-dated by the test as `lfh_owner`): step 1 reports `fresh` false; enrolment step 2 with `$3 = false` → 0 rows, no `staff_mfa` row, no `mfa_verified_at`; through the API, an enrolment without a password on S-old is refused and asks for the password. (c) Still refused without the password on a fresh, second-factor-verified session (Therapist 1 signed in 1 minute earlier, S-ok): a password change, an email change request and new recovery codes sent through the API without the current password → refused, nothing changed (password hash, `auth_code` rows and the 10 old recovery codes unchanged). (d) Cool-down still applies on a fresh session: with 5 `signin_failed` rows in the last 15 minutes, enrolment on S-fresh with `$3 = false` → refused at step 1b, one `cooldown_refused` row; step 2 sent anyway → 0 rows.
- **Re-check and sign-in failures count together:** 3 `signin_failed` and then 2 `recheck_failed` within 15 minutes → `auth_cooldown_until()` returns a time; sign-in with the right password → session `INSERT` refused (`42501`, `session_auth_insert`), and a password change with the right password → refused. Also 2 wrong re-check passwords, 2 failed sign-ins and 1 wrong TOTP code → cool-down. Control: 2 + 2 → NULL and the password change succeeds.
- **Staff password reset TOTP step (fifth re-run M1, §3.16):** Therapist 1 asks for a reset (one live `reset_password` code R, attempts 0). 5 reset requests with the right email code and a wrong TOTP code (as `lfh_auth`, the 1.1 reset transaction) → 5 `mfa_failed` rows, one `lockout_started`, R's `attempts` = 5 (each wrong TOTP code uses a try), `password_hash` unchanged. With a fresh code R2 sent during the cool-down, a 6th request with the right email code and the **right** TOTP code → step 3 returns a time; the TOTP code is not checked, R2 stays live and its `attempts` stays 0, `last_used_step` unchanged, `password_hash` unchanged, one `cooldown_refused` row. Steps 4b and 5 sent anyway → 0 rows each. The same with wrong recovery codes (logged `mfa_failed`, never another kind), and the right recovery code during the cool-down stays unused. Control: after the cool-down, R2 with the right TOTP code → password set, R2 consumed, `password_reset` logged, all of Therapist 1's sessions gone.
- **Only the right emailed code shows the cool-down (ADR 0067; API test `apps/api/test/reset-during-pause.test.ts`):** a parent, a staff member and an unclaimed staff account, each with a live code and in a cool-down, and an email with no account → wrong emailed codes get the same status, body and headers for all of them, from the 1st to the 6th; each uses one try (5 `code_failed`), no `cooldown_refused` row, the cool-down's end unchanged. Wrong emailed codes after 4 failed sign-ins start no cool-down. The right code → `429` with the wait, one `cooldown_refused` row, nothing else changed; the same code works once the cool-down is over.
- **Mixed with the reset:** 2 `signin_failed`, 2 `recheck_failed` and 1 `mfa_failed` from a reset → cool-down; a sign-in with the right password is then refused.
- **A refused attempt doesn't extend the cool-down:** 5 failures with the 5th at T; 3 more attempts during the cool-down (sign-in, second factor, re-check) → 3 `cooldown_refused` rows, no new failure rows, and `auth_cooldown_until()` still returns T + 15 minutes; with the 5th failure moved to 16 minutes ago (test setup) and the 3 `cooldown_refused` rows inside the last 15 minutes → NULL. 10 `cooldown_refused` rows alone → NULL. `cooldown_refused` rows hold no IP, password, code or session ID (case 14 search over the row).
- **Lock wait times out (ADR 0015 Decision 2, Chief AI):** connection A (test, `lfh_owner`) holds `SELECT ... FOR UPDATE` on Therapist 1's `app_user` row; connection B runs the sign-in transaction (and, separately, the second-factor and re-check transactions) as `lfh_auth` → `55P03` after the 2-second `lock_timeout`, B rolls back, and no `auth_event` row of any kind exists for Therapist 1 from B; the API test maps it to the cool-down answer. Release A's lock → the same request goes through. The exceptions (1.1): with the row locked, forgot-password and resend-verification get the same "accepted" answer as for an email with no account (ADR 0035), and password reset, first password and the email verification check the same "code invalid or expired" (ADR 0067); no `auth_code`, `notification` or `auth_event` row is written or changed, and the same code works once the lock is released.
- **`set_password` code only for an unclaimed staff account (ADR 0035 Decision 2, migration 0009; `db/tests/19_set_password_code.sql`):** as `lfh_auth`, INSERT of a `set_password` code for an active staff account, an active or pending parent, a disabled unclaimed staff account, an erased one, a pending staff account that has a password, and a user that does not exist → `42501`, and no row is written; for a `pending_verification` staff account with no password (admin, therapist or coordinator role) → allowed; `reset_password`, `verify_email` and `change_email` codes as before. As `lfh_auth`, UPDATE of `purpose`, `user_id`, `code_hash` or `expires_at` → `42501`; UPDATE of `attempts` and `consumed_at`, SELECT and DELETE → allowed, also marking a used `set_password` code after the account became active. As `lfh_app` (any actor) or `lfh_worker` → `42501`.
- **First staff account setup steps (ADR 0034; `db/tests/19b_first_staff_account_setup.sql`, `infra/db/test/run.sh`):** the create step inserts one `app_user` row (`admin`, `pending_verification`, no password) and no `auth_code`, `notification` or `user_session` row; each refusal changes nothing; a second run changes nothing; the undo step sets `disabled` on every `pending_verification` staff account with no password and on no other row, and deletes nothing; after it, `lfh_auth` can neither insert a `set_password` code for that account (`42501`) nor make it `active` (`LF018`).
- **Reset and code send at once (sixth re-run L1):** Therapist 1 has a live `reset_password` code R. From two `lfh_auth` connections started together: the reset transaction with R (right email and TOTP codes) and a new reset-code send for the same account (which consumes R and inserts R2). Run 50 times in both start orders → every run ends with one transaction committed and the other either committed after it (queued on the user row lock) or rolled back on `55P03` (or `40P01` if one ever occurs) and answered as 1.1 "Short lock wait" says for that request; never another SQLSTATE reaching the API, never a half-written state (R consumed without R2, or a password set from a consumed R). The same pair with a verify-email code check and a resend. Two sends at once when 4 sends were made in the last hour → exactly one more send succeeds (the count is serialised).

*Push on a shared device (M3, ADR 0014 Decision 6, `SKILL.md` §8.22, §15.9; case 11)*
Synthetic users X (Parent A) and Y (Parent B), one browser, push endpoint E (`https://push.example.invalid/E`), both with `push_enabled`:
- X signs in (session SX) and calls `register_push(SX, E, ...)` → true; one `push_subscription` row for E, `user_id` = X.
- **Y signs in on the same browser, which still sends SX's cookie:** the sign-in transaction deletes SX (one `signout` event for X), and X's row for E is gone by cascade before Y subscribes. Y calls `register_push(SY, E, ...)` → true; exactly one row for E, `user_id` = Y, `session_id_hash` = SY.
- **Same, but the browser lost SX's cookie** (so SX lives on): Y's `register_push(SY, E, ...)` deletes X's row and inserts Y's → exactly one row for E, owned by Y; X's session SX is untouched.
- In both runs, a reminder for X's seat and one for Y's seat are enqueued with push on: the worker's push pick finds **no** subscription for X on E (X gets no push there) and one for Y on E (Y does).
- `register_push(SY, E, ...)` called twice, and called twice concurrently from two connections → one row for E, never `23505` (§15.9).
- Parent A `register_push(<SY>, E, ...)` (Y's hash) → false, no row changed.

*Double booking and capacity (§6.15), all sent **concurrently** from two connections that start together*
- **Case 6:** two bookings for the same therapist and overlapping slot → exactly one commits, the other gets `23P01` on `appointment_therapist_no_overlap`. Same for the last free room (`appointment_room_no_overlap`).
- **Case 7:** the same child booked into two **different** appointments (two therapists) with overlapping slots, sent at the same moment → exactly one commits, the other gets `23P01` on `participant_client_no_overlap` (`WAITING §16.25`: the rule stays until the clinic decides). Also a reschedule that would overlap the child's other seat → `23P01`, whole reschedule rolled back.
- Two parallel seat requests for the last class seat → exactly one `LF001`.
- AAC Intervention before a completed screening → `LF016`.

*Overrides, guards, outbox*
- Age override set by a coordinator → one `booking_override` row; a second coordinator confirms the seat later → no error, still one row (S11). A therapist sets `override_rules` → `LF017`.
- A parent cancels a seat the coordinator booked for them → succeeds; `DELETE` on `appointment_participant` → permission denied (S2).
- A parent inserts a participant into another family's single-client appointment → `42501` (S3, case 1).
- A parent-context transaction that inserts an appointment without a participant fails at commit with `LF024` (S4).
- A parent inserts an appointment with `status = 'confirmed'` → `LF018` (S5, F4: parents always insert `pending`).
- A parent requests a link to a child they didn't add → `42501` (S6).
- Six wrong invite codes from one account → `locked`; an invite for a guardian with `contact_email` fails for an account with another email (S7); an account that already has a guardian row with no links → `needs_staff`, no `23505` (F7).
- The change-log row for an `aac_screening_request` insert holds no `communication_methods` value; a `meeting_link` change holds host + fingerprint, not the URL (M5, S9, case 14).
- Retrying the same enqueue (same appointment, revision, kind, participant, channel, recipient) inserts one row (case 12 database half). A `change_email_code` and a `change_email_notice` for one `auth_code` both exist (F6).
- **Job notices run twice (M1, `SKILL.md` §8.3, §15.9):** a synthetic class past its cut-off and below its minimum, two active coordinators. Run the cut-off job twice (and once more from two connections at the same moment) → exactly one `staff_class_below_minimum` row per coordinator and channel, all with that class's `appointment_id` and current `appointment_revision`. Reschedule the class (revision +1) and run again → one new row per coordinator for the new revision. Mark a synthetic `booking_confirmed` email row `failed` and run the failed-deliveries job twice → exactly one `staff_delivery_failed` row per recipient and channel, `failed_notification_id` = that row. As `lfh_worker`: `staff_class_below_minimum` with `appointment_id` NULL, or with an old `appointment_revision` → refused (`23514` from the CHECK or `42501` from the policy, whichever PostgreSQL checks first); `staff_delivery_failed` without `failed_notification_id` → `23514`; pointing at a row that is not `failed`, or at another `staff_delivery_failed` row → `23514` (`notification_failed_ref_guard`). **Draft 3.3 (fourth re-run, Low 3):** as `lfh_auth`, an insert naming `failed_notification_id` (a real `failed` row, and a random UUID) → permission denied both times (no column grant, 4.6); as a test-only login created in the CI database only (never in `infra/bootstrap.sql`), with INSERT on those columns and no policy, an insert of `staff_delivery_failed` naming the real `failed` row and a random UUID → `23514` both times (the BEFORE trigger refuses without a lookup, before RLS and the CHECKs are applied), never a different answer for the real row; `pg_proc.prosecdef` is true for `notification_failed_ref_guard` and its `proconfig` holds the pinned `search_path` (also in the CI definer list).
- `INSERT INTO lfh.notification (..., payload) VALUES (..., '{"code":"000000","amount":"1"}')` by any login → `23514` (F11, case 14).
- Who writes the outbox (G7, G8): as `lfh_worker`, INSERT of `staff_class_below_minimum` → allowed; of `staff_new_request` or `booking_confirmed` → `42501`. As `lfh_auth`, INSERT of `verify_email_code` with its `auth_code_id` → allowed; of `staff_new_request` or a family kind → `42501`. As `lfh_app` (any actor) → permission denied. A parent's booking request inserts the `staff_new_request` rows through the trigger (every active coordinator, else every active admin). As `lfh_worker`, `UPDATE lfh.notification SET payload = '{"code":"1"}'` on a row whose payload is NULL → refused by the guard.
- **Case 14, payment change log (G10):** insert a synthetic `payment` with `reference_no = 'TEST-0001'` and its `payment_proof` (generated 1×1 PNG); then withdraw it (UPDATE). Both `audit.change_log` rows for `payment` hold `"[redacted]"` for `reference_no` in `new_row` (and `old_row` on the update) and name it in `changed_columns` only when it changed; no `change_log` row exists for `payment_proof`; no `change_log`, `access_log` or `notification` row contains the text `TEST-0001`, the PNG's bytes (hex or base64), a `content_type` paired with image data, or any key such as `file_name` / `filename` (searched as text over `old_row`, `new_row` and `payload`).
- `guardian_contact(ARRAY[<A's guardian>, <B's guardian>])` as Parent A → one row (A's own contact) and two committed access-log rows: `allowed` with A's `guardian_id`, `denied` with B's `guardian_id`. As a coordinator → two rows, two `allowed` log rows (optional finding, 1.11).

*Status follows seats (F4)*
- Single-client paid seat: approve its proof → seat and appointment both `confirmed` in one transaction; `join_link()` inside the window → the URL.
- Synthetic Dyad (A1 and B1, both paid types): set up with 2 pending seats; approve Parent A's proof → A's seat and the appointment `confirmed`, B's seat still `pending`; `join_link()` for Parent A → URL, for Parent B → NULL (case 3, §6.8). Cancel B's unpaid seat after set-up → A's seat and the appointment stay confirmed. A Dyad whose second seat was cancelled before set-up → the appointment can't be confirmed (`LF011`).
- **Seat A confirmed before seat B is added (G2):** a Dyad appointment with only A1's seat; approve Parent A's proof → A's seat `confirmed`, appointment still `pending` (`setup_complete_at` NULL), no `join_link()` for Parent A; the coordinator then adds B1's seat as `pending` → in that same statement `setup_complete_at` is set **and** the appointment becomes `confirmed`; `join_link()` for Parent A inside the window → URL, for Parent B → NULL; no second `seat_confirmed` row and no new reminder rows for A's family (confirming the appointment queues nothing, 3.7).
- A class with confirmed seats below `class_min_to_run` and unpaid pending seats that would reach it → go refused (`LF011`) unless the office override is set (`WAITING §16.61`).

*Case 13: logins (database-level)*
- As `lfh_auth`: `SELECT` from `lfh.client`, `lfh.appointment`, `lfh.appointment_participant`, `lfh.meeting_link`, `lfh.payment`, `lfh.payment_proof` → permission denied each.
- As `lfh_worker`: `SELECT` from `lfh.client`, `lfh.meeting_link`, `lfh.payment`, `lfh.payment_proof` → permission denied each; `SELECT client_id FROM lfh.appointment_participant` → permission denied (F17); `UPDATE lfh.appointment_participant` → permission denied (`WAITING §16.58`).

*Case 15: payment proofs, who can see them*
- Parent A `SELECT` from `lfh.payment` → only rows A uploaded; `count(*)` in the shared Dyad counts only A's rows, never B's.
- Parent A `payment_proof_image(<B's payment id>)` → empty set, committed `denied` access-log row holding only the probed `payment_id` (no B client or appointment ID).
- Parent A inserts a `payment` for B's seat → `42501` (policy: `parent_may_pay_seat()` false); inserts a `payment_proof` for B's payment → `42501`; `UPDATE lfh.payment_proof` → permission denied (no grant: an image is never replaced).
- Therapist 1 and Therapist 2: `SELECT` from `lfh.payment` → 0 rows (no policy); `SELECT` from `lfh.payment_proof` → permission denied; `payment_proof_image()` → empty set, `denied` row.
- A second guardian of child A1 (synthetic) → sees none of Parent A's uploads.
- `DELETE` on `lfh.payment` or `lfh.payment_proof` by any `lfh_app` actor → permission denied (§5.29).

*Case 16: approval and the confirm gate, also straight against the database*
- Parent A `UPDATE lfh.payment SET status = 'approved'` on own row → `LF034`; `approve_payment()` / `reject_payment()` as Parent A → false, nothing changed.
- Parent A inserts a paid-type seat with `status = 'confirmed'` → refused (`LF018` from the guard; and with the guard bypassed in a test as `lfh_owner`, `LF031` from the gate).
- Coordinator `UPDATE appointment_participant SET status = 'confirmed', override_rules = '{age}', rule_override_reason = 'clinic_decision'` on an unpaid seat → `LF031` (override doesn't help, §5.18). Same with any `override_rules` value and as admin and as Therapist 1 (`attended` / `no_show` too).
- As `lfh_owner` (definer context), `UPDATE` an unpaid seat to `confirmed` → `LF031` (the gate has no login bypass).
- Coordinator `approve_payment(<A's payment>)` → A's seat confirmed; B's seat in the same Dyad unchanged (`pending`).
- Approve while the seat's consent version is no longer current → raises `LF007`; afterwards the payment is still `submitted`, the seat `pending`, no outbox row exists (rollback, §5.25).
- An approved, rejected or withdrawn payment: `UPDATE` of any column by a parent or coordinator → `LF034`; `DELETE` → permission denied.
- `UPDATE appointment_participant SET payment_required = false` by any login → `LF034`. Interim rule while `WAITING §16.67` is open ("fixed at booking; changing a type affects only new bookings"): switching `booking_type.requires_payment` off leaves existing pending seats needing payment, switching it on puts no payment on seats already booked, and a seat booked after the switch follows the new setting. If the clinic owner decides otherwise, this test changes with the rule.
- Fourth upload for one seat → `LF030`; two third uploads sent concurrently → exactly one commits (seat row lock); a second `submitted` while one waits → `23505`; a `payment` without its `payment_proof` at commit → `LF033`; an image over 5 MB or with wrong first bytes → `23514`.

*Fee list*
- `seat_amount_due()` with no `fee` row, or `amount_php = NULL` → NULL (`WAITING §16.64`); with a test-only amount set inside the test transaction (rolled back, never a seed) → that amount for the parent's own seat, NULL for Parent B's seat; a parent or therapist `SELECT` from `lfh.fee` → 0 rows; the change-log row for a `fee` change holds `"[redacted]"` for `label` and `amount_php`.

*AAC screening requests (ADR 0052; `db/tests/36_aac_screening_requests.sql`, `37_aac_requests_concurrent.sh`)*
- Parent B sends, reads or withdraws for Parent A's child → `42501`, 0 rows, `not_found`, the same as for an unknown ID (case 1). A parent with a pending link sees only their own request (case 4). A therapist sees a request only through their own screening appointment (case 5).
- A parent sets the status, an appointment, a reason, a handler or a version → `LF018`; "myself / adult" is replaced by what the link and birth date say (case 9).
- A client who is 18 today in Manila → `aac_may_ask()` false, insert `LF043`; 18 tomorrow → allowed, `teen`; an open request whose child turns 18 can still be answered and withdrawn. A link to oneself → `LF043`.
- A second open request for a child → `23505`, also when two are sent at the same moment. Close against withdraw, book against close, and the same request booked from two tabs → exactly one wins.
- Booked with another child's appointment, another type or no seat → `LF018`; a live seat whose link has ended → `LF044`. Back to waiting without a cancelled or missed seat, or with no seat at all → `LF018`.
- Cancelled and missed → waiting again with the earlier appointment kept; attended → done.
- Erasure with a booked request: the seat moves to the other guardian and "attended" still completes the request; the only-this-family branch too. The erased guardian's waiting requests are withdrawn with no email, and the other linked parent can ask (Decision 15). A booked one whose screening is then cancelled, or missed → `withdrawn` with `previous_appointment_id` kept, nothing queued for the erased guardian, and the other parent can ask.
- The parent can't read a closed row or its reason; no form answer in the change log or the outbox; the worker can't read the answers or the reason; `lfh_auth` reads nothing (cases 13, 14).

*Session records (ADR 0053; `db/tests/38_session_records.sql`, `39_records_concurrent.sh`)*
- "Attended" or "didn't attend" before the start, by a therapist, the office or the owner login → `LF045`; from the start time → works. An unpaid seat → `LF031`, also with an override. A parent → refused (cases 9, 10, 16).
- A seat that waited for the clinic, when recorded → the appointment is `confirmed`, no "confirmed" email and no reminder queued.
- "Attended" corrected → the step's row stays with `ended_at`, and the next service is `LF016`; a step marked by hand, or held by another attended session, stays. Attended again → a new row.
- Every AAC path of 1.7, including another open request, an erased guardian and a screening booked meanwhile.
- Moving, cancelling or un-recording a recorded session, by a parent, staff or the owner login → `LF046`.
- At the same moment: two records of a seat, a record against a move, a record against a cancel, two corrections of one child → no lost or mixed result.

*Add a family (ADR 0054; `db/tests/40_add_family.sql`, `41_add_family_concurrent.sh`)*
- No email and no phone, a phone in another form, a birth date after today or an empty name → `23514`, and no contact is left behind.
- The same child, email or phone, or a waiting request, not judged different → `match_found`, nothing saved; one judged and another not → the same.
- A child linked to an account without the check → `check_required`; round the function → `LF018`, also as a waiting link. A held child → `request_needed`, with the check too.
- `self` on a contact on record with another name, with or without an account, for a new or a held client → `not_same_person`, nothing saved; round the function → `LF018`. The same name → works. A parent asks for a `self` link, also with their own name → `LF018`, nothing saved; another relationship → works.
- A parent, a therapist or nobody signed in → `not_found`, nothing saved or found (cases 1, 5, 10).
- A therapist whose only seat with a client is cancelled, or whose client's link has ended, asks `guardian_has_email()` → NULL (case 5).
- The office changes an account holder's name, phone or email directly → `LF018`; the holder → works.
- A corrected birth date lists the coming sessions and touches no seat; confirming such a waiting seat, directly or by `approve_payment()` → `LF004`, and the proof still waits (case 16).
- At the same moment: the same family, child, email, phone or link twice, a confirm against an add, two corrections → exactly one wins, no deadlock.

---

## 11. Open questions

Answered by the architect and removed: A1 to A7 (section 12), O1 (FR-35 aligned; Launch 1 enquiries are email-only, no `enquiry` table; N10).

### Clinic / SLP (`NEEDS CLINIC APPROVAL` / `NEEDS SLP APPROVAL`)
- **C1.** Default for parent bookings: `pending` (coordinator approves) or instant `confirmed`? (Q14; built as `clinic_setting.parent_bookings_start_pending`, default pending, now enforced in the DB.)
- **C2.** Number of rooms (Q19), and which rooms Play Group may use (S6).
- **C3.** Prerequisites per type (Q13): the draft seeds Initial Assessment as prerequisite for Parent Coaching, Speech Therapy, Play Group and Dyad. Does AAC Screening replace the Initial Assessment for a child (S5)?
- **C4.** Telepractice consent per client **per booking type** and wording version (as `booking-rules.md` section 6 suggests)? (Q23, §16.26) Either answer keeps the `booking_type_id` column (F12, §12.13).
- **C5.** Who receives a seat's notices: only the seat's guardian (draft), or every confirmed guardian of that child?
- **C6.** Therapist caseload: which clients a therapist may see (draft: any past appointment or an eligibility they granted, **with no time limit**), and whether therapists see guardians' phone numbers. The architect suggests a limit such as "active eligibility, or an appointment in the last 12 months" (N3). `WAITING §16.23`; interim: therapists see no guardian phone or email (F10).
- **C7.** Dyad: may the two families see each other's child's first name (S3)? The draft shows neither. Weekly repeating pairs (S4): needed in Launch 2 (would add an `appointment_series` table)?
- **C8.** Buffer time between sessions: hard rule in the DB or a slot-finder preference?
- **C9.** Play Group waitlist: offered automatically or by the coordinator (draft: coordinator)? Cut-off default 48 h?
- **C10.** May a child ever hold two overlapping seats (e.g. Parent Coaching during Play Group)? The draft forbids it (`WAITING §16.25`).
- **C11.** Start times aligned to the clock (:00/:30) or right after the previous session?
- **C12.** All retention periods in 6.1; custody handling when erasing a shared child.
- **C13.** Staff who are also parents of a client: separate accounts (recommended)?
- **C14.** Reminder offsets (24 h default; also 2 h?).
- **C15.** Initial Assessment "main concern" on the booking form (`booking-rules.md` section 2): store it? If so, as a fixed list (enum) and treated as sensitive. Not modelled yet.
- **C16.** ~~Online session length same as face-to-face (S2)?~~ Settled 2026-12-10: the same (read from the clinic owner's "all"; ADR 0032 Decision 1; the value is in BR §1B). Modelled as two columns either way; no schema change.
- **C17.** May a coordinator disable a parent account, or only an admin? `WAITING §16.14`; draft 3 builds **admin only** (F2).
- **C18.** Payment details for the clinic (from ADR 0011/0012 and the payment-proof design notes): which booking types and modes need payment (BR S19, S23; seeded: Initial Assessment only); how long screenshots and reference numbers are kept (`WAITING §16.59`); whether an unpaid seat counts toward a class minimum (`WAITING §16.61`; built: no); automatic cancel of unpaid seats at the start time (`WAITING §16.58`; not built); the reject-reason list; whether a withdrawn proof counts toward the 3 per seat (design O3, `WAITING §16.68`, Q57; built: yes, it counts); undoing a mistaken approval (`WAITING §16.65`, Q54; built: no undo); amount due current or frozen at booking (`WAITING §16.66`, Q55; built: current fee); whether a seat's need for payment is fixed at booking (`WAITING §16.67`, Q56; built: fixed at booking); program details (`WAITING §16.46`).
- **C19.** The fee amounts and agreement to send them by email (`WAITING §16.64`; built: no amount while the list is empty).

### Owner
- **O7.** Decided by ADR 0046 Decision 4 (`SKILL.md` §7.9): the link goes in the email body for a confirmed online seat; migration 0014 turns `clinic_setting.email_includes_meeting_link` on.

### Counsel (`NEEDS COUNSEL REVIEW`)
- **O2.** Is "column changed, value redacted" in the change log (now an allow-list, M5) enough for DPA accountability?
- **O3.** Age at which an adult client manages their own account (`relationship = 'self'`, role `parent`); which services adults may book is clinic / SLP (`WAITING §16.35`, `§16.45`).
- **O4.** Legal minimum retention for a treated child's records vs. erasure requests (`retained_legal_hold`).
- **O5.** After account deletion, may the clinic keep the guardian's phone number for the child's remaining record?
- **O6.** AAC request fields (`communication_methods`, home languages): confirm they are acceptable as minimal, non-diagnostic data, handled as sensitive (they are never logged with values).
- **O8.** For FR-40, is "who changed the Zoom link, when, host + fingerprint" enough evidence, without the full URL (S9)?

### Decided by the Chief AI (draft 2's R1–R5, settled 2026-12-05)
- **R1** (§16.12): accepted. Internal triggers, `lfh_auth` and `lfh_worker` write outbox rows as listed in 3.7; the internal booking, seat, link and screening triggers enqueue `staff_new_request`.
- **R2** (§16.11): accepted. `lfh_auth` runs the signed-in user's credential changes and finds the user only through the current session hash (1.1).
- **R3** (§16.15): accepted with F8: `set_password` code purpose, `disabled` allowed without a password, no `lfh_app` access until TOTP is enrolled.
- **R4** (§16.15): accepted with F7: `needs_staff` for any existing guardian row; staff merge path in 4.7.
- **R5** (§16.15): accepted. Explicit email preview line; no worker grant on child names.

### Draft 3 questions for the Chief AI: status after ADR 0014 Decision 7
- **Q-F1. Decided** (ADR 0014 Decision 7, `SKILL.md` §5.24): one proof waiting for review per seat, within the 3 per seat. Built as the partial unique on `submitted` (1.6a, 3.11).
- **Q-F2. Decided** (ADR 0014 Decision 7, `SKILL.md` §4.7): a send service in the worker module reads `lfh.fee` on the `lfh_worker` pool for the public request confirmation and sends directly, with no outbox row; fees read at send time, never stored (1.3a, 4.1).
- **Q-F3. Not settled by the Chief AI: `WAITING §16.65`** (project owner with the clinic owner; clinic Q54). Built: no undo path; an approved proof is final for every login; staff cancel the seat instead (1.6a, 3.11).
- **Q-F4. Not settled by the Chief AI: `WAITING §16.66`** (clinic owner; clinic Q55). Built: `seat_amount_due()` returns the current fee when the screen is shown (1.3a, 4.7). Freezing would add a column per seat and touches §16.46 program pricing.
- **Q-F5. Open for the Chief AI** (follow-up in ADR 0014): `architecture/api-contracts.md` needs the error codes `LF030`–`LF034`, the `approve_payment()` refusal mapping and the change-of-email kinds; draft 3.1 adds the session `public_id` handle for "your sessions" and the friendly message for a second waiting proof (`23505` on the `submitted` partial unique).
- **Q-F6. Decided** (ADR 0014 Decision 6, `SKILL.md` §3.19): `create_invite()` is named as the definer function that writes invite code hashes.

### Draft 3.3 question for the Chief AI: decided
- **Q-R4a. Decided** (ADR 0015 Decision 2, Chief AI clarification, 2026-12-05; `SKILL.md` §3.18): a wrong current password in a signed-in re-check (TOTP enrolment, password change, new recovery codes, email change) counts toward the per-account cool-down like a failed sign-in; a wrong first code while enrolling a new TOTP secret does not. Built in draft 3.3: logged as `recheck_failed` (own kind, decided by the Chief AI after the fifth re-run; first built as `signin_failed`), counted by `auth_cooldown_until()`, refused during a cool-down without checking the password (1.1, 4.5, 10).

### Draft 3.1 question for the Chief AI: decided
- **Q-G1. Decided** (ADR 0014 change history, 2026-12-05): `SKILL.md` §16.68 was opened for "does a proof withdrawn before review count toward the 3 per seat?" (clinic owner; clinic Q57). Every tag in this file now reads `WAITING §16.68` (draft 3.2, L1); the interim stays "it counts".

---

## 12. Review responses

One line per finding in `db/data-model-review.md` (draft 1), then one line per finding of the Guardian re-check of draft 2, its re-run on draft 3 (G1–G10), its third re-run (H1, M1, M3, L1–L3), its fourth re-run (answered in draft 3.3, with ADR 0015) and its fifth re-run (also draft 3.3).

### Must fix
| # | Response |
|---|---|
| M1 | **Applied.** Logins `lfh_worker` and `lfh_auth` with their own grants and `TO` policies (4.1, 4.5); the pseudo-role branch is gone and `actor_role()` returns NULL for any login but `lfh_app` (4.2); `lfh_auth` has no grant on child, family or appointment tables; the change log records `system` / `auth` from `session_user` (1.11, 3.8). |
| M2 | **Applied.** Both `lfh` views are `WITH (security_invoker = true)`; CI query fails on any view (or materialized view) without it; parent test on `client_ready_for_dyad` (4.4, 10). No `reports` views in Launch 2 (N4). |
| M3 | **Applied.** Function catalogue with actor check, deny result and grantee for every function (4.7); (a) `meeting_link_for_staff()` removed, RLS on `meeting_link` instead; (b) `bookable_types()` starts with `can_see_client`; (c) `class_seats()` only for open class appointments; (d) `appointment_has_participants()` removed (S4); (e) `anonymise_family()` admin + `in_progress` request with identity check, `run_retention()` `lfh_worker` only; (f) `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` in 0001, grants one by one, `check_override()` (was `require_override()`) and all trigger functions have no grant. |
| M4 | **Applied.** Column grants and `app_user_guard`, `guardian_guard`, `therapist_guard` (4.6). Role and status changes are admin only and nobody changes their own role or status. **Corrected in draft 3 (F2):** draft 2 also let a coordinator switch parent accounts between `active` and `disabled` and said the S12 test needed it; it doesn't (the S12 test runs with an admin), and that right is the clinic's decision (`WAITING §16.14`, C17). |
| M5 | **Applied.** Allow-list per table in `audit.column_policy()`, everything else `"[redacted]"`, unclassified columns redacted by default, CI check that every audited column is classified exactly once (1.11, 3.8). `display_name`, AAC form answers and `device_label` (not audited) are never logged with values. Draft 3: `fee.label` / `amount_php` and `payment.reference_no` redacted; `payment_proof.image` never change-logged (F1, F11). |

### Should fix
| # | Response |
|---|---|
| S1 | **Applied.** `SET search_path = pg_catalog, lfh, pg_temp` on every function, including `actor_id()`, `is_office()`, `audit.block_mutation()`, `audit.log_change()`; CI check; bootstrap revokes `TEMP` on the database and `CREATE` on `public` from `PUBLIC` (3.0, 4.7). |
| S2 | **Applied.** Participant policies split into SELECT / INSERT / UPDATE; ownership pinned on INSERT only; UPDATE checks `can_see_client` and the column guard decides; no DELETE grant on the listed history tables (4.5, 3.6). |
| S3 | **Applied.** Parent participant INSERT requires `parent_may_join_appointment()` (own new non-class appointment, or open class before cut-off) (4.3, 4.5). |
| S4 | **Applied.** API gets the ID first and inserts without `RETURNING`; orphan read clause and helper dropped; deferred constraint trigger `LF024` for appointments created by a parent (3.6). |
| S5 | **Applied.** Column guard covers parent INSERT: no class columns, no overrides, `created_by` = actor, `pending` when `parent_bookings_start_pending` or the type is not `parent_self_book`. `meeting_url_override` no longer exists (S8) (3.6). |
| S6 | **Applied.** Parent link INSERT only for `client_created_by_actor()`; existing children only via invite (since ADR 0051 also through the clinic's answer to the parent's request, 4.5); UX note for the coordinator screen (4.5). |
| S7 | **Applied.** 10 characters / 50 bits, HMAC, expiry ≤ 72 h (CHECK), 5 failures per invite (void) and per account per 24 h, every attempt in `audit.auth_event`, email match when `contact_email` is set (1.2, 4.7). |
| S8 | **Applied.** `lfh.meeting_link` (default or override, exactly one, https CHECK), staff-only RLS, no parent policy (1.8, 4.8). |
| S9 | **Applied.** `url` is fingerprinted in the change log: host + first 12 hex of SHA-256 (1.11, 3.8). Counsel question O8 added. |
| S10 | **Applied.** `join_link()` is VOLATILE, returns NULL on deny and logs; `meeting_link_for_notification()` for `lfh_worker` only; link never in `payload` (4.7, 4.8). |
| S11 | **Applied.** `override_rules` + `rule_override_reason` on `appointment_participant` and `appointment`; office-only via column guard; `booking_override` written once per rule (partial unique) (1.6, 3.5). |
| S12 | **Applied.** `kill_sessions_on_change` is SECURITY DEFINER with pinned path; test in section 10 (1.1). |

### Notes
| # | Response |
|---|---|
| N1 | **Applied** (as an API rule): parent-facing rule errors and `42501` on another family's row map to the same 404 (3.9, 3.10). |
| N2 | **Applied** (as an API rule): `23P01` mapped by constraint name, `child_already_booked` vs `slot_taken` (3.9). The architect adds it to `architecture/api-contracts.md`. |
| N3 | **Deferred:** a time limit on the therapist caseload is a clinic decision; added to C6. `can_see_client` is one function, so the change is small once decided. |
| N4 | **Applied.** No `reports` schema and no `lfh_readonly` in Launch 2; notification health is a staff dashboard query (4.10). |
| N5 | **Applied.** HMAC-SHA-256 with a server-side key for `auth_code`, `link_invite` and `mfa_recovery_code` hashes (1.1, 1.2). Needs the key in ADR 0003's secrets list. |
| N6 | **Applied.** `participant_id` column on `notification`, part of `notification_appt_once` (1.9, 3.7). Cheap, so not left for later. |
| N7 | **Applied.** No event trigger; `log_statement = 'ddl'` at bootstrap; migration review + `schema_migrations` (3.0, 3.8). |
| N8 | **Applied.** `free_slots()` returns nothing beyond 31 days, for an inactive therapist, or a type the therapist doesn't deliver (5). |
| N9 | **Applied** (kept as drafted): `access_log` accepts any `client_id`, policy pins only the actor (1.11, 4.5). |
| N10 | **Applied.** O1 removed; no `enquiry` table (11). |
| N11 | **Applied.** Singular table names kept; ADR 0002's change history already says so. |
| N12 | **Applied** (as an API rule): parents get the therapist's `display_name` only, never staff user IDs (3.9). |

### Architect answers used
| # | Where |
|---|---|
| A1 | Separate logins `lfh_worker`, `lfh_auth` (4.1). |
| A2 | `lfh.run_retention()`, definer, `EXECUTE` for `lfh_worker` only, called by the API's nightly job (6.1, 4.7). |
| A3 | `infra/bootstrap.sql` run once as `postgres` (3.0, 10). |
| A4 | Single read path kept, storage is the `meeting_link` table (1.8, 4.8). |
| A5 | No event trigger; `log_statement = 'ddl'` (3.0, 3.8). |
| A6 | API calls `bookable_types()` / `free_slots()`; shared internal rule predicates (4.9). |
| A7 | `override_rules` column instead of a setting (3.5). |

**Disagreements with the architect:** none. Draft 2 flagged two additions beyond the findings; both are now settled: the coordinator's right to disable parent accounts was removed (F2, `WAITING §16.14`), and trigger-based enqueueing was accepted (R1, §16.12).

### Architecture Guardian re-check of draft 2 (`architecture/data-model-recheck-2026-12-05.md`)
| # | Sev. | Response |
|---|---|---|
| F1 | High | **Applied.** `payment` / `payment_proof` (1.6a); `booking_type.requires_payment` copied to `appointment_participant.payment_required` (1.3, 1.6); confirm gate trigger for every login, also on `attended` / `no_show`, never overridable (3.11, 3.5); `approve_payment()` confirms the seat in the same transaction and rolls back on refusal, `reject_payment()`, `payment_proof_image()` (3.11, 4.7); parent reads only own uploads, no therapist / worker / auth grant, no DELETE, withdraw by status (4.5, 4.6); 5 MB and first-byte CHECKs, 3 per seat with the seat locked (1.6a, 3.11); `payment_proof` access resource and `access_log.payment_id` (1.11); change log redacts `reference_no`, never logs the image (1.11, 3.8); retention placeholder and erasure (6.1, 6.2); approval-list index (7); rows in 1.13, 3.9, 3.10, 8, 9, 10. |
| F2 | High | **Applied.** Admin only (4.6 guard and tests, 4.5 matrix, 10 tests); M4 reply corrected. `WAITING §16.14`. |
| F3 | High | **Applied.** 0001–0006 downs are recovery notes with no DROP of history tables; 0007's down unchanged (10). Waiting on §16.44 at the time; decided by ADR 0015 Decision 1 and the tag removed in draft 3.3 (only the operational-table part stays open, 10). |
| F4 | Medium | **Applied.** `setup_complete_at` (1.6) and `participant_status_sync` (3.2a): set-up checks the Dyad minimum once; the first confirmed seat confirms a set-up non-class appointment; approving a proof therefore confirms a single-client appointment too; the 3.2 check counts confirmed seats; parents insert appointments `pending` (3.6). |
| F5 | Medium | **Applied.** `booking_type.program_length` (default 24) and `appointment_participant.session_number` (1.3, 1.6, 3.6); the rest `WAITING §16.46`. |
| F6 | Medium | **Applied.** `change_email_code` and `change_email_notice` carry `payload.to`; auth-code unique key includes `kind`; send-time address sources listed (1.9, 3.7, 4.5). |
| F7 | Medium | **Applied.** `needs_staff` for any existing guardian row, before any code check, account row locked; staff merge path named (4.7). |
| F8 | Medium | **Applied.** `disabled` without a hash; `set_password` purpose sets `email_verified_at`; no `lfh_app` access until TOTP is enrolled (1.1, 4.2, 4.6). |
| F9 | Medium | **Applied.** `lfh_app` has no grant on `link_invite.code_hash` (4.6); invites are created by the definer `create_invite()` and compared only in `consume_invite()` (4.7), matching §3.19, which names `create_invite()` since ADR 0014 Decision 6 (Q-F6 decided). |
| F10 | Medium | **Applied.** No `lfh_app` column SELECT on guardian contact columns; `guardian_contact()` for parents (own) and office; nothing for therapists (4.5–4.7). `WAITING §16.23`. |
| F11 | Medium | **Applied.** Own table `lfh.fee` with the reason stated (1.3a); RLS and 4.5 row; redacted in `column_policy`; NULL = no amount (`WAITING §16.64`); payload key CHECK keeps it out of the outbox (1.9); amount due via `seat_amount_due()` (4.7). Q-F2 decided (worker reads the list for the public confirmation, direct send, ADR 0014 Decision 7); Q-F4 is `WAITING §16.66`. |
| F12 | Low | **Applied.** Column kept; §9 row and C4 reworded (9, 11). |
| F13 | Low | **Applied.** Header and "Draft 3 changes". |
| F14 | Low | **Applied.** Enums `idempotency_state`, `privacy_request_status`, `privacy_outcome` (1.1, 1.10, 1.12). |
| F15 | Low | **Applied.** Plain `(guardian_id)` and `(client_id)` indexes; also `mfa_recovery_code (user_id)` (7). |
| F16 | Low | **Applied.** Therapist INSERT admin only in matrix, grants comment and guard (1.2, 4.5, 4.6). |
| F17 | Low | **Applied.** Worker column grants on `appointment` and `appointment_participant` listed (4.6). |
| F18 | Low | **Applied.** "Adult client (route per §16.45)"; signs in as `parent`, open with §16.35 (1.2, 1.8, 11). |
| F19 | Low | **Applied.** Idempotency scope includes proof upload, approve and reject (1.1). |

**Findings not fixed:** none. Parts that wait on a decider are built as the Chief AI's interim defaults and tagged `WAITING §16.n`.

### Architecture Guardian re-run of draft 3 (2026-12-05): G1–G10
| # | Sev. | Response |
|---|---|---|
| G1 | High | **Applied.** `admin_reset_mfa()` deletes TOTP, sessions (push cascades) and recovery codes, sets `app_user.mfa_reset_at` and logs `mfa_reset_by_admin`, in one transaction, locking the user row (4.7 catalogue and sketch). Enrolment: current password re-checked by the app, and a live session created after the last reset, checked in the statement (row-locked, so a parallel reset wins cleanly) and by `staff_mfa_auth_insert` / `recovery_code_auth_insert` (1.1, 4.5); `lfh_auth` can't overwrite a TOTP secret in place (4.6). Tests in 10. |
| G2 | Medium | **Applied.** Step 2 of `participant_status_sync` uses `EXISTS` a confirmed seat, not `NEW.status` (3.2a); 1.6 and 3.9 reworded. Test "seat A confirmed before seat B is added" in 10. |
| G3 | Medium | **Applied.** Chosen: **for everyone**, on `lfh_auth`, keyed by the current session hash (one path; staff without TOTP have no `lfh_app` access at all). `lfh_app` has no grant on `user_session` and no INSERT on `audit.auth_event`; `user_session.public_id` is the revoke handle; push registration checks `session_is_actors()` (1.1, 1.9, 1.11, 3.8, 4.3, 4.5, 4.6, 4.7, 7). Tests in 10. |
| G4b | — | **Applied.** 4.1 `lfh_worker` "Used by" includes reading `lfh.fee` for the public request confirmation, direct send, no outbox row; 1.3a and section 0 match. |
| G5 | — | **Applied.** `payment_required` tagged `WAITING §16.67` with the interim "fixed at booking; changing a type affects only new bookings" (1.6, 3.11); test wording in 10. |
| G6 | — | **Applied.** Q-F1, Q-F2, Q-F6 decided; Q-F3 `WAITING §16.65`, Q-F4 `WAITING §16.66` (11); cross-references fixed (Draft 3 changes F9/F11, 1.1, 1.3a, 1.6a, 3.11, 4.7, 12); §16.32, §16.65, §16.66, §16.67 in the waiting list; `seat_amount_due()` and "no un-approve" tagged; withdrawn-proof rule tagged (then `WAITING clinic Q57`, now `WAITING §16.68`, draft 3.2 L1) (1.6a, 3.9, 3.11, C18; Q-G1). |
| G7 | — | **Applied.** `lfh_worker` writes job notices only (class cut-off, failed deliveries), enforced by `notification_worker_insert`; `staff_new_request` only from the internal triggers (1.6, 1.9, 3.7, 3.9, 4.1, 4.5). |
| G8 | — | **Applied.** `lfh_auth` INSERT on `lfh.notification` for the five code and change-of-email kinds shown in 4.1, 4.5 and as a column grant in 4.6. |
| G10 | Low | **Applied.** Case 14 test for the `payment` change log (`reference_no` redacted, nothing of the image or a file name) in 10. |
| Optional | — | **Applied.** `audit.access_log.guardian_id`; `guardian_contact()` logs one row per guardian ID asked for (1.11, 4.7, 7, 10). |

**Not fixed:** none. New question: Q-G1 (11), decided since (§16.68).

### Architecture Guardian third re-run (2026-12-05): H1, M1, M3, L1–L3
| # | Sev. | Response |
|---|---|---|
| H1 | High | **Applied.** Every `lfh_auth` self-service statement has the live gate and, for `role <> 'parent'`, the second-factor gate `s.mfa_verified_at IS NOT NULL`, except first TOTP enrolment, the second-factor check itself and signing out the current device (ADR 0014 Decision 6, `SKILL.md` §3.13). One table in 1.1 lists each statement and its gates. New recovery codes also need an enrolled `staff_mfa` row, a session created after the last reset and the password re-check, in the statement and in the rewritten policy `recovery_code_auth_insert` (1.1, 4.5). Enrolment sets `mfa_verified_at` on the enrolling session (step 3, 1.1). New policy `session_auth_update`: `mfa_verified_at` only for a user with an enrolled TOTP (4.5). `session_is_actors()` also needs a verified staff session (4.3). CI and 3.9 rows. §10 tests: with an unverified staff session, new recovery codes, list, revoke, sign out everywhere, password change and both email-change steps affect 0 rows; this-device sign-out and first enrolment still work; positive controls with a verified session. |
| M1 | Medium | **Applied.** `lfh_worker` INSERT on `appointment_id`, `appointment_revision` and the new `failed_notification_id` (4.6). `notification_worker_insert` requires the class's `appointment_id` at its current revision for `staff_class_below_minimum`, and `failed_notification_id` for `staff_delivery_failed` (4.5). Table CHECKs tie both kinds to their key for every writer (1.9). The loop guard ("referenced row is `failed` and not itself a `staff_delivery_failed`") is the internal trigger `notification_failed_ref_guard`, because a policy on `notification` can't query `notification` without PostgreSQL's policy-recursion error. New unique index `notification_failed_once`, and a table in 3.7 showing that every kind falls under a unique index. §10 test: each job run twice (and concurrently) gives one row per recipient and channel. |
| M3 | Medium | **Applied.** New definer function `lfh.register_push()`: for the actor's live (staff: verified) session, it deletes any row with the endpoint and inserts the actor's, with `ON CONFLICT (endpoint) DO UPDATE` inside the function so a parallel call never gets `23505` (1.9, 4.7 catalogue and sketch). `lfh_app` has no INSERT or UPDATE on `push_subscription` (column grants and SELECT / DELETE policies, 4.5, 4.6). `push_own_insert` and the "upsert" wording are removed. `session_is_actors()` is now internal. Sign-in deletes the browser's previous session by its old cookie hash (1.1). §10 shared-device test (with and without the old cookie, plus concurrent calls). Index note in 7, migration list in 10. |
| L1 | Low | **Applied.** Every `WAITING clinic Q57` is now `WAITING §16.68` (header, 1.6a, 3.9, 3.11, C18; history lines in "Draft 3.1 changes" and the G6 reply say what it was). Q-G1 closed as decided (11). |
| L2 | Low | **Applied.** "Sign out everywhere" has the live gate on the current session, like list and revoke (1.1). §10 test with an expired session. |
| L3 | Low | **Applied.** `lfh_auth` INSERT on `user_session` lists its columns: no `created_at` (also no `updated_at`, `public_id`, `mfa_verified_at`); no UPDATE on `created_at` either (4.6, 1.1 table row). CI check and §10 test. |

### Architecture Guardian fourth re-run (2026-12-05), with ADR 0015
| # | Sev. | Response |
|---|---|---|
| M1 | Medium | **Applied** as the owner decided (ADR 0015 Decision 2, `SKILL.md` §3.18). Wrong TOTP and wrong recovery codes are logged `mfa_failed` and count with `signin_failed`: 5 in 15 minutes give a 15-minute cool-down, defined once in `lfh.auth_cooldown_until()` (invoker, `lfh_auth` only, 4.7). During it the second-factor step, recovery-code use, first enrolment and sign-in refuse every attempt without checking it, even a right one, and write no failure row. Each attempt locks the account row and reads the cool-down in a later statement, so concurrent guesses can't pass together. Backstops: the condition in the `mfa_verified_at` statement, trigger `session_verify_cooldown_guard` (`LF040`), policy `session_auth_insert` (1.1, 1.11, 3.9, 3.10, 4.5, 4.7, 7, 10). §10 tests: 6th wrong code refused, right code during the cool-down refused, mixed failures counted together, window and end, concurrent guesses, a verified session keeps working. With Q-R4a decided (ADR 0015 Decision 2, Chief AI clarification): wrong re-check passwords are logged (`recheck_failed` since the fifth re-run) and count; each re-check is refused during a cool-down without checking the password (1.1, 4.5); §10 tests for re-checks, also on an unverified staff session doing the enrolment re-check. |
| L2 | Low | **Not a data model change.** `SKILL.md` §8.22 (push endpoint move); fixed by the Chief AI. The data model already builds the move (`register_push()`, draft 3.2 M3). |
| L3 | Low | **Applied.** `notification_failed_ref_guard` is SECURITY DEFINER, owned by `lfh_owner`, path pinned, no grant, following section 3's rule for integrity triggers that read other rows; it looks up the referenced row only when `session_user` is `lfh_worker` or `lfh_owner`, else `23514` without a lookup (1.9, 4.5 comment). The 4.7 internal row now says "as noted in sections 1 and 3" and names it as definer, so it is true. On the CI expected list of definer functions (10). §10 test. |
| Optional | — | **Applied.** Enrolment steps 3 and 4 run only when step 2 reports 1 row inserted (1.1); §10 test with two enrolments at once. |
| ADR 0015 Decision 1 | — | **Applied.** Recovery notes kept in the downs of 0001–0006; the §16.44 waiting tag removed where it was about down sections or pre-launch migrations (header, F3 and F12 history lines, section 3 intro, 9, 10, F3 reply); kept only for the still-open part (an undo that would drop an operational table such as the outbox; none does, 10). Tests and development rebuild a fresh test database instead of running undo steps (10). CI flags `DROP TABLE` / `DROP COLUMN` in up and down sections (10). |

**Not fixed:** none. Q-R4a (11) raised and decided the same day (ADR 0015 Decision 2, Chief AI clarification).

### Architecture Guardian fifth re-run (2026-12-05), on draft 3.3
| # | Sev. | Response |
|---|---|---|
| M1 | Medium | **Applied.** Staff password reset TOTP step (§3.16) under the cool-down rule: `lock_timeout`, user and `reset_password` code rows locked through the code, `auth_cooldown_until()` read before any check (refused: `cooldown_refused`, nothing checked, attempts unchanged), a wrong TOTP or recovery code logged `mfa_failed` (plus `lockout_started` when it starts a cool-down) and counted as a failed try of the reset code (Chief AI's choice), a right code spent through `last_used_step` / `used_at`, the password `UPDATE` repeating the condition (1.1). Listed in the cool-down text and the 3.9 row. §10 test: 5 wrong codes, then the 6th refused even when correct. |
| Decision | — | **Applied.** Wrong re-check password logged as `recheck_failed`, counted by `auth_cooldown_until()`; the re-check text, 1.11, the enum and the tests use it (ADR 0015 Decision 2, Chief AI). |
| Decision | — | **Applied.** A refused attempt writes one `cooldown_refused` row (no IP, password or code), left out of `auth_cooldown_until()`; cool-down text, second-factor, re-check, enrolment and reset steps, 1.11, enum; §10 test that it doesn't extend the cool-down. |
| Decision | — | **Applied.** `SET LOCAL lock_timeout = '2s'` on every cool-down path; a timeout is answered like a cool-down (`LF040` wording) with no failure row (1.1, 3.9); §10 test with a held row lock. |

**Not fixed:** none. No new questions.

### Architecture Guardian sixth re-run (2026-12-05), on draft 3.3
| # | Sev. | Response |
|---|---|---|
| L1 (DM) | Low | **Applied.** One lock order: every `lfh_auth` writer of `auth_code` (send, verify, set-password, email change, reset) takes `SELECT ... FOR UPDATE OF u` on the user row first; the reset locks the user row, then the code row, in two statements. The 5-sends-per-hour count is race-proof as a result. `40P01` is answered like `55P03` (`LF040` wording, nothing written, no retry) (1.1, `auth_code` note). §10 test: a reset and a code send for the same account at the same moment. |
| Wording | — | **Applied.** Reset step 5 now says it repeats every condition the database can see; the TOTP check itself is the app's (1.1). |
| ADR Low | Low | **Not a data model change.** Fixed by the Chief AI. |

**Not fixed:** none. No new questions.

**Not fixed:** none. Effect to note: because `mfa_verified_at` is never set at insert, a staff member who changes their password (which ends every session, S12, and issues a new one, §3.10) passes the second factor again on the new session. **API contract note for the Chief AI** (`architecture/api-contracts.md`): the push-subscribe endpoint now calls `register_push()`, which answers false (map to the signed-out answer) when the session isn't live or isn't verified; and an unverified staff session gets the signed-out answer from every self-service endpoint except enrolment, the second-factor step and sign-out.
