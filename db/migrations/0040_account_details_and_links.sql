-- migrate:up
-- 0040 account details and link fixes, part 3 of 4 (ADR 0055; SKILL.md §3.17, §3.18, §3.19, §3.24, §4.4, §4.16, §4.20,
-- §5.32, §5.34, §7.10, §8.2, §8.25, §10.3, §12.13; cases 1, 3, 8, 9, 10, 12, 14).
--
--   1. guardian.phone_changed_by_parent_at: when the parent last changed their own phone (Decision 5). Set only by
--      change_own_phone(); no login has a grant on it. The office reads it through phone_changed_by_parent().
--   2. audit.column_policy(): the new column is logged (a date, no personal value; §10.4).
--   3. CHECKs on lfh.notification, NOT VALID (validated by 0041): `details_changed_notice` goes to an account, by email
--      only, and holds no payload and no code (Decision 4: no old or new value can be in it; case 14).
--   4. An ended link stops every email and push about that client to that person (§8.25, Decision 6):
--      - link_ended(guardian, client): the pair had a link and it was ended (`revoked`), with no confirmed link now;
--      - at queue time: enqueue_one(), which every family notice of every internal trigger goes through, queues
--        nothing for such a pair. It first takes a share lock on the pair's confirmed link, so end_link() waits for a
--        notice being queued at that moment and cancels it, or the notice sees the link ended (two at once);
--      - when a link ends, whoever ends it: the person's pending notices about that client are cancelled, and their
--        waiting AAC screening requests for that client are withdrawn (Decision 14, §5.32), by an AFTER trigger;
--      - a booked screening of theirs that is later cancelled or missed is withdrawn instead of waiting again
--        (screening_back_to_waiting(), as for an erased guardian, 0025);
--      - at send time: meeting_link_for_notification() returns nothing for them, and the worker asks
--        notification_link_ended() just before each family email (worker login only).
--      Sessions booked with them stay booked (no seat is touched).
--   5. A parent with an account changes their own name and phone (§3.17, Decisions 2, 3, 4, 10, 13):
--      - change_own_name(): parent only, found by the signed-in actor (never an ID from the request); one name: the
--        contact record and the account's display name together; refused for an adult who is their own contact;
--      - change_own_phone(): parent only; needs lfh_auth's `phone_recheck_passed` event of this very request (the
--        API's password re-check on the session hash, §3.19), so lfh_app alone can't change a phone; changed, never
--        emptied; records the date for the clinic;
--      - my_details(): the parent's own name and whether they are their own contact;
--      - guardian_guard: a parent no longer changes their name or phone with a plain UPDATE, only through the two
--        functions; app_user_guard: a parent's display name likewise;
--      - enqueue_details_changed (AFTER UPDATE on guardian, internal, §8.2): one notice to the account when the account
--        holder changed their own name or phone; no value in it.
--   6. The office corrects a confirmed link's relationship or ends it (§3.24, Decisions 7, 8, 9, 11, 12):
--      - correct_link_relationship(): never to or from 'self'; for a contact with an account only with the identity
--        check ticked again, recorded with who and when; the change log keeps the old relationship (link columns are
--        logged in full);
--      - end_link(): a reason from the fixed list (enum, no free text), `revoked` with who and when; deletes nothing,
--        disables no account, can't be undone (link_guard); the client's last link may end;
--      - link_end_fixed (guard): who ended a link, when, why and its relationship are never rewritten afterwards;
--      - phone_changed_by_parent(): the date of 1, for the office only.
--   7. correct_client(): correcting the name of a client who is their own contact also corrects the contact's name, and
--      the account's display name when they have one (Decision 13; ADR 0054 Decision 11 keeps holding).
--   8. correct_contact(): the office no longer changes the name of a contact who is a client's own contact (a confirmed
--      `self` link) on its own: `own_contact` (Decision 13; ADR 0054 Decision 11). Their phone can still be corrected;
--      correct_client() (7) is the one route that renames them, both records together.
--
-- Lock order (two at once): end_link() locks the person's waiting screening requests for the client, then the link,
-- then (link_end_effects) the person's pending notices about the client. A booking of a screening locks the request,
-- then the seat, then (enqueue_one) the link: the same order. But other writers reach enqueue_one()'s share lock on the
-- link only after they have locked a pending notice or a screening request of that person: a move of a session
-- (enqueue_appointment cancels the older notices first, 0006), a seat change or cancellation (enqueue_participant
-- cancels the seat's notices first; a cancelled screening seat then locks its request, screening_back_to_waiting), and
-- a session record (0036: the seat's notices, then the child's requests). Such a writer and an end_link() for the same
-- person and client at the same moment can deadlock (40P01). It fails safe: PostgreSQL rolls back one of the two
-- whole transactions, nothing is half-done (the end and its effects are one transaction, and so is the move with its
-- notices), and the one left still keeps the rule (enqueue_one or link_end_effects). Every API route that runs these
-- (end_link, a move, a seat change, a record) goes through idempotentWrite(), which tries a 40P01 once more and then
-- answers 503 try_again (DM 3.2a). Accepted, not made cycle-free: the link lock would have to come first in every
-- seat and appointment write, ahead of the booking write keys (DM 3.1), for a race of one office action against one
-- booking change of the same family. Test: db/tests/44_end_link_deadlock.sh.
-- Locks: ADD COLUMN with no default rewrites nothing (ACCESS EXCLUSIVE on guardian for an instant); ADD CONSTRAINT
-- NOT VALID scans nothing; CREATE TRIGGER takes SHARE ROW EXCLUSIVE briefly; CREATE OR REPLACE FUNCTION no table lock.
-- Expand-then-contract (§12.4): the previous API release changes no guardian's name or phone, ends no link and never
-- sends the new kind; its worker sends nothing the new checks would have stopped except to a person whose link ended,
-- which is the point. The stricter guards refuse nothing it does.

SET LOCAL lock_timeout = '5s';

-- =========================================================================================================
-- 1-2. The column and its change-log class
-- =========================================================================================================
ALTER TABLE lfh.guardian ADD COLUMN IF NOT EXISTS phone_changed_by_parent_at timestamptz;

-- 0029's version plus the column above.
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
       '{id,user_id,created_by_user_id,anonymised_at,account_deleted_at,phone_changed_by_parent_at,created_at,updated_at}',
       '{full_name,contact_email,mobile_phone}', '{}', '{}'),                           -- 0040: the date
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
         recorded_at,recorded_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),
    ('booking_override',
       '{id,participant_id,appointment_id,rule,reason,approved_by_user_id,created_at}', '{}', '{}', '{}'),
    ('client_eligibility',
       '{id,client_id,booking_type_id,basis,granted_by_user_id,granted_at,revoked_by_user_id,revoked_at,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('client_step_done',
       '{id,client_id,booking_type_id,source,participant_id,marked_by_user_id,marked_at,ended_at,
         created_at,updated_at}', '{}', '{}', '{}'),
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

