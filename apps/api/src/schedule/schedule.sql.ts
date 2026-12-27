// SQL for the schedule routes, on the lfh_app login as the signed-in actor (SKILL.md §4.7, §4.11). Fixed text
// with $n placeholders only (§2.2, §15.2). Every statement names its scope (the therapist, the appointment);
// row-level security checks it again (§1.1, §4.4). A link's full text is selected by two statements only, LINK_URL and
// JOIN_LINK, for the two "open" routes. Every other read takes the host out inside the database, with the change log's own
// expression (migration 0002 audit.redact), so the link never reaches the API process (§7.8, §7.11).

/** $1 = therapist ID or NULL for "me". A therapist reaches only their own row; office reaches any (§4.2). */
export const THERAPIST_IN_SCOPE = `
  SELECT t.id, t.display_name
  FROM lfh.therapist t
  WHERE t.id = coalesce($1::uuid, lfh.actor_therapist_id())
    AND (lfh.is_office() OR t.id = lfh.actor_therapist_id())`;

/** The therapists the actor may act for: every active one for the office, only the own row for a therapist. */
export const THERAPISTS_IN_SCOPE = `
  SELECT t.id, t.display_name, t.id IS NOT DISTINCT FROM lfh.actor_therapist_id() AS mine
  FROM lfh.therapist t
  WHERE (lfh.is_office() AND t.is_active) OR t.id = lfh.actor_therapist_id()
  ORDER BY t.display_name, t.id
  LIMIT 200`;

export const CLINIC_NOW = `
  SELECT (now() AT TIME ZONE 'Asia/Manila')::date::text AS today, now() AS now`;

// ---- weekly hours (DM 1.5) ----

export const HOURS_FROM_TODAY = `
  SELECT h.iso_weekday::int AS iso_weekday,
         to_char(h.start_local, 'HH24:MI') AS start,
         to_char(h.end_local, 'HH24:MI') AS "end",
         h.allows_online, h.allows_face_to_face,
         h.valid_from::text AS valid_from, h.valid_to::text AS valid_to,
         (h.valid_to + 1)::text AS ends_before,
         h.valid_from <= (now() AT TIME ZONE 'Asia/Manila')::date AS in_force
  FROM lfh.therapist_weekly_hours h
  WHERE h.therapist_id = $1
    AND (h.valid_to IS NULL OR h.valid_to >= (now() AT TIME ZONE 'Asia/Manila')::date)
  ORDER BY h.iso_weekday, h.valid_from, h.start_local`;

/** Two saves of one therapist's hours queue here, so the second one sees the first one's rows. */
export const HOURS_LOCK = `
  SELECT pg_advisory_xact_lock(hashtextextended('lfh.weekly_hours:' || $1::uuid::text, 0))`;

export const DATE_NOT_PAST = `
  SELECT $1::date >= (now() AT TIME ZONE 'Asia/Manila')::date AS ok`;

export const HOURS_DROP_LATER = `
  DELETE FROM lfh.therapist_weekly_hours
  WHERE therapist_id = $1 AND iso_weekday = $2 AND valid_from >= $3::date`;

export const HOURS_END_CURRENT = `
  UPDATE lfh.therapist_weekly_hours
  SET valid_to = $3::date - 1
  WHERE therapist_id = $1 AND iso_weekday = $2 AND valid_from < $3::date
    AND (valid_to IS NULL OR valid_to >= $3::date)`;

export const HOURS_INSERT = `
  INSERT INTO lfh.therapist_weekly_hours
    (therapist_id, iso_weekday, start_local, end_local, allows_online, allows_face_to_face, valid_from)
  SELECT $1::uuid, $2::smallint, b.s::time, b.e::time, b.o, b.f, $3::date
  FROM unnest($4::text[], $5::text[], $6::boolean[], $7::boolean[]) AS b(s, e, o, f)`;

// ---- time off (DM 1.5) ----

