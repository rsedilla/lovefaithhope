-- migrate:up transaction:false
-- 0030 Clients and Session history, part 2 of 8: one step in force per client and service, instead of one row ever
-- (ADR 0053; SKILL.md §5.33, §12.6; DM 7).
--
-- An ended step keeps its row, so the step can be done again: only a step in force is unique. Built before 0033 drops
-- the old full index, so there is no moment without the rule. No existing row can fail it: the old index is stricter.
-- CONCURRENTLY on a live table, alone in its file (as 0026). If the build fails part-way it leaves an INVALID index of
-- this name: drop it with DROP INDEX CONCURRENTLY lfh.step_live and run the migration again.

CREATE UNIQUE INDEX CONCURRENTLY step_live
  ON lfh.client_step_done (client_id, booking_type_id) WHERE ended_at IS NULL;

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13).
DROP INDEX CONCURRENTLY lfh.step_live;