-- =========================================================================================================
-- 3. The notice's CHECKs (0012's two with the new kind added, and one of its own). NOT VALID: 0041 validates them.
-- =========================================================================================================
ALTER TABLE lfh.notification DROP CONSTRAINT notification_staff_or_code;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_staff_or_code CHECK (
    (kind IN ('verify_email_code', 'reset_password_code', 'set_password_code', 'change_email_code',
              'change_email_notice', 'recovery_codes_notice', 'details_changed_notice', 'staff_new_request',
              'staff_class_below_minimum', 'staff_delivery_failed'))
    = (recipient_user_id IS NOT NULL)) NOT VALID;

ALTER TABLE lfh.notification DROP CONSTRAINT notification_code_email;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_code_email CHECK (
    channel = 'email' OR kind NOT IN ('verify_email_code', 'reset_password_code', 'set_password_code',
                                      'change_email_code', 'change_email_notice', 'recovery_codes_notice',
                                      'details_changed_notice')) NOT VALID;

-- IF EXISTS: the down keeps this CHECK (history), so an up after a down must replace it.
ALTER TABLE lfh.notification DROP CONSTRAINT IF EXISTS notification_details_notice;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_details_notice CHECK (
    kind <> 'details_changed_notice'
    OR (payload IS NULL AND auth_code_id IS NULL AND appointment_id IS NULL AND link_id IS NULL
        AND screening_request_id IS NULL)) NOT VALID;

-- =========================================================================================================
-- 4. An ended link stops every email and push about that client to that person (§8.25)
-- =========================================================================================================
-- Internal, no grant; called by the definer functions below as their owner. One confirmed link per pair at most
-- (link_open_pair), so "ended" = a revoked one and no confirmed one.
CREATE OR REPLACE FUNCTION lfh.link_ended(p_guardian_id uuid, p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = p_guardian_id AND l.client_id = p_client_id AND l.status = 'revoked')
     AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                     WHERE l.guardian_id = p_guardian_id AND l.client_id = p_client_id AND l.status = 'confirmed')
$$;
REVOKE ALL ON FUNCTION lfh.link_ended(uuid, uuid) FROM PUBLIC;

-- 0006's enqueue_one(), with the part marked 0040. Every family notice (booking, seat, reminder, cancellation, link,
-- screening) is queued here, so this one check covers them all, email and push.
CREATE OR REPLACE FUNCTION lfh.enqueue_one(p_kind lfh.notification_kind, p_user_id uuid, p_guardian_id uuid,
                                           p_appointment_id uuid, p_revision integer, p_participant_id uuid,
                                           p_reminder_offset interval, p_link_id uuid, p_screening_id uuid,
                                           p_not_before timestamptz)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_push_user uuid;
  v_client    uuid;
