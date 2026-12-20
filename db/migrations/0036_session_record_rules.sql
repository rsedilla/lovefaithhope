-- migrate:up
-- 0036 Clients and Session history, part 8 of 8: the rules (ADR 0053; SKILL.md §5.33, §5.5, §5.21, §4.20, §3.17;
-- ADR 0025 Decisions 2 and 4; design/clients-history/spec.md §9; design/aac-requests/spec.md §11 item 9; DM 1.4, 1.6,
-- 1.7, 3.4, 3.10, 4.7).
--
--   1. Attendance is never recorded before the session starts (LF045), for every login. A recorded seat is corrected
--      between "attended" and "no_show" only; it never goes back to booked, cancelled or waitlisted (LF046).
--   2. A session with a recorded seat can't be moved or cancelled, by anyone (LF046).
--   3. A session that still waited for the clinic when it was recorded becomes confirmed, with no "confirmed" email and
--      no reminder; notices of that seat not sent yet are cancelled.
--   4. A correction to "didn't attend" ends the step the session completed and keeps the row. A step marked by hand, or
--      one another attended session supports, stays. rule_prerequisite_done() ignores an ended step.
--   5. The AAC request follows the record, both ways. Closed and withdrawn requests don't move.
--   6. record_effects(): what a correction would do, for the page, from the same rules.
--   7. set_contact_email(): the office changes the email of a parent with no account (ADR 0025 Decision 4).
--   8. join_link(): a seat recorded while the session runs, either way, keeps its link until the end (§7.4; ADR 0053
--      Decision 9). Nothing else of 0007's function changes. meeting_link_for_notification() stays as it is: no email for a recorded seat.
--
-- Race-safe: every seat write and every move or cancel holds the appointment row first, so of a record and a move at
-- the same moment the second sees the first. Two corrections for one child queue on the child's booking key.
--
-- Locks: CREATE OR REPLACE FUNCTION takes no table lock. The two new triggers take SHARE ROW EXCLUSIVE on
-- appointment_participant and appointment until this short transaction ends: bookings wait, reading goes on. No row is
-- rewritten or scanned; lock_timeout ends the migration rather than queue everyone.
-- Expand-then-contract (§12.4): the previous API release records no attendance and doesn't use the new functions. Its
-- move and cancel of a recorded session would now fail; no session can have been recorded by that release.

SET LOCAL lock_timeout = '5s';

-- =========================================================================================================
-- 1. The record on a seat
-- =========================================================================================================
-- Every login, with no bypass and no override, like the payment gate (0005). Runs after participant_set_copies, so
-- NEW.slot is the appointment's own slot, read under its lock, and after the payment gate (LF031 first). SECURITY
-- INVOKER: it reads only NEW, OLD and the actor.
CREATE OR REPLACE FUNCTION lfh.participant_record_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_was boolean := TG_OP = 'UPDATE' AND OLD.status IN ('attended', 'no_show');
  v_is  boolean := NEW.status IN ('attended', 'no_show');
BEGIN
  IF v_was AND NOT v_is THEN
    RAISE EXCEPTION 'a recorded session is corrected, not undone or cancelled' USING ERRCODE = 'LF046';
  END IF;
  IF v_is AND NOT v_was AND lower(NEW.slot) > now() THEN
    RAISE EXCEPTION 'this session has not started yet' USING ERRCODE = 'LF045';
  END IF;
  -- Who recorded it and when: set here whatever the statement sent.
  IF v_is AND (NOT v_was OR NEW.status IS DISTINCT FROM OLD.status
               OR NEW.session_number IS DISTINCT FROM OLD.session_number) THEN
    NEW.recorded_at := clock_timestamp();
    NEW.recorded_by_user_id := lfh.actor_id();
  ELSE
    NEW.recorded_at := CASE WHEN TG_OP = 'UPDATE' THEN OLD.recorded_at END;
    NEW.recorded_by_user_id := CASE WHEN TG_OP = 'UPDATE' THEN OLD.recorded_by_user_id END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_record_rules() FROM PUBLIC;
DROP TRIGGER IF EXISTS b_participant_record_rules ON lfh.appointment_participant;
CREATE TRIGGER b_participant_record_rules BEFORE INSERT OR UPDATE ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_record_rules();

