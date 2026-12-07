-- migrate:up
-- 0005 appointments, seats, overrides, steps, meeting links, consent, screening requests, payment proofs (DM §10
-- item 5; 1.4, 1.6, 1.6a, 1.7, 1.8, 3.1-3.6, 3.11). RLS enabled on every table; no app grant before 0007.
-- Moved here from the DM plan: lfh.meeting_link (DM: 0003) and lfh.client_step_done (DM: 0004), because of their
-- foreign keys to appointment / appointment_participant.
--
-- Trigger order. PostgreSQL fires triggers of the same kind in name order, so names carry a prefix:
--   a_guard_*   column guards (SECURITY INVOKER: current_user = 'lfh_app' means straight from the API)
--   a_set_*     values the database sets whatever the statement sent
--   b_*         gates and integrity checks (SECURITY DEFINER where they read rows the writer may not see)
--   c_*, d_*    stamps, copies, capacity
--   z_*         updated_at;  zz_* change log (AFTER)
-- Every trigger function here is internal: no EXECUTE grant to any login (SKILL.md §4.17).
-- The guards a_guard_participant and a_guard_payment_insert call the helper predicates of 0007
-- (can_see_client() and others). PL/pgSQL resolves names when a trigger runs, and no app login has any table
-- grant before 0007, so these branches can't run until the helpers exist (fail closed, DM §10).

-- ---------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE lfh.telepractice_consent (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  client_id           uuid NOT NULL REFERENCES lfh.client (id) ON DELETE RESTRICT,
  booking_type_id     uuid NOT NULL REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  guardian_id         uuid NOT NULL REFERENCES lfh.guardian (id) ON DELETE RESTRICT,
  consent_version     text NOT NULL REFERENCES lfh.telepractice_consent_text (version) ON DELETE RESTRICT,
  method              lfh.consent_method NOT NULL,
  recorded_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  consented_at        timestamptz NOT NULL DEFAULT now(),
  withdrawn_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX consent_live        ON lfh.telepractice_consent (client_id, booking_type_id, consent_version) WHERE withdrawn_at IS NULL;
CREATE INDEX        consent_client      ON lfh.telepractice_consent (client_id);
CREATE INDEX        consent_guardian    ON lfh.telepractice_consent (guardian_id);
CREATE INDEX        consent_type        ON lfh.telepractice_consent (booking_type_id);
CREATE INDEX        consent_version_idx ON lfh.telepractice_consent (consent_version);
CREATE INDEX        consent_recorded_by ON lfh.telepractice_consent (recorded_by_user_id);
ALTER TABLE lfh.telepractice_consent ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.appointment (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  booking_type_id      uuid NOT NULL REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  therapist_id         uuid NOT NULL REFERENCES lfh.therapist (id) ON DELETE RESTRICT,
  mode                 lfh.session_mode NOT NULL,
  room_id              uuid REFERENCES lfh.room (id) ON DELETE RESTRICT,
  slot                 tstzrange NOT NULL,
  status               lfh.appointment_status NOT NULL DEFAULT 'pending',
  revision             integer NOT NULL DEFAULT 1,
  class_capacity       smallint,
  class_min_to_run     smallint,
  class_cutoff_at      timestamptz,
  setup_complete_at    timestamptz,                -- set only by participant_status_sync (3.2a)
  override_rules       lfh.override_rule[] NOT NULL DEFAULT '{}',
  rule_override_reason lfh.rule_override_reason,
  created_by_user_id   uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  confirmed_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  confirmed_at         timestamptz,
  cancelled_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  cancelled_at         timestamptz,
  cancellation_reason  lfh.cancellation_reason,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointment_room_mode     CHECK ((mode = 'face_to_face') = (room_id IS NOT NULL)),
  CONSTRAINT appointment_slot_shape    CHECK (NOT isempty(slot) AND lower_inc(slot) AND NOT upper_inc(slot)
                                              AND NOT lower_inf(slot) AND NOT upper_inf(slot)
                                              AND upper(slot) - lower(slot) <= interval '4 hours'),
  CONSTRAINT appointment_revision      CHECK (revision >= 1),
  CONSTRAINT appointment_class_trio    CHECK ((class_capacity IS NULL) = (class_min_to_run IS NULL)
                                              AND (class_capacity IS NULL) = (class_cutoff_at IS NULL)),
  CONSTRAINT appointment_class_values  CHECK (class_capacity IS NULL OR (class_min_to_run >= 1
                                              AND class_min_to_run <= class_capacity
                                              AND class_cutoff_at < lower(slot))),
  CONSTRAINT appointment_setup_class   CHECK (setup_complete_at IS NULL OR class_capacity IS NULL),
  CONSTRAINT appointment_override_set  CHECK (override_rules <@ '{duration,class_min_to_run}'::lfh.override_rule[]),
  CONSTRAINT appointment_override_why  CHECK (cardinality(override_rules) = 0 OR rule_override_reason IS NOT NULL),
  CONSTRAINT appointment_cancel_fields CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL
                                              AND cancellation_reason IS NOT NULL)),
  -- SKILL.md §6.1-6.2, DM 3.1. Not WITHOUT OVERLAPS: a cancelled row must not keep blocking its slot.
  CONSTRAINT appointment_therapist_no_overlap
    EXCLUDE USING gist (therapist_id WITH =, slot WITH &&) WHERE (status <> 'cancelled'),
  CONSTRAINT appointment_room_no_overlap
    EXCLUDE USING gist (room_id WITH =, slot WITH &&) WHERE (room_id IS NOT NULL AND status <> 'cancelled')
);
CREATE INDEX appointment_therapist_day ON lfh.appointment (therapist_id, lower(slot));
CREATE INDEX appointment_type_day      ON lfh.appointment (booking_type_id, lower(slot));
CREATE INDEX appointment_room          ON lfh.appointment (room_id);
CREATE INDEX appointment_created_by    ON lfh.appointment (created_by_user_id);
CREATE INDEX appointment_confirmed_by  ON lfh.appointment (confirmed_by_user_id);
CREATE INDEX appointment_cancelled_by  ON lfh.appointment (cancelled_by_user_id);
CREATE INDEX appointment_queue         ON lfh.appointment (lower(slot)) WHERE status IN ('pending', 'tentative');
CREATE INDEX appointment_cutoff        ON lfh.appointment (class_cutoff_at) WHERE status = 'tentative';
CREATE INDEX appointment_day           ON lfh.appointment (lower(slot));
ALTER TABLE lfh.appointment ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.appointment_participant (
  id                      uuid PRIMARY KEY DEFAULT uuidv7(),
  appointment_id          uuid NOT NULL REFERENCES lfh.appointment (id) ON DELETE RESTRICT,
  client_id               uuid NOT NULL REFERENCES lfh.client (id) ON DELETE RESTRICT,
  guardian_id             uuid NOT NULL REFERENCES lfh.guardian (id) ON DELETE RESTRICT,
  status                  lfh.participant_status NOT NULL DEFAULT 'pending',
  slot                    tstzrange NOT NULL,      -- copy of appointment.slot, kept by triggers (3.1)
  booked_by_user_id       uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  telepractice_consent_id uuid REFERENCES lfh.telepractice_consent (id) ON DELETE RESTRICT,
  override_rules          lfh.override_rule[] NOT NULL DEFAULT '{}',
  rule_override_reason    lfh.rule_override_reason,
  waitlisted_at           timestamptz,
  cancelled_at            timestamptz,
  payment_required        boolean NOT NULL DEFAULT false,   -- copy of booking_type.requires_payment (WAITING §16.67)
  session_number          smallint,                          -- WAITING §16.46 for numbering rules
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT participant_override_set CHECK (override_rules <@ '{age,prerequisite,eligibility}'::lfh.override_rule[]),
  CONSTRAINT participant_override_why CHECK (cardinality(override_rules) = 0 OR rule_override_reason IS NOT NULL),
  CONSTRAINT participant_waitlisted   CHECK (status <> 'waitlisted' OR waitlisted_at IS NOT NULL),
  CONSTRAINT participant_cancelled    CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  CONSTRAINT participant_session_no   CHECK (session_number IS NULL
                                             OR (session_number >= 1 AND status IN ('attended', 'no_show'))),
  -- SKILL.md §6.3 (WAITING §16.25: stays until the clinic / SLP decides). Waitlisted seats don't block.
  CONSTRAINT participant_client_no_overlap
    EXCLUDE USING gist (client_id WITH =, slot WITH &&) WHERE (status IN ('pending', 'confirmed', 'attended', 'no_show'))
);
CREATE UNIQUE INDEX participant_live_client   ON lfh.appointment_participant (appointment_id, client_id) WHERE status <> 'cancelled';
CREATE INDEX        participant_appt_status   ON lfh.appointment_participant (appointment_id, status);
CREATE INDEX        participant_client_slot   ON lfh.appointment_participant (client_id, slot);
CREATE INDEX        participant_guardian      ON lfh.appointment_participant (guardian_id);
CREATE INDEX        participant_booked_by     ON lfh.appointment_participant (booked_by_user_id);
CREATE INDEX        participant_consent       ON lfh.appointment_participant (telepractice_consent_id);
CREATE INDEX        participant_waitlist      ON lfh.appointment_participant (appointment_id, waitlisted_at) WHERE status = 'waitlisted';
CREATE INDEX        participant_unpaid_queue  ON lfh.appointment_participant (lower(slot)) WHERE status = 'pending' AND payment_required;
ALTER TABLE lfh.appointment_participant ENABLE ROW LEVEL SECURITY;

