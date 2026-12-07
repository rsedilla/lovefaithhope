-- migrate:up
-- 0007 access: helper predicates, callable functions, table and column grants, row-level security policies
-- (DM §10 item 7; 4.1-4.8, 5, 6; SKILL.md §4). Every function is created, revoked from PUBLIC and granted in this
-- one transaction, so there is no window where it is open. Until this migration no app login had a grant on any
-- table (fail closed, DM §10).

-- =========================================================================================================
-- 1. Helper predicates (DM 4.3). STABLE SECURITY DEFINER, about the actor only (never a parameter for who is
--    asking). An unknown ID gives false, the same as "not allowed". EXECUTE for lfh_app.
-- =========================================================================================================
CREATE FUNCTION lfh.actor_guardian_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT g.id FROM lfh.guardian g
  WHERE lfh.actor_role() = 'parent' AND g.user_id = lfh.actor_id()
$$;

CREATE FUNCTION lfh.actor_therapist_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT t.id FROM lfh.therapist t
  WHERE lfh.actor_role() IS NOT NULL AND lfh.actor_role() <> 'parent' AND t.user_id = lfh.actor_id()
$$;

-- How long a therapist keeps seeing past clients is WAITING §16.23 (CLAUDE.md case 5): no time limit here.
-- Interim for §16.23 (Chief AI, guardian finding 1): a therapist's CANCELLED seats never make a client visible,
-- so a seat inserted or moved to cancelled can't be used to reveal a child.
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

-- Caseload for adding seats (SKILL.md §4.2; ADR 0014 Decision 8): the client already has a live (not cancelled)
-- seat in one of the acting therapist's appointments, or eligibility this therapist granted and hasn't revoked.
-- p_exclude_seat_id is the seat being added: it never counts toward its own caseload test (the AFTER rules
-- trigger sees it). Narrower than can_see_client's therapist branch (which still counts revoked eligibility,
-- WAITING §16.23), so adding a seat never widens what a therapist sees.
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

-- "Sees what they submitted" (ADR 0002): the parent created the client, and there is no link yet or only a
-- pending link from this parent's guardian row.
CREATE FUNCTION lfh.is_own_pending_submission(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent' AND EXISTS (
    SELECT 1 FROM lfh.client c
    WHERE c.id = p_client_id AND c.created_by_user_id = lfh.actor_id()
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                      WHERE l.client_id = c.id AND l.status = 'confirmed')
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                      JOIN lfh.guardian g ON g.id = l.guardian_id
                      WHERE l.client_id = c.id AND l.status = 'pending'
                        AND g.user_id IS DISTINCT FROM lfh.actor_id())), false)
$$;

CREATE FUNCTION lfh.client_created_by_actor(p_client_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() IS NOT NULL AND EXISTS (
    SELECT 1 FROM lfh.client c WHERE c.id = p_client_id AND c.created_by_user_id = lfh.actor_id()), false)
$$;

CREATE FUNCTION lfh.can_see_appointment(p_appointment_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(CASE lfh.actor_role()
    WHEN 'coordinator' THEN true
    WHEN 'admin'       THEN true
    WHEN 'therapist'   THEN EXISTS (SELECT 1 FROM lfh.appointment a
                                    WHERE a.id = p_appointment_id AND a.therapist_id = lfh.actor_therapist_id())
    WHEN 'parent'      THEN EXISTS (SELECT 1 FROM lfh.appointment_participant p
                                    WHERE p.appointment_id = p_appointment_id AND lfh.can_see_client(p.client_id))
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

-- Not can_see_client: a second guardian of the same child can't pay for a seat that isn't theirs (F1).
CREATE FUNCTION lfh.parent_may_pay_seat(p_participant_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent' AND EXISTS (
    SELECT 1 FROM lfh.appointment_participant s
    JOIN lfh.appointment a ON a.id = s.appointment_id
    JOIN lfh.guardian g    ON g.id = s.guardian_id
    WHERE s.id = p_participant_id AND g.user_id = lfh.actor_id()
      AND s.status = 'pending' AND s.payment_required AND a.status <> 'cancelled'), false)
$$;

CREATE FUNCTION lfh.payment_uploaded_by_actor(p_payment_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent' AND EXISTS (
    SELECT 1 FROM lfh.payment p
    WHERE p.id = p_payment_id AND p.uploaded_by_user_id = lfh.actor_id() AND p.status = 'submitted'), false)
$$;

-- Internal (no grant, M3): only register_push() calls it, because lfh_app has no grant on user_session.
CREATE FUNCTION lfh.session_is_actors(p_session_id_hash bytea) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() IS NOT NULL AND EXISTS (
    SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
    WHERE s.id_hash = p_session_id_hash AND s.user_id = lfh.actor_id()
      AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
      AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)), false)
$$;