-- =========================================================================================================
-- 2. A recorded session isn't moved or cancelled
-- =========================================================================================================
-- Every login. Any recorded seat blocks the whole session (spec §9 item 7). SECURITY DEFINER: a parent sees only their
-- own seat, and the answer must not depend on who asks. Runs under the appointment's row lock, which every record
-- takes first.
CREATE OR REPLACE FUNCTION lfh.appointment_recorded_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM lfh.appointment_participant p
             WHERE p.appointment_id = OLD.id AND p.status IN ('attended', 'no_show')) THEN
    RAISE EXCEPTION 'a recorded session can''t be moved or cancelled' USING ERRCODE = 'LF046';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_recorded_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS b_appointment_recorded ON lfh.appointment;
CREATE TRIGGER b_appointment_recorded BEFORE UPDATE ON lfh.appointment
  FOR EACH ROW WHEN (NEW.slot IS DISTINCT FROM OLD.slot OR NEW.mode IS DISTINCT FROM OLD.mode
                     OR NEW.therapist_id IS DISTINCT FROM OLD.therapist_id OR NEW.room_id IS DISTINCT FROM OLD.room_id
                     OR NEW.booking_type_id IS DISTINCT FROM OLD.booking_type_id
                     OR (NEW.status = 'cancelled' AND OLD.status <> 'cancelled'))
  EXECUTE FUNCTION lfh.appointment_recorded_guard();

-- =========================================================================================================
-- 3. Steps: an ended one no longer counts
-- =========================================================================================================
CREATE OR REPLACE FUNCTION lfh.rule_prerequisite_done(p_client_id uuid, p_booking_type_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT b.prerequisite_type_id IS NULL OR EXISTS (
           SELECT 1 FROM lfh.client_step_done s
           WHERE s.client_id = p_client_id AND s.booking_type_id = b.prerequisite_type_id
             AND s.ended_at IS NULL)                                                                 -- 0036
  FROM lfh.booking_type b WHERE b.id = p_booking_type_id
$$;
-- The client page asks the same rule (§5.13). SECURITY INVOKER: it reads only the steps row-level security shows the caller.
GRANT EXECUTE ON FUNCTION lfh.rule_prerequisite_done(uuid, uuid) TO lfh_app;

-- From a login, only a staff "step done" row in force; a step is ended by the database alone.
CREATE OR REPLACE FUNCTION lfh.step_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app' AND (TG_OP = 'UPDATE' OR NEW.source <> 'marked_by_staff'
                                   OR NEW.marked_by_user_id IS DISTINCT FROM lfh.actor_id()
                                   OR NEW.ended_at IS NOT NULL) THEN                                 -- 0036
    RAISE EXCEPTION 'only a staff "step done" row, by the signed-in user' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;

-- Internal: does the same client have another attended session of the same service as this seat? SECURITY DEFINER: the
-- other session may be another therapist's.
CREATE OR REPLACE FUNCTION lfh.attended_elsewhere(p_participant_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM lfh.appointment_participant s
    JOIN lfh.appointment sa ON sa.id = s.appointment_id
    JOIN lfh.appointment_participant o ON o.client_id = s.client_id AND o.id <> s.id AND o.status = 'attended'
    JOIN lfh.appointment oa ON oa.id = o.appointment_id AND oa.booking_type_id = sa.booking_type_id
    WHERE s.id = p_participant_id)
$$;
REVOKE ALL ON FUNCTION lfh.attended_elsewhere(uuid) FROM PUBLIC;

