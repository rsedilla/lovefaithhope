-- migrate:up
-- 0037 add a family and correct its details (ADR 0054; SKILL.md §3.17, §3.22, §4.16, §5.34, §10.5).
--
--   1. link_guard(): nobody links a parent with an account without the identity check, a new child included; and an
--      adult is their own contact only on a contact record with their own name, made by the office: a parent can't ask
--      for such a link.
--   2. guardian_guard(): the office can't change the name, phone or email of a contact with an account.
--   3. family_matches(): likely matches for details that aren't saved yet. Coordinator or admin only.
--   4. add_family(): the contact, the client and their confirmed link together or not at all. It refuses a match the
--      caller did not say is someone else, and an own contact with another name; it records the identity check for a
--      contact with an account.
--   5. correct_client(), correct_contact(): corrections at the version the person was looking at.
--   6. sessions_outside_age(): coming sessions the age rule doesn't allow at the birth date on file.
--   7. guardian_has_email(): whether a booking email can reach a contact; yes or no, never the address.
--
-- Two saves of one family at the same moment: each takes one advisory lock per fact a match is found by, always in the
-- order child, email, phone, so the second one waits and then finds the first one's rows. The child's key is the one
-- confirm_link_request() takes (0020), so confirming a request and adding the same child also run one after the other.
-- Lock order: those locks, then the guardian row, then the client row. confirm_link_request() holds a request row when it
-- takes the child's lock; nothing here waits for a request row while holding that lock, so there is no cycle.
-- correct_client() locks the child's waiting request before the child, as 0020 does.
--
-- Locks: CREATE OR REPLACE FUNCTION only; no table lock, no row read or rewritten. Safe to run again.
-- Expand-then-contract (§12.4): the previous API release inserts no link for the office, asks for no 'self' link for a parent and
-- updates no guardian's name or phone, so the two stricter guards change nothing it does.

SET LOCAL lock_timeout = '5s';

-- =========================================================================================================
-- 1. Guards (0020's link_guard() and 0003's guardian_guard(), with the parts marked 0037). SECURITY INVOKER on purpose.
-- =========================================================================================================
CREATE OR REPLACE FUNCTION lfh.link_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND (NEW.request_version <> 1
                           OR num_nonnulls(NEW.closed_by_user_id, NEW.closed_at, NEW.refuse_reason,
                                           NEW.identity_checked_by_user_id, NEW.identity_checked_at) > 0) THEN
    RAISE EXCEPTION 'version, answer and identity check are set by the database' USING ERRCODE = 'LF018';
  END IF;
  IF lfh.actor_role() = 'parent' THEN
    IF TG_OP <> 'INSERT' OR NEW.status <> 'pending' OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL
       OR NEW.revoked_by_user_id IS NOT NULL OR NEW.revoked_at IS NOT NULL OR NEW.revoke_reason IS NOT NULL THEN
      RAISE EXCEPTION 'parents may only request a link' USING ERRCODE = 'LF018';
    END IF;
    -- 0037: My children is for a child, so a parent never asks for an own-contact link, which confirm_link_request() and
    -- link_request_to_client() would carry on (§5.34; ADR 0054 Decision 11). No API release sends one.
    IF NEW.relationship = 'self' THEN
      RAISE EXCEPTION 'an own contact is added by the clinic office' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT coalesce(lfh.is_office(), false) THEN
    RAISE EXCEPTION 'links are managed by the clinic office' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status NOT IN ('pending', 'confirmed', 'revoked') THEN
    RAISE EXCEPTION 'a request is closed only by its answer' USING ERRCODE = 'LF018';
  END IF;
  -- A link the office makes is the office's own: it never names someone else as the one who asked. Otherwise the
  -- office could make a row that looks like a parent's request and answer it (lock_link_request()), linking a child
  -- the clinic holds with no request from that parent (§3.22).
  IF TG_OP = 'INSERT' AND NEW.requested_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'a link the office makes is requested by the office user' USING ERRCODE = 'LF018';
  END IF;
  -- 0037: a parent with an account is linked only through a function that records the identity check: their own request
  -- (link_request_to_client()) or a new child (add_family()). 0020 let a direct insert link a child made in the same
  -- transaction, with no check (SKILL.md §3.22; ADR 0054 Decision 4). A family without an account: as before (§3.20).
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM lfh.guardian g WHERE g.id = NEW.guardian_id AND g.user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a parent with an account is linked only with the identity check' USING ERRCODE = 'LF018';
  END IF;
  -- 0037: 'self' is one person: the contact record has the client's name (§5.34; ADR 0054 Decision 11), as add_family()
  -- checks. Two people who share a phone or an email stay two people. No login may update a link's relationship (0007).
  IF TG_OP = 'INSERT' AND NEW.relationship = 'self' AND NOT EXISTS (
       SELECT 1 FROM lfh.guardian g JOIN lfh.client c ON c.id = NEW.client_id
       WHERE g.id = NEW.guardian_id
         AND lfh.child_name_key(g.full_name, '') = lfh.child_name_key(left(c.given_name || ' ' || c.family_name, 160), '')) THEN
    RAISE EXCEPTION 'an own contact has the client''s name' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.guardian_id IS DISTINCT FROM OLD.guardian_id OR NEW.client_id IS DISTINCT FROM OLD.client_id
                           OR NEW.requested_by_user_id IS DISTINCT FROM OLD.requested_by_user_id) THEN
    RAISE EXCEPTION 'a link''s guardian, client and requester never change' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('refused', 'withdrawn', 'duplicate') THEN
    RAISE EXCEPTION 'a closed request stays closed' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'a waiting request is answered through its functions' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed')
     AND NEW.confirmed_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'confirmed_by is the confirming office user' USING ERRCODE = 'LF018';
  END IF;
  IF NEW.status = 'revoked' AND (TG_OP = 'INSERT' OR OLD.status <> 'revoked')
     AND NEW.revoked_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'revoked_by is the revoking office user' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'revoked' AND NEW.status <> 'revoked' THEN
    RAISE EXCEPTION 'a revoked link stays revoked; create a new one' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.link_guard() FROM PUBLIC;

