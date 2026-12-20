-- Case 3, email side, straight against the database (CLAUDE.md case 3; SKILL.md §7.8-7.10, §8.12; ADR 0046
-- Decision 2 and its amendment; DM 4.7, 4.8; migration 0014): lfh.meeting_link_for_notification() gives the Zoom
-- link only for a confirmation, reminder or changed-time email of a confirmed seat of an online, confirmed
-- appointment, only to the worker, only while the row is being sent, and only with the setting on.
\ir _actors.psql

-- ===== The setting (§7.9): turned on by migration 0014, and the change is in the change log.
:as_super
SELECT test.is((SELECT email_includes_meeting_link FROM lfh.clinic_setting), true, 'migration 0014 turned email_includes_meeting_link on (§7.9)');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'clinic_setting' AND operation = 'UPDATE'
                AND actor_role = 'migration' AND 'email_includes_meeting_link' = ANY (changed_columns)), 1::bigint,
               'the change log records the switch once, labelled migration (§10.2)');

-- ===== An online Speech Therapy session for A1 with Therapist 1, booked and confirmed by the coordinator.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000002801', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000002811', '00000000-0000-7000-8000-000000002801', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator books A1 online with Therapist 1, seat confirmed');
:as_super
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000002801'), 'confirmed', 'the appointment follows its confirmed seat (DM 3.2a)');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811'
                AND kind IN ('booking_confirmed', 'reminder') AND channel = 'email'), 2::bigint,
               'the confirmation and one reminder (one offset in the seed) are queued for the family');

-- A row is "being sent" only once the worker claimed it. The owner marks rows sending here, as a claim would.
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind IN ('booking_confirmed', 'reminder') AND channel = 'email';
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'booking_confirmed' AND channel = 'email')),
               'https://example.invalid/meet/t1', 'case 3: the confirmation of a confirmed online seat carries the link');
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'reminder' AND channel = 'email')),
               'https://example.invalid/meet/t1', 'case 3: the reminder of a confirmed online seat carries the link');
-- A recorded seat keeps its link in the portal while the session runs (0036, test 33), but never by email.
BEGIN;
:as_super
SET LOCAL session_replication_role = replica;
UPDATE lfh.appointment_participant SET status = 'no_show' WHERE id = '00000000-0000-7000-8000-000000002811';
SET LOCAL session_replication_role = origin;
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'reminder' AND channel = 'email')),
               NULL::text, 'case 3: an email about a recorded seat carries no link');
ROLLBACK;

-- Only the worker, only while sending, only for a known row.
:as_owner
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'booking_confirmed' AND channel = 'email')),
               NULL::text, 'case 3: the owner login gets no link (the function answers the worker only)');
:as_coordinator
SELECT test.throws($$SELECT lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002811')$$, '42501',
                   'case 3: lfh_app may not call it at all (EXECUTE for lfh_worker only)');
:as_auth
SELECT test.throws($$SELECT lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002811')$$, '42501',
                   'case 3: lfh_auth may not call it at all');
:as_owner
UPDATE lfh.notification SET status = 'pending', locked_at = NULL
WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'reminder' AND channel = 'email';
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'reminder' AND channel = 'email')),
               NULL::text, 'case 3: a row not being sent (pending) gets no link');
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-0000000028ff'), NULL::text, 'case 3: an unknown row gets no link');

-- ===== Setting off: no link anywhere (§7.9). An admin switches it, as the policy allows.
:as_admin
SELECT test.is(test.affected($$UPDATE lfh.clinic_setting SET email_includes_meeting_link = false, updated_by_user_id = test.uid('admin.1@example.invalid')$$), 1::bigint,
               'an admin turns the setting off');
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'booking_confirmed' AND channel = 'email')),
               NULL::text, 'case 3 (§7.9): with the setting off the confirmation gets no link');
:as_admin
SELECT test.is(test.affected($$UPDATE lfh.clinic_setting SET email_includes_meeting_link = true, updated_by_user_id = test.uid('admin.1@example.invalid')$$), 1::bigint,
               'and on again');