-- =========================================================================================================
-- 4. The AAC request follows the record (ADR 0052; AAC spec §11 item 9)
-- =========================================================================================================
-- Internal: where a done request goes when its screening is corrected to "didn't attend".
--   another attended screening of the child -> still done, with that one;
--   another open request of the child, or an erased guardian (ADR 0052 Decision 15) -> withdrawn: one open request per
--     child (§5.32), and nobody is left waiting for an answer;
--   a screening booked meanwhile that still stands -> booked, with that one;
--   else -> waiting again.
CREATE OR REPLACE FUNCTION lfh.screening_after_missed(p_request_id uuid)
RETURNS TABLE (next_status lfh.screening_status, next_screening uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT CASE WHEN alt.id IS NOT NULL THEN 'completed'
              WHEN x.blocked          THEN 'withdrawn'
              WHEN live.id IS NOT NULL THEN 'scheduled'
              ELSE 'under_review' END::lfh.screening_status,
         CASE WHEN alt.id IS NOT NULL THEN alt.id WHEN NOT x.blocked THEN live.id END
  FROM lfh.aac_screening_request q
  CROSS JOIN LATERAL (
    SELECT EXISTS (SELECT 1 FROM lfh.aac_screening_request o
                   WHERE o.client_id = q.client_id AND o.id <> q.id
                     AND o.status IN ('submitted', 'under_review', 'scheduled'))
        OR EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = q.guardian_id AND g.anonymised_at IS NOT NULL) AS blocked) x
  LEFT JOIN LATERAL (
    SELECT a.id
    FROM lfh.appointment a
    JOIN lfh.booking_type b ON b.id = a.booking_type_id AND b.code = 'aac_screening'
    JOIN lfh.appointment_participant p ON p.appointment_id = a.id AND p.client_id = q.client_id AND p.status = 'attended'
    WHERE a.id IS DISTINCT FROM q.screening_appointment_id
      AND NOT EXISTS (SELECT 1 FROM lfh.aac_screening_request o WHERE o.screening_appointment_id = a.id)
    ORDER BY lower(a.slot) DESC LIMIT 1) alt ON true
  LEFT JOIN LATERAL (
    SELECT a.id FROM lfh.appointment a
    WHERE a.id = q.previous_appointment_id AND a.status NOT IN ('cancelled', 'completed')
      AND lfh.screening_seat(a.id, q.client_id, NULL) IN ('pending', 'confirmed')
      AND NOT EXISTS (SELECT 1 FROM lfh.aac_screening_request o WHERE o.screening_appointment_id = a.id)) live ON true
  WHERE q.id = p_request_id
$$;
REVOKE ALL ON FUNCTION lfh.screening_after_missed(uuid) FROM PUBLIC;

