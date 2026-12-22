// SQL for "My children" and the clinic's child link requests, on the lfh_app login as the signed-in actor
// (SKILL.md §4.7, §4.11). Fixed text with $n placeholders only (§2.2, §15.2). Migration 0020 holds the rules: who may
// answer, the version, the identity check, the daily limit, what a parent still sees after an answer. Every statement
// names whose rows it reads (the actor's own guardian row, or lfh.is_office()); row-level security checks it again.
//
// No statement on the parent's side asks whether the clinic holds a matching record (§3.22, ADR 0023): "Add" runs the
// same statements for every child, so it can't answer, or take longer, because of a match.

// ---- parent ----

/** Is the account linked to a family record, and did the clinic end a link lately (a yes or no, never which)? */
export const PORTAL_STATE = `
  SELECT lfh.actor_guardian_id() IS NOT NULL AS account_linked, lfh.my_link_ended() AS link_ended`;

/**
 * The parent's own linked and waiting children, linked first, then by name. `next` = the soonest session with a live
 * seat for that child, only for a linked one.
 */
export const PORTAL_CHILDREN = `
  SELECT c.id AS client_id, coalesce(c.preferred_name, c.given_name) AS first_name,
         left(c.family_name, 1) AS initial, l.status::text AS link, l.created_at AS sent_at, n.next
  FROM lfh.guardian_client_link l
  JOIN lfh.client c ON c.id = l.client_id
  LEFT JOIN LATERAL (
    SELECT jsonb_build_object('appointmentId', a.id, 'start', lower(a.slot), 'end', upper(a.slot), 'mode', a.mode,
                              'service', b.name, 'status', p.status, 'paymentRequired', p.payment_required) AS next
    FROM lfh.appointment_participant p
    JOIN lfh.appointment a ON a.id = p.appointment_id
    JOIN lfh.booking_type b ON b.id = a.booking_type_id
    WHERE l.status = 'confirmed' AND p.client_id = c.id AND p.status IN ('pending', 'confirmed')
      AND a.status NOT IN ('cancelled', 'completed') AND upper(a.slot) > now()
    ORDER BY lower(a.slot), a.id
    LIMIT 1) n ON true
  WHERE lfh.actor_role() = 'parent' AND l.guardian_id = lfh.actor_guardian_id() AND l.status IN ('confirmed', 'pending')
  ORDER BY l.status = 'confirmed' DESC, lower(coalesce(c.preferred_name, c.given_name)), c.id
  LIMIT 100`;

/** Own requests the clinic did not approve, while they still show. The name only. */
export const PORTAL_REFUSED = `
  SELECT request_id, shown_name FROM lfh.my_refused_requests() ORDER BY lower(shown_name), request_id LIMIT 100`;

/** One own linked or waiting child. $1 = client. */
export const PORTAL_CHILD = `
  SELECT c.id AS client_id, c.given_name, c.family_name, c.preferred_name, c.date_of_birth::text AS date_of_birth,
         l.relationship::text AS relationship, l.status::text AS link
  FROM lfh.guardian_client_link l
  JOIN lfh.client c ON c.id = l.client_id
  WHERE lfh.actor_role() = 'parent' AND l.guardian_id = lfh.actor_guardian_id() AND l.client_id = $1::uuid
    AND l.status IN ('confirmed', 'pending')`;

/** Locks the parent's own family record, so two adds at once are checked one after the other. Empty = not linked. */
export const LOCK_OWN_GUARDIAN = `
  SELECT g.id FROM lfh.guardian g
  WHERE lfh.actor_role() = 'parent' AND g.user_id = lfh.actor_id()
  FOR NO KEY UPDATE`;

/** Seconds until the next request may be sent; 0 = now. */
export const REQUEST_WAIT = `SELECT lfh.child_request_wait() AS seconds`;

/**
 * Is this child already on the parent's own list, linked or waiting? Nothing else is looked at (MC-53). $1 = given
 * name, $2 = family name, $3 = birth date, $4 = the child being edited (NULL when adding).
 */
