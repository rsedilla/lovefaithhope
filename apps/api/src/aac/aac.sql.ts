// SQL for AAC screening requests, on the lfh_app login as the signed-in actor (SKILL.md §4.7, §4.11). Fixed text with
// $n placeholders only (§2.2, §15.2). Migration 0025 holds the rules: who may ask, one open request per child, every
// step a request may take, the version, what a parent sees after a close. Every statement names whose rows it reads
// (the actor's own guardian row, lfh.is_office(), or the therapist's own appointment); row-level security checks it
// again. No statement on the parent's side reads close_reason or closed_at (§5.31).

// ---- parent ----

/** 18 or over today in Manila, for a client row `c`; no birth date on file counts as a child (§5.32). */
const ADULT = `coalesce(extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, c.date_of_birth)) >= 18, false)`;

/**
 * The children on My children that the form may name (AR-12), with "may ask" (AR-13) and whether they are
 * 18 or over today at the clinic (AR-14; the same rule as aac_may_ask(), 0025). Never a "self" link (O3).
 */
export const FORM_CHILDREN = `
  SELECT c.id AS client_id, coalesce(c.preferred_name, c.given_name) AS first_name, left(c.family_name, 1) AS initial,
         l.status::text AS link, lfh.aac_may_ask(c.id) AS may_ask,
         ${ADULT} AS adult
  FROM lfh.guardian_client_link l
  JOIN lfh.client c ON c.id = l.client_id
  WHERE lfh.actor_role() = 'parent' AND l.guardian_id = lfh.actor_guardian_id() AND l.status IN ('confirmed', 'pending')
    AND l.relationship <> 'self'
  ORDER BY l.status = 'confirmed' DESC, lower(coalesce(c.preferred_name, c.given_name)), c.id
  LIMIT 100`;

/** The account's name, email and phone (AR-23). The phone is the logged lfh.guardian_contact() read of the own row. */
export const FORM_CONTACT = `
  SELECT g.full_name AS name, u.email, gc.mobile_phone AS phone
  FROM lfh.app_user u
  LEFT JOIN lfh.guardian g ON g.user_id = u.id
  LEFT JOIN LATERAL lfh.guardian_contact(ARRAY[g.id]) gc ON g.id IS NOT NULL
  WHERE u.id = lfh.actor_id() AND lfh.actor_role() = 'parent'`;

/**
 * The parent's request. Who it is for, the age group, the status and the version are the database's (0025). No
 * RETURNING: the id is made first, so a retry reads the same row. $1 = id, $2 = child, then the answers.
 */
export const REQUEST_INSERT = `
  INSERT INTO lfh.aac_screening_request
    (id, client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods, uses_aac_tool,
     aac_tool_name, preferred_mode, home_languages, note)
  VALUES ($1::uuid, $2::uuid, lfh.actor_guardian_id(), lfh.actor_id(), 'my_child', 'child', $3::lfh.aac_comm_method[],
          $4::boolean, $5, $6::lfh.preferred_mode, $7::text[], $8)`;

/** The child the parent sees, linked or waiting, or nothing (§4.4). $1 = child. */
export const OWN_CHILD = `
  SELECT l.relationship::text AS relationship
  FROM lfh.guardian_client_link l
  WHERE lfh.actor_role() = 'parent' AND l.guardian_id = lfh.actor_guardian_id() AND l.client_id = $1::uuid
    AND l.status IN ('confirmed', 'pending')`;

/** A request this account sent, while the family still sees it (not closed, not withdrawn). $1 = request. */
export const OWN_REQUEST = `
  SELECT q.id AS request_id, q.client_id, q.created_at AS sent_at, q.communication_methods::text[] AS communication_methods,
         q.uses_aac_tool, q.aac_tool_name, q.preferred_mode::text AS preferred_mode, q.home_languages, q.note
  FROM lfh.aac_screening_request q
  WHERE lfh.actor_role() = 'parent' AND q.id = $1::uuid AND q.guardian_id = lfh.actor_guardian_id()
    AND q.status IN ('submitted', 'under_review', 'scheduled', 'completed')`;

