-- Case 8 (nobody changes their own role or status; only an admin changes roles; SKILL.md §4.19, ADR 0002) and
-- the column guards of DM 4.6 (M4, F2, F9, F16, G1, G3, M3), straight against the database.
\ir _actors.psql

:as_parent_a
SELECT test.throws($$UPDATE lfh.app_user SET role = 'admin' WHERE id = test.uid('parent.a@example.invalid')$$, 'LF018', 'case 8: parent makes self admin -> LF018');
SELECT test.throws($$UPDATE lfh.app_user SET status = 'disabled' WHERE id = test.uid('parent.a@example.invalid')$$, 'LF018', 'case 8: parent changes own status -> LF018');
SELECT test.is(test.affected($$UPDATE lfh.app_user SET role = 'admin' WHERE id = test.uid('parent.b@example.invalid')$$), 0::bigint, 'case 8: parent changes another account -> 0 rows');
SELECT test.throws($$UPDATE lfh.app_user SET display_name = 'Parent A renamed' WHERE id = test.uid('parent.a@example.invalid')$$, 'LF018', 'ADR 0055: a parent''s display name changes only with the contact name (change_own_name) -> LF018');
SELECT test.is(lfh.change_own_name('Parent A renamed'), 'done', 'parent changes own name (and display name) through change_own_name()');
SELECT test.throws($$UPDATE lfh.guardian SET user_id = test.uid('parent.b@example.invalid') WHERE id = test.gid('parent.a@example.invalid')$$, '42501', 'M4: parent sets guardian.user_id -> permission denied');
SELECT test.throws($$UPDATE lfh.app_user SET mfa_reset_at = now() WHERE id = test.uid('parent.a@example.invalid')$$, '42501', 'G1: lfh_app writes mfa_reset_at -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.user_session$$, '42501', 'G3: lfh_app reads user_session -> permission denied');
SELECT test.throws($$SELECT password_hash FROM lfh.app_user$$, '42501', 'lfh_app reads password_hash -> permission denied');
SELECT test.is(lfh.create_invite(test.gid('parent.a@example.invalid'), test.h('x'), now() + interval '1 day'), NULL::uuid, 'F9: create_invite by a parent -> NULL');

:as_coordinator
SELECT test.throws($$UPDATE lfh.app_user SET role = 'admin' WHERE id = test.uid('coordinator@example.invalid')$$, 'LF018', 'case 8: coordinator makes self admin -> LF018');
-- The coordinator has no UPDATE policy on app_user except the own row, so RLS stops these before the guard:
-- 0 rows changed (DM 4.6 expects LF018; the refusal comes one layer earlier).
SELECT test.is(test.affected($$UPDATE lfh.app_user SET role = 'coordinator' WHERE id = test.uid('therapist.2@example.invalid')$$), 0::bigint, 'case 8: coordinator changes another role -> 0 rows');
SELECT test.is(test.affected($$UPDATE lfh.app_user SET status = 'disabled' WHERE id = test.uid('parent.b@example.invalid')$$), 0::bigint, 'F2 (WAITING §16.14): coordinator disables a parent -> 0 rows');
:as_super
SELECT test.ok((SELECT role = 'therapist' FROM lfh.app_user WHERE email = 'therapist.2@example.invalid')
               AND (SELECT status = 'active' FROM lfh.app_user WHERE email = 'parent.b@example.invalid'), 'case 8 / F2: role and status unchanged');
:as_coordinator
SELECT test.throws($$INSERT INTO lfh.therapist (user_id, display_name) VALUES (test.uid('admin.2@example.invalid'), 'X')$$, 'LF018', 'F16: coordinator inserts a therapist row -> LF018 (admin only)');
SELECT test.throws($$SELECT code_hash FROM lfh.link_invite$$, '42501', 'F9: coordinator reads link_invite.code_hash -> permission denied');
SELECT test.throws($$INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id) VALUES (test.gid('parent.a@example.invalid'), test.h('x'), now() + interval '1 day', test.uid('coordinator@example.invalid'))$$,
                   '42501', 'F9: direct INSERT into link_invite -> permission denied');
SELECT test.is(lfh.create_invite(test.gid('parent.a@example.invalid'), test.h('x'), now() + interval '1 day'), NULL::uuid, 'F9: create_invite for a guardian that has an account -> NULL');

:as_therapist_1
SELECT test.throws($$UPDATE lfh.therapist SET user_id = test.uid('therapist.2@example.invalid') WHERE id = test.tid('therapist.1@example.invalid')$$, '42501', 'M4: therapist changes therapist.user_id -> permission denied');
SELECT test.throws($$UPDATE lfh.therapist SET is_active = false WHERE id = test.tid('therapist.1@example.invalid')$$, 'LF018', 'M4: therapist deactivates self -> LF018');
SELECT test.lives($$UPDATE lfh.therapist SET accepts_new_clients = false WHERE id = test.tid('therapist.1@example.invalid')$$, 'therapist changes own accepts_new_clients');
SELECT test.is(test.affected($$UPDATE lfh.therapist SET display_name = 'X' WHERE id = test.tid('therapist.2@example.invalid')$$), 0::bigint, 'therapist edits another therapist -> 0 rows');
SELECT test.is(lfh.create_invite(test.gid('parent.a@example.invalid'), test.h('x'), now() + interval '1 day'), NULL::uuid, 'F9: create_invite by a therapist -> NULL');
SELECT test.throws($$INSERT INTO lfh.push_subscription (user_id, session_id_hash, endpoint, p256dh, auth_secret) VALUES (test.uid('therapist.1@example.invalid'), test.h('s'), 'https://push.example.invalid/x', 'k', 'a')$$,
                   '42501', 'M3: lfh_app inserts a push subscription -> permission denied');

