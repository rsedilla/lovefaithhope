-- infra/first-staff-account.sql and infra/first-staff-account-undo.sql: the one-time steps that create the first
-- staff account and undo a wrong address (SKILL.md §4.23; ADR 0034 Decisions 1, 2 and 5; infra/README.md
-- section 10). Run here exactly as on a server: the files themselves, as lfh_owner, with the values in psql's
-- environment. Synthetic accounts only (§1.3).
-- This database has the seeded cast, so it stands for staging. The production rules that need a database with
-- no staff account (create, "a staff account already exists", what the undo frees) are in infra/db/test/run.sh.
\ir _actors.psql

:as_super
SELECT (SELECT count(*) FROM lfh.app_user) AS users,
       (SELECT count(*) FROM lfh.auth_code) AS codes,
       (SELECT count(*) FROM lfh.notification) AS notices,
       (SELECT count(*) FROM lfh.user_session) AS sessions,
       (SELECT count(*) FROM lfh.therapist) AS therapists,
       (SELECT count(*) FROM lfh.staff_mfa) AS mfas,
       (SELECT count(*) FROM audit.change_log) AS log_rows,
       (SELECT coalesce(max(id), 0) FROM audit.change_log) AS max_log_id,
       (SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u) AS users_md5 \gset

-- ---- create: refusals, nothing changes -----------------------------------------------------------------
:as_owner
\set ON_ERROR_STOP off
\setenv STAFF_EMAIL first.admin@example.invalid
\setenv STAFF_EMAIL_AGAIN first.admin@example.invalid
\setenv STAFF_DISPLAY_NAME 'Synthetic First Admin'

\setenv LFH_ENV ''
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%LFH_ENV is not prod or staging; nothing changed', 'ADR 0034 Decision 5: a missing environment is refused');
\setenv LFH_ENV production
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%LFH_ENV is not prod or staging; nothing changed', 'ADR 0034 Decision 5: an unknown environment name is refused');
\setenv LFH_ENV dev
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%LFH_ENV is not prod or staging; nothing changed', 'ADR 0034 Decision 5: any other environment is refused');

\setenv LFH_ENV staging
\setenv STAFF_EMAIL_AGAIN first.admln@example.invalid
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%the two emails are not the same; nothing changed', 'ADR 0034 Decision 5: two different emails are refused');
SELECT test.ok(:'LAST_ERROR_MESSAGE' NOT LIKE '%example.invalid%', 'the refusal repeats neither email');
\setenv STAFF_EMAIL_AGAIN ''
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%the two emails are not the same; nothing changed', 'the email given only once is refused');

\setenv STAFF_EMAIL ''
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%no email given; nothing changed', 'an empty email is refused');
\setenv STAFF_EMAIL not-an-email
\setenv STAFF_EMAIL_AGAIN not-an-email
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%does not look like an email address; nothing changed', 'a value with no @ is refused');
\setenv STAFF_EMAIL 'first admin@example.invalid'
\setenv STAFF_EMAIL_AGAIN 'first admin@example.invalid'
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%does not look like an email address; nothing changed', 'an email with a space inside is refused');

\setenv STAFF_EMAIL first.admin@example.invalid
\setenv STAFF_EMAIL_AGAIN first.admin@example.invalid
\setenv STAFF_DISPLAY_NAME ''
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%display name must be 1 to 120 characters; nothing changed', 'an empty display name is refused');
\setenv STAFF_DISPLAY_NAME 'Synthetic First Admin'

-- The email is in use: a parent, a claimed admin, another staff role. Same refusal, no account named.
\setenv STAFF_EMAIL parent.a@example.invalid
\setenv STAFF_EMAIL_AGAIN parent.a@example.invalid
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%that email is already in use by another account; nothing changed', 'staging: a parent''s email is refused');
\setenv STAFF_EMAIL admin.1@example.invalid
\setenv STAFF_EMAIL_AGAIN admin.1@example.invalid
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%that email is already in use by another account; nothing changed', 'staging: a claimed admin''s email is refused (it is not "already there")');
\setenv STAFF_EMAIL ' Therapist.1@Example.Invalid '
\setenv STAFF_EMAIL_AGAIN therapist.1@example.invalid
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%that email is already in use by another account; nothing changed', 'staging: an email in use is found whatever its case or spaces');