/** The answer of a send made again with the same key. $1 = request. */
export const SENT_AGAIN = `
  SELECT q.id AS request_id, q.client_id FROM lfh.aac_screening_request q
  WHERE lfh.actor_role() = 'parent' AND q.id = $1::uuid AND q.guardian_id = lfh.actor_guardian_id()`;

export const WITHDRAW = `SELECT lfh.withdraw_screening_request($1::uuid)::text AS answer`;

/**
 * The AAC section of each child on My children (spec §4), for the children the parent sees. A waiting, booked or
 * recently done request from row-level security (any guardian of the child sees it; `mine` = this account sent it),
 * and a "Closed" from lfh.my_closed_screenings(), which gives no reason and no date of closing. "Done" shows for the
 * clinic's setting after the session (spec §11 item 4).
 */
export const PORTAL_AAC = `
  WITH shown AS (SELECT s.link_refused_shown AS days FROM lfh.clinic_setting s)
  SELECT q.client_id, q.id AS request_id,
         CASE q.status WHEN 'scheduled' THEN 'booked' WHEN 'completed' THEN 'done' ELSE 'waiting' END AS state,
         q.guardian_id = lfh.actor_guardian_id() AS mine, q.created_at AS sent_at,
         (SELECT lower(pa.slot) FROM lfh.appointment pa WHERE pa.id = q.previous_appointment_id) AS did_not_go_ahead,
         CASE WHEN q.status = 'scheduled' THEN
           (SELECT jsonb_build_object('appointmentId', a.id, 'start', lower(a.slot), 'end', upper(a.slot), 'mode', a.mode,
                                      'status', p.status, 'paymentRequired', p.payment_required, 'participantId', p.id,
                                      'own', p.guardian_id = lfh.actor_guardian_id())
            FROM lfh.appointment a
            JOIN lfh.appointment_participant p ON p.appointment_id = a.id AND p.client_id = q.client_id
            WHERE a.id = q.screening_appointment_id
            ORDER BY p.created_at DESC LIMIT 1) END AS screening,
         ${ADULT} AS adult
  FROM lfh.aac_screening_request q
  JOIN lfh.client c ON c.id = q.client_id
  WHERE lfh.actor_role() = 'parent'
    AND (q.status IN ('submitted', 'under_review', 'scheduled')
         OR (q.status = 'completed'
             AND (SELECT upper(a.slot) FROM lfh.appointment a WHERE a.id = q.screening_appointment_id)
                 > now() - (SELECT days FROM shown)))
    AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                WHERE l.client_id = q.client_id AND l.guardian_id = lfh.actor_guardian_id()
                  AND l.status IN ('confirmed', 'pending'))
  UNION ALL
  SELECT m.client_id, NULL::uuid, 'closed', false, NULL::timestamptz, NULL::timestamptz, NULL::jsonb, ${ADULT}
  FROM lfh.my_closed_screenings() m
  JOIN lfh.client c ON c.id = m.client_id
  WHERE EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                WHERE l.client_id = m.client_id AND l.guardian_id = lfh.actor_guardian_id()
                  AND l.status IN ('confirmed', 'pending'))`;

/** May each child get a new request (AR-01)? $1 = the children on the card list. */
export const MAY_ASK = `
  SELECT c AS client_id, lfh.aac_may_ask(c) AS may_ask FROM unnest($1::uuid[]) c`;

/** Was this appointment made from an AAC request the family still sees (AR-80, AR-81)? $1 = appointment. */
export const FROM_AAC_REQUEST = `
  SELECT EXISTS (SELECT 1 FROM lfh.aac_screening_request q
                 WHERE (q.screening_appointment_id = $1::uuid OR q.previous_appointment_id = $1::uuid)
                   AND q.status IN ('submitted', 'under_review', 'scheduled', 'completed')) AS from_aac`;

// ---- office ----

