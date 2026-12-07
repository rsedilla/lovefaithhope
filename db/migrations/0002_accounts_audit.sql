-- migrate:up
-- 0002 accounts, sessions, codes, audit tables, actor helpers, change-log machinery (DM §10 item 2; 1.1, 1.11,
-- 3.8, 4.2, 4.6). Every table is created with RLS enabled and no policy (only the owner sees rows); no app
-- login gets a table grant before 0007 (SKILL.md §12.5, DM §10 fail-closed order).

-- ---------------------------------------------------------------------------------------------------------
-- Shared trigger function: updated_at (DM §0 common columns). Internal, no grant.
-- ---------------------------------------------------------------------------------------------------------
CREATE FUNCTION lfh.set_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.set_updated_at() FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------
-- 1.1 Accounts and auth
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE lfh.app_user (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  email               text NOT NULL,
  role                lfh.user_role NOT NULL,
  status              lfh.user_status NOT NULL DEFAULT 'pending_verification',
  display_name        text NOT NULL,
  password_hash       text,
  password_changed_at timestamptz,
  email_verified_at   timestamptz,
  last_signin_at      timestamptz,
  erased_at           timestamptz,
  mfa_reset_at        timestamptz,          -- written only by lfh.admin_reset_mfa() (no grant, G1)
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_user_email_lower      CHECK (email = lower(email) AND position('@' in email) > 1),
  CONSTRAINT app_user_display_name_len CHECK (length(display_name) BETWEEN 1 AND 120),
  CONSTRAINT app_user_password_needed  CHECK (password_hash IS NOT NULL
                                              OR status IN ('pending_verification', 'disabled', 'erased')),
  CONSTRAINT app_user_password_pair    CHECK ((password_hash IS NULL) = (password_changed_at IS NULL)),
  CONSTRAINT app_user_active_verified  CHECK (status <> 'active' OR email_verified_at IS NOT NULL),
  CONSTRAINT app_user_erased_pair      CHECK ((status = 'erased') = (erased_at IS NOT NULL))
);
CREATE UNIQUE INDEX app_user_email_key   ON lfh.app_user (email);
CREATE INDEX        app_user_role_active ON lfh.app_user (role) WHERE status = 'active';
ALTER TABLE lfh.app_user ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.user_session (
  id_hash             bytea PRIMARY KEY,
  public_id           uuid NOT NULL DEFAULT uuidv7(),
  user_id             uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  last_seen_at        timestamptz NOT NULL,
  idle_expires_at     timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),   -- no INSERT/UPDATE grant to any login (L3)
  updated_at          timestamptz NOT NULL DEFAULT now(),
  mfa_verified_at     timestamptz,                          -- no INSERT grant (L3); policy session_auth_update
  device_label        text,
  CONSTRAINT user_session_hash_len     CHECK (octet_length(id_hash) = 32),
  CONSTRAINT user_session_absolute     CHECK (absolute_expires_at > created_at),
  CONSTRAINT user_session_device_len   CHECK (device_label IS NULL OR length(device_label) <= 120)
);
CREATE UNIQUE INDEX user_session_public_id_key ON lfh.user_session (public_id);
CREATE INDEX        user_session_user_id       ON lfh.user_session (user_id);
CREATE INDEX        user_session_absolute      ON lfh.user_session (absolute_expires_at);
ALTER TABLE lfh.user_session ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.auth_code (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  purpose     lfh.auth_code_purpose NOT NULL,
  code_hash   bytea NOT NULL,                 -- HMAC-SHA-256 with CODE_HMAC_KEY (server env), never the code
  new_email   text,
  expires_at  timestamptz NOT NULL,
  attempts    smallint NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT auth_code_hash_len   CHECK (octet_length(code_hash) = 32),
  CONSTRAINT auth_code_new_email  CHECK ((purpose = 'change_email') = (new_email IS NOT NULL)),
  CONSTRAINT auth_code_email_low  CHECK (new_email IS NULL OR (new_email = lower(new_email)
                                                              AND position('@' in new_email) > 1)),
  CONSTRAINT auth_code_attempts   CHECK (attempts BETWEEN 0 AND 5)
);
CREATE UNIQUE INDEX auth_code_live      ON lfh.auth_code (user_id, purpose) WHERE consumed_at IS NULL;
CREATE INDEX        auth_code_send_rate ON lfh.auth_code (user_id, created_at);
CREATE INDEX        auth_code_expires   ON lfh.auth_code (expires_at);
ALTER TABLE lfh.auth_code ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.staff_mfa (
  user_id         uuid PRIMARY KEY REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  totp_secret_enc bytea NOT NULL,             -- encrypted by the API; the database never sees the secret
  enrolled_at     timestamptz NOT NULL,
  last_used_step  bigint,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lfh.staff_mfa ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.mfa_recovery_code (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  code_hash  bytea NOT NULL,                  -- HMAC-SHA-256 with RECOVERY_HMAC_KEY (server env)
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mfa_recovery_code_hash_len CHECK (octet_length(code_hash) = 32)
);
CREATE INDEX mfa_recovery_code_user   ON lfh.mfa_recovery_code (user_id);
CREATE INDEX mfa_recovery_code_unused ON lfh.mfa_recovery_code (user_id) WHERE used_at IS NULL;
ALTER TABLE lfh.mfa_recovery_code ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.idempotency_key (
  user_id         uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  key             uuid NOT NULL,
  request_hash    bytea NOT NULL,             -- SHA-256 of method + path + body; no body is ever stored
  state           lfh.idempotency_state NOT NULL DEFAULT 'in_progress',
  response_status smallint,
  resource_id     uuid,
  expires_at      timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key),
  CONSTRAINT idempotency_key_hash_len CHECK (octet_length(request_hash) = 32),
  CONSTRAINT idempotency_key_done     CHECK ((state = 'done') = (response_status IS NOT NULL))
);
CREATE INDEX idempotency_key_expires ON lfh.idempotency_key (expires_at);
ALTER TABLE lfh.idempotency_key ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.app_user          FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.user_session      FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.auth_code         FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.staff_mfa         FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.mfa_recovery_code FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();