-- Production with staff accounts present (here the seeded ones): a new email is refused.
\setenv LFH_ENV prod
\setenv STAFF_EMAIL first.admin@example.invalid
\setenv STAFF_EMAIL_AGAIN first.admin@example.invalid
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%a staff account already exists; nothing changed', 'ADR 0034 Decision 5: production with a staff account refuses a second one');
\set ON_ERROR_STOP on

:as_super
SELECT test.is((SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u), :'users_md5',
               'after the refusals: no account was added or changed');
SELECT test.is((SELECT count(*) FROM audit.change_log), :log_rows::bigint, 'after the refusals: the change log has no new row');

-- ---- create: first run on staging (the email is stored trimmed and in lower case) -----------------------
:as_owner
\setenv LFH_ENV staging
\setenv STAFF_EMAIL ' First.Admin@Example.Invalid '
\setenv STAFF_EMAIL_AGAIN 'first.admin@example.invalid'
\setenv STAFF_DISPLAY_NAME ' Synthetic First Admin '
\ir ../../infra/first-staff-account.sql

:as_super
SELECT test.is((SELECT count(*) FROM lfh.app_user), :users::bigint + 1, 'first run: one account added');
SELECT test.is((SELECT count(*) FROM lfh.app_user u WHERE u.email = 'first.admin@example.invalid'
                  AND u.role = 'admin' AND u.status = 'pending_verification' AND u.display_name = 'Synthetic First Admin'
                  AND u.password_hash IS NULL AND u.password_changed_at IS NULL AND u.email_verified_at IS NULL
                  AND u.last_signin_at IS NULL AND u.mfa_reset_at IS NULL), 1::bigint,
               'ADR 0034 Decision 1 and 2: role admin, waiting for its first password, the typed email and name, no password');
SELECT test.is((SELECT count(*) FROM lfh.auth_code), :codes::bigint, 'ADR 0034 Decision 2: the step wrote no code row');
SELECT test.is((SELECT count(*) FROM lfh.notification), :notices::bigint, 'ADR 0034 Decision 2: the step queued no email');
SELECT test.is((SELECT count(*) FROM lfh.user_session) + (SELECT count(*) FROM lfh.staff_mfa) + (SELECT count(*) FROM lfh.therapist),
               :sessions::bigint + :mfas + :therapists, 'the step made no session, no authenticator row and no therapist record');
-- SKILL.md §10.2: the trigger wrote the change log; the label comes from the login, with no actor.
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.id > :max_log_id), 1::bigint, 'first run: one change-log row');
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.id > :max_log_id AND c.table_name = 'app_user' AND c.operation = 'INSERT'
                  AND c.db_user = 'lfh_owner' AND c.actor_role = 'migration' AND c.actor_user_id IS NULL), 1::bigint,
               'first run: that row is labelled by the login (lfh_owner), with no actor');
-- The account can now ask for its first code on the sign-in login (migration 0009), and only that login makes it.
:as_auth
SELECT test.lives($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                    VALUES (test.uid('first.admin@example.invalid'), 'set_password', test.h('first'), now() + interval '15 minutes')$$,
                  'ADR 0035: lfh_auth can make the set_password code for the account the step created');
:as_super
DELETE FROM lfh.auth_code WHERE user_id = test.uid('first.admin@example.invalid');
SELECT (SELECT updated_at FROM lfh.app_user WHERE email = 'first.admin@example.invalid') AS first_updated_at,
       (SELECT count(*) FROM audit.change_log) AS log_rows_2 \gset

