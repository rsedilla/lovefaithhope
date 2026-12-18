-- migrate:up
-- 0025 AAC screening requests, part 1 of 4: answers, steps, rules and emails (ADR 0052, ADR 0023; SKILL.md §5.21,
-- §5.31, §5.32, §8.9, §8.10, §4.2, §4.16; design/aac-requests/spec.md §2-§10; DM 1.7).
--
--   1. aac_screening_request: a version, the clinic's close reason (ADR 0023 list) and when it was closed, and the
--      screening that didn't go ahead (the old appointment, kept when the request goes back to waiting). Up to 6
--      home languages (spec §11 item 3). clinic_setting: from what age a client is a "teen" (OPEN §16.87, default 13).
--   2. One open request per child (O7): the partial unique index is built CONCURRENTLY in 0026; the insert rule below
--      gives the same answer first, and the index is the race-proof backstop.
--   3. Every step a request may take, for every writer: sent -> contacted -> booked -> done; waiting -> closed or
--      withdrawn; booked -> waiting again when the screening is cancelled or missed (O9, spec §11 item 1), keeping the
--      old appointment. Booked only with the child's live seat in an AAC Screening and a confirmed link (Decision 14).
--      What the family sent never changes from the API. The version, the closing time and who handled it are the
--      database's.
--   4. A parent's request: the database works out `for_whom` and `age_group` (spec §3.2), and refuses a request
--      for a child who can't get one (an open, done, or recently closed request; a link to oneself, O3; a client of 18
--      or over on the Manila date, Decision 3). An open request whose child turns 18 stays as it is.
--   5. The office answers through the functions of section 5. Each locks the request, then checks the actor, the
--      status and the version, so of two answers, or an answer and a withdrawal, exactly one wins.
--   6. A therapist reads a request only through their own screening appointment (spec 9.5; §4.2); a parent never
--      reads a closed one, which holds the reason (§5.31), only that it is closed (my_closed_screenings()).
--   7. Emails: closed -> the nameless `screening_update`, only while the parent still sees the child (spec AR-E1);
--      nothing for any other step. The clinic's new-request email stays queued, unsent (§16.85; the worker never
--      claims `staff_new_request`).
--   8. Withdrawing a waiting child request withdraws that child's open screening request too (Decision 13).
--   9. Erasing a guardian withdraws that guardian's own waiting requests, with no email (Decision 15). A booked one
--      stays with its appointment, whichever guardian has the seat by then; if that screening is later cancelled or
--      missed, the request ends as withdrawn instead of waiting again.
--
-- Lock order: the request row first, then whatever the step writes (appointment, seat). A child request withdrawal
-- locks the link row, then the screening request; the office's functions lock the request and only read the link,
-- so there is no cycle. Erasure (rare, one admin) writes the links and seats before the requests; if it meets a booking
-- of the same family at that moment, PostgreSQL ends one of the two and it is done again.
--
-- Locks: ADD COLUMN with no default or a constant one rewrites nothing; the CHECKs are NOT VALID here and validated in
-- 0028; the two indexes are built CONCURRENTLY in 0026 and 0027 (§12.6). Until this short transaction ends:
-- ACCESS EXCLUSIVE on aac_screening_request and clinic_setting; SHARE ROW EXCLUSIVE on lfh.appointment, taken by the
-- new foreign key previous_appointment_id, and on lfh.appointment_participant, taken by the new trigger. Bookings
-- and cancellations wait for it; reading goes on. The new column is empty, so the foreign key has nothing to check,
-- and lock_timeout ends the migration rather than queue everyone behind it.
-- Expand-then-contract (§12.4): the previous API release has no route that reads or writes screening requests.

SET LOCAL lock_timeout = '5s';

-- =========================================================================================================
-- 1. Columns, settings, CHECKs
-- =========================================================================================================
-- The ADR 0023 list (NEEDS SLP APPROVAL, spec AR-126): the family asked us to close it, we couldn't reach the family,
-- sent twice (the other request is kept), other. About the request's process only; no free text.
DO $$ BEGIN
  CREATE TYPE lfh.aac_close_reason AS ENUM ('family_asked', 'not_reached', 'duplicate', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;                         -- the down section keeps the type (§12.13)
END $$;

ALTER TABLE lfh.aac_screening_request
  ADD COLUMN IF NOT EXISTS version                 integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS close_reason            lfh.aac_close_reason,
  ADD COLUMN IF NOT EXISTS closed_at               timestamptz,
  ADD COLUMN IF NOT EXISTS previous_appointment_id uuid REFERENCES lfh.appointment (id) ON DELETE RESTRICT;

-- The down section keeps the columns and CHECKs (§12.13), so an up after a down starts from a clean definition.
ALTER TABLE lfh.aac_screening_request
  DROP CONSTRAINT IF EXISTS screening_version,
  DROP CONSTRAINT IF EXISTS screening_close_fields,
  DROP CONSTRAINT IF EXISTS screening_languages_6;
ALTER TABLE lfh.aac_screening_request
  ADD CONSTRAINT screening_version      CHECK (version >= 1) NOT VALID,
  ADD CONSTRAINT screening_close_fields CHECK (num_nonnulls(close_reason, closed_at)
                                               = CASE WHEN status = 'declined' THEN 2 ELSE 0 END) NOT VALID,
  -- The SLP's draft list has 6 choices (spec AR-21, §11 item 3). Replaces 0005's 1-to-5, a looser rule: no row
  -- that passed the old one can fail this one.
  ADD CONSTRAINT screening_languages_6  CHECK (cardinality(home_languages) BETWEEN 1 AND 6) NOT VALID;
ALTER TABLE lfh.aac_screening_request DROP CONSTRAINT IF EXISTS screening_languages;

-- Where "teen" starts (spec §3.2, OPEN §16.87 / clinic Q76): a setting, not a constant (§5.11). Adult = 18 (law).
ALTER TABLE lfh.clinic_setting ADD COLUMN IF NOT EXISTS aac_teen_from_age smallint NOT NULL DEFAULT 13;
ALTER TABLE lfh.clinic_setting DROP CONSTRAINT IF EXISTS clinic_setting_aac_teen;
ALTER TABLE lfh.clinic_setting ADD CONSTRAINT clinic_setting_aac_teen CHECK (aac_teen_from_age BETWEEN 1 AND 17) NOT VALID;

-- The worker picks the cancelled-screening line (E67a) from the request's IDs and status only (DM 1.7).
GRANT SELECT (previous_appointment_id) ON lfh.aac_screening_request TO lfh_worker;

-- The change log refuses an unclassified column (DM 3.8): 0020's version plus the columns above.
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
    ('aac_screening_request',                                                              -- 0025: four columns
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
    ('clinic_setting',                                                              -- 0025: aac_teen_from_age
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

-- =========================================================================================================
-- 2. Small internal helpers (no grant)
-- =========================================================================================================
-- Does this family still see this child in the portal: a confirmed link, or its own waiting request for a child its
-- account added (is_own_pending_submission(), for a given guardian instead of the actor). SECURITY DEFINER: reads
-- other families' links.
CREATE OR REPLACE FUNCTION lfh.guardian_sees_client(p_guardian_id uuid, p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = p_guardian_id AND l.client_id = p_client_id AND l.status = 'confirmed')
      OR EXISTS (SELECT 1 FROM lfh.guardian g JOIN lfh.client c ON c.created_by_user_id = g.user_id
                 WHERE g.id = p_guardian_id AND c.id = p_client_id
                   AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                               WHERE l.client_id = c.id AND l.guardian_id = g.id AND l.status = 'pending')
                   AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                   WHERE l.client_id = c.id AND l.status = 'confirmed')
                   AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                   WHERE l.client_id = c.id AND l.status = 'pending' AND l.guardian_id <> g.id))
