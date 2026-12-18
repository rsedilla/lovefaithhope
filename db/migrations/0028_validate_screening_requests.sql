-- migrate:up
-- 0028 AAC screening requests, part 4 of 4: validate 0025's four CHECKs (SKILL.md §12.6).
-- VALIDATE takes a SHARE UPDATE EXCLUSIVE lock: reads and writes go on while the rows are scanned.
-- No existing row can fail: the columns are new and empty or hold their defaults, no row was closed before 0025 (no
-- route wrote requests), the languages rule is looser than 0005's, and the setting holds its default.

SET LOCAL lock_timeout = '5s';

ALTER TABLE lfh.aac_screening_request VALIDATE CONSTRAINT screening_version;
ALTER TABLE lfh.aac_screening_request VALIDATE CONSTRAINT screening_close_fields;
ALTER TABLE lfh.aac_screening_request VALIDATE CONSTRAINT screening_languages_6;
ALTER TABLE lfh.clinic_setting VALIDATE CONSTRAINT clinic_setting_aac_teen;

-- migrate:down
-- Validating changed nothing that needs undoing: a validated CHECK stays, which is what 0025's down keeps anyway.
SELECT 1;