-- ===== Changed time (ADR 0046 amendment): the appointment_rescheduled email of the confirmed seat carries the link.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment SET slot = test.slot(3, 11) WHERE id = '00000000-0000-7000-8000-000000002801'$$, 'coordinator moves the session (revision 2)');
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 2;
-- The revision-1 confirmation was already being sent when the move happened (the trigger cancels pending rows only).
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 2)),
               'https://example.invalid/meet/t1', 'case 3 (ADR 0046 amendment): the changed-time email of a confirmed online seat carries the link');
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'booking_confirmed' AND appointment_revision = 1)),
               NULL::text, 'SKILL.md §8.4: a row of an older revision gets no link');

-- Therapist 1 sets an override link for this one session (§7.6); the revision-2 email now carries it.
:as_coordinator
SELECT test.lives($$INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id)
                    VALUES ('00000000-0000-7000-8000-000000002801', 'https://example.invalid/meet/override-2801', test.uid('coordinator@example.invalid'))$$,
                  'an override link is set for this session');
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 2)),
               'https://example.invalid/meet/override-2801', '§7.6: the override comes before the therapist''s default');

-- Moved to another therapist (SKILL.md §7.12, migration 0015): the override is deleted and the changed-time email
-- gets the new therapist's default link.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment SET therapist_id = test.tid('therapist.2@example.invalid') WHERE id = '00000000-0000-7000-8000-000000002801'$$, 'coordinator gives the session to Therapist 2 (revision 3)');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.meeting_link WHERE appointment_id = '00000000-0000-7000-8000-000000002801'), 0::bigint,
               '§7.12 (0015): a change of therapist deletes the appointment''s override link');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'meeting_link' AND operation = 'DELETE'
                AND old_row->>'appointment_id' = '00000000-0000-7000-8000-000000002801'), 1::bigint,
               'and the delete is in the change log');
SELECT test.is((SELECT count(*) FROM lfh.meeting_link WHERE therapist_id IN (test.tid('therapist.1@example.invalid'), test.tid('therapist.2@example.invalid'))), 2::bigint,
               'the therapists'' default links are untouched');
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 3;
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 3)),
               'https://example.invalid/meet/t2', 'case 3: after a change of therapist the changed-time email carries the new therapist''s link');
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 2)),
               NULL::text, 'and the revision-2 changed-time email, still being sent, gets none');

-- Never another kind, even for a confirmed online seat: rows made by the owner with the current revision.
:as_owner
INSERT INTO lfh.notification (id, kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id, status, locked_at) VALUES
  ('00000000-0000-7000-8000-000000002821', 'booking_received',      'email', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000002801', 3, '00000000-0000-7000-8000-000000002811', 'sending', now()),
  ('00000000-0000-7000-8000-000000002822', 'appointment_cancelled', 'email', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000002801', 3, '00000000-0000-7000-8000-000000002811', 'sending', now()),
  ('00000000-0000-7000-8000-000000002823', 'seat_offered',          'email', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000002801', 3, '00000000-0000-7000-8000-000000002811', 'sending', now());
INSERT INTO lfh.notification (id, kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id, status, locked_at, reminder_offset) VALUES
  ('00000000-0000-7000-8000-000000002824', 'reminder', 'push', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000002801', 3, '00000000-0000-7000-8000-000000002811', 'sending', now(), interval '24 hours');
:as_worker
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002821'), NULL::text, 'case 3: never in a booking_received email');
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002822'), NULL::text, 'case 3: never in an appointment_cancelled email');
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002823'), NULL::text, 'case 3: never in another kind (seat_offered)');
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002824'), NULL::text, 'case 3 (§7.8): never for a push row, even a reminder');

-- Never to another family: a row for A1's seat addressed to Parent B.
:as_owner
INSERT INTO lfh.notification (id, kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id, status, locked_at, reminder_offset)
VALUES ('00000000-0000-7000-8000-000000002825', 'reminder', 'email', test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000002801', 3, '00000000-0000-7000-8000-000000002811', 'sending', now(), interval '48 hours');
:as_worker
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002825'), NULL::text, 'case 3 (§8.12): a row for a seat that is not the recipient''s own gets no link');

-- ===== A pending seat (not confirmed, e.g. waiting for payment): no link, also in a changed-time email.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000002802', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(3, 13), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
    VALUES ('00000000-0000-7000-8000-000000002812', '00000000-0000-7000-8000-000000002802', test.cid('B1'), test.gid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('B1', 'speech_therapy'))$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator books B1 online, seat left pending');
SELECT test.lives($$UPDATE lfh.appointment SET slot = test.slot(3, 15) WHERE id = '00000000-0000-7000-8000-000000002802'$$, 'and moves it');
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000002812' AND channel = 'email' AND kind IN ('booking_received', 'appointment_rescheduled');
:as_worker
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002812' AND status = 'sending'
                AND lfh.meeting_link_for_notification(id) IS NOT NULL), 0::bigint, 'case 3: a pending seat gets no link in any email');
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002812' AND kind = 'appointment_rescheduled')),
               NULL::text, 'case 3 (ADR 0046 amendment): never in the changed-time email of a pending seat');

-- ===== Face-to-face: no link, even confirmed.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000002803', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'), test.slot(4, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, status)
    VALUES ('00000000-0000-7000-8000-000000002813', '00000000-0000-7000-8000-000000002803', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator books A1 face-to-face, confirmed');
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now() WHERE participant_id = '00000000-0000-7000-8000-000000002813' AND channel = 'email';
:as_worker
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002813' AND status = 'sending'), 2::bigint,
               'its confirmation and reminder are being sent');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002813' AND status = 'sending'
                AND lfh.meeting_link_for_notification(id) IS NOT NULL), 0::bigint, 'case 3: a face-to-face appointment gets no link');