-- Internal: the child's request that an attended record of this screening would complete, apart from one booked with it:
-- the open request whose screening didn't go ahead, when this screening is that one or was booked after the request was
-- sent (an earlier one of several missed). At most one: one open request per child.
CREATE OR REPLACE FUNCTION lfh.screening_reopened_by(p_appointment_id uuid, p_client_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT q.id
  FROM lfh.aac_screening_request q
  JOIN lfh.appointment a ON a.id = p_appointment_id
  WHERE q.client_id = p_client_id AND q.status IN ('under_review', 'scheduled')
    AND q.previous_appointment_id IS NOT NULL
    AND (q.previous_appointment_id = a.id OR q.created_at <= a.created_at)
    AND NOT EXISTS (SELECT 1 FROM lfh.aac_screening_request o WHERE o.screening_appointment_id = a.id)
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lfh.screening_reopened_by(uuid, uuid) FROM PUBLIC;

-- Internal: called by participant_status_sync() with the child's requests already locked. "Didn't attend" on a screening
-- whose request is still booked is screening_back_to_waiting()'s (0025); this handles the other steps.
CREATE OR REPLACE FUNCTION lfh.screening_follow_record(p_appointment_id uuid, p_client_id uuid, p_attended boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_id   uuid;
  v_next record;
BEGIN
  IF p_attended THEN
    UPDATE lfh.aac_screening_request SET status = 'completed'
    WHERE screening_appointment_id = p_appointment_id AND client_id = p_client_id AND status = 'scheduled';
    IF NOT FOUND THEN
      UPDATE lfh.aac_screening_request
      SET status = 'completed', screening_appointment_id = p_appointment_id, previous_appointment_id = screening_appointment_id
      WHERE id = lfh.screening_reopened_by(p_appointment_id, p_client_id);
    END IF;
    RETURN;
  END IF;
  SELECT q.id INTO v_id FROM lfh.aac_screening_request q
  WHERE q.screening_appointment_id = p_appointment_id AND q.client_id = p_client_id AND q.status = 'completed';
  IF FOUND THEN
    SELECT * INTO v_next FROM lfh.screening_after_missed(v_id);
    UPDATE lfh.aac_screening_request
    SET status = v_next.next_status, screening_appointment_id = v_next.next_screening, previous_appointment_id = p_appointment_id
    WHERE id = v_id;
  END IF;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_follow_record(uuid, uuid, boolean) FROM PUBLIC;

-- 0025's function with the steps of a correction added.
CREATE OR REPLACE FUNCTION lfh.screening_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_seat text;
  -- 0036, §5.33: the steps only a corrected attendance record takes. Each is checked against the seats below.
  v_correction constant boolean := (OLD.status = 'completed' AND NEW.status IN ('under_review', 'scheduled', 'completed', 'withdrawn'))
                                OR (OLD.status IN ('under_review', 'scheduled') AND NEW.status = 'completed');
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
     AND NOT (OLD.status = 'scheduled' AND NEW.status = 'under_review') AND NOT v_correction THEN
    RAISE EXCEPTION 'the earlier screening is kept by the database' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.screening_appointment_id IS DISTINCT FROM OLD.screening_appointment_id
     AND NOT ((OLD.status IN ('submitted', 'under_review') AND NEW.status = 'scheduled')
              OR (OLD.status = 'scheduled' AND NEW.status = 'under_review') OR v_correction) THEN
    RAISE EXCEPTION 'the screening appointment changes only when it is booked or doesn''t go ahead' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status
     AND (NEW.screening_appointment_id, NEW.previous_appointment_id)
         IS NOT DISTINCT FROM (OLD.screening_appointment_id, OLD.previous_appointment_id) THEN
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
  ELSIF OLD.status IN ('scheduled', 'under_review') AND NEW.status = 'completed' THEN
    -- The booked screening was attended; or an earlier one was corrected to "attended". Then a screening booked
    -- meanwhile is kept as the other one (it stays booked, spec §6).
    IF lfh.screening_seat(NEW.screening_appointment_id, OLD.client_id, NULL) IS DISTINCT FROM 'attended' THEN
      RAISE EXCEPTION 'a screening is done only when it was attended' USING ERRCODE = 'LF018';
    END IF;
    IF NEW.screening_appointment_id IS NOT DISTINCT FROM OLD.screening_appointment_id THEN
      IF NEW.previous_appointment_id IS DISTINCT FROM OLD.previous_appointment_id THEN
        RAISE EXCEPTION 'the earlier screening is kept by the database' USING ERRCODE = 'LF018';
      END IF;
    ELSIF OLD.previous_appointment_id IS NULL
          OR NEW.previous_appointment_id IS DISTINCT FROM OLD.screening_appointment_id THEN
      RAISE EXCEPTION 'only a request whose screening didn''t go ahead is corrected to done' USING ERRCODE = 'LF018';
    END IF;
  ELSIF OLD.status = 'completed' AND v_correction THEN
    -- The attended screening was corrected to "didn't attend": back to waiting; to the screening booked meanwhile; to
    -- another attended one; or withdrawn, when the family can't wait for an answer any more (screening_after_missed()).
    IF NEW.previous_appointment_id IS DISTINCT FROM OLD.screening_appointment_id
       OR NEW.screening_appointment_id IS NOT DISTINCT FROM OLD.screening_appointment_id
       OR coalesce(lfh.screening_seat(OLD.screening_appointment_id, OLD.client_id, NULL), 'none') NOT IN ('cancelled', 'no_show')
       OR (NEW.status IN ('under_review', 'withdrawn') AND NEW.screening_appointment_id IS NOT NULL)
       OR (NEW.status = 'scheduled' AND coalesce(lfh.screening_seat(NEW.screening_appointment_id, NEW.client_id, NULL), 'none')
                                        NOT IN ('pending', 'confirmed'))
       OR (NEW.status = 'completed' AND lfh.screening_seat(NEW.screening_appointment_id, NEW.client_id, NULL)
                                        IS DISTINCT FROM 'attended') THEN
      RAISE EXCEPTION 'a done request goes back only when its screening record is corrected' USING ERRCODE = 'LF018';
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
     AND OLD.status IN ('submitted', 'under_review') THEN            -- 0036: a correction handles no request
    NEW.handled_by_user_id := lfh.actor_id();
  END IF;
  RETURN NEW;
END $$;

-- =========================================================================================================
-- 5. What a seat's new status does: 0005's functions with the marked lines changed
-- =========================================================================================================
CREATE OR REPLACE FUNCTION lfh.appointment_seat_checks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt        lfh.booking_type;
  v_confirmed integer;
  v_taken     integer;
BEGIN
  SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') AND NOT v_bt.is_class THEN
    SELECT count(*) INTO v_confirmed FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status IN ('confirmed', 'attended', 'no_show');      -- 0036: or recorded
    IF NEW.setup_complete_at IS NULL OR v_confirmed < 1 THEN
      RAISE EXCEPTION 'appointment not set up or no confirmed seat' USING ERRCODE = 'LF011';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.class_capacity IS DISTINCT FROM OLD.class_capacity AND NEW.class_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_taken FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status IN ('pending', 'confirmed', 'attended', 'no_show');
    IF NEW.class_capacity < v_taken THEN
      RAISE EXCEPTION 'class capacity below the seats taken' USING ERRCODE = 'LF012';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION lfh.participant_status_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_bt   lfh.booking_type;
  -- 0036: attendance written, or changed from one answer to the other.
  v_recorded boolean := NEW.status IN ('attended', 'no_show') AND (TG_OP = 'INSERT' OR OLD.status <> NEW.status);
BEGIN
  SELECT * INTO v_appt FROM lfh.appointment WHERE id = NEW.appointment_id FOR UPDATE;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  IF NOT v_bt.is_class AND v_appt.status NOT IN ('cancelled', 'completed') THEN
    -- 1. Set-up: the first time the appointment holds min_clients live seats (Dyad minimum checked here).
    IF v_appt.setup_complete_at IS NULL
       AND (SELECT count(*) FROM lfh.appointment_participant p
            WHERE p.appointment_id = v_appt.id AND p.status IN ('pending', 'confirmed')) >= v_bt.min_clients THEN
      UPDATE lfh.appointment SET setup_complete_at = now() WHERE id = v_appt.id;
      v_appt.setup_complete_at := now();
    END IF;
    -- 2. Follow (G2): a set-up appointment still pending is confirmed as soon as ANY seat is confirmed.
    --    0036: or recorded (the clinic never answered, but the session took place). The seat itself never becomes
    --    'confirmed', so no confirmation email and no reminder is queued.
    IF v_appt.status = 'pending' AND v_appt.setup_complete_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM lfh.appointment_participant p
                   WHERE p.appointment_id = v_appt.id AND p.status IN ('confirmed', 'attended', 'no_show')) THEN   -- 0036
      UPDATE lfh.appointment SET status = 'confirmed' WHERE id = v_appt.id;   -- runs the 3.2 check
    END IF;
    -- 3. Single-client: cancelling the only seat cancels the appointment.
    IF v_bt.max_clients = 1 AND NEW.status = 'cancelled' AND (TG_OP = 'INSERT' OR OLD.status <> 'cancelled')
       AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant p
                       WHERE p.appointment_id = v_appt.id AND p.status <> 'cancelled') THEN
      UPDATE lfh.appointment
      SET status = 'cancelled',
          cancellation_reason = CASE WHEN lfh.actor_role() = 'parent' THEN 'parent_request'::lfh.cancellation_reason
                                     ELSE 'other'::lfh.cancellation_reason END
      WHERE id = v_appt.id;
    END IF;
  END IF;

  -- 0036, SKILL.md §5.5, §5.33: attendance, the step and the AAC request change together, or not at all.
  IF v_recorded THEN
    -- Notices not sent yet say the session is still to come: a reminder, "we received your booking".
    UPDATE lfh.notification SET status = 'cancelled', payload = NULL
    WHERE participant_id = NEW.id AND status = 'pending';
    -- Lock order: this appointment, the child's requests, the child's booking key (as a booking from a request does).
    -- Two corrections for one child then run one after the other, and the second sees what the first did.
    PERFORM 1 FROM lfh.aac_screening_request q WHERE q.client_id = NEW.client_id ORDER BY q.id FOR UPDATE;
    PERFORM lfh.lock_booking_clients(ARRAY[NEW.client_id]);
    IF NEW.status = 'attended' THEN
      INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, participant_id, marked_by_user_id)
      VALUES (NEW.client_id, v_bt.id, 'attended_appointment', NEW.id, coalesce(lfh.actor_id(), NEW.booked_by_user_id))
      ON CONFLICT DO NOTHING;                              -- step_live: already done, by a session or by hand
    ELSIF TG_OP = 'UPDATE' AND OLD.status = 'attended' THEN
      -- A step marked by hand, or supported by another attended session, stays. The old row is kept (§4.20).
      UPDATE lfh.client_step_done d SET ended_at = now()
      WHERE d.client_id = NEW.client_id AND d.booking_type_id = v_bt.id AND d.ended_at IS NULL
        AND d.source = 'attended_appointment'
        AND NOT lfh.attended_elsewhere(NEW.id);
    END IF;
    IF v_bt.code = 'aac_screening' THEN
      PERFORM lfh.screening_follow_record(v_appt.id, NEW.client_id, NEW.status = 'attended');
    END IF;
  END IF;
  RETURN NULL;
