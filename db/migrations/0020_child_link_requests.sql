-- migrate:up
-- 0020 child link requests, part 2 of 6: answers, versions, limits and narrower access (ADR 0051, ADR 0023;
-- SKILL.md §3.22, §3.23, §4.16, §5.11, §8.8-8.10; design/my-children/spec.md §6, design/staff-dashboard/
-- child-links-spec.md §4-§6).
--
--   1. guardian_client_link: a version of what the parent sent, who closed a request and when, the clinic's reason
--      for not approving, and who confirmed the identity check of a direct link and when. No free text.
--   2. clinic_setting: how long "Not approved" and "a link ended" show, and requests per account per 24 hours.
--   3. A parent's access to a child they added ends with the request (ADR 0051 Decision 8). Before this migration
--      is_own_pending_submission() stayed true after a refusal, a withdrawal, and even after the clinic ended a
--      confirmed link, for reading AND editing the child and for screening requests.
--   4. A request is answered only through the functions below. Each locks the request, then checks the actor, the
--      status and the version, so of two answers, or an answer and a withdrawal, exactly one wins.
--   5. Emails: `link_confirmed` only to a parent who sent a request; `link_request_update` when it isn't approved;
--      nothing for a withdrawal or a duplicate.
--   6. A birth date is never in the future (Manila date).
--
-- Lock order for an existing request, every writer: the link row, then the guardian row, then the client row. A new
-- request locks the guardian row and then inserts rows nobody else can be waiting for, so there is no cycle.
--
-- Locks: ADD COLUMN with no default or a constant one rewrites nothing; the CHECKs on both tables are NOT VALID here
-- and validated in 0024; the indexes on the new columns are built CONCURRENTLY in 0021 and 0022 (§12.6).
-- guardian_client_link and clinic_setting are held only for this short transaction.
-- Expand-then-contract (§12.4): the previous API release has no route that writes links or requests, and reads only
-- confirmed links and a parent's own waiting ones, which behave as before.

SET LOCAL lock_timeout = '5s';

-- =========================================================================================================
-- 1. Columns
-- =========================================================================================================
ALTER TABLE lfh.guardian_client_link
  ADD COLUMN IF NOT EXISTS request_version             integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS closed_by_user_id           uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS closed_at                   timestamptz,
  ADD COLUMN IF NOT EXISTS refuse_reason               lfh.link_revoke_reason,
  ADD COLUMN IF NOT EXISTS identity_checked_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS identity_checked_at         timestamptz;

-- The down section keeps the columns and CHECKs (§12.13), so an up after a down starts from a clean definition.
ALTER TABLE lfh.guardian_client_link
  DROP CONSTRAINT IF EXISTS link_request_version,
  DROP CONSTRAINT IF EXISTS link_closed_fields,
  DROP CONSTRAINT IF EXISTS link_refuse_reason,
  DROP CONSTRAINT IF EXISTS link_identity_check;
ALTER TABLE lfh.guardian_client_link
  ADD CONSTRAINT link_request_version CHECK (request_version >= 1) NOT VALID,
  ADD CONSTRAINT link_closed_fields   CHECK (num_nonnulls(closed_by_user_id, closed_at)
                                             = CASE WHEN status IN ('refused', 'withdrawn', 'duplicate') THEN 2 ELSE 0 END) NOT VALID,
  -- The clinic's fixed list: entered by mistake, the family asked us to, other (child-links-spec CL-29).
  ADD CONSTRAINT link_refuse_reason   CHECK ((status = 'refused') = (refuse_reason IS NOT NULL)
                                             AND refuse_reason IS DISTINCT FROM 'custody_change') NOT VALID,
  -- The check belongs to a link that was confirmed (it stays on the row when the link ends later).
  ADD CONSTRAINT link_identity_check  CHECK (num_nonnulls(identity_checked_by_user_id, identity_checked_at) IN (0, 2)
                                             AND (identity_checked_at IS NULL OR confirmed_at IS NOT NULL)) NOT VALID;


-- Settings, not constants (§5.11; ADR 0051 Decisions 3 and 5; My children spec MC-14, MC-54). One row.
ALTER TABLE lfh.clinic_setting
  ADD COLUMN IF NOT EXISTS link_refused_shown    interval NOT NULL DEFAULT '30 days',
  ADD COLUMN IF NOT EXISTS link_ended_shown      interval NOT NULL DEFAULT '30 days',
  ADD COLUMN IF NOT EXISTS link_requests_per_day smallint NOT NULL DEFAULT 10;
