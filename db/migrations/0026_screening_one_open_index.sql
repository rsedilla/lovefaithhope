-- migrate:up transaction:false
-- 0026 AAC screening requests, part 2 of 4: one open request per child, in the database (ADR 0052 O7; SKILL.md §5.32,
-- §12.6; DM 1.7).
--
-- "Open" = sent, contacted or booked. 0025's insert rule answers first with the same error (23505 on this name); this
-- index is the race-proof backstop when two requests for the same child are sent at the same moment.
-- aac_screening_request is a live table: CONCURRENTLY, so writes go on while the index is built (§12.6). It can't run
-- in a transaction, so this file holds this one statement (as 0021). No row can fail it: no route wrote requests
-- before this release. If the build fails part-way it leaves an INVALID index of this name: drop it with
-- DROP INDEX CONCURRENTLY lfh.screening_one_open and run the migration again.

CREATE UNIQUE INDEX CONCURRENTLY screening_one_open
  ON lfh.aac_screening_request (client_id) WHERE status IN ('submitted', 'under_review', 'scheduled');

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13). 0025's insert rule still refuses a second open
-- request one at a time; only the race backstop goes.
DROP INDEX CONCURRENTLY lfh.screening_one_open;