-- ---------------------------------------------------------------------------------------------------------
-- 1.11 Audit tables (append-only). No foreign keys, on purpose: rows survive anonymisation, and the access
-- log accepts IDs from denied probes. People appear only as UUIDs.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE audit.change_log (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  txid            xid8 NOT NULL DEFAULT pg_current_xact_id(),
  actor_user_id   uuid,
  actor_role      text NOT NULL,
  db_user         text NOT NULL,
  request_id      text,
  table_name      text NOT NULL,
  row_id          uuid,
  operation       text NOT NULL,
  old_row         jsonb,
  new_row         jsonb,
  changed_columns text[],
  CONSTRAINT change_log_operation CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE'))
);
CREATE INDEX change_log_record ON audit.change_log (table_name, row_id, occurred_at);
CREATE INDEX change_log_actor  ON audit.change_log (actor_user_id, occurred_at);
CREATE INDEX change_log_brin   ON audit.change_log USING brin (occurred_at);
ALTER TABLE audit.change_log ENABLE ROW LEVEL SECURITY;

CREATE TABLE audit.access_log (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  actor_user_id  uuid,
  actor_role     text,
  request_id     text,
  action         audit.access_action NOT NULL,
  resource       audit.access_resource NOT NULL,
  client_id      uuid,
  appointment_id uuid,
  payment_id     uuid,
  guardian_id    uuid,
  outcome        audit.access_outcome NOT NULL
);
CREATE INDEX access_log_client   ON audit.access_log (client_id, occurred_at);
CREATE INDEX access_log_actor    ON audit.access_log (actor_user_id, occurred_at);
CREATE INDEX access_log_payment  ON audit.access_log (payment_id, occurred_at) WHERE payment_id IS NOT NULL;
CREATE INDEX access_log_guardian ON audit.access_log (guardian_id, occurred_at) WHERE guardian_id IS NOT NULL;
CREATE INDEX access_log_denied   ON audit.access_log (occurred_at) WHERE outcome <> 'allowed';
CREATE INDEX access_log_brin     ON audit.access_log USING brin (occurred_at);
ALTER TABLE audit.access_log ENABLE ROW LEVEL SECURITY;

-- No IP address, password, code, session ID or cookie: there is no column for any of them (SKILL.md §10.6).
CREATE TABLE audit.auth_event (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  user_id       uuid,
  kind          audit.auth_event_kind NOT NULL,
  actor_user_id uuid,
  request_id    text
);
CREATE INDEX auth_event_count ON audit.auth_event (user_id, kind, occurred_at);
CREATE INDEX auth_event_brin  ON audit.auth_event USING brin (occurred_at);
ALTER TABLE audit.auth_event ENABLE ROW LEVEL SECURITY;