CREATE OR REPLACE FUNCTION lfh.guardian_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role = 'parent' THEN
      IF NEW.user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.contact_email IS NOT NULL OR NEW.anonymised_at IS NOT NULL OR NEW.account_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'parents may add only their own guardian record' USING ERRCODE = 'LF018';
      END IF;
    ELSIF v_role IN ('coordinator', 'admin') THEN
      -- An account is attached only by consume_invite() (DM 1.2).
      IF NEW.user_id IS NOT NULL OR NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
         OR NEW.anonymised_at IS NOT NULL OR NEW.account_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'office creates guardian records without an account' USING ERRCODE = 'LF018';
      END IF;
    ELSE
      RAISE EXCEPTION 'may not create guardian records' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: contact_email is office only.
  IF NEW.contact_email IS DISTINCT FROM OLD.contact_email AND NOT lfh.is_office() THEN
    RAISE EXCEPTION 'contact email: office only' USING ERRCODE = 'LF018';
  END IF;
  -- 0037: a contact with an account changes their own name and phone (SKILL.md §3.17; ADR 0054 Decision 6).
  IF OLD.user_id IS NOT NULL AND OLD.user_id IS DISTINCT FROM lfh.actor_id()
     AND (NEW.full_name, NEW.mobile_phone, NEW.contact_email)
         IS DISTINCT FROM (OLD.full_name, OLD.mobile_phone, OLD.contact_email) THEN
    RAISE EXCEPTION 'a contact with an account changes their own details' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.guardian_guard() FROM PUBLIC;