ALTER TABLE lfh.clinic_setting
  DROP CONSTRAINT IF EXISTS clinic_setting_link_shown,
  DROP CONSTRAINT IF EXISTS clinic_setting_link_requests;
ALTER TABLE lfh.clinic_setting
  ADD CONSTRAINT clinic_setting_link_shown    CHECK (link_refused_shown BETWEEN interval '1 day' AND interval '366 days'
                                                     AND link_ended_shown BETWEEN interval '1 day' AND interval '366 days')
                                               NOT VALID,
  ADD CONSTRAINT clinic_setting_link_requests CHECK (link_requests_per_day BETWEEN 1 AND 100) NOT VALID;

-- The change log refuses an unclassified column (DM 3.8): 0016's version plus the columns above.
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
         current_consent_version,link_refused_shown,link_ended_shown,link_requests_per_day,updated_by_user_id,
         created_at,updated_at}', '{}', '{}', '{}'),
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
-- 2. Access: a parent sees a child they added only while their own request waits
-- =========================================================================================================
-- Used by client_select, client_parent_update, screening_parent_select and screening_parent_insert (0007). Needs an
-- own WAITING request: false after a refusal, a withdrawal, a duplicate close, an ended link or an expired request.
CREATE OR REPLACE FUNCTION lfh.is_own_pending_submission(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent' AND EXISTS (
    SELECT 1 FROM lfh.client c
    WHERE c.id = p_client_id AND c.created_by_user_id = lfh.actor_id()
      AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                  WHERE l.client_id = c.id AND l.status = 'pending' AND l.guardian_id = lfh.actor_guardian_id())
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                      WHERE l.client_id = c.id AND l.status = 'confirmed')
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                      WHERE l.client_id = c.id AND l.status = 'pending'
                        AND l.guardian_id IS DISTINCT FROM lfh.actor_guardian_id())), false)
$$;

-- Used only by link_parent_insert: the actor added this child and nobody ever asked for a link to it. Without the
-- second half a parent could open a new request on a refused or ended child and read it again.
CREATE OR REPLACE FUNCTION lfh.client_created_by_actor(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() IS NOT NULL AND EXISTS (
    SELECT 1 FROM lfh.client c WHERE c.id = p_client_id AND c.created_by_user_id = lfh.actor_id()
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.client_id = c.id)), false)
$$;

-- A parent reads only waiting and confirmed rows of their own: a closed or ended row holds the clinic's reason.
-- What the list shows about those comes from my_refused_requests() and my_link_ended().
DROP POLICY link_parent_select ON lfh.guardian_client_link;
CREATE POLICY link_parent_select ON lfh.guardian_client_link FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id())
         AND status IN ('pending', 'confirmed'));

-- =========================================================================================================
-- 3. Guards and rules on every write
-- =========================================================================================================
-- From lfh_app nobody changes a waiting or closed request directly, parents included; the functions of section 4 are
-- the only way (they run as the owner, so this guard lets them pass). SECURITY INVOKER on purpose.
CREATE OR REPLACE FUNCTION lfh.link_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND (NEW.request_version <> 1
                           OR num_nonnulls(NEW.closed_by_user_id, NEW.closed_at, NEW.refuse_reason,
                                           NEW.identity_checked_by_user_id, NEW.identity_checked_at) > 0) THEN
    RAISE EXCEPTION 'version, answer and identity check are set by the database' USING ERRCODE = 'LF018';
  END IF;
  IF lfh.actor_role() = 'parent' THEN
    IF TG_OP <> 'INSERT' OR NEW.status <> 'pending' OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL
       OR NEW.revoked_by_user_id IS NOT NULL OR NEW.revoked_at IS NOT NULL OR NEW.revoke_reason IS NOT NULL THEN
      RAISE EXCEPTION 'parents may only request a link' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT coalesce(lfh.is_office(), false) THEN
    RAISE EXCEPTION 'links are managed by the clinic office' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status NOT IN ('pending', 'confirmed', 'revoked') THEN
    RAISE EXCEPTION 'a request is closed only by its answer' USING ERRCODE = 'LF018';
  END IF;
  -- A link the office makes is the office's own: it never names someone else as the one who asked. Otherwise the
  -- office could make a row that looks like a parent's request and answer it (lock_link_request()), linking a child
  -- the clinic holds with no request from that parent (§3.22).
  IF TG_OP = 'INSERT' AND NEW.requested_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'a link the office makes is requested by the office user' USING ERRCODE = 'LF018';
  END IF;
  -- A child the clinic already holds is linked to a parent with an account only from that parent's request, with the
  -- identity check (SKILL.md §3.22). The one child it does not hold yet is the one this office user makes in this same
  -- transaction: now() is the transaction's start, and lfh_app can't write another created_at (client_created_now(),
  -- and no UPDATE grant on it). A family without an account: link and invite, as before (§3.20).
  IF TG_OP = 'INSERT'
     AND EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = NEW.guardian_id AND g.user_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM lfh.client c WHERE c.id = NEW.client_id AND c.created_at = now()
                     AND c.created_by_user_id = lfh.actor_id()) THEN
    RAISE EXCEPTION 'a parent with an account is linked to this child through their request' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.guardian_id IS DISTINCT FROM OLD.guardian_id OR NEW.client_id IS DISTINCT FROM OLD.client_id
                           OR NEW.requested_by_user_id IS DISTINCT FROM OLD.requested_by_user_id) THEN
    RAISE EXCEPTION 'a link''s guardian, client and requester never change' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('refused', 'withdrawn', 'duplicate') THEN
    RAISE EXCEPTION 'a closed request stays closed' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'a waiting request is answered through its functions' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed')
     AND NEW.confirmed_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'confirmed_by is the confirming office user' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status = 'revoked' AND (TG_OP = 'INSERT' OR OLD.status <> 'revoked')
     AND NEW.revoked_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'revoked_by is the revoking office user' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'revoked' AND NEW.status <> 'revoked' THEN
    RAISE EXCEPTION 'a revoked link stays revoked; create a new one' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;

