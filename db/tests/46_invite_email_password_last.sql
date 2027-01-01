-- Migration 0042 (ADR 0071, ADR 0072; SKILL.md §3.20, §3.21, §4.23; DM 1.1, 4.5-4.7): no invite code without an email
-- on record, and no parent account active with a password saved before its email was confirmed. Real statements on the
-- lfh_auth and lfh_app logins, bypassing the app: the write that should fail must fail. Synthetic people only (§1.3).
\ir _actors.psql

\set hash_old '''$argon2id$test-only$typed-before-the-code'''
\set hash_new '''$argon2id$test-only$typed-with-the-code'''
\set as_account 'RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION lfh_app; SELECT test.actor'

-- ---- 1. an email on record first (ADR 0071) --------------------------------------------------------------
:as_owner
INSERT INTO lfh.guardian (id, full_name, contact_email, mobile_phone, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000004601', 'Synthetic Without Email', NULL, '+15550104601', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000004602', 'Synthetic With Email', 'with.email@example.invalid', NULL, test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000004603', 'Synthetic Old Code', NULL, '+15550104603', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000004604', 'Synthetic Shared One', 'shared@example.invalid', NULL, test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000004605', 'Synthetic Shared Two', 'shared@example.invalid', NULL, test.uid('admin.1@example.invalid'));
-- A code made before 0042 for a contact with no email.
INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000004603', test.h('old-code'), now() + interval '1 day', test.uid('admin.1@example.invalid'));
-- Verified parent accounts with no contact record yet.
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at) VALUES
  ('no.record@example.invalid', 'parent', 'active', 'Synthetic No Record', '$argon2id$test-only$x', now(), now()),
  ('with.email@example.invalid', 'parent', 'active', 'Synthetic With Email', '$argon2id$test-only$x', now(), now()),
  ('shared@example.invalid', 'parent', 'active', 'Synthetic Shared', '$argon2id$test-only$x', now(), now());

:as_admin
SELECT test.is(lfh.create_invite('00000000-0000-7000-8000-000000004601', test.h('n1'), now() + interval '1 day'), NULL::uuid,
               'ADR 0071: create_invite by an admin for a contact with no email -> NULL');
:as_coordinator
SELECT test.is(lfh.create_invite('00000000-0000-7000-8000-000000004601', test.h('n1'), now() + interval '1 day'), NULL::uuid,
               'ADR 0071: create_invite by a coordinator for a contact with no email -> NULL');
SELECT test.is(lfh.guardian_has_email('00000000-0000-7000-8000-000000004601'), false, 'and guardian_has_email() says why, to the office');
SELECT test.ok(lfh.create_invite('00000000-0000-7000-8000-000000004602', test.h('with-1'), now() + interval '1 day') IS NOT NULL,
               'control: create_invite for a contact with an email -> an id');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.link_invite WHERE guardian_id = '00000000-0000-7000-8000-000000004601'), 0::bigint, 'the refusal wrote no code');

:as_auth
SELECT test.is(lfh.check_invite(test.h('old-code'), 'anyone@example.invalid'), false, 'ADR 0071: check_invite, a live code of a contact with no email -> false');
SELECT test.is(lfh.check_invite(test.h('with-1'), 'with.email@example.invalid'), true, 'control: a code with the email on record -> true');

:as_account ('no.record@example.invalid');
SELECT test.is(lfh.consume_invite(test.h('old-code')), 'invalid'::lfh.invite_result, 'ADR 0071: consume_invite, a live code of a contact with no email -> invalid');
:as_super
SELECT test.is((SELECT user_id FROM lfh.guardian WHERE id = '00000000-0000-7000-8000-000000004603'), NULL::uuid, 'and the contact got no account');

