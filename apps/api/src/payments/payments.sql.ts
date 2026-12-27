// SQL for the payment screenshot routes, on the lfh_app login as the signed-in actor (SKILL.md §4.7, §4.11).
// Fixed text with $n placeholders only (§2.2, §15.2). The database decides every rule: the upload checks
// (seat needs payment and is pending, session not cancelled, nothing approved, one waiting, 3 per seat) are its
// triggers and indexes (db/migrations/0005, 0016), and only approve_payment() confirms a seat (§5.25).
//
// Scope (§1.1, §4.4): the staff statements carry lfh.is_office() in their own WHERE, and row-level security
// checks again (an office user sees every seat and payment; a therapist and a parent see none of these lists).
// The parent statement names the actor's own guardian. No statement selects a file name or a meeting link. The
// image is read only through lfh.payment_proof_image() (PROOF_IMAGE), and the reference number only for the
// office reviewer (PROOF_REVIEW); neither is ever logged (§5.26, §5.27).

/**
 * The most proofs one seat takes (SKILL.md §5.24). An accepted copy of the database's limit in
 * lfh.payment_insert_guard(), used only to say "N more allowed" on the screen; the database still refuses the
 * 4th with LF030.
 */
export const PROOFS_PER_SEAT = 3;

const SEAT_COLUMNS = `
  s.id AS participant_id, a.id AS appointment_id, lower(a.slot) AS start_at, upper(a.slot) AS end_at,
  a.mode::text AS mode, b.name AS service,
  coalesce(c.preferred_name, c.given_name) AS child_first_name, c.family_name AS child_family_name,
  g.full_name AS parent_name, g.user_id IS NOT NULL AS has_account,
  (SELECT count(*) FROM lfh.payment p WHERE p.participant_id = s.id)::int AS proofs_sent,
  (SELECT count(*) FROM lfh.payment p WHERE p.participant_id = s.id AND p.status = 'rejected')::int AS not_accepted,
  (SELECT count(*) FROM lfh.payment p
   WHERE p.participant_id = s.id AND p.status = 'withdrawn' AND p.source = 'portal')::int AS removed_by_family,
  greatest(0, ${PROOFS_PER_SEAT} - (SELECT count(*) FROM lfh.payment p WHERE p.participant_id = s.id))::int AS more_allowed`;

const SEAT_FROM = `
  FROM lfh.appointment_participant s
  JOIN lfh.appointment a ON a.id = s.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  JOIN lfh.client c ON c.id = s.client_id
  JOIN lfh.guardian g ON g.id = s.guardian_id`;

/** The seat's contact has a confirmed link to its client now: the only contact the database confirms a seat for (LF022, §5.18). */
const CONTACT_LINKED = `EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                        WHERE l.guardian_id = s.guardian_id AND l.client_id = s.client_id AND l.status = 'confirmed')`;

/**
 * An approval's confirmation would reach the contact: linked, an address on file, and a session that has not started,
 * because the worker sends nothing but a cancellation after that (notifications/outbox.worker.ts; §8.2, §8.25).
 */
const WILL_EMAIL = `(${CONTACT_LINKED} AND coalesce(lfh.guardian_has_email(s.guardian_id), false) AND lower(a.slot) > now())`;

/** Waiting for a screenshot: the seat needs payment, is pending, its session isn't cancelled, nothing waits or was approved (spec A8). */
const WAITING_FOR_PROOF = `
  s.payment_required AND s.status = 'pending' AND a.status <> 'cancelled'
  AND NOT EXISTS (SELECT 1 FROM lfh.payment p WHERE p.participant_id = s.id AND p.status IN ('submitted', 'approved'))`;

const NAME_MATCH = `
  ($1 = '' OR position($1 IN lower(g.full_name)) > 0
   OR position($1 IN lower(c.given_name || ' ' || c.family_name)) > 0
   OR position($1 IN lower(coalesce(c.preferred_name, '') || ' ' || c.family_name)) > 0)`;

/**
 * The "No proof yet" list (ADR 0047 Decision 1): soonest session first. Seats whose time has passed stay
 * listed until §16.58 is decided. $1 = lowercased search text or ''.
 */
export const NO_PROOF_SEATS = `
  SELECT ${SEAT_COLUMNS}
  ${SEAT_FROM}
  WHERE lfh.is_office() AND ${WAITING_FOR_PROOF} AND ${NAME_MATCH}
  ORDER BY lower(a.slot), s.id
  LIMIT 100`;

export const NO_PROOF_TOTAL = `
  SELECT count(*)::int AS total
  ${SEAT_FROM}
  WHERE lfh.is_office() AND ${WAITING_FOR_PROOF}`;