-- ---- create: second run changes nothing (also with another name, also when the environment says prod) ----
:as_owner
\setenv STAFF_EMAIL first.admin@example.invalid
\setenv STAFF_DISPLAY_NAME 'Another Name'
\ir ../../infra/first-staff-account.sql
\setenv LFH_ENV prod
\ir ../../infra/first-staff-account.sql
\setenv LFH_ENV staging

:as_super
SELECT test.is((SELECT count(*) FROM lfh.app_user), :users::bigint + 1, 'second run: no second account');
SELECT test.is((SELECT display_name FROM lfh.app_user WHERE email = 'first.admin@example.invalid'), 'Synthetic First Admin',
               'second run: the display name is not changed');
SELECT test.is((SELECT updated_at FROM lfh.app_user WHERE email = 'first.admin@example.invalid'), :'first_updated_at'::timestamptz,
               'second run: the account row is not touched');
SELECT test.is((SELECT count(*) FROM audit.change_log), :log_rows_2::bigint, 'second run: no change-log row');

-- ---- undo: refusals, nothing changes --------------------------------------------------------------------
-- More accounts for the undo to tell apart: an unclaimed therapist-role account (as an admin would create one),
-- a pending staff account that has a password, and a parent who has not verified yet.
:as_owner
INSERT INTO lfh.app_user (email, role, status, display_name) VALUES
  ('staff.unclaimed2@example.invalid', 'therapist', 'pending_verification', 'Synthetic Unclaimed Therapist');
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at) VALUES
  ('staff.pending.pw@example.invalid', 'therapist', 'pending_verification', 'Synthetic Pending With Password',
   '$argon2id$test-only$not-a-real-hash', now()),
  ('parent.pending@example.invalid',   'parent',    'pending_verification', 'Synthetic Pending Parent',
   '$argon2id$test-only$not-a-real-hash', now());
:as_super
SELECT (SELECT count(*) FROM lfh.app_user) AS users_3,
       (SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u) AS users_md5_3,
       (SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u
        WHERE u.email NOT IN ('first.admin@example.invalid', 'staff.unclaimed2@example.invalid')) AS others_md5_3 \gset

:as_owner
\set ON_ERROR_STOP off
\setenv FIRST_STAFF_UNDO_CONFIRM ''
\ir ../../infra/first-staff-account-undo.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%not confirmed; nothing changed', 'undo: no confirmation is refused');
\setenv FIRST_STAFF_UNDO_CONFIRM yes
\ir ../../infra/first-staff-account-undo.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%not confirmed; nothing changed', 'undo: "yes" is not the confirmation word');
\setenv FIRST_STAFF_UNDO_CONFIRM DISABLE
\ir ../../infra/first-staff-account-undo.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%not confirmed; nothing changed', 'undo: the confirmation word is matched exactly');
\setenv FIRST_STAFF_UNDO_CONFIRM disable
\setenv LFH_ENV ''
\ir ../../infra/first-staff-account-undo.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%LFH_ENV is not prod or staging; nothing changed', 'undo: a missing environment is refused');
\setenv LFH_ENV dev
\ir ../../infra/first-staff-account-undo.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%LFH_ENV is not prod or staging; nothing changed', 'undo: an unknown environment is refused');
\set ON_ERROR_STOP on
:as_super
SELECT test.is((SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u), :'users_md5_3',
               'undo refusals: no account was changed');

-- ---- undo: disables every unclaimed staff account, and only those ----------------------------------------
:as_owner
\setenv LFH_ENV staging
\setenv FIRST_STAFF_UNDO_CONFIRM disable
\ir ../../infra/first-staff-account-undo.sql

:as_super
SELECT test.is((SELECT string_agg(u.email || '=' || u.status::text, ',' ORDER BY u.email) FROM lfh.app_user u
                WHERE u.email IN ('first.admin@example.invalid', 'staff.unclaimed2@example.invalid')),
               'first.admin@example.invalid=disabled,staff.unclaimed2@example.invalid=disabled',
               'ADR 0034 Decision 5: the undo disabled every unclaimed staff account');