-- ---- 2. a changed email voids the live code --------------------------------------------------------------
:as_coordinator
SELECT test.is(lfh.set_contact_email('00000000-0000-7000-8000-000000004602', 'with.email@example.invalid'), 'same', 'the same email again changes nothing');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.link_invite WHERE code_hash = test.h('with-1') AND voided_at IS NULL), 1::bigint, 'and the code stays live');
:as_coordinator
SELECT test.is(lfh.set_contact_email('00000000-0000-7000-8000-000000004602', 'changed@example.invalid'), 'done', 'the office changes the email');
SELECT test.is(lfh.set_contact_email('00000000-0000-7000-8000-000000004603', 'first@example.invalid'), 'done', 'the office adds a first email');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.link_invite WHERE code_hash IN (test.h('with-1'), test.h('old-code')) AND voided_at IS NOT NULL), 2::bigint,
               'both live codes are voided: the one for the old email and the one made without an email');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name = 'link_invite' AND operation = 'UPDATE' AND 'voided_at' = ANY (changed_columns)), 2::bigint,
               'each void is in the change log');
:as_auth
SELECT test.is(lfh.check_invite(test.h('with-1'), e), false, 'the voided code, ' || e || ' -> false')
FROM unnest(ARRAY['with.email@example.invalid', 'changed@example.invalid']) e;
SELECT test.is(lfh.check_invite(test.h('old-code'), 'first@example.invalid'), false, 'a code made without an email stays dead once an email is added');
-- A direct UPDATE by the office (it has the column grant) voids too: the rule is on the table.
:as_coordinator
SELECT lfh.create_invite('00000000-0000-7000-8000-000000004602', test.h('with-2'), now() + interval '1 day') AS with_2 \gset
UPDATE lfh.guardian SET contact_email = 'with.email@example.invalid' WHERE id = '00000000-0000-7000-8000-000000004602';
SELECT test.ok((SELECT voided_at IS NOT NULL FROM lfh.link_invite WHERE id = :'with_2'), 'a direct UPDATE of contact_email voids the live code too');
-- Redeeming clears the contact's email; the code it used is marked used, not voided.
SELECT lfh.create_invite('00000000-0000-7000-8000-000000004602', test.h('with-3'), now() + interval '1 day') AS with_3 \gset
:as_account ('with.email@example.invalid');
SELECT test.is(lfh.consume_invite(test.h('with-3')), 'linked'::lfh.invite_result, 'the code with the email on record links the account');
:as_super
SELECT test.ok((SELECT consumed_at IS NOT NULL AND voided_at IS NULL FROM lfh.link_invite WHERE id = :'with_3'), 'and is used, not voided');

-- Two contacts with the same email, each with a live code: only the newest code works (as before 0042).
:as_owner
INSERT INTO lfh.link_invite (guardian_id, code_hash, created_at, expires_at, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000004604', test.h('shared-older'), now() - interval '1 hour', now() + interval '1 day', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000004605', test.h('shared-newer'), now(), now() + interval '1 day', test.uid('admin.1@example.invalid'));
:as_auth
SELECT test.ok(lfh.check_invite(test.h('shared-older'), 'shared@example.invalid') AND lfh.check_invite(test.h('shared-newer'), 'shared@example.invalid'),
               'two contacts, one email: sign-up takes either code');
:as_account ('shared@example.invalid');
SELECT test.is(lfh.consume_invite(test.h('shared-older')), 'invalid'::lfh.invite_result, 'two contacts, one email: the older code is refused');
:as_super
SELECT test.is((SELECT failed_attempts FROM lfh.link_invite WHERE code_hash = test.h('shared-newer')), 1::smallint, '... and counts as a wrong try on the newer one');
:as_account ('shared@example.invalid');
SELECT test.is(lfh.consume_invite(test.h('shared-newer')), 'linked'::lfh.invite_result, '... and the newer code links');