-- Every rule a staff member bypassed, logged once (S11). Written only by lfh.check_override(); no grant.
CREATE TABLE lfh.booking_override (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  participant_id      uuid REFERENCES lfh.appointment_participant (id) ON DELETE RESTRICT,
  appointment_id      uuid REFERENCES lfh.appointment (id) ON DELETE RESTRICT,
  rule                lfh.override_rule NOT NULL,
  reason              lfh.rule_override_reason NOT NULL,
  approved_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT booking_override_target CHECK (num_nonnulls(participant_id, appointment_id) = 1)
);
CREATE UNIQUE INDEX booking_override_seat_once ON lfh.booking_override (participant_id, rule) WHERE participant_id IS NOT NULL;
CREATE UNIQUE INDEX booking_override_appt_once ON lfh.booking_override (appointment_id, rule) WHERE appointment_id IS NOT NULL;
CREATE INDEX        booking_override_approver  ON lfh.booking_override (approved_by_user_id);
CREATE INDEX        booking_override_created   ON lfh.booking_override (created_at);
CREATE INDEX        booking_override_appt      ON lfh.booking_override (appointment_id);
ALTER TABLE lfh.booking_override ENABLE ROW LEVEL SECURITY;

-- "Has the client done the step that must come first?" (DM 1.4)
CREATE TABLE lfh.client_step_done (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  client_id         uuid NOT NULL REFERENCES lfh.client (id) ON DELETE RESTRICT,
  booking_type_id   uuid NOT NULL REFERENCES lfh.booking_type (id) ON DELETE RESTRICT,
  source            lfh.step_source NOT NULL,
  participant_id    uuid REFERENCES lfh.appointment_participant (id) ON DELETE RESTRICT,
  marked_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  marked_at         timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT step_source_participant CHECK ((source = 'attended_appointment') = (participant_id IS NOT NULL))
);
CREATE UNIQUE INDEX step_client_type     ON lfh.client_step_done (client_id, booking_type_id);
CREATE UNIQUE INDEX step_participant_key ON lfh.client_step_done (participant_id);
CREATE INDEX        step_type            ON lfh.client_step_done (booking_type_id);
CREATE INDEX        step_marked_by       ON lfh.client_step_done (marked_by_user_id);
ALTER TABLE lfh.client_step_done ENABLE ROW LEVEL SECURITY;

-- Zoom links, staff-only (DM 1.8). No parent policy at all; parents only through lfh.join_link() (0007).
CREATE TABLE lfh.meeting_link (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  therapist_id       uuid REFERENCES lfh.therapist (id) ON DELETE CASCADE,
  appointment_id     uuid REFERENCES lfh.appointment (id) ON DELETE CASCADE,
  url                text NOT NULL,
  updated_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meeting_link_target CHECK (num_nonnulls(therapist_id, appointment_id) = 1),
  CONSTRAINT meeting_link_url    CHECK (url ~ '^https://[^\s]+$' AND length(url) <= 500)   -- §16.16
);
CREATE UNIQUE INDEX meeting_link_therapist_key   ON lfh.meeting_link (therapist_id);
CREATE UNIQUE INDEX meeting_link_appointment_key ON lfh.meeting_link (appointment_id);
CREATE INDEX        meeting_link_updated_by      ON lfh.meeting_link (updated_by_user_id);
ALTER TABLE lfh.meeting_link ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.aac_screening_request (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  client_id                uuid NOT NULL REFERENCES lfh.client (id) ON DELETE RESTRICT,
  guardian_id              uuid NOT NULL REFERENCES lfh.guardian (id) ON DELETE RESTRICT,
  submitted_by_user_id     uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  for_whom                 lfh.aac_for_whom NOT NULL,
  age_group                lfh.aac_age_group NOT NULL,
  communication_methods    lfh.aac_comm_method[] NOT NULL,
  uses_aac_tool            boolean NOT NULL,
  aac_tool_name            text,
  preferred_mode           lfh.preferred_mode NOT NULL,
  home_languages           text[] NOT NULL,
  note                     text,
  status                   lfh.screening_status NOT NULL DEFAULT 'submitted',
  screening_appointment_id uuid REFERENCES lfh.appointment (id) ON DELETE RESTRICT,
  handled_by_user_id       uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT screening_methods   CHECK (cardinality(communication_methods) >= 1),
  CONSTRAINT screening_tool_name CHECK (aac_tool_name IS NULL OR length(aac_tool_name) <= 100),
  CONSTRAINT screening_languages CHECK (cardinality(home_languages) BETWEEN 1 AND 5),
  CONSTRAINT screening_note      CHECK (note IS NULL OR length(note) <= 500),
  CONSTRAINT screening_scheduled CHECK (status NOT IN ('scheduled', 'completed') OR screening_appointment_id IS NOT NULL)
);
CREATE INDEX        screening_client_status ON lfh.aac_screening_request (client_id, status);
CREATE UNIQUE INDEX screening_appt_key      ON lfh.aac_screening_request (screening_appointment_id);
CREATE INDEX        screening_guardian      ON lfh.aac_screening_request (guardian_id);
CREATE INDEX        screening_submitted_by  ON lfh.aac_screening_request (submitted_by_user_id);
CREATE INDEX        screening_handled_by    ON lfh.aac_screening_request (handled_by_user_id);
CREATE INDEX        screening_queue         ON lfh.aac_screening_request (created_at) WHERE status IN ('submitted', 'under_review');
ALTER TABLE lfh.aac_screening_request ENABLE ROW LEVEL SECURITY;

-- Payment proofs (DM 1.6a; SKILL.md §5.22-5.29). Payment belongs to the SEAT, never the appointment.
CREATE TABLE lfh.payment (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  participant_id      uuid NOT NULL REFERENCES lfh.appointment_participant (id) ON DELETE RESTRICT,
  uploaded_by_user_id uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  method              lfh.payment_method NOT NULL,
  reference_no        text,                    -- redacted in the change log; never in logs/outbox (§5.27)
  status              lfh.payment_status NOT NULL DEFAULT 'submitted',
  reject_reason       lfh.payment_reject_reason,
  reviewed_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  reviewed_at         timestamptz,
  withdrawn_at        timestamptz,
  image_deleted_at    timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_reference   CHECK (reference_no IS NULL OR reference_no ~ '^[A-Za-z0-9 -]{1,40}$'),
  CONSTRAINT payment_reject_why  CHECK ((status = 'rejected') = (reject_reason IS NOT NULL)),
  CONSTRAINT payment_reviewed    CHECK ((status IN ('approved', 'rejected'))
                                        = (reviewed_at IS NOT NULL AND reviewed_by_user_id IS NOT NULL)),
  CONSTRAINT payment_withdrawn   CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL))
);
CREATE UNIQUE INDEX payment_one_approved  ON lfh.payment (participant_id) WHERE status = 'approved';
CREATE UNIQUE INDEX payment_one_waiting   ON lfh.payment (participant_id) WHERE status = 'submitted';
CREATE INDEX        payment_participant   ON lfh.payment (participant_id);
CREATE INDEX        payment_uploader      ON lfh.payment (uploaded_by_user_id, created_at);
CREATE INDEX        payment_reviewer      ON lfh.payment (reviewed_by_user_id);
ALTER TABLE lfh.payment ENABLE ROW LEVEL SECURITY;

-- The image, 1:1 with payment. No SELECT grant to any login but lfh_backup; read only through
-- lfh.payment_proof_image() (0007). Not change-logged (DM 1.11).
CREATE TABLE lfh.payment_proof (
  payment_id   uuid PRIMARY KEY REFERENCES lfh.payment (id) ON DELETE RESTRICT,
  content_type text NOT NULL,
  image        bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_proof_type  CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  CONSTRAINT payment_proof_size  CHECK (octet_length(image) BETWEEN 1 AND 5242880),
  CONSTRAINT payment_proof_magic CHECK (
       (content_type = 'image/png'  AND substring(image FROM 1 FOR 8) = '\x89504e470d0a1a0a'::bytea)
    OR (content_type = 'image/jpeg' AND substring(image FROM 1 FOR 3) = '\xffd8ff'::bytea)
    OR (content_type = 'image/webp' AND substring(image FROM 1 FOR 4) = '\x52494646'::bytea
                                    AND substring(image FROM 9 FOR 4) = '\x57454250'::bytea))
);
ALTER TABLE lfh.payment_proof ALTER COLUMN image SET STORAGE EXTERNAL;   -- already compressed images
ALTER TABLE lfh.payment_proof ENABLE ROW LEVEL SECURITY;

-- updated_at and change log (payment_proof deliberately not change-logged: DM 1.11)
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.telepractice_consent    FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.appointment             FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.appointment_participant FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.client_step_done        FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.meeting_link            FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.aac_screening_request   FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.payment                 FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();

CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.telepractice_consent    FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.appointment             FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.appointment_participant FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.booking_override        FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.client_step_done        FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.meeting_link            FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.aac_screening_request   FOR EACH ROW EXECUTE FUNCTION audit.log_change();
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.payment                 FOR EACH ROW EXECUTE FUNCTION audit.log_change();

-- ---------------------------------------------------------------------------------------------------------
-- Rule predicates (DM 4.9): written once, used by the participant rules trigger and by lfh.bookable_types()
-- (0007), so the UI list and the backstop can't drift. Internal, no grant. Invoker: they are only called from
-- SECURITY DEFINER code (owner rights).
-- ---------------------------------------------------------------------------------------------------------
CREATE FUNCTION lfh.rule_age_ok(p_client_id uuid, p_booking_type_id uuid, p_on date) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((
    SELECT c.date_of_birth IS NOT NULL
           AND (b.min_age_months IS NULL OR m.months >= b.min_age_months)
           AND (b.max_age_months IS NULL OR m.months <= b.max_age_months)
    FROM lfh.client c
    CROSS JOIN lfh.booking_type b
    CROSS JOIN LATERAL (SELECT (extract(year FROM age(p_on, c.date_of_birth)) * 12
                                + extract(month FROM age(p_on, c.date_of_birth)))::integer AS months) m
    WHERE c.id = p_client_id AND b.id = p_booking_type_id), false)
$$;
REVOKE ALL ON FUNCTION lfh.rule_age_ok(uuid, uuid, date) FROM PUBLIC;

