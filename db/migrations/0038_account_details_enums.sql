-- migrate:up
-- 0038 account details and link fixes, part 1 of 4: the two new enum values (ADR 0055; SKILL.md §3.17, §3.18, §8.2,
-- §12.6; DM 1.12).
--   lfh.notification_kind  + details_changed_notice (the email to the account address after a parent changed their own
--                                                    name or phone; it holds no old or new value, Decision 4)
--   audit.auth_event_kind  + phone_recheck_passed   (lfh_auth's record that the current password was right for a phone
--                                                    change in this request; 0040's change_own_phone() needs it,
--                                                    Decision 2)
--
-- Alone in its file, on purpose (DM 1.12, as 0010 and 0019): a value added by ALTER TYPE ... ADD VALUE can't be used
-- until its transaction commits, and dbmate runs each file in one transaction. The partial unique index (0039), the
-- CHECKs, guards and functions (0040) and the validation (0041) come after.
--
-- IF NOT EXISTS: the down section can't remove an enum value, so a down followed by an up must still run.
-- Locks: ADD VALUE takes a short lock on the type only; no table is read or rewritten.
-- Expand-then-contract (§12.4): the previous API release never names either value.

ALTER TYPE lfh.notification_kind ADD VALUE IF NOT EXISTS 'details_changed_notice';
ALTER TYPE audit.auth_event_kind ADD VALUE IF NOT EXISTS 'phone_recheck_passed';

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.6, §12.13). PostgreSQL can't drop an enum value. This undo step changes nothing:
-- the two values stay in their types, unused. Undo 0041, 0040 and 0039 first (dbmate does, newest first), so no CHECK,
-- index, guard or function names them, and roll the API back to a release before ADR 0055, which never writes them.
-- Rows that already hold the values (outbox notices, auth events) are history and stay. A later up runs again.
SELECT 1;
