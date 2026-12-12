-- migrate:up
-- 0015 a change of therapist deletes the appointment's override link (SKILL.md §7.12 as amended by ADR 0046
-- amendment 2, 2026-12-12; §7.6; DM 1.8; permission case 3).
--
-- An override link (lfh.meeting_link row with appointment_id set) is the Zoom meeting of the therapist who set
-- it. When the appointment is given to another therapist, that meeting is not theirs, so the override is deleted
-- and the family gets the new therapist's default link (join_link() and meeting_link_for_notification() both
-- read "override, else the therapist's default"). This is the same rule as the switch to face-to-face, which
-- 0005's lfh.appointment_sync() already applies.
--
-- Built as its own small trigger, not by replacing appointment_sync(): that function also holds the client-key
-- lock order and the consent re-check (DM 3.1), and a second copy of it here would be the larger risk. The new
-- trigger fires only when therapist_id really changes (WHEN clause), AFTER the row is written, in the same
-- transaction, so the delete and the change of therapist commit or roll back together.
-- SECURITY DEFINER, as appointment_sync(): the office changes the therapist, and the old therapist's override
-- row must go whoever makes the change. The change log records the delete (host + fingerprint only, 1.11).
--
-- Locks: CREATE FUNCTION and CREATE TRIGGER take a SHARE ROW EXCLUSIVE lock on lfh.appointment for an instant;
-- nothing is scanned or rewritten. Expand-then-contract (§12.4): the previous API release never changes an
-- appointment's therapist, so the trigger changes nothing it relies on. No existing row is touched: an override
-- left from an earlier change of therapist (none in production; Launch 2 is not open) stays as it is.

SET LOCAL lock_timeout = '5s';

CREATE FUNCTION lfh.appointment_therapist_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  DELETE FROM lfh.meeting_link WHERE appointment_id = NEW.id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_therapist_link() FROM PUBLIC;

CREATE TRIGGER appointment_therapist_link AFTER UPDATE OF therapist_id ON lfh.appointment
  FOR EACH ROW WHEN (NEW.therapist_id IS DISTINCT FROM OLD.therapist_id)
  EXECUTE FUNCTION lfh.appointment_therapist_link();

-- migrate:down
-- Drops only the trigger and its function. No table, column or row (SKILL.md §12.13, ADR 0015 Decision 1):
-- override rows the trigger deleted stay deleted, and their deletes stay in the change log.
SET LOCAL lock_timeout = '5s';

DROP TRIGGER appointment_therapist_link ON lfh.appointment;
DROP FUNCTION lfh.appointment_therapist_link();