-- Append-only (DM 3.8, SKILL.md §10.1). The only DELETE allowed: lfh.run_retention() (owner rights inside an
-- lfh_worker session, with the purge flag it sets). Internal, no grant.
CREATE FUNCTION audit.block_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_user = 'lfh_owner'
     AND session_user = 'lfh_worker'
     AND current_setting('audit.retention_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit.% is append-only (% refused)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'LF900';
END $$;
REVOKE ALL ON FUNCTION audit.block_mutation() FROM PUBLIC;

CREATE TRIGGER change_log_append_only  BEFORE UPDATE OR DELETE ON audit.change_log FOR EACH ROW EXECUTE FUNCTION audit.block_mutation();
CREATE TRIGGER change_log_no_truncate  BEFORE TRUNCATE ON audit.change_log FOR EACH STATEMENT EXECUTE FUNCTION audit.block_mutation();
CREATE TRIGGER access_log_append_only  BEFORE UPDATE OR DELETE ON audit.access_log FOR EACH ROW EXECUTE FUNCTION audit.block_mutation();
CREATE TRIGGER access_log_no_truncate  BEFORE TRUNCATE ON audit.access_log FOR EACH STATEMENT EXECUTE FUNCTION audit.block_mutation();
CREATE TRIGGER auth_event_append_only  BEFORE UPDATE OR DELETE ON audit.auth_event FOR EACH ROW EXECUTE FUNCTION audit.block_mutation();
CREATE TRIGGER auth_event_no_truncate  BEFORE TRUNCATE ON audit.auth_event FOR EACH STATEMENT EXECUTE FUNCTION audit.block_mutation();

-- ---------------------------------------------------------------------------------------------------------
-- 4.2 Actor context. app.role carries a human role only and is cross-checked with app_user (SKILL.md §4.12).
-- ---------------------------------------------------------------------------------------------------------
-- NULL when unset. (After a transaction-local set_config the setting can read back as '' in a later
-- transaction on the same pooled connection, hence nullif.)
CREATE FUNCTION lfh.actor_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;
REVOKE ALL ON FUNCTION lfh.actor_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.actor_id() TO lfh_app;

CREATE FUNCTION lfh.actor_role() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_claimed text := nullif(current_setting('app.role', true), '');
  v_db      text;
BEGIN
  IF session_user <> 'lfh_app' THEN
    RETURN NULL;                         -- lfh_worker, lfh_auth, lfh_owner: no human actor (M1)
  END IF;
  SELECT u.role::text INTO v_db FROM lfh.app_user u
  WHERE u.id = lfh.actor_id() AND u.status = 'active';
  IF v_db IS NULL THEN
    RETURN NULL;                         -- unknown / pending / disabled / erased: sees nothing
  END IF;
  IF v_claimed IS DISTINCT FROM v_db THEN
    RAISE EXCEPTION 'app.role does not match user role' USING ERRCODE = 'LF902';
  END IF;
  -- F8 / SKILL.md §3.13 backstop: a staff account with no enrolled TOTP sees nothing on lfh_app.
  IF v_db <> 'parent' AND NOT EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = lfh.actor_id()) THEN
    RETURN NULL;
  END IF;
  RETURN v_db;
END $$;
REVOKE ALL ON FUNCTION lfh.actor_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.actor_role() TO lfh_app;

CREATE FUNCTION lfh.is_office() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(lfh.actor_role() IN ('coordinator', 'admin'), false)
$$;
REVOKE ALL ON FUNCTION lfh.is_office() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.is_office() TO lfh_app;

