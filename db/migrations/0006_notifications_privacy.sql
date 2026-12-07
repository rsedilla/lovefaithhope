-- migrate:up
-- 0006 outbox, enqueue triggers, preferences, push subscriptions, email issues, privacy requests (DM §10 item 6;
-- 1.9, 1.10, 3.7). RLS enabled on every table; no app grant before 0007. No SMS channel exists (SKILL.md §1.4).

CREATE TABLE lfh.notification (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  kind                   lfh.notification_kind NOT NULL,
  channel                lfh.notification_channel NOT NULL,
  recipient_user_id      uuid REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  recipient_guardian_id  uuid REFERENCES lfh.guardian (id) ON DELETE CASCADE,
  appointment_id         uuid REFERENCES lfh.appointment (id) ON DELETE CASCADE,
  appointment_revision   integer,
  participant_id         uuid REFERENCES lfh.appointment_participant (id) ON DELETE CASCADE,
  reminder_offset        interval,
  auth_code_id           uuid REFERENCES lfh.auth_code (id) ON DELETE SET NULL,
  link_id                uuid REFERENCES lfh.guardian_client_link (id) ON DELETE CASCADE,
  screening_request_id   uuid REFERENCES lfh.aac_screening_request (id) ON DELETE CASCADE,
  failed_notification_id uuid REFERENCES lfh.notification (id) ON DELETE CASCADE,
  payload                jsonb,           -- only {code, to}; never a link, name, fee or reference (§8.8, §7.8)
  not_before             timestamptz NOT NULL DEFAULT now(),
  status                 lfh.notification_status NOT NULL DEFAULT 'pending',
  attempts               smallint NOT NULL DEFAULT 0,
  next_attempt_at        timestamptz NOT NULL DEFAULT now(),
  locked_at              timestamptz,
  last_error_code        text,            -- provider code only, e.g. smtp_550, push_410
  provider_message_id    text,
  sent_at                timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_one_recipient CHECK (num_nonnulls(recipient_user_id, recipient_guardian_id) = 1),
  CONSTRAINT notification_staff_or_code CHECK (
    (kind IN ('verify_email_code', 'reset_password_code', 'set_password_code', 'change_email_code',
              'change_email_notice', 'staff_new_request', 'staff_class_below_minimum', 'staff_delivery_failed'))
    = (recipient_user_id IS NOT NULL)),
  CONSTRAINT notification_revision      CHECK ((appointment_id IS NULL) = (appointment_revision IS NULL)),
  CONSTRAINT notification_participant   CHECK (participant_id IS NULL OR appointment_id IS NOT NULL),
  CONSTRAINT notification_reminder      CHECK ((kind = 'reminder') = (reminder_offset IS NOT NULL)),
  CONSTRAINT notification_failed_ref    CHECK ((kind = 'staff_delivery_failed') = (failed_notification_id IS NOT NULL)),
  CONSTRAINT notification_one_key       CHECK (num_nonnulls(appointment_id, auth_code_id, link_id,
                                                            screening_request_id, failed_notification_id) <= 1),
  CONSTRAINT notification_class_key     CHECK (kind <> 'staff_class_below_minimum' OR appointment_id IS NOT NULL),
  CONSTRAINT notification_code_email    CHECK (channel = 'email' OR kind NOT IN ('verify_email_code',
                                               'reset_password_code', 'set_password_code', 'change_email_code',
                                               'change_email_notice')),
  CONSTRAINT notification_payload_keys  CHECK (payload IS NULL OR (jsonb_typeof(payload) = 'object'
                                               AND (payload - '{code,to}'::text[]) = '{}'::jsonb)),
  CONSTRAINT notification_payload_to    CHECK (payload IS NULL OR (payload ? 'to')
                                               = (kind IN ('change_email_code', 'change_email_notice'))),
  CONSTRAINT notification_code_payload  CHECK (status <> 'pending' OR payload IS NOT NULL OR kind NOT IN (
                                               'verify_email_code', 'reset_password_code', 'set_password_code',
                                               'change_email_code', 'change_email_notice')),
  CONSTRAINT notification_sent_clear    CHECK (status <> 'sent' OR payload IS NULL),
  CONSTRAINT notification_sent_at       CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  CONSTRAINT notification_error_code    CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z0-9_]{1,40}$'),
  CONSTRAINT notification_provider_id   CHECK (provider_message_id IS NULL OR length(provider_message_id) <= 200),
  CONSTRAINT notification_attempts      CHECK (attempts >= 0)
);
-- Unique keys (DM 3.7; SKILL.md §8.3). Every kind carries its key column (table CHECKs and policies).
CREATE UNIQUE INDEX notification_appt_once
  ON lfh.notification (appointment_id, appointment_revision, kind, reminder_offset,
                       participant_id, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE appointment_id IS NOT NULL;
CREATE UNIQUE INDEX notification_auth_code_once
  ON lfh.notification (auth_code_id, kind, channel) WHERE auth_code_id IS NOT NULL;
CREATE UNIQUE INDEX notification_link_once
  ON lfh.notification (link_id, kind, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE link_id IS NOT NULL;
CREATE UNIQUE INDEX notification_screening_once
  ON lfh.notification (screening_request_id, kind, channel, recipient_guardian_id, recipient_user_id)
  NULLS NOT DISTINCT WHERE screening_request_id IS NOT NULL;
CREATE UNIQUE INDEX notification_failed_once
  ON lfh.notification (failed_notification_id, kind, channel, recipient_user_id)
  WHERE failed_notification_id IS NOT NULL;
CREATE INDEX notification_due        ON lfh.notification (next_attempt_at) WHERE status = 'pending';
CREATE INDEX notification_sending    ON lfh.notification (locked_at) WHERE status = 'sending';
CREATE INDEX notification_failed     ON lfh.notification (created_at) WHERE status = 'failed';
CREATE INDEX notification_rcpt_user  ON lfh.notification (recipient_user_id);
CREATE INDEX notification_rcpt_guard ON lfh.notification (recipient_guardian_id);
CREATE INDEX notification_seat       ON lfh.notification (participant_id);
CREATE INDEX notification_auth_code  ON lfh.notification (auth_code_id);
CREATE INDEX notification_link       ON lfh.notification (link_id);
CREATE INDEX notification_screening  ON lfh.notification (screening_request_id);
CREATE INDEX notification_created    ON lfh.notification (created_at);
ALTER TABLE lfh.notification ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.notification_preference (
  user_id        uuid PRIMARY KEY REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  push_enabled   boolean NOT NULL DEFAULT false,      -- opt-in (SKILL.md §8.21); no email switch, no SMS
  push_reminders boolean NOT NULL DEFAULT true,
  push_changes   boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lfh.notification_preference ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.push_subscription (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id         uuid NOT NULL REFERENCES lfh.app_user (id) ON DELETE CASCADE,
  session_id_hash bytea NOT NULL REFERENCES lfh.user_session (id_hash) ON DELETE CASCADE,
  endpoint        text NOT NULL,
  p256dh          text NOT NULL,
  auth_secret     text NOT NULL,
  device_label    text,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  failure_count   smallint NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT push_endpoint_https CHECK (endpoint ~ '^https://' AND length(endpoint) <= 1000),
  CONSTRAINT push_keys_len       CHECK (length(p256dh) <= 200 AND length(auth_secret) <= 100),
  CONSTRAINT push_device_len     CHECK (device_label IS NULL OR length(device_label) <= 120),
  CONSTRAINT push_failures       CHECK (failure_count >= 0)
);
CREATE UNIQUE INDEX push_endpoint_key ON lfh.push_subscription (endpoint);
CREATE INDEX        push_user         ON lfh.push_subscription (user_id);
CREATE INDEX        push_session      ON lfh.push_subscription (session_id_hash);
ALTER TABLE lfh.push_subscription ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.email_delivery_issue (
  email         text PRIMARY KEY,
  issue         lfh.email_issue NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  event_count   integer NOT NULL DEFAULT 1,
  CONSTRAINT email_issue_lower CHECK (email = lower(email) AND position('@' in email) > 1),
  CONSTRAINT email_issue_count CHECK (event_count >= 1)
);
ALTER TABLE lfh.email_delivery_issue ENABLE ROW LEVEL SECURITY;

CREATE TABLE lfh.privacy_request (
  id                          uuid PRIMARY KEY DEFAULT uuidv7(),
  kind                        lfh.privacy_request_kind NOT NULL,
  guardian_id                 uuid REFERENCES lfh.guardian (id) ON DELETE SET NULL,
  requested_by_user_id        uuid REFERENCES lfh.app_user (id) ON DELETE SET NULL,
  received_at                 timestamptz NOT NULL DEFAULT now(),
  identity_checked_by_user_id uuid REFERENCES lfh.app_user (id) ON DELETE RESTRICT,
  status                      lfh.privacy_request_status NOT NULL DEFAULT 'received',
  outcome_code                lfh.privacy_outcome,                  -- NEEDS COUNSEL REVIEW
  completed_at                timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT privacy_outcome_pair   CHECK ((status IN ('completed', 'refused')) = (outcome_code IS NOT NULL)),
  CONSTRAINT privacy_completed_pair CHECK ((status IN ('completed', 'refused')) = (completed_at IS NOT NULL))
);
CREATE INDEX privacy_guardian     ON lfh.privacy_request (guardian_id);
CREATE INDEX privacy_requested_by ON lfh.privacy_request (requested_by_user_id);
CREATE INDEX privacy_checked_by   ON lfh.privacy_request (identity_checked_by_user_id);
CREATE INDEX privacy_open         ON lfh.privacy_request (received_at) WHERE status <> 'completed';
ALTER TABLE lfh.privacy_request ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.notification            FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.notification_preference FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.push_subscription       FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
CREATE TRIGGER z_set_updated_at BEFORE UPDATE ON lfh.privacy_request         FOR EACH ROW EXECUTE FUNCTION lfh.set_updated_at();
-- Change log: privacy_request only (outbox, preferences, push and email issues are operational, DM 1.11).
CREATE TRIGGER zz_change_log AFTER INSERT OR UPDATE OR DELETE ON lfh.privacy_request FOR EACH ROW EXECUTE FUNCTION audit.log_change();

-- ---------------------------------------------------------------------------------------------------------
-- Outbox guards. Internal, no grant.
-- ---------------------------------------------------------------------------------------------------------
-- staff_delivery_failed must point at a failed row that is not itself a staff_delivery_failed (M1, draft 3.3 L3).
-- SECURITY DEFINER (owner rights, so the answer never depends on the writer's grants and RLS). It looks up the
-- referenced row only for lfh_worker (the only login a policy lets write this kind) and lfh_owner (migrations,
-- tests), testing session_user (inside a definer function current_user is always lfh_owner). Any other login
-- gets 23514 without a lookup, so the error can't tell whether some outbox row exists or has failed.
CREATE FUNCTION lfh.notification_failed_ref_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF NEW.failed_notification_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF session_user NOT IN ('lfh_worker', 'lfh_owner') THEN
    RAISE EXCEPTION 'failed_notification_id not allowed' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM lfh.notification n
                 WHERE n.id = NEW.failed_notification_id
                   AND n.status = 'failed' AND n.kind <> 'staff_delivery_failed') THEN
    RAISE EXCEPTION 'failed_notification_id must name a failed notice' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.notification_failed_ref_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_notification_failed_ref BEFORE INSERT ON lfh.notification
  FOR EACH ROW EXECUTE FUNCTION lfh.notification_failed_ref_guard();

-- The worker may only clear a payload, never write one (DM 4.6). SECURITY INVOKER on purpose.
CREATE FUNCTION lfh.notification_payload_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_owner' AND NEW.payload IS NOT NULL AND NEW.payload IS DISTINCT FROM OLD.payload THEN
    RAISE EXCEPTION 'a payload can only be cleared' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.notification_payload_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_notification_payload BEFORE UPDATE ON lfh.notification
  FOR EACH ROW EXECUTE FUNCTION lfh.notification_payload_guard();

CREATE FUNCTION lfh.privacy_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF current_user <> 'lfh_app' THEN
    RETURN NEW;
  END IF;
  IF lfh.actor_role() = 'parent' THEN
    IF TG_OP = 'UPDATE' OR NEW.requested_by_user_id IS DISTINCT FROM lfh.actor_id() OR NEW.status <> 'received'
       OR NEW.identity_checked_by_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'parents may only file a request' USING ERRCODE = 'LF018';
    END IF;
  ELSIF NEW.identity_checked_by_user_id IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.identity_checked_by_user_id END)
        AND NEW.identity_checked_by_user_id IS DISTINCT FROM lfh.actor_id() THEN
    RAISE EXCEPTION 'identity_checked_by is the checking office user' USING ERRCODE = 'LF018';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lfh.privacy_guard() FROM PUBLIC;
CREATE TRIGGER a_guard_privacy BEFORE INSERT OR UPDATE ON lfh.privacy_request
  FOR EACH ROW EXECUTE FUNCTION lfh.privacy_guard();

-- ---------------------------------------------------------------------------------------------------------
-- Enqueue (DM 3.7; SKILL.md §8.2-8.4, §15.9). Internal SECURITY DEFINER helpers and triggers: a parent's
-- transaction has no INSERT on notification, and a trigger can't forget a notice. ON CONFLICT DO NOTHING
-- against the unique keys makes a repeated write a no-op. No grant to any login.
-- ---------------------------------------------------------------------------------------------------------
-- One email row always, plus a push row when the recipient opted in (and the kind's switch is on).
CREATE FUNCTION lfh.enqueue_one(p_kind lfh.notification_kind, p_user_id uuid, p_guardian_id uuid,
                                p_appointment_id uuid, p_revision integer, p_participant_id uuid,
                                p_reminder_offset interval, p_link_id uuid, p_screening_id uuid,
                                p_not_before timestamptz)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_push_user uuid := coalesce(p_user_id, (SELECT g.user_id FROM lfh.guardian g WHERE g.id = p_guardian_id));
BEGIN
  INSERT INTO lfh.notification (kind, channel, recipient_user_id, recipient_guardian_id, appointment_id,
                                appointment_revision, participant_id, reminder_offset, link_id,
                                screening_request_id, not_before, next_attempt_at)
  VALUES (p_kind, 'email', p_user_id, p_guardian_id, p_appointment_id, p_revision, p_participant_id,
          p_reminder_offset, p_link_id, p_screening_id, p_not_before, p_not_before)
  ON CONFLICT DO NOTHING;
  IF v_push_user IS NOT NULL AND EXISTS (
       SELECT 1 FROM lfh.notification_preference np
       WHERE np.user_id = v_push_user AND np.push_enabled
         AND CASE WHEN p_kind = 'reminder' THEN np.push_reminders ELSE np.push_changes END) THEN
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, recipient_guardian_id, appointment_id,
                                  appointment_revision, participant_id, reminder_offset, link_id,
                                  screening_request_id, not_before, next_attempt_at)
    VALUES (p_kind, 'push', p_user_id, p_guardian_id, p_appointment_id, p_revision, p_participant_id,
            p_reminder_offset, p_link_id, p_screening_id, p_not_before, p_not_before)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_one(lfh.notification_kind, uuid, uuid, uuid, integer, uuid, interval, uuid, uuid, timestamptz) FROM PUBLIC;

-- staff_new_request: every active coordinator; if there is none, every active admin (DM 3.7).
CREATE FUNCTION lfh.enqueue_staff_new_request(p_appointment_id uuid, p_revision integer, p_participant_id uuid,
                                              p_link_id uuid, p_screening_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_role lfh.user_role := CASE WHEN EXISTS (SELECT 1 FROM lfh.app_user
                                            WHERE role = 'coordinator' AND status = 'active')
                               THEN 'coordinator' ELSE 'admin' END;
  r      record;
BEGIN
  FOR r IN SELECT u.id FROM lfh.app_user u WHERE u.role = v_role AND u.status = 'active' ORDER BY u.id LOOP
    PERFORM lfh.enqueue_one('staff_new_request', r.id, NULL, p_appointment_id, p_revision, p_participant_id,
                            NULL, p_link_id, p_screening_id, now());
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_staff_new_request(uuid, integer, uuid, uuid, uuid) FROM PUBLIC;

-- One reminder per clinic_setting.reminder_offsets value, only when it is still in the future.
CREATE FUNCTION lfh.enqueue_reminders(p_appt lfh.appointment, p_participant_id uuid, p_guardian_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_offset interval;
BEGIN
  FOR v_offset IN SELECT unnest(s.reminder_offsets) FROM lfh.clinic_setting s LOOP
    IF lower(p_appt.slot) - v_offset > now() THEN
      PERFORM lfh.enqueue_one('reminder', NULL, p_guardian_id, p_appt.id, p_appt.revision, p_participant_id,
                              v_offset, NULL, NULL, lower(p_appt.slot) - v_offset);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_reminders(lfh.appointment, uuid, uuid) FROM PUBLIC;

-- Seat notices (booking_received, booking/seat_confirmed + reminders, seat_waitlisted, seat_offered,
-- appointment/class_cancelled) and staff_new_request for a seat a parent requested.
CREATE FUNCTION lfh.enqueue_participant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  v_appt lfh.appointment;
  v_bt   lfh.booking_type;
  v_kind lfh.notification_kind;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_appt FROM lfh.appointment  WHERE id = NEW.appointment_id;
  SELECT * INTO v_bt   FROM lfh.booking_type WHERE id = v_appt.booking_type_id;

  IF NEW.status = 'pending' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM lfh.enqueue_one('booking_received', NULL, NEW.guardian_id, v_appt.id, v_appt.revision, NEW.id,
                              NULL, NULL, NULL, now());
      IF lfh.actor_role() = 'parent' THEN
        PERFORM lfh.enqueue_staff_new_request(v_appt.id, v_appt.revision, NEW.id, NULL, NULL);
      END IF;
    ELSIF OLD.status = 'waitlisted' THEN
      PERFORM lfh.enqueue_one('seat_offered', NULL, NEW.guardian_id, v_appt.id, v_appt.revision, NEW.id,
                              NULL, NULL, NULL, now());
    END IF;
  ELSIF NEW.status = 'confirmed' THEN
    v_kind := CASE WHEN v_bt.max_clients = 1 AND NOT v_bt.is_class THEN 'booking_confirmed'
                   ELSE 'seat_confirmed' END;
    PERFORM lfh.enqueue_one(v_kind, NULL, NEW.guardian_id, v_appt.id, v_appt.revision, NEW.id,
                            NULL, NULL, NULL, now());
    PERFORM lfh.enqueue_reminders(v_appt, NEW.id, NEW.guardian_id);
  ELSIF NEW.status = 'waitlisted' THEN
    PERFORM lfh.enqueue_one('seat_waitlisted', NULL, NEW.guardian_id, v_appt.id, v_appt.revision, NEW.id,
                            NULL, NULL, NULL, now());
  ELSIF NEW.status = 'cancelled' AND TG_OP = 'UPDATE' THEN
    -- Pending notices for this seat (reminders, an unsent confirmation) are cancelled first.
    UPDATE lfh.notification SET status = 'cancelled', payload = NULL
    WHERE participant_id = NEW.id AND status = 'pending';
    v_kind := CASE WHEN v_bt.is_class AND v_appt.status = 'cancelled' THEN 'class_cancelled'
                   ELSE 'appointment_cancelled' END;
    PERFORM lfh.enqueue_one(v_kind, NULL, NEW.guardian_id, v_appt.id, v_appt.revision, NEW.id,
                            NULL, NULL, NULL, now());
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_participant() FROM PUBLIC;
CREATE TRIGGER enqueue_participant AFTER INSERT OR UPDATE OF status ON lfh.appointment_participant
  FOR EACH ROW EXECUTE FUNCTION lfh.enqueue_participant();

-- Appointment notices: reschedule (revision +1: older pending rows cancelled, new notices and reminders) and a
-- class go (class_confirmed). A cancelled appointment notifies through its seats.
CREATE FUNCTION lfh.enqueue_appointment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
DECLARE
  r record;
BEGIN
  IF NEW.revision > OLD.revision THEN
    UPDATE lfh.notification SET status = 'cancelled', payload = NULL
    WHERE appointment_id = NEW.id AND appointment_revision < NEW.revision AND status = 'pending';
    IF NEW.status NOT IN ('cancelled', 'completed') THEN
      FOR r IN SELECT p.id, p.guardian_id, p.status FROM lfh.appointment_participant p
               WHERE p.appointment_id = NEW.id AND p.status IN ('pending', 'confirmed') LOOP
        PERFORM lfh.enqueue_one('appointment_rescheduled', NULL, r.guardian_id, NEW.id, NEW.revision, r.id,
                                NULL, NULL, NULL, now());
        IF r.status = 'confirmed' THEN
          PERFORM lfh.enqueue_reminders(NEW, r.id, r.guardian_id);
        END IF;
      END LOOP;
    END IF;
  END IF;
  IF NEW.status = 'confirmed' AND OLD.status = 'tentative' THEN
    FOR r IN SELECT p.id, p.guardian_id FROM lfh.appointment_participant p
             WHERE p.appointment_id = NEW.id AND p.status = 'confirmed' LOOP
      PERFORM lfh.enqueue_one('class_confirmed', NULL, r.guardian_id, NEW.id, NEW.revision, r.id,
                              NULL, NULL, NULL, now());
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_appointment() FROM PUBLIC;
CREATE TRIGGER enqueue_appointment AFTER UPDATE ON lfh.appointment
  FOR EACH ROW EXECUTE FUNCTION lfh.enqueue_appointment();

CREATE FUNCTION lfh.enqueue_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' AND lfh.actor_role() = 'parent' THEN
    PERFORM lfh.enqueue_staff_new_request(NULL, NULL, NULL, NEW.id, NULL);
  END IF;
  IF NEW.status = 'confirmed' AND (TG_OP = 'INSERT' OR OLD.status <> 'confirmed') THEN
    PERFORM lfh.enqueue_one('link_confirmed', NULL, NEW.guardian_id, NULL, NULL, NULL, NULL, NEW.id, NULL, now());
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_link() FROM PUBLIC;
CREATE TRIGGER enqueue_link AFTER INSERT OR UPDATE OF status ON lfh.guardian_client_link
  FOR EACH ROW EXECUTE FUNCTION lfh.enqueue_link();

-- Screening: a new request tells the office; a status change by the office tells the family. The DM key
-- (screening_request_id, kind, channel, recipient) allows one screening_update per request and recipient.
CREATE FUNCTION lfh.enqueue_screening() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF lfh.actor_role() = 'parent' THEN
      PERFORM lfh.enqueue_staff_new_request(NULL, NULL, NULL, NULL, NEW.id);
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND lfh.actor_role() IS DISTINCT FROM 'parent' THEN
    PERFORM lfh.enqueue_one('screening_update', NULL, NEW.guardian_id, NULL, NULL, NULL, NULL, NULL, NEW.id, now());
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.enqueue_screening() FROM PUBLIC;
CREATE TRIGGER enqueue_screening AFTER INSERT OR UPDATE OF status ON lfh.aac_screening_request
  FOR EACH ROW EXECUTE FUNCTION lfh.enqueue_screening();

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.13; ADR 0015 Decision 1). No automatic undo: privacy_request holds
-- history. The outbox and the other operational tables are not dropped either (whether an undo may drop an
-- operational table is still open, WAITING §16.44). If this deploy is bad: restore the pre-deploy dump
-- (SKILL.md §2.15); before Launch 2 opens, drop the empty database, run infra/bootstrap.sql again and re-run
-- the migrations. Tests rebuild a fresh database instead.
DO $$ BEGIN
  RAISE EXCEPTION '0006 has no automatic undo: see the recovery note in this migration (SKILL.md §12.13)';
END $$;
