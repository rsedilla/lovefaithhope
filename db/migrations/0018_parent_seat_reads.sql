-- migrate:up
-- 0018 two read functions for the parent's own seat on the booking screens (build step (c) of ADR 0046; ADR 0047
-- Decisions 2, 5 and 6; SKILL.md §4.4, §4.16, §5.24-5.26, §8.2; permission cases 4, 12 and 15).
--
-- Why a migration: a parent reads only the payment rows they uploaded (payment_parent_select, F1) and nothing of
-- the outbox (no parent policy on lfh.notification). The parent screens still need three facts the parent may
-- know but can't read:
-- 1. how many screenshots the seat holds, whoever added them (ADR 0047 Decision 6: the count a parent sees
--    includes staff uploads, so it matches the limit the database enforces, §5.24);
-- 2. which screenshot on the seat is the newest, and whether staff or the family added it, so the screen shows
--    the right state when a portal upload follows a staff one or the other way round (ADR 0047 Decisions 2 and 5:
--    the reason of a rejected portal upload, no reason for a rejected staff upload);
-- 3. whether the email about the booking, the move or the cancellation was queued, so the screen says "We
--    emailed you" only when it is true (design/parent-booking/spec.md S3, S4, S6).
--
-- lfh.parent_seat_proofs(participant_id): one row (count, newest source, newest status) for the seat's own
-- parent, who must also have a confirmed link to the seat's child (can_see_client(), as 0017); an empty set for
-- everyone else (another family, a second guardian of the same child, a revoked or pending link, a therapist,
-- the office, no actor), so a probe can't tell another family's seat from one that doesn't exist (§4.16). Never
-- an image, method, reference number, uploader or reason: the reason of the parent's own upload is read from
-- their own row under row-level security, as before.
--
-- lfh.parent_notice_queued(participant_id, kind): true when the seat's own parent (same test) has an email
-- notice of that kind for that seat at the appointment's current revision that was not cancelled. Only the four
-- booking notice kinds a parent's own action queues; false for anything else. Never the payload, the address or
-- the time. The outbox rows are written by the database's triggers (§8.2); this only reads.
--
-- No table, column, policy or grant on a table changes. Locks: none (two CREATE FUNCTION). Expand-then-contract
-- (§12.4): the previous API release never calls them. Both are created, revoked from PUBLIC and granted to
-- lfh_app only, in this one transaction (§4.15, §4.16).
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION lfh.parent_seat_proofs(p_participant_id uuid)
RETURNS TABLE (proofs integer, latest_source lfh.payment_source, latest_status lfh.payment_status)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT (SELECT count(*) FROM lfh.payment q WHERE q.participant_id = s.id)::integer,
         l.source, l.status
  FROM lfh.appointment_participant s
  LEFT JOIN LATERAL (SELECT p.source, p.status FROM lfh.payment p
                     WHERE p.participant_id = s.id
                     ORDER BY p.created_at DESC, p.id DESC
                     LIMIT 1) l ON true
  WHERE s.id = p_participant_id
    AND lfh.actor_role() = 'parent'
    AND s.guardian_id = lfh.actor_guardian_id()
    AND lfh.can_see_client(s.client_id)
$$;
REVOKE ALL ON FUNCTION lfh.parent_seat_proofs(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.parent_seat_proofs(uuid) TO lfh_app;

CREATE FUNCTION lfh.parent_notice_queued(p_participant_id uuid, p_kind lfh.notification_kind) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() = 'parent'
                  AND p_kind IN ('booking_received', 'booking_confirmed', 'appointment_rescheduled', 'appointment_cancelled')
                  AND EXISTS (
    SELECT 1
    FROM lfh.appointment_participant s
    JOIN lfh.appointment a ON a.id = s.appointment_id
    JOIN lfh.notification n ON n.participant_id = s.id AND n.appointment_revision = a.revision
    WHERE s.id = p_participant_id
      AND s.guardian_id = lfh.actor_guardian_id()
      AND lfh.can_see_client(s.client_id)
      AND n.kind = p_kind AND n.channel = 'email' AND n.recipient_guardian_id = s.guardian_id
      AND n.status <> 'cancelled'), false)
$$;
REVOKE ALL ON FUNCTION lfh.parent_notice_queued(uuid, lfh.notification_kind) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.parent_notice_queued(uuid, lfh.notification_kind) TO lfh_app;


-- migrate:down
-- Drops the two read functions; no table, column, row or other grant is touched (SKILL.md §12.13). The previous
-- API release never calls them.
SET LOCAL lock_timeout = '5s';

DROP FUNCTION lfh.parent_notice_queued(uuid, lfh.notification_kind);
DROP FUNCTION lfh.parent_seat_proofs(uuid);
