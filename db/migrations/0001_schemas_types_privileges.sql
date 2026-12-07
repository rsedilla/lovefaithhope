-- migrate:up
-- 0001 schemas, types and default privileges (DM §10 item 1, 0, 1.12, 4.7).
-- Runs as lfh_owner. Must run before any function exists: the default-privilege change below is what keeps
-- EXECUTE away from PUBLIC on every function lfh_owner creates later (SKILL.md §4.15).

-- PostgreSQL grants EXECUTE to PUBLIC on new functions. Turn that off for everything lfh_owner creates.
-- (Global form: a per-schema default can only add privileges, not remove the PUBLIC default.)
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner GRANT SELECT ON TABLES    TO lfh_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner GRANT SELECT ON SEQUENCES TO lfh_backup;

CREATE SCHEMA lfh;
CREATE SCHEMA audit;

REVOKE ALL ON SCHEMA lfh, audit FROM PUBLIC;
GRANT USAGE ON SCHEMA lfh   TO lfh_app, lfh_worker, lfh_auth, lfh_backup;
GRANT USAGE ON SCHEMA audit TO lfh_app, lfh_auth, lfh_backup;

-- DM 3.0 planned a range type lfh.timerange here for weekly hours. Not created: CREATE TYPE ... AS RANGE
-- also creates constructor functions in lfh (timerange(), timemultirange()) that would sit outside the
-- function rules (SKILL.md §4.15: pinned search_path, EXECUTE granted function by function). The
-- weekly-hours exclusion (0004) uses pg_catalog's tsrange over a fixed anchor date instead.

-- Enums (DM 1.12). Adding a value later is ALTER TYPE ... ADD VALUE with a recovery note (DM §10).
CREATE TYPE lfh.user_role              AS ENUM ('parent', 'therapist', 'coordinator', 'admin');
CREATE TYPE lfh.user_status            AS ENUM ('pending_verification', 'active', 'disabled', 'erased');
CREATE TYPE lfh.auth_code_purpose      AS ENUM ('verify_email', 'reset_password', 'set_password', 'change_email');
CREATE TYPE lfh.idempotency_state      AS ENUM ('in_progress', 'done');
CREATE TYPE lfh.client_status          AS ENUM ('active', 'inactive');
CREATE TYPE lfh.guardian_relationship  AS ENUM ('mother', 'father', 'grandparent', 'legal_guardian',
                                                'other_relative', 'self', 'other');
CREATE TYPE lfh.link_status            AS ENUM ('pending', 'confirmed', 'revoked');
CREATE TYPE lfh.link_revoke_reason     AS ENUM ('custody_change', 'entered_in_error', 'guardian_request', 'other');
CREATE TYPE lfh.invite_result          AS ENUM ('linked', 'invalid', 'locked', 'needs_staff');
CREATE TYPE lfh.booking_mode           AS ENUM ('parent_self_book', 'parent_request', 'coordinator_only');
CREATE TYPE lfh.step_source            AS ENUM ('attended_appointment', 'marked_by_staff');
CREATE TYPE lfh.eligibility_basis      AS ENUM ('after_initial_assessment', 'after_aac_screening',
                                                'existing_client', 'clinical_decision');
CREATE TYPE lfh.time_off_kind          AS ENUM ('leave', 'training', 'holiday', 'other');
CREATE TYPE lfh.session_mode           AS ENUM ('online', 'face_to_face');
CREATE TYPE lfh.appointment_status     AS ENUM ('pending', 'tentative', 'confirmed', 'cancelled', 'completed');
CREATE TYPE lfh.participant_status     AS ENUM ('pending', 'confirmed', 'waitlisted', 'cancelled',
                                                'attended', 'no_show');
CREATE TYPE lfh.cancellation_reason    AS ENUM ('parent_request', 'clinic_declined', 'therapist_unavailable',
                                                'class_below_minimum', 'client_erased', 'other');
