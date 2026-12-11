-- migrate:up transaction:false
-- 0011 recovery codes notice, part 2 of 4: one notice per account per transaction (ADR 0045; SKILL.md §8.3,
-- §12.6; DM 1.12 step 2, 3.7 `notification_recovery_once`).
--
-- The key is (recipient_user_id, kind, channel, created_at) for rows of kind `recovery_codes_notice`.
-- created_at is the database's now(), the transaction's start time; no login has an INSERT or UPDATE grant on
-- it (DM 4.6, checked in db/tests/00b_grants.sql), so the key is "this replacement" and the writer can't choose it.
-- The writer inserts with ON CONFLICT DO NOTHING (DM 1.1 "New recovery codes"), so a repeat inside one
-- transaction keeps one row; two replacements in two transactions are two notices (each is its own event).
--
-- lfh.notification is a live table: CONCURRENTLY, so writes go on while the index is built (§12.6). It can't run
-- inside a transaction block, so this file runs without one and holds this one statement only (DM 1.12): a
-- multi-statement file would still run as one implicit transaction. The value `recovery_codes_notice` it names
-- was committed by 0010.
-- If the build fails part-way, PostgreSQL leaves an INVALID index of this name: drop it with
-- DROP INDEX CONCURRENTLY lfh.notification_recovery_once and run the migration again.
-- Expand-then-contract (§12.4): no row of this kind exists before part 4, so the index changes nothing for the
-- previous API release.

CREATE UNIQUE INDEX CONCURRENTLY notification_recovery_once
  ON lfh.notification (recipient_user_id, kind, channel, created_at)
  WHERE kind = 'recovery_codes_notice';

-- migrate:down transaction:false
-- Removes the index only (an index holds no history, §12.13). Run after 0012's down, so no API writes the kind.
DROP INDEX CONCURRENTLY lfh.notification_recovery_once;
