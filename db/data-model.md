# Data model: Launch 2 (draft 1)

- **Status:** Draft for review. Not a migration. Nothing here has run against a database.
- **Date:** 2026-12-02
- **Author:** Database Engineer (AI-assisted)
- **Reviewers:** System Architect, then project owner. Clinic owner / licensed SLP for every value marked `NEEDS CLINIC APPROVAL` / `NEEDS SLP APPROVAL`.
- **Inputs:** ADR 0001 (stack, PG 18, `uuidv7()`, `EXCLUDE ... WHERE`, `set_config`), ADR 0002 (sign-in, sessions, RLS), ADR 0003 (roles `lfh_*`, dbmate), ADR 0005 (email outbox, no SMS), ADR 0006 (push subscriptions), PRD FR-19 to FR-41, `clinical/booking-rules.md` (DRAFT, all values `NEEDS SLP APPROVAL`).
- **Engine:** PostgreSQL 18. Syntax checked against the PG 18 manual on 2026-12-02 (CREATE TABLE `EXCLUDE ... WHERE (predicate)` and `WITHOUT OVERLAPS`, the btree_gist type list (includes `uuid` and enums), `uuidv7()`, multirange functions, `generate_series(timestamptz, timestamptz, interval [, timezone])`, CREATE POLICY, FORCE ROW LEVEL SECURITY).

**Channels:** email (always) and Web Push (opt-in). There is no SMS channel anywhere in this model. Phone numbers stored for guardians are for the clinic to **call**, never to send messages.

**Rule values are data.** Ages, lengths, group sizes, who may book, prerequisites and time windows are rows in `booking_type`, editable by an admin. Triggers read them; no number from `booking-rules.md` is hard-coded in a constraint.

---

## 0. Conventions

| Topic | Rule |
|---|---|
| Schemas | `lfh` = application data. `audit` = change log, access log, auth events (append-only). `reports` = aggregate views for `lfh_readonly`. Nothing in `public`. |
| Keys | `id uuid PRIMARY KEY DEFAULT uuidv7()` on every entity table. Audit tables use `bigint GENERATED ALWAYS AS IDENTITY` (internal only, never exposed). |
| Time | Every instant is `timestamptz`. Every booked period is a `tstzrange` with `[)` bounds. Clinic time zone `Asia/Manila` (UTC+8, no DST) is applied only when converting **local wall-clock** values (weekly hours) to instants, and when working out a client's age on the session date. |
| Local times | Therapist weekly hours are `time` (local wall clock) + ISO weekday. They are the only non-instant time values. |
| Status | PostgreSQL enums in schema `lfh` (list in 1.12). Adding a value is `ALTER TYPE ... ADD VALUE` (safe, not reversible: see section 10). |
| Text | `text`, no `varchar(n)`. Length limits are CHECKs where an external limit exists. |
| Emails | Stored lowercased; `CHECK (email = lower(email))`, unique index on `email`. No `citext` extension needed. |
| Deletes | Live tables are not soft-deleted. People are **anonymised** in place (section 6) so history keeps its foreign keys; operational rows (sessions, codes, subscriptions, outbox) are hard-deleted. |
| ON DELETE | Every FK states it. Default `RESTRICT`. `CASCADE` only for rows that have no meaning without their parent (sessions, codes, subscriptions, outbox rows). |
| Common columns | `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()` (maintained by a `BEFORE UPDATE` trigger) on mutable tables. Not repeated in every table below. |
| Actor context | Each API transaction starts with `select set_config('app.user_id', $1, true), set_config('app.role', $2, true), set_config('app.request_id', $3, true)` (ADR 0001). Staff rule overrides add `set_config('app.override_rules', 'age,prerequisite', true)` (section 3.5). |
| Error codes | Business-rule triggers raise custom SQLSTATEs `LF0xx` so the API can map them to RFC 9457 `code`s (list in 3.10). Exclusion violations are the standard `23P01`. |

---

## 1. Tables by area

35 tables + 1 convenience view in `lfh` + 3 aggregate views in `reports`. Type shorthand: `uuid7` = `uuid NOT NULL DEFAULT uuidv7()`; "null" column = NULL allowed, with the meaning stated.

### 1.1 Accounts and auth (ADR 0002)

#### `lfh.app_user`: one sign-in identity (parent, therapist, coordinator, admin)
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| email | text | | lowercased; UNIQUE; CHECK `email = lower(email) AND position('@' in email) > 1` |
| role | `user_role` | | `parent`, `therapist`, `coordinator`, `admin`. The access level. Being on the calendar is the separate `therapist` row, so an admin who also treats clients has `role = admin` + a `therapist` row |
| status | `user_status` | | `pending_verification`, `active`, `disabled`, `erased` |
| display_name | text | | CHECK length 1..120 |
| password_hash | text | null | Argon2id string. NULL only when `status = 'erased'` (CHECK) |
| password_changed_at | timestamptz | | |
| email_verified_at | timestamptz | null | NULL = not verified. CHECK `status <> 'active' OR email_verified_at IS NOT NULL` |
| last_signin_at | timestamptz | null | |
| erased_at | timestamptz | null | CHECK `(status = 'erased') = (erased_at IS NOT NULL)` |

Why: one table for everyone who signs in keeps sessions, codes, push and audit uniform.
Triggers: (a) `AFTER UPDATE OF role, status, password_hash` deletes the user's sessions (ADR 0002). (b) Deferred constraint trigger: a change may not leave fewer than 2 active admins once 2 exist (ADR 0002).

#### `lfh.user_session`: server-side sessions
| Column | Type | Null | Notes |
|---|---|---|---|
| id_hash | bytea | | PK. SHA-256 of the cookie value; CHECK `octet_length(id_hash) = 32` |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| last_seen_at | timestamptz | | |
| idle_expires_at | timestamptz | | parents +30 d, staff +12 h (tunable in app) |
| absolute_expires_at | timestamptz | | parents +90 d, staff +7 d; CHECK `absolute_expires_at > created_at` |
| mfa_verified_at | timestamptz | null | NULL = second factor not done in this session (staff sessions unusable until set; app rule) |
| device_label | text | null | user-visible in "your sessions" |

Why: opaque cookie, instant revocation by deleting the row. The role is **not** copied here; it is read from `app_user` on each request.

#### `lfh.auth_code`: email verification / password reset / email change codes
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| purpose | `auth_code_purpose` | | `verify_email`, `reset_password`, `change_email` |
| code_hash | text | | hash of the 6 digits; never the code |
| new_email | text | null | CHECK `(purpose = 'change_email') = (new_email IS NOT NULL)` |
| expires_at | timestamptz | | created + 15 min |
| attempts | smallint | | DEFAULT 0, CHECK `attempts BETWEEN 0 AND 5` |
| consumed_at | timestamptz | null | NULL = unused |

Partial unique `(user_id, purpose) WHERE consumed_at IS NULL` (a new code first consumes the old one). Send limit (5/hour) is a count on `created_at`.

#### `lfh.staff_mfa`: TOTP enrolment
| Column | Type | Null | Notes |
|---|---|---|---|
| user_id | uuid | | PK, FK `app_user` ON DELETE CASCADE |
| totp_secret_enc | bytea | | encrypted by the API (key in server env); the DB never sees the plain secret |
| enrolled_at | timestamptz | | |
| last_used_step | bigint | null | last accepted TOTP time-step, blocks replay |

#### `lfh.mfa_recovery_code`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE CASCADE |
| code_hash | text | | |
| used_at | timestamptz | null | NULL = unused |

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
| code_hash | text | | single-use code, hashed |
| expires_at | timestamptz | | |
| consumed_at | timestamptz | null | |
| consumed_by_user_id | uuid | null | FK `app_user`; CHECK both NULL or both set |
| created_by_user_id | uuid | | FK `app_user` |

Partial unique `(guardian_id) WHERE consumed_at IS NULL`. Consuming sets `guardian.user_id` and clears `contact_email` in the same transaction.