const ROW_COLUMNS = `
  q.id AS request_id, q.client_id, coalesce(c.preferred_name, c.given_name) AS child_name,
  left(c.family_name, 1) AS child_initial,
  CASE WHEN c.date_of_birth IS NULL THEN NULL
       ELSE extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, c.date_of_birth))::int END AS age_years,
  q.age_group::text AS age_group, q.guardian_id, g.full_name AS parent_name,
  (SELECT l.relationship::text FROM lfh.guardian_client_link l
   WHERE l.guardian_id = q.guardian_id AND l.client_id = q.client_id ORDER BY l.created_at DESC LIMIT 1) AS relationship,
  q.created_at AS sent_at, q.preferred_mode::text AS preferred_mode, q.status::text AS status, q.version,
  (SELECT lower(pa.slot) FROM lfh.appointment pa WHERE pa.id = q.previous_appointment_id) AS previous_screening,
  EXISTS (SELECT 1 FROM lfh.guardian_client_link l
          WHERE l.guardian_id = q.guardian_id AND l.client_id = q.client_id AND l.status = 'confirmed') AS child_linked,
  EXISTS (SELECT 1 FROM lfh.guardian_client_link l
          WHERE l.guardian_id = q.guardian_id AND l.client_id = q.client_id AND l.status IN ('confirmed', 'pending')) AS parent_sees,
  (SELECT jsonb_build_object('appointmentId', a.id, 'start', lower(a.slot), 'end', upper(a.slot), 'mode', a.mode,
                             'status', p.status, 'paymentRequired', p.payment_required)
   FROM lfh.appointment a
   JOIN lfh.appointment_participant p ON p.appointment_id = a.id AND p.client_id = q.client_id
   WHERE a.id = q.screening_appointment_id
   ORDER BY p.created_at DESC LIMIT 1) AS screening,
  q.closed_at, q.close_reason::text AS close_reason`;

const ROWS = `
  FROM lfh.aac_screening_request q
  JOIN lfh.client c ON c.id = q.client_id
  JOIN lfh.guardian g ON g.id = q.guardian_id
  WHERE lfh.is_office()`;

export const WAITING_COUNT = `
  SELECT count(*)::int AS waiting FROM lfh.aac_screening_request q
  WHERE lfh.is_office() AND q.status IN ('submitted', 'under_review')`;

/** Oldest first: the family has waited longest (spec 9.1). */
export const LIST_WAITING = `
  SELECT ${ROW_COLUMNS} ${ROWS} AND q.status IN ('submitted', 'under_review')
  ORDER BY q.created_at, q.id LIMIT 200`;

/** Soonest screening first. */
export const LIST_BOOKED = `
  SELECT ${ROW_COLUMNS} ${ROWS} AND q.status = 'scheduled'
  ORDER BY (SELECT lower(a.slot) FROM lfh.appointment a WHERE a.id = q.screening_appointment_id), q.id LIMIT 200`;

/** Done and closed, newest first. Withdrawn ones are not here (AR-109). */
export const LIST_PAST = `
  SELECT ${ROW_COLUMNS} ${ROWS} AND q.status IN ('completed', 'declined')
  ORDER BY coalesce(q.closed_at, (SELECT upper(a.slot) FROM lfh.appointment a WHERE a.id = q.screening_appointment_id)) DESC, q.id
  LIMIT 200`;

/** One request with the answers and the account's email. $1 = request. */
export const OFFICE_REQUEST = `
  SELECT ${ROW_COLUMNS}, u.email, q.communication_methods::text[] AS communication_methods, q.uses_aac_tool,
         q.aac_tool_name, q.home_languages, q.note,
         (SELECT l.id FROM lfh.guardian_client_link l
          WHERE l.guardian_id = q.guardian_id AND l.client_id = q.client_id AND l.status = 'pending') AS link_request_id
  ${ROWS.replace('WHERE', 'LEFT JOIN lfh.app_user u ON u.id = g.user_id\n  WHERE')} AND q.id = $1::uuid`;

/** The AAC Screening service, for the booking step. */
export const SCREENING_TYPE = `
  SELECT b.id, b.online_allowed AND b.duration_online_min IS NOT NULL AS online,
         b.face_to_face_allowed AND b.duration_face_to_face_min IS NOT NULL AS face_to_face,
         b.duration_online_min AS minutes_online, b.duration_face_to_face_min AS minutes_face_to_face,
         b.requires_payment,
         EXISTS (SELECT 1 FROM lfh.telepractice_consent tc
                 WHERE tc.client_id = $1::uuid AND tc.booking_type_id = b.id AND tc.withdrawn_at IS NULL
                   AND tc.consent_version = (SELECT s.current_consent_version FROM lfh.clinic_setting s)) AS consent_on_file
  FROM lfh.booking_type b
  WHERE b.code = 'aac_screening' AND b.is_active`;

