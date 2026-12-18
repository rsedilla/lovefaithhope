-- migrate:up transaction:false
-- 0021 child link requests, part 3 of 6: the index on guardian_client_link.closed_by_user_id, the foreign key 0020
-- added (ADR 0051; SKILL.md §12.6; DM 7).
--
-- guardian_client_link is a live table: CONCURRENTLY, so writes go on while the index is built (§12.6). It can't run
-- in a transaction, so this file holds this one statement (as 0011 and 0023). Partial: only closed requests have the
-- column set. If the build fails part-way it leaves an INVALID index of this name: drop it with
-- DROP INDEX CONCURRENTLY lfh.link_closed_by and run the migration again.

CREATE INDEX CONCURRENTLY link_closed_by
  ON lfh.guardian_client_link (closed_by_user_id) WHERE closed_by_user_id IS NOT NULL;

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13).
DROP INDEX CONCURRENTLY lfh.link_closed_by;
