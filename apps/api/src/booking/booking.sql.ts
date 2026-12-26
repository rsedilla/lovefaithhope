// SQL for the booking routes, on the lfh_app login as the signed-in actor (SKILL.md §4.7, §4.11). Fixed text
// with $n placeholders only (§2.2, §15.2). No booking rule is written here: lengths, windows, who may book and
// what a seat starts as are read from the database rows and functions (§5.11, §5.13), and the triggers and
// exclusion constraints decide (§6.4). No statement here selects a meeting link (§7.4, §7.8).
//
// Scope (§1.1, §4.2, §4.4): every statement that reads or changes a row about a family, a client or a session
// names whose it is in its own WHERE: the actor (lfh.actor_id()), lfh.can_see_client(), lfh.can_see_appointment(),
// or the office / own-calendar test. Row-level security then checks it a second time; it is never the only check.
// What is left has no such row to scope:
// - clinic set-up rows (booking types, rooms, settings, consent wording) and lfh.free_slots() /
//   lfh.bookable_types() / lfh.create_invite(), which check the actor themselves (§4.16);
// - ROOMS_TO_TRY, which returns room IDs only (see its comment);
// - the two inserts (APPOINTMENT_INSERT, SEAT_INSERT), written as the actor for a client the service has just
//   checked with FAMILY_PAIR or CAN_SEE_CLIENT in the same transaction; the guard triggers and the WITH CHECK
//   policies refuse any other (§5.15, §6.10).

// ---- Idempotency-Key (SKILL.md §11.5, DM 1.1): the key row is written in the transaction it protects ----

export const IDEM_PURGE = `
  DELETE FROM lfh.idempotency_key WHERE user_id = lfh.actor_id() AND key = $1::uuid AND expires_at < now()`;

export const IDEM_PURGE_OWN = `
  DELETE FROM lfh.idempotency_key WHERE user_id = lfh.actor_id() AND key = $1::uuid`;

/** Waits for another request with the same key to commit or roll back, then inserts or does nothing. */
export const IDEM_CLAIM = `
  INSERT INTO lfh.idempotency_key (user_id, key, request_hash)
  VALUES (lfh.actor_id(), $1::uuid, $2)
  ON CONFLICT (user_id, key) DO NOTHING
  RETURNING key`;

export const IDEM_READ = `
  SELECT request_hash, state::text AS state, response_status::int AS response_status, resource_id
  FROM lfh.idempotency_key WHERE user_id = lfh.actor_id() AND key = $1::uuid`;

export const IDEM_DONE = `
  UPDATE lfh.idempotency_key SET state = 'done', response_status = $2, resource_id = $3::uuid
  WHERE user_id = lfh.actor_id() AND key = $1::uuid`;

// ---- shared ----

export const NEW_ID = `SELECT uuidv7() AS id`;

export const SAVEPOINT = `SAVEPOINT booking_try`;
export const SAVEPOINT_BACK = `ROLLBACK TO SAVEPOINT booking_try`;

/** One row per look at a child's record or sessions, also a refused one (§10.5). */
export const ACCESS_LOG = `
  INSERT INTO audit.access_log
    (actor_user_id, actor_role, request_id, action, resource, client_id, appointment_id, guardian_id, outcome)
  VALUES (lfh.actor_id(), lfh.actor_role(), nullif(current_setting('app.request_id', true), ''),
          $1::audit.access_action, $2::audit.access_resource, $3::uuid, $4::uuid, $5::uuid, $6::audit.access_outcome)`;

/** The consent wording in force, if any (§5.20). No row or a NULL version = online booking is closed. */
export const CONSENT_TEXT = `
  SELECT s.current_consent_version AS version, t.body
  FROM lfh.clinic_setting s
  LEFT JOIN lfh.telepractice_consent_text t ON t.version = s.current_consent_version AND t.approved_at IS NOT NULL`;