BEGIN
  -- 0040: which client the notice is about (its seat or screening request). The share lock on the pair's confirmed
  -- link makes an end_link() at the same moment wait until this transaction ends (it then cancels what was queued
  -- here), or makes this statement wait for it and find the link ended: a reminder queued while a link ends is never
  -- left behind. A new statement, so it sees a link ended by a transaction that has just committed.
  -- A notice about a link request (link_confirmed, link_request_update) is about that request, not the ended link: it
  -- goes only for a request the person sent again after the end (§3.23), and never for an ended link itself.
  IF p_guardian_id IS NOT NULL AND p_link_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.id = p_link_id AND l.status = 'revoked') THEN
    RETURN;
  END IF;
  IF p_guardian_id IS NOT NULL THEN
    v_client := coalesce((SELECT p.client_id FROM lfh.appointment_participant p WHERE p.id = p_participant_id),
                         (SELECT s.client_id FROM lfh.aac_screening_request s WHERE s.id = p_screening_id));
    IF v_client IS NOT NULL THEN
      PERFORM 1 FROM lfh.guardian_client_link l
      WHERE l.guardian_id = p_guardian_id AND l.client_id = v_client AND l.status = 'confirmed'
      FOR SHARE;
      IF lfh.link_ended(p_guardian_id, v_client) THEN
        RETURN;                                    -- nothing about this client for a person whose link ended (§8.25)
      END IF;
    END IF;
  END IF;
  v_push_user := coalesce(p_user_id, (SELECT g.user_id FROM lfh.guardian g WHERE g.id = p_guardian_id));
  INSERT INTO lfh.notification (kind, channel, recipient_user_id, recipient_guardian_id, appointment_id,
                                appointment_revision, participant_id, reminder_offset, link_id,
                                screening_request_id, not_before, next_attempt_at)
  VALUES (p_kind, 'email', p_user_id, p_guardian_id, p_appointment_id, p_revision, p_participant_id,
          p_reminder_offset, p_link_id, p_screening_id, p_not_before, p_not_before)
  ON CONFLICT DO NOTHING;
  IF v_push_user IS NOT NULL AND EXISTS (
       SELECT 1 FROM lfh.notification_preference np
       WHERE np.user_id = v_push_user AND np.push_enabled
         AND CASE WHEN p_kind = 'reminder' THEN np.push_reminders ELSE np.push_changes END) THEN
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, recipient_guardian_id, appointment_id,
                                  appointment_revision, participant_id, reminder_offset, link_id,
                                  screening_request_id, not_before, next_attempt_at)
    VALUES (p_kind, 'push', p_user_id, p_guardian_id, p_appointment_id, p_revision, p_participant_id,
            p_reminder_offset, p_link_id, p_screening_id, p_not_before, p_not_before)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_one(lfh.notification_kind, uuid, uuid, uuid, integer, uuid, interval, uuid, uuid, timestamptz) FROM PUBLIC;

-- When a confirmed link ends, by end_link(), an office UPDATE or an erasure: what was queued for that person about that
-- client is cancelled (email and push), and their waiting screening requests for that client are withdrawn (Decision
-- 14). SECURITY DEFINER: it reaches the outbox and the requests whoever ended the link (§4.18). Internal, no grant.
CREATE OR REPLACE FUNCTION lfh.link_end_effects() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  UPDATE lfh.notification n SET status = 'cancelled', payload = NULL
  WHERE n.recipient_guardian_id = NEW.guardian_id AND n.status = 'pending'
    AND (   EXISTS (SELECT 1 FROM lfh.appointment_participant p WHERE p.id = n.participant_id AND p.client_id = NEW.client_id)
         OR n.link_id = NEW.id
         OR EXISTS (SELECT 1 FROM lfh.aac_screening_request s WHERE s.id = n.screening_request_id AND s.client_id = NEW.client_id));
  UPDATE lfh.aac_screening_request SET status = 'withdrawn'
  WHERE guardian_id = NEW.guardian_id AND client_id = NEW.client_id AND status IN ('submitted', 'under_review');
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.link_end_effects() FROM PUBLIC;
DROP TRIGGER IF EXISTS link_end_effects ON lfh.guardian_client_link;
CREATE TRIGGER link_end_effects AFTER UPDATE OF status ON lfh.guardian_client_link
  FOR EACH ROW WHEN (OLD.status = 'confirmed' AND NEW.status = 'revoked')
  EXECUTE FUNCTION lfh.link_end_effects();

-- An ended link is history: who ended it, when, why and the relationship it had never change (Decision 9; link_guard
-- already keeps it ended). SECURITY INVOKER on purpose, like the other guards: it binds the lfh_app login. Internal.
CREATE OR REPLACE FUNCTION lfh.link_end_fixed() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'revoked'
     AND (NEW.revoked_by_user_id, NEW.revoked_at, NEW.revoke_reason, NEW.relationship)
         IS DISTINCT FROM (OLD.revoked_by_user_id, OLD.revoked_at, OLD.revoke_reason, OLD.relationship) THEN
    RAISE EXCEPTION 'an ended link is kept as it ended' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.link_end_fixed() FROM PUBLIC;
DROP TRIGGER IF EXISTS link_end_fixed ON lfh.guardian_client_link;
CREATE TRIGGER link_end_fixed BEFORE UPDATE ON lfh.guardian_client_link
  FOR EACH ROW EXECUTE FUNCTION lfh.link_end_fixed();

-- 0025's screening_back_to_waiting(), with the part marked 0040: a booked request of a person whose link ended is
-- withdrawn, not left waiting, when its screening is cancelled or missed (Decision 14, as Decision 15 of ADR 0052).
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
  WHERE q.id = v_request AND g.id = q.guardian_id
    AND (g.anonymised_at IS NOT NULL OR lfh.link_ended(q.guardian_id, q.client_id));       -- 0040
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_back_to_waiting() FROM PUBLIC;

