-- migrate:up
-- 0003 people and links (DM §10 item 3; 1.2, 4.6). RLS enabled on every table; no app grant before 0007.
-- Moved from the DM plan: lfh.meeting_link is created in 0005, because its appointment_id foreign key needs
-- lfh.appointment, which 0005 creates.

CREATE TABLE lfh.guardian (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id            uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,   -- NULL = no account yet
  full_name          text NOT NULL,
  contact_email      text,                                -- only when there is no account
  mobile_phone       text,                                -- for the clinic to CALL, never to message
  created_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  anonymised_at      timestamptz,
  account_deleted_at timestamptz,                         -- the parent deleted the own login (DM 6.2, draft 3.4)
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guardian_full_name_len CHECK (length(full_name) BETWEEN 1 AND 160),
  CONSTRAINT guardian_email_or_acct CHECK (user_id IS NULL OR contact_email IS NULL),
  CONSTRAINT guardian_email_lower   CHECK (contact_email IS NULL OR (contact_email = lower(contact_email)
                                                                     AND position('@' in contact_email) > 1)),
  CONSTRAINT guardian_phone_e164    CHECK (mobile_phone IS NULL OR mobile_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT guardian_reachable     CHECK (anonymised_at IS NOT NULL OR account_deleted_at IS NOT NULL
                                           OR user_id IS NOT NULL
                                           OR contact_email IS NOT NULL OR mobile_phone IS NOT NULL)
);
CREATE UNIQUE INDEX guardian_user_id_key  ON lfh.guardian (user_id);
CREATE INDEX        guardian_created_by   ON lfh.guardian (created_by_user_id);
CREATE INDEX        guardian_name_search  ON lfh.guardian (lower(full_name) text_pattern_ops);
CREATE INDEX        guardian_contact_mail ON lfh.guardian (contact_email) WHERE contact_email IS NOT NULL;
ALTER TABLE lfh.guardian ENABLE ROW LEVEL SECURITY;

-- No diagnosis, notes, school, gender or history (SKILL.md §10.10).
CREATE TABLE lfh.client (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  given_name         text NOT NULL,
  family_name        text NOT NULL,
  preferred_name     text,
  date_of_birth      date,
  status             lfh.client_status NOT NULL DEFAULT 'active',
  created_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  anonymised_at      timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_given_name_len     CHECK (length(given_name) BETWEEN 1 AND 80),
  CONSTRAINT client_family_name_len    CHECK (length(family_name) BETWEEN 1 AND 80),
  CONSTRAINT client_preferred_name_len CHECK (preferred_name IS NULL OR length(preferred_name) BETWEEN 1 AND 80),
  CONSTRAINT client_dob_needed         CHECK (anonymised_at IS NOT NULL OR date_of_birth IS NOT NULL),
  CONSTRAINT client_dob_floor          CHECK (date_of_birth IS NULL OR date_of_birth >= date '1900-01-01')
);
CREATE INDEX client_created_by ON lfh.client (created_by_user_id);
CREATE INDEX client_name       ON lfh.client (family_name, given_name);
ALTER TABLE lfh.client ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.guardian_client_link (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  guardian_id          uuid NOT NULL REFERENCES lfh.guardian (id) ON DELETE RESTRICT,
  client_id            uuid NOT NULL REFERENCES lfh.client (id) ON DELETE RESTRICT,
  relationship         lfh.guardian_relationship NOT NULL,
  status               lfh.link_status NOT NULL DEFAULT 'pending',
  requested_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  confirmed_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  confirmed_at         timestamptz,
  revoked_by_user_id   uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  revoked_at           timestamptz,
  revoke_reason        lfh.link_revoke_reason,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT link_confirmed_fields CHECK (status <> 'confirmed'
                                          OR (confirmed_at IS NOT NULL AND confirmed_by_user_id IS NOT NULL)),
  CONSTRAINT link_revoked_fields   CHECK ((status = 'revoked') = (revoked_at IS NOT NULL
                                          AND revoked_by_user_id IS NOT NULL AND revoke_reason IS NOT NULL))
);
CREATE UNIQUE INDEX link_live_pair      ON lfh.guardian_client_link (guardian_id, client_id) WHERE status <> 'revoked';
CREATE INDEX        link_guardian       ON lfh.guardian_client_link (guardian_id);
CREATE INDEX        link_client_status  ON lfh.guardian_client_link (client_id, status);
CREATE INDEX        link_requested_by   ON lfh.guardian_client_link (requested_by_user_id);
CREATE INDEX        link_confirmed_by   ON lfh.guardian_client_link (confirmed_by_user_id);
CREATE INDEX        link_revoked_by     ON lfh.guardian_client_link (revoked_by_user_id);
CREATE INDEX        link_pending_queue  ON lfh.guardian_client_link (created_at) WHERE status = 'pending';
ALTER TABLE lfh.guardian_client_link ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.link_invite (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  guardian_id         uuid NOT NULL REFERENCES lfh.guardian (id) ON DELETE CASCADE,
  code_hash           bytea NOT NULL,         -- no lfh_app grant (SKILL.md §3.19); create_invite() writes it
  expires_at          timestamptz NOT NULL,
  failed_attempts     smallint NOT NULL DEFAULT 0,
  voided_at           timestamptz,
  consumed_at         timestamptz,
  consumed_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_by_user_id  uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT link_invite_hash_len  CHECK (octet_length(code_hash) = 32),
  CONSTRAINT link_invite_expiry    CHECK (expires_at > created_at AND expires_at <= created_at + interval '72 hours'),
  CONSTRAINT link_invite_failures  CHECK (failed_attempts BETWEEN 0 AND 5),
  CONSTRAINT link_invite_final     CHECK (consumed_at IS NULL OR voided_at IS NULL),
  CONSTRAINT link_invite_consumer  CHECK ((consumed_at IS NULL) = (consumed_by_user_id IS NULL))
);
CREATE UNIQUE INDEX link_invite_live_guardian ON lfh.link_invite (guardian_id) WHERE consumed_at IS NULL AND voided_at IS NULL;
CREATE INDEX        link_invite_live_code     ON lfh.link_invite (code_hash) WHERE consumed_at IS NULL AND voided_at IS NULL;
CREATE INDEX        link_invite_guardian      ON lfh.link_invite (guardian_id);
CREATE INDEX        link_invite_consumed_by   ON lfh.link_invite (consumed_by_user_id);
CREATE INDEX        link_invite_created_by    ON lfh.link_invite (created_by_user_id);
CREATE INDEX        link_invite_expires       ON lfh.link_invite (expires_at);
ALTER TABLE lfh.link_invite ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.therapist (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id             uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  display_name        text NOT NULL,          -- the only staff detail parents receive (SKILL.md §4.22)
  accepts_new_clients boolean NOT NULL DEFAULT true,
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT therapist_display_name_len CHECK (length(display_name) BETWEEN 1 AND 120)
);
CREATE UNIQUE INDEX therapist_user_id_key ON lfh.therapist (user_id);
ALTER TABLE lfh.therapist ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.guardian             FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.client               FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.guardian_client_link FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.link_invite          FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.therapist            FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();

CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.guardian             FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.client               FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.guardian_client_link FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.link_invite          FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.therapist            FOR EACH ROW EXECUTE FUNCTION audit.log_change();

-- ---------------------------------------------------------------------------------------------------------
-- Guards (DM 4.6). SECURITY INVOKER on purpose (current_user = 'lfh_app' means straight from the API).
-- Internal, no grant. Column grants (0007) stop lfh_app writing guardian.user_id / created_by_user_id /
-- anonymised_at / account_deleted_at, client.created_by_user_id / anonymised_at, and every link column except
-- status and the confirm / revoke fields. The guards below repeat the important ones as a second layer.
-- ---------------------------------------------------------------------------------------------------------
CREATE FUNCTION lfh.guardian_guard() RETURNS trigger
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
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.guardian_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_guardian BEFORE INSERT OR UPDATE ON lfh.guardian
  FOR EACH ROW EXECUTE FUNCTION lfh.guardian_guard();

CREATE FUNCTION lfh.client_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND (NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id()
                           OR NEW.anonymised_at IS NOT NULL) THEN
    RAISE EXCEPTION 'the creator is the signed-in user' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
                           OR NEW.anonymised_at IS DISTINCT FROM OLD.anonymised_at) THEN
    RAISE EXCEPTION 'creator and anonymisation are set by the database' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NOT lfh.is_office() THEN
    RAISE EXCEPTION 'client status: office only' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.client_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_client BEFORE INSERT OR UPDATE ON lfh.client
  FOR EACH ROW EXECUTE FUNCTION lfh.client_guard();