/** $1 = client, $2 = booking type. An in-force consent at the current wording, for a client the actor may see. */
export const CONSENT_IN_FORCE = `
  SELECT tc.id
  FROM lfh.telepractice_consent tc
  WHERE tc.client_id = $1 AND tc.booking_type_id = $2 AND tc.withdrawn_at IS NULL
    AND lfh.can_see_client(tc.client_id)
    AND tc.consent_version = (SELECT s.current_consent_version FROM lfh.clinic_setting s)
  ORDER BY tc.consented_at
  LIMIT 1`;

/**
 * $1 = client, $2 = booking type, $3 = guardian, $4 = method. The version and the time are the database's
 * (PRD FR-26); the guard checks the method against the actor's role (§5.19).
 */
export const CONSENT_INSERT = `
  INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
  SELECT $1::uuid, $2::uuid, $3::uuid, s.current_consent_version, $4::lfh.consent_method, lfh.actor_id()
  FROM lfh.clinic_setting s
  WHERE s.current_consent_version IS NOT NULL AND lfh.can_see_client($1::uuid)
  ON CONFLICT (client_id, booking_type_id, consent_version) WHERE withdrawn_at IS NULL DO NOTHING
  RETURNING id`;

/**
 * The booking type as this booking needs it. $1 = type, $2 = mode, $3 = therapist (NULL = any). The length and
 * what the seat starts as come from the row and the clinic setting (§5.11, §5.16, §5.23), never from code.
 */
export const TYPE_FOR_BOOKING = `
  SELECT b.id, b.name, b.is_active, b.is_class, b.max_clients::int AS max_clients, b.requires_payment,
         CASE $2::lfh.session_mode WHEN 'online' THEN b.online_allowed ELSE b.face_to_face_allowed END
           AND CASE $2::lfh.session_mode WHEN 'online' THEN b.duration_online_min
                                         ELSE b.duration_face_to_face_min END IS NOT NULL AS mode_ok,
         CASE WHEN b.requires_payment THEN 'pending' ELSE 'confirmed' END AS staff_seat_status,
         -- Accepted copy of the participant_rules trigger's test (db/migrations/0005_appointments_payments.sql,
         -- "what a parent's seat starts as"; SKILL.md §5.13, DM 4.9). The trigger is the source and refuses a
         -- seat that disagrees. Kept in step by the test "predicted status = stored status" (booking.test.ts).
         CASE WHEN b.booking_mode = 'parent_self_book' AND NOT b.requires_payment
                   AND (SELECT s.parent_bookings_start_pending FROM lfh.clinic_setting s) IS FALSE
              THEN 'confirmed' ELSE 'pending' END AS parent_seat_status,
         $3::uuid IS NULL OR EXISTS (SELECT 1 FROM lfh.therapist_booking_type tb
                                     WHERE tb.therapist_id = $3::uuid AND tb.booking_type_id = b.id AND tb.is_active) AS delivered
  FROM lfh.booking_type b
  WHERE b.id = $1::uuid`;

/** $1 = start. Its end for this type and mode, and whether it is still ahead. */
export const SLOT_FOR = `
  SELECT $1::timestamptz > now() AS ahead,
         $1::timestamptz + make_interval(mins => CASE $3::lfh.session_mode WHEN 'online' THEN b.duration_online_min
                                                                         ELSE b.duration_face_to_face_min END::int) AS end_at
  FROM lfh.booking_type b WHERE b.id = $2::uuid`;

/**
 * Rooms this type may use, the ones that look free first. $1 = type, $2 = start, $3 = end, $4 = the appointment
 * being moved (NULL for a new one), $5 = the room to prefer. The actor may not see every booking in a room, so
 * the room exclusion constraint decides (§6.2): the caller tries the rooms in this order.
 */
