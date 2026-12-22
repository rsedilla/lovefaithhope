// SQL for Clients and Session history, on the lfh_app login as the signed-in actor (SKILL.md §4.7, §4.11). Fixed text
// with $n placeholders only (§2.2, §15.2). Migration 0036 holds the rules of a record: when, the step, the AAC request,
// what a correction does. Every statement names whose rows it reads (the office, or the therapist's own sessions and
// caseload, §4.2); row-level security checks it again. No phone and no contact email is read here, only through
// lfh.guardian_contact(), which logs the look (§10.5). No payment image, method or reference is read (§5.26).

/** The service codes with a fixed meaning. Their names can be edited, so nothing depends on those. */
const AAC_CODES = `('aac_screening', 'aac_intervention')`;

const AGE_YEARS = `
  CASE WHEN c.date_of_birth IS NULL THEN NULL
       ELSE extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, c.date_of_birth))::int END`;

const FIRST = `coalesce(c.preferred_name, c.given_name)`;

/** The sessions the actor may see: all for the office, the own calendar for a therapist (§4.2, §4.23). */
const OWN_SESSION = `(lfh.is_office() OR a.therapist_id = lfh.actor_therapist_id())`;

/** A seat that stands in a session that stands. */
const LIVE = `a.status <> 'cancelled' AND p.status NOT IN ('cancelled', 'waitlisted')`;
const RECORDED = `p.status IN ('attended', 'no_show')`;

const SESSION_COLUMNS = `
  a.id AS appointment_id, p.client_id, p.id AS seat_id, ${FIRST} AS first_name, left(c.family_name, 1) AS initial,
  lower(a.slot) AS start_at, upper(a.slot) AS end_at, b.name AS service, b.code AS service_code, a.mode::text AS mode,
  p.status::text AS status, p.payment_required, p.session_number::int AS session_number, b.program_length::int AS program_length,
  lower(a.slot) <= now() AS started,
  a.status NOT IN ('cancelled', 'completed')
    AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant r WHERE r.appointment_id = a.id AND r.status IN ('attended', 'no_show')) AS can_change,
  p.status = 'pending' AND EXISTS (SELECT 1 FROM lfh.payment y WHERE y.participant_id = p.id AND y.status = 'submitted') AS proof_waiting`;

const SESSION_ROWS = `
  FROM lfh.appointment_participant p
  JOIN lfh.appointment a ON a.id = p.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  JOIN lfh.client c ON c.id = p.client_id
  WHERE ${OWN_SESSION}`;

// ---- Clients ----

/**
 * The clients the actor may list: the clinic's own records for the office (not a child a parent asked for and the clinic
 * has not confirmed: that one is in Child links, spec §1), the caseload for a therapist.
 */
const MY_CLIENTS = `
  c.anonymised_at IS NULL
  AND (lfh.clinic_holds_client(c.id) OR (lfh.actor_role() = 'therapist' AND lfh.can_see_client(c.id)))`;

const PEOPLE = `
  coalesce((SELECT jsonb_agg(jsonb_build_object('name', g.full_name, 'relationship', l.relationship) ORDER BY l.created_at, l.id)
            FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
            WHERE l.client_id = c.id AND l.status = 'confirmed' AND g.anonymised_at IS NULL), '[]'::jsonb) AS people`;

/** The newest recorded session with a number, else the newest recorded one (spec §2). */
const LAST = `
  (SELECT jsonb_build_object('service', b.name, 'sessionNumber', p.session_number,
                             'programLength', CASE WHEN p.session_number IS NOT NULL THEN b.program_length END)
   FROM lfh.appointment_participant p
   JOIN lfh.appointment a ON a.id = p.appointment_id
   JOIN lfh.booking_type b ON b.id = a.booking_type_id
   WHERE p.client_id = c.id AND ${OWN_SESSION} AND ${LIVE} AND ${RECORDED}
   ORDER BY p.session_number IS NOT NULL DESC, lower(a.slot) DESC LIMIT 1) AS last`;