CREATE TYPE lfh.rule_override_reason   AS ENUM ('clinical_exception', 'existing_arrangement', 'clinic_decision');
-- No 'payment' value, ever: payment is never overridable (SKILL.md §5.18, ADR 0012 Decision 2).
CREATE TYPE lfh.override_rule          AS ENUM ('age', 'prerequisite', 'eligibility', 'duration', 'class_min_to_run');
CREATE TYPE lfh.aac_for_whom           AS ENUM ('my_child', 'myself', 'family_member');
CREATE TYPE lfh.aac_age_group          AS ENUM ('child', 'teen', 'adult');
CREATE TYPE lfh.aac_comm_method        AS ENUM ('speech', 'sounds', 'gestures', 'pointing', 'pictures',
                                                'device_or_app', 'writing', 'other');
CREATE TYPE lfh.preferred_mode         AS ENUM ('online', 'face_to_face', 'either');
CREATE TYPE lfh.screening_status       AS ENUM ('submitted', 'under_review', 'scheduled', 'completed',
                                                'declined', 'withdrawn');
CREATE TYPE lfh.consent_method         AS ENUM ('portal', 'recorded_by_staff');
-- No cash value: payment is online only (SKILL.md §5.23, ADR 0012 Decision 2).
CREATE TYPE lfh.payment_method         AS ENUM ('gcash', 'bank_transfer');
CREATE TYPE lfh.payment_status         AS ENUM ('submitted', 'approved', 'rejected', 'withdrawn');
CREATE TYPE lfh.payment_reject_reason  AS ENUM ('unclear', 'amount_mismatch', 'not_found', 'not_a_payment',
                                                'other_booking');
-- No SMS anywhere (SKILL.md §1.4, §15.8).
CREATE TYPE lfh.notification_kind      AS ENUM ('booking_received', 'booking_confirmed', 'reminder',
                                                'appointment_rescheduled', 'appointment_cancelled',
                                                'seat_confirmed', 'seat_waitlisted', 'seat_offered',
                                                'class_confirmed', 'class_cancelled', 'link_confirmed',
                                                'screening_update', 'verify_email_code', 'reset_password_code',
                                                'set_password_code', 'change_email_code', 'change_email_notice',
                                                'staff_new_request', 'staff_class_below_minimum',
                                                'staff_delivery_failed');
CREATE TYPE lfh.notification_channel   AS ENUM ('email', 'push');
CREATE TYPE lfh.notification_status    AS ENUM ('pending', 'sending', 'sent', 'failed', 'cancelled');
CREATE TYPE lfh.email_issue            AS ENUM ('soft_bounce', 'hard_bounce', 'blocked', 'invalid');
CREATE TYPE lfh.privacy_request_kind   AS ENUM ('access', 'correction', 'erasure', 'account_deletion');
CREATE TYPE lfh.privacy_request_status AS ENUM ('received', 'in_progress', 'completed', 'refused');
CREATE TYPE lfh.privacy_outcome        AS ENUM ('anonymised', 'deleted', 'retained_legal_hold', 'access_provided',
                                                'corrected', 'refused');
CREATE TYPE audit.access_action        AS ENUM ('view', 'list', 'join_link', 'export');
CREATE TYPE audit.access_resource      AS ENUM ('client', 'appointment', 'guardian_link', 'consent', 'screening',
                                                'eligibility', 'meeting_url', 'payment_proof', 'guardian_contact');
CREATE TYPE audit.access_outcome       AS ENUM ('allowed', 'denied', 'not_found');
CREATE TYPE audit.auth_event_kind      AS ENUM ('signin_ok', 'signin_failed', 'lockout_started', 'signout',
                                                'session_revoked', 'code_sent', 'code_failed', 'email_verified',
                                                'password_reset', 'password_changed', 'password_set',
                                                'email_changed', 'mfa_enrolled', 'mfa_failed',
                                                'mfa_reset_by_admin', 'recovery_code_used', 'recheck_failed',
                                                'cooldown_refused', 'role_changed', 'status_changed',
                                                'invite_consumed', 'invite_failed', 'invite_voided',
                                                'invite_needs_staff');

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.13; ADR 0015 Decision 1). No automatic undo.
-- Dropping these schemas would drop every history table created by later migrations. If this deploy is
-- bad: restore the pre-deploy dump taken by the deploy (SKILL.md §2.15); before Launch 2 opens, drop the
-- empty database, run infra/bootstrap.sql again and re-run the migrations. Tests rebuild a fresh database
-- instead of running undo steps.
DO $$ BEGIN
  RAISE EXCEPTION '0001 has no automatic undo: see the recovery note in this migration (SKILL.md §12.13)';
END $$;