export const ROOMS_TO_TRY = `
  SELECT rm.id
  FROM lfh.room rm
  WHERE rm.is_active
    AND (NOT EXISTS (SELECT 1 FROM lfh.booking_type_room r WHERE r.booking_type_id = $1::uuid)
         OR EXISTS (SELECT 1 FROM lfh.booking_type_room r WHERE r.booking_type_id = $1::uuid AND r.room_id = rm.id))
  ORDER BY EXISTS (SELECT 1 FROM lfh.appointment a
                   WHERE a.room_id = rm.id AND a.status <> 'cancelled' AND a.id IS DISTINCT FROM $4::uuid
                     AND a.slot && tstzrange($2::timestamptz, $3::timestamptz, '[)')),
           rm.id IS DISTINCT FROM $5::uuid, rm.name, rm.id
  LIMIT 20`;

/**
 * $1 = new id, $2 = type, $3 = therapist, $4 = mode, $5 = start, $6 = room. No RETURNING: a parent can't see
 * the row until its seat exists (§6.10). The length is the type's for the mode.
 */
export const APPOINTMENT_INSERT = `
  INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
  SELECT $1::uuid, b.id, $3::uuid, $4::lfh.session_mode, $6::uuid,
         tstzrange($5::timestamptz,
                   $5::timestamptz + make_interval(mins => CASE $4::lfh.session_mode WHEN 'online' THEN b.duration_online_min
                                                                                   ELSE b.duration_face_to_face_min END::int),
                   '[)'),
         lfh.actor_id()
  FROM lfh.booking_type b
  WHERE b.id = $2::uuid`;

/** $6 = override rules, $7 = their reason: both empty unless the office books an exception (§5.17). */
export const SEAT_INSERT = `
  INSERT INTO lfh.appointment_participant
    (appointment_id, client_id, guardian_id, status, booked_by_user_id, telepractice_consent_id, override_rules, rule_override_reason)
  VALUES ($1::uuid, $2::uuid, $3::uuid, $4::lfh.participant_status, lfh.actor_id(), $5::uuid,
          $6::lfh.override_rule[], $7::lfh.rule_override_reason)
  RETURNING id`;

// ---- staff ----

const AGE_MONTHS = `
  CASE WHEN c.date_of_birth IS NULL THEN NULL
       ELSE (extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, c.date_of_birth)) * 12
             + extract(month FROM age((now() AT TIME ZONE 'Asia/Manila')::date, c.date_of_birth)))::int END`;

/**
 * Families the actor may book for, with their confirmed-linked clients. $1 = lowercased search text or '', $2 = only
 * this client's families (then the one with an account comes first), or NULL.
 * lfh.can_see_client() keeps a therapist to the caseload (§4.2); row-level security checks it again. No email
 * or phone is read (§1.1).
 */
export const FAMILIES = `
  SELECT g.id, g.full_name, g.user_id IS NOT NULL AS has_account, coalesce(lfh.guardian_has_email(g.id), false) AS has_email,
         (SELECT jsonb_agg(jsonb_build_object(
                    'clientId', c.id,
                    'firstName', coalesce(c.preferred_name, c.given_name),
                    'familyName', c.family_name,
                    'ageMonths', ${AGE_MONTHS})
                  ORDER BY c.given_name, c.id)
          FROM lfh.guardian_client_link l
          JOIN lfh.client c ON c.id = l.client_id
          WHERE l.guardian_id = g.id AND l.status = 'confirmed' AND c.status = 'active' AND c.anonymised_at IS NULL
            AND lfh.can_see_client(c.id)) AS clients
  FROM lfh.guardian g
  WHERE g.anonymised_at IS NULL
    AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                JOIN lfh.client c ON c.id = l.client_id
                WHERE l.guardian_id = g.id AND l.status = 'confirmed' AND c.status = 'active' AND c.anonymised_at IS NULL
                  AND lfh.can_see_client(c.id) AND ($2::uuid IS NULL OR c.id = $2::uuid)
                  AND ($1 = '' OR position($1 IN lower(g.full_name)) > 0
                       OR position($1 IN lower(c.given_name || ' ' || c.family_name)) > 0
                       OR position($1 IN lower(coalesce(c.preferred_name, ''))) > 0))
  ORDER BY $2::uuid IS NOT NULL AND g.user_id IS NULL, g.full_name, g.id
  LIMIT 20`;

