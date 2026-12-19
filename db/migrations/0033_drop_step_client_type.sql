-- migrate:up transaction:false
-- 0033 Clients and Session history, part 5 of 8: drop the full unique index step_client_type
-- (ADR 0053; SKILL.md §5.33, §12.6; DM 7).
--
-- Replaced by step_live (0030) and step_client (0031). An index only: no row, column
-- or history goes. The previous API release never names it; the one writer, participant_status_sync(), uses
-- ON CONFLICT DO NOTHING with no target.
-- CONCURRENTLY, so writes go on; alone in its file. If it is stopped part-way the index is left INVALID: run it again.

DROP INDEX CONCURRENTLY IF EXISTS lfh.step_client_type;

-- migrate:down transaction:false
-- The rule under its old name, for steps in force only, so one rule always stands when 0030's down removes step_live (as
-- 0024's down does for links). Not the full index: a step that was ended and done again has two rows, history that must
-- stay (§12.13).
CREATE UNIQUE INDEX CONCURRENTLY step_client_type
  ON lfh.client_step_done (client_id, booking_type_id) WHERE ended_at IS NULL;
