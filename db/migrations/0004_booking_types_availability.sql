-- migrate:up
-- 0004 booking types, rules as data, settings, fee list, eligibility, availability (DM §10 item 4; 1.3, 1.3a,
-- 1.4, 1.5, 1.8 consent text). RLS enabled on every table; no app grant before 0007.
-- Moved from the DM plan:
--   * lfh.telepractice_consent_text is created here (DM: 0005), because clinic_setting.current_consent_version
--     is a foreign key to it.
--   * lfh.client_step_done is created in 0005 (DM: 0004), because participant_id is a foreign key to
--     lfh.appointment_participant.
-- No rule value from clinical/booking-rules.md is in this file (SKILL.md §5.11): values are seed rows.

CREATE TABLE lfh.booking_type (
  id                           uuid PRIMARY KEY DEFAULT uuidv7(),
  code                         text NOT NULL,
  name                         text NOT NULL,
  public_service_code          text,
  min_age_months               smallint,
  max_age_months               smallint,
  online_allowed               boolean NOT NULL,
  face_to_face_allowed         boolean NOT NULL,
  duration_face_to_face_min    smallint,
  duration_online_min          smallint,
  min_clients                  smallint NOT NULL,
  max_clients                  smallint NOT NULL,
  is_class                     boolean NOT NULL DEFAULT false,
  distinct_families_required   boolean NOT NULL DEFAULT false,
  booking_mode                 lfh.booking_mode NOT NULL,
  first_booking_by_coordinator boolean NOT NULL DEFAULT false,
  requires_eligibility         boolean NOT NULL DEFAULT false,
  prerequisite_type_id         uuid REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  min_lead_time                interval NOT NULL,
  max_advance                  interval NOT NULL,
  cancel_window                interval NOT NULL,
  class_cutoff_before          interval,
  buffer_after_min             smallint NOT NULL DEFAULT 0,
  slot_step_min                smallint NOT NULL DEFAULT 30,
  requires_payment             boolean NOT NULL DEFAULT false,
  program_length               smallint DEFAULT 24,
  is_active                    boolean NOT NULL DEFAULT true,
  rules_source_version         text,
  rules_approved_by_user_id    uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  rules_approved_at            timestamptz,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_type_code_format CHECK (code ~ '^[a-z][a-z0-9_]{1,40}$'),
  CONSTRAINT booking_type_name_len    CHECK (length(name) BETWEEN 1 AND 120),
  CONSTRAINT booking_type_service     CHECK (public_service_code IS NULL OR public_service_code IN
                                             ('parent_coaching', 'play_group', 'speech_therapy', 'social_dyad', 'aac')),
  CONSTRAINT booking_type_ages        CHECK ((min_age_months IS NULL OR min_age_months >= 0)
                                             AND (max_age_months IS NULL OR max_age_months >= 0)
                                             AND (min_age_months IS NULL OR max_age_months IS NULL
                                                  OR min_age_months <= max_age_months)),
  CONSTRAINT booking_type_some_mode   CHECK (online_allowed OR face_to_face_allowed),
  CONSTRAINT booking_type_f2f_len     CHECK (face_to_face_allowed = (duration_face_to_face_min IS NOT NULL)
                                             AND (duration_face_to_face_min IS NULL
                                                  OR duration_face_to_face_min BETWEEN 10 AND 240)),
  CONSTRAINT booking_type_online_len  CHECK (online_allowed = (duration_online_min IS NOT NULL)
                                             AND (duration_online_min IS NULL OR duration_online_min BETWEEN 10 AND 240)),
  CONSTRAINT booking_type_clients     CHECK (min_clients >= 1 AND max_clients >= min_clients),
  CONSTRAINT booking_type_prereq_self CHECK (prerequisite_type_id <> id),
  CONSTRAINT booking_type_windows     CHECK (min_lead_time >= interval '0' AND max_advance > min_lead_time
                                             AND cancel_window >= interval '0'),
  CONSTRAINT booking_type_cutoff      CHECK (is_class = (class_cutoff_before IS NOT NULL)
                                             AND (class_cutoff_before IS NULL OR class_cutoff_before > interval '0')),
  CONSTRAINT booking_type_buffer      CHECK (buffer_after_min BETWEEN 0 AND 120),
  CONSTRAINT booking_type_step        CHECK (slot_step_min BETWEEN 5 AND 240),
  CONSTRAINT booking_type_program     CHECK (program_length IS NULL OR program_length BETWEEN 1 AND 200),
  CONSTRAINT booking_type_approved    CHECK ((rules_approved_by_user_id IS NULL) = (rules_approved_at IS NULL))
);
CREATE UNIQUE INDEX booking_type_code_key    ON lfh.booking_type (code);
CREATE INDEX        booking_type_prereq      ON lfh.booking_type (prerequisite_type_id);
CREATE INDEX        booking_type_approved_by ON lfh.booking_type (rules_approved_by_user_id);
ALTER TABLE lfh.booking_type ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.therapist_booking_type (
  therapist_id    uuid NOT NULL REFERENCES lfh.therapist (id) ON DELETE CASCADE,
  booking_type_id uuid NOT NULL REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (therapist_id, booking_type_id)
);
CREATE INDEX therapist_booking_type_by_type ON lfh.therapist_booking_type (booking_type_id, therapist_id);
ALTER TABLE lfh.therapist_booking_type ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.room (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  name       text NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT room_name_len CHECK (length(name) BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX room_name_key ON lfh.room (name);
ALTER TABLE lfh.room ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.booking_type_room (
  booking_type_id uuid NOT NULL REFERENCES lfh.booking_type (id) ON DELETE CASCADE,
  room_id         uuid NOT NULL REFERENCES lfh.room (id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_type_id, room_id)
);
CREATE INDEX booking_type_room_room ON lfh.booking_type_room (room_id);
ALTER TABLE lfh.booking_type_room ENABLE ROW LEVEL SECURITY;

-- Versioned telepractice consent wording (DM 1.8). body is NEEDS SLP APPROVAL until approved.
CREATE TABLE lfh.telepractice_consent_text (
  version             text PRIMARY KEY,
  body                text NOT NULL,
  approved_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  approved_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consent_text_version CHECK (version ~ '^[0-9A-Za-z._-]{1,40}$'),
  CONSTRAINT consent_text_body    CHECK (length(body) BETWEEN 1 AND 20000),
  CONSTRAINT consent_text_pair    CHECK ((approved_by_user_id IS NULL) = (approved_at IS NULL))
);
CREATE INDEX consent_text_approved_by ON lfh.telepractice_consent_text (approved_by_user_id);
ALTER TABLE lfh.telepractice_consent_text ENABLE ROW LEVEL SECURITY;

-- Single-row clinic policy switches (DM 1.3). Holds no fee list (F11).
CREATE TABLE lfh.clinic_setting (
  id                            boolean PRIMARY KEY DEFAULT true,
  parent_bookings_start_pending boolean NOT NULL DEFAULT true,               -- WAITING §16.24 (Q14)
  reminder_offsets              interval[] NOT NULL DEFAULT '{24 hours}',    -- NEEDS CLINIC APPROVAL
  join_window_before            interval NOT NULL DEFAULT '15 minutes',
  email_includes_meeting_link   boolean NOT NULL DEFAULT false,              -- §7.9, ADR 0046: turned on by 0014
  current_consent_version       text REFERENCES lfh.telepractice_consent_text (version) ON DELETE RESTRICT,
  updated_by_user_id            uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,  -- NULL = migration default
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_setting_one_row  CHECK (id),
  CONSTRAINT clinic_setting_offsets  CHECK (cardinality(reminder_offsets) <= 5
                                            AND interval '0' < ALL (reminder_offsets)),
  CONSTRAINT clinic_setting_join_win CHECK (join_window_before BETWEEN interval '0' AND interval '2 hours')
);
CREATE INDEX clinic_setting_consent    ON lfh.clinic_setting (current_consent_version);
CREATE INDEX clinic_setting_updated_by ON lfh.clinic_setting (updated_by_user_id);
ALTER TABLE lfh.clinic_setting ENABLE ROW LEVEL SECURITY;

-- The clinic's fee list (DM 1.3a, ADR 0013, SKILL.md §14.5). NULL amount = not sent, not shown (WAITING §16.64).
CREATE TABLE lfh.fee (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  label              text NOT NULL,
  booking_type_id    uuid REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  amount_php         numeric(10,2),
  sort_order         smallint NOT NULL DEFAULT 0,
  is_active          boolean NOT NULL DEFAULT true,
  updated_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fee_label_len CHECK (length(label) BETWEEN 1 AND 120),
  CONSTRAINT fee_amount    CHECK (amount_php IS NULL OR amount_php > 0)
);
CREATE UNIQUE INDEX fee_booking_type_key ON lfh.fee (booking_type_id);
CREATE INDEX        fee_updated_by       ON lfh.fee (updated_by_user_id);
CREATE INDEX        fee_sort_active      ON lfh.fee (sort_order) WHERE is_active;
ALTER TABLE lfh.fee ENABLE ROW LEVEL SECURITY;

-- "Has the therapist said this client may book this type?" (DM 1.4)
CREATE TABLE lfh.client_eligibility (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  client_id          uuid NOT NULL REFERENCES lfh.client (id) ON DELETE RESTRICT,
  booking_type_id    uuid NOT NULL REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  basis              lfh.eligibility_basis NOT NULL,
  granted_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  granted_at         timestamptz NOT NULL DEFAULT now(),
  revoked_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  revoked_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT eligibility_revoked_pair CHECK ((revoked_by_user_id IS NULL) = (revoked_at IS NULL))
);
CREATE UNIQUE INDEX eligibility_live       ON lfh.client_eligibility (client_id, booking_type_id) WHERE revoked_at IS NULL;
CREATE INDEX        eligibility_client     ON lfh.client_eligibility (client_id);
CREATE INDEX        eligibility_type_live  ON lfh.client_eligibility (booking_type_id) WHERE revoked_at IS NULL;
CREATE INDEX        eligibility_granted_by ON lfh.client_eligibility (granted_by_user_id);
CREATE INDEX        eligibility_revoked_by ON lfh.client_eligibility (revoked_by_user_id);
CREATE INDEX        eligibility_type       ON lfh.client_eligibility (booking_type_id);
ALTER TABLE lfh.client_eligibility ENABLE ROW LEVEL SECURITY;

-- Weekly hours, local wall clock (Asia/Manila). Two range dimensions, so EXCLUDE (DM 1.5, 3.1). DM 3.0's
-- lfh.timerange is replaced by pg_catalog's tsrange over a fixed anchor date (see 0001): same overlap test.
CREATE TABLE lfh.therapist_weekly_hours (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  therapist_id        uuid NOT NULL REFERENCES lfh.therapist (id) ON DELETE CASCADE,
  iso_weekday         smallint NOT NULL,
  start_local         time NOT NULL,
  end_local           time NOT NULL,
  allows_online       boolean NOT NULL DEFAULT true,
  allows_face_to_face boolean NOT NULL DEFAULT true,
  valid_from          date NOT NULL,
  valid_to            date,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weekly_hours_weekday CHECK (iso_weekday BETWEEN 1 AND 7),
  CONSTRAINT weekly_hours_order   CHECK (end_local > start_local),
  CONSTRAINT weekly_hours_mode    CHECK (allows_online OR allows_face_to_face),
  CONSTRAINT weekly_hours_valid   CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CONSTRAINT weekly_hours_no_overlap EXCLUDE USING gist (
    therapist_id WITH =,
    iso_weekday  WITH =,
    tsrange(date '2000-01-03' + start_local, date '2000-01-03' + end_local) WITH &&,
    daterange(valid_from, valid_to, '[]') WITH &&
  )
);
CREATE INDEX weekly_hours_therapist_day ON lfh.therapist_weekly_hours (therapist_id, iso_weekday);
ALTER TABLE lfh.therapist_weekly_hours ENABLE ROW LEVEL SECURITY;

-- Time off: no cancelled state, so the PG 18 temporal key fits (SKILL.md §6.4).
CREATE TABLE lfh.therapist_time_off (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  therapist_id       uuid NOT NULL REFERENCES lfh.therapist (id) ON DELETE CASCADE,
  period             tstzrange NOT NULL,
  kind               lfh.time_off_kind NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT time_off_period_shape CHECK (NOT isempty(period) AND lower_inc(period) AND NOT upper_inc(period)
                                          AND NOT lower_inf(period) AND NOT upper_inf(period)),
  CONSTRAINT time_off_no_overlap UNIQUE (therapist_id, period WITHOUT OVERLAPS)
);
CREATE INDEX time_off_created_by ON lfh.therapist_time_off (created_by_user_id);
ALTER TABLE lfh.therapist_time_off ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.clinic_closure (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  period     tstzrange NOT NULL,
  label      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT closure_period_shape CHECK (NOT isempty(period) AND lower_inc(period) AND NOT upper_inc(period)
                                         AND NOT lower_inf(period) AND NOT upper_inf(period)),
  CONSTRAINT closure_label_len    CHECK (length(label) BETWEEN 1 AND 120),
  CONSTRAINT closure_no_overlap   EXCLUDE USING gist (period WITH &&)
);
ALTER TABLE lfh.clinic_closure ENABLE ROW LEVEL SECURITY;

-- updated_at and change log
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.booking_type              FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.therapist_booking_type    FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.room                      FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.telepractice_consent_text FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.clinic_setting            FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.fee                       FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.client_eligibility        FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.therapist_weekly_hours    FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.therapist_time_off        FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.clinic_closure            FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();

CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.booking_type              FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.therapist_booking_type    FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.room                      FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.booking_type_room         FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.telepractice_consent_text FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.clinic_setting            FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.fee                       FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.client_eligibility        FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.therapist_weekly_hours    FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.therapist_time_off        FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.clinic_closure            FOR EACH ROW EXECUTE FUNCTION audit.log_change();

-- ---------------------------------------------------------------------------------------------------------
-- Guards. Internal, no grant.
-- ---------------------------------------------------------------------------------------------------------
-- Approved consent wording never changes (DM 1.8). Every login.
CREATE FUNCTION lfh.consent_text_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF OLD.approved_at IS NOT NULL AND (NEW.body IS DISTINCT FROM OLD.body
                                      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
                                      OR NEW.approved_by_user_id IS DISTINCT FROM OLD.approved_by_user_id) THEN
    RAISE EXCEPTION 'approved consent wording cannot change; add a new version' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.consent_text_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_consent_text BEFORE UPDATE ON lfh.telepractice_consent_text
  FOR EACH ROW EXECUTE FUNCTION lfh.consent_text_guard();

-- An unapproved version can't become the current one (DM 1.8). SECURITY DEFINER (reads another table).
CREATE FUNCTION lfh.clinic_setting_consent_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.current_consent_version IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM lfh.telepractice_consent_text t
       WHERE t.version = NEW.current_consent_version AND t.approved_at IS NOT NULL) THEN
    RAISE EXCEPTION 'only an approved consent wording can be current' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.clinic_setting_consent_check() FROM PUBLIC;
CREATE TRIGGER b_clinic_setting_consent BEFORE INSERT OR UPDATE OF current_consent_version ON lfh.clinic_setting
  FOR EACH ROW EXECUTE FUNCTION lfh.clinic_setting_consent_check();

-- From lfh_app: the writer of settings, fee lines and rule approvals is the signed-in actor.
CREATE FUNCTION lfh.updated_by_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app' AND NEW.updated_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'updated_by is the signed-in user' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.updated_by_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_updated_by BEFORE INSERT OR UPDATE ON lfh.clinic_setting
  FOR EACH ROW EXECUTE FUNCTION lfh.updated_by_guard();
CREATE TRIGGER a_guard_updated_by BEFORE INSERT OR UPDATE ON lfh.fee
  FOR EACH ROW EXECUTE FUNCTION lfh.updated_by_guard();

CREATE FUNCTION lfh.booking_type_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app'
     AND NEW.rules_approved_at IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.rules_approved_at END)
     AND NEW.rules_approved_at IS NOT NULL
     AND NEW.rules_approved_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'rules_approved_by is the approving admin' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.booking_type_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_booking_type BEFORE INSERT OR UPDATE ON lfh.booking_type
  FOR EACH ROW EXECUTE FUNCTION lfh.booking_type_guard();

