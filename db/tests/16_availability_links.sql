-- Increment 2 (availability, time off, Zoom links), straight against the database, bypassing the API
-- (CLAUDE.md Definition of Done): the write that should fail must fail. Rules: DM 1.5 (no overlapping weekly
-- hours or time off), SKILL.md §4.2 and §4.4 (a therapist reaches only the own rows; office reaches any; parents,
-- the worker and the sign-in login reach none), §7.2 (https links only), §7.11 (change log: host + fingerprint).
\ir _actors.psql

-- ---- weekly hours: constraints (as the owner, so only the constraint can refuse) ----
:as_owner
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                     VALUES (test.tid('therapist.1@example.invalid'), 1, '16:00', '18:00', '2026-06-01')$$,
                   '23P01', 'DM 1.5: weekly hours that overlap on the same weekday and dates -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from, valid_to)
                     VALUES (test.tid('therapist.1@example.invalid'), 1, '09:00', '10:00', '2025-01-01', '2026-01-01')$$,
                   '23P01', 'DM 1.5: overlap on a single shared date (valid_to = the other row''s valid_from) -> refused');
SELECT test.lives($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                    VALUES (test.tid('therapist.1@example.invalid'), 1, '17:00', '19:00', '2026-06-01')$$,
                  'DM 1.5: a block that starts when the other ends is fine');
SELECT test.lives($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from, valid_to)
                    VALUES (test.tid('therapist.1@example.invalid'), 1, '09:00', '10:00', '2025-01-01', '2025-12-31')$$,
                  'DM 1.5: the same times in an earlier date range are fine');
SELECT test.lives($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                    VALUES (test.tid('therapist.1@example.invalid'), 7, '09:00', '10:00', '2026-06-01')$$,
                  'DM 1.5: the same times on another weekday are fine');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                     VALUES (test.tid('therapist.2@example.invalid'), 7, '12:00', '09:00', '2026-06-01')$$,
                   '23514', 'DM 1.5: hours that end before they start -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, allows_online, allows_face_to_face, valid_from)
                     VALUES (test.tid('therapist.2@example.invalid'), 7, '09:00', '12:00', false, false, '2026-06-01')$$,
                   '23514', 'DM 1.5: hours with neither online nor face-to-face -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                     VALUES (test.tid('therapist.2@example.invalid'), 8, '09:00', '12:00', '2026-06-01')$$,
                   '23514', 'DM 1.5: weekday 8 -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from, valid_to)
                     VALUES (test.tid('therapist.2@example.invalid'), 7, '09:00', '12:00', '2026-06-01', '2026-05-01')$$,
                   '23514', 'DM 1.5: valid_to before valid_from -> refused');

-- ---- time off: constraints ----
SELECT test.lives($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                    VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-03-03 08:00+08', '2031-03-03 12:00+08'), 'leave', test.uid('therapist.1@example.invalid'))$$,
                  'time off: a first period saves');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-03-03 11:00+08', '2031-03-03 13:00+08'), 'training', test.uid('therapist.1@example.invalid'))$$,
                   '23P01', 'DM 1.5: time off that overlaps the same therapist''s time off -> refused');
SELECT test.lives($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                    VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-03-03 12:00+08', '2031-03-03 13:00+08'), 'training', test.uid('therapist.1@example.invalid'))$$,
                  'DM 1.5: time off that starts when the other ends is fine');
SELECT test.lives($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                    VALUES (test.tid('therapist.2@example.invalid'), tstzrange('2031-03-03 08:00+08', '2031-03-03 12:00+08'), 'leave', test.uid('therapist.2@example.invalid'))$$,
                  'DM 1.5: the same period for another therapist is fine');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.2@example.invalid'), tstzrange('2031-04-01 08:00+08', NULL), 'leave', test.uid('therapist.2@example.invalid'))$$,
                   '23514', 'DM 1.5: time off with no end -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.2@example.invalid'), tstzrange('2031-04-01 08:00+08', '2031-04-01 12:00+08', '[]'), 'leave', test.uid('therapist.2@example.invalid'))$$,
                   '23514', 'DM 1.5: time off with a closed upper bound -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.2@example.invalid'), tstzrange('2031-04-01 08:00+08', '2031-04-01 12:00+08'), 'sick', test.uid('therapist.2@example.invalid'))$$,
                   '22P02', 'DM 1.5: a kind outside the list -> refused (no free-text reason)');

-- SKILL.md §6.13: time off over a booked session is allowed, and the session is untouched.
SELECT test.lives(format($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                           SELECT a.therapist_id, tstzrange(lower(a.slot) - interval '1 hour', upper(a.slot) + interval '1 hour'), 'holiday', test.uid('therapist.1@example.invalid')
                           FROM lfh.appointment a WHERE a.id = %L$$, test.dyad()),
                  'SKILL.md §6.13: time off that covers a booked session saves');