-- ===== Cancelled: no link, also for a confirmation or reminder row still being sent.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'clinic_declined', cancelled_at = now(), cancelled_by_user_id = test.uid('coordinator@example.invalid') WHERE id = '00000000-0000-7000-8000-000000002801'$$,
                  'coordinator cancels the online session');
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002811' AND kind = 'appointment_rescheduled' AND appointment_revision = 3)),
               NULL::text, 'case 3: a cancelled appointment gets no link, even in a changed-time email still being sent');
SELECT test.is(lfh.meeting_link_for_notification('00000000-0000-7000-8000-000000002822'), NULL::text, 'case 3: nor in its cancellation email');

-- ===== An appointment that is not confirmed although the seat is (0014 tightened "not cancelled" to "confirmed"):
-- a Dyad with one seat is not set up, so it stays pending while that seat is confirmed (DM 3.2a).
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000002804', test.btid('social_dyad'), test.tid('therapist.1@example.invalid'), 'online', test.slot(4, 13), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000002814', '00000000-0000-7000-8000-000000002804', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'social_dyad'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator starts a Dyad with one confirmed seat');
:as_super
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000002804'), 'pending', 'one seat: not set up, the appointment stays pending');
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000002814' AND channel = 'email' AND kind = 'seat_confirmed';
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002814' AND kind = 'seat_confirmed' AND channel = 'email')),
               NULL::text, 'case 3 (§7.9): a confirmed seat of an appointment that is not confirmed gets no link');

-- ===== An online, confirmed appointment that has ended: no link (0014, "not yet ended").
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000002805', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(5, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000002815', '00000000-0000-7000-8000-000000002805', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator books and confirms another online session for A1');
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000002815' AND kind = 'booking_confirmed' AND channel = 'email';
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002815' AND kind = 'booking_confirmed' AND channel = 'email')),
               'https://example.invalid/meet/t1', 'before it ends, its confirmation carries the link');
-- Time can't be moved forward here, so the session is put in the past directly (triggers off for this one
-- fixture write only: the revision stays, so the row is still current).
:as_super
SET session_replication_role = replica;
UPDATE lfh.appointment SET slot = tstzrange(now() - interval '2 hours', now() - interval '1 hour') WHERE id = '00000000-0000-7000-8000-000000002805';
SET session_replication_role = origin;
SELECT test.is((SELECT status::text || '/' || mode::text FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000002805'), 'confirmed/online', 'still confirmed and online, now ended');
:as_worker
SELECT test.is(lfh.meeting_link_for_notification((SELECT id FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000002815' AND kind = 'booking_confirmed' AND channel = 'email')),
               NULL::text, 'case 3: an online, confirmed appointment that has ended gets no link');

-- ===== The worker reads the link only through the function (§4.10, §7.3).
SELECT test.throws($$SELECT url FROM lfh.meeting_link LIMIT 1$$, '42501', 'case 13: the worker still can''t read lfh.meeting_link directly');