REVOKE ALL ON FUNCTION lfh.actor_guardian_id(), lfh.actor_therapist_id(), lfh.can_see_client(uuid),
  lfh.on_actors_caseload(uuid, uuid), lfh.is_own_pending_submission(uuid), lfh.client_created_by_actor(uuid), lfh.can_see_appointment(uuid),
  lfh.parent_may_join_appointment(uuid), lfh.parent_may_pay_seat(uuid), lfh.payment_uploaded_by_actor(uuid),
  lfh.session_is_actors(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.actor_guardian_id(), lfh.actor_therapist_id(), lfh.can_see_client(uuid),
  lfh.on_actors_caseload(uuid, uuid), lfh.is_own_pending_submission(uuid), lfh.client_created_by_actor(uuid), lfh.can_see_appointment(uuid),
  lfh.parent_may_join_appointment(uuid), lfh.parent_may_pay_seat(uuid), lfh.payment_uploaded_by_actor(uuid)
  TO lfh_app;

-- =========================================================================================================
-- 2. Per-account cool-down (DM 1.1; ADR 0015 Decision 2; SKILL.md §3.18). Invoker, EXECUTE for lfh_auth only.
--    The values are SKILL.md §3.18's; changing them is a new migration replacing this function.
-- =========================================================================================================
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
REVOKE ALL ON FUNCTION lfh.auth_cooldown_until(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.auth_cooldown_until(uuid) TO lfh_auth;

-- Backstop: no session becomes second-factor verified during a cool-down (LF040). Invoker on purpose (the only
-- login that updates sessions is lfh_auth, which may execute auth_cooldown_until()). Internal, no grant.
CREATE FUNCTION lfh.session_verify_cooldown_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF lfh.auth_cooldown_until(NEW.user_id) IS NOT NULL THEN
    RAISE EXCEPTION 'too many attempts, try again later' USING ERRCODE = 'LF040';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.session_verify_cooldown_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_session_verify_cooldown BEFORE UPDATE OF mfa_verified_at ON lfh.user_session
  FOR EACH ROW WHEN (OLD.mfa_verified_at IS NULL AND NEW.mfa_verified_at IS NOT NULL)
  EXECUTE FUNCTION lfh.session_verify_cooldown_guard();

-- =========================================================================================================
-- 3. Callable functions (DM 4.7, 5, 6). Each starts with its actor check.
-- =========================================================================================================

-- Free slots (DM 5). Time ranges only, never names or IDs of other bookings. Empty set when not allowed (N8).
CREATE FUNCTION lfh.free_slots(p_therapist_id uuid, p_booking_type_id uuid, p_mode lfh.session_mode,
                               p_from date, p_to date)
RETURNS SETOF tstzrange
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role  text := lfh.actor_role();
  v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
  IF v_role IS NULL OR p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 31
     OR p_from < v_today
     OR NOT EXISTS (SELECT 1 FROM lfh.therapist t WHERE t.id = p_therapist_id AND t.is_active)
     OR NOT EXISTS (SELECT 1 FROM lfh.therapist_booking_type tb
                    WHERE tb.therapist_id = p_therapist_id AND tb.booking_type_id = p_booking_type_id
                      AND tb.is_active)
     OR NOT EXISTS (SELECT 1 FROM lfh.booking_type b
                    WHERE b.id = p_booking_type_id AND b.is_active
                      AND CASE p_mode WHEN 'online' THEN b.online_allowed ELSE b.face_to_face_allowed END
                      AND (v_role <> 'parent' OR b.rules_approved_at IS NOT NULL)) THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH bt AS (
    SELECT CASE p_mode WHEN 'online' THEN b.duration_online_min ELSE b.duration_face_to_face_min END AS dur_min,
           b.slot_step_min, b.buffer_after_min, b.min_lead_time, b.max_advance
    FROM lfh.booking_type b WHERE b.id = p_booking_type_id
  ),
  win AS (
    SELECT tstzrange(p_from::timestamp AT TIME ZONE 'Asia/Manila',
                     (p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila') AS w
  ),
  days AS (
    SELECT d::date AS day FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') AS d
  ),
  working AS (
    SELECT coalesce(range_agg(tstzrange((d.day + h.start_local) AT TIME ZONE 'Asia/Manila',
                                        (d.day + h.end_local)   AT TIME ZONE 'Asia/Manila')),
                    '{}'::tstzmultirange) AS mr
    FROM days d
    JOIN lfh.therapist_weekly_hours h
      ON h.therapist_id = p_therapist_id
     AND h.iso_weekday  = extract(isodow FROM d.day)
     AND d.day >= h.valid_from
     AND (h.valid_to IS NULL OR d.day <= h.valid_to)
     AND CASE p_mode WHEN 'online' THEN h.allows_online ELSE h.allows_face_to_face END
  ),
  blocked AS (
    SELECT coalesce(range_agg(x.b), '{}'::tstzmultirange) AS mr
    FROM (
      SELECT t.period AS b FROM lfh.therapist_time_off t, win
      WHERE t.therapist_id = p_therapist_id AND t.period && win.w
      UNION ALL
      SELECT c.period FROM lfh.clinic_closure c, win WHERE c.period && win.w
      UNION ALL
      SELECT tstzrange(lower(a.slot), upper(a.slot) + make_interval(mins => b2.buffer_after_min))
      FROM lfh.appointment a JOIN lfh.booking_type b2 ON b2.id = a.booking_type_id, win
      WHERE a.therapist_id = p_therapist_id AND a.status <> 'cancelled' AND a.slot && win.w
    ) x
  ),
  free AS (
    SELECT unnest(working.mr - blocked.mr) AS r FROM working, blocked
  ),
  allowed_rooms AS (
    SELECT rm.id FROM lfh.room rm
    WHERE rm.is_active
      AND (NOT EXISTS (SELECT 1 FROM lfh.booking_type_room r WHERE r.booking_type_id = p_booking_type_id)
           OR EXISTS (SELECT 1 FROM lfh.booking_type_room r
                      WHERE r.booking_type_id = p_booking_type_id AND r.room_id = rm.id))
  )
  SELECT tstzrange(s, s + make_interval(mins => bt.dur_min))
  FROM free, bt,
       generate_series(lower(free.r),
                       upper(free.r) - make_interval(mins => bt.dur_min + bt.buffer_after_min),
                       make_interval(mins => bt.slot_step_min)) AS s
  WHERE s >= now() + bt.min_lead_time
    AND s <= now() + bt.max_advance
    AND (p_mode = 'online'
         OR EXISTS (SELECT 1 FROM allowed_rooms ar
                    WHERE NOT EXISTS (SELECT 1 FROM lfh.appointment a2
                                      WHERE a2.room_id = ar.id AND a2.status <> 'cancelled'
                                        AND a2.slot && tstzrange(s, s + make_interval(mins => bt.dur_min)))))
  ORDER BY s
  LIMIT 200;
END $$;
REVOKE ALL ON FUNCTION lfh.free_slots(uuid, uuid, lfh.session_mode, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.free_slots(uuid, uuid, lfh.session_mode, date, date) TO lfh_app;

-- Types this client may book now (DM 4.9: the same rule predicates as the participant rules trigger).
-- can_see_client first (M3b): a parent with only a pending link, or another family's child, gets nothing.
CREATE FUNCTION lfh.bookable_types(p_client_id uuid)
RETURNS TABLE (booking_type_id uuid, code text, name text, booking_mode lfh.booking_mode)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role  text := lfh.actor_role();
  v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
  IF v_role IS NULL OR NOT lfh.can_see_client(p_client_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT b.id, b.code, b.name, b.booking_mode
  FROM lfh.booking_type b
  WHERE b.is_active
    AND (v_role <> 'parent' OR lfh.rule_parent_may_book(p_client_id, b.id, NULL) IS NULL)
    AND lfh.rule_age_ok(p_client_id, b.id, v_today)
    AND lfh.rule_eligible(p_client_id, b.id)
    AND lfh.rule_prerequisite_done(p_client_id, b.id)
  ORDER BY b.code;
END $$;
REVOKE ALL ON FUNCTION lfh.bookable_types(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.bookable_types(uuid) TO lfh_app;

-- Seat counts of an open class only (M3c). Counts, never who holds the seats.
CREATE FUNCTION lfh.class_seats(p_appointment_id uuid)
RETURNS TABLE (seats_left integer, waitlist_count integer, class_cutoff_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF lfh.actor_role() IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT greatest(a.class_capacity - count(*) FILTER (WHERE p.status IN ('pending', 'confirmed')), 0)::integer,
         (count(*) FILTER (WHERE p.status = 'waitlisted'))::integer,
         a.class_cutoff_at
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  LEFT JOIN lfh.appointment_participant p ON p.appointment_id = a.id
  WHERE a.id = p_appointment_id AND b.is_class AND a.status IN ('tentative', 'confirmed')
  GROUP BY a.id, a.class_capacity, a.class_cutoff_at;
END $$;
REVOKE ALL ON FUNCTION lfh.class_seats(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.class_seats(uuid) TO lfh_app;

-- Zoom link (DM 4.7, 4.8; SKILL.md §7). VOLATILE; NULL on deny; every call logged, also denied ones (S10).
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
REVOKE ALL ON FUNCTION lfh.join_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.join_link(uuid) TO lfh_app;

-- Invites (F9, SKILL.md §3.19). The hash is written and compared only inside these definer functions.
CREATE FUNCTION lfh.create_invite(p_guardian_id uuid, p_code_hmac bytea, p_expires_at timestamptz) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT lfh.is_office()
     OR p_expires_at IS NULL OR p_expires_at > now() + interval '72 hours' OR p_expires_at <= now()
     OR NOT EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = p_guardian_id AND g.user_id IS NULL
                    AND g.anonymised_at IS NULL) THEN
    RETURN NULL;
  END IF;
  UPDATE lfh.link_invite SET voided_at = now()
  WHERE guardian_id = p_guardian_id AND consumed_at IS NULL AND voided_at IS NULL;
  INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id)
  VALUES (p_guardian_id, p_code_hmac, p_expires_at, lfh.actor_id())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION lfh.create_invite(uuid, bytea, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.create_invite(uuid, bytea, timestamptz) TO lfh_app;

-- Always commits (no raise) so failed attempts are counted and logged; returns nothing about the child.
CREATE FUNCTION lfh.consume_invite(p_code_hmac bytea) RETURNS lfh.invite_result
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_user   lfh.app_user;
  v_inv    lfh.link_invite;
  v_rid    text := nullif(current_setting('app.request_id', true), '');
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN 'invalid';
  END IF;
  -- 1. Two invites redeemed at once by one account run one after the other.
  SELECT * INTO v_user FROM lfh.app_user WHERE id = lfh.actor_id() FOR UPDATE;
  -- 2. Per-account limit: 5 failures in 24 h.
  IF (SELECT count(*) FROM audit.auth_event e
      WHERE e.user_id = v_user.id AND e.kind = 'invite_failed'
        AND e.occurred_at > now() - interval '24 hours') >= 5 THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (v_user.id, 'invite_failed', v_user.id, v_rid);
    RETURN 'locked';
  END IF;
  -- 3. Already has a guardian row (with or without links): staff merge path (F7). Before any code compare.
  IF EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.user_id = v_user.id) THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (v_user.id, 'invite_needs_staff', v_user.id, v_rid);
    RETURN 'needs_staff';
  END IF;
  -- 4. Candidate: the live invite of a guardian whose contact_email is this verified email; else the live
  --    invite with this hash whose guardian has no contact_email (S7).
  SELECT i.* INTO v_inv FROM lfh.link_invite i JOIN lfh.guardian g ON g.id = i.guardian_id
  WHERE i.consumed_at IS NULL AND i.voided_at IS NULL AND i.expires_at > now()
    AND v_user.email_verified_at IS NOT NULL AND g.contact_email = v_user.email
  ORDER BY i.created_at DESC LIMIT 1
  FOR UPDATE OF i;
  IF NOT FOUND THEN
    SELECT i.* INTO v_inv FROM lfh.link_invite i JOIN lfh.guardian g ON g.id = i.guardian_id
    WHERE i.consumed_at IS NULL AND i.voided_at IS NULL AND i.expires_at > now()
      AND g.contact_email IS NULL AND g.user_id IS NULL AND i.code_hash = p_code_hmac
    LIMIT 1
    FOR UPDATE OF i;
  END IF;
  -- 5. No candidate or a hash mismatch.
  IF v_inv.id IS NULL OR v_inv.code_hash <> p_code_hmac THEN
    IF v_inv.id IS NOT NULL THEN
      UPDATE lfh.link_invite
      SET failed_attempts = failed_attempts + 1,
          voided_at = CASE WHEN failed_attempts + 1 >= 5 THEN now() END
      WHERE id = v_inv.id;
      IF v_inv.failed_attempts + 1 >= 5 THEN
        INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
        VALUES (v_user.id, 'invite_voided', v_user.id, v_rid);
      END IF;
    END IF;
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (v_user.id, 'invite_failed', v_user.id, v_rid);
    IF (SELECT count(*) FROM audit.auth_event e
        WHERE e.user_id = v_user.id AND e.kind = 'invite_failed'
          AND e.occurred_at > now() - interval '24 hours') >= 5 THEN
      RETURN 'locked';
    END IF;
    RETURN 'invalid';
  END IF;
  -- 6. Match: attach the account to the clinic's guardian row.
  UPDATE lfh.guardian SET user_id = v_user.id, contact_email = NULL WHERE id = v_inv.guardian_id;
  UPDATE lfh.link_invite SET consumed_at = now(), consumed_by_user_id = v_user.id WHERE id = v_inv.id;
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
  VALUES (v_user.id, 'invite_consumed', v_user.id, v_rid);
  RETURN 'linked';
END $$;
REVOKE ALL ON FUNCTION lfh.consume_invite(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.consume_invite(bytea) TO lfh_app;

-- Shared by delete_own_account() and anonymise_family(): removes the login, keeps the clinic's records (DM 6.2,
-- draft 3.4; guardian finding 7, Chief AI). The guardian record is unlinked (user_id = NULL) and stamped
-- account_deleted_at, which CHECK guardian_reachable accepts; the clinic can later re-invite the parent or
-- record a new contact email. Pending notices to the login or to its guardian record are cancelled.
-- Internal, no grant.
CREATE FUNCTION lfh.erase_account(p_user_id uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  UPDATE lfh.notification SET status = 'cancelled', payload = NULL
  WHERE status = 'pending'
    AND (recipient_user_id = p_user_id
         OR recipient_guardian_id IN (SELECT g.id FROM lfh.guardian g WHERE g.user_id = p_user_id));
  DELETE FROM lfh.auth_code               WHERE user_id = p_user_id;
  DELETE FROM lfh.notification_preference WHERE user_id = p_user_id;
  DELETE FROM lfh.idempotency_key         WHERE user_id = p_user_id;
  DELETE FROM lfh.user_session            WHERE user_id = p_user_id;      -- push subscriptions cascade
  UPDATE lfh.guardian SET user_id = NULL, account_deleted_at = now() WHERE user_id = p_user_id;
  UPDATE lfh.app_user
  SET status = 'erased', erased_at = now(), email = 'erased+' || id::text || '@invalid',
      password_hash = NULL, password_changed_at = NULL, display_name = 'Erased user',
      last_signin_at = NULL, email_verified_at = NULL
  WHERE id = p_user_id AND status <> 'erased';
END $$;
REVOKE ALL ON FUNCTION lfh.erase_account(uuid) FROM PUBLIC;

CREATE FUNCTION lfh.delete_own_account() RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_user     uuid := lfh.actor_id();
  v_guardian uuid;
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM lfh.app_user WHERE id = v_user FOR UPDATE;
  SELECT g.id INTO v_guardian FROM lfh.guardian g WHERE g.user_id = v_user;
  PERFORM lfh.erase_account(v_user);
  INSERT INTO lfh.privacy_request (kind, guardian_id, requested_by_user_id, status, outcome_code, completed_at)
  VALUES ('account_deletion', v_guardian, v_user, 'completed', 'deleted', now());
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.delete_own_account() TO lfh_app;

-- Admin MFA reset (G1, SKILL.md §3.16). One transaction: all or nothing.
CREATE FUNCTION lfh.admin_reset_mfa(p_user_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'admin' OR p_user_id IS NOT DISTINCT FROM lfh.actor_id() THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM lfh.app_user WHERE id = p_user_id AND role <> 'parent' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE lfh.app_user SET mfa_reset_at = now() WHERE id = p_user_id;
  DELETE FROM lfh.user_session      WHERE user_id = p_user_id;
  DELETE FROM lfh.mfa_recovery_code WHERE user_id = p_user_id;
  DELETE FROM lfh.staff_mfa         WHERE user_id = p_user_id;
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
  VALUES (p_user_id, 'mfa_reset_by_admin', lfh.actor_id(), nullif(current_setting('app.request_id', true), ''));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.admin_reset_mfa(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.admin_reset_mfa(uuid) TO lfh_app;

-- Erasure of a family (DM 6.2 item 2). Re-pointing a shared child's seats to the remaining guardian is
-- NEEDS CLINIC APPROVAL (custody cases); periods and legal holds are NEEDS COUNSEL REVIEW.
CREATE FUNCTION lfh.anonymise_family(p_guardian_id uuid, p_privacy_request_id uuid) RETURNS boolean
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
      WHERE guardian_id = p_guardian_id AND client_id = r.client_id;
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
REVOKE ALL ON FUNCTION lfh.anonymise_family(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.anonymise_family(uuid, uuid) TO lfh_app;

-- Nightly retention (DM 6.1, answer A2). EXECUTE for lfh_worker only. Every period here is a PLACEHOLDER
-- (NEEDS CLINIC APPROVAL, NEEDS COUNSEL REVIEW; WAITING SKILL.md §16.27, payment images §16.59). Changing a
-- period is a reviewed migration. No change-log purge: it is kept at least as long as the records (6.1).
CREATE FUNCTION lfh.run_retention() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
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
  DELETE FROM lfh.guardian_client_link WHERE status = 'pending' AND created_at < now() - interval '90 days';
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
REVOKE ALL ON FUNCTION lfh.run_retention() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.run_retention() TO lfh_worker;

-- The Zoom link for an email being sent, only if the owner turned it on (ADR 0005 Option A; S10). Judged on
-- the notice's own SEAT (guardian finding 13; SKILL.md §7.4, §7.14): the seat is confirmed (so paid, §5.23), the
-- appointment is online, not cancelled and still at the notice's revision.
CREATE FUNCTION lfh.meeting_link_for_notification(p_notification_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = a.id),
                  (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = a.therapist_id))
  FROM lfh.notification n
  JOIN lfh.appointment_participant p ON p.id = n.participant_id AND p.appointment_id = n.appointment_id
  JOIN lfh.appointment a ON a.id = n.appointment_id
  CROSS JOIN lfh.clinic_setting s
  WHERE session_user = 'lfh_worker'
    AND n.id = p_notification_id AND n.channel = 'email'
    AND n.kind IN ('booking_confirmed', 'seat_confirmed', 'reminder') AND n.status = 'sending'
    AND p.status = 'confirmed'
    AND a.mode = 'online' AND a.status NOT IN ('cancelled', 'completed') AND a.revision = n.appointment_revision
    AND s.email_includes_meeting_link
$$;
REVOKE ALL ON FUNCTION lfh.meeting_link_for_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.meeting_link_for_notification(uuid) TO lfh_worker;

-- Payment approval (DM 3.11; SKILL.md §5.25). A refused confirm raises and rolls the approval back.
CREATE FUNCTION lfh.approve_payment(p_payment_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_pay  lfh.payment;
  v_seat lfh.appointment_participant;
BEGIN
  IF NOT lfh.is_office() THEN
    RETURN false;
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
  UPDATE lfh.payment SET status = 'approved', reviewed_by_user_id = lfh.actor_id(), reviewed_at = now()
  WHERE id = v_pay.id;
  -- Confirms THIS seat only; runs the gate (now satisfied), capacity, rules and the status sync.
  UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = v_seat.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.approve_payment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.approve_payment(uuid) TO lfh_app;

CREATE FUNCTION lfh.reject_payment(p_payment_id uuid, p_reason lfh.payment_reject_reason) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_pay lfh.payment;
BEGIN
  IF NOT lfh.is_office() OR p_reason IS NULL THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM lfh.appointment a JOIN lfh.appointment_participant s ON s.appointment_id = a.id
    JOIN lfh.payment p ON p.participant_id = s.id WHERE p.id = p_payment_id FOR UPDATE OF a;
  PERFORM 1 FROM lfh.appointment_participant s
    JOIN lfh.payment p ON p.participant_id = s.id WHERE p.id = p_payment_id FOR UPDATE OF s;
  SELECT * INTO v_pay FROM lfh.payment WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_pay.status <> 'submitted' THEN
    RAISE EXCEPTION 'payment is not waiting' USING ERRCODE = 'LF032';
  END IF;
  UPDATE lfh.payment
  SET status = 'rejected', reject_reason = p_reason, reviewed_by_user_id = lfh.actor_id(), reviewed_at = now()
  WHERE id = v_pay.id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.reject_payment(uuid, lfh.payment_reject_reason) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.reject_payment(uuid, lfh.payment_reject_reason) TO lfh_app;

-- The image, only to its uploader and the office; therapists never (SKILL.md §5.26). One access-log row per
-- call, allowed or not; a denied probe logs only the probed payment ID.
CREATE FUNCTION lfh.payment_proof_image(p_payment_id uuid) RETURNS TABLE (content_type text, image bytea)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role   text := lfh.actor_role();
  v_pay    lfh.payment;
  v_client uuid;
  v_appt   uuid;
  v_ok     boolean;
BEGIN
  SELECT p.* INTO v_pay FROM lfh.payment p WHERE p.id = p_payment_id;
  SELECT s.client_id, s.appointment_id INTO v_client, v_appt
  FROM lfh.appointment_participant s WHERE s.id = v_pay.participant_id;
  v_ok := v_pay.id IS NOT NULL AND v_role IS NOT NULL
          AND ((v_role = 'parent' AND v_pay.uploaded_by_user_id = lfh.actor_id())
               OR v_role IN ('coordinator', 'admin'));
  INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource,
                                client_id, appointment_id, payment_id, outcome)
  VALUES (lfh.actor_id(), v_role, nullif(current_setting('app.request_id', true), ''), 'view', 'payment_proof',
          CASE WHEN v_ok THEN v_client END, CASE WHEN v_ok THEN v_appt END, p_payment_id,
          CASE WHEN v_ok AND v_pay.image_deleted_at IS NULL THEN 'allowed'
               WHEN v_pay.id IS NULL OR (v_ok AND v_pay.image_deleted_at IS NOT NULL) THEN 'not_found'
               ELSE 'denied' END::audit.access_outcome);
  IF v_ok THEN
    RETURN QUERY SELECT i.content_type, i.image FROM lfh.payment_proof i WHERE i.payment_id = p_payment_id;
  END IF;
END $$;
REVOKE ALL ON FUNCTION lfh.payment_proof_image(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.payment_proof_image(uuid) TO lfh_app;

-- Amount due for one seat: the CURRENT fee line of the seat's booking type (WAITING §16.66); NULL when there is
-- no line or no amount (WAITING §16.64).
CREATE FUNCTION lfh.seat_amount_due(p_participant_id uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT f.amount_php
  FROM lfh.appointment_participant s
  JOIN lfh.appointment a ON a.id = s.appointment_id
  JOIN lfh.fee f ON f.booking_type_id = a.booking_type_id AND f.is_active
  WHERE s.id = p_participant_id AND s.payment_required
    AND (lfh.is_office()
         OR (lfh.actor_role() = 'parent' AND s.guardian_id = lfh.actor_guardian_id()))
  ORDER BY f.sort_order, f.id
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lfh.seat_amount_due(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.seat_amount_due(uuid) TO lfh_app;

-- Guardian contact columns (F10, WAITING §16.23): parent own row, office any, therapist none. One access-log
-- row per guardian ID asked for; more than 50 IDs: empty set and one denied row with guardian_id NULL.
CREATE FUNCTION lfh.guardian_contact(p_guardian_ids uuid[])
RETURNS TABLE (guardian_id uuid, contact_email text, mobile_phone text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role  text := lfh.actor_role();
  v_own   uuid := lfh.actor_guardian_id();
  v_rid   text := nullif(current_setting('app.request_id', true), '');
  v_id    uuid;
  v_ok    boolean;
  v_found boolean;
BEGIN
  IF coalesce(cardinality(p_guardian_ids), 0) > 50 THEN
    INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource, guardian_id, outcome)
    VALUES (lfh.actor_id(), v_role, v_rid, 'view', 'guardian_contact', NULL, 'denied');
    RETURN;
  END IF;
  FOREACH v_id IN ARRAY coalesce(p_guardian_ids, '{}'::uuid[]) LOOP
    v_found := EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = v_id);
    v_ok := v_found AND (v_role IN ('coordinator', 'admin') OR (v_role = 'parent' AND v_id = v_own));
    INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource, guardian_id, outcome)
    VALUES (lfh.actor_id(), v_role, v_rid, 'view', 'guardian_contact', v_id,
            -- Only the office learns "not found"; for anyone else an unknown ID looks like a denied one.
            CASE WHEN v_ok THEN 'allowed'
                 WHEN NOT v_found AND v_role IN ('coordinator', 'admin') THEN 'not_found'
                 ELSE 'denied' END::audit.access_outcome);
    IF v_ok THEN
      RETURN QUERY SELECT g.id, g.contact_email, g.mobile_phone FROM lfh.guardian g WHERE g.id = v_id;
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION lfh.guardian_contact(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.guardian_contact(uuid[]) TO lfh_app;

-- The only way to add or move a push subscription (M3, SKILL.md §8.22).
CREATE FUNCTION lfh.register_push(p_session_id_hash bytea, p_endpoint text, p_p256dh text, p_auth_secret text,
                                  p_device_label text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF lfh.actor_role() IS NULL OR NOT lfh.session_is_actors(p_session_id_hash) THEN
    RETURN false;
  END IF;
  DELETE FROM lfh.push_subscription WHERE endpoint = p_endpoint;
  INSERT INTO lfh.push_subscription (user_id, session_id_hash, endpoint, p256dh, auth_secret, device_label)
  VALUES (lfh.actor_id(), p_session_id_hash, p_endpoint, p_p256dh, p_auth_secret, p_device_label)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, session_id_hash = EXCLUDED.session_id_hash,
        p256dh = EXCLUDED.p256dh, auth_secret = EXCLUDED.auth_secret, device_label = EXCLUDED.device_label,
        last_success_at = NULL, last_failure_at = NULL, failure_count = 0;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.register_push(bytea, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.register_push(bytea, text, text, text, text) TO lfh_app;

-- =========================================================================================================
-- 4. Table and column grants (DM 4.5, 4.6). lfh_backup already has SELECT on every table by default
--    privileges (0001). No DELETE for lfh_app on history tables (S2, SKILL.md §4.20, §5.29).
-- =========================================================================================================
-- Accounts
GRANT SELECT (id, email, role, status, display_name, email_verified_at, password_changed_at,
              last_signin_at, erased_at, created_at, updated_at) ON lfh.app_user TO lfh_app;
GRANT INSERT (id, email, role, status, display_name)  ON lfh.app_user TO lfh_app;
GRANT UPDATE (display_name, role, status)             ON lfh.app_user TO lfh_app;
GRANT SELECT                                          ON lfh.app_user TO lfh_auth;
GRANT INSERT (id, email, role, status, display_name, password_hash, password_changed_at) ON lfh.app_user TO lfh_auth;
GRANT UPDATE (email, email_verified_at, password_hash, password_changed_at, last_signin_at, status)
                                                      ON lfh.app_user TO lfh_auth;
GRANT SELECT (id, email, role, status, display_name)  ON lfh.app_user TO lfh_worker;

GRANT SELECT, INSERT (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, device_label),
              UPDATE (last_seen_at, idle_expires_at, mfa_verified_at, device_label), DELETE
                                                      ON lfh.user_session TO lfh_auth;
GRANT SELECT, INSERT, UPDATE, DELETE                  ON lfh.auth_code TO lfh_auth;
GRANT SELECT, INSERT, UPDATE (last_used_step)         ON lfh.staff_mfa TO lfh_auth;
GRANT SELECT, INSERT, UPDATE (used_at), DELETE        ON lfh.mfa_recovery_code TO lfh_auth;
GRANT SELECT, INSERT, UPDATE, DELETE                  ON lfh.idempotency_key TO lfh_app;

-- People and links
GRANT SELECT (id, user_id, full_name, created_by_user_id, anonymised_at, account_deleted_at, created_at, updated_at)
                                                      ON lfh.guardian TO lfh_app;
GRANT INSERT (id, user_id, full_name, contact_email, mobile_phone, created_by_user_id) ON lfh.guardian TO lfh_app;
GRANT UPDATE (full_name, contact_email, mobile_phone) ON lfh.guardian TO lfh_app;
GRANT SELECT (id, user_id, full_name, contact_email)  ON lfh.guardian TO lfh_worker;
-- Column-level UPDATE (guardian finding 5): no creator, anonymisation or re-pointing of a link through the API.
GRANT SELECT, INSERT                                  ON lfh.client TO lfh_app;
GRANT UPDATE (given_name, family_name, preferred_name, date_of_birth, status) ON lfh.client TO lfh_app;
GRANT SELECT, INSERT                                  ON lfh.guardian_client_link TO lfh_app;
GRANT UPDATE (status, confirmed_by_user_id, confirmed_at, revoked_by_user_id, revoked_at, revoke_reason)
                                                      ON lfh.guardian_client_link TO lfh_app;
GRANT SELECT (id, guardian_id, expires_at, failed_attempts, voided_at, consumed_at, consumed_by_user_id,
              created_by_user_id, created_at, updated_at) ON lfh.link_invite TO lfh_app;
GRANT UPDATE (voided_at)                              ON lfh.link_invite TO lfh_app;
GRANT SELECT                                          ON lfh.therapist TO lfh_app;
GRANT INSERT (id, user_id, display_name, accepts_new_clients, is_active) ON lfh.therapist TO lfh_app;
GRANT UPDATE (display_name, accepts_new_clients, is_active)             ON lfh.therapist TO lfh_app;
GRANT SELECT (id, display_name)                       ON lfh.therapist TO lfh_worker;
GRANT SELECT, INSERT, UPDATE, DELETE                  ON lfh.meeting_link TO lfh_app;

-- Booking types, availability, eligibility
GRANT SELECT, INSERT, UPDATE, DELETE ON lfh.booking_type, lfh.room, lfh.booking_type_room,
                                        lfh.therapist_booking_type, lfh.telepractice_consent_text,
                                        lfh.clinic_closure TO lfh_app;
GRANT SELECT, UPDATE                 ON lfh.clinic_setting TO lfh_app;   -- one row; no INSERT or DELETE
GRANT SELECT ON lfh.booking_type, lfh.clinic_setting, lfh.room TO lfh_worker;
GRANT SELECT, INSERT (id, label, booking_type_id, amount_php, sort_order, is_active, updated_by_user_id),
              UPDATE (label, booking_type_id, amount_php, sort_order, is_active, updated_by_user_id)
                                                      ON lfh.fee TO lfh_app;
GRANT SELECT (id, label, amount_php, sort_order, is_active, booking_type_id) ON lfh.fee TO lfh_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON lfh.therapist_weekly_hours, lfh.therapist_time_off TO lfh_app;
GRANT SELECT, INSERT                 ON lfh.client_step_done TO lfh_app;
GRANT SELECT, INSERT, UPDATE         ON lfh.client_eligibility TO lfh_app;

-- Appointments, payments, consent, screening
GRANT SELECT, INSERT, UPDATE ON lfh.appointment TO lfh_app;
-- Seats: no UPDATE of slot (copied from the appointment, guardian finding 2), payment_required, the booker,
-- appointment, client or guardian.
GRANT SELECT, INSERT ON lfh.appointment_participant TO lfh_app;
GRANT UPDATE (status, telepractice_consent_id, override_rules, rule_override_reason, session_number, cancelled_at)
  ON lfh.appointment_participant TO lfh_app;
GRANT SELECT (id, booking_type_id, therapist_id, mode, room_id, slot, status, revision,
              class_capacity, class_min_to_run, class_cutoff_at, cancellation_reason)
                                                      ON lfh.appointment TO lfh_worker;
GRANT SELECT (id, appointment_id, guardian_id, status, slot, payment_required)
                                                      ON lfh.appointment_participant TO lfh_worker;
GRANT SELECT                                          ON lfh.booking_override TO lfh_app;
GRANT SELECT                                          ON lfh.payment TO lfh_app;
GRANT INSERT (id, participant_id, uploaded_by_user_id, method, reference_no) ON lfh.payment TO lfh_app;
GRANT UPDATE (status, withdrawn_at)                   ON lfh.payment TO lfh_app;
GRANT INSERT (payment_id, content_type, image)        ON lfh.payment_proof TO lfh_app;
GRANT SELECT, INSERT, UPDATE ON lfh.telepractice_consent, lfh.aac_screening_request TO lfh_app;
GRANT SELECT (id, guardian_id, client_id, status, screening_appointment_id)
                                                      ON lfh.aac_screening_request TO lfh_worker;
GRANT SELECT ON lfh.play_group_class, lfh.client_ready_for_dyad TO lfh_app;
GRANT SELECT ON lfh.play_group_class TO lfh_worker;

-- Outbox, push, email issues, privacy requests. Office reads the outbox without payload (codes stay hidden).
GRANT SELECT (id, kind, channel, recipient_user_id, recipient_guardian_id, appointment_id, appointment_revision,
              participant_id, reminder_offset, auth_code_id, link_id, screening_request_id,
              failed_notification_id, not_before, status, attempts, next_attempt_at, locked_at,
              last_error_code, provider_message_id, sent_at, created_at, updated_at)
                                                      ON lfh.notification TO lfh_app;
GRANT INSERT (id, kind, channel, recipient_user_id, auth_code_id, payload, not_before, status)
                                                      ON lfh.notification TO lfh_auth;
GRANT INSERT (id, kind, channel, recipient_user_id, appointment_id, appointment_revision,
              failed_notification_id, not_before, status)
                                                      ON lfh.notification TO lfh_worker;
GRANT SELECT, UPDATE (status, attempts, next_attempt_at, locked_at, last_error_code, provider_message_id,
                      sent_at, payload)               ON lfh.notification TO lfh_worker;
GRANT SELECT, INSERT, UPDATE ON lfh.notification_preference TO lfh_app;
GRANT SELECT                 ON lfh.notification_preference TO lfh_worker;
GRANT SELECT (id, endpoint, device_label, last_success_at, last_failure_at, created_at), DELETE
                                                      ON lfh.push_subscription TO lfh_app;
GRANT SELECT, UPDATE (last_success_at, last_failure_at, failure_count), DELETE
                                                      ON lfh.push_subscription TO lfh_worker;
GRANT SELECT                         ON lfh.email_delivery_issue TO lfh_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON lfh.email_delivery_issue TO lfh_worker;
GRANT SELECT, INSERT, UPDATE         ON lfh.privacy_request TO lfh_app;

-- Audit
-- INSERT has a column list: no login chooses id or occurred_at (the cool-down counts occurred_at, ADR 0015).
GRANT SELECT          ON audit.change_log TO lfh_app;
GRANT SELECT          ON audit.access_log TO lfh_app;
GRANT INSERT (actor_user_id, actor_role, request_id, action, resource, client_id, appointment_id, payment_id,
              guardian_id, outcome) ON audit.access_log TO lfh_app;
GRANT SELECT          ON audit.auth_event TO lfh_app;
GRANT SELECT          ON audit.auth_event TO lfh_auth;
GRANT INSERT (user_id, kind, actor_user_id, request_id) ON audit.auth_event TO lfh_auth;

-- =========================================================================================================
-- 5. Row-level security (DM 4.4, 4.5). A restrictive require_actor policy for lfh_app on every lfh and audit
--    table; then permissive policies per role. lfh_worker / lfh_auth get only policies written TO them.
-- =========================================================================================================
DO $$
DECLARE
  t regclass;
BEGIN
  FOR t IN SELECT c.oid::regclass FROM pg_class c
           WHERE c.relkind = 'r' AND c.relnamespace IN ('lfh'::regnamespace, 'audit'::regnamespace) LOOP
    EXECUTE format('CREATE POLICY require_actor ON %s AS RESTRICTIVE TO lfh_app '
                   'USING ((SELECT lfh.actor_role()) IS NOT NULL) '
                   'WITH CHECK ((SELECT lfh.actor_role()) IS NOT NULL)', t);
  END LOOP;
END $$;

-- app_user
CREATE POLICY app_user_self_select   ON lfh.app_user FOR SELECT TO lfh_app USING (id = (SELECT lfh.actor_id()));
CREATE POLICY app_user_office_select ON lfh.app_user FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY app_user_self_update   ON lfh.app_user FOR UPDATE TO lfh_app
  USING (id = (SELECT lfh.actor_id())) WITH CHECK (id = (SELECT lfh.actor_id()));
CREATE POLICY app_user_admin_update  ON lfh.app_user FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'admin') WITH CHECK ((SELECT lfh.actor_role()) = 'admin');
CREATE POLICY app_user_admin_insert  ON lfh.app_user FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'admin' AND role <> 'parent');
CREATE POLICY app_user_worker_read   ON lfh.app_user FOR SELECT TO lfh_worker USING (true);
CREATE POLICY app_user_auth_select   ON lfh.app_user FOR SELECT TO lfh_auth USING (true);
CREATE POLICY app_user_auth_insert   ON lfh.app_user FOR INSERT TO lfh_auth
  WITH CHECK (role = 'parent' AND status = 'pending_verification');
CREATE POLICY app_user_auth_update   ON lfh.app_user FOR UPDATE TO lfh_auth USING (true) WITH CHECK (true);

-- Sessions and second factor (lfh_auth only; every statement keyed by the session hash in the auth module).
CREATE POLICY session_auth_select ON lfh.user_session FOR SELECT TO lfh_auth USING (true);
CREATE POLICY session_auth_insert ON lfh.user_session FOR INSERT TO lfh_auth
  WITH CHECK (lfh.auth_cooldown_until(user_id) IS NULL);
CREATE POLICY session_auth_update ON lfh.user_session FOR UPDATE TO lfh_auth
  USING (true)
  WITH CHECK (mfa_verified_at IS NULL
              OR EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = user_session.user_id));
CREATE POLICY session_auth_delete ON lfh.user_session FOR DELETE TO lfh_auth USING (true);
CREATE POLICY auth_code_auth      ON lfh.auth_code FOR ALL TO lfh_auth USING (true) WITH CHECK (true);
CREATE POLICY staff_mfa_auth_select ON lfh.staff_mfa FOR SELECT TO lfh_auth USING (true);
CREATE POLICY staff_mfa_auth_update ON lfh.staff_mfa FOR UPDATE TO lfh_auth USING (true) WITH CHECK (true);
CREATE POLICY staff_mfa_auth_insert ON lfh.staff_mfa FOR INSERT TO lfh_auth
  WITH CHECK (EXISTS (SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
                      WHERE s.user_id = staff_mfa.user_id
                        AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
                        AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
                        AND u.status = 'active' AND u.role <> 'parent')
              AND lfh.auth_cooldown_until(staff_mfa.user_id) IS NULL);
CREATE POLICY recovery_code_auth_select ON lfh.mfa_recovery_code FOR SELECT TO lfh_auth USING (true);
CREATE POLICY recovery_code_auth_update ON lfh.mfa_recovery_code FOR UPDATE TO lfh_auth USING (true) WITH CHECK (true);
CREATE POLICY recovery_code_auth_delete ON lfh.mfa_recovery_code FOR DELETE TO lfh_auth USING (true);
CREATE POLICY recovery_code_auth_insert ON lfh.mfa_recovery_code FOR INSERT TO lfh_auth
  WITH CHECK (EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = mfa_recovery_code.user_id)
              AND EXISTS (SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
                          WHERE s.user_id = mfa_recovery_code.user_id
                            AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
                            AND s.mfa_verified_at IS NOT NULL
                            AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
                            AND u.status = 'active' AND u.role <> 'parent')
              AND lfh.auth_cooldown_until(mfa_recovery_code.user_id) IS NULL);
CREATE POLICY idempotency_own ON lfh.idempotency_key FOR ALL TO lfh_app
  USING (user_id = (SELECT lfh.actor_id())) WITH CHECK (user_id = (SELECT lfh.actor_id()));

-- guardian
CREATE POLICY guardian_parent_select ON lfh.guardian FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND user_id = (SELECT lfh.actor_id()));
CREATE POLICY guardian_therapist_select ON lfh.guardian FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist'
         AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                     WHERE l.guardian_id = guardian.id AND l.status = 'confirmed'
                       AND lfh.can_see_client(l.client_id)));
CREATE POLICY guardian_office_select ON lfh.guardian FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY guardian_parent_insert ON lfh.guardian FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND user_id = (SELECT lfh.actor_id())
              AND created_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY guardian_office_insert ON lfh.guardian FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office()) AND user_id IS NULL);
CREATE POLICY guardian_parent_update ON lfh.guardian FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND user_id = (SELECT lfh.actor_id()))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND user_id = (SELECT lfh.actor_id()));
CREATE POLICY guardian_office_update ON lfh.guardian FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY guardian_worker_read   ON lfh.guardian FOR SELECT TO lfh_worker USING (true);

-- client
CREATE POLICY client_select ON lfh.client FOR SELECT TO lfh_app
  USING (lfh.can_see_client(id) OR lfh.is_own_pending_submission(id));
CREATE POLICY client_parent_insert ON lfh.client FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND created_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY client_office_insert ON lfh.client FOR INSERT TO lfh_app WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY client_parent_update ON lfh.client FOR UPDATE TO lfh_app
  USING (lfh.is_own_pending_submission(id)) WITH CHECK (lfh.is_own_pending_submission(id));
CREATE POLICY client_office_update ON lfh.client FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- guardian_client_link
CREATE POLICY link_parent_select ON lfh.guardian_client_link FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id()));
CREATE POLICY link_staff_select ON lfh.guardian_client_link FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin') AND lfh.can_see_client(client_id));
CREATE POLICY link_parent_insert ON lfh.guardian_client_link FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND status = 'pending'
              AND guardian_id = (SELECT lfh.actor_guardian_id())
              AND requested_by_user_id = (SELECT lfh.actor_id())
              AND lfh.client_created_by_actor(client_id));