$$;
REVOKE ALL ON FUNCTION lfh.guardian_sees_client(uuid, uuid) FROM PUBLIC;

-- The status of this child's seat in this appointment, when the appointment is an AAC Screening; a live seat before a
-- cancelled or missed one. NULL when the child has no seat there. With a guardian, only that family's seat counts
-- (booking); with NULL, any family's: after an erasure the seat belongs to the child's other guardian (0020).
CREATE OR REPLACE FUNCTION lfh.screening_seat(p_appointment_id uuid, p_client_id uuid, p_guardian_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT p.status::text
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id AND b.code = 'aac_screening'
  JOIN lfh.appointment_participant p ON p.appointment_id = a.id AND p.client_id = p_client_id
                                    AND (p_guardian_id IS NULL OR p.guardian_id = p_guardian_id)
  WHERE a.id = p_appointment_id
  ORDER BY p.status IN ('pending', 'confirmed', 'attended') DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lfh.screening_seat(uuid, uuid, uuid) FROM PUBLIC;

-- =========================================================================================================
-- 3. Who may ask, and the rules of every write
-- =========================================================================================================
-- Parent: may this child get a new request now (spec §2, "When AR-01 shows"; AR-12, AR-13)? The child is the
-- parent's own (linked, or their own waiting request), the relationship is not "self" (the portal form is for a
-- child, O3), the child is not 18 or over today in Manila (Decision 3, §5.32; no birth date on file counts as a
-- child; the same age() rule as the age group below), and the child has no open request, no done screening, and no request closed within the time the clinic
-- set for "Not approved" (§3.23, O10). False for everyone else and for any other child.
CREATE OR REPLACE FUNCTION lfh.aac_may_ask(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent'
    AND (lfh.can_see_client(p_client_id) OR lfh.is_own_pending_submission(p_client_id))
    AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                WHERE l.client_id = p_client_id AND l.guardian_id = lfh.actor_guardian_id()
                  AND l.status IN ('confirmed', 'pending') AND l.relationship <> 'self')
    AND NOT EXISTS (SELECT 1 FROM lfh.client c
                    WHERE c.id = p_client_id
                      AND extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, c.date_of_birth)) >= 18)
    AND NOT EXISTS (SELECT 1 FROM lfh.aac_screening_request q
                    WHERE q.client_id = p_client_id
                      AND (q.status IN ('submitted', 'under_review', 'scheduled', 'completed')
                           OR (q.status = 'declined'
                               AND q.closed_at > now() - (SELECT s.link_refused_shown FROM lfh.clinic_setting s)))), false)