-- Seconds until this parent may send another request; 0 = now (ADR 0051 Decision 5). Counts every request of the
-- account in the last 24 hours, withdrawn ones included; a direct link made by the clinic is not a request.
CREATE FUNCTION lfh.child_request_wait() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((
    SELECT greatest(ceil(extract(epoch FROM l.created_at + interval '24 hours' - now())), 1)::integer
    FROM lfh.guardian_client_link l
    WHERE lfh.actor_role() = 'parent' AND l.requested_by_user_id = lfh.actor_id()
      AND l.identity_checked_at IS NULL AND l.created_at > now() - interval '24 hours'
    ORDER BY l.created_at DESC
    OFFSET (SELECT s.link_requests_per_day - 1 FROM lfh.clinic_setting s) LIMIT 1), 0)
$$;
REVOKE ALL ON FUNCTION lfh.child_request_wait() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.child_request_wait() TO lfh_app;

-- The limit itself. The guardian row is locked first, so requests sent at the same moment are counted one by one.
-- A row that isn't this parent's own request is left to the policy, which refuses it (42501).
CREATE FUNCTION lfh.link_request_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF lfh.actor_role() = 'parent' AND NEW.status = 'pending'
     AND NEW.requested_by_user_id = lfh.actor_id() AND NEW.guardian_id = lfh.actor_guardian_id() THEN
    PERFORM 1 FROM lfh.guardian g WHERE g.id = NEW.guardian_id FOR NO KEY UPDATE;
    IF lfh.child_request_wait() > 0 THEN
      RAISE EXCEPTION 'too many child link requests in 24 hours' USING ERRCODE = 'LF041';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.link_request_limit() FROM PUBLIC;
CREATE TRIGGER b_link_request_limit BEFORE INSERT ON lfh.guardian_client_link
  FOR EACH ROW EXECUTE FUNCTION lfh.link_request_limit();

-- Every change to what the parent sent, whoever makes it, gives the waiting request a new version, so an answer to
-- the old details is refused. The UPDATE waits for an answer that holds the request and then looks again: if it was
-- answered meanwhile, a parent's edit fails as a whole and never reaches the clinic's record (LF042).
CREATE FUNCTION lfh.link_request_new_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_n integer;
BEGIN
  UPDATE lfh.guardian_client_link SET request_version = request_version + 1
  WHERE client_id = NEW.id AND status = 'pending';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 AND lfh.actor_role() = 'parent' THEN
    RAISE EXCEPTION 'this request no longer waits' USING ERRCODE = 'LF042';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.link_request_new_version() FROM PUBLIC;
CREATE TRIGGER link_request_new_version AFTER UPDATE OF given_name, family_name, preferred_name, date_of_birth ON lfh.client
  FOR EACH ROW WHEN ((OLD.given_name, OLD.family_name, OLD.preferred_name, OLD.date_of_birth)
                     IS DISTINCT FROM (NEW.given_name, NEW.family_name, NEW.preferred_name, NEW.date_of_birth))
  EXECUTE FUNCTION lfh.link_request_new_version();