#### `lfh.therapist`: a staff user who appears on the calendar
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| user_id | uuid | | FK `app_user` ON DELETE RESTRICT, UNIQUE. Trigger: user role must not be `parent` |
| display_name | text | | shown to parents in the portal |
| default_meeting_url | text | null | therapist's own Zoom link. NULL = no online sessions until set. CHECK `~ '^https://[^\s]+$'`, length <= 500. **Not SELECT-able by `lfh_app` directly** (4.6) |
| accepts_new_clients | boolean | | DEFAULT true |
| is_active | boolean | | DEFAULT true |

Public profile data (title, photo, PRC number) stays in the repo for the static site (ADR 0001).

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
**"Ready for dyad"** is an active eligibility row for the `social_dyad` booking type (`requires_eligibility = true`). It is not a separate boolean on `client`, so it has the same who/when/revoke history as every other eligibility. A view `lfh.client_ready_for_dyad` lists them for the coordinator's pairing screen.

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
| id | uuid7 | | PK |
| booking_type_id | uuid | | FK `booking_type` ON DELETE RESTRICT |
| therapist_id | uuid | | FK `therapist` ON DELETE RESTRICT |
| mode | `session_mode` | | `online`, `face_to_face` |
| room_id | uuid | null | FK `room` ON DELETE RESTRICT. CHECK `(mode = 'face_to_face') = (room_id IS NOT NULL)`: every face-to-face appointment has a room, online never has one |
| slot | tstzrange | | CHECK `NOT isempty(slot) AND lower_inc(slot) AND NOT upper_inc(slot) AND NOT lower_inf(slot) AND NOT upper_inf(slot) AND upper(slot) - lower(slot) <= interval '4 hours'` |
| status | `appointment_status` | | `pending` (waiting for coordinator approval), `tentative` (class not yet go), `confirmed`, `cancelled`, `completed`. Attendance (`attended` / `no_show`) is per participant |
| revision | integer | | DEFAULT 1; +1 on every change of `slot`, `mode`, `therapist_id`, `room_id` (trigger). Part of the outbox key |
| meeting_url_override | text | null | NULL = therapist default. CHECK `mode = 'online' OR meeting_url_override IS NULL`; https CHECK. Not directly SELECT-able (4.6) |
| class_capacity | smallint | null | classes only; copied from `booking_type.max_clients`, editable per class |
| class_min_to_run | smallint | null | classes only; copied from `booking_type.min_clients` |
| class_cutoff_at | timestamptz | null | go/no-go time (default `lower(slot) − class_cutoff_before`). CHECK `(class_capacity IS NULL) = (class_min_to_run IS NULL) AND (class_capacity IS NULL) = (class_cutoff_at IS NULL)`, `class_min_to_run <= class_capacity`, `class_cutoff_at < lower(slot)` |
| created_by_user_id | uuid | | FK `app_user` |
| confirmed_by_user_id | uuid | null | FK `app_user` |
| confirmed_at | timestamptz | null | |
| cancelled_by_user_id | uuid | null | FK `app_user` |
| cancelled_at | timestamptz | null | |
| cancellation_reason | `cancellation_reason` | null | `parent_request`, `clinic_declined`, `therapist_unavailable`, `class_below_minimum`, `client_erased`, `other`. CHECK `(status = 'cancelled') = (cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL)` |

Trigger rules (3.3): mode allowed for the type, `tentative` and class columns only for class types, therapist delivers the type, room allowed for the type, duration matches the type and mode, parent booking window and working hours, confirmation needs enough participants.
Reschedule = update `slot` in place (revision +1; the change log keeps the old value). Decline = `cancelled` with `clinic_declined`.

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
| rule_override_reason | `rule_override_reason` | null | `clinical_exception`, `existing_arrangement`, `clinic_decision`. Required whenever a staff override is used (3.5) |
| waitlisted_at | timestamptz | null | orders the waitlist; CHECK `status <> 'waitlisted' OR waitlisted_at IS NOT NULL` |
| cancelled_at | timestamptz | null | CHECK `(status = 'cancelled') = (cancelled_at IS NOT NULL)` |

Constraints: partial unique `(appointment_id, client_id) WHERE status <> 'cancelled'`; per-client overlap exclusion; capacity trigger; rules trigger (eligibility, prerequisite, age, consent, distinct families, link check, who may book).
Sync triggers: appointment `slot` change updates participants' `slot`; appointment `cancelled` cancels its participants; participant set to `attended` inserts `client_step_done`. For a Dyad, one family cancelling does **not** cancel the appointment (the therapist decides, `booking-rules.md` section 3); for single-client types, cancelling the only participant cancels the appointment.

#### `lfh.booking_override`: log of every rule a staff member bypassed
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid7 | | PK |
| participant_id | uuid | null | FK `appointment_participant` ON DELETE RESTRICT |
| appointment_id | uuid | null | FK `appointment` ON DELETE RESTRICT (for class-level overrides). CHECK `num_nonnulls(participant_id, appointment_id) = 1` |
| rule | `override_rule` | | `age`, `prerequisite`, `eligibility`, `booking_window`, `availability`, `duration`, `first_booking_by_coordinator`, `class_min_to_run` |
| reason | `rule_override_reason` | | |
| approved_by_user_id | uuid | | FK `app_user` (coordinator/admin) |
| created_at | timestamptz | | |

Written **only by the rules triggers** (section 3.5), never by the app directly. Why: "coordinator overrides (age, booking on behalf) logged" as explicit, queryable rows, on top of the change log.

#### `lfh.play_group_class` (view)
Class appointments with `seats_taken` (participants `pending` + `confirmed`), `seats_confirmed`, `seats_left`, `waitlist_count`, `below_minimum` (`seats_confirmed < class_min_to_run`), `cutoff_passed` (`now() >= class_cutoff_at`), and `needs_decision` (`below_minimum AND cutoff_passed AND status = 'tentative'`). The coordinator dashboard reads it; a job enqueues a `class_below_minimum` staff notice when `needs_decision` becomes true. Parents get numbers only through `lfh.class_seats()` (4.7), because RLS hides other families' seats.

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

No diagnoses, history or reports (they belong to the clinical intake, out of scope). `NEEDS COUNSEL REVIEW`: `communication_methods` describes how a person communicates; treat the whole row as sensitive personal information.

### 1.8 Teleconsult and consent

Meeting links: `therapist.default_meeting_url` and `appointment.meeting_url_override`; the link a parent gets is `coalesce(override, default)`, returned only by `lfh.join_link()` (4.6).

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
| withdrawn_at | timestamptz | null | NULL = in force |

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
| reminder_offset | interval | null | CHECK `(kind = 'reminder') = (reminder_offset IS NOT NULL)` |
| auth_code_id | uuid | null | FK `auth_code` ON DELETE SET NULL |
| link_id | uuid | null | FK `guardian_client_link` ON DELETE CASCADE |
| screening_request_id | uuid | null | FK `aac_screening_request` ON DELETE CASCADE |
| payload | jsonb | null | **only** values that can't be read back at send time (the plain 6-digit code). NULL once sent, failed or expired. No health data, names or Zoom links |
| not_before | timestamptz | | DEFAULT now(); reminders = start − offset |
| status | `notification_status` | | `pending`, `sending`, `sent`, `failed`, `cancelled` |
| attempts | smallint | | DEFAULT 0 |
| next_attempt_at | timestamptz | | backoff 1, 5, 15, 60 min, then hourly to 24 h |
| locked_at | timestamptz | null | set while `sending`; stale (> 10 min) is reclaimed |
| last_error_code | text | null | provider code only (`smtp_550`, `push_410`) |
| provider_message_id | text | null | Brevo message id |
| sent_at | timestamptz | null | CHECK `(status = 'sent') = (sent_at IS NOT NULL)` |

CHECKs: `num_nonnulls(recipient_user_id, recipient_guardian_id) = 1`; `num_nonnulls(appointment_id, auth_code_id, link_id, screening_request_id) <= 1`; code kinds only on `email`; `status <> 'sent' OR payload IS NULL`. Unique keys: 3.7. Text is rendered by the worker from current data; email subject/preview and push text stay generic (FR-37). For a Dyad or class, each family's notices mention only their own child.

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
| outcome_code | text | null | e.g. `anonymised`, `retained_legal_hold` (`NEEDS COUNSEL REVIEW`) |
| completed_at | timestamptz | null | |

