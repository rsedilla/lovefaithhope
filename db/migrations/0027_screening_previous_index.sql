-- migrate:up transaction:false
-- 0027 AAC screening requests, part 3 of 4: the index on aac_screening_request.previous_appointment_id, the foreign
-- key 0025 added (ADR 0052 O9; SKILL.md §12.6; DM 7).
--
-- CONCURRENTLY on a live table, alone in its file (as 0021). Partial: only a request whose screening didn't go ahead
-- has the column set. If the build fails part-way it leaves an INVALID index of this name: drop it with
-- DROP INDEX CONCURRENTLY lfh.screening_previous_appointment and run the migration again.

CREATE INDEX CONCURRENTLY screening_previous_appointment
  ON lfh.aac_screening_request (previous_appointment_id) WHERE previous_appointment_id IS NOT NULL;

-- migrate:down transaction:false
-- Removes the index only: no row, column or history goes (§12.13).
DROP INDEX CONCURRENTLY lfh.screening_previous_appointment;