-- No birth date after today in Manila, for every writer. A CHECK can't use now() safely (DM 3.9).
CREATE FUNCTION lfh.client_dob_not_future() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.date_of_birth > (now() AT TIME ZONE 'Asia/Manila')::date THEN
    RAISE EXCEPTION 'a birth date is not in the future'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'client_dob_not_future', TABLE = 'client', SCHEMA = 'lfh';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.client_dob_not_future() FROM PUBLIC;
CREATE TRIGGER b_client_dob_not_future BEFORE INSERT OR UPDATE OF date_of_birth ON lfh.client
  FOR EACH ROW EXECUTE FUNCTION lfh.client_dob_not_future();

-- created_at of a child is the database's from lfh_app, whose INSERT grant covers the whole table: link_guard() trusts it.
CREATE FUNCTION lfh.client_created_now() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app' AND NEW.created_at IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'created_at is set by the database' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.client_created_now() FROM PUBLIC;
CREATE TRIGGER b_client_created_now BEFORE INSERT ON lfh.client
  FOR EACH ROW EXECUTE FUNCTION lfh.client_created_now();

-- =========================================================================================================
-- 4. Answers and reads. Each callable function checks the actor itself and answers the same for "not yours" and
--    "doesn't exist" (§4.16).
-- =========================================================================================================
CREATE TYPE lfh.link_answer AS ENUM ('done', 'not_found', 'changed', 'withdrawn', 'answered', 'match_found',
                                     'check_required', 'record_not_found', 'already_linked');

-- "The same full name", ignoring capitals and extra spaces (child-links-spec §1, §4). Text in, text out.
CREATE OR REPLACE FUNCTION lfh.child_name_key(p_given text, p_family text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT lower(regexp_replace(btrim(normalize(coalesce(p_given, '') || ' ' || coalesce(p_family, ''), NFC)), '\s+', ' ', 'g'))
$$;
REVOKE ALL ON FUNCTION lfh.child_name_key(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.child_name_key(text, text) TO lfh_app;

-- How long a waiting request is kept (placeholder, WAITING §16.27; DM 6.1): run_retention() deletes by it, and the
-- office list says "Answer by". Changing it is a reviewed migration, like the other periods.
CREATE OR REPLACE FUNCTION lfh.link_request_kept() RETURNS interval
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$ SELECT interval '90 days' $$;
REVOKE ALL ON FUNCTION lfh.link_request_kept() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.link_request_kept() TO lfh_app;

-- Office: does the clinic hold this child, as opposed to a child who exists only as a parent's request (waiting,
-- refused, withdrawn, closed or expired)?
CREATE FUNCTION lfh.clinic_holds_client(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.is_office() AND EXISTS (
    SELECT 1 FROM lfh.client c JOIN lfh.app_user u ON u.id = c.created_by_user_id
    WHERE c.id = p_client_id AND c.anonymised_at IS NULL
      AND (u.role <> 'parent'
           OR EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.client_id = c.id AND l.confirmed_at IS NOT NULL)
           OR EXISTS (SELECT 1 FROM lfh.appointment_participant p WHERE p.client_id = c.id))), false)
