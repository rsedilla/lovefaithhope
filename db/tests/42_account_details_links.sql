-- Account details and link fixes, straight against the database (ADR 0055; SKILL.md §3.17, §3.18, §3.19, §3.24, §8.25;
-- migrations 0038-0041; CLAUDE.md cases 1, 3, 8, 9, 10, 12, 14). The write that should fail must fail here, without
-- the API. Synthetic cast only.
\ir _actors.psql

-- =========================================================================================================
-- 1. A parent's own name (Decisions 3, 4, 13)
-- =========================================================================================================
:as_parent_a
SELECT test.is(lfh.change_own_name('Parent A New (synthetic)'), 'done', 'Parent A changes their own name');
:as_super
SELECT test.is((SELECT g.full_name || '|' || u.display_name FROM lfh.guardian g JOIN lfh.app_user u ON u.id = g.user_id
                WHERE g.id = test.gid('parent.a@example.invalid')),
               'Parent A New (synthetic)|Parent A New (synthetic)', 'one name: the contact record and the account change together');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'details_changed_notice'
                AND recipient_user_id = test.uid('parent.a@example.invalid') AND channel = 'email' AND payload IS NULL), 1::bigint,
               'one notice email is queued to the account, with nothing in it');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'details_changed_notice' AND channel = 'push'), 0::bigint,
               'the notice is email only');
:as_parent_a
SELECT test.is(lfh.change_own_name('Parent A New (synthetic)'), 'same', 'the same name again: nothing changes');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'details_changed_notice'), 1::bigint, 'and no second notice');

-- Only through the function; only a parent; never someone else.
:as_parent_a
SELECT test.throws($$UPDATE lfh.guardian SET full_name = 'Round the function' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018',
                   'a parent''s plain UPDATE of their name -> LF018 (only change_own_name())');
SELECT test.throws($$UPDATE lfh.app_user SET display_name = 'Round the function' WHERE id = test.uid('parent.a@example.invalid')$$, 'LF018',
                   'a parent''s plain UPDATE of their display name -> LF018');
SELECT test.is(test.affected($$UPDATE lfh.guardian SET full_name = 'Not mine' WHERE id = test.gid('parent.b@example.invalid')$$), 0::bigint,
               'case 9: Parent A can''t reach Parent B''s record (0 rows)');
SELECT test.throws($$SELECT lfh.change_own_name(repeat('x', 121))$$, '23514', 'a name longer than an account name -> 23514');
:as_therapist_1
SELECT test.is(lfh.change_own_name('Therapist'), 'not_found', 'case 10: a therapist has no parent details to change');
:as_coordinator
SELECT test.is(lfh.change_own_name('Coordinator'), 'not_found', 'the office changes nobody''s details through it');
:as_auth
SELECT test.throws($$SELECT lfh.change_own_name('X')$$, '42501', 'lfh_auth may not call it');

-- An adult who is their own contact: one name, changed only by the clinic with the client's (Decision 13).
:as_owner
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004201', 'Bea', 'Selfsame', date '1990-03-03', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, confirmed_by_user_id, confirmed_at, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004202', test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000004201', 'self', 'confirmed',
        test.uid('coordinator@example.invalid'), now(), test.uid('coordinator@example.invalid'));
:as_parent_b
SELECT test.is(lfh.change_own_name('Someone Else'), 'own_contact', 'an adult who is their own contact can''t change the name in the portal');
SELECT test.is((SELECT own_contact FROM lfh.my_details()), true, 'my_details() says so');
:as_parent_a
SELECT test.is((SELECT full_name || '/' || own_contact FROM lfh.my_details()), 'Parent A New (synthetic)/false', 'my_details(): the parent''s own name');
:as_therapist_1
SELECT test.is((SELECT count(*) FROM lfh.my_details() WHERE guardian_id IS NOT NULL), 0::bigint, 'my_details(): nothing for staff');
:as_coordinator
SELECT test.is(lfh.correct_client('00000000-0000-7000-8000-000000004201',
                                  (SELECT lfh.row_version(updated_at) FROM lfh.client WHERE id = '00000000-0000-7000-8000-000000004201'),
                                  'Beatriz', 'Selfsame', date '1990-03-03'), 'done', 'the clinic corrects the adult client''s name');
