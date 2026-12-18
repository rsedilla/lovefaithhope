-- migrate:up
-- 0019 child link requests, part 1 of 4: new enum values (ADR 0051, ADR 0023; SKILL.md §3.22, §3.23, §12.6).
--   lfh.link_status        + refused    (the clinic did not approve the request; distinct from `revoked`, a confirmed
--                                        link later ended)
--                          + withdrawn  (the parent took the request back while it waited)
--                          + duplicate  (closed because the clinic linked its own record of the child instead)
--   lfh.notification_kind  + link_request_update (the email for a request that was not approved. The name gives no
--                                        answer, so the outbox row holds none either, §8.8-8.10)
--
-- Alone in its file, like 0010: a new value can't be used until the transaction that adds it commits, and dbmate
-- runs each file in one transaction. 0020 is the first file that names them.
-- IF NOT EXISTS: the down section can't remove an enum value, so a down followed by an up must still run.
--
-- Locks: a short lock on each type only; no table is read or rewritten.
-- Expand-then-contract (§12.4): the previous API release never names these values, so it keeps working.

ALTER TYPE lfh.link_status ADD VALUE IF NOT EXISTS 'refused';
ALTER TYPE lfh.link_status ADD VALUE IF NOT EXISTS 'withdrawn';
ALTER TYPE lfh.link_status ADD VALUE IF NOT EXISTS 'duplicate';
ALTER TYPE lfh.notification_kind ADD VALUE IF NOT EXISTS 'link_request_update';

-- migrate:down
-- RECOVERY NOTE (SKILL.md §12.2, §12.6). PostgreSQL can't drop an enum value. This undo step changes nothing: the
-- values stay in their types. Undo 0022, 0021 and 0020 first (dbmate does, newest first) and roll the API back to a
-- release before this one, which never writes them. Rows that already hold them are history and stay (§12.13).
SELECT 1;