### 1.11 Audit and access logs (schema `audit`, append-only)

No foreign keys on audit tables, on purpose: rows must survive anonymisation, and the access log must accept IDs from denied probes. People appear only as UUIDs.

#### `audit.change_log`: written only by AFTER triggers
| Column | Type | Null | Notes |
|---|---|---|---|
| id | bigint | | PK, identity |
| occurred_at | timestamptz | | DEFAULT now() |
| txid | xid8 | | DEFAULT `pg_current_xact_id()` |
| actor_user_id | uuid | null | from `app.user_id`; NULL only for `system` jobs and migrations |
| actor_role | text | null | `lfh.actor_role()` |
| db_user | text | | `session_user` |
| request_id | text | null | `app.request_id` |
| table_name | text | | |
| row_id | uuid | null | the row's `id` (NULL for composite-key tables; key then in the JSON) |
| operation | text | | CHECK `IN ('INSERT','UPDATE','DELETE')` |
| old_row | jsonb | null | identifiers redacted (below) |
| new_row | jsonb | null | |
| changed_columns | text[] | null | |

Tables with the trigger: `app_user`, `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist`, `therapist_booking_type`, `booking_type`, `booking_type_room`, `room`, `clinic_setting`, `client_eligibility`, `client_step_done`, `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure`, `appointment`, `appointment_participant`, `booking_override`, `aac_screening_request`, `telepractice_consent_text`, `telepractice_consent`, `staff_mfa`, `privacy_request`. Not on high-churn operational tables (`user_session`, `notification`, `push_subscription`, `idempotency_key`).

Redaction: secrets never logged (`password_hash`, `totp_secret_enc`, `code_hash`); direct identifiers (`email`, `contact_email`, `mobile_phone`, `full_name`, `given_name`, `family_name`, `preferred_name`, `date_of_birth`, `note`, `aac_tool_name`) stored as `"[redacted]"`, the column still listed in `changed_columns`. Reason: erasure never needs to rewrite an append-only log. Meeting URLs logged in full (FR-40). `NEEDS COUNSEL REVIEW`.

#### `audit.access_log`: one row per view of a child's record, written by the API in the same transaction
`id bigint` identity, `occurred_at`, `actor_user_id uuid null`, `actor_role text null`, `request_id text null`, `action audit.access_action` (`view`, `list`, `join_link`, `export`), `resource audit.access_resource` (`client`, `appointment`, `guardian_link`, `consent`, `screening`, `eligibility`, `meeting_url`), `client_id uuid null`, `appointment_id uuid null`, `outcome audit.access_outcome` (`allowed`, `denied`, `not_found`). For denied/not-found the API still commits (a 404 is not a DB error), so the row is kept.

#### `audit.auth_event`: sign-in and account security events
`id bigint` identity, `occurred_at`, `user_id uuid null` (NULL when the email matched no account; no email stored then), `kind audit.auth_event_kind` (`signin_ok`, `signin_failed`, `lockout_started`, `signout`, `session_revoked`, `code_sent`, `code_failed`, `email_verified`, `password_reset`, `password_changed`, `email_changed`, `mfa_enrolled`, `mfa_failed`, `mfa_reset_by_admin`, `recovery_code_used`, `role_changed`), `actor_user_id uuid null`, `request_id text null`. The per-account lockout (5 failures in 15 min) is a count here. No IP addresses (Caddy keeps them 14 days, ADR 0003).

### 1.12 Enum list

```
lfh.user_role              parent | therapist | coordinator | admin
lfh.user_status            pending_verification | active | disabled | erased
lfh.auth_code_purpose      verify_email | reset_password | change_email
lfh.client_status          active | inactive
lfh.guardian_relationship  mother | father | grandparent | legal_guardian | other_relative | self | other
lfh.link_status            pending | confirmed | revoked
lfh.link_revoke_reason     custody_change | entered_in_error | guardian_request | other
lfh.booking_mode           parent_self_book | parent_request | coordinator_only
lfh.step_source            attended_appointment | marked_by_staff
lfh.eligibility_basis      after_initial_assessment | after_aac_screening | existing_client | clinical_decision
lfh.time_off_kind          leave | training | holiday | other
lfh.session_mode           online | face_to_face
lfh.appointment_status     pending | tentative | confirmed | cancelled | completed
lfh.participant_status     pending | confirmed | waitlisted | cancelled | attended | no_show
lfh.cancellation_reason    parent_request | clinic_declined | therapist_unavailable | class_below_minimum | client_erased | other
lfh.rule_override_reason   clinical_exception | existing_arrangement | clinic_decision
lfh.override_rule          age | prerequisite | eligibility | booking_window | availability | duration |
                           first_booking_by_coordinator | class_min_to_run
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
audit.auth_event_kind      (list in 1.11)
```

### 1.13 Table count

| Area | Tables |
|---|---|
| Accounts and auth | `app_user`, `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code`, `idempotency_key` (6) |
| People and links | `guardian`, `client`, `guardian_client_link`, `link_invite`, `therapist` (5) |
| Booking types and rules | `booking_type`, `therapist_booking_type`, `room`, `booking_type_room`, `clinic_setting` (5) |
| Eligibility | `client_step_done`, `client_eligibility` (2) |
| Availability | `therapist_weekly_hours`, `therapist_time_off`, `clinic_closure` (3) |
| Appointments and Play Group | `appointment`, `appointment_participant`, `booking_override` (3) + views `play_group_class`, `client_ready_for_dyad` |
| AAC screening | `aac_screening_request` (1) |
| Teleconsult and consent | `telepractice_consent_text`, `telepractice_consent` (2) |
| Notifications and push | `notification`, `notification_preference`, `push_subscription`, `email_delivery_issue` (4) |
| Privacy | `privacy_request` (1) |
| Audit | `audit.change_log`, `audit.access_log`, `audit.auth_event` (3) |
| **Total** | **35 tables**, 2 views in `lfh`, 3 aggregate views in `reports` |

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

### 3.0 Extensions and helper types

```sql
-- btree_gist: GiST equality for uuid and enum columns (PG 18 manual, F.8).
-- Trusted extension; if lfh_owner lacks CREATE on the database, the postgres
-- superuser creates it in the bootstrap script (open question A3).
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE lfh.timerange AS RANGE (subtype = time);   -- local wall-clock ranges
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
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh AS $$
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
- **Why SECURITY DEFINER:** statements inside a trigger run under the caller's RLS. Under a parent's RLS the count would see only that family's seats and overfill the class. Every integrity trigger that reads other rows is `SECURITY DEFINER` (owned by `lfh_owner`) with a fixed `search_path`.

**Minimums** are checked on **status transitions**, not as a standing constraint, because a class legitimately sits below minimum until its cut-off, and a confirmed Dyad may lose one family:

```sql
-- BEFORE UPDATE OF status ON appointment, when NEW.status = 'confirmed' AND OLD.status <> 'confirmed':
SELECT count(*) INTO v_ready FROM lfh.appointment_participant
WHERE appointment_id = NEW.id
  AND status IN ('confirmed', 'pending');   -- for classes: only 'confirmed'
IF v_ready < coalesce(NEW.class_min_to_run, v_bt.min_clients) THEN
  -- classes: allowed with override 'class_min_to_run' (coordinator runs it anyway, 3.5)
  -- dyad: never; a Dyad is confirmed only with 2 clients
  RAISE EXCEPTION 'not enough clients to confirm' USING ERRCODE = 'LF011';
