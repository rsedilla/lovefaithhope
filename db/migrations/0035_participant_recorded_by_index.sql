-- migrate:up transaction:false
-- 0035 Clients and Session history, part 7 of 8: the index on appointment_participant.recorded_by_user_id
-- (ADR 0053; SKILL.md §5.33, §12.6; DM 7).
--
-- The foreign key 0029 added (§12.7). Partial: only recorded seats have the column set.
-- CONCURRENTLY on a live table, alone in its file. If the build fails part-way it leaves an INVALID index of this name:
-- drop it with DROP INDEX CONCURRENTLY lfh.participant_recorded_by and run the migration again.

CREATE INDEX CONCURRENTLY participant_recorded_by
  ON lfh.appointment_participant (recorded_by_user_id) WHERE recorded_by_user_id IS NOT NULL;

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13).
DROP INDEX CONCURRENTLY lfh.participant_recorded_by;