export const TIME_OFF_UPCOMING = `
  SELECT o.id, lower(o.period) AS start_at, upper(o.period) AS end_at, o.kind::text AS kind
  FROM lfh.therapist_time_off o
  WHERE o.therapist_id = $1 AND upper(o.period) > now()
  ORDER BY lower(o.period)
  LIMIT 200`;

export const PERIOD_OK = `
  SELECT $1::timestamptz < $2::timestamptz AS ordered, $2::timestamptz > now() AS not_over`;

export const TIME_OFF_INSERT = `
  INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
  VALUES ($1, tstzrange($2::timestamptz, $3::timestamptz, '[)'), $4::lfh.time_off_kind, lfh.actor_id())
  RETURNING id, lower(period) AS start_at, upper(period) AS end_at, kind::text AS kind`;

export const TIME_OFF_DELETE = `
  DELETE FROM lfh.therapist_time_off
  WHERE id = $2 AND therapist_id = $1 AND upper(period) > now()
  RETURNING id`;

/**
 * Booked sessions a period covers (SKILL.md §6.13), with the first names of the clients who hold a live seat
 * (not cancelled, not waitlisted). Uses the therapist exclusion index (therapist_id, slot).
 */
export const BOOKED_IN_PERIOD = `
  SELECT a.id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, a.mode::text AS mode, b.name AS service,
         coalesce((SELECT array_agg(coalesce(c.preferred_name, c.given_name) ORDER BY p.created_at, p.id)
                   FROM lfh.appointment_participant p
                   JOIN lfh.client c ON c.id = p.client_id
                   WHERE p.appointment_id = a.id AND p.status NOT IN ('cancelled', 'waitlisted')), '{}') AS clients
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE a.therapist_id = $1 AND a.status <> 'cancelled'
    AND a.slot && tstzrange($2::timestamptz, $3::timestamptz, '[)')
  ORDER BY lower(a.slot), a.id
  LIMIT 100`;

// ---- Zoom links (DM 1.8, 4.8) ----

export const LINK_DEFAULT_INFO = `
  SELECT substring(m.url FROM '^https://([^/:?#]+)') AS host, m.updated_at
  FROM lfh.meeting_link m
  WHERE m.therapist_id = $1`;

export const LINK_DEFAULT_SAVE = `
  INSERT INTO lfh.meeting_link AS m (therapist_id, url, updated_by_user_id)
  VALUES ($1, $2, lfh.actor_id())
  ON CONFLICT (therapist_id) DO UPDATE SET url = EXCLUDED.url, updated_by_user_id = EXCLUDED.updated_by_user_id
  RETURNING substring(m.url FROM '^https://([^/:?#]+)') AS host, m.updated_at`;

/** The therapist's own link in full, for "Test link": the owner or the office only (DM 4.8). */
export const LINK_URL = `
  SELECT m.url FROM lfh.meeting_link m WHERE m.therapist_id = $1`;

/** One row in the access log per look at a link or at the sessions of a calendar (§10.5, DM 1.11). */
export const ACCESS_LOG = `
  INSERT INTO audit.access_log (actor_user_id, actor_role, request_id, action, resource, appointment_id, outcome)
  VALUES (lfh.actor_id(), lfh.actor_role(), nullif(current_setting('app.request_id', true), ''),
          $1::audit.access_action, $2::audit.access_resource, $3::uuid, $4::audit.access_outcome)`;

export const APPOINTMENT_LINK_INFO = `
  SELECT a.id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, a.mode::text AS mode, a.status::text AS status,
         b.name AS service, coalesce((SELECT array_agg(coalesce(c.preferred_name, c.given_name) ORDER BY p.created_at, p.id)
                   FROM lfh.appointment_participant p
                   JOIN lfh.client c ON c.id = p.client_id
                   WHERE p.appointment_id = a.id AND p.status NOT IN ('cancelled', 'waitlisted')), '{}') AS clients,
         a.mode = 'online' AND a.status NOT IN ('cancelled', 'completed') AND upper(a.slot) > now() AS can_change,
         own.host AS own_host, own.updated_at AS own_saved, usual.host AS usual_host, usual.updated_at AS usual_saved
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  LEFT JOIN LATERAL (SELECT substring(m.url FROM '^https://([^/:?#]+)') AS host, m.updated_at FROM lfh.meeting_link m
                     WHERE m.appointment_id = a.id) own ON true
  LEFT JOIN LATERAL (SELECT substring(m.url FROM '^https://([^/:?#]+)') AS host, m.updated_at FROM lfh.meeting_link m
                     WHERE m.therapist_id = a.therapist_id) usual ON true
  WHERE a.id = $1 AND (lfh.is_office() OR a.therapist_id = lfh.actor_therapist_id())`;