SELECT test.is((SELECT status::text FROM lfh.appointment WHERE id = test.dyad()), 'pending', 'SKILL.md §6.13: the booked session keeps its status');
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant WHERE appointment_id = test.dyad() AND status = 'pending'), 2::bigint,
               'SKILL.md §6.13: both seats are still booked');

-- ---- Therapist 1: own rows only ----
:as_therapist_1
SELECT test.lives($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                    VALUES (test.tid('therapist.1@example.invalid'), 7, '13:00', '15:00', '2026-06-01')$$,
                  'SKILL.md §4.2: Therapist 1 adds own weekly hours');
SELECT test.lives($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                    VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-05-05 08:00+08', '2031-05-05 12:00+08'), 'other', test.uid('therapist.1@example.invalid'))$$,
                  'SKILL.md §4.2: Therapist 1 adds own time off');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-05-05 09:00+08', '2031-05-05 10:00+08'), 'other', test.uid('therapist.1@example.invalid'))$$,
                   '23P01', 'DM 1.5: overlapping time off is refused on the app login too');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                     VALUES (test.tid('therapist.1@example.invalid'), 7, '14:00', '16:00', '2026-06-01')$$,
                   '23P01', 'DM 1.5: overlapping weekly hours are refused on the app login too');
SELECT test.is(test.affected($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/meet/t1-own-change', updated_by_user_id = test.uid('therapist.1@example.invalid')
                               WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 1::bigint,
               'SKILL.md §7.2: Therapist 1 changes the own usual link');
SELECT test.throws($$UPDATE lfh.meeting_link SET url = 'http://example.invalid/meet/plain', updated_by_user_id = test.uid('therapist.1@example.invalid')
                     WHERE therapist_id = test.tid('therapist.1@example.invalid')$$,
                   '23514', 'SKILL.md §7.2: a link that is not https -> refused');
SELECT test.throws($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/' || repeat('a', 500), updated_by_user_id = test.uid('therapist.1@example.invalid')
                     WHERE therapist_id = test.tid('therapist.1@example.invalid')$$,
                   '23514', 'SKILL.md §7.2: a link over 500 characters -> refused');
SELECT test.throws($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/meet/t1 x', updated_by_user_id = test.uid('therapist.1@example.invalid')
                     WHERE therapist_id = test.tid('therapist.1@example.invalid')$$,
                   '23514', 'SKILL.md §7.2: a link with a space -> refused');
SELECT test.throws($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/meet/t1-b', updated_by_user_id = test.uid('admin.1@example.invalid')
                     WHERE therapist_id = test.tid('therapist.1@example.invalid')$$,
                   'LF018', 'DM 1.8: updated_by is the signed-in user, nobody else');

-- ---- Therapist 2 against Therapist 1's rows ----
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.therapist_weekly_hours WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 reads Therapist 1 weekly hours -> 0 rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.therapist_time_off WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 reads Therapist 1 time off -> 0 rows');
SELECT test.ok(test.rows($$SELECT 1 FROM lfh.therapist_weekly_hours$$) > 0, 'Therapist 2 reads the own weekly hours');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                     VALUES (test.tid('therapist.1@example.invalid'), 7, '19:00', '20:00', '2026-06-01')$$,
                   '42501', 'case 5: Therapist 2 adds weekly hours for Therapist 1 -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-06-06 08:00+08', '2031-06-06 12:00+08'), 'leave', test.uid('therapist.2@example.invalid'))$$,
                   '42501', 'case 5: Therapist 2 adds time off for Therapist 1 -> refused');
