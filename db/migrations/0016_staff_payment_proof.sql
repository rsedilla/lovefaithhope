-- migrate:up
-- 0016 staff add a family's payment screenshot to that family's seat (ADR 0046 Decision 3, ADR 0047 Decisions
-- 1-3; SKILL.md §5.24-5.26; DM 1.6a, 3.11, 4.5, 4.7; permission cases 13, 15 and 16).
--
-- What changes:
-- 1. lfh.payment gets `source` (`portal` = the family in the portal, `staff` = a coordinator or admin added it
--    from a message or email). The database sets it from the uploader's role at insert, whatever the statement
--    sent (no column grant), and it never changes (payment_guard). A therapist is never an uploader, for any
--    login (SKILL.md §5.24). The change log keeps it (audit.column_policy, §10.4); reference_no stays redacted.
-- 2. A coordinator or admin may insert a payment, as themselves and `submitted`, for any seat, and its image:
--    new policies payment_office_insert and payment_proof_office_insert, and the scope trigger lets the office
--    through. The upload checks are unchanged and apply to every upload, whoever makes it: the seat needs
--    payment, is pending and its appointment not cancelled, nothing approved yet (LF032); at most 3 rows per
--    seat, every status, every uploader (LF030; ADR 0047 Decision 3); one waiting per seat (23505). An insert
--    starts `submitted` and never confirms a seat: only approve_payment() confirms (§5.18, §5.25).
-- 3. lfh.staff_proof_status(participant_id): the seat's own parent reads only the status of the latest proof
--    staff added to that seat (ADR 0047 Decision 2), never its image, method, reference number or uploader.
--    Anyone else, the other family of a shared Dyad included, gets NULL. Parents still read only their own
--    uploads from lfh.payment (payment_parent_select) and never a staff-added image (payment_proof_image()).
--
-- Not changed: approve_payment() / reject_payment() (reviewing stays a separate step; no message is queued on
-- reject, for any proof, ADR 0047 Decision 5); lfh_worker and lfh_auth get nothing (case 13, §5.29).
--
-- Locks: ADD COLUMN with a constant default is a catalog change (no rewrite) under a short ACCESS EXCLUSIVE lock
-- on lfh.payment; the table is small (at most 3 rows per seat) and has no rows on production (Launch 2 is not
-- open). Existing rows were all inserted by parents (no other lfh_app path existed), so they read `portal`.
-- The default is then dropped: the insert guard always sets the value. Expand-then-contract (§12.4): the
-- previous API release never names `source` and only parents upload through it, which still works unchanged.
SET LOCAL lock_timeout = '5s';

-- Written so the up section also runs after this file's own down section, which keeps the column and its type
-- (SKILL.md §12.13): then the type and the column are already there and only the default is dropped again.
DO $$
BEGIN
  IF to_regtype('lfh.payment_source') IS NULL THEN
    CREATE TYPE lfh.payment_source AS ENUM ('portal', 'staff');
  END IF;
END $$;

ALTER TABLE lfh.payment ADD COLUMN IF NOT EXISTS source lfh.payment_source NOT NULL DEFAULT 'portal';
ALTER TABLE lfh.payment ALTER COLUMN source DROP DEFAULT;

-- Change log (SKILL.md §10.3-10.4): the one new column is logged; nothing else changes.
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
         revoked_by_user_id,revoked_at,revoke_reason,created_at,updated_at}', '{}', '{}', '{}'),
    ('link_invite',
       '{id,guardian_id,expires_at,failed_attempts,voided_at,consumed_at,consumed_by_user_id,created_by_user_id,
         created_at,updated_at}', '{code_hash}', '{}', '{}'),
    ('therapist',
       '{id,user_id,accepts_new_clients,is_active,created_at,updated_at}', '{display_name}', '{}', '{}'),
    ('meeting_link',
       '{id,therapist_id,appointment_id,updated_by_user_id,created_at,updated_at}', '{}', '{url}', '{}'),
    ('aac_screening_request',
       '{id,client_id,guardian_id,submitted_by_user_id,status,screening_appointment_id,handled_by_user_id,
         created_at,updated_at}',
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
         created_at,updated_at}', '{}', '{}', '{}'),
    ('booking_override',
       '{id,participant_id,appointment_id,rule,reason,approved_by_user_id,created_at}', '{}', '{}', '{}'),
    ('client_eligibility',
       '{id,client_id,booking_type_id,basis,granted_by_user_id,granted_at,revoked_by_user_id,revoked_at,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('client_step_done',
       '{id,client_id,booking_type_id,source,participant_id,marked_by_user_id,marked_at,created_at,updated_at}',
       '{}', '{}', '{}'),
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
         current_consent_version,updated_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),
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

