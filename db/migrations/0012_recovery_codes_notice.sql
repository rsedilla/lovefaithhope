-- migrate:up
-- 0012 recovery codes notice, part 3 of 4: CHECKs, the lfh_auth insert policy and the commit guard (ADR 0045
-- Decision 1; SKILL.md §3.13, §8.2, §8.3, §12.6; DM 1.1 "New recovery codes", 1.9, 1.12 step 3, 3.7, 4.5, 4.7).
--
-- Making new recovery codes (not the first set) queues one `recovery_codes_notice` email row and writes one
-- `recovery_codes_replaced` auth event, in the same lfh_auth statement that deletes the old set (DM 1.1). This
-- file lets that row exist and makes the database refuse what the statement must not do:
--   1. CHECKs on lfh.notification (1.9), each added NOT VALID (a live table, §12.6) and validated by 0013:
--      - notification_staff_or_code: the kind is one of those sent to an account (recipient_user_id set);
--      - notification_code_email:    the kind goes by email only, never push;
--      - notification_recovery_notice (new): the row holds no payload and no auth_code_id, so it can never
--        carry a code, a count, an IP address or a device (case 14). The worker reads the address at send time.
--      The first two are dropped and added again with the kind in their list. Rows already in the table can't
--      break them: the kind had no row before this release.
--   2. Policy notification_auth_insert (4.5) gets a second branch for this kind, with the conditions of
--      recovery_code_auth_insert for the recipient: an enrolled TOTP, a live second-factor-verified session
--      created after the last MFA reset, an active staff account, no cool-down, and not put off (not_before).
--   3. lfh.recovery_codes_notice_guard() (4.7; internal, SECURITY DEFINER, owned by lfh_owner, path pinned, no
--      grant) behind two deferred constraint triggers. At COMMIT of an lfh_auth transaction:
--      - each deleted recovery code needs a `recovery_codes_notice` row for its user created in this transaction
--        AND a `recovery_codes_replaced` auth event for that user in this transaction, else 23514;
--      - each `recovery_codes_notice` row needs a recovery code of its recipient created in this transaction
--        (a new set), else 23514.
--      "In this transaction" is created_at / occurred_at = now(): both columns default to now(), the
--      transaction's start time, and no login can set notification.created_at or auth_event.occurred_at.
--      session_user, not current_user (inside a definer function current_user is the owner), as in
--      notification_failed_ref_guard: admin_reset_mfa() and delete_own_account() run with session_user lfh_app
--      and delete codes without a notice, which is right (no replacement, ADR 0045).
--      Definer because lfh_auth has no SELECT on lfh.notification (section 3's rule for integrity triggers
--      that read other rows); it reads audit.auth_event as owner for the same reason.
--
-- Locks: DROP/ADD CONSTRAINT ... NOT VALID and ALTER POLICY take a short ACCESS EXCLUSIVE lock on
-- lfh.notification without scanning it; CREATE TRIGGER takes a SHARE ROW EXCLUSIVE lock on lfh.notification and
-- lfh.mfa_recovery_code. No row is read or rewritten. One transaction (dbmate), so there is no moment without a
-- CHECK or with half a policy.
-- Expand-then-contract (§12.4): the previous API release never writes this kind and never deletes recovery codes
-- on lfh_auth, so neither the new branch nor the guard ever acts for it.

-- Wait at most 5 s for the lock, so a long-running query fails the migration instead of queueing every
-- write behind it; run it again later.
SET LOCAL lock_timeout = '5s';

ALTER TABLE lfh.notification DROP CONSTRAINT notification_staff_or_code;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_staff_or_code CHECK (
    (kind IN ('verify_email_code', 'reset_password_code', 'set_password_code', 'change_email_code',
              'change_email_notice', 'recovery_codes_notice', 'staff_new_request', 'staff_class_below_minimum',
              'staff_delivery_failed'))
    = (recipient_user_id IS NOT NULL)) NOT VALID;

ALTER TABLE lfh.notification DROP CONSTRAINT notification_code_email;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_code_email CHECK (
    channel = 'email' OR kind NOT IN ('verify_email_code', 'reset_password_code', 'set_password_code',
                                      'change_email_code', 'change_email_notice', 'recovery_codes_notice')) NOT VALID;

ALTER TABLE lfh.notification ADD CONSTRAINT notification_recovery_notice CHECK (
    kind <> 'recovery_codes_notice' OR (payload IS NULL AND auth_code_id IS NULL)) NOT VALID;