$$;
REVOKE ALL ON FUNCTION lfh.aac_may_ask(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.aac_may_ask(uuid) TO lfh_app;

-- A new request starts as sent with nothing answered, for every writer. For a parent (from lfh_app) the database
-- works out who it is for and the age group, and refuses a child who can't get one. Another family's child gets the
-- policy's own error first, so no rule below answers for it (as meeting_link_scope(), 0005). SECURITY INVOKER on
-- purpose: it runs under the caller's row-level security; the definer helpers decide the rest.
CREATE OR REPLACE FUNCTION lfh.screening_insert_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_rel  lfh.guardian_relationship;
  v_dob  date;
  v_age  integer;
  v_teen smallint;
BEGIN
  IF NEW.status <> 'submitted' OR NEW.version <> 1
     OR num_nonnulls(NEW.screening_appointment_id, NEW.previous_appointment_id, NEW.close_reason, NEW.closed_at,
                     NEW.handled_by_user_id) > 0 THEN
    RAISE EXCEPTION 'a new screening request starts as sent, with nothing answered' USING ERRCODE = 'LF018';
  END IF;
  IF current_user <> 'lfh_app' OR lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN NEW;
  END IF;
  IF NOT (lfh.can_see_client(NEW.client_id) OR lfh.is_own_pending_submission(NEW.client_id))
     OR NEW.guardian_id IS DISTINCT FROM lfh.actor_guardian_id() THEN
    RAISE EXCEPTION 'new row violates row-level security policy for table "aac_screening_request"' USING ERRCODE = '42501';
  END IF;
  SELECT l.relationship INTO v_rel
  FROM lfh.guardian_client_link l
  WHERE l.client_id = NEW.client_id AND l.guardian_id = NEW.guardian_id AND l.status IN ('confirmed', 'pending')
  ORDER BY l.status = 'confirmed' DESC
  LIMIT 1;
  IF EXISTS (SELECT 1 FROM lfh.aac_screening_request q
             WHERE q.client_id = NEW.client_id AND q.status IN ('submitted', 'under_review', 'scheduled')) THEN
    RAISE EXCEPTION 'this child already has an open AAC screening request'
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'screening_one_open', TABLE = 'aac_screening_request', SCHEMA = 'lfh';
  END IF;
  IF v_rel IS NULL OR NOT lfh.aac_may_ask(NEW.client_id) THEN
    RAISE EXCEPTION 'this child can''t get a new AAC screening request now' USING ERRCODE = 'LF043';
  END IF;
  SELECT c.date_of_birth INTO v_dob FROM lfh.client c WHERE c.id = NEW.client_id;
  SELECT s.aac_teen_from_age INTO v_teen FROM lfh.clinic_setting s;
  v_age := extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, v_dob))::integer;
  NEW.for_whom := CASE WHEN v_rel IN ('mother', 'father', 'legal_guardian') THEN 'my_child' ELSE 'family_member' END;
  -- A child with no birth date on file (none a parent adds) counts as a child. No one of 18 or over gets here
  -- (aac_may_ask() above).
  NEW.age_group := CASE WHEN v_age IS NULL OR v_age < v_teen THEN 'child' ELSE 'teen' END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_insert_rules() FROM PUBLIC;
DROP TRIGGER IF EXISTS c_screening_insert_rules ON lfh.aac_screening_request;
CREATE TRIGGER c_screening_insert_rules BEFORE INSERT ON lfh.aac_screening_request
  FOR EACH ROW EXECUTE FUNCTION lfh.screening_insert_rules();

-- What the family sent: only erasure changes it (anonymise_family(), owner rights), never the API. SECURITY INVOKER on
-- purpose: it tells a direct lfh_app write from an owner function's by current_user.
CREATE OR REPLACE FUNCTION lfh.screening_answers_fixed() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app'
     AND (NEW.for_whom, NEW.age_group, NEW.communication_methods, NEW.uses_aac_tool, NEW.aac_tool_name,
          NEW.preferred_mode, NEW.home_languages, NEW.note)
         IS DISTINCT FROM (OLD.for_whom, OLD.age_group, OLD.communication_methods, OLD.uses_aac_tool,
                           OLD.aac_tool_name, OLD.preferred_mode, OLD.home_languages, OLD.note) THEN
    RAISE EXCEPTION 'what the family sent is not changed here' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_answers_fixed() FROM PUBLIC;
DROP TRIGGER IF EXISTS c_screening_answers_fixed ON lfh.aac_screening_request;
CREATE TRIGGER c_screening_answers_fixed BEFORE UPDATE ON lfh.aac_screening_request
  FOR EACH ROW EXECUTE FUNCTION lfh.screening_answers_fixed();

-- Every step a request may take, for every writer (owner functions included). SECURITY DEFINER: it reads the
-- appointment, the seat and the link of whichever family the request belongs to (§4.18).
CREATE OR REPLACE FUNCTION lfh.screening_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_seat text;
BEGIN
  IF (NEW.id, NEW.client_id, NEW.guardian_id, NEW.submitted_by_user_id, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.client_id, OLD.guardian_id, OLD.submitted_by_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'a screening request''s child, family, sender and date never change' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version OR NEW.closed_at IS DISTINCT FROM OLD.closed_at THEN
    RAISE EXCEPTION 'the version and the closing time are set by the database' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.handled_by_user_id IS DISTINCT FROM OLD.handled_by_user_id
     AND NEW.handled_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'handled_by is the signed-in office user' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.close_reason IS DISTINCT FROM OLD.close_reason AND NOT (NEW.status = 'declined' AND OLD.status <> 'declined') THEN
    RAISE EXCEPTION 'a close reason is given once, when the request is closed' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.previous_appointment_id IS DISTINCT FROM OLD.previous_appointment_id
     AND NOT (OLD.status = 'scheduled' AND NEW.status = 'under_review') THEN
    RAISE EXCEPTION 'the earlier screening is kept by the database' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.screening_appointment_id IS DISTINCT FROM OLD.screening_appointment_id
     AND NOT ((OLD.status IN ('submitted', 'under_review') AND NEW.status = 'scheduled')
              OR (OLD.status = 'scheduled' AND NEW.status = 'under_review')) THEN
    RAISE EXCEPTION 'the screening appointment changes only when it is booked or doesn''t go ahead' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'submitted' AND NEW.status = 'under_review' THEN
    NULL;                                                                   -- "Mark as contacted"
  ELSIF OLD.status IN ('submitted', 'under_review') AND NEW.status = 'scheduled' THEN
    v_seat := lfh.screening_seat(NEW.screening_appointment_id, NEW.client_id, NEW.guardian_id);
    IF v_seat IS NULL OR v_seat NOT IN ('pending', 'confirmed') OR NOT EXISTS (
         SELECT 1 FROM lfh.appointment a WHERE a.id = NEW.screening_appointment_id
           AND a.status NOT IN ('cancelled', 'completed') AND upper(a.slot) > now()) THEN
      RAISE EXCEPTION 'a booked request needs this child''s live seat in an AAC Screening still to come' USING ERRCODE = 'LF018';
    END IF;
    -- Decision 14: the parent must be able to see the appointment.
    IF NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = NEW.guardian_id
                   AND l.client_id = NEW.client_id AND l.status = 'confirmed') THEN
      RAISE EXCEPTION 'the screening is booked only for a child whose link is confirmed' USING ERRCODE = 'LF044';
    END IF;
  ELSIF OLD.status = 'scheduled' AND NEW.status = 'under_review' THEN
    -- O9 and spec §11 item 1: cancelled or missed. Only the trigger below takes this step, but the rule holds for all.
    IF NEW.screening_appointment_id IS NOT NULL
       OR NEW.previous_appointment_id IS DISTINCT FROM OLD.screening_appointment_id
       OR coalesce(lfh.screening_seat(OLD.screening_appointment_id, OLD.client_id, NULL), 'none')
          NOT IN ('cancelled', 'no_show') THEN                                           -- any guardian's seat; none = refused
      RAISE EXCEPTION 'a booked request goes back to waiting only when its screening is cancelled or missed' USING ERRCODE = 'LF018';
    END IF;
  ELSIF OLD.status = 'scheduled' AND NEW.status = 'completed' THEN
    IF lfh.screening_seat(OLD.screening_appointment_id, OLD.client_id, NULL) IS DISTINCT FROM 'attended' THEN
      RAISE EXCEPTION 'a screening is done only when it was attended' USING ERRCODE = 'LF018';
    END IF;
  ELSIF OLD.status IN ('submitted', 'under_review') AND NEW.status IN ('declined', 'withdrawn') THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'a screening request can''t go from % to %', OLD.status, NEW.status USING ERRCODE = 'LF018';
  END IF;

  -- Bookkeeping. "Mark as contacted" doesn't change the version: the request still waits, and the other tab's
  -- booking or closing is still about the same request.
  IF NOT (OLD.status = 'submitted' AND NEW.status = 'under_review') THEN
    NEW.version := OLD.version + 1;
  END IF;
  IF NEW.status = 'declined' THEN
    NEW.closed_at := now();
  END IF;
  IF coalesce(lfh.is_office(), false) AND NEW.status IN ('under_review', 'scheduled', 'declined')
     AND OLD.status <> 'scheduled' THEN
    NEW.handled_by_user_id := lfh.actor_id();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_transition() FROM PUBLIC;