-- From lfh_app the policy test runs first, so the definer upload checks (LF030/LF032) never answer a probe of a
-- seat the caller may not pay for: a parent for another family's seat, or a therapist for any seat, gets
-- exactly the error RLS would give (case 15). The office may add a proof to any seat, as itself.
-- SECURITY INVOKER on purpose.
CREATE OR REPLACE FUNCTION lfh.payment_insert_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app'
     AND NOT (NEW.uploaded_by_user_id IS NOT DISTINCT FROM lfh.actor_id()
              AND (   (lfh.actor_role() IS NOT DISTINCT FROM 'parent' AND lfh.parent_may_pay_seat(NEW.participant_id))
                   OR lfh.is_office())) THEN
    RAISE EXCEPTION 'new row violates row-level security policy for table "payment"' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- Upload checks, every login. SECURITY DEFINER: counts every row of the seat, also rows the caller can't see,
-- and reads the uploader's role. `source` follows the uploader's role, whatever the statement sent.
CREATE OR REPLACE FUNCTION lfh.payment_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_seat lfh.appointment_participant;
  v_role lfh.user_role;
BEGIN
  -- Lock order appointment -> seat (3.2a): parallel uploads for one seat, by anyone, queue here.
  SELECT a.* INTO v_appt FROM lfh.appointment a
    JOIN lfh.appointment_participant p ON p.appointment_id = a.id
    WHERE p.id = NEW.participant_id FOR UPDATE OF a;
  SELECT * INTO v_seat FROM lfh.appointment_participant WHERE id = NEW.participant_id FOR UPDATE;

  SELECT u.role INTO v_role FROM lfh.app_user u WHERE u.id = NEW.uploaded_by_user_id;
  NEW.source := CASE v_role WHEN 'parent' THEN 'portal'::lfh.payment_source
                            WHEN 'coordinator' THEN 'staff'::lfh.payment_source
                            WHEN 'admin' THEN 'staff'::lfh.payment_source END;
  IF NEW.source IS NULL THEN
    -- A therapist (or no known user) never uploads a payment proof (SKILL.md §5.24), for every login.
    RAISE EXCEPTION 'a payment proof is uploaded by the family or the clinic office' USING ERRCODE = '42501';
  END IF;
  IF NEW.status <> 'submitted' OR NEW.reviewed_by_user_id IS NOT NULL OR NEW.reviewed_at IS NOT NULL
     OR NEW.reject_reason IS NOT NULL OR NEW.withdrawn_at IS NOT NULL OR NEW.image_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'a new payment starts as submitted' USING ERRCODE = 'LF034';
  END IF;
  IF NOT v_seat.payment_required OR v_seat.status <> 'pending' OR v_appt.status = 'cancelled'
     OR EXISTS (SELECT 1 FROM lfh.payment WHERE participant_id = NEW.participant_id AND status = 'approved') THEN
    RAISE EXCEPTION 'this seat cannot take a payment' USING ERRCODE = 'LF032';
  END IF;
  -- Every status and every uploader counts, also 'withdrawn' (ADR 0047 Decision 3; WAITING §16.68 interim).
  IF (SELECT count(*) FROM lfh.payment WHERE participant_id = NEW.participant_id) >= 3 THEN
    RAISE EXCEPTION 'three proofs already sent for this seat' USING ERRCODE = 'LF030';
  END IF;
  RETURN NEW;
END $$;

-- Final states never change, for every login (LF034); `source` never changes either. Otherwise as 0005.
-- SECURITY INVOKER on purpose (current_user tells the login apart from a definer function).
CREATE OR REPLACE FUNCTION lfh.payment_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_owner_cols text[] := '{image_deleted_at,reference_no,updated_at}';
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.participant_id IS DISTINCT FROM OLD.participant_id
     OR NEW.uploaded_by_user_id IS DISTINCT FROM OLD.uploaded_by_user_id OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.method IS DISTINCT FROM OLD.method OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a payment record can''t be changed' USING ERRCODE = 'LF034';
  END IF;
  IF current_user = 'lfh_owner'
     AND (to_jsonb(NEW) - v_owner_cols) = (to_jsonb(OLD) - v_owner_cols)
     AND (NEW.reference_no IS NULL OR NEW.reference_no = OLD.reference_no)
     AND (OLD.image_deleted_at IS NULL OR NEW.image_deleted_at = OLD.image_deleted_at) THEN
    RETURN NEW;                                   -- retention / erasure only
  END IF;
  IF OLD.status <> 'submitted' THEN
    RAISE EXCEPTION 'a reviewed or withdrawn payment can''t be changed' USING ERRCODE = 'LF034';
  END IF;
  IF current_user = 'lfh_app' THEN
    IF lfh.actor_role() IS DISTINCT FROM 'parent' OR OLD.uploaded_by_user_id IS DISTINCT FROM lfh.actor_id()
       OR NEW.status <> 'withdrawn'
       OR (to_jsonb(NEW) - '{status,withdrawn_at,updated_at}'::text[])
          <> (to_jsonb(OLD) - '{status,withdrawn_at,updated_at}'::text[]) THEN
      RAISE EXCEPTION 'only the uploader may withdraw a waiting proof' USING ERRCODE = 'LF034';
    END IF;
    RETURN NEW;
  END IF;
  IF current_user = 'lfh_owner' AND NEW.status IN ('approved', 'rejected', 'withdrawn')
     AND NEW.reference_no IS NOT DISTINCT FROM OLD.reference_no
     AND NEW.image_deleted_at IS NOT DISTINCT FROM OLD.image_deleted_at THEN
    RETURN NEW;                                   -- the definer review functions (and erasure withdrawing)
  END IF;
  RAISE EXCEPTION 'payment record can''t be changed this way' USING ERRCODE = 'LF034';
