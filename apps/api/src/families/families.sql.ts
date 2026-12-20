// SQL for "Add a family" and its corrections, on the lfh_app login as the signed-in actor (SKILL.md §4.7, §4.11). Fixed
// text with $n placeholders only (§2.2, §15.2). Migration 0037 holds the rules: what a match is, the save that is whole or
// nothing, the identity check, who may be corrected. Every statement or function checks lfh.is_office(); row-level
// security checks it again. No phone or email is read back: a match says only whether it is the same.

/** $1 = first name, $2 = family name, $3 = birth date, $4 = email, $5 = phone; NULL = not compared. */
export const MATCHES = `
  SELECT m.kind, m.id, m.same_email, m.same_phone
  FROM lfh.family_matches($1, $2, $3::date, $4, $5) m`;

/** $1 = matched clients. */
export const MATCHED_CLIENTS = `
  SELECT c.id, c.given_name, c.family_name, c.date_of_birth::text AS date_of_birth, c.status::text AS status,
         coalesce((SELECT jsonb_agg(jsonb_build_object('guardianId', g.id, 'name', g.full_name, 'relationship', l.relationship,
                                                       'hasAccount', g.user_id IS NOT NULL) ORDER BY l.created_at, l.id)
                   FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
                   WHERE l.client_id = c.id AND l.status = 'confirmed' AND g.anonymised_at IS NULL), '[]'::jsonb) AS people
  FROM lfh.client c WHERE lfh.is_office() AND c.id = ANY ($1::uuid[]) ORDER BY c.id`;

/** $1 = matched guardians. */
export const MATCHED_CONTACTS = `
  SELECT g.id, g.full_name AS name, g.user_id IS NOT NULL AS has_account,
         coalesce((SELECT jsonb_agg(jsonb_build_object('clientId', c.id, 'firstName', coalesce(c.preferred_name, c.given_name),
                                                       'initial', left(c.family_name, 1), 'relationship', l.relationship)
                                    ORDER BY c.given_name, c.id)
                   FROM lfh.guardian_client_link l JOIN lfh.client c ON c.id = l.client_id
                   WHERE l.guardian_id = g.id AND l.status = 'confirmed' AND c.anonymised_at IS NULL), '[]'::jsonb) AS clients
  FROM lfh.guardian g WHERE lfh.is_office() AND g.id = ANY ($1::uuid[]) ORDER BY g.full_name, g.id`;

/** $1 = matched requests. */
export const MATCHED_REQUESTS = `
  SELECT l.id, l.client_id, l.guardian_id, c.given_name, c.family_name, c.date_of_birth::text AS date_of_birth,
         g.full_name AS parent_name, l.relationship::text AS relationship, l.created_at AS sent_at
  FROM lfh.guardian_client_link l JOIN lfh.client c ON c.id = l.client_id JOIN lfh.guardian g ON g.id = l.guardian_id
  WHERE lfh.is_office() AND l.id = ANY ($1::uuid[]) ORDER BY l.created_at, l.id`;

/**
 * $1 = contact on record, $2 = new contact's name, $3 = email, $4 = phone, $5 = client on record, $6 = first name,
 * $7 = family name, $8 = birth date, $9 = relationship, $10 = identity checked, $11 = matches judged different.
 */
export const ADD_FAMILY = `
  SELECT answer, link_id
  FROM lfh.add_family($1::uuid, $2, $3, $4, $5::uuid, $6, $7, $8::date, $9::lfh.guardian_relationship, $10::boolean, $11::uuid[])`;

/** What a save made, found by its link: also the answer to a retry. $1 = link. */
export const SAVED = `
  SELECT l.guardian_id, l.client_id FROM lfh.guardian_client_link l WHERE lfh.is_office() AND l.id = $1::uuid`;

/** $1 = client, $2 = version, $3 = first name, $4 = family name, $5 = birth date. */
export const CORRECT_CLIENT = `SELECT lfh.correct_client($1::uuid, $2, $3, $4, $5::date) AS answer`;

/** $1 = guardian, $2 = version, $3 = full name, $4 = phone or NULL. */
export const CORRECT_CONTACT = `SELECT lfh.correct_contact($1::uuid, $2, $3, $4) AS answer`;

/** $1 = client. Soonest first. */
export const OUTSIDE_AGE = `
  SELECT a.id AS appointment_id, lower(a.slot) AS start_at, upper(a.slot) AS end_at, b.name AS service, a.mode::text AS mode,
         p.status::text AS status, p.payment_required
  FROM lfh.appointment_participant p
  JOIN lfh.appointment a ON a.id = p.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  WHERE lfh.is_office() AND p.client_id = $1::uuid AND p.id IN (SELECT lfh.sessions_outside_age($1::uuid))
  ORDER BY lower(a.slot), a.id`;