/** One seat for the add form, with where its payment stands. $1 = seat. */
export const PAYMENT_SEAT = `
  SELECT ${SEAT_COLUMNS},
         s.client_id, s.guardian_id, s.status::text AS seat_status, s.payment_required,
         a.status = 'cancelled' AS session_cancelled,
         (SELECT jsonb_build_object('paymentId', p.id, 'source', p.source::text, 'at', p.created_at)
          FROM lfh.payment p WHERE p.participant_id = s.id AND p.status = 'submitted') AS waiting,
         (SELECT p.reviewed_at FROM lfh.payment p WHERE p.participant_id = s.id AND p.status = 'approved') AS approved_at,
         ${WAITING_FOR_PROOF} AS open_for_proof,
         ${WILL_EMAIL} AS will_email, ${CONTACT_LINKED} AS contact_linked
  ${SEAT_FROM}
  WHERE s.id = $1::uuid AND lfh.is_office()`;

/**
 * The upload: the payment row, then its image, both without RETURNING (DM 1.6a). The uploader is the actor;
 * `source`, the status and every review column are the database's (no grant, triggers). $1 = new payment ID,
 * $2 = seat, $3 = method, $4 = reference number or NULL.
 */
export const PAYMENT_INSERT = `
  INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
  VALUES ($1::uuid, $2::uuid, lfh.actor_id(), $3::lfh.payment_method, $4)`;

/** $1 = payment, $2 = type found from the first bytes, $3 = the cleaned image. */
export const PROOF_INSERT = `
  INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ($1::uuid, $2, $3)`;

/** For a replayed upload: the seat of the actor's own payment. $1 = payment. */
export const OWN_PAYMENT_SEAT = `
  SELECT p.participant_id FROM lfh.payment p WHERE p.id = $1::uuid AND p.uploaded_by_user_id = lfh.actor_id()`;

/** Proofs waiting for review (staff review data), with who added them (ADR 0047 Decision 4). */
export const TO_REVIEW = `
  SELECT ${SEAT_COLUMNS}, ${CONTACT_LINKED} AS contact_linked,
         p.id AS payment_id, p.method::text AS method, p.created_at AS added_at, p.source::text AS source,
         p.uploaded_by_user_id = lfh.actor_id() AS by_you,
         CASE WHEN p.source = 'staff' THEN (SELECT u.display_name FROM lfh.app_user u WHERE u.id = p.uploaded_by_user_id)
              ELSE g.full_name END AS added_by_name
  FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  JOIN lfh.appointment a ON a.id = s.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  JOIN lfh.client c ON c.id = s.client_id
  JOIN lfh.guardian g ON g.id = s.guardian_id
  WHERE p.status = 'submitted' AND lfh.is_office()
  ORDER BY lower(a.slot), p.created_at, p.id
  LIMIT 100`;

/** The parent's own seat (by its guardian, not by can_see_client: a second guardian gets nothing). $1 = seat. */
export const PARENT_OWN_SEAT = `
  SELECT s.client_id, s.appointment_id FROM lfh.appointment_participant s
  WHERE s.id = $1::uuid AND lfh.actor_role() = 'parent' AND s.guardian_id = lfh.actor_guardian_id()`;

/**
 * The parent's own seat for an upload (§5.24; case 15): its guardian is the actor's and the actor has a confirmed
 * link to the child (as lfh.parent_may_pay_seat() and migration 0017). Whether it can take a proof now is the
 * database's (payment_parent_insert, the upload guard). $1 = seat.
 */
export const PARENT_PAY_SEAT = `
  SELECT s.client_id, s.appointment_id, s.status::text AS seat_status, a.status = 'cancelled' AS session_cancelled
  FROM lfh.appointment_participant s
  JOIN lfh.appointment a ON a.id = s.appointment_id
  WHERE s.id = $1::uuid AND lfh.actor_role() = 'parent' AND s.guardian_id = lfh.actor_guardian_id()
    AND lfh.can_see_client(s.client_id)`;

/**
 * The screenshot a parent may take back (§5.29): the one they uploaded themselves on this seat that still waits for
 * the clinic's check. Never one the clinic added, a decided one or another family's: row-level security shows a
 * parent only their own uploads, and the database's guard refuses anything else (LF034). $1 = seat.
 */
export const OWN_WAITING_UPLOAD = `
  SELECT p.id FROM lfh.payment p
  WHERE p.participant_id = $1::uuid AND p.uploaded_by_user_id = lfh.actor_id() AND p.source = 'portal'
    AND p.status = 'submitted'`;

/** $1 = payment. Changes nothing when the clinic decided it a moment ago: the row no longer waits. */
export const WITHDRAW_OWN = `
  UPDATE lfh.payment p SET status = 'withdrawn', withdrawn_at = now()
  WHERE p.id = $1::uuid AND p.uploaded_by_user_id = lfh.actor_id() AND p.source = 'portal' AND p.status = 'submitted'`;

/** For the answer to a repeat with the same key: the session of the parent's own removed screenshot. $1 = payment. */
export const OWN_WITHDRAWN = `
  SELECT s.appointment_id FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  WHERE p.id = $1::uuid AND p.uploaded_by_user_id = lfh.actor_id() AND p.status = 'withdrawn'
    AND lfh.actor_role() = 'parent' AND s.guardian_id = lfh.actor_guardian_id()`;