-- Eligibility: from lfh_app, granted_by is the actor; an update may only revoke, once, as the actor.
CREATE FUNCTION lfh.eligibility_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.granted_by_user_id IS DISTINCT FROM lfh.actor_id() OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'granted_by is the signed-in user' USING ERRCODE = 'LF018';
    END IF;
  ELSIF OLD.revoked_at IS NOT NULL
        OR NEW.revoked_by_user_id IS DISTINCT FROM lfh.actor_id()
        OR (to_jsonb(NEW) - '{revoked_by_user_id,revoked_at,updated_at}'::text[])
           <> (to_jsonb(OLD) - '{revoked_by_user_id,revoked_at,updated_at}'::text[]) THEN
    RAISE EXCEPTION 'eligibility can only be revoked, once' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.eligibility_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_eligibility BEFORE INSERT OR UPDATE ON lfh.client_eligibility
  FOR EACH ROW EXECUTE FUNCTION lfh.eligibility_guard();

-- The single settings row. Clinic defaults; online booking stays closed until an approved consent wording is
-- made current (SKILL.md §5.20).
INSERT INTO lfh.clinic_setting (id) VALUES (true);

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.13; ADR 0015 Decision 1). No automatic undo: client_eligibility holds
-- history and the rule tables are referenced by history rows. If this deploy is bad: restore the pre-deploy
-- dump (SKILL.md §2.15); before Launch 2 opens, drop the empty database, run infra/bootstrap.sql again and
-- re-run the migrations. Tests rebuild a fresh database instead.
DO $$ BEGIN
  RAISE EXCEPTION '0004 has no automatic undo: see the recovery note in this migration (SKILL.md §12.13)';
END $$;