/** $1 = status, $2 = lowercased search words or '', $3 = cards already shown, $4 = cards to send. */
export const CLIENT_CARDS = `
  WITH found AS MATERIALIZED (
    SELECT c.id, lower(${FIRST}) AS k1, lower(c.family_name) AS k2
    FROM lfh.client c
    WHERE c.status = $1::lfh.client_status AND ${MY_CLIENTS}
      AND ($2 = '' OR position($2 IN lower(c.given_name || ' ' || c.family_name)) > 0
           OR position($2 IN lower(coalesce(c.preferred_name, '') || ' ' || c.family_name)) > 0
           OR EXISTS (SELECT 1 FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
                      WHERE l.client_id = c.id AND l.status = 'confirmed' AND g.anonymised_at IS NULL
                        AND position($2 IN lower(g.full_name)) > 0))
  ), page AS (SELECT * FROM found ORDER BY k1, k2, id OFFSET $3::int LIMIT $4::int)
  SELECT (SELECT count(*)::int FROM found) AS total, c.id AS client_id, ${FIRST} AS first_name,
         left(c.family_name, 1) AS initial, ${AGE_YEARS} AS age_years, ${PEOPLE}, ${LAST},
         (SELECT jsonb_build_object('start', lower(a.slot), 'status', p.status, 'paymentRequired', p.payment_required)
          FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
          WHERE p.client_id = c.id AND ${OWN_SESSION} AND ${LIVE} AND NOT (${RECORDED}) AND upper(a.slot) > now()
          ORDER BY lower(a.slot) LIMIT 1) AS next
  FROM page JOIN lfh.client c ON c.id = page.id
  ORDER BY page.k1, page.k2, page.id`;

/** One client the actor may open. $1 = client. */
export const CLIENT = `
  SELECT c.id AS client_id, ${FIRST} AS first_name, left(c.family_name, 1) AS initial, ${AGE_YEARS} AS age_years,
         c.date_of_birth::text AS date_of_birth, c.status::text AS status, c.given_name, c.family_name, c.preferred_name,
         lfh.row_version(c.updated_at) AS version, ${LAST}
  FROM lfh.client c WHERE c.id = $1::uuid AND ${MY_CLIENTS}`;

/** Linked people. The account's email goes to the office only; a contact email is never read here. $1 = client. */
export const FAMILY = `
  SELECT g.id AS guardian_id, g.full_name AS name, l.relationship::text AS relationship, g.user_id IS NOT NULL AS has_account,
         CASE WHEN lfh.is_office() THEN l.id END AS link_id, CASE WHEN lfh.is_office() THEN l.confirmed_at END AS linked_at,
         CASE WHEN lfh.is_office() THEN (SELECT u.email FROM lfh.app_user u WHERE u.id = g.user_id) END AS account_email,
         coalesce(lfh.guardian_has_email(g.id), false) AS has_email, CASE WHEN lfh.is_office() THEN lfh.row_version(g.updated_at) END AS version
  FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
  WHERE l.client_id = $1::uuid AND l.status = 'confirmed' AND g.anonymised_at IS NULL AND lfh.can_see_client(l.client_id)
  ORDER BY g.user_id IS NULL, l.created_at, l.id`;

/**
 * $1 = client. Not over and not recorded, soonest first; `outside_age`: ADR 0054 Decision 10, office only. The contact
 * the seat was booked with, and whether that contact's link to the client has ended (ADR 0055 Decision 6, §8.25):
 * office only.
 */
export const UPCOMING = `
  SELECT ${SESSION_COLUMNS}, p.id IN (SELECT lfh.sessions_outside_age($1::uuid)) AS outside_age,
         CASE WHEN lfh.is_office() THEN (SELECT g.full_name FROM lfh.guardian g WHERE g.id = p.guardian_id) END AS contact_name,
         lfh.is_office()
           AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'revoked')
           AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed')
           AS contact_link_ended
  ${SESSION_ROWS} AND ${LIVE} AND p.client_id = $1::uuid AND NOT (${RECORDED}) AND upper(a.slot) > now()
  ORDER BY lower(a.slot), a.id LIMIT 100`;