END $$;

-- =========================================================================================================
-- 6. What a correction would do, for "What this changes" (spec §6, §9 item 6)
-- =========================================================================================================
-- Staff only, and a therapist only for their own session; no row for anyone else or an unknown seat. Reads only.
--   step_done:            this client's step for this service counts now
--   step_stays:           it would still count if this session were "didn't attend" (by hand, or another attended one)
--   request_if_missed:    where the done request of this screening would go: completed, scheduled, under_review or
--                         withdrawn; NULL when there is none
--   request_if_attended:  a request would move to Done
--   new_screening_booked: that request has a newer screening booked, which stays booked
CREATE OR REPLACE FUNCTION lfh.record_effects(p_participant_id uuid)
RETURNS TABLE (step_done boolean, step_stays boolean, request_if_missed lfh.screening_status, request_if_attended boolean,
               new_screening_booked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM lfh.client_step_done d
                 WHERE d.client_id = p.client_id AND d.booking_type_id = a.booking_type_id AND d.ended_at IS NULL),
         lfh.attended_elsewhere(p.id)
           OR EXISTS (SELECT 1 FROM lfh.client_step_done d
                      WHERE d.client_id = p.client_id AND d.booking_type_id = a.booking_type_id AND d.ended_at IS NULL
                        AND d.source = 'marked_by_staff'),
         (SELECT n.next_status FROM lfh.aac_screening_request q CROSS JOIN LATERAL lfh.screening_after_missed(q.id) n
          WHERE q.screening_appointment_id = a.id AND q.client_id = p.client_id AND q.status = 'completed'),
         b.code = 'aac_screening' AND p.status <> 'attended'
           AND (EXISTS (SELECT 1 FROM lfh.aac_screening_request q
                        WHERE q.screening_appointment_id = a.id AND q.client_id = p.client_id AND q.status = 'scheduled')
                OR lfh.screening_reopened_by(a.id, p.client_id) IS NOT NULL),
         b.code = 'aac_screening' AND p.status <> 'attended'
           AND EXISTS (SELECT 1 FROM lfh.aac_screening_request q
                       WHERE q.id = lfh.screening_reopened_by(a.id, p.client_id) AND q.status = 'scheduled')
  FROM lfh.appointment_participant p
  JOIN lfh.appointment a ON a.id = p.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE p.id = p_participant_id
    AND (lfh.is_office() OR (lfh.actor_role() = 'therapist' AND a.therapist_id = lfh.actor_therapist_id()))