END IF;
```

Also on `appointment`: `class_capacity` can't be set below current seat count (`LF012`).
Distinct families (Dyad) is in the participant rules trigger (3.4).

### 3.3 Appointment rules: mode, room, therapist, duration, parent window (DB-enforced, trigger)

```sql
CREATE FUNCTION lfh.appointment_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh AS $$
DECLARE
  v_bt lfh.booking_type;
  v_expected_min smallint;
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

  v_expected_min := CASE NEW.mode WHEN 'online' THEN v_bt.duration_online_min
                                  ELSE v_bt.duration_face_to_face_min END;
  IF upper(NEW.slot) - lower(NEW.slot) <> make_interval(mins => v_expected_min) THEN
    PERFORM lfh.require_override('duration', NULL, NEW.id);   -- raises LF015 unless overridden (3.5)
  END IF;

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
```

Implementation note: `booking_override.appointment_id` is a foreign key, so the duration check (the one appointment-level check that can log an override) must run in a separate **AFTER INSERT OR UPDATE OF slot, mode** trigger, where the appointment row already exists. The sketch shows it inline for readability. The same applies to `class_min_to_run`, which only runs on UPDATE, so the row exists.

The trigger fires only on insert and on changes to these columns, so editing a `booking_type` value later (e.g. a new session length) never invalidates past appointments.
Staff booking outside working hours or the parent window is not blocked (phone bookings), but the app shows a warning; staff never bypass the exclusion constraints.
`lfh.slot_within_availability()` is the `working − blocked` part of section 5 with `slot <@ mr`, excluding the appointment being rescheduled.

### 3.4 Participant rules: link, who may book, eligibility, prerequisite (AAC gate), age, consent, distinct families

Runs **AFTER INSERT OR UPDATE** (so override rows can reference the participant row), SECURITY DEFINER.

```sql
CREATE FUNCTION lfh.participant_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh AS $$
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
    PERFORM lfh.require_override('eligibility', NEW.id, NULL);          -- LF019
  END IF;

  -- 4. Prerequisite step: Initial Assessment done, or AAC Screening completed (AAC gate).
  IF v_bt.prerequisite_type_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM lfh.client_step_done s
       WHERE s.client_id = NEW.client_id
         AND s.booking_type_id = v_bt.prerequisite_type_id) THEN
    PERFORM lfh.require_override('prerequisite', NEW.id, NULL);         -- LF016
  END IF;

  -- 5. Age on the session date (Manila), from date of birth.
  SELECT date_of_birth INTO v_dob FROM lfh.client WHERE id = NEW.client_id;
  v_session_date := (lower(v_appt.slot) AT TIME ZONE 'Asia/Manila')::date;
  v_age_months := (extract(year FROM age(v_session_date, v_dob)) * 12
                 + extract(month FROM age(v_session_date, v_dob)))::integer;
  IF (v_bt.min_age_months IS NOT NULL AND v_age_months < v_bt.min_age_months)
     OR (v_bt.max_age_months IS NOT NULL AND v_age_months > v_bt.max_age_months) THEN
    PERFORM lfh.require_override('age', NEW.id, NULL);                  -- LF004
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

### 3.5 Staff overrides, logged in the database

```sql
-- The API, for a coordinator who confirmed with the family by phone:
SELECT set_config('app.override_rules', 'age', true);
-- ...and sets appointment_participant.rule_override_reason = 'clinical_exception'.

CREATE FUNCTION lfh.require_override(p_rule lfh.override_rule,
                                     p_participant_id uuid, p_appointment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh AS $$
DECLARE
  v_reason lfh.rule_override_reason;
BEGIN
  IF lfh.actor_role() IN ('coordinator', 'admin')
     AND p_rule::text = ANY (string_to_array(coalesce(current_setting('app.override_rules', true), ''), ',')) THEN
    SELECT rule_override_reason INTO v_reason
    FROM lfh.appointment_participant WHERE id = p_participant_id;
    IF p_participant_id IS NOT NULL AND v_reason IS NULL THEN
      RAISE EXCEPTION 'override needs a reason' USING ERRCODE = 'LF017';
    END IF;
    INSERT INTO lfh.booking_override (participant_id, appointment_id, rule, reason, approved_by_user_id)
    VALUES (p_participant_id, p_appointment_id, p_rule,
            coalesce(v_reason, 'clinic_decision'), lfh.actor_id());
    RETURN;
  END IF;
  RAISE EXCEPTION 'rule % not met', p_rule
    USING ERRCODE = CASE p_rule WHEN 'age' THEN 'LF004' WHEN 'prerequisite' THEN 'LF016'
                                WHEN 'eligibility' THEN 'LF019' WHEN 'duration' THEN 'LF015'
                                WHEN 'class_min_to_run' THEN 'LF011' ELSE 'LF017' END;
END $$;
```

Never overridable: the exclusion constraints, capacity, consent, the guardian–client link, distinct families. "Booked on behalf" is recorded by `booked_by_user_id` ≠ the guardian's own user, `consent_method = 'recorded_by_staff'` and the change log (FR-30).

### 3.6 Parent cancel/reschedule window (DB-enforced for parents)

```sql
-- BEFORE UPDATE on lfh.appointment_participant (parent cancels their seat)
-- and on lfh.appointment (parent reschedules a single-client appointment):
IF lfh.actor_role() = 'parent'
   AND (NEW.status = 'cancelled' OR NEW.slot IS DISTINCT FROM OLD.slot)
   AND now() > coalesce(v_appt.class_cutoff_at, lower(OLD.slot) - v_bt.cancel_window)
THEN
  RAISE EXCEPTION 'inside cancellation window, please message the clinic' USING ERRCODE = 'LF006';
END IF;
-- Parents may change only: participant.status -> 'cancelled', and slot of an appointment
-- whose type has max_clients = 1. Anything else by a parent raises LF018. A parent can
-- never reschedule or cancel a Dyad or class appointment as a whole (other families).
```

### 3.7 Outbox unique keys (DB-enforced)

ADR 0005 suggested `(appointment_id, kind, channel)`. Needed additions: the **recipient** (each family in a Dyad/class and the therapist get their own row) and the **appointment revision** (a reschedule needs new confirmation and reminders; a retry of the same revision must stay a no-op).

```sql
CREATE UNIQUE INDEX notification_appt_once
  ON lfh.notification (appointment_id, appointment_revision, kind, reminder_offset,
                       channel, recipient_guardian_id, recipient_user_id)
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

The API inserts with `ON CONFLICT DO NOTHING`. On reschedule, a trigger cancels older-revision `pending` rows; the worker also skips rows whose revision is no longer current.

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
          n.appointment_id, n.appointment_revision, n.payload;
```

Sending happens after commit (no network call inside a transaction). Worst case is at-least-once: a crash after Brevo accepted but before `sent` is recorded resends once. Accepted: a rare duplicate email, never a lost reminder.

### 3.8 Append-only audit tables (privileges + triggers)

```sql
REVOKE ALL ON audit.change_log, audit.access_log, audit.auth_event FROM PUBLIC, lfh_app;
GRANT INSERT ON audit.access_log, audit.auth_event TO lfh_app;
GRANT SELECT ON audit.change_log, audit.access_log, audit.auth_event TO lfh_app; -- RLS: office only

CREATE FUNCTION audit.block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_user = 'lfh_owner'
     AND current_setting('audit.retention_purge', true) = 'on' THEN
    RETURN OLD;                       -- only the retention function (section 6)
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

-- In audit.log_change() (the generic AFTER trigger), before its INSERT:
IF session_user = 'lfh_app' AND lfh.actor_role() IS NULL THEN
  RAISE EXCEPTION 'app.user_id / app.role not set' USING ERRCODE = 'LF901';
END IF;
```

