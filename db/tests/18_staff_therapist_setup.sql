-- infra/staff-therapist.sql: the one-time step that gives the one staff account its therapist record
-- (SKILL.md §4.1, §4.23; infra/README.md section 9). Run here exactly as on a server: the file itself, as
-- lfh_owner, with the two values in psql's environment. Synthetic accounts only (§1.3).
-- Proves: it creates the rows; a second run changes nothing; it refuses a missing account, a parent account, a
-- coordinator or therapist-role account (§4.23: admin only) and a disabled or erased account, changing nothing; the change log gets its rows from the triggers (§10.2); and the app's
-- "own schedule" lookup (apps/api/src/schedule/schedule.sql.ts, THERAPIST_IN_SCOPE) then finds the row.
\ir _actors.psql

:as_super
SELECT (SELECT count(*) FROM lfh.therapist) AS therapists,
       (SELECT count(*) FROM lfh.therapist_booking_type) AS links,
       (SELECT count(*) FROM audit.change_log WHERE table_name IN ('therapist', 'therapist_booking_type')) AS th_log_rows,
       (SELECT count(*) FROM lfh.booking_type b WHERE b.is_active AND NOT b.is_class AND b.max_clients = 1) AS single_types,
       (SELECT count(*) FROM lfh.booking_type) AS all_types \gset
SELECT test.ok(:single_types > 0 AND :single_types < :all_types,
               'setup: the seed has single-client types and others (so the filter is really tested)');
SELECT test.is(test.tid('admin.1@example.invalid'), NULL::uuid, 'setup: the admin account has no therapist record yet');

-- Before: the app's own-schedule lookup finds nothing for the admin (the "therapist's own schedule" message).
-- The WHERE clause is copied from THERAPIST_IN_SCOPE in apps/api/src/schedule/schedule.sql.ts; keep the two in step.
:as_admin
SELECT test.is((SELECT count(*) FROM lfh.therapist t
                WHERE t.id = coalesce(NULL::uuid, lfh.actor_therapist_id())
                  AND (lfh.is_office() OR t.id = lfh.actor_therapist_id())), 0::bigint,
               'before: the own-schedule lookup finds no row for the admin');

-- ---- refusals: nothing changes ----
:as_owner
\set ON_ERROR_STOP off
\setenv STAFF_EMAIL nobody@example.invalid
\setenv STAFF_DISPLAY_NAME 'Test Therapist'
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%no account has that email; nothing changed', 'a missing account is refused, and says so');
SELECT test.ok(:'LAST_ERROR_MESSAGE' NOT LIKE '%example.invalid%', 'the refusal does not repeat the email');

\setenv STAFF_EMAIL parent.a@example.invalid
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%parent account, not staff; nothing changed', 'a parent account is refused, and says so');

-- SKILL.md §4.23: the one staff account is an admin; other staff roles are refused.
\setenv STAFF_EMAIL coordinator@example.invalid
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%not an admin account; nothing changed', 'a coordinator account is refused, and says so');
\setenv STAFF_EMAIL therapist.1@example.invalid
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%not an admin account; nothing changed', 'a therapist-role account is refused, and says so');

UPDATE lfh.app_user SET status = 'disabled' WHERE email = 'coordinator@example.invalid';
\setenv STAFF_EMAIL coordinator@example.invalid
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%disabled or erased; nothing changed', 'a disabled staff account is refused, and says so');
UPDATE lfh.app_user SET status = 'erased', erased_at = now() WHERE email = 'coordinator@example.invalid';
SELECT test.is((SELECT status::text FROM lfh.app_user WHERE email = 'coordinator@example.invalid'), 'erased', 'setup: the account is now erased');
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%disabled or erased; nothing changed', 'an erased account is refused, and says so');

\setenv STAFF_EMAIL ''
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%no email given; nothing changed', 'an empty email is refused');

\setenv STAFF_EMAIL admin.1@example.invalid
\setenv STAFF_DISPLAY_NAME ''
\ir ../../infra/staff-therapist.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%display name must be 1 to 120 characters; nothing changed', 'an empty display name is refused');
\set ON_ERROR_STOP on

:as_super
SELECT test.is((SELECT count(*) FROM lfh.therapist), :therapists::bigint, 'after the refusals: no therapist row was added');
SELECT test.is((SELECT count(*) FROM lfh.therapist_booking_type), :links::bigint, 'after the refusals: no booking-type link was added');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name IN ('therapist', 'therapist_booking_type')), :th_log_rows::bigint,
               'after the refusals: the change log has no new therapist rows');
SELECT count(*) AS log_rows, coalesce(max(id), 0) AS max_log_id FROM audit.change_log \gset

-- ---- first run: creates the rows (the email is matched whatever its case or spaces) ----
:as_owner
\setenv STAFF_EMAIL ' Admin.1@Example.Invalid '
\setenv STAFF_DISPLAY_NAME ' Test Therapist '
\ir ../../infra/staff-therapist.sql

:as_super
SELECT test.is((SELECT count(*) FROM lfh.therapist), :therapists::bigint + 1, 'first run: one therapist row added');
SELECT test.is((SELECT count(*) FROM lfh.therapist t WHERE t.user_id = test.uid('admin.1@example.invalid')
                  AND t.display_name = 'Test Therapist' AND t.is_active AND t.accepts_new_clients), 1::bigint,
               'first run: it belongs to that account, with the trimmed display name, active');