$$;
REVOKE ALL ON FUNCTION lfh.record_effects(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.record_effects(uuid) TO lfh_app;

-- =========================================================================================================
-- 7. The email of a parent with no account (ADR 0025 Decisions 2 and 4; SKILL.md §3.17, §8.15)
-- =========================================================================================================
-- Office only: 'done', 'same' (already on file), 'has_account' (the parent changes it in the account), 'not_found'. The
-- guardian row is locked, so a sign-up with an invite at the same moment comes first or after. The family leaves the
-- undelivered list: the old address's flag goes, unless another family or account still uses that address. The change log
-- keeps who and when, never the address (DM 3.8).
CREATE OR REPLACE FUNCTION lfh.set_contact_email(p_guardian_id uuid, p_email text) RETURNS text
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
  IF v_g.contact_email IS NOT DISTINCT FROM p_email THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.guardian SET contact_email = p_email WHERE id = p_guardian_id;    -- CHECK guardian_email_lower
  DELETE FROM lfh.email_delivery_issue e
  WHERE e.email = v_g.contact_email
    AND NOT EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.contact_email = e.email)
    AND NOT EXISTS (SELECT 1 FROM lfh.app_user u WHERE u.email = e.email);
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.set_contact_email(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.set_contact_email(uuid, text) TO lfh_app;

-- =========================================================================================================
-- 8. Recording during the session doesn't take the family's link away (§7.4)
-- =========================================================================================================
CREATE OR REPLACE FUNCTION lfh.join_link(p_appointment_id uuid) RETURNS text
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
      -- Own seat confirmed, or recorded, either way, while the session still runs (0036). An unpaid seat is never
      -- either (gate 3.11), so it gets no link even when the other Dyad family's seat confirmed the appointment
      -- (case 3, SKILL.md §5.23). The statuses that keep the link are this one list.
      WHEN 'parent'      THEN EXISTS (SELECT 1 FROM lfh.appointment_participant p
                                      WHERE p.appointment_id = v_appt.id AND p.status IN ('confirmed', 'attended', 'no_show')
                                        AND lfh.can_see_client(p.client_id))
                         AND now() >= lower(v_appt.slot) - (SELECT s.join_window_before FROM lfh.clinic_setting s)
                         AND now() <  upper(v_appt.slot)
      ELSE false END;
  END IF;
  IF coalesce(v_ok, false) THEN
    SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = v_appt.id),
                    (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = v_appt.therapist_id))
      INTO v_url;
  END IF;
  INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource, appointment_id, outcome)
  VALUES (lfh.actor_id(), v_role, nullif(current_setting('app.request_id', true), ''),
          'join_link', 'meeting_url', p_appointment_id,
          CASE WHEN v_url IS NOT NULL THEN 'allowed'
               WHEN v_appt.id IS NULL THEN 'not_found' ELSE 'denied' END::audit.access_outcome);
  RETURN v_url;            -- NULL on deny; the API answers 404 and commits, so the log row stays