-- Links: a parent inserts only 'pending' (policy pins guardian, requester and "client I added", S6) and may
-- only withdraw their own pending request; confirming is office only and records the confirming actor.
CREATE FUNCTION lfh.link_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  IF v_role = 'parent' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status <> 'pending' OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL
         OR NEW.revoked_by_user_id IS NOT NULL OR NEW.revoked_at IS NOT NULL OR NEW.revoke_reason IS NOT NULL THEN
        RAISE EXCEPTION 'parents may only request a link' USING ERRCODE = 'LF018';
      END IF;
    ELSIF NOT (OLD.status = 'pending' AND NEW.status = 'revoked'
               AND NEW.revoked_by_user_id = lfh.actor_id() AND NEW.revoke_reason = 'guardian_request'
               AND (to_jsonb(NEW) - '{status,revoked_by_user_id,revoked_at,revoke_reason,updated_at}'::text[])
                   = (to_jsonb(OLD) - '{status,revoked_by_user_id,revoked_at,revoke_reason,updated_at}'::text[])) THEN
      RAISE EXCEPTION 'parents may only withdraw their own pending request' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT lfh.is_office() THEN
    RAISE EXCEPTION 'links are managed by the clinic office' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.guardian_id IS DISTINCT FROM OLD.guardian_id OR NEW.client_id IS DISTINCT FROM OLD.client_id
                           OR NEW.requested_by_user_id IS DISTINCT FROM OLD.requested_by_user_id) THEN
    RAISE EXCEPTION 'a link''s guardian, client and requester never change' USING ERRCODE = 'LF018';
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
CREATE TRIGGER a_guard_link BEFORE INSERT OR UPDATE ON lfh.guardian_client_link
  FOR EACH ROW EXECUTE FUNCTION lfh.link_guard();