export const LINK_OVERRIDE_SAVE = `
  INSERT INTO lfh.meeting_link AS m (appointment_id, url, updated_by_user_id)
  VALUES ($1, $2, lfh.actor_id())
  ON CONFLICT (appointment_id) DO UPDATE SET url = EXCLUDED.url, updated_by_user_id = EXCLUDED.updated_by_user_id
  RETURNING m.id`;

export const LINK_OVERRIDE_DELETE = `
  DELETE FROM lfh.meeting_link WHERE appointment_id = $1`;

/** Staff open a session's link through the same guarded, logged function as parents (SKILL.md §7.4-7.6). */
export const JOIN_LINK = `SELECT lfh.join_link($1::uuid) AS url`;

// ---- calendar (PRD FR-34) ----

export const RANGE_INSTANTS = `
  SELECT ($1::date)::timestamp AT TIME ZONE 'Asia/Manila' AS from_ts,
         ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Manila' AS to_ts`;

/**
 * Whether the contact's link to the client of seat `p` has ended. Null for a therapist who no longer sees the contact
 * or this client: row-level security then hides the links, so "not ended" would be a guess (§4.2).
 */
export const CONTACT_LINK_ENDED = `CASE WHEN lfh.can_see_client(p.client_id) AND lfh.guardian_has_email(p.guardian_id) IS NOT NULL
                               THEN EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                            WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'revoked')
                                    AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                                    WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed') END`;

/** One therapist's sessions in a range, each with its seats. No payment or proof row is read (§5.26). */
export const CALENDAR_APPOINTMENTS = `
  SELECT a.id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, a.mode::text AS mode, a.status::text AS status,
         b.name AS service, b.code AS service_code, r.name AS room,
         EXISTS (SELECT 1 FROM lfh.meeting_link m WHERE m.appointment_id = a.id) AS own_link,
         coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'id', p.id,
                             'clientId', (SELECT c.id FROM lfh.client c WHERE c.id = p.client_id),
                             'firstName', (SELECT coalesce(c.preferred_name, c.given_name)
                                           FROM lfh.client c WHERE c.id = p.client_id),
                             'status', p.status::text,
                             'paymentRequired', p.payment_required,
                             'linkEnded', ${CONTACT_LINK_ENDED})
                           ORDER BY p.created_at, p.id)
                   FROM lfh.appointment_participant p WHERE p.appointment_id = a.id), '[]'::jsonb) AS seats
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  LEFT JOIN lfh.room r ON r.id = a.room_id
  WHERE a.therapist_id = $1 AND a.slot && tstzrange($2::timestamptz, $3::timestamptz, '[)')
  ORDER BY lower(a.slot), a.id
  LIMIT 500`;

export const CALENDAR_TIME_OFF = `
  SELECT o.id, lower(o.period) AS start_at, upper(o.period) AS end_at, o.kind::text AS kind
  FROM lfh.therapist_time_off o
  WHERE o.therapist_id = $1 AND o.period && tstzrange($2::timestamptz, $3::timestamptz, '[)')
  ORDER BY lower(o.period)
  LIMIT 200`;

export const CALENDAR_CLOSURES = `
  SELECT c.id, lower(c.period) AS start_at, upper(c.period) AS end_at, c.label
  FROM lfh.clinic_closure c
  WHERE c.period && tstzrange($1::timestamptz, $2::timestamptz, '[)')
  ORDER BY lower(c.period)
  LIMIT 200`;