/** ADR 0047 Decision 2: only the status of the latest staff-added proof on the own seat. $1 = seat. */
export const STAFF_PROOF_STATUS = `SELECT lfh.staff_proof_status($1::uuid)::text AS status`;

// ---- review: one proof, its image, approve and reject (SKILL.md §5.25, §5.26) ----

/**
 * One proof for the review screen (design/payment-proof screens 15-21; ADR 0047 Decision 4): the seat, what was
 * sent, who added it, where it stands, and which of the seat's proofs it is. The reference number is shown to
 * the office reviewer only (it helps find the payment in the clinic's history) and is never logged (§5.27).
 * Never the image: that has its own route through lfh.payment_proof_image(). $1 = payment.
 */
export const PROOF_REVIEW = `
  SELECT ${SEAT_COLUMNS},
         p.id AS payment_id, p.method::text AS method, p.reference_no, p.status::text AS status,
         p.reject_reason::text AS reject_reason, p.created_at AS added_at, p.reviewed_at,
         p.source::text AS source, p.uploaded_by_user_id = lfh.actor_id() AS by_you,
         p.reviewed_by_user_id = lfh.actor_id() AS reviewed_by_you,
         CASE WHEN p.source = 'staff' THEN (SELECT u.display_name FROM lfh.app_user u WHERE u.id = p.uploaded_by_user_id)
              ELSE g.full_name END AS added_by_name,
         p.image_deleted_at IS NULL AS image_kept,
         (SELECT count(*) FROM lfh.payment q
          WHERE q.participant_id = s.id AND (q.created_at, q.id) <= (p.created_at, p.id))::int AS number,
         s.client_id, s.guardian_id, s.status::text AS seat_status, s.payment_required,
         a.status = 'cancelled' AS session_cancelled,
         ${WILL_EMAIL} AS will_email, ${CONTACT_LINKED} AS contact_linked
  FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  JOIN lfh.appointment a ON a.id = s.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  JOIN lfh.client c ON c.id = s.client_id
  JOIN lfh.guardian g ON g.id = s.guardian_id
  WHERE p.id = $1::uuid AND lfh.is_office()`;

/** Approving confirms that seat in the same transaction; a refused confirm raises and rolls back (0007). $1 = payment. */
export const APPROVE = `SELECT lfh.approve_payment($1::uuid) AS ok`;

/** Rejecting leaves the seat pending (0007). $1 = payment, $2 = reason from the list. */
export const REJECT = `SELECT lfh.reject_payment($1::uuid, $2::lfh.payment_reject_reason) AS ok`;

/** The image, only to the uploader and the office; the function writes the access-log row, also on a refusal (§5.26). */
export const PROOF_IMAGE = `SELECT content_type, image FROM lfh.payment_proof_image($1::uuid)`;

/**
 * Whether the seat's confirmation email is queued (the database's enqueue trigger writes it when the seat is
 * confirmed, §8.2) and can reach the contact: it already went out, or it still would (WILL_EMAIL; the row is written
 * for a contact with no address too). The office reads the outbox without its payload. $1 = seat.
 */
export const CONFIRMATION_QUEUED = `
  SELECT EXISTS (
    SELECT 1 FROM lfh.notification n
    JOIN lfh.appointment_participant s ON s.id = n.participant_id
    JOIN lfh.appointment a ON a.id = s.appointment_id
    WHERE n.participant_id = $1::uuid AND n.channel = 'email' AND n.kind IN ('booking_confirmed', 'seat_confirmed')
      AND n.appointment_revision = a.revision AND n.status <> 'cancelled' AND (n.status = 'sent' OR ${WILL_EMAIL})
  ) AND lfh.is_office() AS queued`;

/**
 * How long before an online session the parent's Join button shows (a setting, §7.4), in minutes. No row once the
 * session has started: "shows before the session" is over then. $1 = appointment.
 */
export const JOIN_WINDOW = `
  SELECT (extract(epoch FROM s.join_window_before) / 60)::int AS minutes
  FROM lfh.clinic_setting s, lfh.appointment a
  WHERE a.id = $1::uuid AND lower(a.slot) > now()`;

/** The soonest other proof waiting for review, for "Next" after a decision. $1 = the payment just reviewed. */
export const NEXT_TO_REVIEW = `
  SELECT p.id AS payment_id, coalesce(c.preferred_name, c.given_name) AS child_first_name, lower(a.slot) AS start_at
  FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  JOIN lfh.appointment a ON a.id = s.appointment_id
  JOIN lfh.client c ON c.id = s.client_id
  WHERE p.status = 'submitted' AND p.id <> $1::uuid AND lfh.is_office()
  ORDER BY lower(a.slot), p.created_at, p.id
  LIMIT 1`;
