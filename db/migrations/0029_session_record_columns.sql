-- migrate:up
-- 0029 Clients and Session history, part 1 of 8: the new columns (ADR 0053; SKILL.md §5.33, §4.20, §12.4, §12.6;
-- design/clients-history/spec.md §9; DM 1.4, 1.6).
--
--   1. appointment_participant.recorded_at, recorded_by_user_id: when the attendance or session number of this seat was
--      last written, and by whom. The database sets both (0036), never a login: lfh_app has no UPDATE grant on them.
--      Staff see "Recorded by"; no parent answer carries them (§4.22).
--   2. client_step_done.ended_at: a step that stopped counting because its record was corrected (§5.33). The row stays.
--      Who corrected it is in the change log.
--
-- Locks: ADD COLUMN with no default rewrites nothing. ACCESS EXCLUSIVE on both tables and, for the new foreign key,
-- SHARE ROW EXCLUSIVE on app_user, until this short transaction ends. The column is empty, so the foreign key has
-- nothing to check. lock_timeout ends the migration rather than queue every booking behind it.
-- Expand-then-contract (§12.4): the previous API release neither reads nor writes these columns.

SET LOCAL lock_timeout = '5s';

ALTER TABLE lfh.appointment_participant
  ADD COLUMN IF NOT EXISTS recorded_at         timestamptz,
  ADD COLUMN IF NOT EXISTS recorded_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT;

ALTER TABLE lfh.client_step_done
  ADD COLUMN IF NOT EXISTS ended_at timestamptz;

