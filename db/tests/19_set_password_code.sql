-- ADR 0035 Decision 2 (SKILL.md §3.15, §3.19, §4.23; DM 1.1, 4.5; migration 0009): the database itself refuses a
-- `set_password` code for an account that is claimed or is a parent. Tried as real statements on the lfh_auth
-- login, bypassing the app: the write that should fail must fail. Synthetic accounts only (SKILL.md §1.3).
\ir _actors.psql

-- Setup (owner): one account for each state the rule names. No real password or secret can match these hashes.
:as_owner
INSERT INTO lfh.app_user (email, role, status, display_name) VALUES
  ('staff.unclaimed@example.invalid',  'admin',       'pending_verification', 'Synthetic Unclaimed Admin'),
  ('staff.unclaimed2@example.invalid', 'therapist',   'pending_verification', 'Synthetic Unclaimed Therapist'),
  ('staff.unclaimed3@example.invalid', 'coordinator', 'pending_verification', 'Synthetic Unclaimed Coordinator'),
  ('staff.disabled@example.invalid',   'coordinator', 'disabled',             'Synthetic Disabled Unclaimed');
INSERT INTO lfh.app_user (email, role, status, display_name, erased_at) VALUES
  ('staff.erased@example.invalid', 'coordinator', 'erased', 'Synthetic Erased', now());
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at) VALUES
  ('staff.pending.pw@example.invalid', 'therapist', 'pending_verification', 'Synthetic Pending With Password',
   '$argon2id$test-only$not-a-real-hash', now()),
  ('parent.pending@example.invalid',   'parent',    'pending_verification', 'Synthetic Pending Parent',
   '$argon2id$test-only$not-a-real-hash', now());

:as_super
SELECT (SELECT count(*) FROM lfh.auth_code) AS codes_before \gset

-- ---- the refusals (42501: new row violates the row-level security policy) -------------------------------
:as_auth
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('admin.1@example.invalid'), 'set_password', test.h('c1'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035: set_password code for an active staff account with a password (claimed) -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('therapist.1@example.invalid'), 'set_password', test.h('c2'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035: set_password code for an active therapist-role account -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('parent.a@example.invalid'), 'set_password', test.h('c3'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035: set_password code for an active parent -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('parent.pending@example.invalid'), 'set_password', test.h('c4'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035: set_password code for a parent still waiting to verify -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.disabled@example.invalid'), 'set_password', test.h('c5'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035 / ADR 0034 Decision 5: set_password code for a disabled unclaimed staff account -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.erased@example.invalid'), 'set_password', test.h('c6'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035: set_password code for an erased staff account -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.pending.pw@example.invalid'), 'set_password', test.h('c7'), now() + interval '15 minutes')$$,
                   '42501', 'DM 1.1: set_password code for a pending staff account that already has a password -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES ('00000000-0000-7000-8000-00000000dead', 'set_password', test.h('c8'), now() + interval '15 minutes')$$,
                   '42501', 'set_password code for a user that does not exist -> refused by the policy, before the foreign key');
-- The same row sent as INSERT ... SELECT (the shape of the change-of-email insert) is refused too.
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     SELECT u.id, 'set_password', test.h('c9'), now() + interval '15 minutes'
                     FROM lfh.app_user u WHERE u.email = 'admin.2@example.invalid'$$,
                   '42501', 'ADR 0035: the same refusal for INSERT ... SELECT');

:as_super
SELECT test.is((SELECT count(*) FROM lfh.auth_code), :codes_before::bigint, 'after the refusals: no code row was written');
SELECT test.is((SELECT count(*) FROM lfh.auth_code WHERE purpose = 'set_password'), 0::bigint, 'after the refusals: no set_password code exists');

-- ---- what stays allowed ----------------------------------------------------------------------------------
:as_auth
SELECT test.lives($$INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, expires_at)
                    VALUES ('00000000-0000-7000-8000-000000001901', test.uid('staff.unclaimed@example.invalid'), 'set_password',
                            test.h('ok1'), now() + interval '15 minutes')$$,
                  'ADR 0035: set_password code for an unclaimed admin account (pending, no password) -> allowed');
SELECT test.lives($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                    VALUES (test.uid('staff.unclaimed2@example.invalid'), 'set_password', test.h('ok2'), now() + interval '15 minutes')$$,
                  'DM 1.1: set_password code for an unclaimed therapist-role account -> allowed (any role but parent)');
SELECT test.lives($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                    VALUES (test.uid('staff.unclaimed3@example.invalid'), 'set_password', test.h('ok3'), now() + interval '15 minutes')$$,
                  'DM 1.1: set_password code for an unclaimed coordinator account -> allowed');
-- The other purposes are not narrowed by this rule.
SELECT test.lives($$INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, expires_at)
                    VALUES ('00000000-0000-7000-8000-000000001902', test.uid('admin.1@example.invalid'), 'reset_password',
                            test.h('ok4'), now() + interval '15 minutes')$$,
                  'control: a reset_password code for an active staff account is still allowed');
SELECT test.lives($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                    VALUES (test.uid('parent.a@example.invalid'), 'reset_password', test.h('ok5'), now() + interval '15 minutes')$$,
                  'control: a reset_password code for an active parent is still allowed');
SELECT test.lives($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                    VALUES (test.uid('parent.pending@example.invalid'), 'verify_email', test.h('ok6'), now() + interval '15 minutes')$$,
                  'control: a verify_email code for a pending parent is still allowed');
SELECT test.lives($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, new_email, expires_at)
                    VALUES (test.uid('parent.b@example.invalid'), 'change_email', test.h('ok7'), 'parent.b.new@example.invalid',
                            now() + interval '15 minutes')$$,
                  'control: a change_email code is still allowed');