$$;
REVOKE ALL ON FUNCTION lfh.clinic_holds_client(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.clinic_holds_client(uuid) TO lfh_app;

-- Office: the children the clinic holds with the same full name and birth date as this one (ADR 0023). Never called
-- on a parent route, and empty for everyone else.
CREATE FUNCTION lfh.possible_matches(p_client_id uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT m.id FROM lfh.client c
  JOIN lfh.client m ON m.date_of_birth = c.date_of_birth AND m.id <> c.id
   AND lfh.child_name_key(m.given_name, m.family_name) = lfh.child_name_key(c.given_name, c.family_name)
  WHERE lfh.is_office() AND c.id = p_client_id AND lfh.clinic_holds_client(m.id)
$$;
REVOKE ALL ON FUNCTION lfh.possible_matches(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.possible_matches(uuid) TO lfh_app;

-- Internal: locks one request for an office answer. NULL = it waits, at the version the office was looking at.
CREATE FUNCTION lfh.lock_link_request(p_link_id uuid, p_version integer) RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_status  lfh.link_status;
  v_version integer;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  -- A request is a row the guardian's own account asked for, for a child that account added; after an account is
  -- deleted there is nobody to answer.
  SELECT l.status, l.request_version INTO v_status, v_version
  FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id JOIN lfh.client c ON c.id = l.client_id
  WHERE l.id = p_link_id AND l.requested_by_user_id = g.user_id AND c.created_by_user_id = l.requested_by_user_id
  FOR UPDATE OF l;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  RETURN CASE WHEN v_status = 'withdrawn' THEN 'withdrawn'
              WHEN v_status <> 'pending' THEN 'answered'
              WHEN v_version IS DISTINCT FROM p_version THEN 'changed' END::lfh.link_answer;
END $$;
REVOKE ALL ON FUNCTION lfh.lock_link_request(uuid, integer) FROM PUBLIC;

-- Office: confirm as a new child. p_different: the matching records the office looked at and said are another child
-- (CL-53); any other match stops it (CL-69). The advisory lock makes two confirms of the same name and birth date run
-- one after the other, so the second one sees the first one's record.
CREATE FUNCTION lfh.confirm_link_request(p_link_id uuid, p_version integer, p_different uuid[]) RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no     lfh.link_answer := lfh.lock_link_request(p_link_id, p_version);
  v_client lfh.client;
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  SELECT c.* INTO v_client FROM lfh.client c JOIN lfh.guardian_client_link l ON l.client_id = c.id WHERE l.id = p_link_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'lfh.child:' || coalesce(v_client.date_of_birth::text, '') || ':' || lfh.child_name_key(v_client.given_name, v_client.family_name), 0));
  IF EXISTS (SELECT 1 FROM lfh.possible_matches(v_client.id) m WHERE m <> ALL (coalesce(p_different, '{}'::uuid[]))) THEN
    RETURN 'match_found';
  END IF;
  UPDATE lfh.guardian_client_link
  SET status = 'confirmed', confirmed_by_user_id = lfh.actor_id(), confirmed_at = now()
  WHERE id = p_link_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.confirm_link_request(uuid, integer, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.confirm_link_request(uuid, integer, uuid[]) TO lfh_app;

-- Office: the direct link (ADR 0051 Decisions 6 and 7). One function, so the new link, the closed request and the
-- queued email commit together or not at all. The new link keeps who checked the parent and when, next to who linked.
CREATE FUNCTION lfh.link_request_to_client(p_link_id uuid, p_version integer, p_client_id uuid,
                                           p_identity_checked boolean) RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no  lfh.link_answer := lfh.lock_link_request(p_link_id, p_version);
  v_req lfh.guardian_client_link;
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  IF p_identity_checked IS NOT TRUE THEN
    RETURN 'check_required';
  END IF;
  SELECT * INTO v_req FROM lfh.guardian_client_link WHERE id = p_link_id;
  IF p_client_id IS NOT DISTINCT FROM v_req.client_id OR NOT lfh.clinic_holds_client(p_client_id) THEN
    RETURN 'record_not_found';
  END IF;
  -- One direct link per family at a time, so the next check can't miss one being made now.
  PERFORM 1 FROM lfh.guardian g WHERE g.id = v_req.guardian_id FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = v_req.guardian_id
             AND l.client_id = p_client_id AND l.status IN ('pending', 'confirmed')) THEN
    RETURN 'already_linked';
  END IF;
  INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id,
                                        confirmed_by_user_id, confirmed_at, identity_checked_by_user_id, identity_checked_at)
  VALUES (v_req.guardian_id, p_client_id, v_req.relationship, 'confirmed', v_req.requested_by_user_id,
          lfh.actor_id(), now(), lfh.actor_id(), now());
  UPDATE lfh.guardian_client_link
  SET status = 'duplicate', closed_by_user_id = lfh.actor_id(), closed_at = now()
  WHERE id = p_link_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.link_request_to_client(uuid, integer, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.link_request_to_client(uuid, integer, uuid, boolean) TO lfh_app;

-- Office: don't approve, with a reason from the fixed list (CHECK link_refuse_reason).
CREATE FUNCTION lfh.refuse_link_request(p_link_id uuid, p_version integer, p_reason lfh.link_revoke_reason)
RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_no lfh.link_answer := lfh.lock_link_request(p_link_id, p_version);
BEGIN
  IF v_no IS NOT NULL THEN
    RETURN v_no;
  END IF;
  UPDATE lfh.guardian_client_link
  SET status = 'refused', refuse_reason = p_reason, closed_by_user_id = lfh.actor_id(), closed_at = now()
  WHERE id = p_link_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.refuse_link_request(uuid, integer, lfh.link_revoke_reason) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.refuse_link_request(uuid, integer, lfh.link_revoke_reason) TO lfh_app;

-- Parent: locks the own request for this child before an edit or a withdrawal. NULL = it waits. `answered` only for a
-- request the clinic answered; a withdrawn one, an ended link, another family's and an unknown ID are all `not_found`.
CREATE FUNCTION lfh.lock_own_request(p_client_id uuid) RETURNS lfh.link_answer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_status lfh.link_status;
BEGIN
  SELECT l.status INTO v_status
  FROM lfh.guardian_client_link l
  WHERE l.client_id = p_client_id AND l.guardian_id = lfh.actor_guardian_id() AND l.requested_by_user_id = lfh.actor_id()
    AND l.identity_checked_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  RETURN CASE WHEN v_status IN ('withdrawn', 'revoked') THEN 'not_found'
              WHEN v_status <> 'pending' THEN 'answered' END::lfh.link_answer;
END $$;
REVOKE ALL ON FUNCTION lfh.lock_own_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.lock_own_request(uuid) TO lfh_app;

CREATE FUNCTION lfh.withdraw_own_request(p_client_id uuid) RETURNS lfh.link_answer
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
REVOKE ALL ON FUNCTION lfh.withdraw_own_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.withdraw_own_request(uuid) TO lfh_app;

-- Parent: the names to show as "Not approved" (MC-11): own refused requests, for the time the clinic set, until that
-- child is linked. The name only, as the parent typed it; never the date, the reason or who answered.
CREATE FUNCTION lfh.my_refused_requests() RETURNS TABLE (request_id uuid, shown_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT DISTINCT ON (c.date_of_birth, lfh.child_name_key(c.given_name, c.family_name))
         l.id, coalesce(c.preferred_name, c.given_name)
  FROM lfh.guardian_client_link l
  JOIN lfh.client c ON c.id = l.client_id
  CROSS JOIN lfh.clinic_setting s
  WHERE l.guardian_id = lfh.actor_guardian_id() AND l.status = 'refused' AND c.anonymised_at IS NULL
    AND l.closed_at > now() - s.link_refused_shown
    AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link k JOIN lfh.client d ON d.id = k.client_id
                    WHERE k.guardian_id = l.guardian_id AND k.status = 'confirmed' AND d.date_of_birth = c.date_of_birth
                      AND lfh.child_name_key(d.given_name, d.family_name) = lfh.child_name_key(c.given_name, c.family_name))
  ORDER BY c.date_of_birth, lfh.child_name_key(c.given_name, c.family_name), l.closed_at DESC
$$;
REVOKE ALL ON FUNCTION lfh.my_refused_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.my_refused_requests() TO lfh_app;

-- Parent: did the clinic end one of my links lately (MC-14)? Yes or no, never which child; never for a link the parent
-- ended, and not when that child is linked again.
CREATE FUNCTION lfh.my_link_ended() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM lfh.guardian_client_link l CROSS JOIN lfh.clinic_setting s
    WHERE l.guardian_id = lfh.actor_guardian_id() AND l.status = 'revoked' AND l.confirmed_at IS NOT NULL
      AND l.revoked_at > now() - s.link_ended_shown AND l.revoked_by_user_id <> lfh.actor_id()
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link k
                      WHERE k.guardian_id = l.guardian_id AND k.client_id = l.client_id AND k.status = 'confirmed'))
