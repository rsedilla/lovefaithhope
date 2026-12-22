-- migrate:up transaction:false
-- 0039 account details and link fixes, part 2 of 4: one details notice per account per transaction (ADR 0055
-- Decision 4; SKILL.md §8.3, §12.6, §15.9; DM 3.7 `notification_details_once`).
--
-- The key is (recipient_user_id, kind, channel, created_at) for rows of kind `details_changed_notice`, as 0011's
-- `notification_recovery_once`. created_at is the database's now(), the transaction's start; no login may set it
-- (DM 4.6), so the key is "this change" and the writer can't choose it. 0040's trigger inserts with ON CONFLICT DO
-- NOTHING; a retried request with the same Idempotency-Key changes nothing and queues nothing (§11.5), and two changes
-- in two requests are two notices (each tells of its own change).
--
-- lfh.notification is a live table: CONCURRENTLY, so writes go on while the index is built (§12.6). It can't run in a
-- transaction block, so this file holds this one statement only. The value it names was committed by 0038.
-- If the build fails part-way, PostgreSQL leaves an INVALID index of this name: drop it with
-- DROP INDEX CONCURRENTLY lfh.notification_details_once and run the migration again.
-- Expand-then-contract (§12.4): no row of this kind exists before ADR 0055's release.

CREATE UNIQUE INDEX CONCURRENTLY notification_details_once
  ON lfh.notification (recipient_user_id, kind, channel, created_at)
  WHERE kind = 'details_changed_notice';

-- migrate:down transaction:false
-- Removes the index only (an index holds no history, §12.13). Run after 0040's down, so nothing writes the kind.
DROP INDEX CONCURRENTLY lfh.notification_details_once;