:as_super
SELECT test.is((SELECT g.full_name || '|' || u.display_name FROM lfh.guardian g JOIN lfh.app_user u ON u.id = g.user_id
                WHERE g.id = test.gid('parent.b@example.invalid')),
               'Beatriz Selfsame|Beatriz Selfsame', 'Decision 13: the own contact''s name and account name follow the client''s');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'details_changed_notice' AND recipient_user_id = test.uid('parent.b@example.invalid')),
               0::bigint, 'an office correction queues no notice');

-- The same for an own contact with no account: correct_contact() doesn't change the name on its own (Decision 13; ADR
-- 0054 Decision 11); the phone can still be corrected; correct_client() renames both.
:as_owner
INSERT INTO lfh.guardian (id, full_name, mobile_phone, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004293', 'Dado Ownself', '+639170004203', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004294', 'Dado', 'Ownself', date '1988-04-04', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, confirmed_by_user_id, confirmed_at, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004293', '00000000-0000-7000-8000-000000004294', 'self', 'confirmed',
        test.uid('coordinator@example.invalid'), now(), test.uid('coordinator@example.invalid'));
:as_super
SELECT lfh.row_version(updated_at) AS own_v FROM lfh.guardian WHERE id = '00000000-0000-7000-8000-000000004293' \gset
:as_coordinator
SELECT test.is(lfh.correct_contact('00000000-0000-7000-8000-000000004293', :'own_v', 'Someone Else', '+639170004203'), 'own_contact',
               'Decision 13: the office can''t rename an own contact on the contact record alone');
SELECT test.is(lfh.correct_contact('00000000-0000-7000-8000-000000004293', :'own_v', 'Someone Else', '+639170004299'), 'own_contact',
               'not even together with the phone: nothing is saved');
:as_super
SELECT test.is((SELECT full_name || '|' || mobile_phone FROM lfh.guardian WHERE id = '00000000-0000-7000-8000-000000004293'),
               'Dado Ownself|+639170004203', 'nothing changed');
:as_coordinator
SELECT test.is(lfh.correct_contact('00000000-0000-7000-8000-000000004293', :'own_v', 'Dado Ownself', '+639170004299'), 'done',
               'the phone alone can still be corrected');
:as_super
SELECT test.is((SELECT full_name || '|' || mobile_phone FROM lfh.guardian WHERE id = '00000000-0000-7000-8000-000000004293'),
               'Dado Ownself|+639170004299', 'the phone changed, the name did not');
:as_coordinator
SELECT test.is(lfh.correct_client('00000000-0000-7000-8000-000000004294',
                                  (SELECT lfh.row_version(updated_at) FROM lfh.client WHERE id = '00000000-0000-7000-8000-000000004294'),
                                  'Dadoy', 'Ownself', date '1988-04-04'), 'done', 'the client-name correction is the one route');
:as_super
SELECT test.is((SELECT full_name FROM lfh.guardian WHERE id = '00000000-0000-7000-8000-000000004293'),
               'Dadoy Ownself', 'and it renames the own contact too');

-- =========================================================================================================
-- 2. A parent's own phone (Decisions 2, 5, 10; §3.19)
-- =========================================================================================================
:as_parent_a
SELECT test.is(lfh.change_own_phone('+639170004201'), 'recheck_needed', 'without lfh_auth''s password re-check of this request: refused');
SELECT current_setting('app.request_id') AS rid \gset
:as_auth
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
VALUES (test.uid('parent.b@example.invalid'), 'phone_recheck_passed', test.uid('parent.b@example.invalid'), :'rid');
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
VALUES (test.uid('parent.a@example.invalid'), 'phone_recheck_passed', test.uid('parent.a@example.invalid'), 'another-request');
:as_parent_a
SELECT set_config('app.request_id', :'rid', false) IS NOT NULL AS same_request \gset
SELECT test.is(lfh.change_own_phone('+639170004201'), 'recheck_needed', 'another account''s re-check, or one of another request, doesn''t count');
SELECT test.throws($$INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
                     VALUES (test.uid('parent.a@example.invalid'), 'phone_recheck_passed', test.uid('parent.a@example.invalid'), current_setting('app.request_id'))$$,
                   '42501', 'lfh_app can''t write the re-check event itself');