export const ALREADY_LISTED = `
  SELECT EXISTS (
    SELECT 1 FROM lfh.guardian_client_link l
    JOIN lfh.client c ON c.id = l.client_id
    WHERE l.guardian_id = lfh.actor_guardian_id() AND l.status IN ('confirmed', 'pending')
      AND c.date_of_birth = $3::date AND c.id IS DISTINCT FROM $4::uuid
      AND lfh.child_name_key(c.given_name, c.family_name) = lfh.child_name_key($1, $2)) AS listed`;

/** No RETURNING: the parent can read the child only once the request exists. $1 = new id, then the four details. */
export const CHILD_INSERT = `
  INSERT INTO lfh.client (id, given_name, family_name, preferred_name, date_of_birth, created_by_user_id)
  VALUES ($1::uuid, $2, $3, $4, $5::date, lfh.actor_id())`;

/** $1 = client, $2 = relationship. The daily limit and "only a child you added" are the database's (0020). */
export const REQUEST_INSERT = `
  INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
  VALUES (lfh.actor_guardian_id(), $1::uuid, $2::lfh.guardian_relationship, 'pending', lfh.actor_id())`;

/** Locks the own request before an edit. NULL = it waits; `answered` or `not_found` otherwise. $1 = client. */
export const LOCK_OWN_REQUEST = `SELECT lfh.lock_own_request($1::uuid)::text AS answer`;

/** The policy allows it only while the own request waits; a trigger gives the request a new version. */
export const CHILD_UPDATE = `
  UPDATE lfh.client SET given_name = $2, family_name = $3, preferred_name = $4, date_of_birth = $5::date
  WHERE id = $1::uuid AND lfh.is_own_pending_submission(id)`;

export const WITHDRAW = `SELECT lfh.withdraw_own_request($1::uuid)::text AS answer`;

// ---- office ----

/**
 * A request = a link the parent's own account asked for, for a child that account added (not one the clinic made for
 * the family); the same rule as lfh.lock_link_request().
 */
const REQUESTS = `
  FROM lfh.guardian_client_link l
  JOIN lfh.guardian g ON g.id = l.guardian_id AND g.user_id = l.requested_by_user_id
  JOIN lfh.app_user u ON u.id = g.user_id
  JOIN lfh.client c ON c.id = l.client_id AND c.created_by_user_id = l.requested_by_user_id
  WHERE lfh.is_office() AND l.identity_checked_at IS NULL`;

const REQUEST_COLUMNS = `
  l.id AS request_id, l.client_id, l.guardian_id, l.status::text AS status, l.request_version AS version,
  l.relationship::text AS relationship, l.created_at AS sent_at, l.created_at + lfh.link_request_kept() AS answer_by,
  l.closed_at, l.refuse_reason::text AS reason, g.full_name AS parent_name,
  c.given_name, c.family_name, c.preferred_name, c.date_of_birth::text AS date_of_birth`;

export const REQUEST_COUNT = `SELECT count(*)::int AS waiting ${REQUESTS} AND l.status = 'pending'`;

/** Oldest first: a waiting request is deleted after the time of lfh.link_request_kept() (§16.27). */
export const REQUESTS_WAITING = `
  SELECT ${REQUEST_COLUMNS}, EXISTS (SELECT 1 FROM lfh.possible_matches(l.client_id)) AS possible_match
  ${REQUESTS} AND l.status = 'pending'
  ORDER BY l.created_at, l.id
  LIMIT 200`;

/** How long a parent sees "Not approved": the clinic's setting (§3.23, §5.11), in whole days, rounded up (CL-08). */
export const REFUSED_SHOWN = `
  SELECT ceil(extract(epoch FROM s.link_refused_shown) / 86400)::int AS days FROM lfh.clinic_setting s`;

/** Newest answer first. Withdrawn requests and duplicates are not here: nothing to do, and not refused. */
export const REQUESTS_REFUSED = `
  SELECT ${REQUEST_COLUMNS}, false AS possible_match
  ${REQUESTS} AND l.status = 'refused'
  ORDER BY l.closed_at DESC, l.id
  LIMIT 200`;