-- Therapist rows: insert is admin only (F16); is_active is office only and never on the own row (guardian
-- finding 12); a therapist on their own row may change
-- display_name and accepts_new_clients only (M4).
CREATE FUNCTION lfh.therapist_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF v_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'only an admin adds a therapist' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     AND (NOT lfh.is_office() OR OLD.user_id IS NOT DISTINCT FROM lfh.actor_id()) THEN
    RAISE EXCEPTION 'is_active: office only, never on the own row' USING ERRCODE = 'LF018';   -- SKILL.md §4.19
  END IF;
  IF NOT lfh.is_office() AND OLD.user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'therapists change only their own row' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.therapist_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_therapist BEFORE INSERT OR UPDATE ON lfh.therapist
  FOR EACH ROW EXECUTE FUNCTION lfh.therapist_guard();

-- Integrity: a therapist row never belongs to a parent account. SECURITY DEFINER (reads app_user whatever the
-- writer may see, DM 3.2 rule). Internal, no grant.
CREATE FUNCTION lfh.therapist_user_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF (SELECT u.role FROM lfh.app_user u WHERE u.id = NEW.user_id) = 'parent' THEN
    RAISE EXCEPTION 'a therapist must have a staff account' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.therapist_user_check() FROM PUBLIC;
CREATE TRIGGER b_therapist_user_check BEFORE INSERT OR UPDATE OF user_id ON lfh.therapist
  FOR EACH ROW EXECUTE FUNCTION lfh.therapist_user_check();

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.13; ADR 0015 Decision 1). No automatic undo: guardian, client,
-- guardian_client_link and therapist hold history. If this deploy is bad: restore the pre-deploy dump
-- (SKILL.md §2.15); before Launch 2 opens, drop the empty database, run infra/bootstrap.sql again and re-run
-- the migrations. Tests rebuild a fresh database instead.
DO $$ BEGIN
  RAISE EXCEPTION '0003 has no automatic undo: see the recovery note in this migration (SKILL.md §12.13)';
END $$;