:as_admin
SELECT test.throws($$UPDATE lfh.app_user SET role = 'parent' WHERE id = test.uid('admin.1@example.invalid')$$, 'LF018', 'case 8: admin changes own role -> LF018');
SELECT test.throws($$UPDATE lfh.app_user SET status = 'disabled' WHERE id = test.uid('admin.1@example.invalid')$$, 'LF018', 'case 8: admin changes own status -> LF018');
SELECT test.throws_seq(ARRAY[$$UPDATE lfh.app_user SET status = 'disabled' WHERE id = test.uid('admin.2@example.invalid')$$, 'SET CONSTRAINTS ALL IMMEDIATE'],
                       'LF018', 'SKILL.md §3.14: disabling one of the last two admins -> LF018');
SELECT test.lives($$UPDATE lfh.app_user SET role = 'coordinator' WHERE id = test.uid('therapist.2@example.invalid')$$, 'case 8: admin changes another account role');
SELECT test.throws($$UPDATE lfh.app_user SET status = 'erased' WHERE id = test.uid('parent.c@example.invalid')$$, 'LF018', 'F2: status to erased only through the erasure functions -> LF018');
SELECT test.lives($$INSERT INTO lfh.app_user (id, email, role, status, display_name) VALUES ('00000000-0000-7000-8000-000000000801', 'staff.new@example.invalid', 'therapist', 'pending_verification', 'New Staff')$$, 'admin creates an unclaimed staff account');
SELECT test.throws($$INSERT INTO lfh.app_user (email, role, status, display_name) VALUES ('p.new@example.invalid', 'parent', 'pending_verification', 'P')$$, '42501', 'admin cannot create parent accounts on lfh_app');
SELECT test.lives($$INSERT INTO lfh.therapist (user_id, display_name) VALUES ('00000000-0000-7000-8000-000000000801', 'New Staff')$$, 'F16: admin inserts a therapist row');
SELECT test.throws($$INSERT INTO lfh.therapist (user_id, display_name) VALUES (test.uid('parent.c@example.invalid'), 'X')$$, 'LF018', 'F16: a parent account cannot become a therapist row');
SELECT test.lives($$UPDATE lfh.app_user SET status = 'disabled' WHERE id = '00000000-0000-7000-8000-000000000801'$$, 'admin disables an unclaimed staff account (no password)');
SELECT test.throws($$UPDATE lfh.app_user SET status = 'active' WHERE id = '00000000-0000-7000-8000-000000000801'$$, '23514', 'admin cannot make an account without a password active (CHECK)');

-- S12 / case 11: an admin disables Parent B; Parent B's sessions and push subscriptions are gone at once.
:as_owner
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
VALUES (test.h('pb-1'), test.uid('parent.b@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day'),
       (test.h('pb-2'), test.uid('parent.b@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day');
INSERT INTO lfh.push_subscription (user_id, session_id_hash, endpoint, p256dh, auth_secret)
VALUES (test.uid('parent.b@example.invalid'), test.h('pb-1'), 'https://push.example.invalid/pb', 'k', 'a');
:as_admin
SELECT test.lives($$UPDATE lfh.app_user SET status = 'disabled' WHERE id = test.uid('parent.b@example.invalid')$$, 'admin disables Parent B');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE user_id = test.uid('parent.b@example.invalid')), 0::bigint, 'S12 / case 11: disabled account has no session left');
SELECT test.is((SELECT count(*) FROM lfh.push_subscription WHERE user_id = test.uid('parent.b@example.invalid')), 0::bigint, 'S12 / case 11: and no push subscription');
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('parent.b@example.invalid') AND kind = 'status_changed'
                AND actor_user_id = test.uid('admin.1@example.invalid')), 1::bigint, 'the status change is logged with the admin as actor');
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('therapist.2@example.invalid') AND kind = 'role_changed'), 1::bigint, 'the role change is logged');
:as_parent_b
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'case 11: a disabled account sees nothing on lfh_app (actor_role NULL)');

-- Case 10, database half: a staff account with no enrolled TOTP sees nothing on lfh_app (F8).
:as_owner
DELETE FROM lfh.staff_mfa WHERE user_id = test.uid('therapist.1@example.invalid');
:as_therapist_1
SELECT test.is(lfh.actor_role(), NULL::text, 'case 10 (F8): staff without TOTP -> actor_role() NULL');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment$$) + test.rows($$SELECT 1 FROM lfh.client$$)
               + test.rows($$SELECT 1 FROM lfh.meeting_link$$) + test.rows($$SELECT 1 FROM lfh.appointment_participant$$),
               0::bigint, 'case 10 (F8): staff without TOTP sees 0 rows');
SELECT test.is(lfh.join_link(test.dyad()), NULL::text, 'case 10: staff without TOTP gets no Zoom link');
-- LF902: a claimed role that does not match the account.
:as_super
SELECT set_config('app.user_id', test.uid('parent.a@example.invalid')::text, false), set_config('app.role', 'admin', false);
SET SESSION AUTHORIZATION lfh_app;
SELECT test.throws($$SELECT lfh.actor_role()$$, 'LF902', 'SKILL.md §4.12: app.role that does not match the account -> LF902');
SELECT test.throws($$SELECT 1 FROM lfh.client$$, 'LF902', 'a mismatched role cannot read anything');
-- An lfh_app write with no actor at all is refused (require_actor / LF901).
:as_app_none
SELECT test.is(test.rows($$SELECT 1 FROM lfh.booking_type$$), 0::bigint, 'require_actor: lfh_app with no actor sees 0 rows');
SELECT test.throws($$INSERT INTO lfh.room (name) VALUES ('Room X')$$, '42501', 'require_actor: lfh_app with no actor cannot write');