CREATE FUNCTION lfh.rule_eligible(p_client_id uuid, p_booking_type_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT NOT b.requires_eligibility OR EXISTS (
           SELECT 1 FROM lfh.client_eligibility e
           WHERE e.client_id = p_client_id AND e.booking_type_id = b.id AND e.revoked_at IS NULL)
  FROM lfh.booking_type b WHERE b.id = p_booking_type_id
$$;
REVOKE ALL ON FUNCTION lfh.rule_eligible(uuid, uuid) FROM PUBLIC;

CREATE FUNCTION lfh.rule_prerequisite_done(p_client_id uuid, p_booking_type_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT b.prerequisite_type_id IS NULL OR EXISTS (
           SELECT 1 FROM lfh.client_step_done s
           WHERE s.client_id = p_client_id AND s.booking_type_id = b.prerequisite_type_id)
  FROM lfh.booking_type b WHERE b.id = p_booking_type_id
$$;
REVOKE ALL ON FUNCTION lfh.rule_prerequisite_done(uuid, uuid) FROM PUBLIC;

-- Who may book, for a parent: NULL = allowed, else the LF code that refuses it.
CREATE FUNCTION lfh.rule_parent_may_book(p_client_id uuid, p_booking_type_id uuid, p_exclude_participant uuid)
RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT CASE
    WHEN NOT b.is_active OR b.rules_approved_at IS NULL OR b.booking_mode = 'coordinator_only' THEN 'LF023'
    WHEN b.first_booking_by_coordinator AND NOT EXISTS (
           SELECT 1 FROM lfh.appointment_participant p
           JOIN lfh.appointment a ON a.id = p.appointment_id
           WHERE p.client_id = p_client_id
             AND p.id IS DISTINCT FROM p_exclude_participant
             AND a.booking_type_id = b.id
             AND p.status IN ('confirmed', 'attended')) THEN 'LF020'
    ELSE NULL END
  FROM lfh.booking_type b WHERE b.id = p_booking_type_id
$$;
REVOKE ALL ON FUNCTION lfh.rule_parent_may_book(uuid, uuid, uuid) FROM PUBLIC;

-- Working hours minus time off minus closures (DM 3.3, 5). Internal.
CREATE FUNCTION lfh.slot_within_availability(p_therapist_id uuid, p_mode lfh.session_mode, p_slot tstzrange)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  WITH days AS (
    SELECT d::date AS day
    FROM generate_series((lower(p_slot) AT TIME ZONE 'Asia/Manila')::date,
                         (upper(p_slot) AT TIME ZONE 'Asia/Manila')::date, interval '1 day') AS d
  ),
  working AS (
    SELECT coalesce(range_agg(tstzrange((d.day + h.start_local) AT TIME ZONE 'Asia/Manila',
                                        (d.day + h.end_local)   AT TIME ZONE 'Asia/Manila')),
                    '{}'::tstzmultirange) AS mr
    FROM days d
    JOIN lfh.therapist_weekly_hours h
      ON h.therapist_id = p_therapist_id
     AND h.iso_weekday  = extract(isodow FROM d.day)
     AND d.day >= h.valid_from
     AND (h.valid_to IS NULL OR d.day <= h.valid_to)
     AND CASE p_mode WHEN 'online' THEN h.allows_online ELSE h.allows_face_to_face END
  ),
  blocked AS (
    SELECT coalesce(range_agg(x.b), '{}'::tstzmultirange) AS mr
    FROM (SELECT t.period AS b FROM lfh.therapist_time_off t
          WHERE t.therapist_id = p_therapist_id AND t.period && p_slot
          UNION ALL
          SELECT c.period FROM lfh.clinic_closure c WHERE c.period && p_slot) x
  )
  SELECT p_slot <@ (working.mr - blocked.mr) FROM working, blocked
$$;
REVOKE ALL ON FUNCTION lfh.slot_within_availability(uuid, lfh.session_mode, tstzrange) FROM PUBLIC;

-- Overrides stored on the row, logged once (DM 3.5). Never called for payment (SKILL.md §5.18).
CREATE FUNCTION lfh.check_override(p_rule lfh.override_rule, p_rules lfh.override_rule[],
                                   p_reason lfh.rule_override_reason,
                                   p_participant_id uuid, p_appointment_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF p_rule = ANY (p_rules) THEN
    -- First use on this row: log it once (partial unique indexes). approved_by_user_id is NOT NULL, so an
    -- override used without a human actor fails instead of logging an anonymous override.
    INSERT INTO lfh.booking_override (participant_id, appointment_id, rule, reason, approved_by_user_id)
    VALUES (p_participant_id, p_appointment_id, p_rule, p_reason, lfh.actor_id())
    ON CONFLICT DO NOTHING;
    RETURN;
  END IF;
  RAISE EXCEPTION 'rule % not met', p_rule
    USING ERRCODE = CASE p_rule WHEN 'age'              THEN 'LF004'
                                WHEN 'prerequisite'     THEN 'LF016'
                                WHEN 'eligibility'      THEN 'LF019'
                                WHEN 'duration'         THEN 'LF015'
                                WHEN 'class_min_to_run' THEN 'LF011' END;
END $$;
REVOKE ALL ON FUNCTION lfh.check_override(lfh.override_rule, lfh.override_rule[], lfh.rule_override_reason, uuid, uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------
-- Appointment triggers
-- ---------------------------------------------------------------------------------------------------------
-- Column guard (DM 3.6). SECURITY INVOKER on purpose.
CREATE FUNCTION lfh.appointment_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt   lfh.booking_type;
  v_keep text[] := '{slot,status,revision,cancelled_by_user_id,cancelled_at,cancellation_reason,updated_at}';
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  -- Overrides: office only (S11, LF017).
  IF (NEW.override_rules IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.override_rules ELSE '{}' END)
      OR NEW.rule_override_reason IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.rule_override_reason END))
     AND NOT lfh.is_office() THEN
    RAISE EXCEPTION 'only the clinic office can override a booking rule' USING ERRCODE = 'LF017';
  END IF;
  -- setup_complete_at is written only by the internal sync trigger (3.2a).
  IF NEW.setup_complete_at IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.setup_complete_at END) THEN
    RAISE EXCEPTION 'set-up time is set by the database' USING ERRCODE = 'LF018';
  END IF;
  -- The creator is the signed-in user, for every role (case 9).
  IF TG_OP = 'INSERT' AND NEW.created_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'created_by is the signed-in user' USING ERRCODE = 'LF018';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id THEN
    RAISE EXCEPTION 'created_by never changes' USING ERRCODE = 'LF018';
  END IF;

  IF lfh.actor_role() = 'parent' THEN
    SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
    IF TG_OP = 'INSERT' THEN
      -- A parent always inserts 'pending' (F4); the seat decides the rest (3.2a).
      IF NEW.class_capacity IS NOT NULL OR NEW.class_min_to_run IS NOT NULL OR NEW.class_cutoff_at IS NOT NULL
         OR NEW.confirmed_by_user_id IS NOT NULL OR NEW.confirmed_at IS NOT NULL
         OR NEW.cancelled_by_user_id IS NOT NULL OR NEW.cancelled_at IS NOT NULL
         OR NEW.cancellation_reason IS NOT NULL
         OR NEW.status <> 'pending' THEN
        RAISE EXCEPTION 'parents may not set this' USING ERRCODE = 'LF018';
      END IF;
    ELSE
      -- Only slot (reschedule) and status -> cancelled, single-client types only (SKILL.md §5.15, case 9).
      IF (to_jsonb(NEW) - v_keep) IS DISTINCT FROM (to_jsonb(OLD) - v_keep)
         OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled')
         OR (NEW.cancelled_by_user_id IS DISTINCT FROM OLD.cancelled_by_user_id
             AND NEW.cancelled_by_user_id IS DISTINCT FROM lfh.actor_id())
         OR (NEW.cancellation_reason IS DISTINCT FROM OLD.cancellation_reason
             AND NEW.cancellation_reason IS DISTINCT FROM 'parent_request')
         OR v_bt.max_clients <> 1 THEN
        RAISE EXCEPTION 'parents may not change this' USING ERRCODE = 'LF018';
      END IF;
      IF OLD.status IN ('cancelled', 'completed') THEN
        RAISE EXCEPTION 'parents may not change this' USING ERRCODE = 'LF018';
      END IF;
      IF (NEW.status = 'cancelled' OR NEW.slot IS DISTINCT FROM OLD.slot)
         AND now() > coalesce(OLD.class_cutoff_at, lower(OLD.slot) - v_bt.cancel_window) THEN
        RAISE EXCEPTION 'inside cancellation window, please message the clinic' USING ERRCODE = 'LF006';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_appointment BEFORE INSERT OR UPDATE ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_guard();

-- Revision and stamps: revision is the database's (+1 on slot, mode, therapist, room change); confirmed_* and
-- cancelled_* are filled when the status changes. Every login.
CREATE FUNCTION lfh.appointment_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.revision := 1;
  ELSIF NEW.slot IS DISTINCT FROM OLD.slot OR NEW.mode IS DISTINCT FROM OLD.mode
        OR NEW.therapist_id IS DISTINCT FROM OLD.therapist_id OR NEW.room_id IS DISTINCT FROM OLD.room_id THEN
    NEW.revision := OLD.revision + 1;
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') THEN
    NEW.confirmed_at := now();
    NEW.confirmed_by_user_id := coalesce(lfh.actor_id(), NEW.confirmed_by_user_id);
  END IF;
  IF NEW.status = 'cancelled' AND (TG_OP = 'INSERT' OR OLD.status <> 'cancelled') THEN
    NEW.cancelled_at := coalesce(NEW.cancelled_at, now());
    NEW.cancelled_by_user_id := coalesce(lfh.actor_id(), NEW.cancelled_by_user_id);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_stamp() FROM PUBLIC;
CREATE TRIGGER a_set_appointment_stamp BEFORE INSERT OR UPDATE ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_stamp();

-- Booking write keys (DM 3.1 "Concurrent booking writers"; SKILL.md §6.11; cases 6 and 7).
-- Two transactions that write clashing rows into an exclusion constraint at the same moment can each add their
-- index entry first and then each wait for the other's uncommitted row: PostgreSQL breaks that with 40P01 on
-- one of them instead of the 23P01 the API maps to 409 (slot_taken or child_already_booked). So a writer that enters or moves within an
-- exclusion first takes a transaction-scoped advisory key for what it books, and clashing writers queue there;
-- the loser then runs its exclusion check after the winner committed and gets 23P01. Advisory keys read no row,
-- so no login gains a read path (SECURITY INVOKER on purpose; the order checks read only this backend's own
-- rows of pg_locks). A key is a hash, so two unrelated ids can share one; they only queue briefly.
-- ONE LOCK ORDER for booking writers (also in DM 3.1), per transaction:
--   appointment row (an UPDATE of an existing appointment, or the seat triggers' FOR UPDATE)
--   -> therapist key -> room key (appointment_lock_keys)
--   -> client keys, ascending (lfh.lock_booking_clients, which participant_lock_keys and appointment_sync call)
-- Enforced here, not left to API habit: a new client key below one this transaction already holds is refused
-- (55000), and so is a new therapist or room key while a client key is held. A key already held is re-entrant
-- and passes. So a write of two or more seats calls lfh.lock_booking_clients(<all its clients>) first, or writes
-- the seats in ascending key order. Not enforced: the order of several therapist or room keys; the API writes
-- one appointment per transaction, and a future series booking (WAITING §16.30) must take its therapist keys in
-- ascending order before its first insert. Auth paths (app_user row first, ADR 0015) take none of these keys.
-- What the keys do not cover (DM 3.1, 3.2a): a status UPDATE of a row that stays live (a seat or appointment moving
-- pending -> confirmed) takes no key but re-checks the exclusion, and the AFTER rule checks run after the key is
-- taken; in such a narrow window a 40P01 is still possible, and 3.2a's one retry covers every booking write.
-- The triggers are named y_ so they run after the BEFORE guards and rule checks: those refusals never queue.

-- The client keys, ascending, and the one order check for them. Called by the API before a write of two or more
-- seats (EXECUTE for lfh_app), by participant_lock_keys for one seat, and by appointment_sync for all of an
-- appointment's live seats.
CREATE FUNCTION lfh.lock_booking_clients(p_client_ids uuid[]) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_kind constant integer := hashtext('lfh.booking_key.client');
  v_key  integer;
  v_held boolean;
  v_above boolean;
BEGIN
  FOR v_key IN SELECT DISTINCT hashtext(c::text) FROM unnest(p_client_ids) c WHERE c IS NOT NULL ORDER BY 1 LOOP
    SELECT coalesce(bool_or(l.objid::integer = v_key), false), coalesce(bool_or(l.objid::integer > v_key), false)
    INTO v_held, v_above
    FROM pg_catalog.pg_locks l
    WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted
      AND l.objsubid = 2 AND l.classid::integer = v_kind;
    CONTINUE WHEN v_held;
    IF v_above THEN
      RAISE EXCEPTION 'booking client keys out of order (DM 3.1)'
        USING ERRCODE = '55000', HINT = 'call lfh.lock_booking_clients() with every client before the first seat write';
    END IF;
    PERFORM pg_advisory_xact_lock(v_kind, v_key);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION lfh.lock_booking_clients(uuid[]) FROM PUBLIC;
-- Granted with the function, not in 0007: participant_lock_keys runs as the writer and calls it, so every seat
-- write by lfh_app needs it (like the 0002 actor helpers, which also keep their grant through 0007's undo).
GRANT EXECUTE ON FUNCTION lfh.lock_booking_clients(uuid[]) TO lfh_app;

CREATE FUNCTION lfh.appointment_lock_keys() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_t integer;
  v_r integer;
  v_client_held boolean;
  v_t_held boolean;
  v_r_held boolean;
BEGIN
  IF NEW.status <> 'cancelled'
     AND (TG_OP = 'INSERT' OR OLD.status = 'cancelled'
          OR NEW.slot IS DISTINCT FROM OLD.slot
          OR NEW.therapist_id IS DISTINCT FROM OLD.therapist_id
          OR NEW.room_id IS DISTINCT FROM OLD.room_id) THEN
    v_t := hashtext(NEW.therapist_id::text);
    v_r := hashtext(NEW.room_id::text);   -- NULL online
    SELECT coalesce(bool_or(l.classid::integer = hashtext('lfh.booking_key.client')), false),
           coalesce(bool_or(l.classid::integer = hashtext('lfh.booking_key.therapist') AND l.objid::integer = v_t), false),
           coalesce(bool_or(l.classid::integer = hashtext('lfh.booking_key.room') AND l.objid::integer = v_r), false)
    INTO v_client_held, v_t_held, v_r_held
    FROM pg_catalog.pg_locks l
    WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted AND l.objsubid = 2;
    IF v_client_held AND (NOT v_t_held OR (v_r IS NOT NULL AND NOT v_r_held)) THEN
      RAISE EXCEPTION 'booking keys out of order (DM 3.1): therapist or room key after a client key'
        USING ERRCODE = '55000';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('lfh.booking_key.therapist'), v_t);
    IF v_r IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtext('lfh.booking_key.room'), v_r);
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_lock_keys() FROM PUBLIC;
CREATE TRIGGER y_lock_appointment_keys BEFORE INSERT OR UPDATE ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_lock_keys();

-- Appointment rules (DM 3.3). SECURITY DEFINER: reads therapist and room rules whatever the writer sees.
CREATE FUNCTION lfh.appointment_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt lfh.booking_type;
BEGIN
  SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;

  -- Class columns and 'tentative' only for class types.
  IF v_bt.is_class <> (NEW.class_capacity IS NOT NULL)
     OR (NEW.status = 'tentative' AND NOT v_bt.is_class) THEN
    RAISE EXCEPTION 'class fields only for class booking types' USING ERRCODE = 'LF013';
  END IF;

  -- A status-only change (confirm, cancel, complete) doesn't re-run the booking rules, so a later edit of a
  -- booking type or of a therapist's types never blocks cancelling an old appointment.
  IF TG_OP = 'UPDATE'
     AND NEW.booking_type_id = OLD.booking_type_id AND NEW.mode = OLD.mode AND NEW.slot = OLD.slot
     AND NEW.therapist_id = OLD.therapist_id AND NEW.room_id IS NOT DISTINCT FROM OLD.room_id THEN
    RETURN NEW;
  END IF;

  IF NEW.mode = 'online' AND NOT v_bt.online_allowed THEN
    RAISE EXCEPTION 'online not allowed for this booking type' USING ERRCODE = 'LF002';
  END IF;
  IF NEW.mode = 'face_to_face' AND NOT v_bt.face_to_face_allowed THEN
    RAISE EXCEPTION 'face-to-face not allowed for this booking type' USING ERRCODE = 'LF002';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM lfh.therapist_booking_type t
                 WHERE t.therapist_id = NEW.therapist_id
                   AND t.booking_type_id = NEW.booking_type_id AND t.is_active) THEN
    RAISE EXCEPTION 'therapist does not deliver this booking type' USING ERRCODE = 'LF009';
  END IF;

  IF NEW.room_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM lfh.booking_type_room r WHERE r.booking_type_id = NEW.booking_type_id)
     AND NOT EXISTS (SELECT 1 FROM lfh.booking_type_room r
                     WHERE r.booking_type_id = NEW.booking_type_id AND r.room_id = NEW.room_id) THEN
    RAISE EXCEPTION 'room not suitable for this booking type' USING ERRCODE = 'LF014';
  END IF;

  -- Parent-only checks (SKILL.md §5.14). actor_role() is NULL for every login except lfh_app.
  IF lfh.actor_role() = 'parent' THEN
    IF NOT v_bt.is_active OR v_bt.rules_approved_at IS NULL
       OR NOT EXISTS (SELECT 1 FROM lfh.therapist t WHERE t.id = NEW.therapist_id AND t.is_active) THEN
      RAISE EXCEPTION 'booking type not yet open' USING ERRCODE = 'LF023';
    END IF;
    IF lower(NEW.slot) < now() + v_bt.min_lead_time OR lower(NEW.slot) > now() + v_bt.max_advance THEN
      RAISE EXCEPTION 'outside booking window' USING ERRCODE = 'LF005';
    END IF;
    IF NOT lfh.slot_within_availability(NEW.therapist_id, NEW.mode, NEW.slot) THEN
      RAISE EXCEPTION 'outside working hours or during time off' USING ERRCODE = 'LF010';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_rules_guard() FROM PUBLIC;