Residual risk: `lfh_owner` can still `DROP` or `DISABLE TRIGGER` (DDL), controlled by migration review; an event trigger could log DDL on schema `audit` (A5). `lfh.booking_override` is also insert-only for `lfh_app` (no UPDATE/DELETE grant).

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
| Dyad confirmed only with 2; class go only at min (override logged) | **DB** trigger on status change | |
| Dyad clients from different families | **DB** trigger | |
| Seat guardian linked to the client | **DB** trigger + RLS | |
| Mode allowed per type; therapist delivers type; duration | **DB** trigger (duration overridable) | FR-23, FR-25 |
| Who may book (self / request / coordinator-only; first AAC Intervention by coordinator) | **DB** trigger | FR-25 |
| Eligibility ("ready for dyad" included) | **DB** trigger (overridable, logged) | booking-rules section 2 |
| Prerequisite step (Initial Assessment, AAC Screening completed) | **DB** trigger (overridable, logged) | AAC gate, Q13 |
| Age on session date | **DB** trigger (overridable, logged) | |
| Online needs consent at current version for that type | **DB** trigger | FR-26 |
| Parent booking window, working hours | **DB** trigger, parents only | staff need phone flexibility |
| Parent cancel/reschedule window; which columns a parent may change | **DB** trigger | FR-27 |
| Pending vs confirmed default | **App** reads `clinic_setting.parent_bookings_start_pending`; DB allows both, except `parent_request` types which DB keeps `pending` | Q14 |
| Outbox no duplicates; request idempotency | **DB** unique indexes / PK | FR-39 |
| Audit append-only, actor required, overrides logged | **DB** privileges + triggers | DPA, FR-30 |
| At least two admins; sessions killed on role/password change | **DB** triggers | ADR 0002 |
| Only confirmed links open child data; each family sees only its own seat | **DB** RLS + **API** scoped queries | ADR 0002 |
| Join link only to linked parent, from 15 min before | **DB** SECURITY DEFINER function | FR-32 |
| Class below minimum at cut-off is flagged | **DB** view + job enqueues staff notice; decision is a coordinator action | FR-28 |
| Password rules, Argon2id, TOTP, code checks, lockout decision | **App only** | crypto and secrets |
| Staff must complete TOTP in a session | **App** (`mfa_verified_at`) | sign-in flow |
| Generic push/email text, other dyad child never named | **App** (templates) + QA | content rule (S3) |
| Time off added over existing bookings | **App** warns, lists conflicts; DB allows | sick leave must be recordable |
| Date of birth not in the future | **App** | CHECK can't use `current_date` |
| Caregiver attendance rules | **Content only** | not a booking constraint |

### 3.10 Custom error codes

`LF001` full · `LF002` mode not allowed · `LF004` age · `LF005` booking window · `LF006` cancel window · `LF007` consent required · `LF009` therapist doesn't deliver type · `LF010` outside availability · `LF011` not enough clients to confirm · `LF012` capacity below seats · `LF013` class fields mismatch · `LF014` room not suitable · `LF015` wrong duration · `LF016` prerequisite missing · `LF017` override not permitted / no reason · `LF018` parent may not change this field · `LF019` not eligible · `LF020` first session by clinic · `LF021` dyad needs two families · `LF022` guardian not linked · `LF023` booking mode / type not open · `LF900` audit append-only · `LF901` actor not set · `LF902` role mismatch. Plus `23P01` (overlap), `23505`, `23503`, `23514`.

---

## 4. Row-level security plan

### 4.1 Database roles (ADR 0003)

| DB role | Does | RLS |
|---|---|---|
| `lfh_owner` | owns schemas `lfh`, `audit`, `reports`, all tables and functions; runs dbmate | owner, not subject to RLS (no `FORCE`; the SECURITY DEFINER helpers rely on that) |
| `lfh_app` | DML on `lfh` tables per the matrix; `INSERT, SELECT` on `audit.access_log`, `audit.auth_event`; `SELECT` on `audit.change_log`; `EXECUTE` on public helper functions. No DDL, no `TRUNCATE`, not owner, `NOBYPASSRLS` | **subject to RLS** |
| `lfh_backup` | `SELECT` on everything in `lfh`, `audit`; `BYPASSRLS` | bypass (complete dumps) |
| `lfh_readonly` | `USAGE` on `reports` + `SELECT` on its views only | n/a |

`ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner IN SCHEMA lfh ...` keeps new tables consistent; a CI check compares grants with this plan.

### 4.2 Actor context: `app.user_id` and `app.role`

```sql
-- NULL when unset. (After a transaction-local set_config the setting can read back
-- as '' in a later transaction on the same pooled connection, hence nullif.)
CREATE FUNCTION lfh.actor_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- Effective role: derived from app_user and cross-checked with app.role.
CREATE FUNCTION lfh.actor_role() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh AS $$
DECLARE
  v_claimed text := nullif(current_setting('app.role', true), '');
  v_db      text;
BEGIN
  IF v_claimed IN ('system', 'auth_service') AND lfh.actor_id() IS NULL THEN
    RETURN v_claimed;
  END IF;
  SELECT u.role::text INTO v_db FROM lfh.app_user u
  WHERE u.id = lfh.actor_id() AND u.status = 'active';
  IF v_db IS NULL THEN
    RETURN NULL;                         -- unknown/disabled/erased: sees nothing
  END IF;
  IF v_claimed IS DISTINCT FROM v_db THEN
    RAISE EXCEPTION 'app.role does not match user role' USING ERRCODE = 'LF902';
  END IF;
  RETURN v_db;
END $$;

CREATE FUNCTION lfh.is_office() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT lfh.actor_role() IN ('coordinator', 'admin')
$$;
```

Pseudo-roles (valid only with no `app.user_id`):
- `auth_service`: sign-in, sign-up, codes, session lookup before a user is known; auth tables only (`app_user`, `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code`, `audit.auth_event`).
- `system`: outbox worker and scheduled jobs (retention, class cut-off flags); reads what it needs to render and send.

Policies call helpers as `(SELECT lfh.actor_role())` so they are evaluated once per statement (initPlan), not per row.

### 4.3 Helper predicates (SECURITY DEFINER, avoid recursion between policies)

```
lfh.actor_guardian_id()                 guardian.id of the actor (parent)
lfh.actor_therapist_id()                therapist.id of the actor (staff on the calendar)
lfh.can_see_client(client_id)           office: true
                                        parent: confirmed link from actor's guardian
                                        therapist: client has a participant row in one of the
                                          therapist's appointments, or an eligibility the therapist
                                          granted (caseload rule, C6)
lfh.is_own_pending_submission(client_id) parent created it AND (no link yet OR a pending link from
                                          this parent): "sees what they submitted" (ADR 0002)
lfh.can_see_appointment(appt_id)        office: true; therapist: own; parent: has a participant row
                                          in it for a client they can see
lfh.can_see_participant(participant_id) office: true; therapist: own appointment;
                                          parent: can_see_client(client_id) -- own family's seat only
```

### 4.4 Default deny everywhere

```sql
ALTER TABLE lfh.appointment_participant ENABLE ROW LEVEL SECURITY;
CREATE POLICY require_actor ON lfh.appointment_participant AS RESTRICTIVE TO lfh_app
  USING ((SELECT lfh.actor_role()) IS NOT NULL)
  WITH CHECK ((SELECT lfh.actor_role()) IS NOT NULL);
```