/** $1 = client: over but not recorded, all of them; then the 3 newest recorded (spec §3). */
export const CLIENT_PAST = `
  (SELECT ${SESSION_COLUMNS}, 0 AS part ${SESSION_ROWS} AND ${LIVE} AND p.client_id = $1::uuid AND NOT (${RECORDED}) AND upper(a.slot) <= now()
   ORDER BY lower(a.slot) DESC, a.id LIMIT 50)
  UNION ALL
  (SELECT ${SESSION_COLUMNS}, 1 AS part ${SESSION_ROWS} AND ${LIVE} AND p.client_id = $1::uuid AND ${RECORDED}
   ORDER BY lower(a.slot) DESC, a.id LIMIT 3)
  ORDER BY part, start_at DESC, appointment_id`;

/**
 * $1 = client. Its ended links, newest first (ADR 0055 Decision 11): who, what they were, who linked and who ended them,
 * when and why. Office only; an erased family is left out.
 */
export const ENDED_LINKS = `
  SELECT l.id AS link_id, g.full_name AS name, l.relationship::text AS relationship,
         l.confirmed_at AS linked_at, (SELECT u.display_name FROM lfh.app_user u WHERE u.id = l.confirmed_by_user_id) AS linked_by,
         l.revoked_at AS ended_at, (SELECT u.display_name FROM lfh.app_user u WHERE u.id = l.revoked_by_user_id) AS ended_by,
         l.revoke_reason::text AS reason
  FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
  WHERE l.client_id = $1::uuid AND l.status = 'revoked' AND g.anonymised_at IS NULL AND lfh.is_office()
  ORDER BY l.revoked_at DESC, l.id LIMIT 50`;

/** $1 = client or NULL for everyone. */
export const PAST_COUNT = `
  SELECT count(*)::int AS total
  FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
  WHERE ${OWN_SESSION} AND ${LIVE} AND ($1::uuid IS NULL OR p.client_id = $1::uuid) AND (${RECORDED} OR upper(a.slot) <= now())`;

/**
 * Services a family books itself once the clinic opens them (booking-rules.md §2; ADR 0053). Class and shared sessions
 * aren't booked in the portal yet, so they are not listed. $1 = client.
 */
export const SERVICE_CHOICES = `
  SELECT b.id AS booking_type_id, b.name, lfh.rule_prerequisite_done($1::uuid, b.id) AS step_done,
         EXISTS (SELECT 1 FROM lfh.client_eligibility e
                 WHERE e.client_id = $1::uuid AND e.booking_type_id = b.id AND e.revoked_at IS NULL) AS open,
         EXISTS (SELECT 1 FROM lfh.client_step_done d
                 WHERE d.client_id = $1::uuid AND d.booking_type_id = b.prerequisite_type_id AND d.ended_at IS NULL
                   AND d.source = 'marked_by_staff') AS step_by_staff
  FROM lfh.booking_type b
  WHERE b.requires_eligibility AND b.is_active AND b.booking_mode = 'parent_self_book' AND NOT b.is_class AND b.max_clients = 1
    AND lfh.can_see_client($1::uuid)
  ORDER BY b.name, b.id`;

/**
 * Which cards the client page shows. `aac`: an AAC request (not withdrawn), session or step. `other`: a session, step or
 * open service outside AAC. The newest request and its state for the link. $1 = client.
 */