:as_super
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id, occurred_at)
VALUES (test.uid('parent.a@example.invalid'), 'phone_recheck_passed', test.uid('parent.a@example.invalid'), :'rid', now() - interval '6 minutes');
:as_parent_a
SELECT set_config('app.request_id', :'rid', false) IS NOT NULL AS same_request \gset
SELECT test.is(lfh.change_own_phone('+639170004201'), 'recheck_needed', 'a re-check older than 5 minutes doesn''t count');
:as_auth
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
VALUES (test.uid('parent.a@example.invalid'), 'phone_recheck_passed', test.uid('parent.a@example.invalid'), :'rid');
:as_parent_a
SELECT set_config('app.request_id', :'rid', false) IS NOT NULL AS same_request \gset
SELECT test.throws($$SELECT lfh.change_own_phone(NULL)$$, '23514', 'Decision 10: a phone can''t be removed (NULL) -> 23514');
SELECT test.throws($$SELECT lfh.change_own_phone('')$$, '23514', 'nor emptied -> 23514');
SELECT test.throws($$SELECT lfh.change_own_phone('0917 not a phone')$$, '23514', 'nor set to something that isn''t a phone -> 23514');
SELECT test.is(lfh.change_own_phone('+639170004201'), 'done', 'with the re-check of this request: changed');
SELECT test.is(lfh.change_own_phone('+639170004201'), 'same', 'the same number again: nothing changes');
SELECT test.throws($$UPDATE lfh.guardian SET mobile_phone = '+639170004202' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018',
                   'a parent''s plain UPDATE of their phone -> LF018 (only change_own_phone())');
SELECT test.throws($$SELECT phone_changed_by_parent_at FROM lfh.guardian$$, '42501', 'lfh_app can''t read the date column itself');
:as_super
SELECT test.ok((SELECT phone_changed_by_parent_at > now() - interval '1 minute' AND mobile_phone = '+639170004201'
                FROM lfh.guardian WHERE id = test.gid('parent.a@example.invalid')), 'the database records the new number and that the parent changed it, today');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE kind = 'details_changed_notice' AND recipient_user_id = test.uid('parent.a@example.invalid')),
               2::bigint, 'a second change, a second notice');
-- The new number (+639170004201), the seeded old one (+15550100001) and both names ("Parent A New ...", "Parent A (synthetic)").
-- The whole national number, with or without its country code, a leading 0 or separators: a shorter piece ("4201") also
-- turns up by chance in the random IDs, transaction numbers and times of these rows.
\set own_values '917[ .-]?000[ .-]?4201|555[ .)-]*010[ .-]?0001|Parent A[^0-9a-z]'
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.table_name = 'guardian' AND c::text ~ :'own_values'), 0::bigint,
               'case 14: the change log holds no old or new phone or name (redacted)');
SELECT test.ok((SELECT bool_and(v.r ->> 'full_name' = '[redacted]' AND coalesce(v.r ->> 'mobile_phone', '[redacted]') = '[redacted]')
                FROM audit.change_log c CROSS JOIN LATERAL (VALUES (c.old_row), (c.new_row)) v(r)
                WHERE c.table_name = 'guardian' AND v.r IS NOT NULL), 'case 14: no part of a name or phone either: both columns are [redacted] in every contact row');
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.table_name = 'guardian' AND c.row_id = test.gid('parent.a@example.invalid')
                AND 'phone_changed_by_parent_at' = ANY (c.changed_columns) AND c.new_row ->> 'phone_changed_by_parent_at' IS NOT NULL), 1::bigint,
               'the date is in the change log (logged in full: no personal value)');