$$;
REVOKE ALL ON FUNCTION lfh.my_link_ended() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.my_link_ended() TO lfh_app;

-- =========================================================================================================
-- 5. Emails (booking-emails spec §6.7, §6.8; SKILL.md §8.9, §8.10)
-- =========================================================================================================
CREATE OR REPLACE FUNCTION lfh.enqueue_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' AND lfh.actor_role() = 'parent' THEN
    PERFORM lfh.enqueue_staff_new_request(NULL, NULL, NULL, NEW.id, NULL);
  END IF;
  -- Only a parent who sent a request gets an answer: not a family linked by invite or added by staff.
  IF NEW.status IN ('confirmed', 'refused') AND (TG_OP = 'INSERT' OR OLD.status <> NEW.status)
     AND EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = NEW.guardian_id AND g.user_id = NEW.requested_by_user_id) THEN
    PERFORM lfh.enqueue_one(CASE NEW.status WHEN 'confirmed' THEN 'link_confirmed' ELSE 'link_request_update' END::lfh.notification_kind,
                            NULL, NEW.guardian_id, NULL, NULL, NULL, NULL, NEW.id, NULL, now());
  END IF;
  -- A link that ended before its email went out: the email would no longer be true.
  IF TG_OP = 'UPDATE' AND OLD.status = 'confirmed' AND NEW.status <> 'confirmed' THEN
    UPDATE lfh.notification SET status = 'cancelled', payload = NULL
    WHERE link_id = NEW.id AND kind = 'link_confirmed' AND status = 'pending';
  END IF;
  RETURN NULL;
