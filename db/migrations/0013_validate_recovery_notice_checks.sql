-- migrate:up
-- 0013 recovery codes notice, part 4 of 4: validate the three CHECKs 0012 added NOT VALID (SKILL.md §12.6;
-- DM 1.12 step 4). In its own transaction, so it takes only the SHARE UPDATE EXCLUSIVE lock VALIDATE needs:
-- writes to lfh.notification go on while the existing rows are scanned. Inside 0012's transaction the ADD's
-- ACCESS EXCLUSIVE lock would have been held to its end anyway.
-- No existing row can fail: before this release no row had the new kind, and the other kinds' rules are
-- unchanged.

-- Wait at most 5 s for the lock, so a long-running query fails the migration instead of queueing every
-- write behind it; run it again later.
SET LOCAL lock_timeout = '5s';

ALTER TABLE lfh.notification VALIDATE CONSTRAINT notification_staff_or_code;
ALTER TABLE lfh.notification VALIDATE CONSTRAINT notification_code_email;
ALTER TABLE lfh.notification VALIDATE CONSTRAINT notification_recovery_notice;

-- migrate:down
-- Nothing to undo: validating changes no definition, row or grant. 0012's down replaces the CHECKs.
SELECT 1;