END $$;

-- The office adds a proof as itself, waiting for review (DM 4.5). Parents keep payment_parent_insert; a
-- therapist has no INSERT policy (and the scope trigger refuses first, 42501).
CREATE POLICY payment_office_insert ON lfh.payment FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office())
              AND uploaded_by_user_id = (SELECT lfh.actor_id())
              AND status = 'submitted');

-- Its image, once, for a waiting payment the same office user just added. The subquery reads lfh.payment
-- under the caller's own row-level security (the office sees every payment).
CREATE POLICY payment_proof_office_insert ON lfh.payment_proof FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office())
              AND EXISTS (SELECT 1 FROM lfh.payment p
                          WHERE p.id = payment_proof.payment_id
                            AND p.uploaded_by_user_id = (SELECT lfh.actor_id())
                            AND p.status = 'submitted'));

-- ADR 0047 Decision 2: the seat's own parent learns only that the clinic added a screenshot and where it stands
-- (submitted = being checked, approved, rejected), for the latest one. Never the image, method, reference
-- number, uploader or count; nothing for anyone else (another family, a second guardian of the same child, a
-- therapist, an unknown actor: NULL). Definer: parents have no row-level access to staff-added payments.
CREATE FUNCTION lfh.staff_proof_status(p_participant_id uuid) RETURNS lfh.payment_status
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT p.status
  FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  WHERE p.participant_id = p_participant_id
    AND p.source = 'staff'
    AND lfh.actor_role() = 'parent'
    AND s.guardian_id = lfh.actor_guardian_id()
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lfh.staff_proof_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.staff_proof_status(uuid) TO lfh_app;


-- migrate:down
-- Undo: no office user can add a proof any more, and parents see nothing of a staff-added proof; parents upload
-- exactly as before 0016. Drops the new function and the two new policies, and puts back 0005's scope trigger
-- and upload checks (which don't set `source`, so its 'portal' default comes back for parent uploads).
-- Recovery note (SKILL.md §12.13, ADR 0015 Decision 1): the `source` column and its type stay, because a column
-- of a history table is never dropped, also not by an undo step. So two parts of the up section stay too:
-- audit.column_policy() keeps classifying `source` (every audited column stays classified, §10.4) and
-- payment_guard keeps refusing a change of `source`. Rows staff added stay, with their history. The up section
-- runs again on top of this (it skips the type and column that are already there).
SET LOCAL lock_timeout = '5s';

DROP FUNCTION lfh.staff_proof_status(uuid);
DROP POLICY payment_proof_office_insert ON lfh.payment_proof;
DROP POLICY payment_office_insert ON lfh.payment;
ALTER TABLE lfh.payment ALTER COLUMN source SET DEFAULT 'portal';

-- 0005's versions, unchanged.
CREATE OR REPLACE FUNCTION lfh.payment_insert_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app'
     AND NOT (lfh.actor_role() IS NOT DISTINCT FROM 'parent'
              AND NEW.uploaded_by_user_id IS NOT DISTINCT FROM lfh.actor_id()
              AND lfh.parent_may_pay_seat(NEW.participant_id)) THEN
    RAISE EXCEPTION 'new row violates row-level security policy for table "payment"' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION lfh.payment_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_seat lfh.appointment_participant;
BEGIN
  -- Lock order appointment -> seat (3.2a): parallel uploads for one seat queue here.
  SELECT a.* INTO v_appt FROM lfh.appointment a
    JOIN lfh.appointment_participant p ON p.appointment_id = a.id
    WHERE p.id = NEW.participant_id FOR UPDATE OF a;
  SELECT * INTO v_seat FROM lfh.appointment_participant WHERE id = NEW.participant_id FOR UPDATE;

  IF NEW.status <> 'submitted' OR NEW.reviewed_by_user_id IS NOT NULL OR NEW.reviewed_at IS NOT NULL
     OR NEW.reject_reason IS NOT NULL OR NEW.withdrawn_at IS NOT NULL OR NEW.image_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'a new payment starts as submitted' USING ERRCODE = 'LF034';
  END IF;
  IF NOT v_seat.payment_required OR v_seat.status <> 'pending' OR v_appt.status = 'cancelled'
     OR EXISTS (SELECT 1 FROM lfh.payment WHERE participant_id = NEW.participant_id AND status = 'approved') THEN
    RAISE EXCEPTION 'this seat cannot take a payment' USING ERRCODE = 'LF032';
  END IF;
  -- Every status counts, also 'withdrawn' (WAITING §16.68; interim: a withdrawn proof counts).
  IF (SELECT count(*) FROM lfh.payment WHERE participant_id = NEW.participant_id) >= 3 THEN
    RAISE EXCEPTION 'three proofs already sent for this seat' USING ERRCODE = 'LF030';
  END IF;
  RETURN NEW;
END $$;