SELECT test.is((SELECT count(*) FROM lfh.therapist_booking_type x WHERE x.therapist_id = test.tid('admin.1@example.invalid') AND x.is_active),
               :single_types::bigint, 'first run: one active link per active single-client booking type');
SELECT test.is((SELECT count(*) FROM lfh.therapist_booking_type x JOIN lfh.booking_type b ON b.id = x.booking_type_id
                WHERE x.therapist_id = test.tid('admin.1@example.invalid') AND (b.is_class OR b.max_clients <> 1 OR NOT b.is_active)), 0::bigint,
               'first run: no link to a class or a type with more than one client (SKILL.md §5.30)');
SELECT test.is((SELECT count(*) FROM lfh.therapist_booking_type), :links::bigint + :single_types, 'first run: other therapists'' links untouched');
SELECT test.is((SELECT count(*) FROM lfh.therapist_weekly_hours h WHERE h.therapist_id = test.tid('admin.1@example.invalid'))
               + (SELECT count(*) FROM lfh.meeting_link m WHERE m.therapist_id = test.tid('admin.1@example.invalid')), 0::bigint,
               'first run: no weekly hours and no meeting link set');
-- SKILL.md §10.2: the triggers wrote the change log; the label comes from the login, with no actor.
SELECT test.is((SELECT count(*) FROM audit.change_log), :log_rows::bigint + 1 + :single_types,
               'first run: one change-log row per inserted row');
SELECT test.is((SELECT count(*) FROM audit.change_log c
                WHERE c.table_name IN ('therapist', 'therapist_booking_type') AND c.operation = 'INSERT'
                  AND c.db_user = 'lfh_owner' AND c.actor_role = 'migration' AND c.actor_user_id IS NULL
                  AND c.id > :max_log_id),
               1::bigint + :single_types, 'first run: those rows are labelled by the login (lfh_owner), with no actor');

-- ---- second run: changes nothing, also with another name and a link she has switched off ----
:as_owner
UPDATE lfh.therapist_booking_type SET is_active = false
WHERE therapist_id = test.tid('admin.1@example.invalid') AND booking_type_id = test.btid('speech_therapy');
:as_super
SELECT (SELECT count(*) FROM audit.change_log) AS log_rows_2,
       (SELECT updated_at FROM lfh.therapist WHERE user_id = test.uid('admin.1@example.invalid')) AS therapist_updated_at \gset
:as_owner
\setenv STAFF_EMAIL admin.1@example.invalid
\setenv STAFF_DISPLAY_NAME 'Another Name'
\ir ../../infra/staff-therapist.sql

:as_super
SELECT test.is((SELECT count(*) FROM lfh.therapist), :therapists::bigint + 1, 'second run: no second therapist row');
SELECT test.is((SELECT display_name FROM lfh.therapist WHERE user_id = test.uid('admin.1@example.invalid')), 'Test Therapist',
               'second run: the display name is not changed');
SELECT test.is((SELECT updated_at FROM lfh.therapist WHERE user_id = test.uid('admin.1@example.invalid')),
               :'therapist_updated_at'::timestamptz, 'second run: the therapist row is not touched');
SELECT test.is((SELECT count(*) FROM lfh.therapist_booking_type), :links::bigint + :single_types, 'second run: no link added');
SELECT test.is((SELECT is_active FROM lfh.therapist_booking_type
                WHERE therapist_id = test.tid('admin.1@example.invalid') AND booking_type_id = test.btid('speech_therapy')), false,
               'second run: a link that was switched off stays off');
SELECT test.is((SELECT count(*) FROM audit.change_log), :log_rows_2::bigint, 'second run: no change-log row');

-- ---- the app then finds the row: the Availability / My calendar lookup, as the signed-in admin on lfh_app ----
-- Same copy of THERAPIST_IN_SCOPE (apps/api/src/schedule/schedule.sql.ts) as above.
:as_admin
SELECT test.is(lfh.actor_therapist_id(), test.tid('admin.1@example.invalid'), 'after: actor_therapist_id() is the new row');
SELECT test.is((SELECT count(*) FROM lfh.therapist t
                WHERE t.id = coalesce(NULL::uuid, lfh.actor_therapist_id())
                  AND (lfh.is_office() OR t.id = lfh.actor_therapist_id())), 1::bigint,
               'after: the own-schedule lookup finds exactly the admin''s row');
-- Book for a family: the types offered for her are joined through her active links.
SELECT test.is((SELECT count(*) FROM lfh.booking_type b
                JOIN lfh.therapist_booking_type tb ON tb.booking_type_id = b.id AND tb.therapist_id = lfh.actor_therapist_id() AND tb.is_active
                WHERE b.is_active AND NOT b.is_class AND b.max_clients = 1),
               :single_types::bigint - 1, 'after: her bookable types are her active links (one was switched off above)');
-- And she can now do what the Availability screen does: set her own weekly hours.
SELECT test.lives($$INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
                    VALUES (lfh.actor_therapist_id(), 1, '09:00', '12:00', '2031-01-06')$$,
                  'after: she can save her own weekly hours through lfh_app');

:as_super
\set VERBOSITY default