/** $1 = client, $2 = guardian: the pair, if the actor sees the client and the link is confirmed. */
export const FAMILY_PAIR = `
  SELECT c.id AS client_id, coalesce(c.preferred_name, c.given_name) AS first_name, c.family_name,
         ${AGE_MONTHS} AS age_months,
         g.id AS guardian_id, g.full_name AS guardian_name, g.user_id IS NOT NULL AS has_account,
         coalesce(lfh.guardian_has_email(g.id), false) AS has_email
  FROM lfh.client c
  JOIN lfh.guardian_client_link l ON l.client_id = c.id AND l.status = 'confirmed'
  JOIN lfh.guardian g ON g.id = l.guardian_id
  WHERE c.id = $1::uuid AND g.id = $2::uuid AND lfh.can_see_client(c.id)
    AND c.status = 'active' AND c.anonymised_at IS NULL AND g.anonymised_at IS NULL`;

/**
 * Services the therapist delivers that one client can be booked into. $1 = therapist, $2 = client.
 * `meets_rules` is lfh.bookable_types() (§5.13): false = the office may book it only as an exception (§5.17).
 */
export const STAFF_SERVICES = `
  SELECT b.id, b.name, b.online_allowed AND b.duration_online_min IS NOT NULL AS online,
         b.face_to_face_allowed AND b.duration_face_to_face_min IS NOT NULL AS face_to_face,
         b.requires_payment, b.rules_approved_at IS NOT NULL AS rules_approved,
         EXISTS (SELECT 1 FROM lfh.bookable_types($2::uuid) x WHERE x.booking_type_id = b.id) AS meets_rules,
         EXISTS (SELECT 1 FROM lfh.telepractice_consent tc
                 WHERE tc.client_id = $2::uuid AND tc.booking_type_id = b.id AND tc.withdrawn_at IS NULL
                   AND tc.consent_version = (SELECT s.current_consent_version FROM lfh.clinic_setting s)) AS consent_on_file
  FROM lfh.booking_type b
  JOIN lfh.therapist_booking_type tb ON tb.booking_type_id = b.id AND tb.therapist_id = $1::uuid AND tb.is_active
  WHERE b.is_active AND NOT b.is_class AND b.max_clients = 1 AND lfh.can_see_client($2::uuid)
  ORDER BY b.name, b.id`;

/** $1 = therapist, $2 = type, $3 = mode, $4 and $5 = first and last day. Times only (§6.12, §6.14). */
export const FREE_SLOTS = `
  SELECT lower(r) AS start_at, upper(r) AS end_at
  FROM lfh.free_slots($1::uuid, $2::uuid, $3::lfh.session_mode, $4::date, $5::date) AS r
  ORDER BY 1`;

export const TYPE_FLAGS = `
  SELECT b.rules_approved_at IS NOT NULL AS rules_approved FROM lfh.booking_type b WHERE b.id = $1::uuid`;

export const DAYS_OK = `
  SELECT $2::date >= $1::date AND $2::date - $1::date <= 31 AS ok, (now() AT TIME ZONE 'Asia/Manila')::date::text AS today`;

/**
 * One session in the actor's scope: the own calendar for a therapist, any for the office (§4.2).
 * `guardianHasEmail` is about this session's emails: an address alone isn't enough, because nothing about a client is
 * sent to a person whose link to that client has ended (§8.25; the same test as lfh.link_ended(), which the database
 * applies when it queues the notice). `guardianLinkEnded` is that second reason on its own, so the page never says
 * "no email on file" of an ended link. Both are null for a therapist who no longer sees the contact or this client:
 * the contact may still be seen through another client, but row-level security then hides this client's links, so
 * "not ended" would be a guess (§4.2).
 */