-- 0014's meeting_link_for_notification(), with the line marked 0040: no Zoom link for a person whose link to the client
-- ended, even for a confirmed seat still booked with them (§8.25, case 3).
CREATE OR REPLACE FUNCTION lfh.meeting_link_for_notification(p_notification_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = a.id),
                  (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = a.therapist_id))
  FROM lfh.notification n
  JOIN lfh.appointment_participant p ON p.id = n.participant_id AND p.appointment_id = n.appointment_id
                                    AND p.guardian_id = n.recipient_guardian_id
  JOIN lfh.appointment a ON a.id = n.appointment_id
  CROSS JOIN lfh.clinic_setting s
  WHERE session_user = 'lfh_worker'
    AND n.id = p_notification_id AND n.channel = 'email'
    AND n.kind IN ('booking_confirmed', 'seat_confirmed', 'reminder', 'appointment_rescheduled')
    AND n.status = 'sending'
    AND p.status = 'confirmed'
    AND a.mode = 'online' AND a.status = 'confirmed' AND a.revision = n.appointment_revision
    AND upper(a.slot) > now()
    AND s.email_includes_meeting_link
    AND NOT lfh.link_ended(p.guardian_id, p.client_id)                                   -- 0040
$$;
REVOKE ALL ON FUNCTION lfh.meeting_link_for_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.meeting_link_for_notification(uuid) TO lfh_worker;

