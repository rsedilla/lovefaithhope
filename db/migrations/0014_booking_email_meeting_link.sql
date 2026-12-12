-- migrate:up
-- 0014 booking emails: which notices may carry the Zoom link, and the setting turned on (ADR 0046 Decision 2 and
-- its amendment of 2026-12-12; SKILL.md §7.8-7.10, §8.10, §16.1; DM 1.3, 4.7, 4.8; permission case 3).
--
--   1. lfh.meeting_link_for_notification(uuid) is replaced (same signature, owner, EXECUTE for lfh_worker only):
--      - it also serves `appointment_rescheduled` (the changed-time email, ADR 0046 amendment), besides the
--        confirmation (`booking_confirmed`, `seat_confirmed`) and the `reminder`. No other kind, ever;
--      - the appointment must be `confirmed` (was: not cancelled or completed), as SKILL.md §7.9 says ("an
--        online, confirmed appointment") and as join_link() already asks. A pending or tentative appointment
--        (a Dyad before set-up, a class before its go) gets no link in an email;
--      - the notice's recipient must be the seat's own family (recipient_guardian_id = the seat's guardian),
--        so a row can never carry a link for another family's seat (SKILL.md §8.12);
--      - the session has not ended yet.
--      Unchanged: only for the worker login and a row it holds (`sending`), only email, only the notice's own
--      seat when `confirmed` (so paid, §5.23), only an `online` appointment still at the notice's revision, and
--      only with clinic_setting.email_includes_meeting_link on. The link is the appointment's override, else the
--      therapist's default (§7.6), read now: after a move to another therapist the notice is at the new revision,
--      the override is gone (deleted by 0015's trigger, SKILL.md §7.12) and the appointment names the new
--      therapist, so the new therapist's default link is the one returned.
--   2. clinic_setting.email_includes_meeting_link is turned on (SKILL.md §7.9: "It is built behind ... which is
--      turned on"). A migration, not a one-time setup step (ADR 0033): it is the same clinic policy in every
--      environment, holds no personal value, and a fresh database must match the rule. The column default
--      stays false (0004); the one row exists since 0004. The change log records the change with the
--      `migration` label (§10.2). An admin can turn it off again with an UPDATE on lfh_app (policy
--      clinic_setting_admin), which the worker reads at every send.
--
-- Locks: CREATE OR REPLACE FUNCTION takes no table lock. The UPDATE locks the one clinic_setting row for an
-- instant. Nothing is scanned or rewritten.
-- Expand-then-contract (§12.4): the previous API release never calls this function (its worker sends code emails
-- only), so the wider kind list and the setting change nothing for it.

-- Wait at most 5 s for a lock, so a long-running transaction fails the migration instead of queueing behind it.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION lfh.meeting_link_for_notification(p_notification_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = a.id),
                  (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = a.therapist_id))
  FROM lfh.notification n
  JOIN lfh.appointment_participant p ON p.id = n.participant_id AND p.appointment_id = n.appointment_id
                                    AND p.guardian_id = n.recipient_guardian_id
  JOIN lfh.appointment a ON a.id = n.appointment_id
  CROSS JOIN lfh.clinic_setting s
  WHERE session_user = 'lfh_worker'
    AND n.id = p_notification_id AND n.channel = 'email'
    AND n.kind IN ('booking_confirmed', 'seat_confirmed', 'reminder', 'appointment_rescheduled')
    AND n.status = 'sending'
    AND p.status = 'confirmed'
    AND a.mode = 'online' AND a.status = 'confirmed' AND a.revision = n.appointment_revision
    AND upper(a.slot) > now()
    AND s.email_includes_meeting_link
$$;
REVOKE ALL ON FUNCTION lfh.meeting_link_for_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.meeting_link_for_notification(uuid) TO lfh_worker;

UPDATE lfh.clinic_setting SET email_includes_meeting_link = true WHERE id;

-- migrate:down
-- Puts back 0007's function body and turns the setting off. Changes no table, column or row of history
-- (SKILL.md §12.13): the setting is one policy value, and its change log keeps both changes.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION lfh.meeting_link_for_notification(p_notification_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce((SELECT o.url FROM lfh.meeting_link o WHERE o.appointment_id = a.id),
                  (SELECT d.url FROM lfh.meeting_link d WHERE d.therapist_id = a.therapist_id))
  FROM lfh.notification n
  JOIN lfh.appointment_participant p ON p.id = n.participant_id AND p.appointment_id = n.appointment_id
  JOIN lfh.appointment a ON a.id = n.appointment_id
  CROSS JOIN lfh.clinic_setting s
  WHERE session_user = 'lfh_worker'
    AND n.id = p_notification_id AND n.channel = 'email'
    AND n.kind IN ('booking_confirmed', 'seat_confirmed', 'reminder') AND n.status = 'sending'
    AND p.status = 'confirmed'
    AND a.mode = 'online' AND a.status NOT IN ('cancelled', 'completed') AND a.revision = n.appointment_revision
    AND s.email_includes_meeting_link
$$;
REVOKE ALL ON FUNCTION lfh.meeting_link_for_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.meeting_link_for_notification(uuid) TO lfh_worker;

UPDATE lfh.clinic_setting SET email_includes_meeting_link = false WHERE id;