export const PATHS = `
  SELECT
    EXISTS (SELECT 1 FROM lfh.aac_screening_request q WHERE q.client_id = $1::uuid AND q.status <> 'withdrawn')
      OR EXISTS (SELECT 1 FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
                 JOIN lfh.booking_type b ON b.id = a.booking_type_id
                 WHERE p.client_id = $1::uuid AND ${LIVE} AND b.code IN ${AAC_CODES})
      OR EXISTS (SELECT 1 FROM lfh.client_step_done d JOIN lfh.booking_type b ON b.id = d.booking_type_id
                 WHERE d.client_id = $1::uuid AND d.ended_at IS NULL AND b.code IN ${AAC_CODES}) AS aac,
    EXISTS (SELECT 1 FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
            JOIN lfh.booking_type b ON b.id = a.booking_type_id
            WHERE p.client_id = $1::uuid AND ${LIVE} AND b.code NOT IN ${AAC_CODES})
      OR EXISTS (SELECT 1 FROM lfh.client_step_done d JOIN lfh.booking_type b ON b.id = d.booking_type_id
                 WHERE d.client_id = $1::uuid AND d.ended_at IS NULL AND b.code NOT IN ${AAC_CODES})
      OR EXISTS (SELECT 1 FROM lfh.client_eligibility e WHERE e.client_id = $1::uuid AND e.revoked_at IS NULL) AS other,
    EXISTS (SELECT 1 FROM lfh.client_step_done d JOIN lfh.booking_type b ON b.id = d.booking_type_id
            WHERE d.client_id = $1::uuid AND d.ended_at IS NULL AND b.code = 'aac_screening') AS screening_done,
    (SELECT jsonb_build_object(
              'id', q.id, 'status', q.status, 'again', q.previous_appointment_id IS NOT NULL,
              'unpaid', EXISTS (SELECT 1 FROM lfh.appointment_participant p
                                WHERE p.appointment_id = q.screening_appointment_id AND p.client_id = q.client_id
                                  AND p.status = 'pending' AND p.payment_required))
     FROM lfh.aac_screening_request q
     WHERE lfh.is_office() AND q.client_id = $1::uuid AND q.status <> 'withdrawn'
     ORDER BY q.status IN ('submitted', 'under_review', 'scheduled') DESC, q.created_at DESC, q.id DESC LIMIT 1) AS request`;

/** Opens a service for the family. $1 = client, $2 = service, $3 = basis. Already open: nothing happens. */
export const SERVICE_OPEN = `
  INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
  VALUES ($1::uuid, $2::uuid, $3::lfh.eligibility_basis, lfh.actor_id())
  ON CONFLICT (client_id, booking_type_id) WHERE revoked_at IS NULL DO NOTHING`;

/** Ends it; the row and its dates stay (§4.20). */
export const SERVICE_END = `
  UPDATE lfh.client_eligibility SET revoked_by_user_id = lfh.actor_id(), revoked_at = now()
  WHERE lfh.is_office() AND client_id = $1::uuid AND booking_type_id = $2::uuid AND revoked_at IS NULL`;

// ---- the family's contact ----

/** The logged read of phone and contact email (DM 4.7). $1 = guardian. */
export const CONTACT = `
  SELECT x.mobile_phone, CASE WHEN g.user_id IS NULL THEN x.contact_email END AS contact_email, g.user_id IS NOT NULL AS has_account,
         g.full_name AS name, lfh.row_version(g.updated_at) AS version, lfh.phone_changed_by_parent(g.id) AS phone_changed_at,
         EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = g.id AND l.relationship = 'self' AND l.status = 'confirmed') AS own_contact
  FROM lfh.guardian_contact(ARRAY[$1::uuid]) x JOIN lfh.guardian g ON g.id = x.guardian_id`;

/** `done`, `same`, `has_account` or `not_found` (ADR 0025 Decision 4; migration 0036). */
export const SET_EMAIL = `SELECT lfh.set_contact_email($1::uuid, $2) AS answer`;

// ---- Session history ----

/** $1 = client or NULL. Newest first. */
export const TO_RECORD = `
  SELECT ${SESSION_COLUMNS} ${SESSION_ROWS} AND ${LIVE} AND ($1::uuid IS NULL OR p.client_id = $1::uuid)
    AND NOT (${RECORDED}) AND upper(a.slot) <= now()
  ORDER BY lower(a.slot) DESC, a.id, p.id LIMIT 300`;

/** The newest month with a recorded session, before a given one. $1 = client or NULL, $2 = month or NULL for the newest. */
export const MONTH_BEFORE = `
  SELECT to_char(max(lower(a.slot)) AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS month
  FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
  WHERE ${OWN_SESSION} AND ${LIVE} AND ${RECORDED} AND ($1::uuid IS NULL OR p.client_id = $1::uuid)
    AND ($2::text IS NULL OR lower(a.slot) < ($2 || '-01')::date::timestamp AT TIME ZONE 'Asia/Manila')`;