CREATE POLICY link_office_insert ON lfh.guardian_client_link FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY link_parent_update ON lfh.guardian_client_link FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id())
         AND status = 'pending')
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id()));
CREATE POLICY link_office_update ON lfh.guardian_client_link FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- link_invite: office reads (no code_hash column grant) and voids; inserts only through create_invite().
CREATE POLICY invite_office_select ON lfh.link_invite FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY invite_office_update ON lfh.link_invite FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- therapist
CREATE POLICY therapist_parent_select ON lfh.therapist FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND is_active);
CREATE POLICY therapist_staff_select ON lfh.therapist FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin'));
CREATE POLICY therapist_self_update ON lfh.therapist FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist' AND user_id = (SELECT lfh.actor_id()))
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist' AND user_id = (SELECT lfh.actor_id()));
CREATE POLICY therapist_office_update ON lfh.therapist FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY therapist_admin_insert ON lfh.therapist FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'admin');
CREATE POLICY therapist_worker_read ON lfh.therapist FOR SELECT TO lfh_worker USING (true);

-- meeting_link: staff only. No parent policy (join_link() only), no worker policy.
CREATE POLICY meeting_link_therapist ON lfh.meeting_link FOR ALL TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist'
         AND (therapist_id = (SELECT lfh.actor_therapist_id())
              OR EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = meeting_link.appointment_id
                         AND a.therapist_id = (SELECT lfh.actor_therapist_id()))))
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist'
              AND (therapist_id = (SELECT lfh.actor_therapist_id())
                   OR EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = meeting_link.appointment_id
                              AND a.therapist_id = (SELECT lfh.actor_therapist_id()))));
