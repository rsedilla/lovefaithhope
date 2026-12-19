-- migrate:up transaction:false
-- 0032 Clients and Session history, part 4 of 8: the index on client_step_done.participant_id, no longer unique
-- (ADR 0053; SKILL.md §5.33, §12.6; DM 7).
--
-- The same session can complete a step twice: attended, corrected, attended again. Two rows in force for one seat are
-- still impossible: a seat has one client and one service, and step_live (0030) allows one.
-- CONCURRENTLY on a live table, alone in its file. If the build fails part-way it leaves an INVALID index of this name:
-- drop it with DROP INDEX CONCURRENTLY lfh.step_participant and run the migration again.

CREATE INDEX CONCURRENTLY step_participant
  ON lfh.client_step_done (participant_id) WHERE participant_id IS NOT NULL;

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13).
DROP INDEX CONCURRENTLY lfh.step_participant;