/** $1 = request. */
export const REQUEST = `
  SELECT ${REQUEST_COLUMNS}, false AS possible_match, u.email, u.email_verified_at IS NOT NULL AS email_checked
  ${REQUESTS} AND l.id = $1::uuid`;

/**
 * Records the clinic holds, to compare with a request. $1 = the parent's guardian, $2 = the records. Only what the
 * comparison needs: no screening answers, notes or payments. "Done" = a confirmed or attended seat in a session
 * that is over.
 */
export const RECORDS = `
  SELECT c.id AS client_id, c.given_name, c.family_name, c.preferred_name, c.date_of_birth::text AS date_of_birth,
         coalesce((SELECT jsonb_agg(jsonb_build_object('guardianId', g.id, 'name', g.full_name, 'relationship', l.relationship)
                                    ORDER BY g.full_name, g.id)
                   FROM lfh.guardian_client_link l JOIN lfh.guardian g ON g.id = l.guardian_id
                   WHERE l.client_id = c.id AND l.status = 'confirmed'), '[]'::jsonb) AS parents,
         (SELECT count(*)::int FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
          WHERE p.client_id = c.id AND p.status IN ('confirmed', 'attended') AND a.status <> 'cancelled'
            AND upper(a.slot) <= now()) AS sessions_done,
         (SELECT min(lower(a.slot)) FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
          WHERE p.client_id = c.id AND p.status IN ('pending', 'confirmed') AND a.status NOT IN ('cancelled', 'completed')
            AND upper(a.slot) > now()) AS next_session,
         coalesce((SELECT jsonb_agg(jsonb_build_object('endedAt', l.revoked_at, 'reason', l.revoke_reason)
                                    ORDER BY l.revoked_at DESC)
                   FROM lfh.guardian_client_link l
                   WHERE l.client_id = c.id AND l.guardian_id = $1::uuid AND l.status = 'revoked'
                     AND l.confirmed_at IS NOT NULL), '[]'::jsonb) AS earlier_links,
         EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.client_id = c.id AND l.guardian_id = $1::uuid AND l.status = 'confirmed') AS already_linked
  FROM lfh.client c
  WHERE c.id = ANY ($2::uuid[]) AND lfh.clinic_holds_client(c.id)
  ORDER BY c.family_name, c.given_name, c.id`;

export const POSSIBLE_MATCHES = `SELECT m AS client_id FROM lfh.possible_matches($1::uuid) m`;

/** "Find the record": $1 = part of the child's name. Full name in either spelling of spaces and capitals, or nickname. */
export const FIND_RECORDS = `
  SELECT c.id AS client_id, c.given_name, c.family_name, c.preferred_name, c.date_of_birth::text AS date_of_birth
  FROM lfh.client c
  WHERE lfh.is_office()
    AND (position(lfh.child_name_key($1, '') IN lfh.child_name_key(c.given_name, c.family_name)) > 0
         OR position(lfh.child_name_key($1, '') IN lower(coalesce(c.preferred_name, ''))) > 0)
    AND lfh.clinic_holds_client(c.id)
  ORDER BY c.family_name, c.given_name, c.id
  LIMIT 20`;

/** $1 = request, $2 = version, $3 = the matching records the office said are another child. */
export const CONFIRM = `SELECT lfh.confirm_link_request($1::uuid, $2::int, $3::uuid[])::text AS answer`;

/** $1 = request, $2 = version, $3 = the clinic's record, $4 = the identity check is confirmed. */
export const LINK = `SELECT lfh.link_request_to_client($1::uuid, $2::int, $3::uuid, $4::boolean)::text AS answer`;

/** $1 = request, $2 = version, $3 = reason. */
export const REFUSE = `SELECT lfh.refuse_link_request($1::uuid, $2::int, $3::lfh.link_revoke_reason)::text AS answer`;

/** The logged read of a guardian's number (DM 4.7, F10). It writes its own access-log row. $1 = guardian. */
// With the day the parent last changed it themself (ADR 0055 Decision 5): office only, like the number.
export const GUARDIAN_PHONE = `SELECT c.mobile_phone, lfh.phone_changed_by_parent(c.guardian_id) AS phone_changed_at FROM lfh.guardian_contact(ARRAY[$1::uuid]) c`;