SELECT test.is(test.affected($$UPDATE lfh.therapist_weekly_hours SET valid_to = '2026-12-31' WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 updates Therapist 1 weekly hours -> 0 rows');
SELECT test.is(test.affected($$DELETE FROM lfh.therapist_weekly_hours WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 deletes Therapist 1 weekly hours -> 0 rows');
SELECT test.is(test.affected($$DELETE FROM lfh.therapist_time_off WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 deletes Therapist 1 time off -> 0 rows');
SELECT test.throws($$UPDATE lfh.therapist_weekly_hours SET therapist_id = test.tid('therapist.1@example.invalid')
                     WHERE therapist_id = test.tid('therapist.2@example.invalid') AND iso_weekday = 6$$,
                   '42501', 'case 5: Therapist 2 moves own hours onto Therapist 1 -> refused');
SELECT test.is(test.affected($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/meet/hijack', updated_by_user_id = test.uid('therapist.2@example.invalid')
                               WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 changes Therapist 1 usual link -> 0 rows');
SELECT test.is(test.affected($$DELETE FROM lfh.meeting_link WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint,
               'case 5: Therapist 2 deletes Therapist 1 usual link -> 0 rows');
SELECT test.throws(format($$INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id)
                            VALUES (%L, 'https://example.invalid/meet/override', test.uid('therapist.2@example.invalid'))$$, test.dyad()),
                   '42501', 'case 5: Therapist 2 sets a link on Therapist 1 appointment -> refused');
SELECT test.is(lfh.join_link(test.dyad()), NULL::text, 'case 3: Therapist 2 gets no link for Therapist 1 appointment');

-- ---- parents, the worker and the sign-in login ----
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.therapist_time_off$$), 0::bigint, 'SKILL.md §4.2: a parent reads no time off rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.meeting_link$$), 0::bigint, 'SKILL.md §7.4: a parent reads no Zoom link row from the table');
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-07-07 08:00+08', '2031-07-07 12:00+08'), 'leave', test.uid('parent.a@example.invalid'))$$,
                   '42501', 'SKILL.md §4.2: a parent adds time off -> refused');
SELECT test.throws($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                     VALUES (test.tid('therapist.1@example.invalid'), 7, '20:00', '21:00', '2026-06-01')$$,
                   '42501', 'SKILL.md §4.2: a parent adds weekly hours -> refused');
SELECT test.is(test.affected($$DELETE FROM lfh.therapist_weekly_hours$$), 0::bigint, 'SKILL.md §4.2: a parent deletes weekly hours -> 0 rows');
SELECT test.is(test.affected($$DELETE FROM lfh.therapist_time_off$$), 0::bigint, 'SKILL.md §4.2: a parent deletes time off -> 0 rows');
SELECT test.throws($$INSERT INTO lfh.meeting_link (therapist_id, url, updated_by_user_id)
                     VALUES (test.tid('therapist.1@example.invalid'), 'https://example.invalid/meet/parent', test.uid('parent.a@example.invalid'))$$,
                   '42501', 'SKILL.md §7.4: a parent writes a Zoom link -> refused');

:as_worker
SELECT test.throws($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                     VALUES (test.tid('therapist.1@example.invalid'), tstzrange('2031-08-08 08:00+08', '2031-08-08 12:00+08'), 'leave', test.uid('admin.1@example.invalid'))$$,
                   '42501', 'SKILL.md §4.8: the worker login can''t write time off');
SELECT test.throws($$DELETE FROM lfh.therapist_weekly_hours$$, '42501', 'SKILL.md §4.8: the worker login can''t delete weekly hours');
SELECT test.throws($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/w'$$, '42501', 'SKILL.md §7.4: the worker login can''t write Zoom links');

:as_auth
SELECT test.throws($$SELECT 1 FROM lfh.therapist_weekly_hours$$, '42501', 'SKILL.md §4.10: the sign-in login can''t read weekly hours');
SELECT test.throws($$SELECT 1 FROM lfh.therapist_time_off$$,     '42501', 'SKILL.md §4.10: the sign-in login can''t read time off');
SELECT test.throws($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/a'$$, '42501', 'case 13: the sign-in login can''t write Zoom links');

-- ---- office: any therapist ----
:as_coordinator
SELECT test.lives($$INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
                    VALUES (test.tid('therapist.2@example.invalid'), tstzrange('2031-09-09 08:00+08', '2031-09-09 12:00+08'), 'holiday', test.uid('coordinator@example.invalid'))$$,
                  'SKILL.md §4.2: a coordinator adds time off for any therapist');
SELECT test.is(test.affected($$UPDATE lfh.meeting_link SET url = 'https://example.invalid/meet/t2-by-office?pwd=OFFICESECRET', updated_by_user_id = test.uid('coordinator@example.invalid')
                               WHERE therapist_id = test.tid('therapist.2@example.invalid')$$), 1::bigint,
               'SKILL.md §4.2: a coordinator changes any therapist''s usual link');
:as_admin
SELECT test.is(test.affected($$DELETE FROM lfh.therapist_time_off WHERE therapist_id = test.tid('therapist.2@example.invalid') AND lower(period) = '2031-09-09 08:00+08'$$), 1::bigint,
               'SKILL.md §4.2: an admin removes any therapist''s time off');

-- ---- the change log of what was done above ----
:as_super
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE coalesce(old_row::text, '') || coalesce(new_row::text, '') ~ 'OFFICESECRET|t1-own-change|t2-by-office'), 0::bigint,
               'SKILL.md §7.11: no change-log row holds a link written in this test');
SELECT test.ok((SELECT count(*) FROM audit.change_log WHERE table_name = 'therapist_time_off' AND operation = 'DELETE') >= 1,
               'SKILL.md §10.1: removing time off is in the change log');
SELECT test.ok((SELECT count(*) FROM audit.change_log WHERE table_name = 'therapist_weekly_hours' AND operation = 'INSERT') >= 1,
               'SKILL.md §10.1: adding weekly hours is in the change log');