END $$;

-- `link_confirmed` rows queued before this migration for links no parent asked for. Nothing sent them so far; the
-- worker of this release would.
UPDATE lfh.notification n SET status = 'cancelled', payload = NULL
WHERE n.kind = 'link_confirmed' AND n.status = 'pending'
  AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
                  WHERE l.id = n.link_id AND g.user_id = l.requested_by_user_id);

-- =========================================================================================================
-- 6. Erasure and retention: 0007's functions, with the changes marked 0020
-- =========================================================================================================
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

CREATE OR REPLACE FUNCTION lfh.run_retention() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_clients uuid[];
BEGIN
  IF session_user <> 'lfh_worker' THEN
    RETURN;
  END IF;
  -- Operational rows.
  DELETE FROM lfh.user_session WHERE idle_expires_at < now() OR absolute_expires_at < now();
  DELETE FROM lfh.auth_code WHERE greatest(expires_at, coalesce(consumed_at, expires_at)) < now() - interval '24 hours';
  DELETE FROM lfh.idempotency_key WHERE expires_at < now();
  DELETE FROM lfh.link_invite
  WHERE greatest(expires_at, coalesce(consumed_at, expires_at), coalesce(voided_at, expires_at))
        < now() - interval '30 days';
  UPDATE lfh.notification SET status = 'cancelled', payload = NULL                 -- codes expire (15 min)
  WHERE status = 'pending' AND payload IS NOT NULL AND created_at < now() - interval '1 day';
  UPDATE lfh.notification SET payload = NULL WHERE status = 'failed' AND payload IS NOT NULL;
  DELETE FROM lfh.notification WHERE status IN ('sent', 'cancelled') AND updated_at < now() - interval '30 days';
  DELETE FROM lfh.notification WHERE status = 'failed' AND updated_at < now() - interval '90 days';
  DELETE FROM lfh.push_subscription WHERE coalesce(last_success_at, created_at) < now() - interval '90 days';
  DELETE FROM lfh.email_delivery_issue WHERE last_seen_at < now() - interval '1 year';
  -- Payment images: placeholder 90 days after review or withdrawal (WAITING §16.59). The record stays.
  WITH gone AS (
    DELETE FROM lfh.payment_proof pp USING lfh.payment p
    WHERE pp.payment_id = p.id AND p.status <> 'submitted'
      AND coalesce(p.reviewed_at, p.withdrawn_at, p.updated_at) < now() - interval '90 days'
    RETURNING pp.payment_id)
  UPDATE lfh.payment p SET image_deleted_at = now() FROM gone WHERE p.id = gone.payment_id;
  -- Never-started relationships: pending links after 90 days; waitlisted seats 30 days after a past class.
  -- 0020: the child's details a parent typed go with their request, when nothing else in the clinic's records names
  -- the child (WAITING §16.27).
  WITH gone AS (
    DELETE FROM lfh.guardian_client_link
    WHERE status = 'pending' AND created_at < now() - lfh.link_request_kept()
    RETURNING client_id)
  SELECT array_agg(client_id) INTO v_clients FROM gone;
  DELETE FROM lfh.client c
  USING lfh.app_user u
  WHERE c.id = ANY (v_clients) AND u.id = c.created_by_user_id AND u.role = 'parent'
    AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.client_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant p WHERE p.client_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.aac_screening_request q WHERE q.client_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.telepractice_consent t WHERE t.client_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.client_eligibility e WHERE e.client_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.client_step_done d WHERE d.client_id = c.id);
  -- A seat with history rows pointing at it (an override, a step done, a payment) is kept: one such row must
  -- never make the whole nightly run fail (guardian finding 4; FKs are ON DELETE RESTRICT).
  DELETE FROM lfh.appointment_participant p
  WHERE p.status = 'waitlisted' AND upper(p.slot) < now() - interval '30 days'
    AND NOT EXISTS (SELECT 1 FROM lfh.booking_override o WHERE o.participant_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.client_step_done d WHERE d.participant_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM lfh.payment pay WHERE pay.participant_id = p.id);
  DELETE FROM lfh.privacy_request
  WHERE status IN ('completed', 'refused') AND completed_at < now() - interval '5 years';
  -- Audit tables: the only DELETE block_mutation() allows (owner rights + lfh_worker session + flag, 3.8).
  PERFORM set_config('audit.retention_purge', 'on', true);
  DELETE FROM audit.auth_event WHERE occurred_at < now() - interval '1 year';
  DELETE FROM audit.access_log WHERE occurred_at < now() - interval '5 years';
  PERFORM set_config('audit.retention_purge', 'off', true);