export const STAFF_APPOINTMENT = `
  SELECT a.id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, a.mode::text AS mode, a.status::text AS status,
         a.therapist_id, a.booking_type_id, a.room_id, b.name AS service, r.name AS room,
         b.rules_approved_at IS NOT NULL AS rules_approved,
         a.status NOT IN ('cancelled', 'completed') AND NOT x.recorded AS can_change, x.recorded,
         coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'seatId', p.id,
                             'clientId', p.client_id,
                             'firstName', (SELECT coalesce(c.preferred_name, c.given_name) FROM lfh.client c WHERE c.id = p.client_id),
                             'status', p.status::text,
                             'paymentRequired', p.payment_required,
                             'guardianId', p.guardian_id,
                             'guardianName', (SELECT g.full_name FROM lfh.guardian g WHERE g.id = p.guardian_id),
                             'guardianHasAccount', (SELECT g.user_id IS NOT NULL FROM lfh.guardian g WHERE g.id = p.guardian_id),
                             'guardianHasEmail', CASE WHEN NOT lfh.can_see_client(p.client_id) THEN NULL
                               WHEN lfh.guardian_has_email(p.guardian_id)
                               THEN NOT (EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                                 WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'revoked')
                                         AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                                         WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed'))
                               ELSE lfh.guardian_has_email(p.guardian_id) END,
                             'guardianLinkEnded', CASE WHEN lfh.can_see_client(p.client_id) AND lfh.guardian_has_email(p.guardian_id) IS NOT NULL
                               THEN EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                            WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'revoked')
                                    AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                                                    WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed') END)
                           ORDER BY p.created_at, p.id)
                   FROM lfh.appointment_participant p WHERE p.appointment_id = a.id), '[]'::jsonb) AS seats
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  LEFT JOIN lfh.room r ON r.id = a.room_id
  CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM lfh.appointment_participant p  -- a recorded seat: §5.33
                                     WHERE p.appointment_id = a.id AND p.status IN ('attended', 'no_show')) AS recorded) x
  WHERE a.id = $1::uuid AND (lfh.is_office() OR a.therapist_id = lfh.actor_therapist_id())`;

/** $1 = appointment, $2 = new start, $3 = room (face-to-face only). The length stays; the database raises the revision (§8.4). */
export const STAFF_MOVE = `
  UPDATE lfh.appointment a
  SET slot = tstzrange($2::timestamptz, $2::timestamptz + (upper(a.slot) - lower(a.slot)), '[)'),
      room_id = CASE WHEN a.mode = 'face_to_face' THEN coalesce($3::uuid, a.room_id) END
  WHERE a.id = $1::uuid AND (lfh.is_office() OR a.therapist_id = lfh.actor_therapist_id())`;

export const STAFF_CANCEL = `
  UPDATE lfh.appointment a
  SET status = 'cancelled', cancellation_reason = $2::lfh.cancellation_reason
  WHERE a.id = $1::uuid AND (lfh.is_office() OR a.therapist_id = lfh.actor_therapist_id())`;

/** $1 = guardian, $2 = HMAC of the code, $3 = hours it lasts. NULL = not allowed or no such family without an account (§3.21). */
export const CREATE_INVITE = `
  SELECT lfh.create_invite($1::uuid, $2, now() + make_interval(hours => $3::int)) AS id`;

/** $1 = the invite lfh.create_invite() just made. Office only, as the function is. */
export const INVITE_EXPIRY = `
  SELECT v.expires_at FROM lfh.link_invite v WHERE v.id = $1::uuid AND lfh.is_office()`;

// ---- parent ----

export const CAN_SEE_CLIENT = `SELECT lfh.can_see_client($1::uuid) AS ok, lfh.actor_guardian_id() AS guardian_id`;