CREATE POLICY meeting_link_office ON lfh.meeting_link FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- client_step_done, client_eligibility
CREATE POLICY step_select ON lfh.client_step_done FOR SELECT TO lfh_app USING (lfh.can_see_client(client_id));
CREATE POLICY step_staff_insert ON lfh.client_step_done FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin') AND lfh.can_see_client(client_id));
CREATE POLICY eligibility_select ON lfh.client_eligibility FOR SELECT TO lfh_app
  USING (lfh.can_see_client(client_id));
CREATE POLICY eligibility_staff_insert ON lfh.client_eligibility FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin')
              AND lfh.can_see_client(client_id)
              AND granted_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY eligibility_staff_update ON lfh.client_eligibility FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin') AND lfh.can_see_client(client_id))
  WITH CHECK ((SELECT lfh.actor_role()) IN ('therapist', 'coordinator', 'admin') AND lfh.can_see_client(client_id));

-- Availability: own (therapist) or office. Parents use free_slots().
CREATE POLICY hours_own ON lfh.therapist_weekly_hours FOR ALL TO lfh_app
  USING (therapist_id = (SELECT lfh.actor_therapist_id())) WITH CHECK (therapist_id = (SELECT lfh.actor_therapist_id()));
CREATE POLICY hours_office ON lfh.therapist_weekly_hours FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY time_off_own ON lfh.therapist_time_off FOR ALL TO lfh_app
  USING (therapist_id = (SELECT lfh.actor_therapist_id())) WITH CHECK (therapist_id = (SELECT lfh.actor_therapist_id()));
