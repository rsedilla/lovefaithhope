# Data model: Launch 2 (draft 2)

- **Status:** Draft 2, review applied. Not a migration. Nothing here has run against a database. Next step: System Architect re-checks M1 to M5, then the first migrations are written (each reviewed with `review-migration` before it runs).
- **Date:** 2026-12-02 (draft 1 and draft 2)
- **Author:** Database Engineer (AI-assisted)
- **Reviewers:** System Architect (`db/data-model-review.md`: APPROVE WITH CHANGES on draft 1), then project owner. Clinic owner / licensed SLP for every value marked `NEEDS CLINIC APPROVAL` / `NEEDS SLP APPROVAL`.
- **Inputs:** ADR 0001 (stack, PG 18, `uuidv7()`, `EXCLUDE ... WHERE`, `set_config`, section 4.4 role cross-check), ADR 0002 (sign-in, sessions, RLS, as amended 2026-12-02), ADR 0003 (logins `lfh_owner`, `lfh_app`, `lfh_worker`, `lfh_auth`, `lfh_backup`; bootstrap; dbmate), ADR 0005 (email outbox, section 8 key, no SMS), ADR 0006 (push subscription tied to the session), PRD FR-19 to FR-41, `clinical/booking-rules.md` (DRAFT, all values `NEEDS SLP APPROVAL`), `db/data-model-review.md` (findings M1 to M5, S1 to S12, N1 to N12, answers A1 to A7).
- **Engine:** PostgreSQL 18. Syntax checked against the PG 18 manual on 2026-12-02: CREATE TABLE `EXCLUDE ... WHERE (predicate)` and `WITHOUT OVERLAPS`, the btree_gist type list (includes `uuid` and enums), `uuidv7()`, multirange functions, `generate_series(timestamptz, timestamptz, interval [, timezone])`, CREATE POLICY, FORCE ROW LEVEL SECURITY. Added for draft 2: CREATE VIEW `WITH (security_invoker = true)` (caller's RLS and permissions apply), `ALTER DEFAULT PRIVILEGES FOR ROLE ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` (global form; per-schema defaults can't revoke), CREATE FUNCTION "Writing SECURITY DEFINER functions safely" (`pg_temp` last in `search_path`; create, revoke and grant in one transaction), column-level GRANT.

**Channels:** email (always) and Web Push (opt-in). There is no SMS channel anywhere in this model. Phone numbers stored for guardians are for the clinic to **call**, never to send messages.

**Rule values are data.** Ages, lengths, group sizes, who may book, prerequisites and time windows are rows in `booking_type`, editable by an admin. Triggers read them; no number from `booking-rules.md` is hard-coded in a constraint.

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
| Logins | Three API pools, three logins (ADR 0003 amended): `lfh_app` (request handlers for a signed-in, active user), `lfh_worker` (outbox worker, Brevo webhook, nightly jobs), `lfh_auth` (sign-in, sign-up, codes, session lookup, credential changes). Section 4.1. |
| Actor context | Each `lfh_app` transaction starts with `select set_config('app.user_id', $1, true), set_config('app.role', $2, true), set_config('app.request_id', $3, true)` (ADR 0001). `app.role` carries a **human** role only (`parent`, `therapist`, `coordinator`, `admin`) and is cross-checked against `app_user` (`LF902`). `lfh_worker` and `lfh_auth` set no actor. There are no other `app.*` settings (overrides are columns, 3.5). |
| Functions | Every function: `SET search_path = pg_catalog, lfh, pg_temp` (`pg_temp` last) and schema-qualified table names. `EXECUTE` is revoked from `PUBLIC` by default and granted function by function (4.7). SECURITY DEFINER functions are owned by `lfh_owner`; those the API can call check the actor first and return nothing otherwise. |
| Views | Every view in `lfh` is `WITH (security_invoker = true)` (4.4). |
| Error codes | Business-rule triggers raise custom SQLSTATEs `LF0xx` so the API can map them to RFC 9457 `code`s (list in 3.10). Exclusion violations are the standard `23P01`. |

---

## 1. Tables by area

36 tables + 2 views in `lfh`, all views `security_invoker` (no `reports` views in Launch 2, N4). Type shorthand: `uuid7` = `uuid NOT NULL DEFAULT uuidv7()`; "null" column = NULL allowed, with the meaning stated.

### 1.1 Accounts and auth (ADR 0002)

**Credential rule (M1, M4):** password hashes, code hashes and TOTP secrets are read and written **only through the `lfh_auth` login**, also for a signed-in user (password change, email change, TOTP enrolment). `lfh_app` has no column grant on them. A user whose status is not `active` (for example `pending_verification`) never gets an `lfh_app` transaction; until then the API uses `lfh_auth` only.

#### `lfh.app_user`: one sign-in identity (parent, therapist, coordinator, admin)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| email | text | | lowercased; UNIQUE; CHECK `email = lower(email) AND position('@' in email) > 1`. Written only by `lfh_auth` (and by an admin when creating a staff account) |
| role | `user_role` | | `parent`, `therapist`, `coordinator`, `admin`. The access level. Being on the calendar is the separate `therapist` row, so an admin who also treats clients has `role = admin` + a `therapist` row. Changed only by an admin, never on their own row (4.6) |
| status | `user_status` | | `pending_verification`, `active`, `disabled`, `erased`. Changes: `lfh_auth` pending → active after email verification; admin any (not own row); coordinator `active` ↔ `disabled` on **parent** accounts only; `erased` only through `lfh.delete_own_account()` / `lfh.anonymise_family()` (4.6, 6.2) |
| display_name | text | | CHECK length 1..120. Changed only by the user on their own row |
| password_hash | text | null | Argon2id string. CHECK `password_hash IS NOT NULL OR status IN ('pending_verification', 'erased')`: a staff account created by an admin has no password until the person sets one with a reset code |
| password_changed_at | timestamptz | null | NULL = no password set yet |
| email_verified_at | timestamptz | null | NULL = not verified. CHECK `status <> 'active' OR email_verified_at IS NOT NULL` |
| last_signin_at | timestamptz | null | written by `lfh_auth`; not logged in the change log (ignored column, 1.11) |
| erased_at | timestamptz | null | CHECK `(status = 'erased') = (erased_at IS NOT NULL)` |

Why: one table for everyone who signs in keeps sessions, codes, push and audit uniform.
Triggers:
- (a) `kill_sessions_on_change` `AFTER UPDATE OF role, status, password_hash`: deletes all the user's `user_session` rows (which cascades their push subscriptions) and writes `audit.auth_event` (`role_changed` / `session_revoked`). **SECURITY DEFINER** with pinned `search_path`, so it works whoever makes the change (S12; a coordinator disabling a parent has no delete right on that parent's sessions).
- (b) Deferred constraint trigger: a change may not leave fewer than 2 active admins once 2 exist (ADR 0002).
- (c) `app_user_guard` `BEFORE INSERT OR UPDATE` (SECURITY INVOKER on purpose): the column rules above (M4, 4.6).

#### `lfh.user_session`: server-side sessions
| Column | Type | Null | Notes |
|---|---|---|---|
| id_hash | bytea | | PK. SHA-256 of the cookie value (256-bit random, so a plain hash is enough); CHECK `octet_length(id_hash) = 32` |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| last_seen_at | timestamptz | | |
| idle_expires_at | timestamptz | | parents +30 d, staff +12 h (tunable in app) |
| absolute_expires_at | timestamptz | | parents +90 d, staff +7 d; CHECK `absolute_expires_at > created_at` |
| mfa_verified_at | timestamptz | null | NULL = second factor not done in this session (staff sessions unusable until set; app rule) |
| device_label | text | null | user-visible in "your sessions" |

Why: opaque cookie, instant revocation by deleting the row. The role is **not** copied here; it is read from `app_user` on each request. `lfh_auth` creates, looks up and extends sessions; `lfh_app` lists and deletes the actor's own rows ("your sessions", sign-out).

#### `lfh.auth_code`: email verification / password reset / email change codes
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| purpose | `auth_code_purpose` | | `verify_email`, `reset_password`, `change_email` |
| code_hash | bytea | | **HMAC-SHA-256** of the 6 digits with a server-side key (env, never in the DB) (N5); CHECK `octet_length(code_hash) = 32`. Never the code |
| new_email | text | null | CHECK `(purpose = 'change_email') = (new_email IS NOT NULL)` |
| expires_at | timestamptz | | created + 15 min |
| attempts | smallint | | DEFAULT 0, CHECK `attempts BETWEEN 0 AND 5` |
| consumed_at | timestamptz | null | NULL = unused |

Partial unique `(user_id, purpose) WHERE consumed_at IS NULL` (a new code first consumes the old one). Send limit (5/hour) is a count on `created_at`. `lfh_auth` only.

#### `lfh.staff_mfa`: TOTP enrolment
| Column | Type | Null | Notes |
|---|---|---|---|
| user_id | uuid | | PK, FK `app_user` ON DELETE CASCADE |
| totp_secret_enc | bytea | | encrypted by the API (key in server env); the DB never sees the plain secret |
| enrolled_at | timestamptz | | |
| last_used_step | bigint | null | last accepted TOTP time-step, blocks replay (ignored column in the change log) |

`lfh_auth` only. An admin resets another staff member's second factor through `lfh.admin_reset_mfa(user_id)` (4.7).

#### `lfh.mfa_recovery_code`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| code_hash | bytea | | HMAC-SHA-256 (N5), 32 bytes |
| used_at | timestamptz | null | NULL = unused |

`lfh_auth` only.

#### `lfh.idempotency_key`: `Idempotency-Key` header for booking, reschedule, cancel (ADR 0001)
| Column | Type | Null | Notes |
|---|---|---|---|
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| key | uuid | | sent by the web app |
| request_hash | bytea | | SHA-256 of method + path + body; reused key with another body → 422 |
| state | text | | CHECK `state IN ('in_progress','done')` |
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

CHECK `anonymised_at IS NOT NULL OR user_id IS NOT NULL OR contact_email IS NOT NULL OR mobile_phone IS NOT NULL`.
Column rights (M4, 4.6): `user_id`, `created_by_user_id` and `anonymised_at` have **no UPDATE grant**; an account is attached only by `lfh.consume_invite()` and anonymisation only by `lfh.anonymise_family()`. The parent may change `full_name` and `mobile_phone` on their own row; office may also change `contact_email`. Guard trigger `guardian_guard` checks inserts (4.6).
Why: separates "a person the clinic serves" from "a login", so phone bookings and invites work. An adult AAC client who manages their own account is their own guardian (`relationship = 'self'`).