END $$;
REVOKE ALL ON FUNCTION lfh.join_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.join_link(uuid) TO lfh_app;

-- migrate:down
-- Removes the two triggers and the new functions, and puts back 0025's screening_transition(), 0005's
-- appointment_seat_checks() and participant_status_sync(), and 0007's join_link(). Kept on purpose: rule_prerequisite_done() and step_guard() as
-- above, because the earlier ones would count an ended step as done again and open services the clinic closed; every row
-- (§12.13). Roll the API back first: this release calls the functions.
SET LOCAL lock_timeout = '5s';

DROP TRIGGER b_participant_record_rules ON lfh.appointment_participant;
DROP TRIGGER b_appointment_recorded ON lfh.appointment;
REVOKE EXECUTE ON FUNCTION lfh.rule_prerequisite_done(uuid, uuid) FROM lfh_app;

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

CREATE OR REPLACE FUNCTION lfh.appointment_seat_checks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt        lfh.booking_type;
  v_confirmed integer;
  v_taken     integer;
BEGIN
  SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') AND NOT v_bt.is_class THEN
    SELECT count(*) INTO v_confirmed FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status = 'confirmed';
    IF NEW.setup_complete_at IS NULL OR v_confirmed < 1 THEN
      RAISE EXCEPTION 'appointment not set up or no confirmed seat' USING ERRCODE = 'LF011';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.class_capacity IS DISTINCT FROM OLD.class_capacity AND NEW.class_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_taken FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status IN ('pending', 'confirmed', 'attended', 'no_show');
    IF NEW.class_capacity < v_taken THEN
      RAISE EXCEPTION 'class capacity below the seats taken' USING ERRCODE = 'LF012';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION lfh.participant_status_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_bt   lfh.booking_type;
