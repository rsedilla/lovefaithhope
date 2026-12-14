-- migrate:up
-- 0017 the parent's seat functions check the parent's own link to the child (SKILL.md §4.4, §4.5, §5.24-5.26;
-- ADR 0047 Decision 2; permission cases 4 and 15; Architecture Guardian run 1 on 0016, finding L2).
--
-- lfh.staff_proof_status() (0016) and lfh.seat_amount_due() (0007) answered a parent when the seat's guardian
-- was the caller's guardian record. That is the seat's history, not the parent's access today: a parent whose
-- link to the child was revoked, or never confirmed, would still have learned the payment status or the amount
-- due on a seat in that child's name. Both now also need lfh.can_see_client(), the confirmed-link check every
-- other parent read uses (0007), so the database checks the link itself and does not rely on the API.
--
-- Only the two function bodies change (CREATE OR REPLACE, same arguments, result, volatility, SECURITY DEFINER
-- and search_path), so their grants stay as 0007 and 0016 set them. The office branch of seat_amount_due() is
-- unchanged. Locks: none on any table; nothing is scanned or rewritten. Expand-then-contract (§12.4): the
-- previous API release calls both functions the same way and gets NULL in exactly the cases it already treats
-- as "nothing to show".
-- Applied as its own migration rather than by editing 0016: SKILL.md §12 has no rule for changing a migration
-- that has already run on a database, and 0016 has run on every developer and test database built from this
-- branch, where dbmate would not run an edited 0016 again.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION lfh.staff_proof_status(p_participant_id uuid) RETURNS lfh.payment_status
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT p.status
  FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  WHERE p.participant_id = p_participant_id
    AND p.source = 'staff'
    AND lfh.actor_role() = 'parent'
    AND s.guardian_id = lfh.actor_guardian_id()
    AND lfh.can_see_client(s.client_id)
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION lfh.seat_amount_due(p_participant_id uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT f.amount_php
  FROM lfh.appointment_participant s
  JOIN lfh.appointment a ON a.id = s.appointment_id
  JOIN lfh.fee f ON f.booking_type_id = a.booking_type_id AND f.is_active
  WHERE s.id = p_participant_id AND s.payment_required
    AND (lfh.is_office()
         OR (lfh.actor_role() = 'parent' AND s.guardian_id = lfh.actor_guardian_id()
             AND lfh.can_see_client(s.client_id)))
  ORDER BY f.sort_order, f.id
  LIMIT 1
$$;


-- migrate:down
-- Puts back the 0016 body of staff_proof_status() and the 0007 body of seat_amount_due() (the parent branch
-- without the link check). No table, column or row is touched (SKILL.md §12.13).
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION lfh.staff_proof_status(p_participant_id uuid) RETURNS lfh.payment_status
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT p.status
  FROM lfh.payment p
  JOIN lfh.appointment_participant s ON s.id = p.participant_id
  WHERE p.participant_id = p_participant_id
    AND p.source = 'staff'
    AND lfh.actor_role() = 'parent'
    AND s.guardian_id = lfh.actor_guardian_id()
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION lfh.seat_amount_due(p_participant_id uuid) RETURNS numeric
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