/** $1 = client or NULL, $2 = month. */
export const MONTH_SESSIONS = `
  SELECT ${SESSION_COLUMNS} ${SESSION_ROWS} AND ${LIVE} AND ${RECORDED} AND ($1::uuid IS NULL OR p.client_id = $1::uuid)
    AND lower(a.slot) >= ($2 || '-01')::date::timestamp AT TIME ZONE 'Asia/Manila'
    AND lower(a.slot) < (($2 || '-01')::date + interval '1 month') AT TIME ZONE 'Asia/Manila'
  ORDER BY lower(a.slot) DESC, a.id, p.id LIMIT 1000`;

// ---- one record ----

/**
 * The session as it stands, locked: every record, move and cancel takes this row first, so the version check below
 * holds until the save ends (migration 0036). $1 = appointment.
 */
export const LOCK_SESSION = `SELECT a.id FROM lfh.appointment a WHERE a.id = $1::uuid AND ${OWN_SESSION} FOR UPDATE`;

/**
 * One client's seat, also a cancelled one (to say "this session changed"). `revision` and `recorded` make the version a
 * save must name. $1 = appointment, $2 = client.
 */
export const RECORD = `
  SELECT ${SESSION_COLUMNS}, a.status = 'cancelled' OR p.status = 'cancelled' AS cancelled, a.revision,
         coalesce((extract(epoch FROM p.recorded_at) * 1000000)::bigint, 0)::text AS recorded, p.recorded_at,
         (SELECT u.display_name FROM lfh.app_user u WHERE u.id = p.recorded_by_user_id) AS recorded_by, a.booking_type_id
  ${SESSION_ROWS} AND a.id = $1::uuid AND p.client_id = $2::uuid AND p.status <> 'waitlisted'
  ORDER BY p.status = 'cancelled', p.created_at DESC LIMIT 1`;

/** Numbers on the client's other recorded sessions of the service, newest session first. $1 = client, $2 = service, $3 = this seat. */
export const USED_NUMBERS = `
  SELECT p.session_number::int AS number, lower(a.slot) AS start_at
  FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
  WHERE p.client_id = $1::uuid AND a.booking_type_id = $2::uuid AND p.id <> $3::uuid AND ${OWN_SESSION} AND ${LIVE}
    AND p.session_number IS NOT NULL
  ORDER BY lower(a.slot) DESC, p.id LIMIT 300`;

/** What a correction would do to the step and the AAC request: the rules' own words (migration 0036). $1 = seat. */
export const EFFECTS = `
  SELECT e.step_done, e.step_stays, e.request_if_missed::text AS request_if_missed, e.request_if_attended,
         e.new_screening_booked
  FROM lfh.record_effects($1::uuid) e`;

/** Services that need this one first, among those one client can be booked into. $1 = service. */
export const NEEDS_THIS = `
  SELECT b.id, b.name FROM lfh.booking_type b
  WHERE b.prerequisite_type_id = $1::uuid AND b.is_active AND NOT b.is_class AND b.max_clients = 1 ORDER BY b.name, b.id`;

/** The client's coming sessions of some services. $1 = client, $2 = services. */
export const BOOKED_LATER = `
  SELECT lower(a.slot) AS start_at, b.name AS service, p.status::text AS status, p.payment_required
  FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE p.client_id = $1::uuid AND a.booking_type_id = ANY ($2::uuid[]) AND ${OWN_SESSION} AND ${LIVE} AND NOT (${RECORDED})
    AND upper(a.slot) > now()
  ORDER BY lower(a.slot), a.id LIMIT 100`;

/** The record itself. Who and when are the database's (0036). $1 = seat, $2 = attended, $3 = number or NULL. */
export const SAVE_RECORD = `
  UPDATE lfh.appointment_participant
  SET status = CASE WHEN $2::boolean THEN 'attended' ELSE 'no_show' END::lfh.participant_status, session_number = $3::smallint
  WHERE id = $1::uuid`;