CREATE POLICY time_off_office ON lfh.therapist_time_off FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- Reference tables: any actor reads; office writes (admin for booking_type and clinic_setting).
CREATE POLICY booking_type_read  ON lfh.booking_type FOR SELECT TO lfh_app USING (true);
CREATE POLICY booking_type_admin ON lfh.booking_type FOR ALL TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'admin') WITH CHECK ((SELECT lfh.actor_role()) = 'admin');
CREATE POLICY clinic_setting_read  ON lfh.clinic_setting FOR SELECT TO lfh_app USING (true);
CREATE POLICY clinic_setting_admin ON lfh.clinic_setting FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'admin') WITH CHECK ((SELECT lfh.actor_role()) = 'admin');
CREATE POLICY room_read    ON lfh.room FOR SELECT TO lfh_app USING (true);
CREATE POLICY room_office  ON lfh.room FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY btroom_read   ON lfh.booking_type_room FOR SELECT TO lfh_app USING (true);
CREATE POLICY btroom_office ON lfh.booking_type_room FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY tbt_read   ON lfh.therapist_booking_type FOR SELECT TO lfh_app USING (true);
CREATE POLICY tbt_office ON lfh.therapist_booking_type FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY consent_text_read   ON lfh.telepractice_consent_text FOR SELECT TO lfh_app USING (true);
CREATE POLICY consent_text_office ON lfh.telepractice_consent_text FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY closure_read   ON lfh.clinic_closure FOR SELECT TO lfh_app USING (true);
CREATE POLICY closure_office ON lfh.clinic_closure FOR ALL TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY booking_type_worker_read   ON lfh.booking_type   FOR SELECT TO lfh_worker USING (true);
CREATE POLICY clinic_setting_worker_read ON lfh.clinic_setting FOR SELECT TO lfh_worker USING (true);
CREATE POLICY room_worker_read           ON lfh.room           FOR SELECT TO lfh_worker USING (true);