-- ---- 3. the password only with the emailed code (ADR 0072) ------------------------------------------------
:as_owner
INSERT INTO lfh.app_user (id, email, role, status, display_name, password_hash, password_changed_at) VALUES
  ('00000000-0000-7000-8000-000000004611', 'old.waiting@example.invalid', 'parent', 'pending_verification', 'Typed By A Stranger', :hash_old, now()),
  ('00000000-0000-7000-8000-000000004612', 'new.waiting@example.invalid', 'parent', 'pending_verification', 'Not given yet', NULL, NULL),
  ('00000000-0000-7000-8000-000000004613', 'paused.waiting@example.invalid', 'parent', 'pending_verification', 'Not given yet', NULL, NULL),
  ('00000000-0000-7000-8000-000000004614', 'unclaimed.admin@example.invalid', 'admin', 'pending_verification', 'Synthetic Unclaimed', NULL, NULL);

:as_auth
SELECT test.throws($$UPDATE lfh.app_user SET status = 'active', email_verified_at = now() WHERE id = '00000000-0000-7000-8000-000000004611'$$,
                   'LF018', 'ADR 0072 Decision 6: as lfh_auth, a parent with a password typed earlier is made active -> refused');
SELECT test.throws($$UPDATE lfh.app_user SET status = 'active', email_verified_at = now(), password_hash = '$argon2id$x', password_changed_at = now()
                     WHERE id = '00000000-0000-7000-8000-000000004612'$$,
                   'LF018', 'ADR 0072 Decision 6: as lfh_auth, password and active status without a code -> refused');
SELECT test.throws($$UPDATE lfh.app_user SET password_hash = '$argon2id$x', password_changed_at = now() WHERE id = '00000000-0000-7000-8000-000000004612'$$,
                   'LF018', 'ADR 0072: a password on a parent account that waits -> refused');
SELECT test.throws($$UPDATE lfh.app_user SET email_verified_at = now() WHERE id = '00000000-0000-7000-8000-000000004611'$$,
                   'LF018', 'ADR 0072: marking its email confirmed by itself -> refused');
SELECT test.throws($$UPDATE lfh.app_user SET display_name = 'Someone Else' WHERE id = '00000000-0000-7000-8000-000000004612'$$,
                   '42501', 'lfh_auth still has no grant to change a name');
-- An admin can't make it active either (the email is not confirmed).
:as_admin
SELECT test.throws($$UPDATE lfh.app_user SET status = 'active' WHERE id = '00000000-0000-7000-8000-000000004611'$$, '23514',
                   'ADR 0072: an admin sets a parent account that waits to active -> refused');

-- Codes. verify_email is only for a parent account that waits (§4.23).
:as_auth
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES ('00000000-0000-7000-8000-000000004614', 'verify_email', test.h('v0'), now() + interval '15 minutes')$$,
                   '42501', '§4.23: a verify_email code for an unclaimed staff account -> refused');
SELECT test.throws($$INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                     VALUES (test.uid('parent.a@example.invalid'), 'verify_email', test.h('v0'), now() + interval '15 minutes')$$,
                   '42501', 'a verify_email code for an active parent -> refused');
INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, expires_at) VALUES
  ('00000000-0000-7000-8000-000000004621', '00000000-0000-7000-8000-000000004611', 'verify_email', test.h('v1'), now() + interval '15 minutes'),
  ('00000000-0000-7000-8000-000000004622', '00000000-0000-7000-8000-000000004612', 'verify_email', test.h('v2'), now() + interval '15 minutes'),
  ('00000000-0000-7000-8000-000000004623', '00000000-0000-7000-8000-000000004613', 'verify_email', test.h('v3'), now() + interval '15 minutes'),
  ('00000000-0000-7000-8000-000000004624', '00000000-0000-7000-8000-000000004614', 'set_password', test.h('v4'), now() + interval '15 minutes'),
  ('00000000-0000-7000-8000-000000004625', test.uid('parent.a@example.invalid'), 'reset_password', test.h('v5'), now() + interval '15 minutes');
-- A staff row written by the owner, past the policy: the function refuses it by itself.
:as_owner
INSERT INTO lfh.auth_code (id, user_id, purpose, code_hash, expires_at)
VALUES ('00000000-0000-7000-8000-000000004626', '00000000-0000-7000-8000-000000004614', 'verify_email', test.h('v6'), now() + interval '15 minutes');

