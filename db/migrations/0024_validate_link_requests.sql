-- migrate:up
-- 0024 child link requests, part 6 of 6: validate 0020's six CHECKs and drop the index 0023 replaced (SKILL.md §12.6).
-- VALIDATE takes a SHARE UPDATE EXCLUSIVE lock: reads and writes go on while the rows are scanned. The DROP comes
-- last, so its stronger lock is held only for the end of this short transaction.
-- No existing row can fail: the columns are new and empty or hold their defaults, and no row had a closed status
-- before 0020.

SET LOCAL lock_timeout = '5s';

ALTER TABLE lfh.guardian_client_link VALIDATE CONSTRAINT link_request_version;
ALTER TABLE lfh.guardian_client_link VALIDATE CONSTRAINT link_closed_fields;
ALTER TABLE lfh.guardian_client_link VALIDATE CONSTRAINT link_refuse_reason;
ALTER TABLE lfh.guardian_client_link VALIDATE CONSTRAINT link_identity_check;
ALTER TABLE lfh.clinic_setting VALIDATE CONSTRAINT clinic_setting_link_shown;
ALTER TABLE lfh.clinic_setting VALIDATE CONSTRAINT clinic_setting_link_requests;

DROP INDEX lfh.link_live_pair;                            -- link_open_pair (0023) is the rule now

-- migrate:down
-- Puts link_live_pair back by name, so 0023's down never leaves the table without the rule. Its predicate stays the
-- newer one: 0003's would fail on a family with a closed request and a later link to the same child, and no row may be
-- removed to make it fit (§12.13). Validating changed nothing that needs undoing.
SET LOCAL lock_timeout = '5s';
CREATE UNIQUE INDEX link_live_pair ON lfh.guardian_client_link (guardian_id, client_id)
  WHERE status IN ('pending', 'confirmed');
