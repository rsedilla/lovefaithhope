-- One-time setup: the first staff account on a real database (SKILL.md §4.23; ADR 0034).
-- Data only, no schema change, so it is not a migration (§12.3). Run by `lfh-db first-staff-account`
-- (infra/db/lfh-db.sh) as lfh_owner, as a named one-time setup step (§4.7, ADR 0033); infra/README.md section 10.
--
-- Input: environment variables of the psql process, never written to a file or a command line:
--   LFH_ENV              the environment the job runs in: `prod` or `staging` (compose passes it)
--   STAFF_EMAIL          the email the account holder will sign in with
--   STAFF_EMAIL_AGAIN    the same email, typed a second time (the step never prints it back)
--   STAFF_DISPLAY_NAME   her name on the account
--
-- What it does, in one transaction (ADR 0034 Decisions 1, 2 and 5):
--   1. Refuses, changing nothing, when: the environment is not `prod` or `staging`; the two emails differ;
--      the email or the name is empty or malformed.
--   2. If an unclaimed admin account (pending, no password) already has that email: says "already there" and
--      changes nothing. This is what a second run finds.
--   3. Refuses when the email is in use by any other account.
--   4. On `prod` only: refuses when any staff account exists (any role but parent), not counting erased ones
--      and disabled ones that never had a password.
--   5. Otherwise inserts ONE lfh.app_user row: role admin, status pending_verification, the email and the
--      name, no password. Nothing else: no code, no session, no therapist record (that is `staff-therapist`).
-- It sets no password and creates, shows and stores no code: the first password code is asked for through
-- "Forgot password" and made on the lfh_auth login (§3.15, §3.19, ADR 0035).
-- The change log gets its row from the table's own trigger (§10.2), labelled by the login.
--
-- It prints one line with yes/no only: no email, name or ID. The messages below hold none either, and
-- VERBOSITY terse keeps PostgreSQL from adding a row's values to an error.
\set VERBOSITY terse
\set lfh_env ''
\set email ''
\set email_again ''
\set display_name ''
\getenv lfh_env LFH_ENV
\getenv email STAFF_EMAIL
\getenv email_again STAFF_EMAIL_AGAIN
\getenv display_name STAFF_DISPLAY_NAME

BEGIN;

-- The values travel in a temporary table, so the block below needs no dynamic SQL and no setting (§4.13).
-- The table is made empty and filled by an INSERT, so the values are in no DDL statement.
-- The values are sent as bind parameters (\bind, psql 16 or later; the migrate image has psql 18), never as
-- literals in the statement: PostgreSQL writes the text of a statement that fails to the server log, and that
-- text must not hold a typed value (ADR 0033 Decision 2). `:name` without quotes hands \bind the value as it is.
CREATE TEMP TABLE first_staff_account_run (
  lfh_env      text NOT NULL,
  email        text NOT NULL,
  email_again  text NOT NULL,
  display_name text NOT NULL,
  created      boolean NOT NULL DEFAULT false
) ON COMMIT DROP;
INSERT INTO pg_temp.first_staff_account_run (lfh_env, email, email_again, display_name)
VALUES ($1, lower(btrim($2)), lower(btrim($3)), btrim($4))
\bind :lfh_env :email :email_again :display_name \g

-- One run at a time: a second run started at the same moment waits here and then sees the first one's account.
-- No account can be added or changed by anyone else between the checks below and the insert. Reads go on;
-- other writes to lfh.app_user (a sign-in, a sign-up) wait for the moment this step takes.
LOCK TABLE lfh.app_user IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  v_env    text;
  v_email  text;
  v_again  text;
  v_name   text;
  v_role   text;
  v_status text;
  v_has_pw boolean;
BEGIN
  SELECT r.lfh_env, r.email, r.email_again, r.display_name INTO STRICT v_env, v_email, v_again, v_name
  FROM pg_temp.first_staff_account_run r;

  IF v_env NOT IN ('prod', 'staging') THEN
    RAISE EXCEPTION 'first-staff-account: LFH_ENV is not prod or staging; nothing changed';   -- ADR 0034 Decision 5
  END IF;
  IF v_email = '' THEN
    RAISE EXCEPTION 'first-staff-account: no email given; nothing changed';
  END IF;
  IF v_email <> v_again THEN
    RAISE EXCEPTION 'first-staff-account: the two emails are not the same; nothing changed';
  END IF;
  IF position('@' in v_email) <= 1 OR v_email ~ '[[:space:][:cntrl:]]' OR v_email !~ '@[^@]+$' THEN
    RAISE EXCEPTION 'first-staff-account: that does not look like an email address; nothing changed';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'first-staff-account: the display name must be 1 to 120 characters; nothing changed';
  END IF;

  SELECT u.role::text, u.status::text, u.password_hash IS NOT NULL INTO v_role, v_status, v_has_pw
  FROM lfh.app_user u WHERE u.email = v_email;
  IF FOUND THEN
    IF v_role = 'admin' AND v_status = 'pending_verification' AND NOT v_has_pw THEN
      RETURN;                                           -- already there (a second run): nothing to do
    END IF;
    RAISE EXCEPTION 'first-staff-account: that email is already in use by another account; nothing changed';
  END IF;

  -- Production has one staff account (§4.23). A second one is never made here, whatever its email.
  IF v_env = 'prod' AND EXISTS (
       SELECT 1 FROM lfh.app_user u
       WHERE u.role <> 'parent'
         AND u.status <> 'erased'
         AND NOT (u.status = 'disabled' AND u.password_hash IS NULL)) THEN
    RAISE EXCEPTION 'first-staff-account: a staff account already exists; nothing changed';
  END IF;

  INSERT INTO lfh.app_user (email, role, status, display_name)
  VALUES (v_email, 'admin', 'pending_verification', v_name);
  UPDATE pg_temp.first_staff_account_run SET created = true;
END $$;

-- With ON_ERROR_STOP (how lfh-db runs this file) psql has already stopped at a refusal, and the open
-- transaction is rolled back when it disconnects. Without it, roll back here.
\if :ERROR
ROLLBACK;
\else
SELECT format('first staff account created: %s', CASE WHEN r.created THEN 'yes' ELSE 'no (already there)' END)
FROM pg_temp.first_staff_account_run r;
COMMIT;
\endif