/** Locks the request and checks it can be booked: `done`, `not_linked`, `withdrawn`, `answered`, `not_found`. */
export const MAY_BOOK = `SELECT lfh.screening_may_book($1::uuid, $2::int)::text AS answer`;
export const SCHEDULE = `SELECT lfh.schedule_screening($1::uuid, $2::int, $3::uuid)::text AS answer`;
export const CONTACTED = `SELECT lfh.mark_screening_contacted($1::uuid, $2::int)::text AS answer`;
export const CLOSE = `SELECT lfh.close_screening_request($1::uuid, $2::int, $3::lfh.aac_close_reason)::text AS answer`;

/**
 * Office only: whether a withdrawn request was withdrawn because the parent's link to the child ended (ADR 0055
 * Decision 14), not by the parent. From what the database already keeps: the change-log row that made it `withdrawn`
 * was written by someone other than the parent's own account (the office ending the link, link_end_effects(); or a
 * screening cancelled later, screening_back_to_waiting()), and the link has ended. No such row (retention): false, so
 * the screen keeps the plain "withdrew" words. $1 = request.
 */
export const WITHDRAWN_BY_LINK_END = `
  SELECT EXISTS (
    SELECT 1 FROM lfh.aac_screening_request q JOIN lfh.guardian g ON g.id = q.guardian_id
    WHERE lfh.is_office() AND q.id = $1::uuid AND q.status = 'withdrawn'
      AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                  WHERE l.guardian_id = q.guardian_id AND l.client_id = q.client_id AND l.status = 'revoked')
      AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                      WHERE l.guardian_id = q.guardian_id AND l.client_id = q.client_id AND l.status = 'confirmed')
      AND EXISTS (SELECT 1 FROM audit.change_log c
                  WHERE c.table_name = 'aac_screening_request' AND c.row_id = q.id AND c.operation = 'UPDATE'
                    AND 'status' = ANY (c.changed_columns) AND c.new_row ->> 'status' = 'withdrawn'
                    AND (c.actor_user_id IS NULL OR g.user_id IS NULL OR c.actor_user_id <> g.user_id))
  ) AS link_ended`;

/** The family and child of a request, for the booking. $1 = request. */
export const REQUEST_FAMILY = `
  SELECT q.client_id, q.guardian_id, q.screening_appointment_id FROM lfh.aac_screening_request q
  WHERE lfh.is_office() AND q.id = $1::uuid`;

/** The screening of a booked request, as the answer to a booking (also on a retry). $1 = request. */
export const BOOKED = `
  SELECT a.id AS appointment_id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, a.mode::text AS mode,
         p.status::text AS seat_status, p.payment_required
  FROM lfh.aac_screening_request q
  JOIN lfh.appointment a ON a.id = q.screening_appointment_id
  JOIN lfh.appointment_participant p ON p.appointment_id = a.id AND p.client_id = q.client_id
  WHERE lfh.is_office() AND q.id = $1::uuid
  ORDER BY p.created_at DESC LIMIT 1`;

// ---- staff: the screening appointment ----

/**
 * The answers of the request behind a screening appointment (AR-170): the office for any, a therapist only for their
 * own screening (row-level security, 0025). No contact details. $1 = appointment.
 */
export const APPOINTMENT_REQUEST = `
  SELECT q.id, q.client_id, q.communication_methods::text[] AS communication_methods, q.uses_aac_tool, q.aac_tool_name,
         q.home_languages, q.note
  FROM lfh.aac_screening_request q
  JOIN lfh.appointment a ON a.id = q.screening_appointment_id
  WHERE q.screening_appointment_id = $1::uuid
    AND (lfh.is_office() OR a.therapist_id = lfh.actor_therapist_id())`;