-- fee (F11): office reads, admin writes; parents and therapists have no policy.
CREATE POLICY fee_office_select ON lfh.fee FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY fee_admin_insert  ON lfh.fee FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'admin' AND updated_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY fee_admin_update  ON lfh.fee FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'admin')
  WITH CHECK ((SELECT lfh.actor_role()) = 'admin' AND updated_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY fee_worker_read   ON lfh.fee FOR SELECT TO lfh_worker USING (true);

-- appointment
CREATE POLICY appt_parent_read ON lfh.appointment FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_appointment(id));
CREATE POLICY appt_parent_insert ON lfh.appointment FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND created_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY appt_parent_update ON lfh.appointment FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_appointment(id))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_appointment(id));
CREATE POLICY appt_therapist_select ON lfh.appointment FOR SELECT TO lfh_app
  USING (therapist_id = (SELECT lfh.actor_therapist_id()));
CREATE POLICY appt_therapist_insert ON lfh.appointment FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist' AND therapist_id = (SELECT lfh.actor_therapist_id()));
CREATE POLICY appt_therapist_update ON lfh.appointment FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist' AND therapist_id = (SELECT lfh.actor_therapist_id()))
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist' AND therapist_id = (SELECT lfh.actor_therapist_id()));
CREATE POLICY appt_office_select ON lfh.appointment FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY appt_office_insert ON lfh.appointment FOR INSERT TO lfh_app WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY appt_office_update ON lfh.appointment FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY appt_worker_read ON lfh.appointment FOR SELECT TO lfh_worker USING (true);