#### `lfh.client`: the person receiving therapy (child, or adult for AAC)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| given_name | text | | |
| family_name | text | | |
| preferred_name | text | null | |
| date_of_birth | date | null | needed for age rules. NULL only after anonymisation: CHECK `anonymised_at IS NOT NULL OR date_of_birth IS NOT NULL`; CHECK `date_of_birth >= date '1900-01-01'`; "not in the future" is an app check (CHECK can't use `current_date`) |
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
| status | `link_status` | | `pending`, `confirmed`, `revoked` |
| requested_by_user_id | uuid | | FK `app_user` |
| confirmed_by_user_id | uuid | null | FK `app_user`; staff only (RLS) |
| confirmed_at | timestamptz | null | |
| revoked_by_user_id | uuid | null | FK `app_user` |
| revoked_at | timestamptz | null | |
| revoke_reason | `link_revoke_reason` | null | `custody_change`, `entered_in_error`, `guardian_request`, `other`. No free text (custody details are sensitive) |

CHECKs: `status <> 'confirmed' OR (confirmed_at IS NOT NULL AND confirmed_by_user_id IS NOT NULL)`; `(status = 'revoked') = (revoked_at IS NOT NULL AND revoked_by_user_id IS NOT NULL AND revoke_reason IS NOT NULL)`.
Partial unique `(guardian_id, client_id) WHERE status <> 'revoked'`.

#### `lfh.link_invite`: coordinator-created invite code (ADR 0002 step 3)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| guardian_id | uuid | | FK `guardian` ON DELETE CASCADE; the guardian record the new account takes over |
| code_hash | bytea | | HMAC-SHA-256 of the code (N5), 32 bytes. The code is **10 characters from a 32-character alphabet without look-alikes (50 bits)**, generated by the API, shown once to the coordinator, never stored in plain (S7) |
| expires_at | timestamptz | | CHECK `expires_at > created_at AND expires_at <= created_at + interval '72 hours'` (S7) |
| failed_attempts | smallint | | DEFAULT 0, CHECK `failed_attempts BETWEEN 0 AND 5`. The 5th failure voids the invite |
| voided_at | timestamptz | null | set at 5 failed attempts or by a coordinator; a voided invite can't be consumed |
| consumed_at | timestamptz | null | CHECK `consumed_at IS NULL OR voided_at IS NULL` |
| consumed_by_user_id | uuid | null | FK `app_user`; CHECK `(consumed_at IS NULL) = (consumed_by_user_id IS NULL)` |
| created_by_user_id | uuid | | FK `app_user` |

Partial unique `(guardian_id) WHERE consumed_at IS NULL AND voided_at IS NULL` (one live invite per guardian record). Consumed **only** through `lfh.consume_invite()` (4.7), which counts attempts per invite and per account (5 failures per account in 24 h, counted from `audit.auth_event`), logs every attempt, and, when the guardian record has a `contact_email`, succeeds only if the signed-in account's verified email is that address (S7). Consuming sets `guardian.user_id` and clears `contact_email` in the same transaction.

#### `lfh.therapist`: a staff user who appears on the calendar
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE RESTRICT, UNIQUE. Trigger: user role must not be `parent`. **No UPDATE grant**: set once by an admin at INSERT (M4) |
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
| email_includes_meeting_link | boolean | | DEFAULT false (ADR 0005 Option B recommended; owner decides) |
| current_consent_version | text | null | FK `telepractice_consent_text(version)`; NULL = online booking closed |
| updated_by_user_id | uuid | | FK `app_user` |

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
| participant_id | uuid | null | FK `appointment_participant` ON DELETE RESTRICT, UNIQUE. CHECK `(source = 'attended_appointment') = (participant_id IS NOT NULL)` |
| marked_by_user_id | uuid | | FK `app_user`; the therapist who marked attendance, or the coordinator who marked "assessment done" |
| marked_at | timestamptz | | |

UNIQUE `(client_id, booking_type_id)`. A trigger inserts a row (`ON CONFLICT DO NOTHING`) when a participant of that type is set to `attended`. **"Assessment done" for existing clients** = a coordinator inserts a `marked_by_staff` row for `initial_assessment`. **AAC gate:** a completed AAC Screening is the `attended` participant row of an `aac_screening` appointment; the screening request (1.6) is then set `completed`.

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
| override_rules | `override_rule[]` | | DEFAULT `'{}'`. Appointment-level rules a coordinator/admin bypassed (S11). CHECK `override_rules <@ '{duration,class_min_to_run}'` |
| rule_override_reason | `rule_override_reason` | null | CHECK `cardinality(override_rules) = 0 OR rule_override_reason IS NOT NULL` |
| created_by_user_id | uuid | | FK `app_user` |
| confirmed_by_user_id | uuid | null | FK `app_user` |
| confirmed_at | timestamptz | null | |
| cancelled_by_user_id | uuid | null | FK `app_user` |
| cancelled_at | timestamptz | null | |
| cancellation_reason | `cancellation_reason` | null | `parent_request`, `clinic_declined`, `therapist_unavailable`, `class_below_minimum`, `client_erased`, `other`. CHECK `(status = 'cancelled') = (cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL)` |

The per-appointment Zoom link override is **not** a column: it is a `lfh.meeting_link` row (1.8, S8).
Trigger rules (3.3): mode allowed for the type, `tentative` and class columns only for class types, therapist delivers the type, room allowed for the type, duration matches the type and mode, parent booking window and working hours, confirmation needs enough participants. Column guard (3.6): what a parent may set on INSERT and change on UPDATE (S5). Deferred constraint trigger `appointment_needs_participant` (3.6): an appointment a parent created must have a non-cancelled participant at commit (`LF024`, S4).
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

Constraints: partial unique `(appointment_id, client_id) WHERE status <> 'cancelled'`; per-client overlap exclusion; capacity trigger; rules trigger (eligibility, prerequisite, age, consent, distinct families, link check, who may book); column guard (3.6).
Sync triggers: appointment `slot` change updates participants' `slot`; appointment `cancelled` cancels its participants; participant set to `attended` inserts `client_step_done`. For a Dyad, one family cancelling does **not** cancel the appointment (the therapist decides, `booking-rules.md` section 3); for single-client types, cancelling the only participant cancels the appointment. No DELETE grant (S2): a seat ends as `cancelled`.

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
Class appointments with `seats_taken` (participants `pending` + `confirmed`), `seats_confirmed`, `seats_left`, `waitlist_count`, `below_minimum` (`seats_confirmed < class_min_to_run`), `cutoff_passed` (`now() >= class_cutoff_at`), and `needs_decision` (`below_minimum AND cutoff_passed AND status = 'tentative'`). Because it runs with the **caller's** RLS (M2), office users see full counts and a parent would see only their own seats; parents get counts only through `lfh.class_seats()` (4.7). `lfh_worker` reads it for the cut-off job (its own policies give it all class rows) and enqueues a `staff_class_below_minimum` notice when `needs_decision` becomes true.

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
| home_languages | text[] | | CHECK `cardinality(home_languages) BETWEEN 1 AND 5` |
| note | text | null | optional, CHECK length <= 500; form warns not to type medical details (`NEEDS SLP APPROVAL` wording). Cleared on erasure |
| status | `screening_status` | | `submitted`, `under_review`, `scheduled`, `completed`, `declined`, `withdrawn` |
| screening_appointment_id | uuid | null | FK `appointment` ON DELETE RESTRICT, UNIQUE. CHECK `status NOT IN ('scheduled','completed') OR screening_appointment_id IS NOT NULL`. Trigger: appointment type must be `aac_screening` |
| handled_by_user_id | uuid | null | FK `app_user` (coordinator) |

No diagnoses, history or reports (they belong to the clinical intake, out of scope). `NEEDS COUNSEL REVIEW`: `communication_methods` describes how a person communicates; treat the whole row as sensitive personal information. Every form answer is redacted in the change log (allow-list, 1.11), and `lfh_worker` can read only the row's IDs and status.

### 1.8 Teleconsult and consent

#### `lfh.meeting_link`: Zoom links, staff-only (S8, answer A4)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| therapist_id | uuid | null | FK `therapist` ON DELETE CASCADE, UNIQUE. Set = the therapist's **default** link. No row = no online sessions for that therapist until set |
| appointment_id | uuid | null | FK `appointment` ON DELETE CASCADE, UNIQUE. Set = **override** for one appointment |
| url | text | | CHECK `url ~ '^https://[^\s]+$' AND length(url) <= 500` |
| updated_by_user_id | uuid | | FK `app_user` |

CHECK `num_nonnulls(therapist_id, appointment_id) = 1`. Trigger: an override row only for an `online` appointment; when an appointment changes to `face_to_face`, its override row is deleted (SECURITY DEFINER sync trigger).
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
| guardian_id | uuid | | FK `guardian` ON DELETE RESTRICT (person consenting; `self` guardian for an adult AAC client) |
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
| recipient_user_id | uuid | null | FK `app_user` ON DELETE CASCADE (staff notices, auth codes) |
| recipient_guardian_id | uuid | null | FK `guardian` ON DELETE CASCADE (family notices; email to the account email, else `contact_email`; push to `guardian.user_id`'s devices) |
| appointment_id | uuid | null | FK `appointment` ON DELETE CASCADE |
| appointment_revision | integer | null | CHECK `(appointment_id IS NULL) = (appointment_revision IS NULL)` |
| participant_id | uuid | null | FK `appointment_participant` ON DELETE CASCADE. Set for seat-level kinds (`seat_confirmed`, `seat_waitlisted`, `seat_offered`, a family's own cancellation), so a family that cancels, asks again and cancels again within one revision gets both notices (N6). CHECK `participant_id IS NULL OR appointment_id IS NOT NULL` |
| reminder_offset | interval | null | CHECK `(kind = 'reminder') = (reminder_offset IS NOT NULL)` |
| auth_code_id | uuid | null | FK `auth_code` ON DELETE SET NULL |
| link_id | uuid | null | FK `guardian_client_link` ON DELETE CASCADE |
| screening_request_id | uuid | null | FK `aac_screening_request` ON DELETE CASCADE |
| payload | jsonb | null | **only** values that can't be read back at send time (the plain 6-digit code). NULL once sent, failed or expired. No health data, names or Zoom links (the Zoom link, if the owner chooses ADR 0005 Option A, is fetched at send time by `lfh.meeting_link_for_notification()`, S10) |
| not_before | timestamptz | | DEFAULT now(); reminders = start − offset |
| status | `notification_status` | | `pending`, `sending`, `sent`, `failed`, `cancelled` |
| attempts | smallint | | DEFAULT 0 |
| next_attempt_at | timestamptz | | backoff 1, 5, 15, 60 min, then hourly to 24 h |
| locked_at | timestamptz | null | set while `sending`; stale (> 10 min) is reclaimed |
| last_error_code | text | null | provider code only (`smtp_550`, `push_410`) |
| provider_message_id | text | null | Brevo message id |
| sent_at | timestamptz | null | CHECK `(status = 'sent') = (sent_at IS NOT NULL)` |

CHECKs: `num_nonnulls(recipient_user_id, recipient_guardian_id) = 1`; `num_nonnulls(appointment_id, auth_code_id, link_id, screening_request_id) <= 1`; code kinds only on `email`; `status <> 'sent' OR payload IS NULL`. Unique keys: 3.7. **Who writes rows:** booking, seat, link and screening notices are enqueued by internal SECURITY DEFINER triggers in the same transaction as the change (3.7); auth-code emails by `lfh_auth` with the `auth_code` row; staff notices (`staff_class_below_minimum`, `staff_delivery_failed`) by `lfh_worker`. `lfh_app` has no INSERT. Text is rendered by the worker from current data; email subject/preview and push text stay generic (FR-37). For a Dyad or class, each family's notices mention only their own child.

#### `lfh.notification_preference`
PK `user_id` (FK `app_user` ON DELETE CASCADE), `push_enabled boolean DEFAULT false` (opt-in, FR-38), `push_reminders boolean DEFAULT true`, `push_changes boolean DEFAULT true`. **No email switch** (booking emails always go, ADR 0005). No SMS column.

#### `lfh.push_subscription`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| session_id_hash | bytea | | FK `user_session(id_hash)` ON DELETE CASCADE: sign-out or session expiry deletes the subscription in the DB (ADR 0006); the page re-posts it after the next sign-in |
| endpoint | text | | UNIQUE; CHECK `~ '^https://'`. On a shared phone the endpoint moves to the newly signed-in user (upsert) |
| p256dh | text | | |
| auth_secret | text | | |
| device_label | text | null | |
| last_success_at | timestamptz | null | |
| last_failure_at | timestamptz | null | |
| failure_count | smallint | | DEFAULT 0 |

404/410 from the push service deletes the row (worker).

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
| status | text | | CHECK `IN ('received','in_progress','completed','refused')` |
| outcome_code | text | null | CHECK `IN ('anonymised','deleted','retained_legal_hold','access_provided','corrected','refused')` (`NEEDS COUNSEL REVIEW`) |
| completed_at | timestamptz | null | |

### 1.11 Audit and access logs (schema `audit`, append-only)

No foreign keys on audit tables, on purpose: rows must survive anonymisation, and the access log must accept IDs from denied probes. People appear only as UUIDs.

#### `audit.change_log`: written only by AFTER triggers
| Column | Type | Null | Notes |
|---|---|---|---|
| id | bigint | | PK, identity |
| occurred_at | timestamptz | | DEFAULT now() |
| txid | xid8 | | DEFAULT `pg_current_xact_id()` |
| actor_user_id | uuid | null | from `app.user_id`; NULL for `lfh_worker`, `lfh_auth` and migrations |
| actor_role | text | | `parent` / `therapist` / `coordinator` / `admin` from `lfh.actor_role()` when `session_user = 'lfh_app'`; **`system`** when `session_user = 'lfh_worker'`; `auth` when `lfh_auth`; `migration` when `lfh_owner` (M1). These labels are set from the login, never from a setting |
| db_user | text | | `session_user` |
| request_id | text | null | `app.request_id` |
| table_name | text | | |
| row_id | uuid | null | the row's `id` when it is a uuid (NULL for composite or text keys; key then in the JSON) |
| operation | text | | CHECK `IN ('INSERT','UPDATE','DELETE')` |
| old_row | jsonb | null | **allow-listed values only** (below) |
| new_row | jsonb | null | same |
| changed_columns | text[] | null | every changed column is named, including redacted ones |

Tables with the trigger: `app_user`, `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist`, `meeting_link`, `therapist_booking_type`, `booking_type`, `booking_type_room`, `room`, `clinic_setting`, `client_eligibility`, `client_step_done`, `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure`, `appointment`, `appointment_participant`, `booking_override`, `aac_screening_request`, `telepractice_consent_text`, `telepractice_consent`, `staff_mfa`, `privacy_request`. Not on high-churn operational tables (`user_session`, `notification`, `push_subscription`, `idempotency_key`, `notification_preference`, `email_delivery_issue`) or on `auth_code` / `mfa_recovery_code` (secrets; their events go to `audit.auth_event`).

**Redaction is an allow-list per table (M5).** `audit.log_change()` stores a column's value only if the column is on the table's **logged** list in `audit.column_policy()` (one SQL function next to the trigger, 3.8). Every other column, including any column added later and not yet classified, is stored as `"[redacted]"` (NULL stays NULL) and is still named in `changed_columns`. **Fingerprinted** columns are stored as `{"host": ..., "sha256_12": ...}` (S9). An UPDATE that changes only **ignored** columns writes no row. CI fails if any column of an audited table is not classified in exactly one list.

| Table | Logged with value | Redacted | Fingerprinted / ignored |
|---|---|---|---|
| `app_user` | `id, role, status, email_verified_at, password_changed_at, erased_at, created_at, updated_at` | `email, display_name, password_hash` | ignored: `last_signin_at` |
| `staff_mfa` | `user_id, enrolled_at, created_at, updated_at` | `totp_secret_enc` | ignored: `last_used_step` |
| `guardian` | `id, user_id, created_by_user_id, anonymised_at, created_at, updated_at` | `full_name, contact_email, mobile_phone` | |
| `client` | `id, status, created_by_user_id, anonymised_at, created_at, updated_at` | `given_name, family_name, preferred_name, date_of_birth` | |
| `guardian_client_link` | all columns (IDs, enums, timestamps) | none | |
| `link_invite` | `id, guardian_id, expires_at, failed_attempts, voided_at, consumed_at, consumed_by_user_id, created_by_user_id, created_at` | `code_hash` | |
| `therapist` | `id, user_id, accepts_new_clients, is_active, created_at, updated_at` | `display_name` | |
| `meeting_link` | `id, therapist_id, appointment_id, updated_by_user_id, created_at, updated_at` | none | fingerprinted: `url` |
| `aac_screening_request` | `id, client_id, guardian_id, submitted_by_user_id, status, screening_appointment_id, handled_by_user_id, created_at, updated_at` | `for_whom, age_group, communication_methods, uses_aac_tool, aac_tool_name, preferred_mode, home_languages, note` (every form answer) | |
| `appointment`, `appointment_participant`, `booking_override`, `client_eligibility`, `client_step_done`, `telepractice_consent`, `privacy_request` | all columns (IDs, enums, ranges, timestamps, booleans, counts; no free text) | none | |
| `booking_type`, `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting`, `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure`, `telepractice_consent_text` | all columns (clinic rules and clinic-authored text, no personal data) | none | |

So erasure never needs to rewrite an append-only log: names, contact details, dates of birth, form answers and display names are never in it. `NEEDS COUNSEL REVIEW` (O2: is "column changed, value redacted" enough for DPA accountability; S9: is host + fingerprint enough evidence for FR-40).

#### `audit.access_log`: one row per view of a child's record, written by the API in the same transaction
`id bigint` identity, `occurred_at`, `actor_user_id uuid null`, `actor_role text null`, `request_id text null`, `action audit.access_action` (`view`, `list`, `join_link`, `export`), `resource audit.access_resource` (`client`, `appointment`, `guardian_link`, `consent`, `screening`, `eligibility`, `meeting_url`), `client_id uuid null`, `appointment_id uuid null`, `outcome audit.access_outcome` (`allowed`, `denied`, `not_found`). For denied/not-found the API still commits (a 404 is not a DB error), so the row is kept. `lfh.join_link()` writes its own row and returns NULL on deny instead of raising, so the denied row is never rolled back (S10). Any `client_id` is accepted on insert so denied probes are logged; the policy only pins `actor_user_id` to the actor (N9).

#### `audit.auth_event`: sign-in and account security events
`id bigint` identity, `occurred_at`, `user_id uuid null` (NULL when the email matched no account; no email stored then), `kind audit.auth_event_kind` (list in 1.12), `actor_user_id uuid null`, `request_id text null`. The per-account lockout (5 failures in 15 min) and the per-account invite limit (5 `invite_failed` in 24 h) are counts here. No IP addresses (Caddy keeps them 14 days, ADR 0003). Written by `lfh_auth` (sign-in, codes, credentials), by `lfh_app` for the actor's own `signout` / `session_revoked`, and by definer functions (`role_changed`, `mfa_reset_by_admin`, invite events).

### 1.12 Enum list

```
lfh.user_role              parent | therapist | coordinator | admin
lfh.user_status            pending_verification | active | disabled | erased
lfh.auth_code_purpose      verify_email | reset_password | change_email
lfh.client_status          active | inactive
lfh.guardian_relationship  mother | father | grandparent | legal_guardian | other_relative | self | other
lfh.link_status            pending | confirmed | revoked
lfh.link_revoke_reason     custody_change | entered_in_error | guardian_request | other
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
lfh.notification_kind      booking_received | booking_confirmed | reminder | appointment_rescheduled |
                           appointment_cancelled | seat_confirmed | seat_waitlisted | seat_offered |
                           class_confirmed | class_cancelled | link_confirmed | screening_update |
                           verify_email_code | reset_password_code | change_email_notice |
                           staff_new_request | staff_class_below_minimum | staff_delivery_failed
lfh.notification_channel   email | push
lfh.notification_status    pending | sending | sent | failed | cancelled
lfh.email_issue            soft_bounce | hard_bounce | blocked | invalid
lfh.privacy_request_kind   access | correction | erasure | account_deletion
audit.access_action        view | list | join_link | export
audit.access_resource      client | appointment | guardian_link | consent | screening | eligibility | meeting_url
audit.access_outcome       allowed | denied | not_found
audit.auth_event_kind      signin_ok | signin_failed | lockout_started | signout | session_revoked |
                           code_sent | code_failed | email_verified | password_reset | password_changed |
                           email_changed | mfa_enrolled | mfa_failed | mfa_reset_by_admin |
                           recovery_code_used | role_changed | status_changed |
                           invite_consumed | invite_failed | invite_voided
```

Draft 2: `override_rule` lost `booking_window`, `availability` and `first_booking_by_coordinator` (those checks apply to parents only, and staff are never blocked by them, so nothing can be overridden); `invite_result` and the `status_changed` / `invite_*` auth events are new. No migration has run, so this is not an enum change in production.

### 1.13 Table count

| Area | Tables |
|---|---|
| Accounts and auth | `app_user`, `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code`, `idempotency_key` (6) |
| People and links | `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist` (5) |
| Booking types and rules | `booking_type`, `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting` (5) |
| Eligibility | `client_step_done`, `client_eligibility` (2) |
| Availability | `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure` (3) |
| Appointments and Play Group | `appointment`, `appointment_participant`, `booking_override` (3) + views `play_group_class`, `client_ready_for_dyad` (both `security_invoker`) |
| AAC screening | `aac_screening_request` (1) |
| Teleconsult and consent | `meeting_link`, `telepractice_consent_text`, `telepractice_consent` (3) |
| Notifications and push | `notification`, `notification_preference`, `push_subscription`, `email_delivery_issue` (4) |
| Privacy | `privacy_request` (1) |
| Audit | `audit.change_log`, `audit.access_log`, `audit.auth_event` (3) |
| **Total** | **36 tables**, 2 views in `lfh`. No `reports` schema in Launch 2 (N4) |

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

Sketches for review. Final DDL goes into dbmate migrations with `-- migrate:down` sections.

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

**Minimums** are checked on **status transitions**, not as a standing constraint, because a class legitimately sits below minimum until its cut-off, and a confirmed Dyad may lose one family:

```sql
-- BEFORE UPDATE OF status ON appointment, when NEW.status = 'confirmed' AND OLD.status <> 'confirmed':
SELECT count(*) INTO v_ready FROM lfh.appointment_participant
WHERE appointment_id = NEW.id
  AND status IN ('confirmed', 'pending');   -- for classes: only 'confirmed'
IF v_ready < coalesce(NEW.class_min_to_run, v_bt.min_clients) THEN
  -- classes: allowed when 'class_min_to_run' is in NEW.override_rules (office only, logged once, 3.5)
  -- dyad: never; a Dyad is confirmed only with 2 clients
  RAISE EXCEPTION 'not enough clients to confirm' USING ERRCODE = 'LF011';
END IF;
```

Also on `appointment`: `class_capacity` can't be set below current seat count (`LF012`).
Distinct families (Dyad) is in the participant rules trigger (3.4).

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
         AND s.booking_type_id = v_bt.prerequisite_type_id) THEN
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
Never overridable: the exclusion constraints, capacity, consent, the guardian–client link, distinct families. "Booked on behalf" is recorded by `booked_by_user_id` ≠ the guardian's own user, `consent_method = 'recorded_by_staff'` and the change log (FR-30).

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

  IF lfh.actor_role() = 'parent' THEN
    SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
    IF TG_OP = 'INSERT' THEN                                                   -- S5
      IF NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.class_capacity IS NOT NULL OR NEW.class_min_to_run IS NOT NULL
         OR NEW.class_cutoff_at IS NOT NULL
         OR cardinality(NEW.override_rules) > 0 OR NEW.rule_override_reason IS NOT NULL
         OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.cancelled_at IS NOT NULL
         OR NEW.status NOT IN ('pending', 'confirmed')
         OR (NEW.status = 'confirmed'
             AND (v_bt.booking_mode <> 'parent_self_book'
                  OR (SELECT s.parent_bookings_start_pending FROM lfh.clinic_setting s))) THEN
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
- **Parent INSERT:** `status` in `pending` / `waitlisted`, or `confirmed` only when the type is `parent_self_book` and `clinic_setting.parent_bookings_start_pending` is false (S5); `override_rules` empty, `rule_override_reason` NULL. RLS (4.5) already pins `guardian_id`, `booked_by_user_id` and the target appointment (S3).
- **Parent UPDATE:** only `status` → `cancelled` (+ `cancelled_at`), and only before `coalesce(class_cutoff_at, lower(slot) − cancel_window)` (`LF006`). Anything else `LF018`. This works for a seat a coordinator booked for the family and for the second guardian (S2), because RLS on UPDATE checks `can_see_client`, not who booked.
- A parent can never reschedule or cancel a Dyad or class appointment as a whole (other families).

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

### 3.7 Outbox: who enqueues, and unique keys (DB-enforced)

**Enqueued by the database.** Internal SECURITY DEFINER AFTER triggers on `appointment`, `appointment_participant`, `guardian_client_link` and `aac_screening_request` insert the outbox rows in the same transaction as the change (ADR 0005 section 8): one `email` row per recipient always, plus a `push` row when the recipient's `notification_preference.push_enabled` (and the matching kind switch) is on. When a seat or single-client appointment becomes `confirmed`, one `reminder` row per `clinic_setting.reminder_offsets` value is queued with `not_before = lower(slot) − offset`. Why in the database: a parent's transaction has no INSERT right on `notification` (a parent must not be able to queue messages to other families), and a trigger can't forget a notice. `lfh_auth` inserts auth-code emails (with the plain code in `payload`) in the same transaction as the `auth_code` row; `lfh_worker` inserts staff notices.

ADR 0005 section 8 (amended) key: appointment, **revision**, kind, **reminder offset**, channel, **recipient**. Draft 2 adds `participant_id` for seat-level kinds (N6).

```sql
CREATE UNIQUE INDEX notification_appt_once
  ON lfh.notification (appointment_id, appointment_revision, kind, reminder_offset,
                       participant_id, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT
  WHERE appointment_id IS NOT NULL;

CREATE UNIQUE INDEX notification_auth_code_once
  ON lfh.notification (auth_code_id, channel)
  WHERE auth_code_id IS NOT NULL;

CREATE UNIQUE INDEX notification_link_once
  ON lfh.notification (link_id, kind, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE link_id IS NOT NULL;

CREATE UNIQUE INDEX notification_screening_once
  ON lfh.notification (screening_request_id, kind, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE screening_request_id IS NOT NULL;
```

The enqueue triggers insert with `ON CONFLICT DO NOTHING`, so a retried request or a repeated status write is a no-op. On reschedule (revision +1), a trigger cancels older-revision `pending` rows; the worker also skips rows whose revision is no longer current.

Worker pick (ADR 0005):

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

Sending happens after commit (no network call inside a transaction). Worst case is at-least-once: a crash after Brevo accepted but before `sent` is recorded resends once. Accepted: a rare duplicate email, never a lost reminder.

### 3.8 Append-only audit tables and the change-log trigger

```sql
REVOKE ALL ON ALL TABLES IN SCHEMA audit FROM PUBLIC;
GRANT INSERT, SELECT ON audit.access_log TO lfh_app;            -- RLS: insert as self; office reads
GRANT INSERT, SELECT ON audit.auth_event TO lfh_app, lfh_auth;  -- RLS: app inserts own signout etc.; office reads;
                                                                --      auth inserts and counts (lockout, invites)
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
               '{given_name,family_name,preferred_name,date_of_birth}', '{}', '{}')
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

Residual risk: `lfh_owner` can still `DROP` or `DISABLE TRIGGER` (DDL). Controls: DDL only through reviewed migrations, `log_statement = 'ddl'` writes every DDL to the server log (N7, A5; no event trigger, which would need superuser), and dbmate's `schema_migrations` table. `lfh.booking_override` has no write grant for any login (trigger-only).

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
| Dyad confirmed only with 2; class go only at min (override on the row, logged) | **DB** trigger on status change | |
| Dyad clients from different families | **DB** trigger | |
| Seat guardian linked to the client | **DB** trigger + RLS | |
| Mode allowed per type; therapist delivers type; duration | **DB** trigger (duration overridable) | FR-23, FR-25 |
| Who may book (self / request / coordinator-only; first AAC Intervention by coordinator) | **DB** trigger | FR-25 |
| Eligibility ("ready for dyad" included), prerequisite step (AAC gate), age on session date | **DB** trigger (overridable via `override_rules`, logged once) | booking-rules section 2, Q13 |
| Online needs consent at current version for that type | **DB** trigger | FR-26 |
| Parent booking window, working hours | **DB** trigger, parents only | staff need phone flexibility |
| Parent cancel/reschedule window; which columns a parent may set or change (INSERT and UPDATE) | **DB** column guard trigger | FR-27, S5 |
| Parent bookings start `pending` when `clinic_setting.parent_bookings_start_pending` | **DB** column guard (draft 1 left this to the app) | Q14, S5 |
| Parent adds a seat only to their own new appointment or an open class | **DB** RLS `WITH CHECK` + `parent_may_join_appointment()` | S3 |
| An appointment a parent creates has a participant at commit | **DB** deferred constraint trigger (`LF024`) | S4 |
| No one changes their own role, status, user link, `is_active`; credentials only via `lfh_auth` | **DB** column grants + guard triggers | M4 |
| Overrides only by office, stored on the row | **DB** CHECK + column guard + trigger | S11 |
| Parent link requests only for children they added | **DB** RLS `WITH CHECK` | S6 |
| Invite code: 72 h, 5 tries per invite and per account, email match | **DB** CHECK + `consume_invite()` | S7 |
| Outbox: notices enqueued, no duplicates; request idempotency | **DB** triggers + unique indexes / PK | FR-39 |
| Audit append-only, actor required, allow-list redaction, overrides logged | **DB** privileges + triggers | DPA, FR-30 |
| At least two admins; sessions killed on role/status/password change | **DB** triggers (session kill is SECURITY DEFINER) | ADR 0002, S12 |
| Only confirmed links open child data; each family sees only its own seat | **DB** RLS + **API** scoped queries | ADR 0002 |
| Zoom link only to linked parent, from 15 min before; staff-only table | **DB** table RLS + SECURITY DEFINER `join_link()` | FR-32, S8 |
| Class below minimum at cut-off is flagged | **DB** view + `lfh_worker` job enqueues staff notice; decision is a coordinator action | FR-28 |
| Bookable types and free slots shown in the UI | **DB** functions `bookable_types()` / `free_slots()`, called by the API (same rule predicates as the triggers) | A6 |
| Password rules, Argon2id, TOTP, HMAC of codes, lockout decision | **App only** (`lfh_auth` pool) | crypto and secrets |
| Staff must complete TOTP in a session | **App** (`mfa_verified_at`) | sign-in flow |
| Generic push/email text, other dyad child never named | **App** (templates) + QA | content rule (S3) |
| Rule errors on another family's row look like "not found" (RLS `42501`, `LF001`, `LF021` → 404 for parents) | **App** error mapping | N1 |
| `23P01` mapped by constraint name: `child_already_booked` vs `slot_taken` | **App** error mapping (`architecture/api-contracts.md`) | N2 |
| Parents get the therapist's `display_name` only, never staff user IDs (`therapist.user_id`, `*_by_user_id`) | **App** response shaping | N12 |
| The worker and auth pools are injected only into the worker / auth modules | **App** (dependency injection rule, code review) | M1 |
| Time off added over existing bookings | **App** warns, lists conflicts; DB allows | sick leave must be recordable |
| Date of birth not in the future | **App** | CHECK can't use `current_date` |
| Caregiver attendance rules | **Content only** | not a booking constraint |

### 3.10 Custom error codes

`LF001` full · `LF002` mode not allowed · `LF004` age · `LF005` booking window · `LF006` cancel window · `LF007` consent required · `LF009` therapist doesn't deliver type · `LF010` outside availability · `LF011` not enough clients to confirm · `LF012` capacity below seats · `LF013` class fields mismatch · `LF014` room not suitable · `LF015` wrong duration · `LF016` prerequisite missing · `LF017` override only by office · `LF018` may not set / change this field (parents, self-updates, sign-up) · `LF019` not eligible · `LF020` first session by clinic · `LF021` dyad needs two families · `LF022` guardian not linked · `LF023` booking mode / type not open · `LF024` appointment created without a participant · `LF900` audit append-only · `LF901` actor not set · `LF902` role mismatch. Plus `23P01` (overlap), `23505`, `23503`, `23514`, and `42501` (RLS `WITH CHECK` refused: mapped to 404 for parents, N1). Callable functions don't raise on "not allowed"; they return nothing (4.7).

---

## 4. Access control: logins, row-level security, grants, functions

### 4.1 Database logins (ADR 0003, amended; answer A1)

| Login | Used by | Rights | RLS |
|---|---|---|---|
| `postgres` | `infra/bootstrap.sql`, once (3.0) | superuser; password only in the owner's password manager, not in any app env | n/a |
| `lfh_owner` | dbmate `migrate` step during deploy, nothing else | owns the database, schemas `lfh` and `audit`, every table, view and function; DDL | owner, not subject to RLS (no `FORCE`); the SECURITY DEFINER functions rely on that |
| `lfh_app` | API request handlers, for a signed-in **active** user | table and column grants per 4.5 / 4.6, `EXECUTE` per 4.7. No DDL, no `TRUNCATE`, no DELETE on history tables, not owner, `NOBYPASSRLS` | **subject**; every transaction sets the actor (4.2); restrictive `require_actor` policy |
| `lfh_worker` | outbox worker, Brevo bounce webhook, nightly jobs (retention, class cut-off); own pool (2 connections) | read what notices need (appointment, participant, guardian and account contact columns, therapist name, booking type, settings, preferences), write the outbox, push subscriptions and email issues; `EXECUTE` `run_retention()` and `meeting_link_for_notification()` only. **No grant on `client`, `meeting_link`, `aac_screening_request` form answers, consent or eligibility** | **subject**; only policies `TO lfh_worker` (no actor; change log shows `system`) |
| `lfh_auth` | sign-in, sign-up, verification and reset codes, session lookup, password / email change, TOTP; own pool (2 connections) | `app_user` (read all columns; insert parent sign-ups; update credential columns), `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code`, `audit.auth_event` (insert, read for lockout), `notification` (INSERT of code kinds only). **No grant on `client`, `guardian`, links, invites, appointments, participants, consent, screening, meeting links** | **subject**; only policies `TO lfh_auth` |
| `lfh_backup` | nightly `pg_dump` | `SELECT` on everything in `lfh` and `audit`; `BYPASSRLS` | bypass (complete dumps) |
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
  RETURN v_db;
END $$;

CREATE FUNCTION lfh.is_office() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() IN ('coordinator', 'admin'), false)
$$;
```

`app.role` only ever holds `parent`, `therapist`, `coordinator` or `admin`. Policies call helpers as `(SELECT lfh.actor_role())` so they are evaluated once per statement (initPlan), not per row.

### 4.3 Helper predicates (SECURITY DEFINER, about the actor only)

All are `STABLE SECURITY DEFINER`, owned by `lfh_owner`, `SET search_path = pg_catalog, lfh, pg_temp`, `EXECUTE` granted to `lfh_app` only (policies run with the caller's rights). The actor always comes from `app.user_id`, **never from a parameter**. Each returns a boolean or the actor's own ID, so it can't reveal another family's data; an unknown ID gives `false`, the same as "not allowed".

```
lfh.actor_guardian_id()                     guardian.id of the actor (parent); NULL otherwise
lfh.actor_therapist_id()                    therapist.id of the actor; NULL otherwise
lfh.can_see_client(client_id)               office: true
                                            parent: confirmed link from the actor's guardian
                                            therapist: client has a participant row in one of the
                                              therapist's appointments, or an eligibility the therapist
                                              granted (caseload rule, C6 / N3)
lfh.is_own_pending_submission(client_id)    parent created it AND (no link yet OR a pending link from
                                              this parent): "sees what they submitted" (ADR 0002)
lfh.client_created_by_actor(client_id)      client.created_by_user_id = actor (S6)
lfh.can_see_appointment(appointment_id)     office: true; therapist: own; parent: a participant row in it
                                              for a client they can see
lfh.parent_may_join_appointment(appt_id)    parent only: the appointment was created by the actor, is not a
                                              class and is pending/confirmed; OR it is an open class
                                              (is_class, tentative/confirmed, now() < class_cutoff_at) (S3)
```

```sql
CREATE FUNCTION lfh.can_see_client(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(CASE lfh.actor_role()
    WHEN 'coordinator' THEN true
    WHEN 'admin'       THEN true
    WHEN 'parent' THEN EXISTS (
      SELECT 1 FROM lfh.guardian_client_link l
      JOIN lfh.guardian g ON g.id = l.guardian_id
      WHERE l.client_id = p_client_id AND l.status = 'confirmed' AND g.user_id = lfh.actor_id())
    WHEN 'therapist' THEN EXISTS (
      SELECT 1 FROM lfh.appointment_participant p
      JOIN lfh.appointment a ON a.id = p.appointment_id
      WHERE p.client_id = p_client_id AND a.therapist_id = lfh.actor_therapist_id())
      OR EXISTS (SELECT 1 FROM lfh.client_eligibility e
                 WHERE e.client_id = p_client_id AND e.granted_by_user_id = lfh.actor_id())
  END, false)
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

RLS is enabled on every `lfh` and `audit` table (ADR 0002 amended). `lfh_worker` and `lfh_auth` have no actor, so they get no `require_actor` policy; they see only what their own narrow `TO lfh_worker` / `TO lfh_auth` policies allow, on the few tables they have grants on. Reference tables (`booking_type`, `room`, `booking_type_room`, `therapist_booking_type`, `clinic_setting`, `telepractice_consent_text`, `clinic_closure`) get "any actor reads, office (admin for rules and settings) writes".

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
| `app_user` | S own (no `password_hash`); U `display_name` own | same | S all (no `password_hash`); I staff accounts (admin); U `role` (admin), `status` (admin; coordinator: parent accounts `active` ↔ `disabled`); never own `role`/`status` | S `id, email, role, status, display_name` | S all; I parent sign-up; U credential columns, `last_signin_at`, `status` pending → active |
| `user_session` | S/D own | S/D own | S/D own (others' sessions end through the S12 trigger) | none (expiry purge in `run_retention()`) | S/I/U/D |
| `auth_code`, `staff_mfa`, `mfa_recovery_code` | none | none | none (admin MFA reset via `admin_reset_mfa()`) | none | S/I/U/D |
| `idempotency_key` | own | own | own | none | none |
| `guardian` | S own row; I own row once (`user_id` = actor); U own `full_name`, `mobile_phone` | S guardians of visible clients (phone per C6) | S/I/U (`user_id` only NULL on insert; linking accounts only via `consume_invite()`) | S `id, user_id, full_name, contact_email` | none |
| `client` | S `can_see_client` or `is_own_pending_submission`; I (creator = self); U own pending submission | S `can_see_client` | S/I/U; no D (erasure function only) | none | none |
| `guardian_client_link` | S own; I `pending`, own guardian, **client the actor created** (S6); U own `pending` → `revoked` | S links of visible clients | S/I/U | none | none |
| `link_invite` | none (only `consume_invite()`) | none | S/I; U `voided_at` | none | none |
| `therapist` | S active rows | S all; U own `display_name`, `accepts_new_clients` | S/I/U | S `id, display_name` | none |
| `meeting_link` | **none** (only `join_link()`) | S/I/U/D own default and overrides on own appointments | S/I/U/D | none (only `meeting_link_for_notification()`) | none |
| `client_step_done` | S visible clients | S/I visible clients | S/I | none | none |
| `client_eligibility` | S visible clients | S/I visible clients; U revoke columns | S/I/U | none | none |
| `therapist_weekly_hours`, `therapist_time_off` | none (free slots via function) | S/I/U/D own | S/I/U/D | none | none |
| reference tables (4.4) | S | S | S; I/U/D office (admin only for `booking_type`, `clinic_setting`) | S `booking_type`, `clinic_setting`, `room` | none |
| `appointment` | S `can_see_appointment`; I `created_by_user_id` = actor (guard 3.6); U `can_see_appointment` (guard: single-client, slot / cancel only) | S/I/U own | S/I/U | S | none |
| `appointment_participant` | S `can_see_client`; I see example below (S3); U `can_see_client` (guard: cancel only) | S/I/U own appointments | S/I/U | S | none |
| `booking_override` | none | S own appointments | S | none | none |
| `aac_screening_request` | S/I visible client or own pending submission; U `status` → `withdrawn` | S visible clients or own screening appointment | S/I/U | S `id, guardian_id, client_id, status, screening_appointment_id` | none |
| `telepractice_consent` | S/I `can_see_client` and `guardian_id` = actor's guardian; U `withdrawn_at` own | S visible clients | S/I/U | none | none |
| `notification` | none | none | S (failed deliveries) | S/I/U (D via `run_retention()`) | I code kinds only (`auth_code_id` set) |
| `notification_preference` | S/I/U own | own | own | S | none |
| `push_subscription` | S/I/D own, `session_id_hash` = current session | own | own | S/U/D | none |
| `email_delivery_issue` | none | none | S | S/I/U/D | none |
| `privacy_request` | S/I own | none | S/I/U | none | none |
| `audit.change_log` | none | none | S | none | none |
| `audit.access_log` | I (actor = self) | I | I, S | none | none |
| `audit.auth_event` | I own `signout` / `session_revoked` | same | I, S | none | I, S |

**No DELETE grant to `lfh_app`** on `appointment`, `appointment_participant`, `telepractice_consent`, `client_eligibility`, `client_step_done`, `guardian_client_link`, `booking_override` (S2) nor on `client`, `guardian`, `app_user`. Those change through status columns; removal happens only in `run_retention()` / `anonymise_family()`.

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

CREATE POLICY participant_therapist ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING (EXISTS (SELECT 1 FROM lfh.appointment a
                 WHERE a.id = appointment_id
                   AND a.therapist_id = (SELECT lfh.actor_therapist_id())));
-- (+ matching INSERT and UPDATE policies with the same predicate in WITH CHECK)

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
              AND kind IN ('verify_email_code', 'reset_password_code', 'change_email_notice')
              AND recipient_user_id IS NOT NULL AND status = 'pending');
```

Linking a child the clinic already holds goes only through an invite (`consume_invite()`). UX note for the designer: the coordinator's link-confirmation screen shows the child's existing guardians before confirming (S6). Not found and not allowed look the same (zero rows or `42501` → 404), matching ADR 0002.

### 4.6 Column grants and self-update guards (M4)

Column privileges add to table privileges, so these three tables **never get a table-level UPDATE grant**; CI compares `information_schema.table_privileges` and `column_privileges` with this list.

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

-- guardian: user_id, created_by_user_id, anonymised_at have no UPDATE grant at all
GRANT SELECT ON lfh.guardian TO lfh_app;
GRANT INSERT (id, user_id, full_name, contact_email, mobile_phone, created_by_user_id) ON lfh.guardian TO lfh_app;
GRANT UPDATE (full_name, contact_email, mobile_phone) ON lfh.guardian TO lfh_app;
GRANT SELECT (id, user_id, full_name, contact_email) ON lfh.guardian TO lfh_worker;

-- therapist: user_id has no UPDATE grant
GRANT SELECT ON lfh.therapist TO lfh_app;
GRANT INSERT (id, user_id, display_name, accepts_new_clients, is_active) ON lfh.therapist TO lfh_app;  -- admin policy
GRANT UPDATE (display_name, accepts_new_clients, is_active)             ON lfh.therapist TO lfh_app;
GRANT SELECT (id, display_name) ON lfh.therapist TO lfh_worker;
```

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
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending_verification' AND NEW.status = 'active'
                AND NEW.email_verified_at IS NOT NULL) THEN
      RAISE EXCEPTION 'status change not allowed here' USING ERRCODE = 'LF018';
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
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       NEW.id <> lfh.actor_id()
       AND 'erased' NOT IN (OLD.status, NEW.status)
       AND (v_role = 'admin'
            OR (v_role = 'coordinator' AND OLD.role = 'parent' AND NEW.role = 'parent'
                AND OLD.status IN ('active', 'disabled') AND NEW.status IN ('active', 'disabled')))) THEN
    RAISE EXCEPTION 'status: not allowed' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
```

- `guardian_guard`: on `lfh_app` INSERT, a parent may insert only `user_id = actor`, `created_by_user_id = actor`, `contact_email` NULL, and only if they have no guardian row yet; an office user may insert only `user_id IS NULL` (an account is attached only by `consume_invite()`). Updates are limited by the column grant + "own row / office" policy; `contact_email` changes are office-only.
- `therapist_guard`: on `lfh_app` UPDATE, `is_active` changes need an office actor; a therapist on their own row may change `display_name` and `accepts_new_clients` only. INSERT is admin only (policy) and the target user must not be a parent.

Tests (synthetic users): parent `UPDATE app_user SET role = 'admin' WHERE id = <self>` → `LF018`; parent `UPDATE guardian SET user_id = ...` → permission denied (no column grant); therapist `UPDATE therapist SET user_id = ...` → permission denied; therapist sets own `is_active = false` → `LF018`; coordinator sets another coordinator's status → `LF018`; coordinator disables a parent → allowed, and that parent's sessions and push subscriptions are gone (S12).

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
| `lfh.can_see_client(id)`, `lfh.is_own_pending_submission(id)`, `lfh.client_created_by_actor(id)`, `lfh.can_see_appointment(id)`, `lfh.parent_may_join_appointment(id)` | definer | `lfh_app` | the function **is** the check, for `actor_id()` | false | STABLE |
| `lfh.free_slots(therapist, type, mode, from, to)` | definer | `lfh_app` | actor not NULL; therapist active and delivers the type; type active (and approved, for parents); `to − from` ≤ 31 days, `from` not before today (N8) | empty set | STABLE |
| `lfh.bookable_types(client_id)` | definer | `lfh_app` | `can_see_client(client_id)` first (M3b) | empty set | STABLE |
| `lfh.class_seats(appointment_id)` | definer | `lfh_app` | actor not NULL; appointment is a class (`is_class`) in `tentative`/`confirmed` (M3c) | empty set | STABLE |
| `lfh.join_link(appointment_id)` | definer | `lfh_app` | parent: confirmed seat of a visible client, appointment online + confirmed, inside the join window; therapist: own appointment; office: any | NULL, and the `denied` / `not_found` row is still written to `audit.access_log` (S10) | **VOLATILE** |
| `lfh.consume_invite(code_hmac bytea)` | definer | `lfh_app` | parent actor with active account; per-account and per-invite limits; email match (S7) | `invalid` / `locked` / `needs_staff`, never child data | VOLATILE |
| `lfh.delete_own_account()` | definer | `lfh_app` | parent actor; acts on `actor_id()` only (no parameter) | false | VOLATILE |
| `lfh.admin_reset_mfa(user_id)` | definer | `lfh_app` | admin; target is staff and not the actor | false | VOLATILE |
| `lfh.anonymise_family(guardian_id, privacy_request_id)` | definer | `lfh_app` | admin; the `privacy_request` is `erasure`, `in_progress`, `identity_checked_by_user_id` set, and its `guardian_id` equals the parameter (M3e) | false, nothing changed | VOLATILE |
| `lfh.run_retention()` | definer | **`lfh_worker` only** | `session_user = 'lfh_worker'` (answer A2) | returns without doing anything | VOLATILE |
| `lfh.meeting_link_for_notification(notification_id)` | definer | **`lfh_worker` only** | `session_user = 'lfh_worker'`; row is `email`, kind `booking_confirmed` or `reminder`, status `sending`; appointment online, confirmed, at the row's revision; `clinic_setting.email_includes_meeting_link` on (S10) | NULL | STABLE |
| **Internal, no grant to any login:** all trigger functions (`*_guard`, `*_sync`, `enqueue_*`, `kill_sessions_on_change`, `appointment_needs_participant`, `audit.log_change`, `audit.block_mutation`), `lfh.check_override` (draft 1's `require_override`, M3f), `lfh.slot_within_availability`, the rule predicates `lfh.rule_*` (4.9), `audit.column_policy`, `audit.redact` | definer or invoker as noted in section 3 | nobody | not callable from SQL by `lfh_app` (`permission denied`); trigger functions can't be called directly at all | n/a | |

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
      WHEN 'parent'      THEN EXISTS (SELECT 1 FROM lfh.appointment_participant p
                                      WHERE p.appointment_id = v_appt.id AND p.status = 'confirmed'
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
1. `actor_role() = 'parent'`, else `invalid`. If the actor already has a guardian row with links, return `needs_staff` (a coordinator merges).
2. Per account: 5 or more `invite_failed` events for this user in the last 24 h in `audit.auth_event` → write `invite_failed`, return `locked`.
3. Candidate: the live invite (not consumed, not voided, not expired) whose guardian's `contact_email` equals the actor's verified email; if there is none, the live invite with `code_hash = p_code_hmac` whose guardian has **no** `contact_email`.
4. No candidate, or hash mismatch → `failed_attempts + 1` on the email-matched candidate (if any; at 5 set `voided_at` and log `invite_voided`), log `invite_failed`, return `invalid` (or `locked`).
5. Match → `guardian.user_id = actor`, `contact_email = NULL`, invite consumed, log `invite_consumed`, return `linked`.
It always commits (no raise), so failed attempts are counted and logged. It returns nothing about the child or guardian.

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

Tests (synthetic): `meeting_link_for_notification()` and `run_retention()` called by `lfh_app` → permission denied; `join_link()` by a parent outside the window → NULL and one `denied` access-log row after commit; `bookable_types(<other family's child>)` → 0 rows; `class_seats(<single-client appointment>)` → 0 rows; `check_override(...)` called by `lfh_app` → permission denied; `anonymise_family()` by a coordinator → false, no rows changed.

### 4.8 Meeting links: one guarded read path per reader (S8, S10, answer A4)

- **Storage:** `lfh.meeting_link` (1.8), staff-only RLS, no parent policy, no worker or auth grant.
- **Therapist / office:** ordinary SELECT / INSERT / UPDATE / DELETE through RLS (own default and own appointments' overrides; office all). Settings page = `SELECT url FROM lfh.meeting_link WHERE therapist_id = lfh.actor_therapist_id()`.
- **Parent:** `lfh.join_link()` only (4.7), from `join_window_before` (default 15 min) before start until the end, every call logged.
- **Email (only if the owner picks ADR 0005 Option A):** the worker calls `lfh.meeting_link_for_notification(notification_id)` at send time. The link is never written to `payload` or any other column of the outbox.
- **Online Dyads:** both families get the same link (one Zoom meeting); the consent wording says so.
- **Change log:** host + 12-hex SHA-256 fingerprint only (S9).

### 4.9 One source of truth for booking rules (answer A6)

The API calls `lfh.bookable_types(client_id)` and `lfh.free_slots(...)` for what the UI offers and maps `LFxxx` SQLSTATEs to RFC 9457 codes; it does not re-implement the rules in TypeScript. Inside the database, the age, eligibility, prerequisite and booking-mode tests are small internal functions (`lfh.rule_age_ok(client_id, booking_type_id, session_date)`, `lfh.rule_eligible(...)`, `lfh.rule_prerequisite_done(...)`, `lfh.rule_parent_may_book(...)`) used by **both** `bookable_types()` and the participant rules trigger (3.4), so the list and the backstop can't drift. The triggers stay as the race-proof backstop.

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

**All periods below are placeholders for discussion: `NEEDS CLINIC APPROVAL` and `NEEDS COUNSEL REVIEW`.** The database engineer implements whatever is approved; nothing here is a legal opinion.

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
| `app_user` (parent) | while used; deletion on request (FR-22); inactive N years | anonymise |
| `app_user` (staff) | employment + N years | anonymise |
| `guardian`, `client`, `guardian_client_link` | **N years after the client's last appointment** (clinic/counsel set N from health-record and DPA duties) | anonymise |
| `client_step_done`, `client_eligibility` | same as the client record | kept with anonymised client |
| `appointment`, `appointment_participant`, `booking_override` | same as the client record | kept, pointing at anonymised rows (statistics) |
| `meeting_link` overrides | with the appointment; defaults while the therapist is active | cascade / hard delete |
| `telepractice_consent` | same as the appointments it covered (evidence) | kept with anonymised parties |
| `aac_screening_request` | completed: with the client record; declined/withdrawn: shorter (e.g. 1 year) | anonymise (every form answer cleared or set to a neutral value) / hard delete |
| Pending links / submissions never confirmed | e.g. 90 days | hard delete (no clinic relationship started) |
| Waitlisted seats on past classes | e.g. 30 days after the class | hard delete (never attended) |
| `audit.change_log` | at least as long as the records it describes | purge by date |
| `audit.access_log` | e.g. 2 to 5 years | purge by date |
| `audit.auth_event` | e.g. 1 year | purge by date |
| `privacy_request` | e.g. 5 years after completion | hard delete |
| Encrypted backups (restic, B2) | 14 daily, 8 weekly, 12 monthly (ADR 0003) | expire with snapshots; erased data lives there until then (privacy notice must say so) |

Retention runs nightly as `lfh.run_retention()` (answer A2): SECURITY DEFINER, owned by `lfh_owner`, `EXECUTE` granted to **`lfh_worker` only**, first statement `IF session_user <> 'lfh_worker' THEN RETURN`. The API's nightly job calls it on the worker pool; there is no cron container with owner credentials, and the DDL-capable password stays in the deploy-time `migrate` step. Periods are constants in the function, changed only by a reviewed migration. For audit tables it sets `set_config('audit.retention_purge', 'on', true)` and deletes by `occurred_at < cutoff`, the only DELETE the append-only trigger allows (3.8: owner rights + `lfh_worker` session + flag).

### 6.2 Three different requests

1. **Account deletion (FR-22, parent):** `lfh.delete_own_account()` (definer; acts only on `actor_id()`, parent only). Removes the **login**, not the clinic's records: `app_user` → `status = 'erased'`, email `erased+<id>@invalid`, `password_hash = NULL`, `display_name = 'Erased user'`; sessions, codes, push subscriptions, preferences, idempotency keys deleted (cascade); `guardian.user_id = NULL`. Future seats: the parent is asked to cancel first, or a coordinator handles them. A `privacy_request` row (`account_deletion`, `completed`) records it.
2. **Erasure of a family (privacy request, approved by the DPO):** `lfh.anonymise_family(p_guardian_id, p_privacy_request_id)`, one transaction. **Actor check first (M3e):** the actor is an admin, the request is `erasure`, `in_progress`, has `identity_checked_by_user_id`, and belongs to that guardian; otherwise it returns false and changes nothing.
   - If the family was never served (no participant rows, no consents), it **hard-deletes** the pending links, the clients only this guardian is linked to, the screening requests and the guardian (`outcome_code = 'deleted'`). FK `RESTRICT` makes this fail if any history exists, so history can't be removed by mistake.
   - Otherwise, for each client linked to this guardian **and to no other active guardian**: cancel future seats (single-client appointments → `cancellation_reason = 'client_erased'`; in a Dyad or class only this family's participant row is cancelled, the other family's booking stays), cancel pending notifications, then `given_name = 'Erased'`, `family_name = 'Client'`, `preferred_name = NULL`, `date_of_birth = NULL`, `anonymised_at = now()`; screening requests: `note`, `aac_tool_name` = NULL, `home_languages = '{und}'`, `communication_methods = '{other}'` (neutral values that satisfy the CHECKs).
   - Clients shared with another guardian: only this guardian's link is revoked (`guardian_request`); participant rows where this guardian was the seat's family are re-pointed to the remaining guardian (`NEEDS CLINIC APPROVAL`, custody cases).
   - The guardian: `full_name = 'Erased guardian'`, `contact_email = NULL`, `mobile_phone = NULL`, `anonymised_at = now()`; their account as in (1).
   - Past appointments, participants, eligibility, overrides and consents stay, pointing at anonymous rows.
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
| `user_session` | PK `(id_hash)`; `(user_id)`; `(absolute_expires_at)` | FK, "your sessions", purge |
| `auth_code` | UNIQUE `(user_id, purpose) WHERE consumed_at IS NULL`; `(user_id, created_at)`; `(expires_at)` | FK + live code, send-rate count, purge |
| `staff_mfa` | PK `(user_id)` | FK |
| `mfa_recovery_code` | `(user_id) WHERE used_at IS NULL` | FK, lookup |
| `idempotency_key` | PK `(user_id, key)`; `(expires_at)` | FK, purge |
| `guardian` | UNIQUE `(user_id)`; `(created_by_user_id)`; `(lower(full_name) text_pattern_ops)`; `(contact_email) WHERE contact_email IS NOT NULL` | FK, staff name search, invite email match (`consume_invite`) |
| `client` | `(created_by_user_id)`; `(family_name, given_name)` | FK, staff search |
| `guardian_client_link` | UNIQUE `(guardian_id, client_id) WHERE status <> 'revoked'`; `(client_id, status)`; `(requested_by_user_id)`, `(confirmed_by_user_id)`, `(revoked_by_user_id)`; `(created_at) WHERE status = 'pending'` | `can_see_client`, FKs, link queue |
| `link_invite` | UNIQUE `(guardian_id) WHERE consumed_at IS NULL AND voided_at IS NULL`; `(code_hash) WHERE consumed_at IS NULL AND voided_at IS NULL`; `(guardian_id)`; `(consumed_by_user_id)`, `(created_by_user_id)`; `(expires_at)` | FKs, live invite, code lookup, purge |
| `therapist` | UNIQUE `(user_id)` | FK, `actor_therapist_id()` |
| `meeting_link` | UNIQUE `(therapist_id)`; UNIQUE `(appointment_id)`; `(updated_by_user_id)` | FKs, `join_link()` lookups |
| `booking_type` | UNIQUE `(code)`; `(prerequisite_type_id)`; `(rules_approved_by_user_id)` | lookup, FKs |
| `therapist_booking_type` | PK `(therapist_id, booking_type_id)`; `(booking_type_id, therapist_id)` | "any therapist for type" |
| `booking_type_room` | PK `(booking_type_id, room_id)`; `(room_id)` | room check, FK |
| `clinic_setting` | `(current_consent_version)`, `(updated_by_user_id)` | FKs (one row) |
| `client_step_done` | UNIQUE `(client_id, booking_type_id)`; UNIQUE `(participant_id)`; `(booking_type_id)`; `(marked_by_user_id)` | prerequisite check, FKs |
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
| `booking_override` | UNIQUE `(participant_id, rule) WHERE participant_id IS NOT NULL`; UNIQUE `(appointment_id, rule) WHERE appointment_id IS NOT NULL`; `(approved_by_user_id)`; `(created_at)` | log once per rule (S11) + FKs, override report |
| `aac_screening_request` | `(client_id, status)`; UNIQUE `(screening_appointment_id)`; `(guardian_id)`, `(submitted_by_user_id)`, `(handled_by_user_id)`; `(created_at) WHERE status IN ('submitted','under_review')` | FKs, coordinator queue |
| `telepractice_consent_text` | PK `(version)`; `(approved_by_user_id)` | FK |
| `telepractice_consent` | UNIQUE `(client_id, booking_type_id, consent_version) WHERE withdrawn_at IS NULL`; `(guardian_id)`; `(booking_type_id)`; `(consent_version)`; `(recorded_by_user_id)` | consent check, FKs |
| `notification` | `(next_attempt_at) WHERE status = 'pending'`; `(locked_at) WHERE status = 'sending'`; `(created_at) WHERE status = 'failed'`; the 4 unique indexes in 3.7; `(recipient_user_id)`, `(recipient_guardian_id)`, `(participant_id)`, `(auth_code_id)`, `(link_id)`, `(screening_request_id)`; `(created_at)` | worker, reclaim, dashboard, idempotency + FKs, erasure, purge |
| `notification_preference` | PK `(user_id)` | FK |
| `push_subscription` | UNIQUE `(endpoint)`; `(user_id)`; `(session_id_hash)` | upsert, FKs |
| `email_delivery_issue` | PK `(email)` | webhook upsert, dashboard |
| `privacy_request` | `(guardian_id)`, `(requested_by_user_id)`, `(identity_checked_by_user_id)`; `(received_at) WHERE status <> 'completed'` | FKs, DPO queue |
| `audit.change_log` | `(table_name, row_id, occurred_at)`; `(actor_user_id, occurred_at)`; BRIN `(occurred_at)` | record history, actor history, purge |
| `audit.access_log` | `(client_id, occurred_at)`; `(actor_user_id, occurred_at)`; `(occurred_at) WHERE outcome <> 'allowed'`; BRIN `(occurred_at)` | "who viewed this child", denied review, purge |
| `audit.auth_event` | `(user_id, kind, occurred_at)`; BRIN `(occurred_at)` | lockout count, purge |

Expected size: ~300 families, ~400 appointments/month (ADR 0005). Every table stays under a few hundred thousand rows for years; the audit tables are the largest. Monthly partitioning of audit tables is a later option past a few million rows.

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
| FR-31 portal appointments per child | `appointment_participant` (own seat only), `appointment`, `therapist`, `room` via RLS |
| FR-32 Join session | `meeting_link` (default + override), `lfh.join_link()`, `clinic_setting.join_window_before`, `audit.access_log` |
| FR-33 availability, time off, Zoom link | `therapist_weekly_hours`, `therapist_time_off`, `meeting_link` (therapist RLS on own rows) |
| FR-34 therapist day/week view | `appointment (therapist_id, lower(slot))` index |
| FR-35 coordinator views | `appointment` (`pending`, `tentative`), `play_group_class`, `client_ready_for_dyad`, `guardian_client_link` (`pending`), `aac_screening_request`, `notification` (`failed`). Launch 1 forms are emailed, not stored (FR-35 aligned, N10) |
| FR-36 email always + push opt-in, no SMS | `notification` (`email`/`push`), `notification_preference`, `push_subscription` |
| FR-37 generic text | worker templates; `payload` holds no personal data; `clinic_setting.email_includes_meeting_link`, `lfh.meeting_link_for_notification()` |
| FR-38 push opt-in/off | `notification_preference`, `push_subscription` |
| FR-39 no duplicates on retry | `notification` unique indexes, `idempotency_key` |
| FR-40 audit of views and changes | `audit.change_log` (allow-list, Zoom URL fingerprint), `audit.access_log`, `lfh.join_link()` logging, `booking_override` |
| FR-41 sign-out clears device data | DB side: deleting `user_session` cascades `push_subscription` |

---

## 9. Changes vs. the ADRs, the agent file and the brief

"Review" = the architect's decision in `db/data-model-review.md`.

| Item | Before | This draft | Why | Review |
|---|---|---|---|---|
| Services vs booking types | 5 services (brief, agent file) | 7 booking types in `booking_type` (`booking-rules.md`), mapped to 5 public services | Initial Assessment, AAC Screening and AAC Intervention book differently | Accepted (Chief AI updates brief / agent wording) |
| Rule values | columns on `service` | editable data in `booking_type`; triggers read them, no hard-coded numbers | values change after SLP review | Accepted |
| Appointment ↔ client | single client per appointment (agent file "client") | `appointment_participant` 1..n, each with its own `guardian_id`; no `client_id` on `appointment` | Dyad (2 families), Play Group seats, per-family privacy | Accepted |
| Play Group | separate class + enrolment tables (agent file) | class = appointment of a class type; seat = participant (`pending`/`confirmed`/`waitlisted`); view `play_group_class` (security invoker) | one exclusion covers sessions and classes for therapist and room | Accepted |
| Appointment statuses | requested, confirmed, cancelled, completed, no_show (agent file) | appointment: `pending`, `tentative`, `confirmed`, `cancelled`, `completed`; attendance `attended`/`no_show` per participant | `pending` = coordinator approval (Q14); attendance differs per child in a Dyad/class | Accepted (`pending` default still C1) |
| AAC screening outcome | (first draft had proceed / not proceed) | no outcome stored; gate is "screening completed" | `booking-rules.md`: screening is not pass/fail | Accepted |
| Room | optional | required for every face-to-face appointment (CHECK); allowed rooms per type as data | coordinator request 7 | Accepted |
| Telepractice consent | per client | per client **and booking type**, at the current wording version | `booking-rules.md` section 6 | Accepted as built (C4 may drop a column) |
| Overrides | change log only | explicit `booking_override` rows, logged once, from an `override_rules` **column** on the row (draft 1: transaction setting) | coordinator request 6; S11 | Accepted, mechanism changed (S11, A7) |
| Outbox unique key | `(appointment_id, kind, channel)` (ADR 0005) | adds `appointment_revision`, `reminder_offset`, recipient, and `participant_id` (N6) | reschedules need new reminders; each family gets its own copy | Accepted; ADR 0005 section 8 amended (`participant_id` is a further detail of the same key) |
| Who enqueues notices | the API, in the booking transaction (ADR 0005) | DB triggers, in the same transaction; `lfh_auth` for code emails; `lfh_worker` for staff notices | parents must not insert outbox rows; a trigger can't forget a notice | **New in draft 2**, for the architect's re-check (still "same transaction", so ADR 0005 holds) |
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
| Code hashes | "stored hashed" (ADR 0002) | HMAC-SHA-256 with a server-side key | short codes can't be brute-forced from a stolen dump (N5) | Note accepted; **ADR 0003 secrets list needs the HMAC key** (see reply) |
| New tables | | `idempotency_key`, `email_delivery_issue`, `privacy_request`, `room`, `booking_type_room`, `clinic_setting`, `clinic_closure`, `client_step_done`, `client_eligibility`, `booking_override`, `meeting_link` | needed by stated requirements | Accepted; `reports` views deferred (N4) |
| DB roles / double booking / no SMS | agent file: app/migrator/readonly; WITHOUT OVERLAPS; SMS prefs | `lfh_*` logins; `EXCLUDE ... WHERE`; push only + email always; no SMS anywhere | corrections already decided | Accepted (ADR 0001, 0003, 0005) |

---

## 10. Migration plan outline (later; each file reviewed with `review-migration` before it runs)

0. **`infra/bootstrap.sql`** (once per environment, as `postgres`, reviewed): the five logins, database owned by `lfh_owner`, `BYPASSRLS` for `lfh_backup`, `btree_gist`, revoke `CONNECT`/`TEMP` on the database and `CREATE` on `public` from `PUBLIC`, `log_statement = 'ddl'` (3.0). Recovery plan: drop and recreate the empty database; nothing else depends on it yet.
1. `0001_schemas_types_privileges`: schemas `lfh`, `audit`; `lfh.timerange`; enums; `ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`; default `SELECT` for `lfh_backup`; schema `USAGE` (4.7). Must run before any function exists.
2. `0002_accounts_audit`: auth tables; actor helpers (`actor_id`, `actor_role`, `is_office`) with their grants; audit tables; `audit.block_mutation`, `audit.column_policy`, `audit.redact`, `audit.log_change`; `app_user_guard`; `kill_sessions_on_change` (definer).
3. `0003_people_links`: `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist`, `meeting_link`; guards and change-log triggers.
4. `0004_booking_types_availability`: `booking_type`, `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting`, eligibility tables, hours, time off, closures.
5. `0005_appointments`: `appointment`, `appointment_participant`, `booking_override`, consent tables, screening requests; exclusion constraints; rule predicates `lfh.rule_*`, `check_override`, rule and column-guard triggers, `appointment_needs_participant` (deferred), sync triggers; views `WITH (security_invoker = true)`.
6. `0006_notifications_privacy`: outbox and its unique indexes, enqueue triggers, preferences, push, email issues, privacy requests.
7. `0007_access`: table and column grants for `lfh_app`, `lfh_worker`, `lfh_auth`, `lfh_backup`; all policies; the callable functions of 4.7 (`free_slots`, `bookable_types`, `class_seats`, `join_link`, `consume_invite`, `delete_own_account`, `admin_reset_mfa`, `anonymise_family`, `run_retention`, `meeting_link_for_notification`), each created, revoked from `PUBLIC` and granted in the same transaction.
8. Seeds (local/staging only, separate from migrations): 7 booking types with the `booking-rules.md` suggestions (`rules_approved_at = NULL`), 2 rooms, 2 synthetic therapists ("Therapist A", "Therapist B") with `https://example.invalid/...` meeting links, synthetic families ("Guardian Test 01", "Client Test 01"); never real people.

Fail-closed order: every table is created with `ENABLE ROW LEVEL SECURITY` in its own migration, and no app login has a table grant before `0007`, so a half-applied set exposes nothing. All of 0001 to 0007 ship in one deploy before Launch 2 opens, so there is no live traffic between them. Down sections drop in reverse order; `0007`'s down revokes grants and drops policies and functions without touching data.

The first migrations create empty tables, so lock budget is not a concern. Later: `ALTER TYPE ... ADD VALUE` has no honest `down` (recovery note: leave the value unused); new CHECKs on live tables use `NOT VALID` then `VALIDATE`; new indexes on live tables use `CONCURRENTLY` with `-- migrate:up transaction:false`; every new column on an audited table is added to `audit.column_policy()` in the same migration (CI fails otherwise).

**CI checks** (run against a freshly migrated database): views without `security_invoker` (4.4); functions without a pinned `search_path` or executable by `PUBLIC` (4.7); `EXECUTE` grants vs the expected list; table/column grants vs 4.5 / 4.6 (no table-level UPDATE on `app_user`, `guardian`, `therapist`); every audited column classified exactly once (3.8).

**Tests** (plain SQL or pgTAP in CI; synthetic users and families only; each test sets `app.user_id`/`app.role` for a synthetic actor):
- Per role, visible rows on every table; parent A asks for parent B's child → 0 rows; in a synthetic Dyad each family sees exactly 1 participant row.
- Two parallel bookings of one slot → one `23P01`; two parallel seat requests for the last class seat → one `LF001`; AAC Intervention before a completed screening → `LF016`.
- Age override set by a coordinator → one `booking_override` row; a second coordinator confirms the seat later → no error, still one row (S11). A therapist sets `override_rules` → `LF017`.
- A parent sees 0 rows in `client_ready_for_dyad`, and in `play_group_class` only what RLS allows (M2).
- `bookable_types(<other family's child>)` → 0 rows; `join_link()` for a parent outside the window → NULL and a committed `denied` row; `check_override()` / `run_retention()` / `meeting_link_for_notification()` called by `lfh_app` → permission denied (M3).
- A parent tries `UPDATE app_user SET role = 'admin'` on self → `LF018`; a therapist tries to change `therapist.user_id` → permission denied (M4).
- The change-log row for an `aac_screening_request` insert holds no `communication_methods` value; a `meeting_link` change holds host + fingerprint, not the URL (M5, S9).
- A parent cancels a seat the coordinator booked for them → succeeds; `DELETE` on `appointment_participant` → permission denied (S2).
- A parent inserts a participant into another family's single-client appointment → `42501` (API: same 404 as not found) (S3).
- A parent-context transaction that inserts an appointment without a participant fails at commit with `LF024` (S4).
- A parent inserts an appointment with `status = 'confirmed'` while `parent_bookings_start_pending` → `LF018` (S5).
- A parent requests a link to a child they didn't add → `42501` (S6).
- Six wrong invite codes from one account → `locked`; an invite for a guardian with `contact_email` fails for an account with another email (S7).
- A coordinator disables a synthetic parent → that parent's `user_session` rows and push subscriptions are gone (S12).
- `lfh_auth` can't `SELECT` from `lfh.client`; `lfh_worker` can't `SELECT` from `lfh.client` or `lfh.meeting_link` (M1).

---

## 11. Open questions

Answered by the architect and removed: A1 to A7 (section 12), O1 (FR-35 aligned; Launch 1 enquiries are email-only, no `enquiry` table; N10).

### Clinic / SLP (`NEEDS CLINIC APPROVAL` / `NEEDS SLP APPROVAL`)
- **C1.** Default for parent bookings: `pending` (coordinator approves) or instant `confirmed`? (Q14; built as `clinic_setting.parent_bookings_start_pending`, default pending, now enforced in the DB.)
- **C2.** Number of rooms (Q19), and which rooms Play Group may use (S6).
- **C3.** Prerequisites per type (Q13): the draft seeds Initial Assessment as prerequisite for Parent Coaching, Speech Therapy, Play Group and Dyad. Does AAC Screening replace the Initial Assessment for a child (S5)?
- **C4.** Telepractice consent per client **per booking type** and wording version (as `booking-rules.md` section 6 suggests)? (Q23)
- **C5.** Who receives a seat's notices: only the seat's guardian (draft), or every confirmed guardian of that child?
- **C6.** Therapist caseload: which clients a therapist may see (draft: any past appointment or an eligibility they granted, **with no time limit**), and whether therapists see guardians' phone numbers. The architect suggests a limit such as "active eligibility, or an appointment in the last 12 months" (N3).
- **C7.** Dyad: may the two families see each other's child's first name (S3)? The draft shows neither. Weekly repeating pairs (S4): needed in Launch 2 (would add an `appointment_series` table)?
- **C8.** Buffer time between sessions: hard rule in the DB or a slot-finder preference?
- **C9.** Play Group waitlist: offered automatically or by the coordinator (draft: coordinator)? Cut-off default 48 h?
- **C10.** May a child ever hold two overlapping seats (e.g. Parent Coaching during Play Group)? The draft forbids it.
- **C11.** Start times aligned to the clock (:00/:30) or right after the previous session?
- **C12.** All retention periods in 6.1; custody handling when erasing a shared child.
- **C13.** Staff who are also parents of a client: separate accounts (recommended)?
- **C14.** Reminder offsets (24 h default; also 2 h?).
- **C15.** Initial Assessment "main concern" on the booking form (`booking-rules.md` section 2): store it? If so, as a fixed list (enum) and treated as sensitive. Not modelled yet.
- **C16.** Online session length same as face-to-face (S2)? Modelled as two columns either way.
- **C17.** May a coordinator disable a parent account (draft: yes, `active` ↔ `disabled`, never staff accounts), or only an admin?

### Owner
- **O7.** Zoom link in the email body (ADR 0005 Option A) or portal only (Option B, recommended)? The model supports both (`clinic_setting.email_includes_meeting_link`, `meeting_link_for_notification()`).

### Counsel (`NEEDS COUNSEL REVIEW`)
- **O2.** Is "column changed, value redacted" in the change log (now an allow-list, M5) enough for DPA accountability?
- **O3.** Age at which an adult AAC client manages their own account (`relationship = 'self'`).
- **O4.** Legal minimum retention for a treated child's records vs. erasure requests (`retained_legal_hold`).
- **O5.** After account deletion, may the clinic keep the guardian's phone number for the child's remaining record?
- **O6.** AAC request fields (`communication_methods`, home languages): confirm they are acceptable as minimal, non-diagnostic data, handled as sensitive (they are never logged with values).
- **O8.** For FR-40, is "who changed the Zoom link, when, host + fingerprint" enough evidence, without the full URL (S9)?

### For the architect's re-check (new in draft 2, not in the review)
- **R1.** Notices enqueued by DB triggers instead of API inserts (3.7). Still one transaction with the change, so ADR 0005 section 8 holds.
- **R2.** Credential changes of a signed-in user (password, email, TOTP enrolment) run on the `lfh_auth` pool, so `lfh_app` never reads `password_hash`. ADR 0001 section 4.4 says `lfh_auth` is for work "before a user is known"; one sentence may need widening.
- **R3.** Staff accounts are created `pending_verification` with no password; the person sets one with a reset code.
- **R4.** `consume_invite()` returns `needs_staff` when the account already has a guardian row with links (a coordinator merges), instead of merging records automatically.
- **R5.** `lfh_worker` reads `guardian.full_name` and `app_user.display_name` (greeting) but no client names. If templates need the child's first name, that is one more column grant and a designer/clinic decision.

---

## 12. Review responses

One line per finding in `db/data-model-review.md`.

### Must fix
| # | Response |
|---|---|
| M1 | **Applied.** Logins `lfh_worker` and `lfh_auth` with their own grants and `TO` policies (4.1, 4.5); the pseudo-role branch is gone and `actor_role()` returns NULL for any login but `lfh_app` (4.2); `lfh_auth` has no grant on child, family or appointment tables; the change log records `system` / `auth` from `session_user` (1.11, 3.8). |
| M2 | **Applied.** Both `lfh` views are `WITH (security_invoker = true)`; CI query fails on any view (or materialized view) without it; parent test on `client_ready_for_dyad` (4.4, 10). No `reports` views in Launch 2 (N4). |
| M3 | **Applied.** Function catalogue with actor check, deny result and grantee for every function (4.7); (a) `meeting_link_for_staff()` removed, RLS on `meeting_link` instead; (b) `bookable_types()` starts with `can_see_client`; (c) `class_seats()` only for open class appointments; (d) `appointment_has_participants()` removed (S4); (e) `anonymise_family()` admin + `in_progress` request with identity check, `run_retention()` `lfh_worker` only; (f) `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` in 0001, grants one by one, `check_override()` (was `require_override()`) and all trigger functions have no grant. |
| M4 | **Applied.** Column grants and `app_user_guard`, `guardian_guard`, `therapist_guard` (4.6). One detail beyond the finding: a coordinator may switch **parent** accounts between `active` and `disabled` (the S12 test needs it); role changes and staff status stay admin-only and nobody changes their own role or status (C17 asks the clinic). |
| M5 | **Applied.** Allow-list per table in `audit.column_policy()`, everything else `"[redacted]"`, unclassified columns redacted by default, CI check that every audited column is classified exactly once (1.11, 3.8). `display_name`, AAC form answers and `device_label` (not audited) are never logged with values. |

### Should fix
| # | Response |
|---|---|
| S1 | **Applied.** `SET search_path = pg_catalog, lfh, pg_temp` on every function, including `actor_id()`, `is_office()`, `audit.block_mutation()`, `audit.log_change()`; CI check; bootstrap revokes `TEMP` on the database and `CREATE` on `public` from `PUBLIC` (3.0, 4.7). |
| S2 | **Applied.** Participant policies split into SELECT / INSERT / UPDATE; ownership pinned on INSERT only; UPDATE checks `can_see_client` and the column guard decides; no DELETE grant on the listed history tables (4.5, 3.6). |
| S3 | **Applied.** Parent participant INSERT requires `parent_may_join_appointment()` (own new non-class appointment, or open class before cut-off) (4.3, 4.5). |
| S4 | **Applied.** API gets the ID first and inserts without `RETURNING`; orphan read clause and helper dropped; deferred constraint trigger `LF024` for appointments created by a parent (3.6). |
| S5 | **Applied.** Column guard covers parent INSERT: no class columns, no overrides, `created_by` = actor, `pending` when `parent_bookings_start_pending` or the type is not `parent_self_book`. `meeting_url_override` no longer exists (S8) (3.6). |
| S6 | **Applied.** Parent link INSERT only for `client_created_by_actor()`; existing children only via invite; UX note for the coordinator screen (4.5). |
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

**Disagreements with the architect:** none. Two small additions beyond the findings are flagged for the re-check: the coordinator's right to disable parent accounts (M4 line, C17) and the trigger-based enqueueing (R1).