DROP TRIGGER IF EXISTS c_screening_transition ON lfh.aac_screening_request;
CREATE TRIGGER c_screening_transition BEFORE UPDATE ON lfh.aac_screening_request
  FOR EACH ROW EXECUTE FUNCTION lfh.screening_transition();

-- O9 and spec §11 item 1: a cancelled or missed screening sends its request back to waiting. The old appointment is
-- kept on the row (previous_appointment_id) and in the change log. Whoever cancelled: the family, the clinic, or a
-- cancelled appointment cancelling its seats. SECURITY DEFINER: a parent's cancel reaches the request row too.
-- Decision 15: if the request's guardian has been erased, nobody is left waiting for an answer, so a second step
-- withdraws it (the first keeps the old appointment on the row). The child's other parent can then ask.
CREATE OR REPLACE FUNCTION lfh.screening_back_to_waiting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_request uuid;                                        -- at most one: screening_appointment_id is UNIQUE
BEGIN
  UPDATE lfh.aac_screening_request
  SET status = 'under_review', previous_appointment_id = screening_appointment_id, screening_appointment_id = NULL
  WHERE screening_appointment_id = NEW.appointment_id AND client_id = NEW.client_id AND status = 'scheduled'
  RETURNING id INTO v_request;
  UPDATE lfh.aac_screening_request q SET status = 'withdrawn'
  FROM lfh.guardian g
  WHERE q.id = v_request AND g.id = q.guardian_id AND g.anonymised_at IS NOT NULL;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_back_to_waiting() FROM PUBLIC;
DROP TRIGGER IF EXISTS screening_back_to_waiting ON lfh.appointment_participant;
CREATE TRIGGER screening_back_to_waiting AFTER UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW WHEN (NEW.status IN ('cancelled', 'no_show') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION lfh.screening_back_to_waiting();

-- =========================================================================================================
-- 4. A therapist reads a request only through their own screening appointment (spec 9.5; §4.2). 0007's policy also
--    let any therapist with the child on their caseload read every request for that child. A parent doesn't read a
--    closed one (it holds the reason).
-- =========================================================================================================
DROP POLICY IF EXISTS screening_therapist_select ON lfh.aac_screening_request;
CREATE POLICY screening_therapist_select ON lfh.aac_screening_request FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist'
         AND EXISTS (SELECT 1 FROM lfh.appointment a
                     WHERE a.id = aac_screening_request.screening_appointment_id
                       AND a.therapist_id = (SELECT lfh.actor_therapist_id())));

-- A parent never reads a closed row: it holds the clinic's reason (§5.31; as link_parent_select, 0020). What the card
-- shows about it comes from my_closed_screenings(): that it is closed, and until when "Closed" shows.
DROP POLICY IF EXISTS screening_parent_select ON lfh.aac_screening_request;
CREATE POLICY screening_parent_select ON lfh.aac_screening_request FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND status <> 'declined'
         AND (lfh.can_see_client(client_id) OR lfh.is_own_pending_submission(client_id)));