-- appointment_participant: each family sees only its own seat (case 2).
CREATE POLICY participant_parent_select ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id));
CREATE POLICY participant_parent_insert ON lfh.appointment_participant FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND lfh.can_see_client(client_id)
              AND guardian_id       = (SELECT lfh.actor_guardian_id())
              AND booked_by_user_id = (SELECT lfh.actor_id())
              AND lfh.parent_may_join_appointment(appointment_id));
CREATE POLICY participant_parent_update ON lfh.appointment_participant FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id));
CREATE POLICY participant_therapist_select ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING (EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = appointment_participant.appointment_id
                 AND a.therapist_id = (SELECT lfh.actor_therapist_id())));
-- Own appointment, and only a client already on this therapist's caseload (SKILL.md §4.2; ADR 0014 Decision 8).
CREATE POLICY participant_therapist_insert ON lfh.appointment_participant FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist'
              AND EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = appointment_participant.appointment_id
                          AND a.therapist_id = (SELECT lfh.actor_therapist_id()))
              AND lfh.on_actors_caseload(client_id, id));
CREATE POLICY participant_therapist_update ON lfh.appointment_participant FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist'
         AND EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = appointment_participant.appointment_id
                     AND a.therapist_id = (SELECT lfh.actor_therapist_id())))
  WITH CHECK ((SELECT lfh.actor_role()) = 'therapist'
              AND EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = appointment_participant.appointment_id
                          AND a.therapist_id = (SELECT lfh.actor_therapist_id())));
CREATE POLICY participant_office_select ON lfh.appointment_participant FOR SELECT TO lfh_app
  USING ((SELECT lfh.is_office()));
CREATE POLICY participant_office_insert ON lfh.appointment_participant FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY participant_office_update ON lfh.appointment_participant FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY participant_worker_read ON lfh.appointment_participant FOR SELECT TO lfh_worker USING (true);

-- booking_override
CREATE POLICY override_therapist_select ON lfh.booking_override FOR SELECT TO lfh_app
  USING (EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = booking_override.appointment_id
                 AND a.therapist_id = (SELECT lfh.actor_therapist_id())));
CREATE POLICY override_office_select ON lfh.booking_override FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));

-- payment, payment_proof (F1): own uploads only, never through can_see_client. No therapist, worker or auth policy.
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
CREATE POLICY payment_office_select ON lfh.payment FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY payment_proof_parent_insert ON lfh.payment_proof FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND lfh.payment_uploaded_by_actor(payment_id));

-- aac_screening_request
CREATE POLICY screening_parent_select ON lfh.aac_screening_request FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent'
         AND (lfh.can_see_client(client_id) OR lfh.is_own_pending_submission(client_id)));
CREATE POLICY screening_parent_insert ON lfh.aac_screening_request FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent'
              AND submitted_by_user_id = (SELECT lfh.actor_id())
              AND guardian_id = (SELECT lfh.actor_guardian_id())
              AND (lfh.can_see_client(client_id) OR lfh.is_own_pending_submission(client_id)));