SELECT test.is((SELECT count(*) FROM lfh.notification n WHERE n::text ~ :'own_values'), 0::bigint, 'case 14: no outbox row holds the values');
:as_coordinator
SELECT test.ok(lfh.phone_changed_by_parent(test.gid('parent.a@example.invalid')) IS NOT NULL, 'the office reads the date (Decision 5)');
:as_therapist_1
SELECT test.is(lfh.phone_changed_by_parent(test.gid('parent.a@example.invalid')), NULL::timestamptz, 'a therapist doesn''t');
:as_parent_b
SELECT test.is(lfh.phone_changed_by_parent(test.gid('parent.a@example.invalid')), NULL::timestamptz, 'nor another parent');

-- The office can't change an account holder's name or phone (§3.17; 0037, kept).
:as_coordinator
SELECT test.throws($$UPDATE lfh.guardian SET full_name = 'Office' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018', 'the office can''t change an account holder''s name');
SELECT test.throws($$UPDATE lfh.guardian SET mobile_phone = '+639170004209' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018', 'nor their phone');

-- =========================================================================================================
-- 3. Correcting a relationship (Decisions 7, 12)
-- =========================================================================================================
SELECT l.id AS link_a FROM lfh.guardian_client_link l WHERE l.guardian_id = test.gid('parent.a@example.invalid') AND l.client_id = test.cid('A1') \gset
SELECT l.id AS link_a2 FROM lfh.guardian_client_link l WHERE l.guardian_id = test.gid('parent.a2@example.invalid') AND l.client_id = test.cid('A1') \gset
SELECT l.id AS link_c FROM lfh.guardian_client_link l WHERE l.guardian_id = test.gid('parent.c@example.invalid') \gset
:as_parent_a
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'father', true), 'not_found', 'case 9: a parent can''t correct a relationship');
SELECT test.throws(format($$UPDATE lfh.guardian_client_link SET relationship = 'father' WHERE id = %L$$, :'link_a'), '42501', 'case 9: nor by a plain UPDATE (no login may update a relationship, 0007)');
:as_therapist_1
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'father', true), 'not_found', 'case 10: a therapist can''t either');
:as_coordinator
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'grandparent', false), 'check_required', 'an account holder: refused without the identity check again');
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'grandparent', NULL), 'check_required', 'NULL is not a check');
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'self', true), 'self', 'Decision 12: never to ''self''');
SELECT test.is(lfh.correct_link_relationship('00000000-0000-7000-8000-000000004202', 'mother', true), 'self', 'nor from ''self''');
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'mother', true), 'same', 'the same relationship: nothing changes');
SELECT test.is(lfh.correct_link_relationship(:'link_c', 'father', true), 'not_confirmed', 'a waiting request is answered in Child links, not here');
SELECT test.is(lfh.correct_link_relationship('00000000-0000-7000-8000-0000000042ff', 'father', true), 'not_found', 'an unknown link: not found');
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'grandparent', true), 'done', 'with the check: corrected');
:as_super
SELECT test.is((SELECT relationship::text || '/' || (identity_checked_by_user_id = test.uid('coordinator@example.invalid')) || '/' || (identity_checked_at > now() - interval '1 minute')
                FROM lfh.guardian_client_link WHERE id = :'link_a'), 'grandparent/true/true', 'the check is recorded with who and when');
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.table_name = 'guardian_client_link' AND c.row_id = :'link_a'::uuid
                AND c.old_row ->> 'relationship' = 'mother' AND c.new_row ->> 'relationship' = 'grandparent'
                AND c.actor_user_id = test.uid('coordinator@example.invalid')), 1::bigint, 'one change-log row keeps the old relationship');
