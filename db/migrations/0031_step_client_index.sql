-- migrate:up transaction:false
-- 0031 Clients and Session history, part 3 of 8: the index on client_step_done.client_id
-- (ADR 0053; SKILL.md §5.33, §12.6; DM 7).
--
-- The foreign key to client was served by the full index 0033 drops; step_live doesn't cover ended rows (§12.7).
-- CONCURRENTLY on a live table, alone in its file. If the build fails part-way it leaves an INVALID index of this name:
-- drop it with DROP INDEX CONCURRENTLY lfh.step_client and run the migration again.

CREATE INDEX CONCURRENTLY step_client ON lfh.client_step_done (client_id);

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13).
DROP INDEX CONCURRENTLY lfh.step_client;