SELECT test.is((SELECT count(*) FROM lfh.app_user), :users_3::bigint, 'undo: every row is kept (SKILL.md §12.13)');
SELECT test.is((SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u
                WHERE u.email NOT IN ('first.admin@example.invalid', 'staff.unclaimed2@example.invalid')), :'others_md5_3',
               'undo: claimed staff, a pending staff account with a password, and every parent are untouched');
SELECT test.is((SELECT count(*) FROM lfh.app_user u WHERE u.email IN ('first.admin@example.invalid', 'staff.unclaimed2@example.invalid')
                  AND u.password_hash IS NULL AND u.role IN ('admin', 'therapist')), 2::bigint,
               'undo: it changed the status only (role kept, still no password)');
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c.table_name = 'app_user' AND c.operation = 'UPDATE'
                  AND c.db_user = 'lfh_owner' AND c.actor_role = 'migration' AND c.actor_user_id IS NULL
                  AND c.row_id IN (test.uid('first.admin@example.invalid'), test.uid('staff.unclaimed2@example.invalid'))), 2::bigint,
               'undo: the change log has one row per disabled account, labelled by the login, with no actor');
-- A disabled unclaimed account can't be claimed: no first-password code (migration 0009), no activation.
:as_auth
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('first.admin@example.invalid'), 'set_password', test.h('late'), now() + interval '15 minutes')$$,
                   '42501', 'after the undo: lfh_auth cannot make a set_password code for the disabled account');
SELECT test.throws($$UPDATE lfh.app_user SET password_hash = '$argon2id$test-only$not-a-real-hash', password_changed_at = now(),
                            email_verified_at = now(), status = 'active' WHERE id = test.uid('first.admin@example.invalid')$$,
                   'LF018', 'after the undo: lfh_auth cannot make the disabled account active');

-- ---- undo: second run finds nothing ------------------------------------------------------------------------
:as_super
SELECT (SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u) AS users_md5_4,
       (SELECT count(*) FROM audit.change_log) AS log_rows_4 \gset
:as_owner
\ir ../../infra/first-staff-account-undo.sql
:as_super
SELECT test.is((SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u), :'users_md5_4', 'undo twice: the second run changes no account');
SELECT test.is((SELECT count(*) FROM audit.change_log), :log_rows_4::bigint, 'undo twice: no change-log row');

-- ---- after the undo: the corrected run ----------------------------------------------------------------------
:as_owner
\set ON_ERROR_STOP off
\setenv STAFF_EMAIL first.admin@example.invalid
\setenv STAFF_EMAIL_AGAIN first.admin@example.invalid
\setenv STAFF_DISPLAY_NAME 'Synthetic First Admin'
\ir ../../infra/first-staff-account.sql
SELECT test.ok(:'LAST_ERROR_MESSAGE' LIKE '%that email is already in use by another account; nothing changed',
               'after the undo: the disabled address is still taken (the create step never switches an account back on)');
\set ON_ERROR_STOP on
\setenv STAFF_EMAIL first.admin.right@example.invalid
\setenv STAFF_EMAIL_AGAIN first.admin.right@example.invalid
\ir ../../infra/first-staff-account.sql
:as_super
SELECT test.is((SELECT count(*) FROM lfh.app_user u WHERE u.email = 'first.admin.right@example.invalid' AND u.role = 'admin'
                  AND u.status = 'pending_verification' AND u.password_hash IS NULL), 1::bigint,
               'after the undo: a run with the corrected address creates the account');
SELECT test.is((SELECT status::text FROM lfh.app_user WHERE email = 'first.admin@example.invalid'), 'disabled',
               'the create step never disables or re-enables anything: the wrong one stays disabled');
SELECT test.is((SELECT count(*) FROM lfh.auth_code) + (SELECT count(*) FROM lfh.notification), :codes::bigint + :notices,
               'ADR 0034 Decision 2: after every run above, still no code row and no queued email');