-- A contact without an account: no check needed, the earlier check (if any) is kept.
:as_owner
INSERT INTO lfh.guardian (id, full_name, mobile_phone, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004203', 'No Account (synthetic)', '+639170004203', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, confirmed_by_user_id, confirmed_at, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004204', '00000000-0000-7000-8000-000000004203', test.cid('B1'), 'grandparent', 'confirmed', test.uid('coordinator@example.invalid'), now(), test.uid('coordinator@example.invalid'));
:as_admin
SELECT test.is(lfh.correct_link_relationship('00000000-0000-7000-8000-000000004204', 'father', false), 'done', 'no account: corrected without the check (an admin)');
:as_super
SELECT test.is((SELECT relationship::text || '/' || (identity_checked_at IS NULL) FROM lfh.guardian_client_link WHERE id = '00000000-0000-7000-8000-000000004204'),
               'father/true', 'and no check is recorded for it');

-- =========================================================================================================
-- 4. Ending a link (Decisions 6, 8, 9, 11, 14; §8.25)
-- =========================================================================================================
-- An online session for A1 with Parent A as the contact, confirmed: its confirmation and reminder are queued.
:as_coordinator
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, slot, created_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000004211', test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'online', test.slot(3, 9), test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
    VALUES ('00000000-0000-7000-8000-000000004212', '00000000-0000-7000-8000-000000004211', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'), test.consent('A1', 'speech_therapy'), 'confirmed')$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'coordinator books A1 online with Parent A as the contact, confirmed');
-- The confirmation is being sent (claimed); the reminder waits. A waiting AAC request of Parent A for A1.
:as_owner
UPDATE lfh.notification SET status = 'sending', locked_at = now()
WHERE participant_id = '00000000-0000-7000-8000-000000004212' AND kind = 'booking_confirmed' AND channel = 'email';
INSERT INTO lfh.aac_screening_request (id, client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods,
                                       uses_aac_tool, preferred_mode, home_languages)
VALUES ('00000000-0000-7000-8000-000000004213', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'),
        'my_child', 'child', '{gestures}', false, 'online', '{English}');
SELECT id AS confirm_note FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000004212' AND kind = 'booking_confirmed' AND channel = 'email' \gset
SELECT id AS reminder_note FROM lfh.notification WHERE participant_id = '00000000-0000-7000-8000-000000004212' AND kind = 'reminder' AND channel = 'email' \gset
:as_worker
SELECT test.is(lfh.meeting_link_for_notification(:'confirm_note'), 'https://example.invalid/meet/t1', 'before the end: the confirmation carries the link');
SELECT test.is(lfh.notification_link_ended(:'confirm_note'), false, 'and the send-time check says the link stands');

:as_parent_a
SELECT test.is(lfh.end_link(:'link_a', 'entered_in_error'), 'not_found', 'case 9: a parent can''t end a link');
:as_therapist_1
SELECT test.is(lfh.end_link(:'link_a', 'entered_in_error'), 'not_found', 'case 10: a therapist can''t either');
:as_coordinator
SELECT test.throws(format($$SELECT lfh.end_link(%L, NULL)$$, :'link_a'), '23514', 'Decision 11: no reason -> 23514');
SELECT test.throws(format($$SELECT lfh.end_link(%L, 'free text')$$, :'link_a'), '22P02', 'a reason outside the fixed list -> 22P02');
SELECT test.is(lfh.end_link(:'link_c', 'entered_in_error'), 'not_confirmed', 'a waiting request is not ended here');
SELECT test.is(lfh.end_link(:'link_a', 'entered_in_error'), 'done', 'the coordinator ends Parent A''s link to A1');
SELECT test.is(lfh.end_link(:'link_a', 'other'), 'already_ended', 'a second time: already ended, nothing changes');
SELECT test.is(lfh.correct_link_relationship(:'link_a', 'father', true), 'ended', 'an ended link''s relationship can''t be corrected');
:as_super
SELECT test.is((SELECT status::text || '/' || revoke_reason::text || '/' || (revoked_by_user_id = test.uid('coordinator@example.invalid')) || '/' || (revoked_at > now() - interval '1 minute')
                FROM lfh.guardian_client_link WHERE id = :'link_a'), 'revoked/entered_in_error/true/true', 'ended with who, when and the reason (the first one)');
SELECT test.is((SELECT status::text FROM lfh.guardian_client_link WHERE id = :'link_a2'), 'confirmed', 'Parent A2 stays linked');
SELECT test.is((SELECT status::text FROM lfh.app_user WHERE id = test.uid('parent.a@example.invalid')), 'active', 'ending never disables an account');
SELECT test.is((SELECT status::text FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000004212'), 'confirmed',
               'the session booked with Parent A stays booked');
SELECT test.is((SELECT status::text FROM lfh.aac_screening_request WHERE id = '00000000-0000-7000-8000-000000004213'), 'withdrawn',
               'Decision 14: Parent A''s waiting AAC request for A1 is withdrawn');
SELECT test.is((SELECT status::text FROM lfh.notification WHERE id = :'reminder_note'), 'cancelled', '§8.25: the queued reminder is cancelled');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = test.gid('parent.a@example.invalid') AND status = 'pending'
                AND participant_id IN (SELECT id FROM lfh.appointment_participant WHERE client_id = test.cid('A1'))), 0::bigint,
               '§8.25: nothing about A1 is left waiting for Parent A (email or push)');