BEGIN
  SELECT * INTO v_appt FROM lfh.appointment WHERE id = NEW.appointment_id FOR UPDATE;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  IF NOT v_bt.is_class AND v_appt.status NOT IN ('cancelled', 'completed') THEN
    -- 1. Set-up: the first time the appointment holds min_clients live seats (Dyad minimum checked here).
    IF v_appt.setup_complete_at IS NULL
       AND (SELECT count(*) FROM lfh.appointment_participant p
            WHERE p.appointment_id = v_appt.id AND p.status IN ('pending', 'confirmed')) >= v_bt.min_clients THEN
      UPDATE lfh.appointment SET setup_complete_at = now() WHERE id = v_appt.id;
      v_appt.setup_complete_at := now();
    END IF;
    -- 2. Follow (G2): a set-up appointment still pending is confirmed as soon as ANY seat is confirmed.
    IF v_appt.status = 'pending' AND v_appt.setup_complete_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM lfh.appointment_participant p
                   WHERE p.appointment_id = v_appt.id AND p.status = 'confirmed') THEN
      UPDATE lfh.appointment SET status = 'confirmed' WHERE id = v_appt.id;   -- runs the 3.2 check
    END IF;
    -- 3. Single-client: cancelling the only seat cancels the appointment.
    IF v_bt.max_clients = 1 AND NEW.status = 'cancelled' AND (TG_OP = 'INSERT' OR OLD.status <> 'cancelled')
       AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant p
                       WHERE p.appointment_id = v_appt.id AND p.status <> 'cancelled') THEN
      UPDATE lfh.appointment
      SET status = 'cancelled',
          cancellation_reason = CASE WHEN lfh.actor_role() = 'parent' THEN 'parent_request'::lfh.cancellation_reason
                                     ELSE 'other'::lfh.cancellation_reason END
      WHERE id = v_appt.id;
    END IF;
  END IF;

  -- Attendance completes the step (prerequisite gate) and an AAC screening request.
  IF NEW.status = 'attended' AND (TG_OP = 'INSERT' OR OLD.status <> 'attended') THEN
    INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, participant_id, marked_by_user_id)
    VALUES (NEW.client_id, v_bt.id, 'attended_appointment', NEW.id, coalesce(lfh.actor_id(), NEW.booked_by_user_id))
    ON CONFLICT DO NOTHING;
    UPDATE lfh.aac_screening_request SET status = 'completed'
    WHERE screening_appointment_id = v_appt.id AND client_id = NEW.client_id AND status = 'scheduled';
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION lfh.join_link(p_appointment_id uuid) RETURNS text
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
      -- Own seat must be confirmed: an unpaid seat is never confirmed (gate 3.11), so it gets no link even
      -- when the other Dyad family's seat confirmed the appointment (case 3, SKILL.md §5.23).
      WHEN 'parent'      THEN EXISTS (SELECT 1 FROM lfh.appointment_participant p
                                      WHERE p.appointment_id = v_appt.id AND p.status = 'confirmed'
                                        AND lfh.can_see_client(p.client_id))
                         AND now() >= lower(v_appt.slot) - (SELECT s.join_window_before FROM lfh.clinic_setting s)
                         AND now() <  upper(v_appt.slot)
      ELSE false END;
  END IF;
  IF coalesce(v_ok, false) THEN
    SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = v_appt.id),
                    (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = v_appt.therapist_id))
      INTO v_url;
  END IF;
  INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource, appointment_id, outcome)
  VALUES (lfh.actor_id(), v_role, nullif(current_setting('app.request_id', true), ''),
          'join_link', 'meeting_url', p_appointment_id,
          CASE WHEN v_url IS NOT NULL THEN 'allowed'
               WHEN v_appt.id IS NULL THEN 'not_found' ELSE 'denied' END::audit.access_outcome);
  RETURN v_url;            -- NULL on deny; the API answers 404 and commits, so the log row stays
END $$;

DROP FUNCTION lfh.set_contact_email(uuid, text);
DROP FUNCTION lfh.record_effects(uuid);
DROP FUNCTION lfh.screening_follow_record(uuid, uuid, boolean);
DROP FUNCTION lfh.screening_reopened_by(uuid, uuid);
DROP FUNCTION lfh.screening_after_missed(uuid);
DROP FUNCTION lfh.attended_elsewhere(uuid);
DROP FUNCTION lfh.appointment_recorded_guard();
DROP FUNCTION lfh.participant_record_rules();