CREATE TRIGGER b_appointment_rules
  BEFORE INSERT OR UPDATE OF booking_type_id, mode, status, slot, therapist_id, room_id, class_capacity
  ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_rules_guard();

-- Confirmation needs set-up and a confirmed seat (non-class, DM 3.2); class capacity can't drop below the seats
-- taken (LF012). SECURITY DEFINER: counts every family's seats.
CREATE FUNCTION lfh.appointment_seat_checks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt        lfh.booking_type;
  v_confirmed integer;
  v_taken     integer;
BEGIN
  SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') AND NOT v_bt.is_class THEN
    SELECT count(*) INTO v_confirmed FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status = 'confirmed';
    IF NEW.setup_complete_at IS NULL OR v_confirmed < 1 THEN
      RAISE EXCEPTION 'appointment not set up or no confirmed seat' USING ERRCODE = 'LF011';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.class_capacity IS DISTINCT FROM OLD.class_capacity AND NEW.class_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_taken FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status IN ('pending', 'confirmed', 'attended', 'no_show');
    IF NEW.class_capacity < v_taken THEN
      RAISE EXCEPTION 'class capacity below the seats taken' USING ERRCODE = 'LF012';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_seat_checks() FROM PUBLIC;
CREATE TRIGGER c_appointment_seat_checks BEFORE INSERT OR UPDATE OF status, class_capacity ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_seat_checks();

