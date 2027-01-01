-- ADR 0027 (SKILL.md §3.19, §3.20; migration 0008): lfh.check_invite() answers yes or no for an invite code at
-- sign-up, on the lfh_auth login only, and changes nothing. Case 13 (lfh_auth grants) for the new function.
-- Synthetic guardians and invites only (SKILL.md §1.3).
\ir _actors.psql

-- Setup (owner): one guardian record per invite, as the office would make them.
:as_owner
INSERT INTO lfh.guardian (id, full_name, contact_email, mobile_phone, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000001501', 'Synthetic Invitee Live', 'new.parent@example.invalid', '+15550101501', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001502', 'Synthetic Invitee Used', 'new.parent@example.invalid', '+15550101502', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001503', 'Synthetic Invitee Expired', 'new.parent@example.invalid', '+15550101503', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001504', 'Synthetic Invitee Voided', 'new.parent@example.invalid', '+15550101504', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001505', 'Synthetic Invitee Limit', 'new.parent@example.invalid', '+15550101505', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001506', 'Synthetic Invitee Email',   'invitee.1506@example.invalid', NULL, test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001507', 'Synthetic Invitee Without', NULL, '+15550101507', test.uid('admin.1@example.invalid'));
INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000001501', test.h('invite-live'),  now() + interval '72 hours', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001506', test.h('invite-email'), now() + interval '72 hours', test.uid('admin.1@example.invalid')),
  ('00000000-0000-7000-8000-000000001507', test.h('invite-without'), now() + interval '72 hours', test.uid('admin.1@example.invalid'));
INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id, consumed_at, consumed_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000001502', test.h('invite-used'), now() + interval '72 hours', test.uid('admin.1@example.invalid'),
   now(), test.uid('parent.c@example.invalid'));
INSERT INTO lfh.link_invite (guardian_id, code_hash, created_at, expires_at, created_by_user_id) VALUES
  ('00000000-0000-7000-8000-000000001503', test.h('invite-expired'), now() - interval '80 hours', now() - interval '8 hours',
   test.uid('admin.1@example.invalid'));
INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id, voided_at) VALUES
  ('00000000-0000-7000-8000-000000001504', test.h('invite-voided'), now() + interval '72 hours', test.uid('admin.1@example.invalid'), now());
INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id, failed_attempts) VALUES
  ('00000000-0000-7000-8000-000000001505', test.h('invite-limit'), now() + interval '72 hours', test.uid('admin.1@example.invalid'), 5);

-- Snapshot of every row the function could touch, to prove it changes none.
:as_super
CREATE TEMP TABLE before_snap AS
SELECT (SELECT md5(string_agg(i::text, '|' ORDER BY i.id)) FROM lfh.link_invite i) AS invites,
       (SELECT md5(string_agg(g::text, '|' ORDER BY g.id)) FROM lfh.guardian g) AS guardians,
       (SELECT count(*) FROM audit.auth_event) AS auth_events,
       (SELECT count(*) FROM audit.change_log) AS changes,
       (SELECT count(*) FROM audit.access_log) AS accesses;
GRANT SELECT ON before_snap TO PUBLIC;

-- Catalog: definer, owned by lfh_owner, pinned path, read-only, EXECUTE for lfh_auth only (§4.15, §4.16).
SELECT test.ok((SELECT prosecdef AND provolatile = 's' AND pg_get_userbyid(proowner) = 'lfh_owner'
                       AND proconfig @> '{"search_path=pg_catalog, lfh, pg_temp"}'
                FROM pg_proc WHERE oid = 'lfh.check_invite(bytea, text)'::regprocedure),
               'ADR 0027: check_invite is SECURITY DEFINER, STABLE, owned by lfh_owner, search_path pinned');
SELECT test.ok(has_function_privilege('lfh_auth', 'lfh.check_invite(bytea, text)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_app', 'lfh.check_invite(bytea, text)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_worker', 'lfh.check_invite(bytea, text)', 'EXECUTE')
               AND NOT has_function_privilege('lfh_backup', 'lfh.check_invite(bytea, text)', 'EXECUTE')
               AND NOT has_function_privilege('public', 'lfh.check_invite(bytea, text)', 'EXECUTE'),
               'case 13: check_invite is executable by lfh_auth only (not lfh_app, lfh_worker, lfh_backup or PUBLIC)');

-- Other logins can't call it (42501).
:as_app_none
SELECT test.throws($$SELECT lfh.check_invite(test.h('invite-live'), 'someone@example.invalid')$$, '42501',
                   'case 13: lfh_app (no actor) calls check_invite -> permission denied');
