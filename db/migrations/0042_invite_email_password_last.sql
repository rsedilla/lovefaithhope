-- migrate:up
-- 0042 an invite code needs an email on record, and a parent's first password comes with the emailed code (ADR 0071,
-- ADR 0072; SKILL.md §3.20, §3.21; DM 1.1, 1.2, 4.5-4.7). Nobody can prepare an account for an email they can't open.
--
--   1. create_invite(), check_invite() and consume_invite() refuse a contact with no email on record.
--   2. Changing a contact's email voids that contact's live code.
--   3. finish_parent_sign_up(): the one way a parent account becomes active. Password, name, email_verified_at and
--      status are saved by one UPDATE, with the live emailed code. app_user_guard() refuses every other way to
--      lfh_auth, so a password saved before the email was confirmed never becomes the account's password.
--   4. auth_code: a verify_email code only for a parent account that waits (§4.23: never for a staff account).
--
-- No table, column, index or row changes. Locks: short ones on lfh.guardian and lfh.auth_code (small tables), at most
-- 5 s of waiting; nothing is scanned or rewritten.
--
-- The earlier API release on this schema (§12.4): signing in, resets, invites and a new sign-up work as before; a contact
-- with no email gets its `invite_not_possible` answer. One thing stops on purpose: its "confirm my email" step, which
-- makes an account active with the password typed earlier, is exactly what ADR 0072 Decision 6 tells the database to
-- refuse (LF018). Nothing is used up then, and that person finishes as soon as the new release runs. lfh_auth keeps its
-- INSERT grant on password_hash only for that release's sign-up; a later migration may take it away.

SET LOCAL lock_timeout = '5s';