-- Overridable appointment rules, AFTER so booking_override.appointment_id can reference the row (DM 3.3):
-- duration (on insert or when slot or mode changes) and the class minimum on the go decision (confirmed seats
-- only, WAITING §16.61).
CREATE FUNCTION lfh.appointment_override_checks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_bt        lfh.booking_type;
  v_expected  integer;
  v_confirmed integer;
BEGIN
  SELECT * INTO v_bt FROM lfh.booking_type WHERE id = NEW.booking_type_id;
  IF TG_OP = 'INSERT' OR NEW.slot IS DISTINCT FROM OLD.slot OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.override_rules IS DISTINCT FROM OLD.override_rules THEN
    v_expected := CASE NEW.mode WHEN 'online' THEN v_bt.duration_online_min ELSE v_bt.duration_face_to_face_min END;
    IF v_expected IS NULL OR upper(NEW.slot) - lower(NEW.slot) <> make_interval(mins => v_expected) THEN
      PERFORM lfh.check_override('duration', NEW.override_rules, NEW.rule_override_reason, NULL, NEW.id);
    END IF;
  END IF;
  IF v_bt.is_class AND NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') THEN
    SELECT count(*) INTO v_confirmed FROM lfh.appointment_participant
    WHERE appointment_id = NEW.id AND status = 'confirmed';
    IF v_confirmed < NEW.class_min_to_run THEN
      PERFORM lfh.check_override('class_min_to_run', NEW.override_rules, NEW.rule_override_reason, NULL, NEW.id);
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_override_checks() FROM PUBLIC;
CREATE TRIGGER appointment_overrides
  AFTER INSERT OR UPDATE OF slot, mode, status, override_rules ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_override_checks();

-- Sync (DM 1.6, 3.1): slot copy to seats; a cancelled appointment cancels its live seats; a switch to online
-- re-checks every live seat's consent; a switch to face-to-face deletes the override link (SKILL.md §7.12).
-- SECURITY DEFINER: reaches every family's rows.
CREATE FUNCTION lfh.appointment_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.slot IS DISTINCT FROM OLD.slot THEN
    -- Client keys of every live seat first, ascending (lock order in appointment_lock_keys): the seat UPDATE
    -- below visits rows in storage order, and two reschedules sharing two clients must not take them crosswise.
    PERFORM lfh.lock_booking_clients(ARRAY(
      SELECT p.client_id FROM lfh.appointment_participant p
      WHERE p.appointment_id = NEW.id AND p.status IN ('pending', 'confirmed', 'attended', 'no_show')));
    UPDATE lfh.appointment_participant SET slot = NEW.slot WHERE appointment_id = NEW.id;
  END IF;
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
    UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now()
    WHERE appointment_id = NEW.id AND status IN ('pending', 'confirmed', 'waitlisted');
  END IF;
  IF NEW.mode = 'online' AND OLD.mode <> 'online' AND EXISTS (
       SELECT 1 FROM lfh.appointment_participant p
       WHERE p.appointment_id = NEW.id AND p.status IN ('pending', 'confirmed', 'waitlisted')
         AND NOT EXISTS (SELECT 1 FROM lfh.telepractice_consent c
                         WHERE c.id = p.telepractice_consent_id AND c.client_id = p.client_id
                           AND c.booking_type_id = NEW.booking_type_id AND c.withdrawn_at IS NULL
                           AND c.consent_version = (SELECT s.current_consent_version FROM lfh.clinic_setting s))) THEN
    RAISE EXCEPTION 'telepractice consent required' USING ERRCODE = 'LF007';
  END IF;
  IF NEW.mode = 'face_to_face' AND OLD.mode <> 'face_to_face' THEN
    DELETE FROM lfh.meeting_link WHERE appointment_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_sync() FROM PUBLIC;
CREATE TRIGGER appointment_sync AFTER UPDATE OF slot, status, mode ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_sync();

-- An appointment a parent creates must have a live seat at commit (S4, LF024). Reads the creator's role from
-- app_user (data), not the session, so it holds whichever login commits.
CREATE FUNCTION lfh.appointment_needs_participant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF (SELECT u.role FROM lfh.app_user u WHERE u.id = NEW.created_by_user_id) = 'parent'
     AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant p
                     WHERE p.appointment_id = NEW.id AND p.status <> 'cancelled') THEN
    RAISE EXCEPTION 'appointment has no participant' USING ERRCODE = 'LF024';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.appointment_needs_participant() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER appointment_needs_participant
  AFTER INSERT ON lfh.appointment
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION lfh.appointment_needs_participant();

-- ---------------------------------------------------------------------------------------------------------
-- Participant (seat) triggers
-- ---------------------------------------------------------------------------------------------------------
-- Column guard (DM 3.6). SECURITY INVOKER on purpose.
CREATE FUNCTION lfh.participant_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role  text;
  v_bt    lfh.booking_type;
  v_appt  lfh.appointment;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  -- Overrides: office only (S11, LF017).
  IF (NEW.override_rules IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.override_rules ELSE '{}' END)
      OR NEW.rule_override_reason IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.rule_override_reason END))
     AND NOT lfh.is_office() THEN
    RAISE EXCEPTION 'only the clinic office can override a booking rule' USING ERRCODE = 'LF017';
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- The booker is the signed-in user, for every role (case 9; FR-30 on-behalf bookings show the staff user).
    IF NEW.booked_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
      RAISE EXCEPTION 'booked_by is the signed-in user' USING ERRCODE = 'LF018';
    END IF;
    -- The insert policy's own test, run here first: the definer triggers after this one (capacity LF001,
    -- rules) must never answer a probe of another family's appointment, so a refused row gets exactly the
    -- error RLS would give (case 1: not allowed looks like not found).
    IF NOT (CASE v_role
              WHEN 'parent' THEN lfh.can_see_client(NEW.client_id)
                                 AND NEW.guardian_id IS NOT DISTINCT FROM lfh.actor_guardian_id()
                                 AND lfh.parent_may_join_appointment(NEW.appointment_id)
              WHEN 'therapist' THEN EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = NEW.appointment_id
                                            AND a.therapist_id = lfh.actor_therapist_id())
                                    -- Caseload only (SKILL.md §4.2; ADR 0014 Decision 8); the new seat never counts.
                                    AND lfh.on_actors_caseload(NEW.client_id, NEW.id)
              ELSE coalesce(lfh.is_office(), false) END) THEN
      RAISE EXCEPTION 'new row violates row-level security policy for table "appointment_participant"'
        USING ERRCODE = '42501';
    END IF;
    -- Guardian finding 1 (Chief AI): a seat starts live or waitlisted, for every role. attended / no_show /
    -- cancelled are reached only by an UPDATE of a live seat, so the rules and capacity checks always run.
    IF NEW.status NOT IN ('pending', 'confirmed', 'waitlisted') THEN
      RAISE EXCEPTION 'a new seat is pending, confirmed or waitlisted' USING ERRCODE = 'LF018';
    END IF;
    -- The booking-type checks (waitlist only for classes, which status a parent may start with) run in the
    -- definer trigger participant_rules: here, under the parent's row-level security, the parent's own new
    -- appointment is not visible yet, so a lookup would return nothing and the check would fail open.
    IF v_role = 'parent' AND (NEW.session_number IS NOT NULL OR NEW.cancelled_at IS NOT NULL) THEN
      RAISE EXCEPTION 'parents may not set this' USING ERRCODE = 'LF018';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.booked_by_user_id IS DISTINCT FROM OLD.booked_by_user_id
     OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
     OR NEW.client_id IS DISTINCT FROM OLD.client_id THEN
    RAISE EXCEPTION 'the seat''s booker, appointment and client never change' USING ERRCODE = 'LF018';
  END IF;
  -- Attendance only on a live seat (guardian finding 1): never cancelled / waitlisted -> attended / no_show.
  IF NEW.status IN ('attended', 'no_show') AND NEW.status IS DISTINCT FROM OLD.status
     AND OLD.status NOT IN ('pending', 'confirmed', 'attended', 'no_show') THEN
    RAISE EXCEPTION 'attendance is recorded on a live seat' USING ERRCODE = 'LF018';
  END IF;
  IF v_role = 'parent' THEN
    SELECT * INTO v_appt FROM lfh.appointment WHERE id = OLD.appointment_id;
    SELECT * INTO v_bt FROM lfh.booking_type WHERE id = v_appt.booking_type_id;
    IF NOT (OLD.status IN ('pending', 'confirmed', 'waitlisted') AND NEW.status = 'cancelled')
       OR (to_jsonb(NEW) - '{status,cancelled_at,updated_at}'::text[])
          IS DISTINCT FROM (to_jsonb(OLD) - '{status,cancelled_at,updated_at}'::text[]) THEN
      RAISE EXCEPTION 'parents may only cancel a seat' USING ERRCODE = 'LF018';
    END IF;
    IF now() > coalesce(v_appt.class_cutoff_at, lower(v_appt.slot) - v_bt.cancel_window) THEN
      RAISE EXCEPTION 'inside cancellation window, please message the clinic' USING ERRCODE = 'LF006';
    END IF;
  ELSIF v_role = 'therapist' THEN
    -- Own appointments only (policy); only attendance and the session number (SKILL.md §5.28); never out of
    -- cancelled (guardian finding 1).
    IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'therapists can''t reopen a cancelled seat' USING ERRCODE = 'LF018';
    END IF;
    IF (to_jsonb(NEW) - '{status,session_number,updated_at}'::text[])
         IS DISTINCT FROM (to_jsonb(OLD) - '{status,session_number,updated_at}'::text[])
       OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('attended', 'no_show')) THEN
      RAISE EXCEPTION 'therapists record attendance and session numbers only' USING ERRCODE = 'LF018';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_participant BEFORE INSERT OR UPDATE ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_guard();