/**
 * Services this parent may book for this child now: lfh.bookable_types() (§5.12, §5.13), single-client types
 * with an active therapist who delivers them. `starts` is what the seat will start as (§5.16, §5.23).
 */
export const PORTAL_SERVICES = `
  SELECT b.id, b.name, b.online_allowed AND b.duration_online_min IS NOT NULL AS online,
         b.face_to_face_allowed AND b.duration_face_to_face_min IS NOT NULL AS face_to_face,
         b.requires_payment,
         b.duration_online_min AS length_online, b.duration_face_to_face_min AS length_face_to_face,
         (extract(epoch FROM b.min_lead_time) / 60)::int AS lead_minutes,
         (extract(epoch FROM b.max_advance) / 60)::int AS ahead_minutes,
         (extract(epoch FROM b.cancel_window) / 60)::int AS notice_minutes,
         b.code = 'initial_assessment' AS initial_assessment,
         b.rules_approved_at IS NOT NULL AS rules_approved,
         -- The same accepted copy of the participant_rules trigger's test as in TYPE_FOR_BOOKING (SKILL.md §5.13,
         -- DM 4.9): the trigger is the source; the "predicted status = stored status" test fails if they drift.
         CASE WHEN b.booking_mode = 'parent_self_book' AND NOT b.requires_payment
                   AND (SELECT s.parent_bookings_start_pending FROM lfh.clinic_setting s) IS FALSE
              THEN 'confirmed' ELSE 'pending' END AS starts,
         EXISTS (SELECT 1 FROM lfh.telepractice_consent tc
                 WHERE tc.client_id = $1::uuid AND tc.booking_type_id = b.id AND tc.withdrawn_at IS NULL
                   AND tc.consent_version = (SELECT s.current_consent_version FROM lfh.clinic_setting s)) AS consent_on_file
  FROM lfh.bookable_types($1::uuid) x
  JOIN lfh.booking_type b ON b.id = x.booking_type_id
  WHERE NOT b.is_class AND b.max_clients = 1 AND lfh.can_see_client($1::uuid)
    AND EXISTS (SELECT 1 FROM lfh.therapist t
                JOIN lfh.therapist_booking_type tb ON tb.therapist_id = t.id AND tb.is_active
                WHERE t.is_active AND tb.booking_type_id = b.id)
  ORDER BY b.name, b.id`;

/** $1 = client, $2 = type: true when lfh.bookable_types() lists it for this child and one client books it. */
export const PORTAL_BOOKABLE = `
  SELECT EXISTS (SELECT 1 FROM lfh.bookable_types($1::uuid) x
                 JOIN lfh.booking_type b ON b.id = x.booking_type_id
                 WHERE x.booking_type_id = $2::uuid AND NOT b.is_class AND b.max_clients = 1
                   AND lfh.can_see_client($1::uuid)) AS ok`;

/** Free times of every active therapist who delivers the type; times only, no therapist (§4.23). */
export const PORTAL_SLOTS = `
  SELECT DISTINCT lower(r) AS start_at, upper(r) AS end_at
  FROM lfh.therapist t
  JOIN lfh.therapist_booking_type tb ON tb.therapist_id = t.id AND tb.booking_type_id = $1::uuid AND tb.is_active
  CROSS JOIN LATERAL lfh.free_slots(t.id, $1::uuid, $2::lfh.session_mode, $3::date, $4::date) AS r
  WHERE t.is_active
  ORDER BY 1
  LIMIT 400`;

/** $1 = type, $2 = mode, $3 = start: a therapist for whom lfh.free_slots() offers exactly that time. */
export const PORTAL_THERAPIST_FOR = `
  SELECT t.id
  FROM lfh.therapist t
  JOIN lfh.therapist_booking_type tb ON tb.therapist_id = t.id AND tb.booking_type_id = $1::uuid AND tb.is_active
  CROSS JOIN LATERAL lfh.free_slots(t.id, $1::uuid, $2::lfh.session_mode,
                                    ($3::timestamptz AT TIME ZONE 'Asia/Manila')::date,
                                    ($3::timestamptz AT TIME ZONE 'Asia/Manila')::date) AS r
  WHERE t.is_active AND lower(r) = $3::timestamptz
  ORDER BY t.display_name, t.id
  LIMIT 1`;

