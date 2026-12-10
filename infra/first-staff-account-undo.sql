-- One-time setup, the undo of `first-staff-account` for a wrong address (SKILL.md §4.23; ADR 0034 Decision 5).
-- Data only (§12.3). Run by `lfh-db first-staff-account-undo` (infra/db/lfh-db.sh) as lfh_owner, as a named
-- one-time setup step of its own (§4.7, ADR 0033); infra/README.md section 10.
--
-- Input: environment variables of the psql process:
--   LFH_ENV                    `prod` or `staging` (compose passes it)
--   FIRST_STAFF_UNDO_CONFIRM   the typed confirmation: the word  disable
-- It asks for no email and takes no other value.
--
-- What it does, in one transaction: sets status `disabled` on every staff account that is still unclaimed
-- (any role but parent, `pending_verification`, no password), so nobody can claim it: the sign-in login can
-- only move an account from pending to active (DM 4.6, trigger app_user_guard), and no first-password code can
-- be made for a disabled account (migration 0009). The row is kept (§12.13); nothing is deleted. A claimed account, a parent account and an
-- account that is already disabled or erased are never touched. A corrected run of `first-staff-account`
-- can follow.
-- Safe to run again: a second run finds nothing to disable.
-- The change log gets its rows from the table's own trigger (§10.2), labelled by the login.
--
-- It prints one line with a count only: no email, name or ID. VERBOSITY terse keeps PostgreSQL from adding a
-- row's values to an error.
\set VERBOSITY terse
\set lfh_env ''
\set confirm ''
\getenv lfh_env LFH_ENV
\getenv confirm FIRST_STAFF_UNDO_CONFIRM

BEGIN;

CREATE TEMP TABLE first_staff_account_undo_run (
  lfh_env  text NOT NULL,
  confirm  text NOT NULL,
  disabled integer NOT NULL DEFAULT 0
) ON COMMIT DROP;
-- Bind parameters, as in first-staff-account.sql: whatever was typed at the question is in no statement text,
-- so a failing statement cannot put it in the server log (ADR 0033 Decision 2).
INSERT INTO pg_temp.first_staff_account_undo_run (lfh_env, confirm) VALUES ($1, $2)
\bind :lfh_env :confirm \g

-- The same lock as the create step, so the two never run across each other.
LOCK TABLE lfh.app_user IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  v_env     text;
  v_confirm text;
  v_n       integer;
BEGIN
  SELECT r.lfh_env, r.confirm INTO STRICT v_env, v_confirm FROM pg_temp.first_staff_account_undo_run r;
  IF v_env NOT IN ('prod', 'staging') THEN
    RAISE EXCEPTION 'first-staff-account-undo: LFH_ENV is not prod or staging; nothing changed';
  END IF;
  IF v_confirm <> 'disable' THEN
    RAISE EXCEPTION 'first-staff-account-undo: not confirmed; nothing changed';
  END IF;

  UPDATE lfh.app_user u SET status = 'disabled'
  WHERE u.role <> 'parent' AND u.status = 'pending_verification' AND u.password_hash IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE pg_temp.first_staff_account_undo_run SET disabled = v_n;
END $$;

\if :ERROR
ROLLBACK;
\else
SELECT format('unclaimed staff accounts disabled: %s', r.disabled) FROM pg_temp.first_staff_account_undo_run r;
COMMIT;
\endif
