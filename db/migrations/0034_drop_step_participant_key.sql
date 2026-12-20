-- migrate:up transaction:false
-- 0034 Clients and Session history, part 6 of 8: drop the full unique index step_participant_key
-- (ADR 0053; SKILL.md §5.33, §12.6; DM 7).
--
-- Replaced by step_participant (0032). An index only: no row, column or
-- history goes. The previous API release never names it; the one writer, participant_status_sync(), uses
-- ON CONFLICT DO NOTHING with no target.
-- CONCURRENTLY, so writes go on; alone in its file. If it is stopped part-way the index is left INVALID: run it again.

DROP INDEX CONCURRENTLY IF EXISTS lfh.step_participant_key;

-- migrate:down transaction:false
-- Under its old name, for steps in force only: a seat whose step was ended and done again has two rows, history that must
-- stay (§12.13).
CREATE UNIQUE INDEX CONCURRENTLY step_participant_key
  ON lfh.client_step_done (participant_id) WHERE ended_at IS NULL;
