-- migrate:up transaction:false
-- 0021 child link requests, part 3 of 4: one OPEN link per family and child (ADR 0051; SKILL.md §12.6; DM 7).
--
-- 0003's link_live_pair counts every row that isn't `revoked`. A refused, withdrawn or duplicate request (0020) would
-- then block a later link of the same parent to the same child. This index counts waiting and confirmed rows only;
-- 0022 drops the old one, so there is no moment without a rule.
--
-- CONCURRENTLY, so writes go on (§12.6); it can't run in a transaction, so this file holds this one statement (as 0011).
-- It can't find a duplicate: every row it counts is already unique under link_live_pair.
-- If the build fails part-way it leaves an INVALID index of this name: drop it with
-- DROP INDEX CONCURRENTLY lfh.link_open_pair and run the migration again.

CREATE UNIQUE INDEX CONCURRENTLY link_open_pair
  ON lfh.guardian_client_link (guardian_id, client_id)
  WHERE status IN ('pending', 'confirmed');

-- migrate:down transaction:false
-- Removes the index only (no history, §12.13). 0022's down has put link_live_pair back first.
DROP INDEX CONCURRENTLY lfh.link_open_pair;