-- ---- no way round the INSERT rule by UPDATE --------------------------------------------------------------
-- A code of another purpose can't be turned into a set_password code, nor moved to another account.
SELECT test.throws($$UPDATE lfh.auth_code SET purpose = 'set_password' WHERE id = '00000000-0000-7000-8000-000000001902'$$,
                   '42501', 'ADR 0035: lfh_auth cannot turn a reset_password code into a set_password code (no UPDATE on purpose)');
SELECT test.throws($$UPDATE lfh.auth_code SET user_id = test.uid('admin.1@example.invalid') WHERE id = '00000000-0000-7000-8000-000000001901'$$,
                   '42501', 'ADR 0035: lfh_auth cannot move a set_password code to another account (no UPDATE on user_id)');
SELECT test.throws($$UPDATE lfh.auth_code SET code_hash = test.h('swap') WHERE id = '00000000-0000-7000-8000-000000001901'$$,
                   '42501', 'lfh_auth cannot swap a stored code hash in place');
SELECT test.throws($$UPDATE lfh.auth_code SET expires_at = now() + interval '1 year' WHERE id = '00000000-0000-7000-8000-000000001901'$$,
                   '42501', 'lfh_auth cannot extend a code (§3.6: 15 minutes)');
-- What the auth module does to a code still works: count a try, mark it used, read it, delete it.
SELECT test.is(test.affected($$UPDATE lfh.auth_code SET attempts = attempts + 1 WHERE id = '00000000-0000-7000-8000-000000001901'$$),
               1::bigint, 'control: lfh_auth still counts a wrong try on a code');
SELECT test.is(test.affected($$UPDATE lfh.auth_code SET consumed_at = now() WHERE id = '00000000-0000-7000-8000-000000001902'$$),
               1::bigint, 'control: lfh_auth still marks a code used');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.auth_code WHERE purpose = 'set_password'$$), 3::bigint, 'control: lfh_auth still reads codes');

-- ---- once the account is claimed ---------------------------------------------------------------------------
-- The first password is set (the statement of DM 1.1: password, verified email and active in one UPDATE). The
-- code that was used can still be marked used afterwards, and no new set_password code can be issued.
SELECT test.is(test.affected($$UPDATE lfh.app_user SET password_hash = '$argon2id$test-only$not-a-real-hash', password_changed_at = now(),
                                      email_verified_at = now(), status = 'active'
                               WHERE id = test.uid('staff.unclaimed@example.invalid')$$),
               1::bigint, 'setup: the unclaimed admin account sets its first password and becomes active');
SELECT test.is(test.affected($$UPDATE lfh.auth_code SET consumed_at = now() WHERE id = '00000000-0000-7000-8000-000000001901'$$),
               1::bigint, 'the used set_password code can still be marked used after the account became active');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.unclaimed@example.invalid'), 'set_password', test.h('again'), now() + interval '15 minutes')$$,
                   '42501', 'ADR 0035: once claimed, the same account gets no further set_password code');
SELECT test.is(test.affected($$DELETE FROM lfh.auth_code WHERE id = '00000000-0000-7000-8000-000000001902'$$),
               1::bigint, 'control: lfh_auth still deletes a code');

-- ---- the other logins still have no way in (case 13 neighbours) -----------------------------------------
:as_app_none
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.unclaimed2@example.invalid'), 'set_password', test.h('x1'), now() + interval '15 minutes')$$,
                   '42501', 'lfh_app (no actor) writes a set_password code -> permission denied');
:as_admin
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.unclaimed2@example.invalid'), 'set_password', test.h('x2'), now() + interval '15 minutes')$$,
                   '42501', '§3.19: lfh_app as an admin writes a set_password code -> permission denied');
:as_worker
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('staff.unclaimed2@example.invalid'), 'set_password', test.h('x3'), now() + interval '15 minutes')$$,
                   '42501', 'lfh_worker writes a set_password code -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.auth_code$$, '42501', 'DM 3.7: lfh_worker never reads auth_code');

-- ---- catalog ---------------------------------------------------------------------------------------------
:as_super
SELECT test.is((SELECT string_agg(polname || ':' || polcmd::text, ',' ORDER BY polname) FROM pg_policy
                WHERE polrelid = 'lfh.auth_code'::regclass AND polname <> 'require_actor'),
               'auth_code_auth_delete:d,auth_code_auth_insert:a,auth_code_auth_select:r,auth_code_auth_update:w',
               'catalog: auth_code has one lfh_auth policy per command, and no FOR ALL policy');
SELECT test.is((SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'lfh.auth_code'::regclass AND p.polname LIKE 'auth\_code\_auth\_%'
                  AND p.polroles <> ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'lfh_auth')]), 0::bigint,
               'catalog: those policies are written TO lfh_auth only');
SELECT test.ok(NOT has_table_privilege('lfh_auth', 'lfh.auth_code', 'UPDATE')
               AND has_column_privilege('lfh_auth', 'lfh.auth_code', 'attempts', 'UPDATE')
               AND has_column_privilege('lfh_auth', 'lfh.auth_code', 'consumed_at', 'UPDATE')
               AND NOT has_column_privilege('lfh_auth', 'lfh.auth_code', 'purpose', 'UPDATE')
               AND NOT has_column_privilege('lfh_auth', 'lfh.auth_code', 'user_id', 'UPDATE')
               AND NOT has_column_privilege('lfh_auth', 'lfh.auth_code', 'code_hash', 'UPDATE'),
               'catalog: lfh_auth may UPDATE only attempts and consumed_at on auth_code');
