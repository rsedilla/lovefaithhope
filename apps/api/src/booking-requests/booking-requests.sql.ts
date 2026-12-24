// SQL for the clinic's "Booking requests" (SKILL.md §5.35; ADR 0056). Every statement is for the office only
// (lfh.is_office(), §4.23) and row-level security checks it again (§4.6). A booking request is a single-client
// session whose one live seat waits for the clinic and needs no payment; a seat that needs payment is never listed,
// confirmed or declined here (§5.23 to §5.25). No statement selects a phone, an email address, a note or a meeting link.

/** A seat that waits for the clinic's answer here: `a` = appointment, `p` = seat. */
const WAITING = `
  lfh.is_office() AND p.status = 'pending' AND NOT p.payment_required AND a.status NOT IN ('cancelled', 'completed')
  AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant o
                  WHERE o.appointment_id = a.id AND o.id <> p.id AND o.status NOT IN ('cancelled', 'waitlisted'))`;

/** For the menu: both groups together. Names nobody. */
export const COUNT = `
  SELECT count(*)::int AS waiting
  FROM lfh.appointment a JOIN lfh.appointment_participant p ON p.appointment_id = a.id
  WHERE ${WAITING}`;

/** The seat's contact has a confirmed link to its client now: the only contact the database confirms a seat for (LF022). */
const LINKED = `EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                        WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed')`;

/**
 * `will_email`: an email about a decline or a move reaches the contact, also after the session has started (what a
 * confirmation does then is in its answer, EMAIL_QUEUED): they have an address and their link to this client hasn't
 * ended (§8.25; the same test as lfh.link_ended(), which the database applies itself when it queues the notice).
 * `ended` is the server's clock.
 * `contact_linked`: the link is live, so the booking can be confirmed (§5.18). `contact_can_book`: linked, and the
 * contact has a portal account that is in use, so "can book another time in the portal" is true of them.
 */
const COLUMNS = `
  a.id AS appointment_id, p.id AS seat_id, p.client_id, a.revision::text AS version,
  lower(a.slot) AS start_at, upper(a.slot) AS end_at, b.name AS service, a.mode::text AS mode,
  coalesce(c.preferred_name, c.given_name) AS child_first_name, left(c.family_name, 1) AS child_initial,
  g.full_name AS parent_name, p.created_at AS booked_at, upper(a.slot) <= now() AS ended,
  coalesce(lfh.guardian_has_email(p.guardian_id), false)
    AND NOT (EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                     WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'revoked')
             AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                             WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed'))
    AS will_email,
  ${LINKED} AS contact_linked,
  ${LINKED} AND EXISTS (SELECT 1 FROM lfh.app_user u WHERE u.id = g.user_id AND u.status = 'active') AS contact_can_book`;

const ROWS = `
  FROM lfh.appointment a
  JOIN lfh.appointment_participant p ON p.appointment_id = a.id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  JOIN lfh.client c ON c.id = p.client_id
  JOIN lfh.guardian g ON g.id = p.guardian_id
  WHERE ${WAITING}`;

/** Soonest start first (the page splits off the sessions that have ended). */
export const LIST = `SELECT ${COLUMNS} ${ROWS} ORDER BY lower(a.slot), p.id LIMIT 500`;

/** $1 = appointment. */
export const ONE = `SELECT ${COLUMNS} ${ROWS} AND a.id = $1::uuid`;

/** Holds the session until the answer is written, so a move, a cancel or another answer waits its turn. $1 = appointment. */
export const LOCK = `SELECT a.id FROM lfh.appointment a WHERE a.id = $1::uuid AND lfh.is_office() FOR UPDATE`;

/**
 * The session as it is now, read after the lock: `live` = seats that are neither cancelled nor on a waitlist; the
 * seat is the live one, else the newest cancelled one; `linked` = the seat's contact still has a confirmed link to
 * the client (the database confirms no seat without one, LF022). $1 = appointment.
 */
export const STATE = `
  SELECT a.status::text AS status, a.revision::text AS version, upper(a.slot) <= now() AS ended, x.live,
         s.id AS seat_id, s.status::text AS seat_status, s.payment_required,
         EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = s.guardian_id AND l.client_id = s.client_id AND l.status = 'confirmed') AS linked
  FROM lfh.appointment a
  CROSS JOIN LATERAL (SELECT count(*)::int AS live FROM lfh.appointment_participant p
                      WHERE p.appointment_id = a.id AND p.status NOT IN ('cancelled', 'waitlisted')) x
  LEFT JOIN LATERAL (SELECT p.id, p.status, p.payment_required, p.guardian_id, p.client_id FROM lfh.appointment_participant p
                     WHERE p.appointment_id = a.id AND p.status <> 'waitlisted'
                     ORDER BY p.status = 'cancelled', p.created_at DESC, p.id LIMIT 1) s ON true
  WHERE a.id = $1::uuid AND lfh.is_office()`;

/**
 * Confirms the waiting seat. The database confirms the session with it, queues the confirmation and the reminders
 * (§8.2), and refuses a seat that needs payment whatever is sent (LF031, §5.18). $1 = seat.
 */
export const CONFIRM = `
  UPDATE lfh.appointment_participant p SET status = 'confirmed'
  WHERE p.id = $1::uuid AND p.status = 'pending' AND NOT p.payment_required AND lfh.is_office()`;

/** Cancels the session as "the clinic could not confirm it"; the database cancels the seat and queues the notice. $1 = appointment. */
export const DECLINE = `
  UPDATE lfh.appointment a SET status = 'cancelled', cancellation_reason = 'clinic_declined'
  WHERE a.id = $1::uuid AND a.status NOT IN ('cancelled', 'completed') AND lfh.is_office()`;

/**
 * Whether the answer's email is in the outbox for a contact with an address: read from the rows the database's
 * trigger wrote, never guessed (§8.2). Once the session has started the worker sends only a cancellation
 * (notifications/outbox.worker.ts), so a confirmation queued then is not counted unless it was sent. The office reads
 * the outbox without its payload. $1 = appointment, $2 = kinds.
 */
export const EMAIL_QUEUED = `
  SELECT EXISTS (
    SELECT 1 FROM lfh.notification n
    JOIN lfh.appointment_participant p ON p.id = n.participant_id
    JOIN lfh.appointment a ON a.id = n.appointment_id
    WHERE n.appointment_id = $1::uuid AND n.channel = 'email' AND n.kind::text = ANY($2::text[])
      AND n.status <> 'cancelled' AND coalesce(lfh.guardian_has_email(p.guardian_id), false)
      AND (n.kind = 'appointment_cancelled' OR n.status = 'sent' OR lower(a.slot) > now())
  ) AND lfh.is_office() AS queued`;

/**
 * After a decline: the contact's link to the client has ended (§8.25; the same test as lfh.link_ended()), read from the
 * seat that was declined, the last one to be cancelled. $1 = appointment.
 */
export const LINK_ENDED = `
  SELECT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'revoked')
         AND NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                         WHERE l.guardian_id = p.guardian_id AND l.client_id = p.client_id AND l.status = 'confirmed') AS ended
  FROM lfh.appointment_participant p
  WHERE p.appointment_id = $1::uuid AND p.status = 'cancelled' AND lfh.is_office()
  ORDER BY p.cancelled_at DESC NULLS LAST, p.created_at DESC, p.id LIMIT 1`;