/** $1 = appointment, $2 = start: true when lfh.free_slots() offers that time for the session's own therapist, type and mode. */
export const PORTAL_SLOT_FREE = `
  SELECT EXISTS (SELECT 1
                 FROM lfh.appointment a
                 CROSS JOIN LATERAL lfh.free_slots(a.therapist_id, a.booking_type_id, a.mode,
                                                   ($2::timestamptz AT TIME ZONE 'Asia/Manila')::date,
                                                   ($2::timestamptz AT TIME ZONE 'Asia/Manila')::date) AS r
                 WHERE a.id = $1::uuid AND lfh.can_see_appointment(a.id) AND lower(r) = $2::timestamptz) AS ok`;

/**
 * The columns of an appointment as its parent sees it: only the family's own seats (§1.1, §4.4; case 2).
 * Row-level security checks both again (§4.6). `change_until` and `can_change` are an accepted copy of the
 * parent branch of lfh.appointment_guard() (db/migrations/0005: a single-client session, not cancelled or
 * completed, `now() <= coalesce(class_cutoff_at, lower(slot) - cancel_window)`), used only for the screen's
 * words and buttons; the guard still refuses a late change with LF006 (§5.15). `own` marks the seat whose
 * guardian is the signed-in parent (a second guardian of the same child sees the seat, not its payment).
 */
const PORTAL_APPOINTMENT_COLUMNS = `
  a.id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, a.mode::text AS mode, a.status::text AS status,
  b.name AS service, b.id AS booking_type_id,
  coalesce(a.class_cutoff_at, lower(a.slot) - b.cancel_window) AS change_until,
  (b.max_clients = 1 AND NOT b.is_class AND a.status NOT IN ('cancelled', 'completed')
   AND now() <= coalesce(a.class_cutoff_at, lower(a.slot) - b.cancel_window)) AS can_change,
  (extract(epoch FROM b.cancel_window) / 60)::int AS notice_minutes,
  (extract(epoch FROM b.max_advance) / 60)::int AS ahead_minutes,
  (extract(epoch FROM upper(a.slot) - lower(a.slot)) / 60)::int AS length_minutes,
  CASE WHEN a.mode = 'online'
       THEN (SELECT (extract(epoch FROM s.join_window_before) / 60)::int FROM lfh.clinic_setting s) END AS join_window_minutes,
  coalesce((SELECT jsonb_agg(jsonb_build_object(
                      'participantId', p.id,
                      'clientId', p.client_id,
                      'firstName', (SELECT coalesce(c.preferred_name, c.given_name) FROM lfh.client c WHERE c.id = p.client_id),
                      'status', p.status::text,
                      'paymentRequired', p.payment_required,
                      'own', p.guardian_id = lfh.actor_guardian_id())
                    ORDER BY p.created_at, p.id)
            FROM lfh.appointment_participant p
            WHERE p.appointment_id = a.id AND lfh.can_see_client(p.client_id)), '[]'::jsonb) AS seats`;

/** One appointment as its parent sees it. $1 = appointment. */
export const PORTAL_APPOINTMENT = `
  SELECT ${PORTAL_APPOINTMENT_COLUMNS}
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE a.id = $1::uuid AND lfh.can_see_appointment(a.id)`;

/**
 * The parent's own upcoming sessions (PRD FR-31; design/emc-style/spec-option-b.md §4): not ended, not
 * cancelled, with a seat of the family's that is still live; soonest first. A seat recorded while the session runs,
 * either way, stays until the end, because its link does (lfh.join_link(), migration 0036; ADR 0053 Decision 9).
 */