RLS is enabled on all `lfh` tables and the three `audit` tables (wider than ADR 0002's minimum of child-related tables). Reference tables (`booking_type`, `room`, `booking_type_room`, `therapist_booking_type`, `clinic_setting`, `telepractice_consent_text`) get "any actor reads, office (admin for rules) writes".

### 4.5 Policy matrix (permissive policies, OR-combined, all `TO lfh_app`)

| Table | Parent | Therapist | Coordinator / admin | system / auth_service |
|---|---|---|---|---|
| `app_user` | S/U own row | S/U own row | S all; I/U (role changes admin only, trigger) | auth_service: S/I/U; system: S email, status |
| `user_session`, `auth_code`, `staff_mfa`, `mfa_recovery_code` | S/D own | S/D own | own; admin D others (2FA reset) | auth_service: all |
| `idempotency_key` | own | own | own | none |
| `guardian` | S/U own row | S guardians of visible clients (name; phone per C6) | all | system: S |
| `client` | S `can_see_client` or `is_own_pending_submission`; I (creator = self); U own pending submission | S `can_see_client` | all; no D (erasure function only) | none |
| `guardian_client_link` | S own; I `status = 'pending'` for own guardian | S links of visible clients | all | system: S |
| `link_invite` | via `lfh.consume_invite(code)` only | none | all | none |
| `therapist` | S active rows (no URL column, 4.6) | S all; U own row | all | system: S |
| `client_step_done` | S for visible clients | S/I for visible clients (marks attendance) | all | system: I (trigger runs as definer anyway) |
| `client_eligibility` | S for visible clients (UI shows what is bookable) | S/I/U for visible clients (grant/revoke) | all | none |
| `therapist_weekly_hours`, `therapist_time_off` | none (free slots via function) | all on own rows | all | none |
| `clinic_closure`, `booking_type`, `room`, `booking_type_room`, `therapist_booking_type`, `clinic_setting`, `telepractice_consent_text` | S | S | S; I/U/D office (admin only for `booking_type` and `clinic_setting`) | S |
| `appointment` | S `can_see_appointment` or (created by actor AND no participants yet); I with `created_by_user_id = actor` and status `pending`/`confirmed`; U `can_see_appointment` (column guard trigger, single-client types only) | S/I/U own | all | system: S |
| `appointment_participant` | S/I/U **only rows where `can_see_client(client_id)` and `guardian_id = actor_guardian_id()` or another confirmed guardian of that client**. Never another family's seat in a Dyad or class | S where appointment is own | all | system: S |
| `booking_override` | none | S own appointments | S (I only via trigger) | none |
| `aac_screening_request` | S/I for visible clients or own pending submission; U only `status → withdrawn` | S for visible clients or own screening appointment | all | system: S |
| `telepractice_consent` | S/I where `can_see_client` and `guardian_id = actor_guardian_id()` | S for visible clients | all | none |
| `notification` | none | none | S (failed deliveries) | system: all |
| `notification_preference` | own | own | own | system: S |
| `push_subscription` | S/I/D own | own | own | system: S/U/D |
| `email_delivery_issue` | none | none | S | system: all |
| `privacy_request` | S/I own | none | all | none |
| `audit.change_log` | none | none | S | none |
| `audit.access_log` | I (actor = self) | I | I, S | none |
| `audit.auth_event` | none | none | S | auth_service: I |

(S = SELECT, I = INSERT, U = UPDATE, D = DELETE.)

Example policies:

```sql
-- Each family sees only its own seat in a Dyad or class.
CREATE POLICY participant_parent ON lfh.appointment_participant FOR ALL TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND lfh.can_see_client(client_id)
              AND guardian_id = (SELECT lfh.actor_guardian_id())
              AND booked_by_user_id = (SELECT lfh.actor_id()));

CREATE POLICY participant_therapist ON lfh.appointment_participant FOR ALL TO lfh_app
  USING (EXISTS (SELECT 1 FROM lfh.appointment a
                 WHERE a.id = appointment_id
                   AND a.therapist_id = (SELECT lfh.actor_therapist_id())))
  WITH CHECK (EXISTS (SELECT 1 FROM lfh.appointment a
                      WHERE a.id = appointment_id
                        AND a.therapist_id = (SELECT lfh.actor_therapist_id())));

CREATE POLICY participant_office ON lfh.appointment_participant FOR ALL TO lfh_app
  USING (lfh.is_office()) WITH CHECK (lfh.is_office());

CREATE POLICY appt_parent_read ON lfh.appointment FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent'
         AND (lfh.can_see_appointment(id)
              OR (created_by_user_id = (SELECT lfh.actor_id())
                  AND NOT lfh.appointment_has_participants(id))));

CREATE POLICY eligibility_therapist_write ON lfh.client_eligibility FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin')
              AND lfh.can_see_client(client_id)
              AND granted_by_user_id = (SELECT lfh.actor_id()));

CREATE POLICY access_log_insert ON audit.access_log FOR INSERT TO lfh_app
  WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT lfh.actor_id()));
```

`appt_therapist` subqueries `appointment`, which has its own RLS; the therapist can see their own appointments, so this is consistent. Where a policy must look at rows the actor can't see (e.g. "has participants" for a parent), it goes through a SECURITY DEFINER helper (`lfh.appointment_has_participants`) that returns only a boolean.

The "created by me and no participants yet" clause lets a parent's `INSERT ... RETURNING` on `appointment` work before the participant row exists, without letting a parent whose link is later revoked keep seeing it. Not found and not allowed look the same (zero rows), matching ADR 0002's "404 for both".

### 4.6 Meeting links: column privileges + function

RLS is per row, and FR-32 wants the Zoom link only from ~15 minutes before start:

```sql
REVOKE SELECT ON lfh.therapist, lfh.appointment FROM lfh_app;
GRANT SELECT (id, user_id, display_name, accepts_new_clients, is_active, created_at, updated_at)
  ON lfh.therapist TO lfh_app;
GRANT SELECT (id, booking_type_id, therapist_id, mode, room_id, slot, status, revision,
              class_capacity, class_min_to_run, class_cutoff_at,
              created_by_user_id, confirmed_by_user_id, confirmed_at,
              cancelled_by_user_id, cancelled_at, cancellation_reason, created_at, updated_at)
  ON lfh.appointment TO lfh_app;
GRANT UPDATE (default_meeting_url) ON lfh.therapist TO lfh_app;      -- RLS: own row / office
GRANT UPDATE (meeting_url_override) ON lfh.appointment TO lfh_app;  -- trigger: staff only
```

- `lfh.join_link(p_appointment_id) RETURNS text` (SECURITY DEFINER): parent must have a participant row in it for a visible client, `mode = 'online'`, status `confirmed`, participant `confirmed`, and `now()` between `lower(slot) − join_window_before` and `upper(slot)`; therapist (own) and office have no time window. Always writes `audit.access_log` (`join_link`, allowed/denied).
- `lfh.meeting_link_for_staff(p_therapist_id) RETURNS text`: the therapist's own default, for the settings page.
- Online Dyads: both families get the same link (one Zoom meeting); the consent wording says so.

Developer impact: `SELECT *` on `therapist` / `appointment` fails for `lfh_app`; list columns.

### 4.7 Other SECURITY DEFINER functions parents need

- `lfh.free_slots(...)` (section 5): ranges only, no names or IDs of other bookings.
- `lfh.class_seats(p_appointment_id)`: `seats_left`, `waitlist_count` only.
- `lfh.bookable_types(p_client_id)`: the booking types this parent may book for this child right now (eligibility + prerequisite + age + booking mode), so the UI and the trigger agree.
- `lfh.consume_invite(p_code)`.

All with `SET search_path = pg_catalog, lfh`, `REVOKE EXECUTE ... FROM PUBLIC`, `GRANT EXECUTE ... TO lfh_app`.

### 4.8 `lfh_backup` and `lfh_readonly`

- **`lfh_backup`:** everything in `lfh` and `audit`, read-only, `BYPASSRLS` (a backup must be complete). Dumps encrypted by restic before leaving the VPS (ADR 0003).
- **`lfh_readonly`:** only aggregate views in `reports`, owned by `lfh_owner` but returning **no names, emails, dates of birth or row IDs**: `reports.appointments_by_week` (week, booking type, mode, status, count), `reports.attendance_by_month` (month, booking type, attended / no-show counts), `reports.notification_health` (day, channel, status, count, oldest pending). Counts under 5 shown as `<5`. Views `WITH (security_barrier = true)`.

---

## 5. Free slots in SQL (multirange)

Free = working hours (weekday, converted to instants in Asia/Manila) − time off − clinic closures − the therapist's non-cancelled appointments (plus buffer); for face-to-face, keep only starts where at least one allowed room is free. Wrapped as `lfh.free_slots(p_therapist_id, p_booking_type_id, p_mode, p_from date, p_to date) RETURNS SETOF tstzrange`, `STABLE SECURITY DEFINER`.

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
| `link_invite` | 30 days after expiry or use | hard delete |
| `notification` | sent/cancelled 30 days; failed 90 days; `payload` cleared at send/fail/expiry | hard delete |
| `push_subscription` | until sign-out, session expiry, 404/410, or 90 days without success | hard delete |
| `email_delivery_issue` | until the address changes or a send succeeds; max 1 year | hard delete |
| `app_user` (parent) | while used; deletion on request (FR-22); inactive N years | anonymise |
| `app_user` (staff) | employment + N years | anonymise |
| `guardian`, `client`, `guardian_client_link` | **N years after the client's last appointment** (clinic/counsel set N from health-record and DPA duties) | anonymise |
| `client_step_done`, `client_eligibility` | same as the client record | kept with anonymised client |
| `appointment`, `appointment_participant`, `booking_override` | same as the client record | kept, pointing at anonymised rows (statistics) |
| `telepractice_consent` | same as the appointments it covered (evidence) | kept with anonymised parties |
| `aac_screening_request` | completed: with the client record; declined/withdrawn: shorter (e.g. 1 year) | anonymise (`note`, `aac_tool_name` cleared) / hard delete |
| Pending links / submissions never confirmed | e.g. 90 days | hard delete (no clinic relationship started) |
| Waitlisted seats on past classes | e.g. 30 days after the class | hard delete (never attended) |
| `audit.change_log` | at least as long as the records it describes | purge by date |
| `audit.access_log` | e.g. 2 to 5 years | purge by date |
| `audit.auth_event` | e.g. 1 year | purge by date |
| `privacy_request` | e.g. 5 years after completion | hard delete |
| Encrypted backups (restic, B2) | 14 daily, 8 weekly, 12 monthly (ADR 0003) | expire with snapshots; erased data lives there until then (privacy notice must say so) |

Retention runs nightly as `lfh.run_retention()` (SECURITY DEFINER, owned by `lfh_owner`, called by the `system` job). Periods are constants in the function, changed only by a reviewed migration. For audit tables it sets `set_config('audit.retention_purge', 'on', true)` and deletes by `occurred_at < cutoff`, the only DELETE the append-only trigger allows.

### 6.2 Three different requests

1. **Account deletion (FR-22, parent):** removes the **login**, not the clinic's records. `app_user` → `status = 'erased'`, email `erased+<id>@invalid`, `password_hash = NULL`, `display_name = 'Erased user'`; sessions, codes, push subscriptions, preferences, idempotency keys deleted (cascade); `guardian.user_id = NULL`. Future seats: the parent is asked to cancel first, or a coordinator handles them.
2. **Erasure of a family (privacy request, approved by the DPO):** `lfh.anonymise_family(p_guardian_id, p_privacy_request_id)`, one transaction:
   - For each client linked to this guardian **and to no other active guardian**: cancel future seats (single-client appointments → `cancellation_reason = 'client_erased'`; in a Dyad or class only this family's participant row is cancelled, the other family's booking stays), cancel pending notifications, then `given_name = 'Erased'`, `family_name = 'Client'`, `preferred_name = NULL`, `date_of_birth = NULL`, `anonymised_at = now()`; screening `note`/`aac_tool_name` = NULL.
   - Clients shared with another guardian: only this guardian's link is revoked (`guardian_request`); participant rows where this guardian was the seat's family are re-pointed to the remaining guardian (`NEEDS CLINIC APPROVAL`, custody cases).
   - The guardian: `full_name = 'Erased guardian'`, `contact_email = NULL`, `mobile_phone = NULL`, `anonymised_at = now()`; their account as in (1).
   - Past appointments, participants, eligibility, overrides and consents stay, pointing at anonymous rows.
   - `email_delivery_issue` rows for the family's addresses deleted.
   - Audit logs are not rewritten (UUIDs and redacted identifiers only).
   - `privacy_request` → `completed`, `outcome_code = 'anonymised'`.
3. **Hard delete** when the clinic never served the family (pending link/submission, no seats): delete link, client and guardian rows. FK `RESTRICT` makes this fail if any participant row exists, so history can't be removed by mistake.

If the clinic must keep a treated child's record for a set period, an erasure request in that period is answered "retained until <date>" (`retained_legal_hold`) and anonymisation runs when it ends. `NEEDS COUNSEL REVIEW`.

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
| `guardian` | UNIQUE `(user_id)`; `(created_by_user_id)`; `(lower(full_name) text_pattern_ops)` | FK, staff name search |
| `client` | `(created_by_user_id)`; `(family_name, given_name)` | FK, staff search |
| `guardian_client_link` | UNIQUE `(guardian_id, client_id) WHERE status <> 'revoked'`; `(client_id, status)`; `(requested_by_user_id)`, `(confirmed_by_user_id)`, `(revoked_by_user_id)`; `(created_at) WHERE status = 'pending'` | `can_see_client`, FKs, link queue |
| `link_invite` | UNIQUE `(guardian_id) WHERE consumed_at IS NULL`; `(guardian_id)`; `(consumed_by_user_id)`, `(created_by_user_id)` | FKs, live invite |
| `therapist` | UNIQUE `(user_id)` | FK, `actor_therapist_id()` |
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
| `booking_override` | `(participant_id)`, `(appointment_id)`, `(approved_by_user_id)`; `(created_at)` | FKs, override report |
| `aac_screening_request` | `(client_id, status)`; UNIQUE `(screening_appointment_id)`; `(guardian_id)`, `(submitted_by_user_id)`, `(handled_by_user_id)`; `(created_at) WHERE status IN ('submitted','under_review')` | FKs, coordinator queue |
| `telepractice_consent_text` | PK `(version)`; `(approved_by_user_id)` | FK |
| `telepractice_consent` | UNIQUE `(client_id, booking_type_id, consent_version) WHERE withdrawn_at IS NULL`; `(guardian_id)`; `(booking_type_id)`; `(consent_version)`; `(recorded_by_user_id)` | consent check, FKs |
| `notification` | `(next_attempt_at) WHERE status = 'pending'`; `(locked_at) WHERE status = 'sending'`; `(created_at) WHERE status = 'failed'`; the 4 unique indexes in 3.7; `(recipient_user_id)`, `(recipient_guardian_id)`; `(created_at)` | worker, reclaim, dashboard, idempotency + FKs, erasure, purge |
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
| FR-22 own details, delete account | `app_user`, `guardian`, `privacy_request`, 6.2 |
| FR-23 booking flow, offered slots | `booking_type`, `therapist_booking_type`, `client_eligibility`, `client_step_done`, availability tables, `appointment`, `appointment_participant`, `lfh.free_slots()`, `lfh.bookable_types()` |
| FR-24 no double booking (therapist, room) | exclusions on `appointment`; per-client exclusion on `appointment_participant`; `room`, `booking_type_room` |
| FR-25 per-type rules | `booking_type` columns (7 rows), `clinic_setting`, rule triggers |
| FR-26 telepractice consent | `telepractice_consent_text`, `telepractice_consent`, `appointment_participant.telepractice_consent_id` |
| FR-27 reschedule/cancel window | `booking_type.cancel_window`, `appointment.class_cutoff_at`, `revision`, cancellation columns, parent guard trigger |
| FR-28 Play Group | `appointment` (class type, `tentative`, `room_id`, `class_capacity`, `class_min_to_run`, `class_cutoff_at`), `appointment_participant` (`pending`/`confirmed`/`waitlisted`), view `play_group_class`, `lfh.class_seats()`, staff notice `staff_class_below_minimum` |
| FR-29 AAC screening | `aac_screening_request` → `aac_screening` appointment → `client_step_done` → AAC Intervention `prerequisite_type_id` |
| FR-30 act for parents, changes logged | `booked_by_user_id`, `created_by_user_id`, `cancelled_by_user_id`, `consent_method = 'recorded_by_staff'`, `booking_override`, `audit.change_log` |
| FR-31 portal appointments per child | `appointment_participant` (own seat only), `appointment`, `therapist`, `room` via RLS |
| FR-32 Join session | `therapist.default_meeting_url`, `appointment.meeting_url_override`, `lfh.join_link()`, `clinic_setting.join_window_before`, `audit.access_log` |
| FR-33 availability, time off, Zoom link | `therapist_weekly_hours`, `therapist_time_off`, `therapist.default_meeting_url`, `appointment.meeting_url_override` |
| FR-34 therapist day/week view | `appointment (therapist_id, lower(slot))` index |
| FR-35 coordinator views | `appointment` (`pending`, `tentative`), `play_group_class`, `client_ready_for_dyad`, `guardian_client_link` (`pending`), `aac_screening_request`, `notification` (`failed`). Launch 1 forms not stored (O1) |
| FR-36 email always + push opt-in, no SMS | `notification` (`email`/`push`), `notification_preference`, `push_subscription` |
| FR-37 generic text | worker templates; `payload` holds no personal data; `clinic_setting.email_includes_meeting_link` |
| FR-38 push opt-in/off | `notification_preference`, `push_subscription` |
| FR-39 no duplicates on retry | `notification` unique indexes, `idempotency_key` |
| FR-40 audit of views and changes | `audit.change_log`, `audit.access_log`, `lfh.join_link()` logging, `booking_override` |
| FR-41 sign-out clears device data | DB side: deleting `user_session` cascades `push_subscription` |

---

## 9. Changes vs. the ADRs, the agent file and the brief

| Item | Before | This draft | Why |
|---|---|---|---|
| Services vs booking types | 5 services (brief, agent file) | 7 booking types in `booking_type` (`booking-rules.md`), mapped to 5 public services | Initial Assessment, AAC Screening and AAC Intervention book differently |
| Rule values | columns on `service` | editable data in `booking_type`; triggers read them, no hard-coded numbers | values change after SLP review |
| Appointment ↔ client | single client per appointment (agent file "client") | `appointment_participant` 1..n, each with its own `guardian_id`; no `client_id` on `appointment` | Dyad (2 families), Play Group seats, per-family privacy |
| Play Group | separate class + enrolment tables (agent file) | class = appointment of a class type; seat = participant (`pending`/`confirmed`/`waitlisted`); view `play_group_class` | one exclusion covers sessions and classes for therapist and room |
| Appointment statuses | requested, confirmed, cancelled, completed, no_show (agent file) | appointment: `pending`, `tentative`, `confirmed`, `cancelled`, `completed`; attendance `attended`/`no_show` per participant | `pending` = coordinator approval (Q14); attendance differs per child in a Dyad/class |
| AAC screening outcome | (first draft had proceed / not proceed) | no outcome stored; gate is "screening completed" | `booking-rules.md`: AAC has no prerequisites, screening is not pass/fail |
| Room | optional | required for every face-to-face appointment (CHECK); allowed rooms per type as data | coordinator request 7 |
| Telepractice consent | per client | per client **and booking type**, at the current wording version | `booking-rules.md` section 6 |
| Overrides | change log only | explicit `booking_override` rows written by triggers, plus change log | coordinator request 6 |
| Outbox unique key | `(appointment_id, kind, channel)` (ADR 0005) | adds `appointment_revision`, `reminder_offset`, recipient | reschedules need new reminders; each family gets its own copy |
| `app.role` | set by the app (ADR 0001/0002) | DB derives the role from `app_user`, raises if `app.role` differs; pseudo-roles `system`, `auth_service` | a wrong role fails loudly |
| RLS scope | child-related tables (ADR 0002) | all `lfh` and `audit` tables, default-deny restrictive policy | fails closed |
| Sessions | session stores role (ADR 0002) | no role column; sessions deleted on role change | one source of truth |
| Lockout counters | "counters in the database" | counted from `audit.auth_event` | no extra mutable table |
| Push subscription | per user per device (ADR 0006) | also FK to session with cascade | sign-out deletes it in the DB too |
| Meeting link | text (ADR 0001) | text, not directly SELECT-able; read via `lfh.join_link()` | FR-32 window and logging in the DB |
| Audit content | old/new rows (agent file) | identifiers redacted | erasure never rewrites an append-only log (counsel review) |
| New tables | | `idempotency_key`, `email_delivery_issue`, `privacy_request`, `room`, `booking_type_room`, `clinic_setting`, `clinic_closure`, `client_step_done`, `client_eligibility`, `booking_override` | needed by stated requirements |
| DB roles / double booking / no SMS | agent file: app/migrator/readonly; WITHOUT OVERLAPS; SMS prefs | `lfh_*` roles; `EXCLUDE ... WHERE`; push only + email always | corrections already decided |

---

## 10. Migration plan outline (later; each file reviewed with `review-migration` before it runs)

1. `0001_roles_schemas_extensions`: schemas, `btree_gist`, `lfh.timerange`, enums, default privileges.
2. `0002_accounts_audit`: auth tables, actor helpers, audit tables, append-only and change-log trigger functions.
3. `0003_people_links`: guardian, client, links, invites, therapist.
4. `0004_booking_types_availability`: booking_type, therapist_booking_type, room, booking_type_room, clinic_setting, eligibility tables, hours, time off, closures.
5. `0005_appointments`: appointment, participant, booking_override, consent tables, screening requests, rule triggers, exclusion constraints, views.
6. `0006_notifications_privacy`: outbox, preferences, push, email issues, privacy requests.
7. `0007_rls`: enable RLS, policies, column grants, SECURITY DEFINER functions, reports views.
8. Seeds (local/staging only, separate from migrations): 7 booking types with the `booking-rules.md` suggestions (`rules_approved_at = NULL`), 2 rooms, 2 synthetic therapists ("Therapist A", "Therapist B"), synthetic families ("Guardian Test 01", "Client Test 01"); never real people.

The first migrations create empty tables, so lock budget is not a concern. Later: `ALTER TYPE ... ADD VALUE` has no honest `down` (recovery note: leave the value unused); new CHECKs on live tables use `NOT VALID` then `VALIDATE`; new indexes on live tables use `CONCURRENTLY` with `-- migrate:up transaction:false`.

Tests to write with the migrations (plain SQL or pgTAP in CI): per role, set `app.user_id`/`app.role` to a synthetic user and assert visible rows on every table; parent A asks for parent B's child → 0 rows; in a synthetic Dyad each family sees exactly 1 participant row; two parallel bookings of one slot → one `23P01`; two parallel seat requests for the last class seat → one `LF001`; AAC Intervention before a completed screening → `LF016`; age override by a coordinator → one `booking_override` row.

---

## 11. Open questions

### Clinic / SLP (`NEEDS CLINIC APPROVAL` / `NEEDS SLP APPROVAL`)
- **C1.** Default for parent bookings: `pending` (coordinator approves) or instant `confirmed`? (Q14; built as `clinic_setting.parent_bookings_start_pending`, default pending.)
- **C2.** Number of rooms (Q19), and which rooms Play Group may use (S6).
- **C3.** Prerequisites per type (Q13): the draft seeds Initial Assessment as prerequisite for Parent Coaching, Speech Therapy, Play Group and Dyad. Does AAC Screening replace the Initial Assessment for a child (S5)?
- **C4.** Telepractice consent per client **per booking type** and wording version (as `booking-rules.md` section 6 suggests)? (Q23)
- **C5.** Who receives a seat's notices: only the seat's guardian (draft), or every confirmed guardian of that child?
- **C6.** Therapist caseload: which clients a therapist may see (any past appointment? granted eligibility? for how long?), and whether therapists see guardians' phone numbers.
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

### Owner / counsel
- **O1.** FR-35 lists "pending requests from Launch 1 forms", but ADR 0005 says Launch 1 forms are emailed, **not stored**. Keep email-only, or add an `enquiry` table in Launch 2 (more personal data to protect and retain)?
- **O2.** (Counsel) Is "column changed, value redacted" in the change log enough for DPA accountability?
- **O3.** (Counsel) Age at which an adult AAC client manages their own account (`relationship = 'self'`).
- **O4.** (Counsel) Legal minimum retention for a treated child's records vs. erasure requests (`retained_legal_hold`).
- **O5.** After account deletion, may the clinic keep the guardian's phone number for the child's remaining record?
- **O6.** (Counsel) AAC request fields (`communication_methods`, home languages): confirm they are acceptable as minimal, non-diagnostic data, handled as sensitive.

### Architect
- **A1.** Pseudo-roles `system` / `auth_service` via `app.role` (draft) vs. separate DB login roles.
- **A2.** Retention purge as a SECURITY DEFINER function called by the `system` job (draft) vs. a cron container as `lfh_owner`.
- **A3.** Bootstrap: `postgres` superuser creates `btree_gist` and the four roles; `lfh_owner` owns everything else?
- **A4.** Meeting-URL columns hidden by column grants (no `SELECT *` on `therapist`/`appointment`): acceptable for the API?
- **A5.** Event trigger logging DDL on schema `audit`?
- **A6.** Many booking rules live in SECURITY DEFINER triggers (3.9). The API should check the same rules first (via `lfh.bookable_types()`) for friendly messages, with the DB as backstop. Agree?
- **A7.** Staff overrides passed as `app.override_rules` (transaction-local) + a reason column: acceptable mechanism?
