-- One-time setup: the one staff account's `therapist` record (SKILL.md §4.1, §4.23), on a real database.
-- Data only, no schema change, so it is not a migration (§12.3). Run by `lfh-db staff-therapist`
-- (infra/db/lfh-db.sh) as lfh_owner, as a named one-time setup step (§4.7, ADR 0033); infra/README.md section 9.
--
-- Input: two environment variables of the psql process, never written to a file or a command line:
--   STAFF_EMAIL          the email of an existing staff account
--   STAFF_DISPLAY_NAME   the name families see (§4.22); used only when the record is created
--
-- What it does, in one transaction:
--   1. Refuses, changing nothing, unless exactly one account has that email, it is active or still waiting
--      for its first password, and its role is admin (§4.23: the one staff account is an admin).
--   2. Makes sure that account has one lfh.therapist row. An existing row is left as it is.
--   3. Makes sure the therapist has one lfh.therapist_booking_type row for every active booking type that
--      seats one client and is not a class (§5.30: every session is one client; with one therapist, §4.23,
--      she delivers every service the site offers). An existing row is left as it is, also a switched-off one.
--   Weekly hours and the meeting link are not set: she sets them on the Availability screen.
-- Safe to run again: a second run adds nothing, unless a new booking type has appeared since.
-- The change log gets its rows from the tables' own triggers (§10.2), labelled by the login.
--
-- It prints one line with yes/no and counts only: no email, name or ID. The messages below hold none either,
-- and VERBOSITY terse keeps PostgreSQL from adding a row's values to an error.
\set VERBOSITY terse
\set email ''
\set display_name ''
\getenv email STAFF_EMAIL
\getenv display_name STAFF_DISPLAY_NAME

BEGIN;

-- The two values travel in a temporary table, so the block below needs no dynamic SQL and no setting (§4.13).
-- The table is made empty and filled by an INSERT, so the values are in no DDL statement.
-- The values are sent as bind parameters (\bind, psql 16 or later; the migrate image has psql 18), never as
-- literals in the statement: PostgreSQL writes the text of a statement that fails to the server log, and that
-- text must not hold a typed value (ADR 0033 Decision 2). `:name` without quotes hands \bind the value as it is.
CREATE TEMP TABLE staff_therapist_run (
  email             text NOT NULL,
  display_name      text NOT NULL,
  therapist_created boolean NOT NULL DEFAULT false,
  types_added       integer NOT NULL DEFAULT 0,
  types_total       integer NOT NULL DEFAULT 0
) ON COMMIT DROP;
INSERT INTO pg_temp.staff_therapist_run (email, display_name)
VALUES (lower(btrim($1)), btrim($2))
\bind :email :display_name \g

DO $$
DECLARE
  v_email   text;
  v_name    text;
  v_n       bigint;
  v_user    uuid;
  v_role    text;
  v_status  text;
  v_tid     uuid;
  v_created boolean := false;
  v_added   integer;
BEGIN
  SELECT r.email, r.display_name INTO STRICT v_email, v_name FROM pg_temp.staff_therapist_run r;
  IF v_email = '' THEN
    RAISE EXCEPTION 'staff-therapist: no email given; nothing changed';
  END IF;

  SELECT count(*) INTO v_n FROM lfh.app_user u WHERE u.email = v_email;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'staff-therapist: no account has that email; nothing changed';
  ELSIF v_n > 1 THEN
    RAISE EXCEPTION 'staff-therapist: more than one account has that email; nothing changed';
  END IF;
  -- The row lock makes a second run at the same moment wait for this one.
  SELECT u.id, u.role::text, u.status::text INTO STRICT v_user, v_role, v_status
  FROM lfh.app_user u WHERE u.email = v_email FOR UPDATE;
  IF v_status NOT IN ('active', 'pending_verification') THEN
    RAISE EXCEPTION 'staff-therapist: that account is disabled or erased; nothing changed';
  END IF;
  IF v_role = 'parent' THEN
    RAISE EXCEPTION 'staff-therapist: that account is a parent account, not staff; nothing changed';
  ELSIF v_role <> 'admin' THEN
    RAISE EXCEPTION 'staff-therapist: that account is not an admin account; nothing changed';   -- SKILL.md §4.23
  END IF;

  SELECT t.id INTO v_tid FROM lfh.therapist t WHERE t.user_id = v_user;
  IF v_tid IS NULL THEN
    IF length(v_name) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'staff-therapist: the display name must be 1 to 120 characters; nothing changed';
    END IF;
    INSERT INTO lfh.therapist (user_id, display_name) VALUES (v_user, v_name) RETURNING id INTO v_tid;
    v_created := true;
  END IF;

  INSERT INTO lfh.therapist_booking_type (therapist_id, booking_type_id)
  SELECT v_tid, b.id
  FROM lfh.booking_type b
  WHERE b.is_active AND NOT b.is_class AND b.max_clients = 1
  ON CONFLICT (therapist_id, booking_type_id) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;

  UPDATE pg_temp.staff_therapist_run
  SET therapist_created = v_created,
      types_added = v_added,
      types_total = (SELECT count(*) FROM lfh.therapist_booking_type x WHERE x.therapist_id = v_tid AND x.is_active);
END $$;

-- With ON_ERROR_STOP (how lfh-db runs this file) psql has already stopped at a refusal, and the open
-- transaction is rolled back when it disconnects. Without it, roll back here.
\if :ERROR
ROLLBACK;
\else
SELECT format('therapist record created: %s; services linked now: %s; services linked in total: %s',
              CASE WHEN r.therapist_created THEN 'yes' ELSE 'no (already there)' END, r.types_added, r.types_total)
FROM pg_temp.staff_therapist_run r;
COMMIT;
\endif