-- The send-time check (§8.25): true when this family row's person no longer has a link to the client it is about. The
-- worker can't read links (§4.10), so it asks here just before each send. Worker login only; NULL for anyone else
-- and for a row that is no family notice about a client. It answers yes or no, nothing about the link.
-- For a link-request notice: whether that link itself has ended (enqueue_one()'s rule).
CREATE OR REPLACE FUNCTION lfh.notification_link_ended(p_notification_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT CASE WHEN l.id IS NOT NULL THEN l.status = 'revoked'
              ELSE lfh.link_ended(n.recipient_guardian_id, coalesce(p.client_id, s.client_id)) END
  FROM lfh.notification n
  LEFT JOIN lfh.appointment_participant p ON p.id = n.participant_id
  LEFT JOIN lfh.guardian_client_link l ON l.id = n.link_id
  LEFT JOIN lfh.aac_screening_request s ON s.id = n.screening_request_id
  WHERE session_user = 'lfh_worker' AND n.id = p_notification_id AND n.recipient_guardian_id IS NOT NULL
    AND coalesce(p.client_id, l.client_id, s.client_id) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION lfh.notification_link_ended(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.notification_link_ended(uuid) TO lfh_worker;

-- =========================================================================================================
-- 5. A parent's own name and phone (§3.17)
-- =========================================================================================================
-- 0037's guardian_guard(), with the parts marked 0040. SECURITY INVOKER on purpose.
CREATE OR REPLACE FUNCTION lfh.guardian_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role = 'parent' THEN
      IF NEW.user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.contact_email IS NOT NULL OR NEW.anonymised_at IS NOT NULL OR NEW.account_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'parents may add only their own guardian record' USING ERRCODE = 'LF018';
      END IF;
    ELSIF v_role IN ('coordinator', 'admin') THEN
      -- An account is attached only by consume_invite() (DM 1.2).
      IF NEW.user_id IS NOT NULL OR NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.anonymised_at IS NOT NULL OR NEW.account_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'office creates guardian records without an account' USING ERRCODE = 'LF018';
      END IF;
    ELSE
      RAISE EXCEPTION 'may not create guardian records' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: contact_email is office only.
  IF NEW.contact_email IS DISTINCT FROM OLD.contact_email AND NOT lfh.is_office() THEN
    RAISE EXCEPTION 'contact email: office only' USING ERRCODE = 'LF018';
  END IF;
  -- 0037: a contact with an account changes their own name and phone (SKILL.md §3.17; ADR 0054 Decision 6).
  IF OLD.user_id IS NOT NULL AND OLD.user_id IS DISTINCT FROM lfh.actor_id()
     AND (NEW.full_name, NEW.mobile_phone, NEW.contact_email)
         IS DISTINCT FROM (OLD.full_name, OLD.mobile_phone, OLD.contact_email) THEN
    RAISE EXCEPTION 'a contact with an account changes their own details' USING ERRCODE = 'LF018';
  END IF;
  -- 0040: and only through change_own_name() and change_own_phone(), which keep one name, ask for the password before a
  -- phone change, record the date and queue the notice (ADR 0055 Decisions 2-5, 13).
  IF v_role = 'parent' AND (NEW.full_name, NEW.mobile_phone) IS DISTINCT FROM (OLD.full_name, OLD.mobile_phone) THEN
    RAISE EXCEPTION 'a parent changes their name and phone on the Account page' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.guardian_guard() FROM PUBLIC;

-- 0002's app_user_guard(), with the part marked 0040. SECURITY INVOKER on purpose.
CREATE OR REPLACE FUNCTION lfh.app_user_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user = 'lfh_auth' THEN
    IF TG_OP = 'INSERT' AND (NEW.role <> 'parent' OR NEW.status <> 'pending_verification') THEN
      RAISE EXCEPTION 'sign-up creates parent accounts only' USING ERRCODE = 'LF018';
    END IF;
    -- Parents: pending -> active after email verification. Staff (F8): pending -> active only when the
    -- set_password code sets the first password and email_verified_at in the same statement.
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
    RETURN NEW;                          -- lfh_owner: migrations and reviewed definer functions
  END IF;

  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role IS DISTINCT FROM 'admin' OR NEW.status <> 'pending_verification' THEN
      RAISE EXCEPTION 'only an admin creates accounts here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND NEW.id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'display name: own account only' USING ERRCODE = 'LF018';
  END IF;
  -- 0040: a parent's display name is the contact's name: both change together, in change_own_name() (Decision 13).
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND v_role = 'parent' THEN
    RAISE EXCEPTION 'a parent changes their name on the Account page' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     AND (v_role IS DISTINCT FROM 'admin' OR NEW.id = lfh.actor_id()) THEN
    RAISE EXCEPTION 'role: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  -- Admin only, never own row, never to or from 'erased' (F2). Whether a coordinator may disable parent
  -- accounts is WAITING §16.14; until the clinic decides, only an admin changes any status.
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       v_role = 'admin'
       AND NEW.id <> lfh.actor_id()
       AND 'erased' NOT IN (OLD.status, NEW.status)) THEN
    RAISE EXCEPTION 'status: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.app_user_guard() FROM PUBLIC;

-- One notice to the account address when its holder changed their own name or phone (Decision 4; §8.2: an internal
-- trigger, in the same transaction as the change). Only the account holder's own change: an office correction of an own
-- contact's name (correct_client(), Decision 13) sends nothing, as every office correction (§5.34). No value goes in
-- the row (CHECK notification_details_notice); one per transaction (0039's index). Internal, no grant.
CREATE OR REPLACE FUNCTION lfh.enqueue_details_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND session_user = 'lfh_app' AND NEW.user_id = lfh.actor_id()
     AND (NEW.full_name, NEW.mobile_phone) IS DISTINCT FROM (OLD.full_name, OLD.mobile_phone) THEN
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, status)
    VALUES ('details_changed_notice', 'email', NEW.user_id, 'pending')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_details_changed() FROM PUBLIC;
DROP TRIGGER IF EXISTS enqueue_details_changed ON lfh.guardian;
CREATE TRIGGER enqueue_details_changed AFTER UPDATE OF full_name, mobile_phone ON lfh.guardian
  FOR EACH ROW EXECUTE FUNCTION lfh.enqueue_details_changed();

-- The signed-in parent's own record: name, and whether they are their own contact (no name change in the portal then,
-- Decision 13). NULL row for anyone else. The phone is read through guardian_contact(), which logs the look.
CREATE OR REPLACE FUNCTION lfh.my_details(OUT guardian_id uuid, OUT full_name text, OUT own_contact boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT g.id, g.full_name,
         EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = g.id AND l.relationship = 'self'
                 AND l.status = 'confirmed')
  FROM lfh.guardian g
  WHERE g.id = lfh.actor_guardian_id() AND g.anonymised_at IS NULL
$$;
REVOKE ALL ON FUNCTION lfh.my_details() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.my_details() TO lfh_app;

-- The parent's own name, on the contact record and the account together (Decision 13). Answers: 'done', 'same',
-- 'own_contact' (an adult who is their own contact asks the clinic), 'not_found' (not a parent with a contact record).
-- The name's length is the account's (1-120); a longer one fails app_user's CHECK (23514).
CREATE OR REPLACE FUNCTION lfh.change_own_name(p_full_name text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g lfh.guardian;
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN 'not_found';
  END IF;
  PERFORM 1 FROM lfh.app_user u WHERE u.id = lfh.actor_id() FOR UPDATE;         -- account row first, as lfh_auth does
  SELECT * INTO v_g FROM lfh.guardian WHERE id = lfh.actor_guardian_id() AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = v_g.id AND l.relationship = 'self'
             AND l.status = 'confirmed') THEN
    RETURN 'own_contact';
  END IF;
  IF v_g.full_name = p_full_name AND (SELECT u.display_name FROM lfh.app_user u WHERE u.id = lfh.actor_id()) = p_full_name THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.app_user SET display_name = p_full_name WHERE id = lfh.actor_id();
  UPDATE lfh.guardian SET full_name = p_full_name WHERE id = v_g.id;
  IF v_g.full_name = p_full_name THEN
    -- Only the account's copy differed: no guardian change, so the trigger queued nothing; the parent still saved.
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, status)
    VALUES ('details_changed_notice', 'email', lfh.actor_id(), 'pending')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.change_own_name(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.change_own_name(text) TO lfh_app;

-- The parent's own phone (Decisions 2, 5, 10). Answers: 'done', 'same', 'recheck_needed' (no `phone_recheck_passed`
-- event of this request: the API checks the password on lfh_auth first, §3.19), 'not_found'. A NULL or a number not in
-- the stored form fails the CHECK (23514): a phone is changed, never removed.
CREATE OR REPLACE FUNCTION lfh.change_own_phone(p_phone text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g   lfh.guardian;
  v_rid text := nullif(current_setting('app.request_id', true), '');
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN 'not_found';
  END IF;
  IF p_phone IS NULL THEN
    RAISE EXCEPTION 'a phone is changed, not removed' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_g FROM lfh.guardian WHERE id = lfh.actor_guardian_id() AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  -- The password was right in this very request (the API's re-check on the session hash, lfh_auth). The request ID is
  -- the API's own random one per request, never the client's; only lfh_auth writes auth events.
  IF v_rid IS NULL OR NOT EXISTS (
       SELECT 1 FROM audit.auth_event e
       WHERE e.user_id = lfh.actor_id() AND e.kind = 'phone_recheck_passed' AND e.request_id = v_rid
         AND e.occurred_at > now() - interval '5 minutes') THEN
    RETURN 'recheck_needed';
  END IF;
  IF v_g.mobile_phone IS NOT DISTINCT FROM p_phone THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.guardian SET mobile_phone = p_phone, phone_changed_by_parent_at = now() WHERE id = v_g.id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.change_own_phone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.change_own_phone(text) TO lfh_app;

-- =========================================================================================================
-- 6. The office fixes a link (§3.24)
-- =========================================================================================================
-- When the contact last changed their own phone, for the office's identity check (Decision 5). NULL for anyone else.
CREATE OR REPLACE FUNCTION lfh.phone_changed_by_parent(p_guardian_id uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT g.phone_changed_by_parent_at FROM lfh.guardian g WHERE g.id = p_guardian_id AND coalesce(lfh.is_office(), false)
$$;
REVOKE ALL ON FUNCTION lfh.phone_changed_by_parent(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.phone_changed_by_parent(uuid) TO lfh_app;

-- Office only. Answers: 'done', 'same', 'self' (to or from 'the client', Decision 12), 'check_required' (a contact with
-- an account, Decision 7), 'not_confirmed' (a waiting or closed request: Child links answers it), 'ended', 'not_found'.
CREATE OR REPLACE FUNCTION lfh.correct_link_relationship(p_link_id uuid, p_relationship lfh.guardian_relationship,
                                                         p_identity_checked boolean) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_l       lfh.guardian_client_link;
  v_account boolean;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_l FROM lfh.guardian_client_link WHERE id = p_link_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_l.status = 'revoked' THEN
    RETURN 'ended';
  END IF;
  IF v_l.status <> 'confirmed' THEN
    RETURN 'not_confirmed';
  END IF;
  IF p_relationship IS NULL THEN
    RAISE EXCEPTION 'a relationship is needed' USING ERRCODE = '23502';
  END IF;
  IF v_l.relationship = 'self' OR p_relationship = 'self' THEN
    RETURN 'self';
  END IF;
  IF v_l.relationship = p_relationship THEN
    RETURN 'same';
  END IF;
  SELECT g.user_id IS NOT NULL INTO v_account FROM lfh.guardian g WHERE g.id = v_l.guardian_id;
  IF v_account AND p_identity_checked IS NOT TRUE THEN
    RETURN 'check_required';
  END IF;
  UPDATE lfh.guardian_client_link
  SET relationship = p_relationship,
      identity_checked_by_user_id = CASE WHEN v_account THEN lfh.actor_id() ELSE identity_checked_by_user_id END,
      identity_checked_at         = CASE WHEN v_account THEN now()          ELSE identity_checked_at END
  WHERE id = p_link_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.correct_link_relationship(uuid, lfh.guardian_relationship, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.correct_link_relationship(uuid, lfh.guardian_relationship, boolean) TO lfh_app;

-- Office only. Answers: 'done', 'already_ended', 'not_confirmed', 'not_found'. A NULL reason fails the link's CHECK
-- (23514): a reason from the list is required. Nothing is deleted; the account is not touched (§16.14); link_guard
-- keeps it ended. The effects (notices, screening requests) are link_end_effects()'s, so every way of ending has them.
CREATE OR REPLACE FUNCTION lfh.end_link(p_link_id uuid, p_reason lfh.link_revoke_reason) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_l lfh.guardian_client_link;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_l FROM lfh.guardian_client_link WHERE id = p_link_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  -- Lock order (header): the person's waiting screening requests for the client, then the link.
  PERFORM 1 FROM lfh.aac_screening_request q
  WHERE q.guardian_id = v_l.guardian_id AND q.client_id = v_l.client_id AND q.status IN ('submitted', 'under_review', 'scheduled')
  ORDER BY q.id FOR UPDATE;
  SELECT * INTO v_l FROM lfh.guardian_client_link WHERE id = p_link_id FOR UPDATE;
  IF v_l.status = 'revoked' THEN
    RETURN 'already_ended';
  END IF;
  IF v_l.status <> 'confirmed' THEN
    RETURN 'not_confirmed';
  END IF;
  UPDATE lfh.guardian_client_link
  SET status = 'revoked', revoked_by_user_id = lfh.actor_id(), revoked_at = now(), revoke_reason = p_reason
  WHERE id = p_link_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.end_link(uuid, lfh.link_revoke_reason) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.end_link(uuid, lfh.link_revoke_reason) TO lfh_app;

-- =========================================================================================================
-- 7. correct_client(): 0037's, with the part marked 0040
-- =========================================================================================================
CREATE OR REPLACE FUNCTION lfh.correct_client(p_client_id uuid, p_version text, p_given_name text, p_family_name text, p_date_of_birth date)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_c    lfh.client;
  v_self lfh.guardian;
  v_name text := left(p_given_name || ' ' || p_family_name, 160);
BEGIN
  IF NOT lfh.clinic_holds_client(p_client_id) THEN                                 -- false for everyone but the office
    RETURN 'not_found';
  END IF;
  PERFORM 1 FROM lfh.guardian_client_link l WHERE l.client_id = p_client_id AND l.status = 'pending' ORDER BY l.id FOR UPDATE;
  SELECT * INTO v_c FROM lfh.client WHERE id = p_client_id AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF lfh.row_version(v_c.updated_at) IS DISTINCT FROM p_version THEN
    RETURN 'changed';
  END IF;
  IF (v_c.given_name, v_c.family_name, v_c.date_of_birth) IS NOT DISTINCT FROM (p_given_name, p_family_name, p_date_of_birth) THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.client SET given_name = p_given_name, family_name = p_family_name, date_of_birth = p_date_of_birth WHERE id = p_client_id;
  -- 0040: an adult who is their own contact has one name (Decision 13): the contact's follows the client's, and the
  -- account's display name too when they have one. No notice: an office correction sends nothing (§5.34).
  IF (v_c.given_name, v_c.family_name) IS DISTINCT FROM (p_given_name, p_family_name) THEN
    FOR v_self IN SELECT g.* FROM lfh.guardian g JOIN lfh.guardian_client_link l ON l.guardian_id = g.id
                  WHERE l.client_id = p_client_id AND l.relationship = 'self' AND l.status = 'confirmed'
                    AND g.anonymised_at IS NULL
                  ORDER BY g.id FOR UPDATE OF g LOOP
      UPDATE lfh.guardian SET full_name = v_name WHERE id = v_self.id AND full_name IS DISTINCT FROM v_name;
      IF v_self.user_id IS NOT NULL THEN
        UPDATE lfh.app_user SET display_name = left(v_name, 120) WHERE id = v_self.user_id AND display_name IS DISTINCT FROM left(v_name, 120);
      END IF;
    END LOOP;
  END IF;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.correct_client(uuid, text, text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.correct_client(uuid, text, text, text, date) TO lfh_app;

-- =========================================================================================================
-- 8. correct_contact(): 0037's, with the part marked 0040
-- =========================================================================================================
-- Office only: as 0037, and 'own_contact': the name of a contact who is a client's own contact (a confirmed 'self' link)
-- changes only with the client's name, through correct_client() (Decision 13; ADR 0054 Decision 11: one person, one
-- name). Their phone alone can still be corrected.
CREATE OR REPLACE FUNCTION lfh.correct_contact(p_guardian_id uuid, p_version text, p_full_name text, p_phone text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g lfh.guardian;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_g FROM lfh.guardian WHERE id = p_guardian_id AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_g.user_id IS NOT NULL THEN
    RETURN 'has_account';
  END IF;
  IF lfh.row_version(v_g.updated_at) IS DISTINCT FROM p_version THEN
    RETURN 'changed';
  END IF;
  IF p_full_name IS DISTINCT FROM v_g.full_name                                                         -- 0040
     AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = p_guardian_id AND l.relationship = 'self' AND l.status = 'confirmed') THEN
    RETURN 'own_contact';
  END IF;
  IF p_phone IS NULL AND v_g.contact_email IS NULL THEN
    RETURN 'unreachable';
  END IF;
  IF (v_g.full_name, v_g.mobile_phone) IS NOT DISTINCT FROM (p_full_name, p_phone) THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.guardian SET full_name = p_full_name, mobile_phone = p_phone WHERE id = p_guardian_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.correct_contact(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.correct_contact(uuid, text, text, text) TO lfh_app;

-- migrate:down
-- Removes what 0040 adds that holds no history: the new functions and triggers, and puts back 0006's enqueue_one(),
-- 0025's screening_back_to_waiting(), 0014's meeting_link_for_notification(), 0037's correct_client() and 0037's
-- correct_contact(). Kept on purpose
-- (§12.13): the column `phone_changed_by_parent_at` and its change-log class (it records when a parent changed the
-- number the clinic trusts), every ended link and its reason, every notice row; the three CHECKs stay too, so the
-- `details_changed_notice` rows already queued keep their shape and the old CHECKs, which don't list the kind, never
-- have to hold for them; and the stricter guardian_guard() and app_user_guard() (the earlier ones would let a parent
-- change their name or phone around the password and the notice) and the link_end_fixed guard (an ended link's record
-- stays as it ended). Roll the API back first: this release calls them.
SET LOCAL lock_timeout = '5s';

DROP TRIGGER enqueue_details_changed ON lfh.guardian;
DROP FUNCTION lfh.enqueue_details_changed();
DROP TRIGGER link_end_effects ON lfh.guardian_client_link;
DROP FUNCTION lfh.link_end_effects();
DROP FUNCTION lfh.end_link(uuid, lfh.link_revoke_reason);
DROP FUNCTION lfh.correct_link_relationship(uuid, lfh.guardian_relationship, boolean);
DROP FUNCTION lfh.phone_changed_by_parent(uuid);
DROP FUNCTION lfh.change_own_phone(text);
DROP FUNCTION lfh.change_own_name(text);
DROP FUNCTION lfh.my_details();
DROP FUNCTION lfh.notification_link_ended(uuid);

CREATE OR REPLACE FUNCTION lfh.enqueue_one(p_kind lfh.notification_kind, p_user_id uuid, p_guardian_id uuid,
                                           p_appointment_id uuid, p_revision integer, p_participant_id uuid,
                                           p_reminder_offset interval, p_link_id uuid, p_screening_id uuid,
                                           p_not_before timestamptz)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_push_user uuid := coalesce(p_user_id, (SELECT g.user_id FROM lfh.guardian g WHERE g.id = p_guardian_id));
BEGIN
  INSERT INTO lfh.notification (kind, channel, recipient_user_id, recipient_guardian_id, appointment_id,
                                appointment_revision, participant_id, reminder_offset, link_id,
                                screening_request_id, not_before, next_attempt_at)
  VALUES (p_kind, 'email', p_user_id, p_guardian_id, p_appointment_id, p_revision, p_participant_id,
          p_reminder_offset, p_link_id, p_screening_id, p_not_before, p_not_before)
  ON CONFLICT DO NOTHING;
  IF v_push_user IS NOT NULL AND EXISTS (
       SELECT 1 FROM lfh.notification_preference np
       WHERE np.user_id = v_push_user AND np.push_enabled
         AND CASE WHEN p_kind = 'reminder' THEN np.push_reminders ELSE np.push_changes END) THEN
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, recipient_guardian_id, appointment_id,
                                  appointment_revision, participant_id, reminder_offset, link_id,
                                  screening_request_id, not_before, next_attempt_at)
    VALUES (p_kind, 'push', p_user_id, p_guardian_id, p_appointment_id, p_revision, p_participant_id,
            p_reminder_offset, p_link_id, p_screening_id, p_not_before, p_not_before)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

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

CREATE OR REPLACE FUNCTION lfh.meeting_link_for_notification(p_notification_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = a.id),
                  (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = a.therapist_id))
  FROM lfh.notification n
  JOIN lfh.appointment_participant p ON p.id = n.participant_id AND p.appointment_id = n.appointment_id
                                    AND p.guardian_id = n.recipient_guardian_id
  JOIN lfh.appointment a ON a.id = n.appointment_id
  CROSS JOIN lfh.clinic_setting s
  WHERE session_user = 'lfh_worker'
    AND n.id = p_notification_id AND n.channel = 'email'
    AND n.kind IN ('booking_confirmed', 'seat_confirmed', 'reminder', 'appointment_rescheduled')
    AND n.status = 'sending'
    AND p.status = 'confirmed'
    AND a.mode = 'online' AND a.status = 'confirmed' AND a.revision = n.appointment_revision
    AND upper(a.slot) > now()
    AND s.email_includes_meeting_link
$$;

CREATE OR REPLACE FUNCTION lfh.correct_client(p_client_id uuid, p_version text, p_given_name text, p_family_name text, p_date_of_birth date)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_c lfh.client;
BEGIN
  IF NOT lfh.clinic_holds_client(p_client_id) THEN                                 -- false for everyone but the office
    RETURN 'not_found';
  END IF;
  PERFORM 1 FROM lfh.guardian_client_link l WHERE l.client_id = p_client_id AND l.status = 'pending' ORDER BY l.id FOR UPDATE;
  SELECT * INTO v_c FROM lfh.client WHERE id = p_client_id AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF lfh.row_version(v_c.updated_at) IS DISTINCT FROM p_version THEN
    RETURN 'changed';
  END IF;
  IF (v_c.given_name, v_c.family_name, v_c.date_of_birth) IS NOT DISTINCT FROM (p_given_name, p_family_name, p_date_of_birth) THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.client SET given_name = p_given_name, family_name = p_family_name, date_of_birth = p_date_of_birth WHERE id = p_client_id;
  RETURN 'done';
END $$;

CREATE OR REPLACE FUNCTION lfh.correct_contact(p_guardian_id uuid, p_version text, p_full_name text, p_phone text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g lfh.guardian;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_g FROM lfh.guardian WHERE id = p_guardian_id AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_g.user_id IS NOT NULL THEN
    RETURN 'has_account';
  END IF;
  IF lfh.row_version(v_g.updated_at) IS DISTINCT FROM p_version THEN
    RETURN 'changed';
  END IF;
  IF p_phone IS NULL AND v_g.contact_email IS NULL THEN
    RETURN 'unreachable';
  END IF;
  IF (v_g.full_name, v_g.mobile_phone) IS NOT DISTINCT FROM (p_full_name, p_phone) THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.guardian SET full_name = p_full_name, mobile_phone = p_phone WHERE id = p_guardian_id;
  RETURN 'done';
END $$;

DROP FUNCTION lfh.link_ended(uuid, uuid);