-- ---------------------------------------------------------------------------------------------------------
-- 1.11 / 3.8 Change log: allow-list redaction (M5, S9). One place for the allow-list. A table with no entry
-- gets NULL lists, so every value is redacted (fails closed). This first version classifies every audited
-- table of migrations 0002-0006 (DM 1.11); a later migration that adds or changes a column on an audited
-- table replaces this function in the same migration (SKILL.md §10.4). CI test: db/tests/00_catalog.sql.
-- Internal, no grant.
-- ---------------------------------------------------------------------------------------------------------
CREATE FUNCTION audit.column_policy(p_table text,
                                    OUT logged text[], OUT redacted text[],
                                    OUT fingerprinted text[], OUT ignored text[])
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT v.logged, v.redacted, v.fingerprinted, v.ignored
  FROM (VALUES
    ('app_user',
       '{id,role,status,email_verified_at,password_changed_at,erased_at,mfa_reset_at,created_at,updated_at}'::text[],
       '{email,display_name,password_hash}'::text[], '{}'::text[], '{last_signin_at}'::text[]),
    ('staff_mfa',
       '{user_id,enrolled_at,created_at,updated_at}', '{totp_secret_enc}', '{}', '{last_used_step}'),
    ('guardian',
       '{id,user_id,created_by_user_id,anonymised_at,account_deleted_at,created_at,updated_at}',
       '{full_name,contact_email,mobile_phone}', '{}', '{}'),
    ('client',
       '{id,status,created_by_user_id,anonymised_at,created_at,updated_at}',
       '{given_name,family_name,preferred_name,date_of_birth}', '{}', '{}'),
    ('guardian_client_link',
       '{id,guardian_id,client_id,relationship,status,requested_by_user_id,confirmed_by_user_id,confirmed_at,
         revoked_by_user_id,revoked_at,revoke_reason,created_at,updated_at}', '{}', '{}', '{}'),
    ('link_invite',
       '{id,guardian_id,expires_at,failed_attempts,voided_at,consumed_at,consumed_by_user_id,created_by_user_id,
         created_at,updated_at}', '{code_hash}', '{}', '{}'),
    ('therapist',
       '{id,user_id,accepts_new_clients,is_active,created_at,updated_at}', '{display_name}', '{}', '{}'),
    ('meeting_link',
       '{id,therapist_id,appointment_id,updated_by_user_id,created_at,updated_at}', '{}', '{url}', '{}'),
    ('aac_screening_request',
       '{id,client_id,guardian_id,submitted_by_user_id,status,screening_appointment_id,handled_by_user_id,
         created_at,updated_at}',
       '{for_whom,age_group,communication_methods,uses_aac_tool,aac_tool_name,preferred_mode,home_languages,note}',
       '{}', '{}'),
    ('appointment',
       '{id,booking_type_id,therapist_id,mode,room_id,slot,status,revision,class_capacity,class_min_to_run,
         class_cutoff_at,setup_complete_at,override_rules,rule_override_reason,created_by_user_id,
         confirmed_by_user_id,confirmed_at,cancelled_by_user_id,cancelled_at,cancellation_reason,created_at,
         updated_at}', '{}', '{}', '{}'),
    ('appointment_participant',
       '{id,appointment_id,client_id,guardian_id,status,slot,booked_by_user_id,telepractice_consent_id,
         override_rules,rule_override_reason,waitlisted_at,cancelled_at,payment_required,session_number,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('booking_override',
       '{id,participant_id,appointment_id,rule,reason,approved_by_user_id,created_at}', '{}', '{}', '{}'),
    ('client_eligibility',
       '{id,client_id,booking_type_id,basis,granted_by_user_id,granted_at,revoked_by_user_id,revoked_at,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('client_step_done',
       '{id,client_id,booking_type_id,source,participant_id,marked_by_user_id,marked_at,created_at,updated_at}',
       '{}', '{}', '{}'),
    ('telepractice_consent',
       '{id,client_id,booking_type_id,guardian_id,consent_version,method,recorded_by_user_id,consented_at,
         withdrawn_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('privacy_request',
       '{id,kind,guardian_id,requested_by_user_id,received_at,identity_checked_by_user_id,status,outcome_code,
         completed_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('payment',                                                                       -- SKILL.md §5.27
       '{id,participant_id,uploaded_by_user_id,method,status,reject_reason,reviewed_by_user_id,reviewed_at,
         withdrawn_at,image_deleted_at,created_at,updated_at}', '{reference_no}', '{}', '{}'),
    ('payment_proof',                                         -- not audited; classified so a trigger fails closed
       '{payment_id,content_type,created_at}', '{image}', '{}', '{}'),
    ('fee',                                                                           -- SKILL.md §14.5
       '{id,booking_type_id,sort_order,is_active,updated_by_user_id,created_at,updated_at}',
       '{label,amount_php}', '{}', '{}'),
    ('booking_type',
       '{id,code,name,public_service_code,min_age_months,max_age_months,online_allowed,face_to_face_allowed,
         duration_face_to_face_min,duration_online_min,min_clients,max_clients,is_class,
         distinct_families_required,booking_mode,first_booking_by_coordinator,requires_eligibility,
         prerequisite_type_id,min_lead_time,max_advance,cancel_window,class_cutoff_before,buffer_after_min,
         slot_step_min,requires_payment,program_length,is_active,rules_source_version,
         rules_approved_by_user_id,rules_approved_at,created_at,updated_at}', '{}', '{}', '{}'),
    ('therapist_booking_type',
       '{therapist_id,booking_type_id,is_active,created_at,updated_at}', '{}', '{}', '{}'),
    ('room',
       '{id,name,is_active,created_at,updated_at}', '{}', '{}', '{}'),
    ('booking_type_room',
       '{booking_type_id,room_id,created_at}', '{}', '{}', '{}'),
    ('clinic_setting',
       '{id,parent_bookings_start_pending,reminder_offsets,join_window_before,email_includes_meeting_link,
         current_consent_version,updated_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),
    ('therapist_weekly_hours',
       '{id,therapist_id,iso_weekday,start_local,end_local,allows_online,allows_face_to_face,valid_from,valid_to,
         created_at,updated_at}', '{}', '{}', '{}'),
    ('therapist_time_off',
       '{id,therapist_id,period,kind,created_by_user_id,created_at,updated_at}', '{}', '{}', '{}'),
    ('clinic_closure',
       '{id,period,label,created_at,updated_at}', '{}', '{}', '{}'),
    ('telepractice_consent_text',
       '{version,body,approved_by_user_id,approved_at,created_at,updated_at}', '{}', '{}', '{}')
  ) AS v(tbl, logged, redacted, fingerprinted, ignored)
  WHERE v.tbl = p_table
$$;
REVOKE ALL ON FUNCTION audit.column_policy(text) FROM PUBLIC;

CREATE FUNCTION audit.redact(p_row jsonb, p_logged text[], p_fingerprinted text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT jsonb_object_agg(e.k,
    CASE
      WHEN e.k = ANY (coalesce(p_logged, '{}')) OR e.v = 'null'::jsonb THEN e.v
      WHEN e.k = ANY (coalesce(p_fingerprinted, '{}')) THEN jsonb_build_object(
             'host',      substring(e.v #>> '{}' FROM '^https://([^/:?#]+)'),
             'sha256_12', left(encode(sha256(convert_to(e.v #>> '{}', 'UTF8')), 'hex'), 12))
      ELSE to_jsonb('[redacted]'::text)          -- unknown or personal: the value is never stored
    END)
  FROM jsonb_each(p_row) AS e(k, v)
$$;
REVOKE ALL ON FUNCTION audit.redact(jsonb, text[], text[]) FROM PUBLIC;

CREATE FUNCTION audit.log_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  p         record;
  v_old     jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_new     jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_changed text[];
  v_role    text;
  v_id      text;
BEGIN
  SELECT * INTO p FROM audit.column_policy(TG_TABLE_NAME);
  SELECT array_agg(k ORDER BY k) INTO v_changed
  FROM jsonb_object_keys(coalesce(v_new, v_old)) AS k
  WHERE TG_OP <> 'UPDATE' OR v_new -> k IS DISTINCT FROM v_old -> k;
  -- An UPDATE that changes only ignored columns writes no row. updated_at is maintained by a trigger on
  -- every UPDATE, so it doesn't make an ignored-only change loggable (else last_signin_at would log a row
  -- on every sign-in).
  IF TG_OP = 'UPDATE'
     AND (v_changed IS NULL OR v_changed <@ (coalesce(p.ignored, '{}') || '{updated_at}'::text[])) THEN
    RETURN NULL;
  END IF;

  v_role := CASE session_user
              WHEN 'lfh_app'    THEN lfh.actor_role()
              WHEN 'lfh_worker' THEN 'system'
              WHEN 'lfh_auth'   THEN 'auth'
              ELSE 'migration' END;                   -- from the login, never from a setting (M1)
  -- A parent deleting the own account (delete_own_account() -> erase_account()) is no longer 'active' after
  -- the app_user UPDATE, so actor_role() is NULL for the rest of that transaction. Only for an actor whose row
  -- was erased in THIS transaction (erased_at = now(), set only by erase_account()) the stored role is used.
  IF session_user = 'lfh_app' AND v_role IS NULL THEN
    SELECT u.role::text INTO v_role FROM lfh.app_user u
    WHERE u.id = lfh.actor_id() AND u.status = 'erased' AND u.erased_at = now();
  END IF;
  IF session_user = 'lfh_app' AND v_role IS NULL THEN
    RAISE EXCEPTION 'app.user_id / app.role not set' USING ERRCODE = 'LF901';
  END IF;

  v_id := coalesce(v_new, v_old) ->> 'id';
  INSERT INTO audit.change_log (actor_user_id, actor_role, db_user, request_id, table_name,
                                row_id, operation, old_row, new_row, changed_columns)
  VALUES (CASE WHEN session_user = 'lfh_app' THEN lfh.actor_id() END,
          v_role, session_user, nullif(current_setting('app.request_id', true), ''),
          TG_TABLE_NAME,
          CASE WHEN v_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v_id::uuid END,
          TG_OP,
          audit.redact(v_old, p.logged, p.fingerprinted),
          audit.redact(v_new, p.logged, p.fingerprinted),
          v_changed);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION audit.log_change() FROM PUBLIC;

CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.app_user  FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.staff_mfa FOR EACH ROW EXECUTE FUNCTION audit.log_change();

-- ---------------------------------------------------------------------------------------------------------
-- app_user triggers (DM 1.1 (a)-(c), 4.6)
-- ---------------------------------------------------------------------------------------------------------
-- (c) Column rules. SECURITY INVOKER on purpose: current_user shows whether the statement came straight from
-- a login or from a reviewed definer function (owner). Internal, no grant.
CREATE FUNCTION lfh.app_user_guard() RETURNS trigger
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
CREATE TRIGGER a_guard_app_user BEFORE INSERT OR UPDATE ON lfh.app_user
  FOR EACH ROW EXECUTE FUNCTION lfh.app_user_guard();

-- (a) Role, status or password changed: end every session of that user (push subscriptions cascade) and log
-- it. SECURITY DEFINER so it works whoever makes the change (S12). Internal, no grant.
CREATE FUNCTION lfh.kill_sessions_on_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_n   integer;
  v_req text := nullif(current_setting('app.request_id', true), '');
  v_act uuid := CASE WHEN session_user = 'lfh_app' THEN lfh.actor_id() END;
BEGIN
  IF NEW.role IS NOT DISTINCT FROM OLD.role
     AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.password_hash IS NOT DISTINCT FROM OLD.password_hash THEN
    RETURN NULL;
  END IF;
  DELETE FROM lfh.user_session WHERE user_id = NEW.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (NEW.id, 'role_changed', v_act, v_req);
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (NEW.id, 'status_changed', v_act, v_req);
  END IF;
  IF v_n > 0 AND NEW.role IS NOT DISTINCT FROM OLD.role AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
    VALUES (NEW.id, 'session_revoked', v_act, v_req);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.kill_sessions_on_change() FROM PUBLIC;
CREATE TRIGGER kill_sessions_on_change AFTER UPDATE OF role, status, password_hash ON lfh.app_user
  FOR EACH ROW EXECUTE FUNCTION lfh.kill_sessions_on_change();

-- (b) At least two active admins (SKILL.md §3.14): a change that removes an active admin may not leave fewer
-- than 2. Deferred, so two changes in one transaction are judged together. SECURITY DEFINER: it counts every
-- admin row whatever the writer can see. Internal, no grant. Error LF018 (may not change this).
CREATE FUNCTION lfh.app_user_min_admins() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NOT (OLD.role = 'admin' AND OLD.status = 'active' AND NOT (NEW.role = 'admin' AND NEW.status = 'active')) THEN
    RETURN NULL;
  END IF;
  -- Write skew (guardian finding 11): two transactions each removing a different admin would both count the
  -- other as still active. One transaction-scoped lock serialises these checks; the count below is a later
  -- statement, so under READ COMMITTED it sees the other transaction's committed change.
  PERFORM pg_advisory_xact_lock(hashtextextended('lfh.app_user_min_admins', 0));
  IF (SELECT count(*) FROM lfh.app_user WHERE role = 'admin' AND status = 'active') < 2 THEN
    RAISE EXCEPTION 'there must always be at least two active admin accounts' USING ERRCODE = 'LF018';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.app_user_min_admins() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER app_user_min_admins AFTER UPDATE OF role, status ON lfh.app_user
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION lfh.app_user_min_admins();

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.13; ADR 0015 Decision 1). No automatic undo: this migration creates
-- history tables (app_user and the three audit tables) that an undo must never drop. If this deploy is bad:
-- restore the pre-deploy dump (SKILL.md §2.15); before Launch 2 opens, drop the empty database, run
-- infra/bootstrap.sql again and re-run the migrations. Tests rebuild a fresh database instead.
DO $$ BEGIN
  RAISE EXCEPTION '0002 has no automatic undo: see the recovery note in this migration (SKILL.md §12.13)';
END $$;