-- Can't be deleted or revived.
:as_coordinator
SELECT test.throws(format($$DELETE FROM lfh.guardian_client_link WHERE id = %L$$, :'link_a'), '42501', 'an ended link can''t be deleted');
SELECT test.throws(format($$UPDATE lfh.guardian_client_link SET status = 'confirmed', revoked_at = NULL, revoked_by_user_id = NULL, revoke_reason = NULL WHERE id = %L$$, :'link_a'),
                   'LF018', 'Decision 9: an ended link can''t be revived');
SELECT test.throws(format($$UPDATE lfh.guardian_client_link SET revoke_reason = 'other' WHERE id = %L$$, :'link_a'), 'LF018', 'nor its reason rewritten');
:as_admin
SELECT test.throws(format($$UPDATE lfh.guardian_client_link SET status = 'confirmed', revoked_at = NULL, revoked_by_user_id = NULL, revoke_reason = NULL WHERE id = %L$$, :'link_a'),
                   'LF018', 'not by an admin either');

-- Case 1: Parent A no longer sees A1 (the same as an unknown ID).
:as_parent_a
SELECT test.is(lfh.can_see_client(test.cid('A1')), false, 'case 1: Parent A no longer sees A1');
SELECT test.is((SELECT count(*) FROM lfh.client WHERE id = test.cid('A1')), 0::bigint, 'case 1: A1''s record is not found for Parent A');
SELECT test.is((SELECT count(*) FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000004211'), 0::bigint, 'case 1: nor the session');

-- Case 3 at send time: no Zoom link, and the worker's check says ended.
:as_worker
SELECT test.is(lfh.meeting_link_for_notification(:'confirm_note'), NULL::text, 'case 3 (§8.25): no Zoom link for a person whose link ended');
SELECT test.is(lfh.notification_link_ended(:'confirm_note'), true, 'case 3 (§8.25): the worker''s send-time check says ended');
:as_coordinator
SELECT test.throws(format($$SELECT lfh.notification_link_ended(%L)$$, :'confirm_note'), '42501', 'lfh_app may not call the worker''s check');

-- Case 3 at queue time: changes to the session queue nothing for Parent A, but still reach Parent A2's seats.
:as_coordinator
SELECT test.lives($$UPDATE lfh.appointment SET slot = test.slot(3, 11) WHERE id = '00000000-0000-7000-8000-000000004211'$$, 'the coordinator moves the session');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = test.gid('parent.a@example.invalid')
                AND appointment_id = '00000000-0000-7000-8000-000000004211' AND status = 'pending'), 0::bigint,
               'case 3 (§8.25): no changed-time email or push, and no new reminder, for Parent A');
-- The Dyad: Parent A's seat for A1 and Parent B's for B1. Cancelling it tells Parent B only.
:as_coordinator
SELECT test.lives(format($$UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = %L$$, test.dyad()), 'the coordinator cancels the Dyad');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE appointment_id = test.dyad() AND kind IN ('appointment_cancelled', 'class_cancelled')
                AND recipient_guardian_id = test.gid('parent.a@example.invalid')), 0::bigint, '§8.25: the cancellation email doesn''t go to Parent A');
