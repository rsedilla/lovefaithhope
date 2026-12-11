-- migrate:up
-- 0010 recovery codes notice, part 1 of 4: the two new enum values (ADR 0045; SKILL.md §3.13, §8.2, §12.6;
-- DM 1.12 step 1).
--   lfh.notification_kind      + recovery_codes_notice   (the email notice when a set of recovery codes is replaced)
--   audit.auth_event_kind      + recovery_codes_replaced (the auth event written by the same statement)
--
-- Alone in its file, on purpose (DM 1.12): PostgreSQL 18 runs ALTER TYPE ... ADD VALUE inside a transaction
-- block, but the new value can't be used until that transaction commits (ALTER TYPE docs, Notes). dbmate runs
-- each migration file in one transaction, so nothing that names either value may share this file. The partial
-- unique index (0011), the CHECKs, policy and guard (0012) and the validation (0013) come after.
--
-- IF NOT EXISTS: the down section can't remove an enum value (below), so a down followed by an up must still
-- run. It changes nothing on a database that never had the values.
--
-- Locks: ADD VALUE takes a short lock on the type only; no table is read or rewritten. No row uses either value
-- until the part-4 API is deployed.
-- Expand-then-contract (§12.4): the previous API release never names either value, so it keeps working.

ALTER TYPE lfh.notification_kind ADD VALUE IF NOT EXISTS 'recovery_codes_notice';
ALTER TYPE audit.auth_event_kind ADD VALUE IF NOT EXISTS 'recovery_codes_replaced';

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.6; DM 1.12 step 1). PostgreSQL can't drop an enum value. This undo step
-- changes nothing: the two values stay in their types, unused. Before running it, undo 0013, 0012 and 0011
-- first (dbmate does, newest first), so no CHECK, policy, index or trigger names them any more, and roll the API
-- back to a release before part 4, which never writes them. A later up runs again (ADD VALUE IF NOT EXISTS).
-- Rows that already hold the values (outbox notices, auth events) are history and stay (§12.13).
SELECT 1;