CREATE POLICY screening_parent_update ON lfh.aac_screening_request FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id()))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id()));
CREATE POLICY screening_therapist_select ON lfh.aac_screening_request FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist'
         AND (lfh.can_see_client(client_id)
              OR EXISTS (SELECT 1 FROM lfh.appointment a
                         WHERE a.id = aac_screening_request.screening_appointment_id
                           AND a.therapist_id = (SELECT lfh.actor_therapist_id()))));
CREATE POLICY screening_office_select ON lfh.aac_screening_request FOR SELECT TO lfh_app
  USING ((SELECT lfh.is_office()));
CREATE POLICY screening_office_insert ON lfh.aac_screening_request FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY screening_office_update ON lfh.aac_screening_request FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY screening_worker_read ON lfh.aac_screening_request FOR SELECT TO lfh_worker USING (true);

-- telepractice_consent
CREATE POLICY consent_parent_select ON lfh.telepractice_consent FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id)
         AND guardian_id = (SELECT lfh.actor_guardian_id()));
CREATE POLICY consent_parent_insert ON lfh.telepractice_consent FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND lfh.can_see_client(client_id)
              AND guardian_id = (SELECT lfh.actor_guardian_id()));
CREATE POLICY consent_parent_update ON lfh.telepractice_consent FOR UPDATE TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id()))
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND guardian_id = (SELECT lfh.actor_guardian_id()));
CREATE POLICY consent_therapist_select ON lfh.telepractice_consent FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'therapist' AND lfh.can_see_client(client_id));
CREATE POLICY consent_office_select ON lfh.telepractice_consent FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY consent_office_insert ON lfh.telepractice_consent FOR INSERT TO lfh_app WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY consent_office_update ON lfh.telepractice_consent FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- notification (outbox)
CREATE POLICY notification_office_select ON lfh.notification FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY notification_worker_select ON lfh.notification FOR SELECT TO lfh_worker USING (true);
CREATE POLICY notification_worker_update ON lfh.notification FOR UPDATE TO lfh_worker USING (true) WITH CHECK (true);
CREATE POLICY notification_worker_insert ON lfh.notification FOR INSERT TO lfh_worker
  WITH CHECK (recipient_user_id IS NOT NULL AND payload IS NULL AND status = 'pending'
              AND (   (kind = 'staff_class_below_minimum'
                       AND failed_notification_id IS NULL
                       AND EXISTS (SELECT 1 FROM lfh.appointment a
                                   WHERE a.id = appointment_id AND a.revision = appointment_revision))
                   OR (kind = 'staff_delivery_failed'
                       AND appointment_id IS NULL
                       AND failed_notification_id IS NOT NULL)));
CREATE POLICY notification_auth_insert ON lfh.notification FOR INSERT TO lfh_auth
  WITH CHECK (auth_code_id IS NOT NULL AND channel = 'email'
              AND kind IN ('verify_email_code', 'reset_password_code', 'set_password_code',
                           'change_email_code', 'change_email_notice')
              AND recipient_user_id IS NOT NULL AND status = 'pending');

-- notification_preference, push_subscription, email_delivery_issue
CREATE POLICY preference_own ON lfh.notification_preference FOR ALL TO lfh_app
  USING (user_id = (SELECT lfh.actor_id())) WITH CHECK (user_id = (SELECT lfh.actor_id()));
CREATE POLICY preference_worker_read ON lfh.notification_preference FOR SELECT TO lfh_worker USING (true);
CREATE POLICY push_own_select ON lfh.push_subscription FOR SELECT TO lfh_app USING (user_id = (SELECT lfh.actor_id()));
CREATE POLICY push_own_delete ON lfh.push_subscription FOR DELETE TO lfh_app USING (user_id = (SELECT lfh.actor_id()));
CREATE POLICY push_worker ON lfh.push_subscription FOR ALL TO lfh_worker USING (true) WITH CHECK (true);
CREATE POLICY email_issue_office_select ON lfh.email_delivery_issue FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY email_issue_worker ON lfh.email_delivery_issue FOR ALL TO lfh_worker USING (true) WITH CHECK (true);

-- privacy_request
CREATE POLICY privacy_parent_select ON lfh.privacy_request FOR SELECT TO lfh_app
  USING ((SELECT lfh.actor_role()) = 'parent' AND requested_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY privacy_parent_insert ON lfh.privacy_request FOR INSERT TO lfh_app
  WITH CHECK ((SELECT lfh.actor_role()) = 'parent' AND requested_by_user_id = (SELECT lfh.actor_id()));
CREATE POLICY privacy_office_select ON lfh.privacy_request FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY privacy_office_insert ON lfh.privacy_request FOR INSERT TO lfh_app WITH CHECK ((SELECT lfh.is_office()));
CREATE POLICY privacy_office_update ON lfh.privacy_request FOR UPDATE TO lfh_app
  USING ((SELECT lfh.is_office())) WITH CHECK ((SELECT lfh.is_office()));

-- audit
CREATE POLICY change_log_office_select ON audit.change_log FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY access_log_insert ON audit.access_log FOR INSERT TO lfh_app
  WITH CHECK (actor_user_id IS NOT DISTINCT FROM (SELECT lfh.actor_id()));
CREATE POLICY access_log_office_select ON audit.access_log FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY auth_event_office_select ON audit.auth_event FOR SELECT TO lfh_app USING ((SELECT lfh.is_office()));
CREATE POLICY auth_event_auth_select ON audit.auth_event FOR SELECT TO lfh_auth USING (true);
CREATE POLICY auth_event_auth_insert ON audit.auth_event FOR INSERT TO lfh_auth WITH CHECK (true);

-- migrate:down
-- Drops only what 0007 created: policies, the functions and trigger above, and the grants of the three app
-- logins. No table, column or row is touched (ADR 0015 Decision 1). lfh_backup keeps its SELECT; the actor
-- helpers from 0002 keep their EXECUTE grant.
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname IN ('lfh', 'audit') LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA lfh   FROM lfh_app, lfh_worker, lfh_auth;
REVOKE ALL ON ALL TABLES IN SCHEMA audit FROM lfh_app, lfh_worker, lfh_auth;
DROP TRIGGER a_guard_session_verify_cooldown ON lfh.user_session;
DROP FUNCTION lfh.session_verify_cooldown_guard();
DROP FUNCTION lfh.register_push(bytea, text, text, text, text);
DROP FUNCTION lfh.guardian_contact(uuid[]);
DROP FUNCTION lfh.seat_amount_due(uuid);
DROP FUNCTION lfh.payment_proof_image(uuid);
DROP FUNCTION lfh.reject_payment(uuid, lfh.payment_reject_reason);
DROP FUNCTION lfh.approve_payment(uuid);
DROP FUNCTION lfh.meeting_link_for_notification(uuid);
DROP FUNCTION lfh.run_retention();
DROP FUNCTION lfh.anonymise_family(uuid, uuid);
DROP FUNCTION lfh.admin_reset_mfa(uuid);
DROP FUNCTION lfh.delete_own_account();
DROP FUNCTION lfh.erase_account(uuid);
DROP FUNCTION lfh.consume_invite(bytea);
DROP FUNCTION lfh.create_invite(uuid, bytea, timestamptz);
DROP FUNCTION lfh.join_link(uuid);
DROP FUNCTION lfh.class_seats(uuid);
DROP FUNCTION lfh.bookable_types(uuid);
DROP FUNCTION lfh.free_slots(uuid, uuid, lfh.session_mode, date, date);
DROP FUNCTION lfh.auth_cooldown_until(uuid);
DROP FUNCTION lfh.session_is_actors(bytea);
DROP FUNCTION lfh.payment_uploaded_by_actor(uuid);
DROP FUNCTION lfh.parent_may_pay_seat(uuid);
DROP FUNCTION lfh.parent_may_join_appointment(uuid);
DROP FUNCTION lfh.can_see_appointment(uuid);
DROP FUNCTION lfh.client_created_by_actor(uuid);
DROP FUNCTION lfh.is_own_pending_submission(uuid);
DROP FUNCTION lfh.on_actors_caseload(uuid, uuid);
DROP FUNCTION lfh.can_see_client(uuid);
DROP FUNCTION lfh.actor_therapist_id();
DROP FUNCTION lfh.actor_guardian_id();
