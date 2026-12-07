-- Test helpers. Loaded by run.sh as postgres into the base test database only (never a migration, never
-- production). Assertions print "ok - <label>" or "not ok - <label>" as NOTICEs; run.sh counts them.
-- A failing assertion does not stop the file, so every case in it is reported.

CREATE SCHEMA test;
GRANT USAGE ON SCHEMA test TO PUBLIC;

-- ---- assertions (SECURITY INVOKER: the statement under test runs as the current login) ----------------
CREATE FUNCTION test.ok(p_cond boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(p_cond, false) THEN
    RAISE NOTICE 'ok - %', p_label;
  ELSE
    RAISE NOTICE 'not ok - %', p_label;
  END IF;
END $$;

CREATE FUNCTION test.is(p_got anyelement, p_want anyelement, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS NOT DISTINCT FROM p_want THEN
    RAISE NOTICE 'ok - %', p_label;
  ELSE
    RAISE NOTICE 'not ok - % (got %, want %)', p_label, p_got, p_want;
  END IF;
END $$;

-- The statement must fail with one of the SQLSTATEs in p_states ('42501' or '23514|42501'). Its effects are
-- rolled back with the sub-transaction either way.
CREATE FUNCTION test.throws(p_sql text, p_states text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_msg   text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_state = ANY (string_to_array(p_states, '|')) THEN
      RAISE NOTICE 'ok - % (%)', p_label, v_state;
    ELSE
      RAISE NOTICE 'not ok - % (want %, got %: %)', p_label, p_states, v_state, v_msg;
    END IF;
    RETURN;
  END;
  RAISE NOTICE 'not ok - % (want %, but it succeeded)', p_label, p_states;
END $$;

-- Several statements in one sub-transaction; the last may be 'SET CONSTRAINTS ALL IMMEDIATE' to fire deferred
-- checks (LF024, LF033) as they would fire at commit. Must fail with one of p_states; effects rolled back.
CREATE FUNCTION test.throws_seq(p_sqls text[], p_states text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_sql   text;
  v_state text;
  v_msg   text;
BEGIN
  BEGIN
    FOREACH v_sql IN ARRAY p_sqls LOOP
      EXECUTE v_sql;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_state = ANY (string_to_array(p_states, '|')) THEN
      RAISE NOTICE 'ok - % (%)', p_label, v_state;
    ELSE
      RAISE NOTICE 'not ok - % (want %, got %: %)', p_label, p_states, v_state, v_msg;
    END IF;
    RETURN;
  END;
  RAISE NOTICE 'not ok - % (want %, but it succeeded)', p_label, p_states;
END $$;

-- The statement must succeed. Its effects stay.
CREATE FUNCTION test.lives(p_sql text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_msg   text;
BEGIN
  EXECUTE p_sql;
  RAISE NOTICE 'ok - %', p_label;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  RAISE NOTICE 'not ok - % (%: %)', p_label, v_state, v_msg;
END $$;

CREATE FUNCTION test.lives_seq(p_sqls text[], p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_sql   text;
  v_state text;
  v_msg   text;
BEGIN
  FOREACH v_sql IN ARRAY p_sqls LOOP
    EXECUTE v_sql;
  END LOOP;
  RAISE NOTICE 'ok - %', p_label;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  RAISE NOTICE 'not ok - % (%: %)', p_label, v_state, v_msg;
END $$;

-- Rows a query returns for the current login (RLS applies).
CREATE FUNCTION test.rows(p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || p_sql || ') AS q' INTO v;
  RETURN v;
END $$;

-- Rows an INSERT / UPDATE / DELETE touched for the current login (0 when RLS hides the row). Effects stay.
CREATE FUNCTION test.affected(p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;

-- For concurrency workers: run a statement, return 'ok' or '<sqlstate>:<constraint>'.
CREATE FUNCTION test.try_sql(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_con   text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_con = CONSTRAINT_NAME;
  RETURN v_state || ':' || coalesce(nullif(v_con, ''), '-');
END $$;

-- Several statements as one unit (concurrency workers): 'ok', or the first failure as '<sqlstate>:<constraint>'.
-- A failure rolls back every statement of the list (one subtransaction).
CREATE FUNCTION test.try_seq(p_sqls text[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_sql   text;
  v_state text;
  v_con   text;
BEGIN
  FOREACH v_sql IN ARRAY p_sqls LOOP
    EXECUTE v_sql;
  END LOOP;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_con = CONSTRAINT_NAME;
  RETURN v_state || ':' || coalesce(nullif(v_con, ''), '-');
END $$;

-- ---- actors and lookups (SECURITY DEFINER, owned by postgres: they read past RLS, tests only) ---------
CREATE FUNCTION test.actor(p_email text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_id   uuid;
  v_role text;
BEGIN
  SELECT u.id, u.role::text INTO v_id, v_role FROM lfh.app_user u WHERE u.email = p_email;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'test.actor: no user %', p_email;
  END IF;
  PERFORM set_config('app.user_id', v_id::text, false);
  PERFORM set_config('app.role', v_role, false);
  PERFORM set_config('app.request_id', gen_random_uuid()::text, false);
END $$;

CREATE FUNCTION test.no_actor() RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.user_id', '', false), set_config('app.role', '', false),
         set_config('app.request_id', '', false);
$$;

CREATE FUNCTION test.uid(p_email text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT id FROM lfh.app_user WHERE email = p_email
$$;
CREATE FUNCTION test.gid(p_email text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT g.id FROM lfh.guardian g JOIN lfh.app_user u ON u.id = g.user_id WHERE u.email = p_email
$$;
CREATE FUNCTION test.tid(p_email text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT t.id FROM lfh.therapist t JOIN lfh.app_user u ON u.id = t.user_id WHERE u.email = p_email
$$;
CREATE FUNCTION test.cid(p_family_name text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT id FROM lfh.client WHERE family_name = p_family_name
$$;
CREATE FUNCTION test.btid(p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT id FROM lfh.booking_type WHERE code = p_code
$$;
CREATE FUNCTION test.room(p_name text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT id FROM lfh.room WHERE name = p_name
$$;
CREATE FUNCTION test.consent(p_family_name text, p_code text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.id FROM lfh.telepractice_consent c
  WHERE c.client_id = test.cid(p_family_name) AND c.booking_type_id = test.btid(p_code) AND c.withdrawn_at IS NULL
$$;
-- The seeded shared Dyad (Therapist 1, A1 and B1).
CREATE FUNCTION test.dyad() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT a.id FROM lfh.appointment a WHERE a.booking_type_id = test.btid('social_dyad') ORDER BY a.created_at LIMIT 1
$$;
CREATE FUNCTION test.seat(p_appointment_id uuid, p_family_name text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT p.id FROM lfh.appointment_participant p
  WHERE p.appointment_id = p_appointment_id AND p.client_id = test.cid(p_family_name)
  ORDER BY p.created_at DESC LIMIT 1
$$;
-- A synthetic 1x1 PNG (generated bytes, never a real receipt).
CREATE FUNCTION test.png() RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
  SELECT '\x89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082'::bytea
$$;
-- A Monday at hh:00 Manila, n weeks ahead (inside every seeded therapist's hours).
-- Day-independence: lower(slot) - now() lies in (7*(n-1) days + hh, 7*n days + hh]. With the seeded parent
-- booking window [now + 24 h, now + 28 days] (LF005), only n = 2 and n = 3 are inside it on every weekday and
-- at every time (hh 0-23). n = 1 can be under 24 h late on Sunday; n = 4 is over 28 days on Monday before hh.
-- So a parent-actor write that must pass the window uses n = 2 or 3; staff writes (no window) may use any n.
CREATE FUNCTION test.slot(p_weeks integer, p_hour integer, p_minutes integer DEFAULT 60) RETURNS tstzrange
LANGUAGE sql STABLE AS $$
  SELECT tstzrange(s, s + make_interval(mins => p_minutes))
  FROM (SELECT ((date_trunc('week', now() AT TIME ZONE 'Asia/Manila') + make_interval(weeks => p_weeks, hours => p_hour))
                AT TIME ZONE 'Asia/Manila') AS s) x
$$;
-- A 32-byte session hash for tests.
CREATE FUNCTION test.h(p_text text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$
  SELECT sha256(convert_to(p_text, 'UTF8'))
$$;