-- The change log refuses an unclassified column (DM 3.8): 0025's version plus the columns above.
CREATE OR REPLACE FUNCTION audit.column_policy(p_table text,
                                    OUT logged text[], OUT redacted text[],
                                    OUT fingerprinted text[], OUT ignored text[])
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT v.logged, v.redacted, v.fingerprinted, v.ignored
  FROM (VALUES
    ('app_user',
       '{id,role,status,email_verified_at,password_changed_at,erased_at,mfa_reset_at,created_at,updated_at}'::text[],
       '{email,display_name,password_hash}'::text[], '{}'::text[], '{last_signin_at}'::text[]),
    ('staff_mfa',
       '{user_id,enrolled_at,created_at,updated_at}', '{totp_secret_enc}', '{}', '{last_used_step}'),
    ('guardian',
       '{id,user_id,created_by_user_id,anonymised_at,account_deleted_at,created_at,updated_at}',
       '{full_name,contact_email,mobile_phone}', '{}', '{}'),
    ('client',
       '{id,status,created_by_user_id,anonymised_at,created_at,updated_at}',
       '{given_name,family_name,preferred_name,date_of_birth}', '{}', '{}'),
    ('guardian_client_link',
       '{id,guardian_id,client_id,relationship,status,requested_by_user_id,confirmed_by_user_id,confirmed_at,
         revoked_by_user_id,revoked_at,revoke_reason,request_version,closed_by_user_id,closed_at,refuse_reason,
         identity_checked_by_user_id,identity_checked_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('link_invite',
       '{id,guardian_id,expires_at,failed_attempts,voided_at,consumed_at,consumed_by_user_id,created_by_user_id,
         created_at,updated_at}', '{code_hash}', '{}', '{}'),
    ('therapist',
       '{id,user_id,accepts_new_clients,is_active,created_at,updated_at}', '{display_name}', '{}', '{}'),
    ('meeting_link',
       '{id,therapist_id,appointment_id,updated_by_user_id,created_at,updated_at}', '{}', '{url}', '{}'),
    ('aac_screening_request',
       '{id,client_id,guardian_id,submitted_by_user_id,status,screening_appointment_id,handled_by_user_id,
         version,close_reason,closed_at,previous_appointment_id,created_at,updated_at}',
       '{for_whom,age_group,communication_methods,uses_aac_tool,aac_tool_name,preferred_mode,home_languages,note}',
       '{}', '{}'),
    ('appointment',
       '{id,booking_type_id,therapist_id,mode,room_id,slot,status,revision,class_capacity,class_min_to_run,
         class_cutoff_at,setup_complete_at,override_rules,rule_override_reason,created_by_user_id,
         confirmed_by_user_id,confirmed_at,cancelled_by_user_id,cancelled_at,cancellation_reason,created_at,
         updated_at}', '{}', '{}', '{}'),
    ('appointment_participant',
       '{id,appointment_id,client_id,guardian_id,status,slot,booked_by_user_id,telepractice_consent_id,
         override_rules,rule_override_reason,waitlisted_at,cancelled_at,payment_required,session_number,
         recorded_at,recorded_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),       -- 0029: two columns
    ('booking_override',
       '{id,participant_id,appointment_id,rule,reason,approved_by_user_id,created_at}', '{}', '{}', '{}'),
    ('client_eligibility',
       '{id,client_id,booking_type_id,basis,granted_by_user_id,granted_at,revoked_by_user_id,revoked_at,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('client_step_done',
       '{id,client_id,booking_type_id,source,participant_id,marked_by_user_id,marked_at,ended_at,
         created_at,updated_at}', '{}', '{}', '{}'),                                     -- 0029: ended_at
    ('telepractice_consent',
       '{id,client_id,booking_type_id,guardian_id,consent_version,method,recorded_by_user_id,consented_at,
         withdrawn_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('privacy_request',
       '{id,kind,guardian_id,requested_by_user_id,received_at,identity_checked_by_user_id,status,outcome_code,
         completed_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('payment',                                                                       -- SKILL.md §5.27
       '{id,participant_id,uploaded_by_user_id,method,status,reject_reason,reviewed_by_user_id,reviewed_at,
         withdrawn_at,image_deleted_at,source,created_at,updated_at}', '{reference_no}', '{}', '{}'),
    ('payment_proof',                                         -- not audited; classified so a trigger fails closed
       '{payment_id,content_type,created_at}', '{image}', '{}', '{}'),
    ('fee',                                                                           -- SKILL.md §14.5
       '{id,booking_type_id,sort_order,is_active,updated_by_user_id,created_at,updated_at}',
       '{label,amount_php}', '{}', '{}'),
    ('booking_type',
       '{id,code,name,public_service_code,min_age_months,max_age_months,online_allowed,face_to_face_allowed,
         duration_face_to_face_min,duration_online_min,min_clients,max_clients,is_class,
         distinct_families_required,booking_mode,first_booking_by_coordinator,requires_eligibility,
         prerequisite_type_id,min_lead_time,max_advance,cancel_window,class_cutoff_before,buffer_after_min,
         slot_step_min,requires_payment,program_length,is_active,rules_source_version,
         rules_approved_by_user_id,rules_approved_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('therapist_booking_type',
       '{therapist_id,booking_type_id,is_active,created_at,updated_at}', '{}', '{}', '{}'),
    ('room',
       '{id,name,is_active,created_at,updated_at}', '{}', '{}', '{}'),
    ('booking_type_room',
       '{booking_type_id,room_id,created_at}', '{}', '{}', '{}'),
    ('clinic_setting',
       '{id,parent_bookings_start_pending,reminder_offsets,join_window_before,email_includes_meeting_link,
         current_consent_version,link_refused_shown,link_ended_shown,link_requests_per_day,aac_teen_from_age,
         updated_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),
    ('therapist_weekly_hours',
       '{id,therapist_id,iso_weekday,start_local,end_local,allows_online,allows_face_to_face,valid_from,valid_to,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('therapist_time_off',
       '{id,therapist_id,period,kind,created_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),
    ('clinic_closure',
       '{id,period,label,created_at,updated_at}', '{}', '{}', '{}'),
    ('telepractice_consent_text',
       '{version,body,approved_by_user_id,approved_at,created_at,updated_at}', '{}', '{}', '{}')
  ) AS v(tbl, logged, redacted, fingerprinted, ignored)
  WHERE v.tbl = p_table
$$;

-- migrate:down
-- Kept on purpose: the columns hold who recorded a session and which step stopped counting (§12.13), and the policy
-- classifies them. An up after this down changes nothing (IF NOT EXISTS).
SELECT 1;
