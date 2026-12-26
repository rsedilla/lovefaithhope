-- infra/backup/restore-cleanup.sql
-- What must not come back with an old copy of the database (ADR 0058 Decision 7; SKILL.md §15.9, §3.10, §8.8).
-- Reviewed like a migration, but not a dbmate file. Run only by infra/backup/lfh-backup.sh, as lfh_owner, inside
-- the same transaction as the restore itself, so nothing outside ever sees the state before it. Uses psql
-- variables (\gset); every object name is qualified because a dump empties search_path.
--
-- History stays (§12.13). lfh.user_session, lfh.auth_code and lfh.notification are operational tables (§10.13)
-- with no change-log trigger. lfh.link_invite has one: each invite voided here writes its own audit.change_log
-- row, with the code's hash redacted. lfh_owner is no human actor, so no audit row below has an actor_user_id
-- (the change log's actor_role is 'migration'). Prints only `lfh-restore: name=count` lines.

-- 1. Every session ends: one signed out or revoked after the backup would be live again. The delete cascades to
--    lfh.push_subscription, as every sign-out does (§8.22). One `session_revoked` event per account, like
--    lfh.kill_sessions_on_change() writes.
WITH ended AS (
  DELETE FROM lfh.user_session RETURNING user_id
), logged AS (
  INSERT INTO audit.auth_event (user_id, kind, request_id)
  SELECT DISTINCT user_id, 'session_revoked'::audit.auth_event_kind, 'restore' FROM ended
  RETURNING 1
)
SELECT (SELECT count(*) FROM ended) AS sessions_ended, (SELECT count(*) FROM logged) AS accounts_logged \gset

-- 2. Every unused emailed code is spent, the way the API spends one. Its row stays, so the hourly sending limit
--    (§3.18) still counts it; lfh.run_retention() removes it later.
WITH voided AS (
  UPDATE lfh.auth_code SET consumed_at = now() WHERE consumed_at IS NULL RETURNING 1
)
SELECT count(*) AS codes_voided FROM voided \gset

-- 3. Every open parent invite is voided, the way a newer invite voids an older one (lfh.create_invite()): one used
--    or voided after the backup would work again. A used or voided one is history and is not touched. The clinic
--    makes a new invite for a family that still needs one.
WITH voided AS (
  UPDATE lfh.link_invite SET voided_at = now() WHERE consumed_at IS NULL AND voided_at IS NULL RETURNING 1
)
SELECT count(*) AS invites_voided FROM voided \gset

-- 4. Unsent emails and pushes are cancelled: many were sent after the backup was made, and sending again would be a
--    second email (§15.9). Kept: a reminder whose time is still ahead, which cannot have been sent yet. The payload
--    (a plain code) is cleared, as for every ended row (§8.8). A `sending` row was being sent at that moment.
WITH cancelled AS (
  UPDATE lfh.notification
  SET status = 'cancelled', payload = NULL, locked_at = NULL
  WHERE status IN ('pending', 'sending')
    AND NOT (kind = 'reminder' AND status = 'pending' AND not_before > now())
  RETURNING 1
)
SELECT count(*) AS outbox_cancelled FROM cancelled \gset
SELECT count(*) AS reminders_kept FROM lfh.notification WHERE status = 'pending' \gset

\echo lfh-restore: sessions_ended=:sessions_ended
\echo lfh-restore: codes_voided=:codes_voided
\echo lfh-restore: invites_voided=:invites_voided
\echo lfh-restore: outbox_cancelled=:outbox_cancelled
\echo lfh-restore: reminders_kept=:reminders_kept