:as_parent_a
SELECT test.throws($$SELECT lfh.check_invite(test.h('invite-live'), 'someone@example.invalid')$$, '42501',
                   'case 13: lfh_app as Parent A calls check_invite -> permission denied');
:as_coordinator
SELECT test.throws($$SELECT lfh.check_invite(test.h('invite-live'), 'someone@example.invalid')$$, '42501',
                   'case 13: lfh_app as the coordinator calls check_invite -> permission denied');
:as_worker
SELECT test.throws($$SELECT lfh.check_invite(test.h('invite-live'), 'someone@example.invalid')$$, '42501',
                   'case 13: lfh_worker calls check_invite -> permission denied');

-- lfh_auth: yes only for a live invite.
:as_auth
SELECT test.is(lfh.check_invite(test.h('invite-live'), 'new.parent@example.invalid'), true,
               'ADR 0027: live invite, the email on record -> true');
SELECT test.is(lfh.check_invite(test.h('made-up'), 'new.parent@example.invalid'), false, 'ADR 0027: made-up code -> false');
SELECT test.is(lfh.check_invite(test.h('invite-used'), 'new.parent@example.invalid'), false, 'ADR 0027: used invite -> false');
SELECT test.is(lfh.check_invite(test.h('invite-expired'), 'new.parent@example.invalid'), false, 'ADR 0027: expired invite -> false');
SELECT test.is(lfh.check_invite(test.h('invite-voided'), 'new.parent@example.invalid'), false, 'ADR 0027: voided invite -> false');
SELECT test.is(lfh.check_invite(test.h('invite-limit'), 'new.parent@example.invalid'), false,
               'ADR 0027: invite at the 5-failure limit -> false');
SELECT test.is(lfh.check_invite(test.h('invite-email'), 'invitee.1506@example.invalid'), true,
               'ADR 0027: invite with a recorded email, same email -> true');
SELECT test.is(lfh.check_invite(test.h('invite-email'), 'someone.else@example.invalid'), false,
               'ADR 0027 / §3.21: invite with a recorded email, another email -> false');
-- ADR 0071 Decision 2: a live code of a contact with no email works with no email at all.
SELECT test.is(lfh.check_invite(test.h('invite-without'), e), false, 'ADR 0071: live code of a contact with no email, ' || e || ' -> false')
FROM unnest(ARRAY['someone@example.invalid', 'invitee.1506@example.invalid', '']) e;
-- Guardian run 2 (High): the answer must not depend on whether the typed email is recorded on some other invite.
SELECT test.is(lfh.check_invite(test.h('invite-live'), 'invitee.1506@example.invalid'),
               lfh.check_invite(test.h('invite-live'), 'fresh.person@example.invalid'),
               'Guardian run 2: a live code + an email recorded on another live invite -> the same answer as a fresh email (no leak)');
SELECT test.is(lfh.check_invite(test.h('made-up'), 'invitee.1506@example.invalid'), false,
               'ADR 0027: made-up code with a recorded email -> false');
SELECT test.is(lfh.check_invite(test.h('invite-email'), 'INVITEE.1506@example.invalid'), false,
               'ADR 0027: email not in lowercase (the API lowercases it) -> false');
SELECT test.is(lfh.check_invite('\x0102'::bytea, 'new.parent@example.invalid'), false, 'ADR 0027: a hash that is not 32 bytes -> false');
SELECT test.is(lfh.check_invite(NULL, 'new.parent@example.invalid'), false, 'ADR 0027: NULL code -> false');
SELECT test.is(lfh.check_invite(test.h('invite-live'), NULL), false, 'ADR 0027: NULL email -> false');

-- The login check (§4.16): any other caller of the definer function gets false, even the owner.
:as_owner
SELECT test.is(lfh.check_invite(test.h('invite-live'), 'new.parent@example.invalid'), false,
               'ADR 0027: called by lfh_owner -> false (only lfh_auth gets an answer)');

-- It changed nothing: no invite counted or used, no guardian, no audit row.
:as_super
SELECT test.is((SELECT md5(string_agg(i::text, '|' ORDER BY i.id)) FROM lfh.link_invite i), (SELECT invites FROM before_snap),
               'ADR 0027: check_invite changed no invite (no counter, no use, no void)');
SELECT test.is((SELECT md5(string_agg(g::text, '|' ORDER BY g.id)) FROM lfh.guardian g), (SELECT guardians FROM before_snap),
               'ADR 0027: check_invite changed no guardian record');
SELECT test.is((SELECT count(*) FROM audit.auth_event) + (SELECT count(*) FROM audit.change_log) + (SELECT count(*) FROM audit.access_log),
               (SELECT auth_events + changes + accesses FROM before_snap), 'ADR 0027: check_invite wrote no audit or log row');