export const PORTAL_UPCOMING = `
  SELECT ${PORTAL_APPOINTMENT_COLUMNS}
  FROM lfh.appointment a
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE lfh.actor_role() = 'parent' AND lfh.can_see_appointment(a.id)
    AND upper(a.slot) > now() AND a.status NOT IN ('cancelled', 'completed')
    AND EXISTS (SELECT 1 FROM lfh.appointment_participant p
                WHERE p.appointment_id = a.id AND lfh.can_see_client(p.client_id)
                  AND p.status IN ('pending', 'confirmed', 'attended', 'no_show'))
  ORDER BY lower(a.slot), a.id
  LIMIT 50`;

/**
 * "Join on Zoom" (SKILL.md §7.4, §7.5; ADR 0050 Decision 5). lfh.join_link() decides (own seat confirmed, or recorded
 * while the session runs; online and confirmed; inside the join window) and writes the access-log row of every call. It
 * also answers staff, who have no window, so this query asks it for a parent only, whatever the route's guard let
 * through. $1 = appointment.
 */
export const PORTAL_JOIN_LINK = `
  SELECT CASE WHEN lfh.actor_role() = 'parent' THEN lfh.join_link($1::uuid) END AS url`;

/**
 * The payment screenshots on the parent's own seat (migration 0018, ADR 0047 Decision 6): how many, whoever
 * added them, and the newest one's source and status. Empty for anyone else. $1 = seat.
 */
export const PARENT_SEAT_PROOFS = `
  SELECT proofs, latest_source::text AS latest_source, latest_status::text AS latest_status
  FROM lfh.parent_seat_proofs($1::uuid)`;

/** The reason of the parent's own newest upload on the seat, read under row-level security (F1). $1 = seat. */
export const OWN_LATEST_UPLOAD = `
  SELECT p.status::text AS status, p.reject_reason::text AS reject_reason
  FROM lfh.payment p
  WHERE p.participant_id = $1::uuid AND p.uploaded_by_user_id = lfh.actor_id()
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT 1`;

/**
 * The booking emails queued for the parent's own seat at the session's current time (migration 0018): the
 * screen says "We emailed you" only when it is true (§8.2). $1 = seat.
 */
export const OWN_NOTICES = `
  SELECT k::text AS kind
  FROM unnest(ARRAY['booking_received', 'booking_confirmed', 'appointment_rescheduled', 'appointment_cancelled']::lfh.notification_kind[]) k
  WHERE lfh.parent_notice_queued($1::uuid, k)`;

/**
 * Free times to move a session to (S5): lfh.free_slots() for the session's own therapist, service and mode, the
 * same test PORTAL_SLOT_FREE makes on the move (§6.12); times only, the current one left out (§4.23).
 * $1 = appointment, $2 = first day, $3 = last day.
 */
export const PORTAL_MOVE_SLOTS = `
  SELECT lower(r) AS start_at, upper(r) AS end_at
  FROM lfh.appointment a
  CROSS JOIN LATERAL lfh.free_slots(a.therapist_id, a.booking_type_id, a.mode, $2::date, $3::date) AS r
  WHERE a.id = $1::uuid AND lfh.can_see_appointment(a.id) AND lower(r) <> lower(a.slot)
  ORDER BY 1
  LIMIT 400`;

/** A parent changes only the time (§5.15); the guard, the window and the working hours are the database's. */
export const PORTAL_MOVE = `
  UPDATE lfh.appointment a
  SET slot = tstzrange($2::timestamptz, $2::timestamptz + (upper(a.slot) - lower(a.slot)), '[)')
  WHERE a.id = $1::uuid AND lfh.can_see_appointment(a.id)`;

export const PORTAL_CANCEL = `
  UPDATE lfh.appointment a
  SET status = 'cancelled', cancellation_reason = 'parent_request'
  WHERE a.id = $1::uuid AND lfh.can_see_appointment(a.id)`;