SELECT test.ok((SELECT count(*) FROM lfh.notification WHERE appointment_id = test.dyad() AND kind IN ('appointment_cancelled', 'class_cancelled')
                AND recipient_guardian_id = test.gid('parent.b@example.invalid')) >= 1, 'and does go to Parent B');
-- Straight at the queue function: nothing for an ended pair, a row for a standing one.
:as_owner
SELECT lfh.enqueue_one('reminder', NULL, test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000004211',
                       (SELECT revision FROM lfh.appointment WHERE id = '00000000-0000-7000-8000-000000004211'),
                       '00000000-0000-7000-8000-000000004212', interval '7 days', NULL, NULL, now());
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = test.gid('parent.a@example.invalid') AND reminder_offset = interval '7 days'),
               0::bigint, 'enqueue_one() queues nothing for a person whose link ended');
-- The worker's check for a row queued before the end and never cancelled (as if made by an older release).
:as_owner
INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id, reminder_offset, status)
SELECT 'reminder', 'push', test.gid('parent.a@example.invalid'), a.id, a.revision, '00000000-0000-7000-8000-000000004212', interval '3 days', 'pending'
FROM lfh.appointment a WHERE a.id = '00000000-0000-7000-8000-000000004211';
:as_worker
SELECT test.is(lfh.notification_link_ended((SELECT id FROM lfh.notification WHERE reminder_offset = interval '3 days')), true,
               '§8.25 at send time: a push row left behind is caught by the worker''s check');

-- A link request sent again after the end gets its own answer (§3.23): the notice is about the new request, not the
-- ended link. (Made as the owner here; the portal's request flow is tested in 34.)
:as_owner
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004214', test.gid('parent.a@example.invalid'), test.cid('A1'), 'mother', 'pending', test.uid('parent.a@example.invalid'));
:as_super
SELECT test.is(lfh.link_ended(test.gid('parent.a@example.invalid'), test.cid('A1')), true, 'while it waits, the link is still ended for sending');
:as_owner
SELECT lfh.enqueue_one('link_request_update', NULL, test.gid('parent.a@example.invalid'), NULL, NULL, NULL, NULL,
                       '00000000-0000-7000-8000-000000004214', NULL, now());
SELECT lfh.enqueue_one('link_request_update', NULL, test.gid('parent.a@example.invalid'), NULL, NULL, NULL, NULL, :'link_a', NULL, now());
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE link_id = '00000000-0000-7000-8000-000000004214' AND kind = 'link_request_update' AND channel = 'email'),
               1::bigint, '§3.23: an answer to the new request is still queued (it is about that request)');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE link_id = :'link_a' AND kind = 'link_request_update'), 0::bigint,
               '§8.25: nothing is queued about the ended link itself');

-- The last link may end (Decision 8).
:as_coordinator
SELECT test.is(lfh.end_link('00000000-0000-7000-8000-000000004202', 'guardian_request'), 'done', 'Decision 8: a client''s last link (here a ''self'' link) may end');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.guardian_client_link WHERE client_id = '00000000-0000-7000-8000-000000004201' AND status = 'confirmed'),
               0::bigint, 'the client has no contact now');

-- Ending by any route (here a plain office UPDATE) has the same effects (link_end_effects()).
:as_owner
INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, link_id, status)
VALUES ('link_confirmed', 'email', test.gid('parent.a2@example.invalid'), :'link_a2', 'pending');
:as_coordinator
SELECT test.lives(format($$UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('coordinator@example.invalid'), revoked_at = now(), revoke_reason = 'other' WHERE id = %L$$, :'link_a2'),
                  'the office ends Parent A2''s link with a plain UPDATE');
:as_super
SELECT test.is((SELECT status::text FROM lfh.notification WHERE link_id = :'link_a2' AND kind = 'link_confirmed'), 'cancelled', 'its waiting notice is cancelled too');