-- payment_required: copied from the booking type at insert whatever the statement sent, never changed after,
-- for every login (LF034; SKILL.md §5.23; WAITING §16.67: fixed at booking). Also keeps the slot copy (3.1).
-- SECURITY DEFINER: reads the appointment and booking type whatever the writer sees.
CREATE FUNCTION lfh.participant_set_copies() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  -- The slot copy always comes from the appointment, read under the appointment row lock (the same lock the
  -- capacity check takes, so lock order and mode match): no login can write its own slot copy, and a seat
  -- inserted while the appointment is being rescheduled copies the new slot (guardian finding 2).
  SELECT a.slot INTO NEW.slot FROM lfh.appointment a WHERE a.id = NEW.appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'appointment not found' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT b.requires_payment INTO NEW.payment_required
    FROM lfh.appointment a JOIN lfh.booking_type b ON b.id = a.booking_type_id
    WHERE a.id = NEW.appointment_id;
  ELSE
    IF NEW.payment_required IS DISTINCT FROM OLD.payment_required THEN
      RAISE EXCEPTION 'payment_required is fixed when the seat is booked' USING ERRCODE = 'LF034';
    END IF;
  END IF;
  -- Stamps for status changes (CHECKs need them).
  IF NEW.status = 'cancelled' AND (TG_OP = 'INSERT' OR OLD.status <> 'cancelled') THEN
    NEW.cancelled_at := coalesce(NEW.cancelled_at, now());
  END IF;
  IF NEW.status = 'waitlisted' AND (TG_OP = 'INSERT' OR OLD.status <> 'waitlisted') THEN
    NEW.waitlisted_at := coalesce(NEW.waitlisted_at, now());
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_set_copies() FROM PUBLIC;
CREATE TRIGGER a_set_participant_copies BEFORE INSERT OR UPDATE ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_set_copies();

-- The confirm gate (DM 3.11; SKILL.md §5.18, §5.23; case 16). Every login and every role, including lfh_owner
-- inside other definer functions: no current_user bypass and no override. override_rules and
-- rule_override_reason are deliberately not read.
CREATE FUNCTION lfh.participant_payment_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.payment_required
     AND NEW.status IN ('confirmed', 'attended', 'no_show')
     AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('confirmed', 'attended', 'no_show'))
     AND NOT EXISTS (SELECT 1 FROM lfh.payment p
                     WHERE p.participant_id = NEW.id AND p.status = 'approved') THEN
    RAISE EXCEPTION 'seat needs an approved payment' USING ERRCODE = 'LF031';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_payment_gate() FROM PUBLIC;
CREATE TRIGGER b_participant_payment_gate BEFORE INSERT OR UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_payment_gate();

-- Capacity (DM 3.2). Locks the appointment row so parallel seat requests queue. SECURITY DEFINER: under a
-- parent's RLS the count would see only that family's seats.
CREATE FUNCTION lfh.participant_capacity_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt  lfh.appointment;
  v_bt    lfh.booking_type;
  v_cap   integer;
  v_taken integer;
BEGIN
  IF NEW.status NOT IN ('pending', 'confirmed') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('pending', 'confirmed', 'attended', 'no_show') THEN
    RETURN NEW;                               -- already held a seat; no new seat taken
  END IF;
  SELECT * INTO v_appt FROM lfh.appointment WHERE id = NEW.appointment_id FOR UPDATE;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;
  v_cap := coalesce(v_appt.class_capacity, v_bt.max_clients);
  SELECT count(*) INTO v_taken
  FROM lfh.appointment_participant
  WHERE appointment_id = NEW.appointment_id
    AND status IN ('pending', 'confirmed', 'attended', 'no_show')
    AND id <> NEW.id;
  IF v_taken + 1 > v_cap THEN
    RAISE EXCEPTION 'appointment is full' USING ERRCODE = 'LF001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_capacity_guard() FROM PUBLIC;
CREATE TRIGGER d_participant_capacity BEFORE INSERT OR UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_capacity_guard();

-- Client write key (DM 3.1 "Concurrent booking writers"; SKILL.md §6.3, §6.11; case 7). Same reason and the same
-- one lock order as appointment_lock_keys: a seat that enters participant_client_no_overlap (a new live seat, a
-- seat made live again, a live seat whose slot copy moves, or, defence in depth, whose client changes) first
-- takes the client's key through lfh.lock_booking_clients(), so two bookings of one child queue and the loser
-- gets 23P01. A key below one already held is refused there (55000): a write of two or more seats takes all its
-- client keys first. Runs after participant_set_copies and the capacity check, which hold the appointment row,
-- so the order is appointment row -> client key. SECURITY INVOKER: reads only NEW and OLD. Named y_ so the
-- BEFORE refusals never queue.
CREATE FUNCTION lfh.participant_lock_keys() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.status IN ('pending', 'confirmed', 'attended', 'no_show')
     AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('pending', 'confirmed', 'attended', 'no_show')
          OR NEW.slot IS DISTINCT FROM OLD.slot
          OR NEW.client_id IS DISTINCT FROM OLD.client_id) THEN
    PERFORM lfh.lock_booking_clients(ARRAY[NEW.client_id]);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_lock_keys() FROM PUBLIC;
CREATE TRIGGER y_lock_participant_keys BEFORE INSERT OR UPDATE ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_lock_keys();

-- Participant rules (DM 3.4). AFTER, so override rows can reference the seat. SECURITY DEFINER.
CREATE FUNCTION lfh.participant_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_bt   lfh.booking_type;
  v_role text := lfh.actor_role();
  v_code text;
BEGIN
  -- Second layer for the therapist insert policy (SKILL.md §4.2; ADR 0014 Decision 8), first in this definer
  -- path so no rule below answers a probe: a therapist adds a seat only for a client already on their caseload,
  -- not counting this new seat (visible here, AFTER INSERT). Same error as row-level security.
  IF TG_OP = 'INSERT' AND v_role = 'therapist' AND NOT lfh.on_actors_caseload(NEW.client_id, NEW.id) THEN
    RAISE EXCEPTION 'new row violates row-level security policy for table "appointment_participant"'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.status NOT IN ('pending', 'confirmed', 'waitlisted') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_appt FROM lfh.appointment  WHERE id = NEW.appointment_id;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  IF v_appt.status IN ('cancelled', 'completed') AND (TG_OP = 'INSERT' OR OLD.status = 'cancelled') THEN
    RAISE EXCEPTION 'appointment is closed' USING ERRCODE = 'LF018';
  END IF;
  -- A waitlist exists only for classes, for every login (guardian finding 3): a waitlisted seat in a non-class
  -- appointment would hold the therapist's time without a seat.
  IF NEW.status = 'waitlisted' AND (TG_OP = 'INSERT' OR OLD.status <> 'waitlisted') AND NOT v_bt.is_class THEN
    RAISE EXCEPTION 'only a class has a waitlist' USING ERRCODE = 'LF018';
  END IF;
  -- A parent starts a seat as pending (or waitlisted in a class); confirmed only for a self-booked, unpaid type
  -- while the clinic lets parent bookings start confirmed (WAITING §16.24). Read here, where the type is
  -- always visible (was in participant_guard, where it failed open; found while fixing guardian finding 3).
  IF TG_OP = 'INSERT' AND v_role = 'parent'
     AND NOT (NEW.status IN ('pending', 'waitlisted')
              OR (NEW.status = 'confirmed' AND v_bt.booking_mode = 'parent_self_book' AND NOT v_bt.requires_payment
                  AND (SELECT s.parent_bookings_start_pending FROM lfh.clinic_setting s) IS FALSE)) THEN
    RAISE EXCEPTION 'parents may not set this' USING ERRCODE = 'LF018';
  END IF;

  -- 1. The seat's guardian has a confirmed link to the client. Never overridable.
  IF NOT EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                 WHERE l.guardian_id = NEW.guardian_id AND l.client_id = NEW.client_id
                   AND l.status = 'confirmed') THEN
    RAISE EXCEPTION 'guardian not linked to client' USING ERRCODE = 'LF022';
  END IF;

  -- 2. Who may book (parents only; staff may always book).
  IF v_role = 'parent' THEN
    v_code := lfh.rule_parent_may_book(NEW.client_id, v_bt.id, NEW.id);
    IF v_code = 'LF023' THEN
      RAISE EXCEPTION 'this booking type is booked by the clinic or not yet open' USING ERRCODE = 'LF023';
    ELSIF v_code = 'LF020' THEN
      RAISE EXCEPTION 'first session is booked by the clinic' USING ERRCODE = 'LF020';
    END IF;
    IF v_bt.booking_mode = 'parent_request' AND NEW.status = 'confirmed' THEN
      RAISE EXCEPTION 'parents can only request this booking type' USING ERRCODE = 'LF023';
    END IF;
  END IF;

  -- 3. Eligibility set by the therapist (Dyad "ready for dyad" included). Overridable, logged once.
  IF NOT lfh.rule_eligible(NEW.client_id, v_bt.id) THEN
    PERFORM lfh.check_override('eligibility', NEW.override_rules, NEW.rule_override_reason, NEW.id, NULL);
  END IF;

  -- 4. Prerequisite step (Initial Assessment done, AAC Screening completed). Overridable, logged once.
  IF NOT lfh.rule_prerequisite_done(NEW.client_id, v_bt.id) THEN
    PERFORM lfh.check_override('prerequisite', NEW.override_rules, NEW.rule_override_reason, NEW.id, NULL);
  END IF;

  -- 5. Age on the session date (Manila). Overridable, logged once.
  IF NOT lfh.rule_age_ok(NEW.client_id, v_bt.id, (lower(v_appt.slot) AT TIME ZONE 'Asia/Manila')::date) THEN
    PERFORM lfh.check_override('age', NEW.override_rules, NEW.rule_override_reason, NEW.id, NULL);
  END IF;

  -- 6. Online: in-force consent for this client and type at the current wording version. Never overridable.
  IF v_appt.mode = 'online' AND NOT EXISTS (
       SELECT 1 FROM lfh.telepractice_consent c
       WHERE c.id = NEW.telepractice_consent_id
         AND c.client_id = NEW.client_id
         AND c.booking_type_id = v_bt.id
         AND c.withdrawn_at IS NULL
         AND c.consent_version = (SELECT s.current_consent_version FROM lfh.clinic_setting s)) THEN
    RAISE EXCEPTION 'telepractice consent required' USING ERRCODE = 'LF007';
  END IF;

  -- 7. Dyad: clients from different families. Never overridable.
  IF v_bt.distinct_families_required AND EXISTS (
       SELECT 1 FROM lfh.appointment_participant p
       WHERE p.appointment_id = NEW.appointment_id AND p.id <> NEW.id
         AND p.status IN ('pending', 'confirmed')
         AND (p.guardian_id = NEW.guardian_id
              OR EXISTS (SELECT 1 FROM lfh.guardian_client_link l
                         WHERE l.client_id = p.client_id AND l.guardian_id = NEW.guardian_id
                           AND l.status = 'confirmed'))) THEN
    RAISE EXCEPTION 'dyad clients must come from different families' USING ERRCODE = 'LF021';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_rules_guard() FROM PUBLIC;