-- Who may call it.
SELECT test.ok(has_function_privilege('lfh_auth', 'lfh.finish_parent_sign_up(uuid, text, text)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_app', 'lfh.finish_parent_sign_up(uuid, text, text)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_worker', 'lfh.finish_parent_sign_up(uuid, text, text)', 'EXECUTE')
               AND NOT has_function_privilege('public', 'lfh.finish_parent_sign_up(uuid, text, text)', 'EXECUTE'),
               'case 13: finish_parent_sign_up is executable by lfh_auth only');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004621', :hash_new, 'Owner'), false, 'called by lfh_owner -> false');

:as_super
CREATE TEMP TABLE waiting_before AS SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) AS s FROM lfh.app_user u;
INSERT INTO audit.auth_event (user_id, kind) SELECT '00000000-0000-7000-8000-000000004613', 'signin_failed' FROM generate_series(1, 5);
:as_auth
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004626', :hash_new, 'X'), false, '§4.23: an unclaimed admin, even with a verify_email row -> false');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004624', :hash_new, 'X'), false, '§4.23: an unclaimed admin''s set_password code -> false');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004625', :hash_new, 'X'), false, 'an active parent''s reset code -> false');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004623', :hash_new, 'X'), false, '§3.15: during a cool-down -> false');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-0000000046ff', :hash_new, 'X'), false, 'a code that does not exist -> false');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004621', 'a plain password', 'X'), false, '§3.4: something that is not an Argon2id hash -> false');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004621', NULL, 'X'), false, 'no password -> false');
SELECT test.throws($$SELECT lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004621', '$argon2id$x', '')$$, '23514', 'an empty name -> refused');
-- A code that ran out, and one at its 5-try limit.
:as_owner
UPDATE lfh.auth_code SET expires_at = now() - interval '1 second' WHERE id = '00000000-0000-7000-8000-000000004622';
:as_auth
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004622', :hash_new, 'X'), false, '§3.6: an expired code -> false');
:as_owner
UPDATE lfh.auth_code SET expires_at = now() + interval '15 minutes', attempts = 5 WHERE id = '00000000-0000-7000-8000-000000004622';
:as_auth
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004622', :hash_new, 'X'), false, '§3.6: a code at its 5 tries -> false');
:as_super
SELECT test.is((SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM lfh.app_user u), (SELECT s FROM waiting_before), 'every refusal changed no account');
SELECT test.is((SELECT count(*) FROM lfh.auth_code WHERE consumed_at IS NOT NULL), 0::bigint, 'and used no code up');

-- The right code: everything in one step, over what was typed earlier (Decision 4).
:as_auth
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004621', :hash_new, 'Synthetic Real Parent'), true, 'the live code of a parent account that waits -> true');
SELECT test.is(lfh.finish_parent_sign_up('00000000-0000-7000-8000-000000004621', :hash_new, 'Again'), false, 'a second time -> false');
:as_super
SELECT test.ok((SELECT status = 'active' AND password_hash = :hash_new AND display_name = 'Synthetic Real Parent'
                       AND email_verified_at = password_changed_at AND email_verified_at IS NOT NULL
                FROM lfh.app_user WHERE email = 'old.waiting@example.invalid'),
               'ADR 0072 Decisions 1, 2, 4: password, name, confirmed email and status saved together; the stranger''s are gone');
SELECT test.ok((SELECT consumed_at IS NOT NULL FROM lfh.auth_code WHERE id = '00000000-0000-7000-8000-000000004621'), 'and the code is used up');
SELECT test.ok((SELECT status = 'pending_verification' AND password_hash IS NULL AND email_verified_at IS NULL
                FROM lfh.app_user WHERE email = 'unclaimed.admin@example.invalid'), '§4.23: the unclaimed admin is as it was');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM audit.change_log
                           WHERE coalesce(old_row::text, '') || coalesce(new_row::text, '') ~ 'argon2id|Synthetic Real Parent|Typed By A Stranger'),
               'case 14: no password hash and no name in the change log');
