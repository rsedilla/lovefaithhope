-- migrate:up
-- 0041 account details and link fixes, part 4 of 4: validate the three CHECKs 0040 added NOT VALID (SKILL.md §12.6;
-- DM 1.12 step 4), as 0013. In its own transaction, so it takes only the SHARE UPDATE EXCLUSIVE lock VALIDATE needs:
-- writes to lfh.notification go on while the existing rows are scanned.
-- No existing row can fail: before this release no row had the new kind, and the other kinds' rules are unchanged.

-- Wait at most 5 s for the lock, so a long-running query fails the migration instead of queueing every write behind
-- it; run it again later.
SET LOCAL lock_timeout = '5s';

ALTER TABLE lfh.notification VALIDATE CONSTRAINT notification_staff_or_code;
ALTER TABLE lfh.notification VALIDATE CONSTRAINT notification_code_email;
ALTER TABLE lfh.notification VALIDATE CONSTRAINT notification_details_notice;

-- migrate:down
-- Nothing to undo: validating changes no definition, row or grant. 0040's down keeps the CHECKs (history, §12.13).
SELECT 1;