ALTER POLICY notification_auth_insert ON lfh.notification
  WITH CHECK (channel = 'email' AND recipient_user_id IS NOT NULL AND status = 'pending'
              AND (   (auth_code_id IS NOT NULL
                       AND kind IN ('verify_email_code', 'reset_password_code', 'set_password_code',
                                    'change_email_code', 'change_email_notice'))
                   OR (kind = 'recovery_codes_notice' AND auth_code_id IS NULL AND payload IS NULL
                       AND not_before <= now()
                       AND EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = notification.recipient_user_id)
                       AND EXISTS (SELECT 1 FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
                                   WHERE s.user_id = notification.recipient_user_id
                                     AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
                                     AND s.mfa_verified_at IS NOT NULL
                                     AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
                                     AND u.status = 'active' AND u.role <> 'parent')
                       AND lfh.auth_cooldown_until(notification.recipient_user_id) IS NULL)));

CREATE FUNCTION lfh.recovery_codes_notice_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
BEGIN
  IF session_user <> 'lfh_auth' THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'mfa_recovery_code' THEN
    -- A replaced set: the notice and the auth event of this transaction must both exist.
    IF NOT EXISTS (SELECT 1 FROM lfh.notification n
                   WHERE n.recipient_user_id = OLD.user_id AND n.kind = 'recovery_codes_notice'
                     AND n.channel = 'email' AND n.created_at = now())
       OR NOT EXISTS (SELECT 1 FROM audit.auth_event e
                      WHERE e.user_id = OLD.user_id AND e.kind = 'recovery_codes_replaced'
                        AND e.occurred_at = now()) THEN
      RAISE EXCEPTION 'replacing recovery codes needs its notice and auth event' USING ERRCODE = '23514';
    END IF;
  ELSE
    -- A notice: a new set of this transaction must exist.
    IF NOT EXISTS (SELECT 1 FROM lfh.mfa_recovery_code c
                   WHERE c.user_id = NEW.recipient_user_id AND c.created_at = now()) THEN
      RAISE EXCEPTION 'a recovery codes notice needs a new set' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION lfh.recovery_codes_notice_guard() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER recovery_codes_notice_on_delete AFTER DELETE ON lfh.mfa_recovery_code
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION lfh.recovery_codes_notice_guard();
CREATE CONSTRAINT TRIGGER recovery_codes_notice_on_insert AFTER INSERT ON lfh.notification
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.kind = 'recovery_codes_notice')
  EXECUTE FUNCTION lfh.recovery_codes_notice_guard();

-- migrate:down
-- Puts back 0006's CHECKs and 0007's policy, and removes the guard (a function and two triggers; nothing here
-- holds history, §12.13). Roll the API back to a release before part 4 first, which never writes the kind.
-- The two old CHECKs come back NOT VALID: `recovery_codes_notice` rows already queued or sent are history and
-- stay (§12.13), and the old notification_staff_or_code would refuse them on a full check. New rows are checked
-- as before.
DROP TRIGGER recovery_codes_notice_on_insert ON lfh.notification;
DROP TRIGGER recovery_codes_notice_on_delete ON lfh.mfa_recovery_code;
DROP FUNCTION lfh.recovery_codes_notice_guard();

ALTER POLICY notification_auth_insert ON lfh.notification
  WITH CHECK (auth_code_id IS NOT NULL AND channel = 'email'
              AND kind IN ('verify_email_code', 'reset_password_code', 'set_password_code',
                           'change_email_code', 'change_email_notice')
              AND recipient_user_id IS NOT NULL AND status = 'pending');

ALTER TABLE lfh.notification DROP CONSTRAINT notification_recovery_notice;
ALTER TABLE lfh.notification DROP CONSTRAINT notification_code_email;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_code_email CHECK (channel = 'email' OR kind NOT IN ('verify_email_code',
                                               'reset_password_code', 'set_password_code', 'change_email_code',
                                               'change_email_notice')) NOT VALID;
ALTER TABLE lfh.notification DROP CONSTRAINT notification_staff_or_code;
ALTER TABLE lfh.notification ADD CONSTRAINT notification_staff_or_code CHECK (
    (kind IN ('verify_email_code', 'reset_password_code', 'set_password_code', 'change_email_code',
              'change_email_notice', 'staff_new_request', 'staff_class_below_minimum', 'staff_delivery_failed'))
    = (recipient_user_id IS NOT NULL)) NOT VALID;