-- =========================================================================================================
-- 2. Likely matches
-- =========================================================================================================
-- Three kinds: `client` (held by the clinic, same full name and birth date, compared as possible_matches() does),
-- `request` (a child a parent asked for and the clinic has not answered, the same way) and `contact` (same email, on
-- file or of the account, or same phone). `id` is the client, the request or the guardian. A NULL finds nothing. IDs
-- only: the caller reads and logs what it shows (§10.5).
CREATE OR REPLACE FUNCTION lfh.family_matches(p_given_name text, p_family_name text, p_date_of_birth date, p_email text, p_phone text)
RETURNS TABLE (kind text, id uuid, same_email boolean, same_phone boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT 'client', c.id, false, false
  FROM lfh.client c
  WHERE lfh.is_office() AND c.date_of_birth = p_date_of_birth
    AND lfh.child_name_key(c.given_name, c.family_name) = lfh.child_name_key(p_given_name, p_family_name)
    AND lfh.clinic_holds_client(c.id)
  UNION ALL
  SELECT 'request', l.id, false, false
  FROM lfh.guardian_client_link l
  JOIN lfh.guardian g ON g.id = l.guardian_id AND g.user_id = l.requested_by_user_id
  JOIN lfh.client c ON c.id = l.client_id AND c.created_by_user_id = l.requested_by_user_id
  WHERE lfh.is_office() AND l.status = 'pending' AND c.date_of_birth = p_date_of_birth
    AND lfh.child_name_key(c.given_name, c.family_name) = lfh.child_name_key(p_given_name, p_family_name)
  UNION ALL
  SELECT 'contact', g.id, coalesce(coalesce(u.email, g.contact_email) = p_email, false), coalesce(g.mobile_phone = p_phone, false)
  FROM lfh.guardian g LEFT JOIN lfh.app_user u ON u.id = g.user_id
  WHERE lfh.is_office() AND g.anonymised_at IS NULL
    AND (coalesce(u.email, g.contact_email) = p_email OR g.mobile_phone = p_phone)
$$;
REVOKE ALL ON FUNCTION lfh.family_matches(text, text, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.family_matches(text, text, date, text, text) TO lfh_app;

-- =========================================================================================================
-- 3. Save
-- =========================================================================================================
-- Office only. p_guardian_id = a contact on record, else the new contact's details; p_client_id = a client on record,
-- else the new client's. An adult who is their own contact ('self') gives no contact name: it is the client's.
-- p_different: the matches the person saw and judged to be someone else, of any kind. Answers, with nothing saved unless
-- `done`: not_found, request_needed (a held child for a parent with an account needs that parent's request, §3.22),
-- check_required, already_linked, not_adult, match_found, not_same_person ('self' on a contact on record with another
-- name, compared as family_matches() compares names; ADR 0054 Decision 11). No email and no invite: the office is the one who asked, so
-- enqueue_link() (0020) queues nothing.
CREATE OR REPLACE FUNCTION lfh.add_family(
  p_guardian_id uuid, p_contact_name text, p_email text, p_phone text,
  p_client_id uuid, p_given_name text, p_family_name text, p_date_of_birth date,
  p_relationship lfh.guardian_relationship, p_identity_checked boolean, p_different uuid[],
  OUT answer text, OUT link_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_guardian uuid := p_guardian_id;
  v_client   uuid := p_client_id;
  v_account  boolean := false;
  v_held     text;
  v_given    text := p_given_name;
  v_family   text := p_family_name;
  v_dob      date := p_date_of_birth;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    answer := 'not_found';
    RETURN;
  END IF;
  -- A fact that isn't asked about takes no lock (a NULL key does nothing).
  IF p_client_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'lfh.child:' || coalesce(p_date_of_birth::text, '') || ':' || lfh.child_name_key(p_given_name, p_family_name), 0));
  END IF;
  IF p_guardian_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('lfh.email:' || p_email, 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('lfh.phone:' || p_phone, 0));
  ELSE
    -- Locked, so an invite used at the same moment (consume_invite()) comes first or after.
    SELECT g.user_id IS NOT NULL, g.full_name INTO v_account, v_held FROM lfh.guardian g
    WHERE g.id = p_guardian_id AND g.anonymised_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      answer := 'not_found';
      RETURN;
    END IF;
  END IF;
  IF p_client_id IS NOT NULL THEN
    SELECT c.given_name, c.family_name, c.date_of_birth INTO v_given, v_family, v_dob FROM lfh.client c
    WHERE c.id = p_client_id AND lfh.clinic_holds_client(c.id) FOR SHARE;
    IF NOT FOUND THEN
      answer := 'not_found';
      RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM lfh.guardian_client_link l WHERE l.guardian_id = p_guardian_id AND l.client_id = p_client_id
               AND l.status IN ('pending', 'confirmed')) THEN
      answer := 'already_linked';
      RETURN;
    END IF;
  END IF;
  answer := CASE
    WHEN p_relationship = 'self' AND p_guardian_id IS NOT NULL
         AND lfh.child_name_key(v_held, '') <> lfh.child_name_key(left(v_given || ' ' || v_family, 160), '') THEN 'not_same_person'
    WHEN v_account AND p_client_id IS NOT NULL THEN 'request_needed'
    WHEN v_account AND p_identity_checked IS NOT TRUE THEN 'check_required'
    WHEN p_relationship = 'self' AND extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date, v_dob)) < 18 THEN 'not_adult'
    END;
  IF answer IS NULL AND EXISTS (
       SELECT 1 FROM lfh.family_matches(CASE WHEN p_client_id IS NULL THEN p_given_name END, CASE WHEN p_client_id IS NULL THEN p_family_name END,
                                        CASE WHEN p_client_id IS NULL THEN p_date_of_birth END,
                                        CASE WHEN p_guardian_id IS NULL THEN p_email END, CASE WHEN p_guardian_id IS NULL THEN p_phone END) m
       WHERE m.id <> ALL (coalesce(p_different, '{}'::uuid[]))) THEN
    answer := 'match_found';
  END IF;
  IF answer IS NOT NULL THEN
    RETURN;
  END IF;

  IF p_guardian_id IS NULL THEN
    INSERT INTO lfh.guardian (full_name, contact_email, mobile_phone, created_by_user_id)
    VALUES (CASE WHEN p_relationship = 'self' THEN left(v_given || ' ' || v_family, 160) ELSE p_contact_name END,
            p_email, p_phone, lfh.actor_id())
    RETURNING id INTO v_guardian;
  END IF;
  IF p_client_id IS NULL THEN
    INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
    VALUES (p_given_name, p_family_name, p_date_of_birth, lfh.actor_id())
    RETURNING id INTO v_client;
  END IF;
  INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id,
                                        confirmed_by_user_id, confirmed_at, identity_checked_by_user_id, identity_checked_at)
  VALUES (v_guardian, v_client, p_relationship, 'confirmed', lfh.actor_id(), lfh.actor_id(), now(),
          CASE WHEN v_account THEN lfh.actor_id() END, CASE WHEN v_account THEN now() END)
  RETURNING id INTO link_id;
  answer := 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.add_family(uuid, text, text, text, uuid, text, text, date, lfh.guardian_relationship, boolean, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.add_family(uuid, text, text, text, uuid, text, text, date, lfh.guardian_relationship, boolean, uuid[]) TO lfh_app;

-- =========================================================================================================
-- 4. Corrections
-- =========================================================================================================
-- The version a page shows and sends back: the row's last change, in microseconds.
CREATE OR REPLACE FUNCTION lfh.row_version(p_updated_at timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT (extract(epoch FROM p_updated_at) * 1000000)::bigint::text
$$;
REVOKE ALL ON FUNCTION lfh.row_version(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.row_version(timestamptz) TO lfh_app;

-- Office only: 'done', 'same', 'changed' (someone else saved since), 'not_found' (also a child known only from a parent's
-- request: the parent edits that). No booking is touched (ADR 0054 Decision 10).
CREATE OR REPLACE FUNCTION lfh.correct_client(p_client_id uuid, p_version text, p_given_name text, p_family_name text, p_date_of_birth date)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_c lfh.client;
BEGIN
  IF NOT lfh.clinic_holds_client(p_client_id) THEN                                 -- false for everyone but the office
    RETURN 'not_found';
  END IF;
  PERFORM 1 FROM lfh.guardian_client_link l WHERE l.client_id = p_client_id AND l.status = 'pending' ORDER BY l.id FOR UPDATE;
  SELECT * INTO v_c FROM lfh.client WHERE id = p_client_id AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF lfh.row_version(v_c.updated_at) IS DISTINCT FROM p_version THEN
    RETURN 'changed';
  END IF;
  IF (v_c.given_name, v_c.family_name, v_c.date_of_birth) IS NOT DISTINCT FROM (p_given_name, p_family_name, p_date_of_birth) THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.client SET given_name = p_given_name, family_name = p_family_name, date_of_birth = p_date_of_birth WHERE id = p_client_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.correct_client(uuid, text, text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.correct_client(uuid, text, text, text, date) TO lfh_app;

-- Office only: as above, and 'has_account' (the contact changes it in the account) and 'unreachable' (no phone and no
-- email on file). The email has its own function (set_contact_email(), 0036).
CREATE OR REPLACE FUNCTION lfh.correct_contact(p_guardian_id uuid, p_version text, p_full_name text, p_phone text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_g lfh.guardian;
BEGIN
  IF NOT coalesce(lfh.is_office(), false) THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO v_g FROM lfh.guardian WHERE id = p_guardian_id AND anonymised_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_g.user_id IS NOT NULL THEN
    RETURN 'has_account';
  END IF;
  IF lfh.row_version(v_g.updated_at) IS DISTINCT FROM p_version THEN
    RETURN 'changed';
  END IF;
  IF p_phone IS NULL AND v_g.contact_email IS NULL THEN
    RETURN 'unreachable';
  END IF;
  IF (v_g.full_name, v_g.mobile_phone) IS NOT DISTINCT FROM (p_full_name, p_phone) THEN
    RETURN 'same';
  END IF;
  UPDATE lfh.guardian SET full_name = p_full_name, mobile_phone = p_phone WHERE id = p_guardian_id;
  RETURN 'done';
END $$;
REVOKE ALL ON FUNCTION lfh.correct_contact(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.correct_contact(uuid, text, text, text) TO lfh_app;

-- Office only: the seats of this client in coming sessions that the age rule refuses at the birth date on file, with the
-- same rule and the same date as the booking (0005, rule 5). A seat booked as an age exception is allowed (§5.17).
CREATE OR REPLACE FUNCTION lfh.sessions_outside_age(p_client_id uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT p.id
  FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id
  WHERE lfh.is_office() AND p.client_id = p_client_id AND p.status IN ('pending', 'confirmed')
    AND a.status <> 'cancelled' AND upper(a.slot) > now() AND NOT ('age' = ANY (p.override_rules))
    AND NOT lfh.rule_age_ok(p.client_id, a.booking_type_id, (lower(a.slot) AT TIME ZONE 'Asia/Manila')::date)
$$;
REVOKE ALL ON FUNCTION lfh.sessions_outside_age(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.sessions_outside_age(uuid) TO lfh_app;

-- Staff only: true when the worker would find an address (familyAddress() in the API): the account's, unless it was
-- erased, else the one on file. A therapist gets an answer only for the contacts row-level security shows them (0007):
-- a confirmed link to a client they see. NULL = not yours to know. No address leaves it.
CREATE OR REPLACE FUNCTION lfh.guardian_has_email(p_guardian_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(u.status <> 'erased', false) OR g.contact_email IS NOT NULL
  FROM lfh.guardian g LEFT JOIN lfh.app_user u ON u.id = g.user_id
  WHERE g.id = p_guardian_id
    AND (lfh.is_office()
         OR (lfh.actor_role() = 'therapist'
             AND EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                         WHERE l.guardian_id = g.id AND l.status = 'confirmed' AND lfh.can_see_client(l.client_id))))
$$;
REVOKE ALL ON FUNCTION lfh.guardian_has_email(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.guardian_has_email(uuid) TO lfh_app;

-- migrate:down
-- Removes the seven new functions. Kept on purpose: the two stricter guards, because the earlier ones would let a child
-- be linked to a parent's account without the identity check or a person be another's own contact, or the office change an account holder's details; and
-- every family saved and every correction (§12.13). Every earlier API release works with them. Roll the API back first:
-- this release calls the functions.
DROP FUNCTION lfh.guardian_has_email(uuid);
DROP FUNCTION lfh.sessions_outside_age(uuid);
DROP FUNCTION lfh.correct_contact(uuid, text, text, text);
DROP FUNCTION lfh.correct_client(uuid, text, text, text, date);
DROP FUNCTION lfh.row_version(timestamptz);
DROP FUNCTION lfh.add_family(uuid, text, text, text, uuid, text, text, date, lfh.guardian_relationship, boolean, uuid[]);
DROP FUNCTION lfh.family_matches(text, text, date, text, text);