-- =========================================================================================================
-- 1. An email on record first (ADR 0071 Decisions 1, 2)
-- =========================================================================================================
-- 0007's create_invite(), with the email. The contact's row is locked first, so its email can't change unseen between this
-- check and the new code (part 2 voids the codes it can see). NULL: not made, as before.
CREATE OR REPLACE FUNCTION lfh.create_invite(p_guardian_id uuid, p_code_hmac bytea, p_expires_at timestamptz) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT lfh.is_office()
     OR p_expires_at IS NULL OR p_expires_at > now() + interval '72 hours' OR p_expires_at <= now() THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM lfh.guardian g
  WHERE g.id = p_guardian_id AND g.user_id IS NULL AND g.anonymised_at IS NULL
    AND g.contact_email IS NOT NULL                                                        -- 0042
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE lfh.link_invite SET voided_at = now()
  WHERE guardian_id = p_guardian_id AND consumed_at IS NULL AND voided_at IS NULL;
  INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id)
  VALUES (p_guardian_id, p_code_hmac, p_expires_at, lfh.actor_id())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION lfh.create_invite(uuid, bytea, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.create_invite(uuid, bytea, timestamptz) TO lfh_app;

-- 0008's check_invite(), without "or no recorded email". Still by the typed code first, never by the typed email, so the
-- answer can't show whether an email belongs to an invited family (§3.15). lfh_auth only; it changes nothing.
CREATE OR REPLACE FUNCTION lfh.check_invite(p_code_hmac bytea, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(
    session_user = 'lfh_auth'
    AND octet_length(p_code_hmac) = 32
    AND p_email = lower(p_email)
    AND EXISTS (SELECT 1
                FROM lfh.link_invite i JOIN lfh.guardian g ON g.id = i.guardian_id
                WHERE i.code_hash = p_code_hmac
                  AND i.consumed_at IS NULL AND i.voided_at IS NULL AND i.expires_at > now() AND i.failed_attempts < 5
                  AND g.user_id IS NULL
                  AND g.contact_email = p_email),                                          -- 0042
    false)
$$;
REVOKE ALL ON FUNCTION lfh.check_invite(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.check_invite(bytea, text) TO lfh_auth;

-- 0007's consume_invite(). Changed (0042): step 4 takes only a contact whose recorded email is this verified email, and
-- locks the contact before the code, the order create_invite() and an email change use (no deadlock); step 6 marks the
-- code used before the contact's email is cleared, so part 2 finds no live code to void.
-- Always commits (no raise) so failed attempts are counted and logged; returns nothing about the child.
CREATE OR REPLACE FUNCTION lfh.consume_invite(p_code_hmac bytea) RETURNS lfh.invite_result
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_user   lfh.app_user;
  v_inv    lfh.link_invite;
  v_found  lfh.link_invite;
  v_rid    text := nullif(current_setting('app.request_id', true), '');
BEGIN
  IF lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    RETURN 'invalid';
  END IF;
  -- 1. Two invites redeemed at once by one account run one after the other.
  SELECT * INTO v_user FROM lfh.app_user WHERE id = lfh.actor_id() FOR UPDATE;
  -- 2. Per-account limit: 5 failures in 24 h.
  IF (SELECT count(*) FROM audit.auth_event e
      WHERE e.user_id = v_user.id AND e.kind = 'invite_failed'
        AND e.occurred_at > now() - interval '24 hours') >= 5 THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (v_user.id, 'invite_failed', v_user.id, v_rid);
    RETURN 'locked';
  END IF;
  -- 3. Already has a guardian row (with or without links): staff merge path (F7). Before any code compare.
  IF EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.user_id = v_user.id) THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (v_user.id, 'invite_needs_staff', v_user.id, v_rid);
    RETURN 'needs_staff';
  END IF;
  -- 4. Candidate: the newest live invite of a contact whose contact_email is this verified email (S7).
  SELECT i.* INTO v_found FROM lfh.link_invite i JOIN lfh.guardian g ON g.id = i.guardian_id
  WHERE i.consumed_at IS NULL AND i.voided_at IS NULL AND i.expires_at > now()
    AND v_user.email_verified_at IS NOT NULL AND g.contact_email = v_user.email
  ORDER BY i.created_at DESC LIMIT 1;
  IF FOUND THEN
    PERFORM 1 FROM lfh.guardian g WHERE g.id = v_found.guardian_id FOR UPDATE;
    -- Read again under the lock: the email or the code may have changed meanwhile.
    SELECT i.* INTO v_inv FROM lfh.link_invite i JOIN lfh.guardian g ON g.id = i.guardian_id
    WHERE i.id = v_found.id AND i.consumed_at IS NULL AND i.voided_at IS NULL AND g.contact_email = v_user.email
    FOR UPDATE OF i;
  END IF;
  -- 5. No candidate or a hash mismatch.
  IF v_inv.id IS NULL OR v_inv.code_hash <> p_code_hmac THEN
    IF v_inv.id IS NOT NULL THEN
      UPDATE lfh.link_invite
      SET failed_attempts = failed_attempts + 1,
          voided_at = CASE WHEN failed_attempts + 1 >= 5 THEN now() END
      WHERE id = v_inv.id;
      IF v_inv.failed_attempts + 1 >= 5 THEN
        INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
        VALUES (v_user.id, 'invite_voided', v_user.id, v_rid);
      END IF;
    END IF;
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (v_user.id, 'invite_failed', v_user.id, v_rid);
    IF (SELECT count(*) FROM audit.auth_event e
        WHERE e.user_id = v_user.id AND e.kind = 'invite_failed'
          AND e.occurred_at > now() - interval '24 hours') >= 5 THEN
      RETURN 'locked';
    END IF;
    RETURN 'invalid';
  END IF;
  -- 6. Match: attach the account to the clinic's guardian row.
  UPDATE lfh.link_invite SET consumed_at = now(), consumed_by_user_id = v_user.id WHERE id = v_inv.id;
  UPDATE lfh.guardian SET user_id = v_user.id, contact_email = NULL WHERE id = v_inv.guardian_id;
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
  VALUES (v_user.id, 'invite_consumed', v_user.id, v_rid);
  RETURN 'linked';
END $$;
REVOKE ALL ON FUNCTION lfh.consume_invite(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.consume_invite(bytea) TO lfh_app;

-- =========================================================================================================
-- 2. A changed email voids the live code
-- =========================================================================================================
-- The code was given for the old address (or, before 0042, for none). Whoever still holds it can't use it with the new
-- one; the office makes a new code. Definer: it runs inside set_contact_email() and behind any other writer. Internal.
CREATE OR REPLACE FUNCTION lfh.void_invite_on_email_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  UPDATE lfh.link_invite SET voided_at = now()
  WHERE guardian_id = NEW.id AND consumed_at IS NULL AND voided_at IS NULL;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.void_invite_on_email_change() FROM PUBLIC;
CREATE OR REPLACE TRIGGER void_invite_on_email_change AFTER UPDATE ON lfh.guardian
  FOR EACH ROW WHEN (OLD.contact_email IS DISTINCT FROM NEW.contact_email)
  EXECUTE FUNCTION lfh.void_invite_on_email_change();

-- =========================================================================================================
-- 3. The password with the emailed code (ADR 0072 Decisions 1, 2, 4, 6)
-- =========================================================================================================
-- One statement saves the password, the name, email_verified_at and status = 'active', and uses the code up. Only for a
-- parent account that waits; a password or name saved earlier is replaced. The API has compared the typed code with the
-- code row (and counted a wrong try) and holds the account row locked. False: nothing was saved.
-- Actor check (§4.16), as check_invite(): at sign-up nobody is signed in, so only the lfh_auth login may call it. A
-- function and not a wider grant: lfh_auth still can't change display_name (or any parent's first password) by itself.
CREATE OR REPLACE FUNCTION lfh.finish_parent_sign_up(p_code_id uuid, p_password_hash text, p_display_name text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF session_user <> 'lfh_auth' OR coalesce(p_password_hash NOT LIKE '$argon2id$%', true) THEN  -- §3.4: never plain text
    RETURN false;
  END IF;
  UPDATE lfh.app_user u
  SET password_hash = p_password_hash, password_changed_at = now(), display_name = p_display_name,
      email_verified_at = now(), status = 'active'
  FROM lfh.auth_code c
  WHERE c.id = p_code_id AND c.user_id = u.id
    AND c.purpose = 'verify_email' AND c.consumed_at IS NULL AND c.expires_at > now() AND c.attempts < 5
    AND u.role = 'parent' AND u.status = 'pending_verification'
    AND lfh.auth_cooldown_until(u.id) IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE lfh.auth_code SET consumed_at = now() WHERE id = p_code_id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION lfh.finish_parent_sign_up(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.finish_parent_sign_up(uuid, text, text) TO lfh_auth;

-- 0040's app_user_guard(), with the part marked 0042. SECURITY INVOKER on purpose (finish_parent_sign_up() runs as the
-- owner and passes).
CREATE OR REPLACE FUNCTION lfh.app_user_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user = 'lfh_auth' THEN
    IF TG_OP = 'INSERT' AND (NEW.role <> 'parent' OR NEW.status <> 'pending_verification') THEN
      RAISE EXCEPTION 'sign-up creates parent accounts only' USING ERRCODE = 'LF018';
    END IF;
    -- 0042: a parent account that waits gets its password, its confirmed email and its active status only together, in
    -- finish_parent_sign_up() (ADR 0072 Decision 6).
    IF TG_OP = 'UPDATE' AND OLD.role = 'parent' AND OLD.status = 'pending_verification'
       AND (NEW.status, NEW.password_hash, NEW.password_changed_at, NEW.email_verified_at)
           IS DISTINCT FROM (OLD.status, OLD.password_hash, OLD.password_changed_at, OLD.email_verified_at) THEN
      RAISE EXCEPTION 'a parent account becomes active only with its emailed code' USING ERRCODE = 'LF018';
    END IF;
    -- Staff (F8): pending -> active only when the set_password code sets the first password and email_verified_at in the
    -- same statement.
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending_verification' AND NEW.status = 'active'
                AND NEW.email_verified_at IS NOT NULL AND NEW.password_hash IS NOT NULL) THEN
      RAISE EXCEPTION 'status change not allowed here' USING ERRCODE = 'LF018';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'role change not allowed here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;                          -- lfh_owner: migrations and reviewed definer functions
  END IF;

  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role IS DISTINCT FROM 'admin' OR NEW.status <> 'pending_verification' THEN
      RAISE EXCEPTION 'only an admin creates accounts here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND NEW.id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'display name: own account only' USING ERRCODE = 'LF018';
  END IF;
  -- 0040: a parent's display name is the contact's name: both change together, in change_own_name() (Decision 13).
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND v_role = 'parent' THEN
    RAISE EXCEPTION 'a parent changes their name on the Account page' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     AND (v_role IS DISTINCT FROM 'admin' OR NEW.id = lfh.actor_id()) THEN
    RAISE EXCEPTION 'role: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  -- Admin only, never own row, never to or from 'erased' (F2). Whether a coordinator may disable parent
  -- accounts is WAITING §16.14; until the clinic decides, only an admin changes any status.
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       v_role = 'admin'
       AND NEW.id <> lfh.actor_id()
       AND 'erased' NOT IN (OLD.status, NEW.status)) THEN
    RAISE EXCEPTION 'status: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.app_user_guard() FROM PUBLIC;

-- =========================================================================================================
-- 4. Who a verify_email code may be for (§4.23)
-- =========================================================================================================
-- 0009's policy, with the verify_email line: an unclaimed staff account gets its first code only from "Forgot password".
DROP POLICY auth_code_auth_insert ON lfh.auth_code;
CREATE POLICY auth_code_auth_insert ON lfh.auth_code FOR INSERT TO lfh_auth
  WITH CHECK (CASE purpose
                WHEN 'set_password' THEN EXISTS (SELECT 1 FROM lfh.app_user u
                                                 WHERE u.id = auth_code.user_id AND u.status = 'pending_verification'
                                                   AND u.password_hash IS NULL AND u.role <> 'parent')
                WHEN 'verify_email' THEN EXISTS (SELECT 1 FROM lfh.app_user u                     -- 0042
                                                 WHERE u.id = auth_code.user_id AND u.status = 'pending_verification'
                                                   AND u.role = 'parent')
                ELSE true END);

-- migrate:down
-- Undoes part 3 only, for a return to the release before ADR 0072, whose email step can't work with it: 0040's guard is
-- back and finish_parent_sign_up() is gone. Roll the API back first. After it, a password typed before the email is
-- confirmed counts again: never on a production with accounts open.
-- Kept on purpose, because every earlier release works with them and the earlier ones are weaker: the three invite
-- functions, the void-on-change trigger and the auth_code policy. No table, column or row is touched (§12.13).
CREATE OR REPLACE FUNCTION lfh.app_user_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user = 'lfh_auth' THEN
    IF TG_OP = 'INSERT' AND (NEW.role <> 'parent' OR NEW.status <> 'pending_verification') THEN
      RAISE EXCEPTION 'sign-up creates parent accounts only' USING ERRCODE = 'LF018';
    END IF;
    -- Parents: pending -> active after email verification. Staff (F8): pending -> active only when the
    -- set_password code sets the first password and email_verified_at in the same statement.
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending_verification' AND NEW.status = 'active'
                AND NEW.email_verified_at IS NOT NULL AND NEW.password_hash IS NOT NULL) THEN
      RAISE EXCEPTION 'status change not allowed here' USING ERRCODE = 'LF018';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'role change not allowed here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;                          -- lfh_owner: migrations and reviewed definer functions
  END IF;

  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role IS DISTINCT FROM 'admin' OR NEW.status <> 'pending_verification' THEN
      RAISE EXCEPTION 'only an admin creates accounts here' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND NEW.id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'display name: own account only' USING ERRCODE = 'LF018';
  END IF;
  -- 0040: a parent's display name is the contact's name: both change together, in change_own_name() (Decision 13).
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND v_role = 'parent' THEN
    RAISE EXCEPTION 'a parent changes their name on the Account page' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role
     AND (v_role IS DISTINCT FROM 'admin' OR NEW.id = lfh.actor_id()) THEN
    RAISE EXCEPTION 'role: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  -- Admin only, never own row, never to or from 'erased' (F2). Whether a coordinator may disable parent
  -- accounts is WAITING §16.14; until the clinic decides, only an admin changes any status.
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       v_role = 'admin'
       AND NEW.id <> lfh.actor_id()
       AND 'erased' NOT IN (OLD.status, NEW.status)) THEN
    RAISE EXCEPTION 'status: admin only, never own account' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.app_user_guard() FROM PUBLIC;
DROP FUNCTION lfh.finish_parent_sign_up(uuid, text, text);