CREATE TRIGGER participant_rules
  AFTER INSERT OR UPDATE OF status, client_id, guardian_id, telepractice_consent_id, override_rules
  ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_rules_guard();

-- Appointment status follows seat status (DM 3.2a, F4, G2), steps done on attendance (1.4). SECURITY DEFINER.
CREATE FUNCTION lfh.participant_status_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_bt   lfh.booking_type;
BEGIN
  SELECT * INTO v_appt FROM lfh.appointment WHERE id = NEW.appointment_id FOR UPDATE;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  IF NOT v_bt.is_class AND v_appt.status NOT IN ('cancelled', 'completed') THEN
    -- 1. Set-up: the first time the appointment holds min_clients live seats (Dyad minimum checked here).
    IF v_appt.setup_complete_at IS NULL
       AND (SELECT count(*) FROM lfh.appointment_participant p
            WHERE p.appointment_id = v_appt.id AND p.status IN ('pending', 'confirmed')) >= v_bt.min_clients THEN
      UPDATE lfh.appointment SET setup_complete_at = now() WHERE id = v_appt.id;
      v_appt.setup_complete_at := now();
    END IF;
    -- 2. Follow (G2): a set-up appointment still pending is confirmed as soon as ANY seat is confirmed.
    IF v_appt.status = 'pending' AND v_appt.setup_complete_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM lfh.appointment_participant p
                   WHERE p.appointment_id = v_appt.id AND p.status = 'confirmed') THEN
      UPDATE lfh.appointment SET status = 'confirmed' WHERE id = v_appt.id;   -- runs the 3.2 check
    END IF;
    -- 3. Single-client: cancelling the only seat cancels the appointment.
    IF v_bt.max_clients = 1 AND NEW.status = 'cancelled' AND (TG_OP = 'INSERT' OR OLD.status <> 'cancelled')
       AND NOT EXISTS (SELECT 1 FROM lfh.appointment_participant p
                       WHERE p.appointment_id = v_appt.id AND p.status <> 'cancelled') THEN
      UPDATE lfh.appointment
      SET status = 'cancelled',
          cancellation_reason = CASE WHEN lfh.actor_role() = 'parent' THEN 'parent_request'::lfh.cancellation_reason
                                     ELSE 'other'::lfh.cancellation_reason END
      WHERE id = v_appt.id;
    END IF;
  END IF;

  -- Attendance completes the step (prerequisite gate) and an AAC screening request.
  IF NEW.status = 'attended' AND (TG_OP = 'INSERT' OR OLD.status <> 'attended') THEN
    INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, participant_id, marked_by_user_id)
    VALUES (NEW.client_id, v_bt.id, 'attended_appointment', NEW.id, coalesce(lfh.actor_id(), NEW.booked_by_user_id))
    ON CONFLICT DO NOTHING;
    UPDATE lfh.aac_screening_request SET status = 'completed'
    WHERE screening_appointment_id = v_appt.id AND client_id = NEW.client_id AND status = 'scheduled';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.participant_status_sync() FROM PUBLIC;
CREATE TRIGGER participant_status_sync AFTER INSERT OR UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.participant_status_sync();

-- ---------------------------------------------------------------------------------------------------------
-- Steps, consent, meeting links, screening: guards
-- ---------------------------------------------------------------------------------------------------------
-- From a login, only staff "assessment done" rows (attended_appointment rows come from the sync trigger).
CREATE FUNCTION lfh.step_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app' AND (TG_OP = 'UPDATE' OR NEW.source <> 'marked_by_staff'
                                   OR NEW.marked_by_user_id IS DISTINCT FROM lfh.actor_id()) THEN
    RAISE EXCEPTION 'only a staff "step done" row, by the signed-in user' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.step_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_step BEFORE INSERT OR UPDATE ON lfh.client_step_done
  FOR EACH ROW EXECUTE FUNCTION lfh.step_guard();

CREATE FUNCTION lfh.consent_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  v_role := lfh.actor_role();
  IF TG_OP = 'INSERT' THEN
    IF NEW.recorded_by_user_id IS DISTINCT FROM lfh.actor_id() OR NEW.withdrawn_at IS NOT NULL
       OR NEW.method <> (CASE WHEN v_role = 'parent' THEN 'portal' ELSE 'recorded_by_staff' END)::lfh.consent_method THEN
      RAISE EXCEPTION 'consent is recorded by the signed-in user with the matching method' USING ERRCODE = 'LF018';
    END IF;
  ELSIF OLD.withdrawn_at IS NOT NULL
        OR (to_jsonb(NEW) - '{withdrawn_at,updated_at}'::text[]) <> (to_jsonb(OLD) - '{withdrawn_at,updated_at}'::text[]) THEN
    RAISE EXCEPTION 'a consent can only be withdrawn, once' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.consent_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_consent BEFORE INSERT OR UPDATE ON lfh.telepractice_consent
  FOR EACH ROW EXECUTE FUNCTION lfh.consent_guard();

-- Only approved wording can be consented to. SECURITY DEFINER (reads another table).
CREATE FUNCTION lfh.consent_version_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lfh.telepractice_consent_text t
                 WHERE t.version = NEW.consent_version AND t.approved_at IS NOT NULL) THEN
    RAISE EXCEPTION 'consent wording not approved' USING ERRCODE = 'LF007';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.consent_version_check() FROM PUBLIC;
CREATE TRIGGER b_consent_version BEFORE INSERT OR UPDATE OF consent_version ON lfh.telepractice_consent
  FOR EACH ROW EXECUTE FUNCTION lfh.consent_version_check();

CREATE TRIGGER a_guard_updated_by BEFORE INSERT OR UPDATE ON lfh.meeting_link
  FOR EACH ROW EXECUTE FUNCTION lfh.updated_by_guard();

-- From lfh_app, the meeting_link policy's own test runs first (guardian finding 10), so the definer check below
-- never answers for another therapist's appointment: a refused row gets exactly the error RLS would give.
-- SECURITY INVOKER on purpose (the appointment lookup runs under the caller's row-level security, like the
-- policy's). Calls 0007 helpers, resolved at run time. Internal, no grant.
CREATE FUNCTION lfh.meeting_link_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' OR coalesce(lfh.is_office(), false) THEN
    RETURN NEW;
  END IF;
  IF NOT (lfh.actor_role() IS NOT DISTINCT FROM 'therapist'
          AND (NEW.therapist_id IS NOT DISTINCT FROM lfh.actor_therapist_id()
               OR EXISTS (SELECT 1 FROM lfh.appointment a WHERE a.id = NEW.appointment_id
                          AND a.therapist_id = lfh.actor_therapist_id()))) THEN
    RAISE EXCEPTION 'new row violates row-level security policy for table "meeting_link"' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.meeting_link_scope() FROM PUBLIC;
CREATE TRIGGER a_guard_meeting_link_scope BEFORE INSERT OR UPDATE ON lfh.meeting_link
  FOR EACH ROW EXECUTE FUNCTION lfh.meeting_link_scope();

-- An override link only for an online appointment (DM 1.8). SECURITY DEFINER (reads appointment).
CREATE FUNCTION lfh.meeting_link_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.appointment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM lfh.appointment a WHERE a.id = NEW.appointment_id AND a.mode = 'online') THEN
    RAISE EXCEPTION 'an override link needs an online appointment' USING ERRCODE = 'LF002';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.meeting_link_check() FROM PUBLIC;
CREATE TRIGGER b_meeting_link_check BEFORE INSERT OR UPDATE OF appointment_id ON lfh.meeting_link
  FOR EACH ROW EXECUTE FUNCTION lfh.meeting_link_check();

CREATE FUNCTION lfh.screening_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' OR lfh.is_office() THEN
    RETURN NEW;
  END IF;
  IF lfh.actor_role() = 'parent' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.submitted_by_user_id IS DISTINCT FROM lfh.actor_id() OR NEW.status <> 'submitted'
         OR NEW.screening_appointment_id IS NOT NULL OR NEW.handled_by_user_id IS NOT NULL THEN
        RAISE EXCEPTION 'parents may only submit a request' USING ERRCODE = 'LF018';
      END IF;
      RETURN NEW;
    END IF;
    IF OLD.status IN ('submitted', 'under_review') AND NEW.status = 'withdrawn'
       AND (to_jsonb(NEW) - '{status,updated_at}'::text[]) = (to_jsonb(OLD) - '{status,updated_at}'::text[]) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'may not change this screening request' USING ERRCODE = 'LF018';
END $$;
REVOKE ALL ON FUNCTION lfh.screening_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_screening BEFORE INSERT OR UPDATE ON lfh.aac_screening_request
  FOR EACH ROW EXECUTE FUNCTION lfh.screening_guard();