CREATE OR REPLACE FUNCTION lfh.my_closed_screenings() RETURNS TABLE (request_id uuid, client_id uuid, shown_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT q.id, q.client_id, q.closed_at + s.link_refused_shown
  FROM lfh.aac_screening_request q CROSS JOIN lfh.clinic_setting s
  WHERE lfh.actor_role() = 'parent' AND q.status = 'declined' AND q.closed_at > now() - s.link_refused_shown
    AND (lfh.can_see_client(q.client_id) OR lfh.is_own_pending_submission(q.client_id))
$$;
REVOKE ALL ON FUNCTION lfh.my_closed_screenings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.my_closed_screenings() TO lfh_app;

-- =========================================================================================================
-- 5. Answers. Each callable function checks the actor itself and answers the same for "not yours" and "doesn't
--    exist" (§4.16).
-- =========================================================================================================
DO $$ BEGIN
  CREATE TYPE lfh.screening_answer AS ENUM ('done', 'not_found', 'withdrawn', 'answered', 'not_linked');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Internal: locks one request for an office answer. NULL = it waits, at the version the office was looking at.
CREATE OR REPLACE FUNCTION lfh.lock_screening_request(p_id uuid, p_version integer) RETURNS lfh.screening_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_status  lfh.screening_status;
  v_version integer;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  SELECT q.status, q.version INTO v_status, v_version FROM lfh.aac_screening_request q WHERE q.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  RETURN CASE WHEN v_status = 'withdrawn' THEN 'withdrawn'
              WHEN v_status NOT IN ('submitted', 'under_review') OR v_version IS DISTINCT FROM p_version THEN 'answered'
         END::lfh.screening_answer;
END $$;
REVOKE ALL ON FUNCTION lfh.lock_screening_request(uuid, integer) FROM PUBLIC;

-- Office: may the screening be booked from this request now? Locks it until the end of the transaction, so the API
-- books the appointment while nobody else can answer, withdraw or book the same request. `done` = yes.
CREATE OR REPLACE FUNCTION lfh.screening_may_book(p_id uuid, p_version integer) RETURNS lfh.screening_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.screening_answer := lfh.lock_screening_request(p_id, p_version);
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM lfh.aac_screening_request q
                 JOIN lfh.guardian_client_link l ON l.guardian_id = q.guardian_id AND l.client_id = q.client_id
                 WHERE q.id = p_id AND l.status = 'confirmed') THEN
    RETURN 'not_linked';                                                   -- Decision 14
  END IF;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.screening_may_book(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.screening_may_book(uuid, integer) TO lfh_app;

-- Office: the request is booked with this appointment (the API made it in the same transaction). The trigger checks
-- the appointment: an AAC Screening still to come, with this child's live seat for this family.
CREATE OR REPLACE FUNCTION lfh.schedule_screening(p_id uuid, p_version integer, p_appointment_id uuid)
RETURNS lfh.screening_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.screening_answer := lfh.screening_may_book(p_id, p_version);
BEGIN
  IF v_no <> 'done' THEN
    RETURN v_no;
  END IF;
  UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = p_appointment_id WHERE id = p_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.schedule_screening(uuid, integer, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.schedule_screening(uuid, integer, uuid) TO lfh_app;

-- Office: "Mark as contacted" (spec AR-124). Twice is the same as once. No email.
CREATE OR REPLACE FUNCTION lfh.mark_screening_contacted(p_id uuid, p_version integer) RETURNS lfh.screening_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.screening_answer := lfh.lock_screening_request(p_id, p_version);
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  UPDATE lfh.aac_screening_request SET status = 'under_review' WHERE id = p_id AND status = 'submitted';
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.mark_screening_contacted(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.mark_screening_contacted(uuid, integer) TO lfh_app;

-- Office: close a waiting request with a reason from the list (§5.31, CHECK screening_close_fields).
CREATE OR REPLACE FUNCTION lfh.close_screening_request(p_id uuid, p_version integer, p_reason lfh.aac_close_reason)
RETURNS lfh.screening_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.screening_answer := lfh.lock_screening_request(p_id, p_version);
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  UPDATE lfh.aac_screening_request SET status = 'declined', close_reason = p_reason WHERE id = p_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.close_screening_request(uuid, integer, lfh.aac_close_reason) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.close_screening_request(uuid, integer, lfh.aac_close_reason) TO lfh_app;

-- Parent: withdraw an own request while it waits (O8). `answered` only for a request the clinic answered; a withdrawn
-- one, a child the parent no longer sees, another family's and an unknown ID are all `not_found`.
CREATE OR REPLACE FUNCTION lfh.withdraw_screening_request(p_id uuid) RETURNS lfh.screening_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_status lfh.screening_status;
  v_client uuid;
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN 'not_found';
  END IF;
  SELECT q.status, q.client_id INTO v_status, v_client
  FROM lfh.aac_screening_request q
  WHERE q.id = p_id AND q.guardian_id = lfh.actor_guardian_id()
  FOR UPDATE;
  IF NOT FOUND OR v_status = 'withdrawn'
     OR NOT (lfh.can_see_client(v_client) OR lfh.is_own_pending_submission(v_client)) THEN
    RETURN 'not_found';
  END IF;
  IF v_status NOT IN ('submitted', 'under_review') THEN
    RETURN 'answered';
  END IF;
  UPDATE lfh.aac_screening_request SET status = 'withdrawn' WHERE id = p_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.withdraw_screening_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.withdraw_screening_request(uuid) TO lfh_app;

-- Decision 13: withdrawing a waiting child request withdraws that child's open screening request of this family too.
-- 0020's function with the second UPDATE added.
CREATE OR REPLACE FUNCTION lfh.withdraw_own_request(p_client_id uuid) RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.link_answer := lfh.lock_own_request(p_client_id);
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  UPDATE lfh.guardian_client_link
  SET status = 'withdrawn', closed_by_user_id = lfh.actor_id(), closed_at = now()
  WHERE client_id = p_client_id AND guardian_id = lfh.actor_guardian_id() AND status = 'pending';
  UPDATE lfh.aac_screening_request                                                          -- 0025
  SET status = 'withdrawn'
  WHERE client_id = p_client_id AND guardian_id = lfh.actor_guardian_id() AND status IN ('submitted', 'under_review');
  RETURN 'done';
END $$;

-- Decision 15: erasing a guardian. 0020's function with the one UPDATE on aac_screening_request after the loop added.
CREATE OR REPLACE FUNCTION lfh.anonymise_family(p_guardian_id uuid, p_privacy_request_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g       lfh.guardian;
  v_served  boolean;
  r         record;
  v_other   uuid;
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'admin' OR NOT EXISTS (
       SELECT 1 FROM lfh.privacy_request q
       WHERE q.id = p_privacy_request_id AND q.guardian_id = p_guardian_id
         AND q.kind = 'erasure' AND q.status = 'in_progress'
         AND q.identity_checked_by_user_id IS NOT NULL) THEN
    RETURN false;                                 -- nothing done, nothing revealed
  END IF;
  SELECT * INTO v_g FROM lfh.guardian WHERE id = p_guardian_id FOR UPDATE;

  v_served := EXISTS (SELECT 1 FROM lfh.appointment_participant p WHERE p.guardian_id = p_guardian_id)
           OR EXISTS (SELECT 1 FROM lfh.telepractice_consent c WHERE c.guardian_id = p_guardian_id);

  IF NOT v_served THEN
    -- Never served: hard delete. FK RESTRICT makes this fail if any history exists.
    DELETE FROM lfh.aac_screening_request WHERE guardian_id = p_guardian_id;
    FOR r IN SELECT l.client_id FROM lfh.guardian_client_link l WHERE l.guardian_id = p_guardian_id LOOP
      DELETE FROM lfh.guardian_client_link WHERE guardian_id = p_guardian_id AND client_id = r.client_id;
      IF NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.client_id = r.client_id) THEN
        DELETE FROM lfh.client WHERE id = r.client_id;
      END IF;
    END LOOP;
    DELETE FROM lfh.link_invite WHERE guardian_id = p_guardian_id;
    IF v_g.user_id IS NOT NULL THEN
      PERFORM lfh.erase_account(v_g.user_id);
    END IF;
    DELETE FROM lfh.email_delivery_issue WHERE email = v_g.contact_email;
    UPDATE lfh.privacy_request SET guardian_id = NULL WHERE guardian_id = p_guardian_id
      AND id <> p_privacy_request_id;
    UPDATE lfh.privacy_request
    SET status = 'completed', outcome_code = 'deleted', completed_at = now(), guardian_id = NULL
    WHERE id = p_privacy_request_id;
    DELETE FROM lfh.guardian WHERE id = p_guardian_id;
    RETURN true;
  END IF;

  -- Payment images of this family's seats, and of anything its login uploaded, go first (before seats of a
  -- shared child move to the other guardian); the records stay with the reference cleared (SKILL.md §5.27).
  -- After a self-deletion user_id is already NULL, so the seats are the way to find them.
  DELETE FROM lfh.payment_proof pp USING lfh.payment pay
  WHERE pp.payment_id = pay.id
    AND (pay.uploaded_by_user_id = v_g.user_id
         OR pay.participant_id IN (SELECT p.id FROM lfh.appointment_participant p WHERE p.guardian_id = p_guardian_id));
  UPDATE lfh.payment pay SET reference_no = NULL, image_deleted_at = coalesce(pay.image_deleted_at, now())
  WHERE (pay.uploaded_by_user_id = v_g.user_id
         OR pay.participant_id IN (SELECT p.id FROM lfh.appointment_participant p WHERE p.guardian_id = p_guardian_id))
    AND (pay.reference_no IS NOT NULL OR pay.image_deleted_at IS NULL);

  FOR r IN SELECT l.client_id FROM lfh.guardian_client_link l
           WHERE l.guardian_id = p_guardian_id AND l.status <> 'revoked' LOOP
    SELECT l.guardian_id INTO v_other FROM lfh.guardian_client_link l
    WHERE l.client_id = r.client_id AND l.guardian_id <> p_guardian_id AND l.status = 'confirmed'
    ORDER BY l.confirmed_at LIMIT 1;
    IF v_other IS NULL THEN
      -- Only this family: cancel future seats, anonymise the child and screening answers.
      UPDATE lfh.appointment a SET status = 'cancelled', cancellation_reason = 'client_erased'
      FROM lfh.appointment_participant p, lfh.booking_type b
      WHERE p.appointment_id = a.id AND b.id = a.booking_type_id AND p.client_id = r.client_id
        AND b.max_clients = 1 AND NOT b.is_class
        AND a.status IN ('pending', 'tentative', 'confirmed') AND lower(a.slot) > now();
      UPDATE lfh.appointment_participant p SET status = 'cancelled'
      FROM lfh.appointment a
      WHERE a.id = p.appointment_id AND p.client_id = r.client_id
        AND p.status IN ('pending', 'confirmed', 'waitlisted') AND lower(a.slot) > now();
      DELETE FROM lfh.payment_proof pp USING lfh.payment pay, lfh.appointment_participant p
      WHERE pp.payment_id = pay.id AND pay.participant_id = p.id AND p.client_id = r.client_id;
      UPDATE lfh.payment pay SET reference_no = NULL, image_deleted_at = coalesce(pay.image_deleted_at, now())
      FROM lfh.appointment_participant p
      WHERE pay.participant_id = p.id AND p.client_id = r.client_id;
      UPDATE lfh.aac_screening_request
      SET note = NULL, aac_tool_name = NULL, home_languages = '{und}', communication_methods = '{other}'
      WHERE client_id = r.client_id;
      UPDATE lfh.client
      SET given_name = 'Erased', family_name = 'Client', preferred_name = NULL, date_of_birth = NULL,
          anonymised_at = now()
      WHERE id = r.client_id;
    ELSE
      -- Shared child: revoke only this guardian's link; this family's seats move to the remaining guardian.
      UPDATE lfh.guardian_client_link
      SET status = 'revoked', revoked_by_user_id = lfh.actor_id(), revoked_at = now(),
          revoke_reason = 'guardian_request'
      WHERE guardian_id = p_guardian_id AND client_id = r.client_id
        AND status IN ('pending', 'confirmed');                        -- 0020: a closed request keeps its answer
      UPDATE lfh.appointment_participant SET guardian_id = v_other
      WHERE guardian_id = p_guardian_id AND client_id = r.client_id;
    END IF;
  END LOOP;

  -- 0025, Decision 15: this guardian's own waiting requests leave the clinic's list and no longer stop the child's
  -- other parent asking. After the loop, so a screening it cancelled (its request waits again) is covered too. A
  -- booked one stays with its appointment; screening_back_to_waiting() ends it if that is cancelled or missed.
  UPDATE lfh.aac_screening_request SET status = 'withdrawn'
  WHERE guardian_id = p_guardian_id AND status IN ('submitted', 'under_review');

  UPDATE lfh.notification SET status = 'cancelled', payload = NULL
  WHERE recipient_guardian_id = p_guardian_id AND status = 'pending';
  DELETE FROM lfh.email_delivery_issue WHERE email = v_g.contact_email;
  IF v_g.user_id IS NOT NULL THEN
    DELETE FROM lfh.email_delivery_issue e USING lfh.app_user u WHERE u.id = v_g.user_id AND e.email = u.email;
    PERFORM lfh.erase_account(v_g.user_id);
  END IF;
  UPDATE lfh.guardian
  SET full_name = 'Erased guardian', contact_email = NULL, mobile_phone = NULL, anonymised_at = now(),
      user_id = NULL
  WHERE id = p_guardian_id;
  UPDATE lfh.privacy_request SET status = 'completed', outcome_code = 'anonymised', completed_at = now()
  WHERE id = p_privacy_request_id;
  RETURN true;
END $$;

-- =========================================================================================================
-- 6. Emails (booking-emails spec §6.8, §6.9; design/aac-requests/spec.md §10)
-- =========================================================================================================
-- A new request tells the office (staff_new_request, queued and not sent, §16.85). Closing tells the family, with the
-- nameless "there is an update" email, while the family still sees the child; nothing for any other step (booking
-- queues the usual seat email; a withdrawal is the family's own act).
CREATE OR REPLACE FUNCTION lfh.enqueue_screening() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF lfh.actor_role() = 'parent' THEN
      PERFORM lfh.enqueue_staff_new_request(NULL, NULL, NULL, NULL, NEW.id);
    END IF;
  ELSIF NEW.status = 'declined' AND OLD.status <> 'declined'
        AND EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = NEW.guardian_id AND g.user_id IS NOT NULL)
        AND lfh.guardian_sees_client(NEW.guardian_id, NEW.client_id) THEN
    PERFORM lfh.enqueue_one('screening_update', NULL, NEW.guardian_id, NULL, NULL, NULL, NULL, NULL, NEW.id, now());
  END IF;
  RETURN NULL;
END $$;

-- migrate:down
-- Removes the rules, the answers and the helpers, and puts back 0006's enqueue_screening() and 0020's
-- withdraw_own_request() and anonymise_family(). Kept on purpose: the columns, their CHECKs, the setting, both types (the close reason
-- column uses one) and the change-log policy that classifies them: they hold who closed which request, why and when,
-- and which screening didn't go ahead (§12.13); and the narrower parent and therapist read policies with
-- my_closed_screenings(): the earlier ones would show a parent the clinic's close reason, and a therapist every
-- request of a child on their caseload. The narrower languages rule stays replaced by the
-- looser one (0005's 1-to-5 could fail on a row with 6). Roll the API back first: this release calls the functions.
SET LOCAL lock_timeout = '5s';

REVOKE SELECT (previous_appointment_id) ON lfh.aac_screening_request FROM lfh_worker;

DROP TRIGGER screening_back_to_waiting ON lfh.appointment_participant;
DROP TRIGGER c_screening_transition ON lfh.aac_screening_request;
DROP TRIGGER c_screening_answers_fixed ON lfh.aac_screening_request;
DROP TRIGGER c_screening_insert_rules ON lfh.aac_screening_request;
DROP FUNCTION lfh.screening_back_to_waiting();
DROP FUNCTION lfh.screening_transition();
DROP FUNCTION lfh.screening_answers_fixed();
DROP FUNCTION lfh.screening_insert_rules();
DROP FUNCTION lfh.withdraw_screening_request(uuid);
DROP FUNCTION lfh.close_screening_request(uuid, integer, lfh.aac_close_reason);
DROP FUNCTION lfh.mark_screening_contacted(uuid, integer);
DROP FUNCTION lfh.schedule_screening(uuid, integer, uuid);
DROP FUNCTION lfh.screening_may_book(uuid, integer);
DROP FUNCTION lfh.lock_screening_request(uuid, integer);
DROP FUNCTION lfh.aac_may_ask(uuid);

CREATE OR REPLACE FUNCTION lfh.enqueue_screening() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF lfh.actor_role() = 'parent' THEN
      PERFORM lfh.enqueue_staff_new_request(NULL, NULL, NULL, NULL, NEW.id);
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    PERFORM lfh.enqueue_one('screening_update', NULL, NEW.guardian_id, NULL, NULL, NULL, NULL, NULL, NEW.id, now());
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION lfh.withdraw_own_request(p_client_id uuid) RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.link_answer := lfh.lock_own_request(p_client_id);
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  UPDATE lfh.guardian_client_link
  SET status = 'withdrawn', closed_by_user_id = lfh.actor_id(), closed_at = now()
  WHERE client_id = p_client_id AND guardian_id = lfh.actor_guardian_id() AND status = 'pending';
  RETURN 'done';
END $$;

CREATE OR REPLACE FUNCTION lfh.anonymise_family(p_guardian_id uuid, p_privacy_request_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g       lfh.guardian;
  v_served  boolean;
  r         record;
  v_other   uuid;
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'admin' OR NOT EXISTS (
       SELECT 1 FROM lfh.privacy_request q
       WHERE q.id = p_privacy_request_id AND q.guardian_id = p_guardian_id
         AND q.kind = 'erasure' AND q.status = 'in_progress'
         AND q.identity_checked_by_user_id IS NOT NULL) THEN
    RETURN false;                                 -- nothing done, nothing revealed
  END IF;
  SELECT * INTO v_g FROM lfh.guardian WHERE id = p_guardian_id FOR UPDATE;

  v_served := EXISTS (SELECT 1 FROM lfh.appointment_participant p WHERE p.guardian_id = p_guardian_id)
           OR EXISTS (SELECT 1 FROM lfh.telepractice_consent c WHERE c.guardian_id = p_guardian_id);

  IF NOT v_served THEN
    -- Never served: hard delete. FK RESTRICT makes this fail if any history exists.
    DELETE FROM lfh.aac_screening_request WHERE guardian_id = p_guardian_id;
    FOR r IN SELECT l.client_id FROM lfh.guardian_client_link l WHERE l.guardian_id = p_guardian_id LOOP
      DELETE FROM lfh.guardian_client_link WHERE guardian_id = p_guardian_id AND client_id = r.client_id;
      IF NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.client_id = r.client_id) THEN
        DELETE FROM lfh.client WHERE id = r.client_id;
      END IF;
    END LOOP;
    DELETE FROM lfh.link_invite WHERE guardian_id = p_guardian_id;
    IF v_g.user_id IS NOT NULL THEN
      PERFORM lfh.erase_account(v_g.user_id);
    END IF;
    DELETE FROM lfh.email_delivery_issue WHERE email = v_g.contact_email;
    UPDATE lfh.privacy_request SET guardian_id = NULL WHERE guardian_id = p_guardian_id
      AND id <> p_privacy_request_id;
    UPDATE lfh.privacy_request
    SET status = 'completed', outcome_code = 'deleted', completed_at = now(), guardian_id = NULL
    WHERE id = p_privacy_request_id;
    DELETE FROM lfh.guardian WHERE id = p_guardian_id;
    RETURN true;
  END IF;

  -- Payment images of this family's seats, and of anything its login uploaded, go first (before seats of a
  -- shared child move to the other guardian); the records stay with the reference cleared (SKILL.md §5.27).
  -- After a self-deletion user_id is already NULL, so the seats are the way to find them.
  DELETE FROM lfh.payment_proof pp USING lfh.payment pay
  WHERE pp.payment_id = pay.id
    AND (pay.uploaded_by_user_id = v_g.user_id
         OR pay.participant_id IN (SELECT p.id FROM lfh.appointment_participant p WHERE p.guardian_id = p_guardian_id));
  UPDATE lfh.payment pay SET reference_no = NULL, image_deleted_at = coalesce(pay.image_deleted_at, now())
  WHERE (pay.uploaded_by_user_id = v_g.user_id
         OR pay.participant_id IN (SELECT p.id FROM lfh.appointment_participant p WHERE p.guardian_id = p_guardian_id))
    AND (pay.reference_no IS NOT NULL OR pay.image_deleted_at IS NULL);

  FOR r IN SELECT l.client_id FROM lfh.guardian_client_link l
           WHERE l.guardian_id = p_guardian_id AND l.status <> 'revoked' LOOP
    SELECT l.guardian_id INTO v_other FROM lfh.guardian_client_link l
    WHERE l.client_id = r.client_id AND l.guardian_id <> p_guardian_id AND l.status = 'confirmed'
    ORDER BY l.confirmed_at LIMIT 1;
    IF v_other IS NULL THEN
      -- Only this family: cancel future seats, anonymise the child and screening answers.
      UPDATE lfh.appointment a SET status = 'cancelled', cancellation_reason = 'client_erased'
      FROM lfh.appointment_participant p, lfh.booking_type b
      WHERE p.appointment_id = a.id AND b.id = a.booking_type_id AND p.client_id = r.client_id
        AND b.max_clients = 1 AND NOT b.is_class
        AND a.status IN ('pending', 'tentative', 'confirmed') AND lower(a.slot) > now();
      UPDATE lfh.appointment_participant p SET status = 'cancelled'
      FROM lfh.appointment a
      WHERE a.id = p.appointment_id AND p.client_id = r.client_id
        AND p.status IN ('pending', 'confirmed', 'waitlisted') AND lower(a.slot) > now();
      DELETE FROM lfh.payment_proof pp USING lfh.payment pay, lfh.appointment_participant p
      WHERE pp.payment_id = pay.id AND pay.participant_id = p.id AND p.client_id = r.client_id;
      UPDATE lfh.payment pay SET reference_no = NULL, image_deleted_at = coalesce(pay.image_deleted_at, now())
      FROM lfh.appointment_participant p
      WHERE pay.participant_id = p.id AND p.client_id = r.client_id;
      UPDATE lfh.aac_screening_request
      SET note = NULL, aac_tool_name = NULL, home_languages = '{und}', communication_methods = '{other}'
      WHERE client_id = r.client_id;
      UPDATE lfh.client
      SET given_name = 'Erased', family_name = 'Client', preferred_name = NULL, date_of_birth = NULL,
          anonymised_at = now()
      WHERE id = r.client_id;
    ELSE
      -- Shared child: revoke only this guardian's link; this family's seats move to the remaining guardian.
      UPDATE lfh.guardian_client_link
      SET status = 'revoked', revoked_by_user_id = lfh.actor_id(), revoked_at = now(),
          revoke_reason = 'guardian_request'
      WHERE guardian_id = p_guardian_id AND client_id = r.client_id
        AND status IN ('pending', 'confirmed');                        -- 0020: a closed request keeps its answer
      UPDATE lfh.appointment_participant SET guardian_id = v_other
      WHERE guardian_id = p_guardian_id AND client_id = r.client_id;
    END IF;
  END LOOP;

  UPDATE lfh.notification SET status = 'cancelled', payload = NULL
  WHERE recipient_guardian_id = p_guardian_id AND status = 'pending';
  DELETE FROM lfh.email_delivery_issue WHERE email = v_g.contact_email;
  IF v_g.user_id IS NOT NULL THEN
    DELETE FROM lfh.email_delivery_issue e USING lfh.app_user u WHERE u.id = v_g.user_id AND e.email = u.email;
    PERFORM lfh.erase_account(v_g.user_id);
  END IF;
  UPDATE lfh.guardian
  SET full_name = 'Erased guardian', contact_email = NULL, mobile_phone = NULL, anonymised_at = now(),
      user_id = NULL
  WHERE id = p_guardian_id;
  UPDATE lfh.privacy_request SET status = 'completed', outcome_code = 'anonymised', completed_at = now()
  WHERE id = p_privacy_request_id;
  RETURN true;
END $$;

DROP FUNCTION lfh.screening_seat(uuid, uuid, uuid);
DROP FUNCTION lfh.guardian_sees_client(uuid, uuid);