END $$;

-- migrate:down
-- Removes the answers, the limit, the version and the birth date rule, and puts back 0003's link_guard() and 0006's
-- enqueue_link(). Kept on purpose:
--   * the columns, their CHECKs and settings, and the change-log policy that classifies them (the indexes are 0021's
--     and 0022's, and their downs remove them): they hold
--     who answered which request (SKILL.md §12.13);
--   * the narrower is_own_pending_submission(), client_created_by_actor() and link_parent_select: the earlier ones
--     would give a parent a refused child's details back;
--   * anonymise_family() and run_retention(), which must know closed requests, and the two small functions they and
--     the checks use (link_request_kept(), child_name_key()). Every earlier API release works with them.
-- Roll the API back first: this release calls the removed functions.
SET LOCAL lock_timeout = '5s';

DROP TRIGGER b_client_created_now ON lfh.client;
DROP TRIGGER b_client_dob_not_future ON lfh.client;
DROP TRIGGER link_request_new_version ON lfh.client;
DROP TRIGGER b_link_request_limit ON lfh.guardian_client_link;
DROP FUNCTION lfh.client_created_now();
DROP FUNCTION lfh.client_dob_not_future();
DROP FUNCTION lfh.link_request_new_version();
DROP FUNCTION lfh.link_request_limit();
DROP FUNCTION lfh.child_request_wait();
DROP FUNCTION lfh.my_link_ended();
DROP FUNCTION lfh.my_refused_requests();
DROP FUNCTION lfh.withdraw_own_request(uuid);
DROP FUNCTION lfh.lock_own_request(uuid);
DROP FUNCTION lfh.refuse_link_request(uuid, integer, lfh.link_revoke_reason);
DROP FUNCTION lfh.link_request_to_client(uuid, integer, uuid, boolean);
DROP FUNCTION lfh.confirm_link_request(uuid, integer, uuid[]);
DROP FUNCTION lfh.lock_link_request(uuid, integer);
DROP FUNCTION lfh.possible_matches(uuid);
DROP FUNCTION lfh.clinic_holds_client(uuid);
DROP TYPE lfh.link_answer;

CREATE OR REPLACE FUNCTION lfh.link_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  IF v_role = 'parent' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status <> 'pending' OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL
         OR NEW.revoked_by_user_id IS NOT NULL OR NEW.revoked_at IS NOT NULL OR NEW.revoke_reason IS NOT NULL THEN
        RAISE EXCEPTION 'parents may only request a link' USING ERRCODE = 'LF018';
      END IF;
    ELSIF NOT (OLD.status = 'pending' AND NEW.status = 'revoked'
               AND NEW.revoked_by_user_id = lfh.actor_id() AND NEW.revoke_reason = 'guardian_request'
               AND (to_jsonb(NEW) - '{status,revoked_by_user_id,revoked_at,revoke_reason,updated_at}'::text[])
                   = (to_jsonb(OLD) - '{status,revoked_by_user_id,revoked_at,revoke_reason,updated_at}'::text[])) THEN
      RAISE EXCEPTION 'parents may only withdraw their own pending request' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT lfh.is_office() THEN
    RAISE EXCEPTION 'links are managed by the clinic office' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.guardian_id IS DISTINCT FROM OLD.guardian_id OR NEW.client_id IS DISTINCT FROM OLD.client_id
                           OR NEW.requested_by_user_id IS DISTINCT FROM OLD.requested_by_user_id) THEN
    RAISE EXCEPTION 'a link''s guardian, client and requester never change' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed')
     AND NEW.confirmed_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'confirmed_by is the confirming office user' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status = 'revoked' AND (TG_OP = 'INSERT' OR OLD.status <> 'revoked')
     AND NEW.revoked_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'revoked_by is the revoking office user' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'revoked' AND NEW.status <> 'revoked' THEN
    RAISE EXCEPTION 'a revoked link stays revoked; create a new one' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION lfh.enqueue_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' AND lfh.actor_role() = 'parent' THEN
    PERFORM lfh.enqueue_staff_new_request(NULL, NULL, NULL, NEW.id, NULL);
  END IF;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') THEN
    PERFORM lfh.enqueue_one('link_confirmed', NULL, NEW.guardian_id, NULL, NULL, NULL, NULL, NEW.id, NULL, now());
  END IF;
  RETURN NULL;
END $$;