-- The screening appointment is an aac_screening appointment (DM 1.7). SECURITY DEFINER.
CREATE FUNCTION lfh.screening_appointment_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.screening_appointment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM lfh.appointment a JOIN lfh.booking_type b ON b.id = a.booking_type_id
       WHERE a.id = NEW.screening_appointment_id AND b.code = 'aac_screening') THEN
    RAISE EXCEPTION 'the screening appointment must be an AAC screening' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.screening_appointment_check() FROM PUBLIC;
CREATE TRIGGER b_screening_appointment BEFORE INSERT OR UPDATE OF screening_appointment_id ON lfh.aac_screening_request
  FOR EACH ROW EXECUTE FUNCTION lfh.screening_appointment_check();

-- ---------------------------------------------------------------------------------------------------------
-- Payment triggers (DM 3.11)
-- ---------------------------------------------------------------------------------------------------------
-- From lfh_app, the insert policy's test runs first, so the definer upload checks below (LF030/LF032) never
-- answer a probe of another family's seat: a refused row gets exactly the error RLS would give (case 15).
-- SECURITY INVOKER on purpose.
CREATE FUNCTION lfh.payment_insert_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user = 'lfh_app'
     AND NOT (lfh.actor_role() IS NOT DISTINCT FROM 'parent'
              AND NEW.uploaded_by_user_id IS NOT DISTINCT FROM lfh.actor_id()
              AND lfh.parent_may_pay_seat(NEW.participant_id)) THEN
    RAISE EXCEPTION 'new row violates row-level security policy for table "payment"' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.payment_insert_scope() FROM PUBLIC;
CREATE TRIGGER a_guard_payment_insert BEFORE INSERT ON lfh.payment
  FOR EACH ROW EXECUTE FUNCTION lfh.payment_insert_scope();

-- Upload checks, every login. SECURITY DEFINER: counts every row of the seat, also rows the caller can't see.
CREATE FUNCTION lfh.payment_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_seat lfh.appointment_participant;
BEGIN
  -- Lock order appointment -> seat (3.2a): parallel uploads for one seat queue here.
  SELECT a.* INTO v_appt FROM lfh.appointment a
    JOIN lfh.appointment_participant p ON p.appointment_id = a.id
    WHERE p.id = NEW.participant_id FOR UPDATE OF a;
  SELECT * INTO v_seat FROM lfh.appointment_participant WHERE id = NEW.participant_id FOR UPDATE;

  IF NEW.status <> 'submitted' OR NEW.reviewed_by_user_id IS NOT NULL OR NEW.reviewed_at IS NOT NULL
     OR NEW.reject_reason IS NOT NULL OR NEW.withdrawn_at IS NOT NULL OR NEW.image_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'a new payment starts as submitted' USING ERRCODE = 'LF034';
  END IF;
  IF NOT v_seat.payment_required OR v_seat.status <> 'pending' OR v_appt.status = 'cancelled'
     OR EXISTS (SELECT 1 FROM lfh.payment WHERE participant_id = NEW.participant_id AND status = 'approved') THEN
    RAISE EXCEPTION 'this seat cannot take a payment' USING ERRCODE = 'LF032';
  END IF;
  -- Every status counts, also 'withdrawn' (WAITING §16.68; interim: a withdrawn proof counts).
  IF (SELECT count(*) FROM lfh.payment WHERE participant_id = NEW.participant_id) >= 3 THEN
    RAISE EXCEPTION 'three proofs already sent for this seat' USING ERRCODE = 'LF030';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.payment_insert_guard() FROM PUBLIC;
CREATE TRIGGER b_payment_insert_guard BEFORE INSERT ON lfh.payment
  FOR EACH ROW EXECUTE FUNCTION lfh.payment_insert_guard();

-- Final states never change, for every login (LF034); the only later writes are retention / erasure (owner)
-- setting image_deleted_at or clearing reference_no. From lfh_app only a parent withdraws their own
-- submitted proof. Approve / reject happen only in approve_payment() / reject_payment() (owner rights).
-- SECURITY INVOKER on purpose (current_user tells the login apart from a definer function).
CREATE FUNCTION lfh.payment_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_owner_cols text[] := '{image_deleted_at,reference_no,updated_at}';
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.participant_id IS DISTINCT FROM OLD.participant_id
     OR NEW.uploaded_by_user_id IS DISTINCT FROM OLD.uploaded_by_user_id
     OR NEW.method IS DISTINCT FROM OLD.method OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a payment record can''t be changed' USING ERRCODE = 'LF034';
  END IF;
  IF current_user = 'lfh_owner'
     AND (to_jsonb(NEW) - v_owner_cols) = (to_jsonb(OLD) - v_owner_cols)
     AND (NEW.reference_no IS NULL OR NEW.reference_no = OLD.reference_no)
     AND (OLD.image_deleted_at IS NULL OR NEW.image_deleted_at = OLD.image_deleted_at) THEN
    RETURN NEW;                                   -- retention / erasure only
  END IF;
  IF OLD.status <> 'submitted' THEN
    RAISE EXCEPTION 'a reviewed or withdrawn payment can''t be changed' USING ERRCODE = 'LF034';
  END IF;
  IF current_user = 'lfh_app' THEN
    IF lfh.actor_role() IS DISTINCT FROM 'parent' OR OLD.uploaded_by_user_id IS DISTINCT FROM lfh.actor_id()
       OR NEW.status <> 'withdrawn'
       OR (to_jsonb(NEW) - '{status,withdrawn_at,updated_at}'::text[])
          <> (to_jsonb(OLD) - '{status,withdrawn_at,updated_at}'::text[]) THEN
      RAISE EXCEPTION 'only the uploader may withdraw a waiting proof' USING ERRCODE = 'LF034';
    END IF;
    RETURN NEW;
  END IF;
  IF current_user = 'lfh_owner' AND NEW.status IN ('approved', 'rejected', 'withdrawn')
     AND NEW.reference_no IS NOT DISTINCT FROM OLD.reference_no
     AND NEW.image_deleted_at IS NOT DISTINCT FROM OLD.image_deleted_at THEN
    RETURN NEW;                                   -- the definer review functions (and erasure withdrawing)
  END IF;
  RAISE EXCEPTION 'payment record can''t be changed this way' USING ERRCODE = 'LF034';
END $$;
REVOKE ALL ON FUNCTION lfh.payment_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_payment BEFORE UPDATE ON lfh.payment
  FOR EACH ROW EXECUTE FUNCTION lfh.payment_guard();

-- A payment inserted in a transaction has its image at commit (LF033). SECURITY DEFINER (reads payment_proof).
CREATE FUNCTION lfh.payment_needs_image() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lfh.payment_proof i WHERE i.payment_id = NEW.id) THEN
    RAISE EXCEPTION 'payment record without its image' USING ERRCODE = 'LF033';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.payment_needs_image() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER payment_needs_image
  AFTER INSERT ON lfh.payment
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION lfh.payment_needs_image();

-- An image is never replaced, for any login (no UPDATE grant either).
CREATE FUNCTION lfh.payment_proof_no_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'a payment image is never replaced' USING ERRCODE = 'LF034';
END $$;
REVOKE ALL ON FUNCTION lfh.payment_proof_no_update() FROM PUBLIC;
CREATE TRIGGER a_guard_payment_proof BEFORE UPDATE ON lfh.payment_proof
  FOR EACH ROW EXECUTE FUNCTION lfh.payment_proof_no_update();

-- ---------------------------------------------------------------------------------------------------------
-- Views: security_invoker, so the caller's grants and RLS apply (SKILL.md §4.14, DM 4.4).
-- ---------------------------------------------------------------------------------------------------------
-- Only confirmed seats count toward the minimum (WAITING §16.61).
CREATE VIEW lfh.play_group_class WITH (security_invoker = true) AS
SELECT a.id, a.booking_type_id, a.therapist_id, a.room_id, a.slot, a.status, a.revision,
       a.class_capacity, a.class_min_to_run, a.class_cutoff_at,
       count(p.id) FILTER (WHERE p.status IN ('pending', 'confirmed'))                       AS seats_taken,
       count(p.id) FILTER (WHERE p.status = 'confirmed')                                     AS seats_confirmed,
       a.class_capacity - count(p.id) FILTER (WHERE p.status IN ('pending', 'confirmed'))    AS seats_left,
       count(p.id) FILTER (WHERE p.status = 'waitlisted')                                    AS waitlist_count,
       count(p.id) FILTER (WHERE p.status = 'confirmed') < a.class_min_to_run                AS below_minimum,
       now() >= a.class_cutoff_at                                                            AS cutoff_passed,
       (count(p.id) FILTER (WHERE p.status = 'confirmed') < a.class_min_to_run
        AND now() >= a.class_cutoff_at AND a.status = 'tentative')                           AS needs_decision
FROM lfh.appointment a
LEFT JOIN lfh.appointment_participant p ON p.appointment_id = a.id
WHERE a.class_capacity IS NOT NULL
GROUP BY a.id;

CREATE VIEW lfh.client_ready_for_dyad WITH (security_invoker = true) AS
SELECT e.client_id, e.granted_by_user_id, e.granted_at
FROM lfh.client_eligibility e
JOIN lfh.booking_type b ON b.id = e.booking_type_id
WHERE b.code = 'social_dyad' AND e.revoked_at IS NULL;

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.13; ADR 0015 Decision 1). No automatic undo: appointments, seats,
-- overrides, steps, consent, screening requests and payment records hold history. If this deploy is bad:
-- restore the pre-deploy dump (SKILL.md §2.15); before Launch 2 opens, drop the empty database, run
-- infra/bootstrap.sql again and re-run the migrations. Tests rebuild a fresh database instead.
DO $$ BEGIN
  RAISE EXCEPTION '0005 has no automatic undo: see the recovery note in this migration (SKILL.md §12.13)';
END $$;
