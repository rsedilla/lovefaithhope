// SQL for a contact link's own page, its relationship correction and its end (ADR 0055; SKILL.md §3.24, §8.25), on the
// lfh_app login as the signed-in office user (§4.7, §4.11). Fixed text with $n placeholders only (§2.2, §15.2). Every
// statement names the office (`lfh.is_office()`); row-level security checks it again. No phone and no email is read
// here: the phone is shown through GET /staff/guardians/{id}/contact, which logs the look (§10.5).

const STAFF_NAME = (column: string): string => `(SELECT u.display_name FROM lfh.app_user u WHERE u.id = ${column})`;

/**
 * $1 = link. A confirmed or ended link between a client and a contact the clinic holds; a waiting or closed request is
 * Child links' (not found here). `other_contacts`: the client's other confirmed links.
 */
export const LINK_PAGE = `
  SELECT l.id AS link_id, l.client_id, l.guardian_id, l.relationship::text AS relationship, l.status::text AS status,
         coalesce(c.preferred_name, c.given_name) AS client_first_name, left(c.family_name, 1) AS client_initial,
         g.full_name AS contact_name, g.user_id IS NOT NULL AS has_account,
         l.confirmed_at, ${STAFF_NAME('l.confirmed_by_user_id')} AS confirmed_by,
         l.identity_checked_at, ${STAFF_NAME('l.identity_checked_by_user_id')} AS identity_checked_by,
         l.revoked_at, ${STAFF_NAME('l.revoked_by_user_id')} AS revoked_by, l.revoke_reason::text AS revoke_reason,
         lfh.phone_changed_by_parent(g.id) AS phone_changed_at,
         (SELECT count(*)::int FROM lfh.guardian_client_link o
          WHERE o.client_id = l.client_id AND o.status = 'confirmed' AND o.id <> l.id) AS other_contacts
  FROM lfh.guardian_client_link l
  JOIN lfh.client c ON c.id = l.client_id
  JOIN lfh.guardian g ON g.id = l.guardian_id
  WHERE l.id = $1::uuid AND lfh.is_office() AND l.status IN ('confirmed', 'revoked')
    AND c.anonymised_at IS NULL AND g.anonymised_at IS NULL`;

/** $1 = guardian, $2 = client: sessions still to come booked with this contact for this client, soonest first. */
export const BOOKED_WITH = `
  SELECT a.id AS appointment_id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, b.name AS service, a.mode::text AS mode
  FROM lfh.appointment_participant p
  JOIN lfh.appointment a ON a.id = p.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE lfh.is_office() AND p.guardian_id = $1::uuid AND p.client_id = $2::uuid
    AND a.status <> 'cancelled' AND p.status NOT IN ('cancelled', 'waitlisted', 'attended', 'no_show')
    AND upper(a.slot) > now()
  ORDER BY lower(a.slot), a.id LIMIT 50`;

/** `done`, `same`, `self`, `check_required`, `not_confirmed`, `ended` or `not_found` (migration 0040). */
export const CORRECT_RELATIONSHIP = `SELECT lfh.correct_link_relationship($1::uuid, $2::lfh.guardian_relationship, $3) AS answer`;

/** `done`, `already_ended`, `not_confirmed` or `not_found` (migration 0040). */
export const END_LINK = `SELECT lfh.end_link($1::uuid, $2::lfh.link_revoke_reason) AS answer`;

/** $1 = link: whose it is, for the access-log row of a write. Office only. */
export const LINK_OWNERS = `
  SELECT l.client_id, l.guardian_id FROM lfh.guardian_client_link l WHERE l.id = $1::uuid AND lfh.is_office()`;
