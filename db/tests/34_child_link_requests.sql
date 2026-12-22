-- Child link requests (ADR 0051, ADR 0023; SKILL.md §3.22, §3.23, §4.23, §5.11, §8.9, §12.13; migrations 0019-0024),
-- straight against the database as lfh_app. Cases 1, 4, 5, 8, 9 and 14 (database half) and the rules of each answer.
-- Synthetic children only. IDs: ...34xx.
\ir _actors.psql

:as_super
-- Adds a child and asks for a link, as the API does (two inserts as lfh_app). Returns the link ID.
CREATE FUNCTION test.ask(p_client uuid, p_given text, p_family text, p_dob date, p_parent text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v uuid := gen_random_uuid();
BEGIN
  INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
  VALUES (p_client, p_given, p_family, p_dob, test.uid(p_parent));
  INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
  VALUES (v, test.gid(p_parent), p_client, 'mother', 'pending', test.uid(p_parent));
  RETURN v;
END $$;
CREATE FUNCTION test.lk(p_client uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM lfh.guardian_client_link WHERE client_id = p_client AND identity_checked_at IS NULL ORDER BY created_at LIMIT 1 $$;
CREATE FUNCTION test.st(p_client uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT status::text FROM lfh.guardian_client_link WHERE id = test.lk(p_client) $$;
CREATE FUNCTION test.mails(p_link uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT string_agg(kind::text, ',' ORDER BY kind::text) FROM lfh.notification
  WHERE link_id = p_link AND channel = 'email' AND status = 'pending' AND recipient_guardian_id IS NOT NULL $$;
\set k1 '''00000000-0000-7000-8000-000000003401'''
\set k2 '''00000000-0000-7000-8000-000000003402'''
\set k3 '''00000000-0000-7000-8000-000000003403'''
\set k4 '''00000000-0000-7000-8000-000000003404'''
\set k5 '''00000000-0000-7000-8000-000000003405'''

-- ===== What a parent may send (case 9)
:as_parent_a
SELECT test.ok(test.ask(:k1, 'Kid', 'One', date '2021-05-03', 'parent.a@example.invalid') IS NOT NULL, 'a parent adds a child and asks for a link');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client WHERE id = '00000000-0000-7000-8000-000000003401'$$), 1::bigint, 'case 4: while it waits the parent sees what they sent');
SELECT test.throws($$INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                     VALUES ('Kid', 'Future', (now() AT TIME ZONE 'Asia/Manila')::date + 1, test.uid('parent.a@example.invalid'))$$, '23514', 'a birth date tomorrow (Manila) -> 23514');
SELECT test.lives($$INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                    VALUES ('Kid', 'Today', (now() AT TIME ZONE 'Asia/Manila')::date, test.uid('parent.a@example.invalid'))$$, 'a birth date today (Manila) is accepted');
SELECT test.throws($$UPDATE lfh.client SET date_of_birth = (now() AT TIME ZONE 'Asia/Manila')::date + 1 WHERE id = '00000000-0000-7000-8000-000000003401'$$, '23514', 'an edit to a future birth date -> 23514');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('parent.a@example.invalid'), revoked_at = now(), revoke_reason = 'guardian_request'
                     WHERE client_id = '00000000-0000-7000-8000-000000003401'$$, 'LF018', 'case 9: a parent changes the request row directly -> LF018');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET status = 'refused' WHERE client_id = '00000000-0000-7000-8000-000000003401'$$, 'LF018', 'case 9: a parent refuses a request -> LF018');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET request_version = 9 WHERE client_id = '00000000-0000-7000-8000-000000003401'$$, '42501', 'nobody writes the version (no column grant)');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET identity_checked_at = now() WHERE client_id = '00000000-0000-7000-8000-000000003401'$$, '42501', 'nobody writes the identity check (no column grant)');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000003499', 'Kid', 'X', date '2020-01-01', test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, request_version)
    VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003499', 'mother', 'pending', test.uid('parent.a@example.invalid'), 5)$$], 'LF018', 'case 9: a request with a chosen version -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000003499', 'Kid', 'X', date '2020-01-01', test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, identity_checked_by_user_id, identity_checked_at)
    VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003499', 'mother', 'pending', test.uid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), now())$$], 'LF018', 'case 9: a request that claims the identity check -> LF018');

-- ===== Only the office answers; nobody else learns anything (cases 1, 5, 8)
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), 1, NULL)::text, 'not_found', 'case 9: a parent confirms their own request -> not_found');
SELECT test.is(lfh.refuse_link_request(test.lk(:k1), 1, 'other')::text, 'not_found', 'a parent refuses -> not_found');
SELECT test.is(lfh.link_request_to_client(test.lk(:k1), 1, test.cid('B1'), true)::text, 'not_found', 'case 1: a parent links another family''s child to their own request -> not_found');
SELECT test.is(test.rows(format('SELECT * FROM lfh.possible_matches(%L)', :k1)), 0::bigint, 'a parent gets no match');
SELECT test.is(lfh.clinic_holds_client(test.cid('B1')), false, 'a parent can''t ask whether the clinic holds a child');
SELECT test.throws($$SELECT lfh.lock_link_request(gen_random_uuid(), 1)$$, '42501', 'lock_link_request() is internal');
:as_therapist_1
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), 1, NULL)::text, 'not_found', 'case 5: a therapist confirms -> not_found');
SELECT test.is(lfh.refuse_link_request(test.lk(:k1), 1, 'other')::text, 'not_found', 'case 5: a therapist refuses -> not_found');
SELECT test.is(lfh.link_request_to_client(test.lk(:k1), 1, test.cid('A1'), true)::text, 'not_found', 'case 5: a therapist links -> not_found');
SELECT test.is(test.rows(format('SELECT * FROM lfh.possible_matches(%L)', :k1)), 0::bigint, 'case 5: a therapist gets no match');
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.guardian_client_link WHERE client_id = %L', :k1)), 0::bigint, 'case 5: a therapist sees no request');
:as_parent_b
SELECT test.is(lfh.withdraw_own_request(:k1)::text, 'not_found', 'case 1: Parent B withdraws Parent A''s request -> not_found');
SELECT test.is(lfh.withdraw_own_request(gen_random_uuid())::text, 'not_found', 'case 1: the same answer as for an unknown ID');
SELECT test.is(lfh.lock_own_request(:k1)::text, 'not_found', 'case 1: Parent B edits Parent A''s request -> not_found');
:as_app_none
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), 1, NULL)::text, 'not_found', 'no actor -> not_found');
:as_super
SELECT test.is(test.st(:k1), 'pending', 'and the request still waits');

-- The office can't go round the functions.
:as_coordinator
SELECT test.throws($$UPDATE lfh.guardian_client_link SET status = 'confirmed', confirmed_by_user_id = test.uid('coordinator@example.invalid'), confirmed_at = now()
                     WHERE client_id = '00000000-0000-7000-8000-000000003401'$$, 'LF018', 'the office confirms a waiting request directly (no version) -> LF018');
SELECT test.throws($$UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('coordinator@example.invalid'), revoked_at = now(), revoke_reason = 'other'
                     WHERE client_id = '00000000-0000-7000-8000-000000003401'$$, 'LF018', 'the office revokes a waiting request directly -> LF018');
SELECT test.throws($$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
                     VALUES (test.gid('parent.a@example.invalid'), test.cid('B1'), 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now())$$,
                   'LF018', 'SKILL.md §3.22: the office links a held child to a parent with an account, without a request -> LF018');
-- 0037 (ADR 0054 Decision 4): a brand-new child too needs the identity check, so it goes through add_family() (40_add_family.sql).
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000003490', 'Kid', 'Office', date '2020-01-01', test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
    VALUES ('00000000-0000-7000-8000-000000003491', test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000003490', 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now())$$],
  'LF018', 'the office links a brand-new child to a parent with an account directly, with no identity check -> LF018');
SELECT test.is((SELECT answer FROM lfh.add_family(test.gid('parent.b@example.invalid'), NULL, NULL, NULL, NULL, 'Kid', 'Office', date '2020-01-01', 'mother', true, NULL)),
               'done', 'positive control: the office adds a brand-new child of a known family, with the check');
-- A child staff made earlier, with no link and no seat: the clinic holds it all the same (clinic_holds_client()).
SELECT test.lives($$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
                    VALUES ('00000000-0000-7000-8000-000000003492', 'Kid', 'Earlier', date '2020-01-01', test.uid('coordinator@example.invalid'))$$, 'the office adds a child and stops there');
SELECT test.is((SELECT lfh.clinic_holds_client('00000000-0000-7000-8000-000000003492')), true, 'the clinic holds that child');
SELECT test.throws($$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
                     VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003492', 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now())$$,
                   'LF018', 'SKILL.md §3.22: a child staff made earlier, no link and no seat yet, to a parent with an account -> LF018');
SELECT test.throws_seq(ARRAY[
  $$UPDATE lfh.client SET given_name = 'Kido' WHERE id = '00000000-0000-7000-8000-000000003492'$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
    VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003492', 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now())$$],
  'LF018', 'touching the child in the same transaction doesn''t make it new -> LF018');
SELECT test.throws($$UPDATE lfh.client SET created_at = now() WHERE id = '00000000-0000-7000-8000-000000003492'$$, '42501', 'created_at can''t be moved to now (no column grant) -> 42501');
SELECT test.throws($$INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id, created_at)
                     VALUES ('Kid', 'Clock', date '2020-01-01', test.uid('coordinator@example.invalid'), now() + interval '1 hour')$$, 'LF018', 'a child with a chosen created_at -> LF018');
-- A fake request (guardian finding 1): the office makes a new child and a waiting link that names Parent A as the one
-- who asked, then answers it with a child the clinic holds. The guard stops the second step.
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000003493', 'Kid', 'Fake', date '2020-01-01', test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
    VALUES ('00000000-0000-7000-8000-000000003494', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003493', 'mother', 'pending', test.uid('parent.a@example.invalid'))$$,
  $$SELECT lfh.link_request_to_client('00000000-0000-7000-8000-000000003494', 1, test.cid('B1'), true)$$],
  'LF018', 'SKILL.md §3.22: the office fakes Parent A''s request for a new child and answers it with a held child -> LF018');
-- And if such a row existed anyway (made by the owner here), it is no request: no answer finds it.
:as_super
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
VALUES ('00000000-0000-7000-8000-000000003495', 'Kid', 'Owner', date '2020-01-01', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (id, guardian_id, client_id, relationship, status, requested_by_user_id)
VALUES ('00000000-0000-7000-8000-000000003496', test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003495', 'mother', 'pending', test.uid('parent.a@example.invalid'));
:as_coordinator
SELECT test.is((SELECT lfh.link_request_to_client('00000000-0000-7000-8000-000000003496', 1, test.cid('B1'), true))::text, 'not_found',
               'a waiting row for a child the parent didn''t add is not a request: linking it to a held child -> not_found');
SELECT test.is((SELECT lfh.confirm_link_request('00000000-0000-7000-8000-000000003496', 1, '{}'))::text, 'not_found', '... confirming it -> not_found');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.guardian_client_link WHERE guardian_id = test.gid('parent.a@example.invalid') AND client_id = test.cid('B1')), 0::bigint,
               'Parent A is not linked to B1');
DELETE FROM lfh.guardian_client_link WHERE id = '00000000-0000-7000-8000-000000003496';
:as_super
SELECT test.is(test.mails('00000000-0000-7000-8000-000000003491'), NULL, 'no "linked" email for a link staff made (booking-emails spec §6.7)');

-- ===== Versions: an answer to old details is refused
:as_parent_a
SELECT test.is(test.affected(format('UPDATE lfh.client SET given_name = %L WHERE id = %L', 'Kidd', :k1)), 1::bigint, 'the parent edits while it waits');
SELECT test.is((SELECT request_version FROM lfh.guardian_client_link WHERE client_id = :k1), 2, 'the edit makes version 2');
SELECT test.is(test.affected(format('UPDATE lfh.client SET given_name = %L WHERE id = %L', 'Kidd', :k1)), 1::bigint, 'the same values again');
SELECT test.is((SELECT request_version FROM lfh.guardian_client_link WHERE client_id = :k1), 2, 'an edit that changes nothing keeps the version');
:as_coordinator
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), 1, NULL)::text, 'changed', 'confirm for version 1 -> changed');
SELECT test.is(lfh.refuse_link_request(test.lk(:k1), 1, 'other')::text, 'changed', 'refuse for version 1 -> changed');
SELECT test.is(lfh.link_request_to_client(test.lk(:k1), 1, test.cid('A1'), true)::text, 'changed', 'link for version 1 -> changed');
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), NULL, NULL)::text, 'changed', 'an answer without a version -> changed');
SELECT test.is(lfh.confirm_link_request(gen_random_uuid(), 1, NULL)::text, 'not_found', 'an unknown request -> not_found');
SELECT test.is(lfh.confirm_link_request((SELECT id FROM lfh.guardian_client_link WHERE client_id = test.cid('B1')), 1, NULL)::text, 'not_found', 'a link no parent asked for is not a request');
SELECT test.is(test.st(:k1), 'pending', 'nothing was applied');

-- ===== Confirm as a new child
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), 2, NULL)::text, 'done', 'confirm for version 2 -> done');
SELECT test.is(lfh.confirm_link_request(test.lk(:k1), 2, NULL)::text, 'answered', 'confirm again -> answered');
SELECT test.is(lfh.refuse_link_request(test.lk(:k1), 2, 'other')::text, 'answered', 'refuse after confirming -> answered');
SELECT test.is((SELECT confirmed_by_user_id FROM lfh.guardian_client_link WHERE client_id = :k1), test.uid('coordinator@example.invalid'), 'who confirmed is kept');
:as_parent_a
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.client WHERE id = %L', :k1)), 1::bigint, 'the parent sees the linked child');
SELECT test.is(lfh.withdraw_own_request(:k1)::text, 'answered', 'withdraw after the clinic confirmed -> answered (ADR 0051 Decision 2)');
SELECT test.is(test.affected(format('UPDATE lfh.client SET given_name = %L WHERE id = %L', 'Other', :k1)), 0::bigint, 'the parent can''t edit a linked child');
:as_super
SELECT test.is(test.mails(test.lk(:k1)), 'link_confirmed', 'one "linked" email for the parent who asked');

-- ===== Matches: only what the clinic holds, only for the office
:as_parent_b
SELECT test.ok(test.ask(:k2, '  kIDD ', 'oNE', date '2021-05-03', 'parent.b@example.invalid') IS NOT NULL, 'Parent B sends the same child, other capitals and spaces');
:as_parent_c
SELECT test.ok(test.ask(:k3, 'Kidd', 'One', date '2021-05-03', 'parent.c@example.invalid') IS NOT NULL, 'Parent C sends the same child too');
:as_coordinator
SELECT test.is((SELECT array_agg(m) FROM lfh.possible_matches(:k2) m), ARRAY[:k1::uuid], 'the match is the confirmed child, never another family''s waiting request');
SELECT test.is(lfh.confirm_link_request(test.lk(:k2), 1, NULL)::text, 'match_found', 'CL-69: confirm as new while a match exists -> match_found');
SELECT test.is(lfh.confirm_link_request(test.lk(:k2), 1, ARRAY[test.cid('A1')])::text, 'match_found', 'saying another record is different doesn''t cover this one');

-- ===== Direct link: the check, the record, all or nothing
SELECT test.is(lfh.link_request_to_client(test.lk(:k2), 1, :k1, false)::text, 'check_required', 'CL-62: without the check -> check_required');
SELECT test.is(lfh.link_request_to_client(test.lk(:k2), 1, :k1, NULL)::text, 'check_required', 'the check left out -> check_required');
SELECT test.is(lfh.link_request_to_client(test.lk(:k2), 1, gen_random_uuid(), true)::text, 'record_not_found', 'an unknown record -> record_not_found');
SELECT test.is(lfh.link_request_to_client(test.lk(:k2), 1, :k3, true)::text, 'record_not_found', 'another family''s waiting request is not a record');
SELECT test.is(lfh.link_request_to_client(test.lk(:k2), 1, :k2, true)::text, 'record_not_found', 'the request''s own child is not a record');
SELECT test.is(test.st(:k2), 'pending', 'nothing was applied');
SELECT test.is(lfh.link_request_to_client(test.lk(:k2), 1, :k1, true)::text, 'done', 'with the check -> done');
:as_super
SELECT test.is((SELECT row(l.status, l.relationship, l.requested_by_user_id, l.confirmed_by_user_id, l.identity_checked_by_user_id, l.identity_checked_at = l.confirmed_at)::text
                FROM lfh.guardian_client_link l WHERE l.client_id = :k1 AND l.guardian_id = test.gid('parent.b@example.invalid')),
               row('confirmed'::lfh.link_status, 'mother'::lfh.guardian_relationship, test.uid('parent.b@example.invalid'), test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), true)::text,
               'the new link keeps the relationship sent, who linked, who checked and when');
SELECT test.is((SELECT row(status, closed_by_user_id, closed_at IS NOT NULL)::text FROM lfh.guardian_client_link WHERE id = test.lk(:k2)),
               row('duplicate'::lfh.link_status, test.uid('coordinator@example.invalid'), true)::text, 'the request is closed as a duplicate, with who and when');
SELECT test.is((SELECT test.mails(id) FROM lfh.guardian_client_link WHERE client_id = :k1 AND guardian_id = test.gid('parent.b@example.invalid')), 'link_confirmed', 'the ordinary "linked" email is queued');
SELECT test.is(test.mails(test.lk(:k2)), NULL, 'and nothing for the duplicate close');
:as_parent_b
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.client WHERE id = %L', :k1)), 1::bigint, 'Parent B sees the clinic''s child');
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.client WHERE id = %L', :k2)), 0::bigint, 'ADR 0051 Decision 8: and nothing of the closed request''s child');
SELECT test.is(test.affected(format('UPDATE lfh.client SET given_name = %L WHERE id = %L', 'Other', :k2)), 0::bigint, 'nor can they edit it');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian_client_link WHERE status = 'duplicate'$$), 0::bigint, 'nor read that it was closed as a duplicate');
SELECT test.is(test.rows($$SELECT * FROM lfh.my_refused_requests()$$), 0::bigint, 'SKILL.md §3.23: a duplicate never shows as "Not approved"');
SELECT test.ok(test.ask('00000000-0000-7000-8000-000000003410', 'Kidd', 'One', date '2021-05-03', 'parent.b@example.invalid') IS NOT NULL, 'Parent B sends the same child once more');
:as_coordinator
SELECT test.is(lfh.link_request_to_client(test.lk('00000000-0000-7000-8000-000000003410'), 1, :k1, true)::text, 'already_linked', 'the same family twice -> already_linked');
-- "It's a different child" (CL-53): naming the match lets the new record through. Nothing goes to other requests.
SELECT test.is(lfh.confirm_link_request(test.lk(:k3), 1, ARRAY[:k1::uuid])::text, 'done', 'CL-53: a different child with the same name and birth date -> done');

-- ===== Not approved
:as_parent_a
SELECT test.ok(test.ask(:k4, 'Kid', 'Four', date '2020-02-02', 'parent.a@example.invalid') IS NOT NULL, 'a fourth child');
:as_coordinator
SELECT test.throws(format('SELECT lfh.refuse_link_request(%L, 1, %L)', test.lk(:k4), 'custody_change'), '23514', 'custody is not one of the three reasons -> 23514');
SELECT test.throws(format('SELECT lfh.refuse_link_request(%L, 1, NULL)', test.lk(:k4)), '23514', 'no reason -> 23514');
SELECT test.is(lfh.refuse_link_request(test.lk(:k4), 1, 'guardian_request')::text, 'done', 'not approved -> done');
SELECT test.throws(format($$UPDATE lfh.guardian_client_link SET status = 'confirmed', confirmed_by_user_id = test.uid('coordinator@example.invalid'), confirmed_at = now() WHERE client_id = %L$$, :k4), 'LF018', 'a closed request stays closed -> LF018');
:as_super
SELECT test.is((SELECT row(status, refuse_reason, closed_by_user_id, closed_at IS NOT NULL)::text FROM lfh.guardian_client_link WHERE client_id = :k4),
               row('refused'::lfh.link_status, 'guardian_request'::lfh.link_revoke_reason, test.uid('coordinator@example.invalid'), true)::text, 'refused, with the reason, who and when');
SELECT test.is(test.mails(test.lk(:k4)), 'link_request_update', 'one "there is an update" email');
SELECT test.is((SELECT count(*) FROM lfh.notification WHERE link_id = test.lk(:k4) AND payload IS NOT NULL), 0::bigint, 'case 14: the outbox row holds no name, reason or answer');
:as_parent_a
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.client WHERE id = %L', :k4)), 0::bigint, 'ADR 0051 Decision 8: after a refusal the parent reads nothing of the child');
SELECT test.is(test.affected(format('UPDATE lfh.client SET given_name = %L WHERE id = %L', 'Other', :k4)), 0::bigint, 'and edits nothing');
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.guardian_client_link WHERE client_id = %L', :k4)), 0::bigint, 'and can''t read the answer''s row, so no reason');
SELECT test.throws(format($$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
                     VALUES (test.gid('parent.a@example.invalid'), %L, 'mother', 'pending', test.uid('parent.a@example.invalid'))$$, :k4), '42501', 'nor open a new request on the same record to see it again -> 42501');
SELECT test.throws(format($$INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods, uses_aac_tool, preferred_mode, home_languages)
                     VALUES (%L, test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), 'my_child', 'child', '{speech}', false, 'online', '{en}')$$, :k4), '42501', 'nor send a screening request for it -> 42501');
SELECT test.is((SELECT array_agg(shown_name) FROM lfh.my_refused_requests()), ARRAY['Kid'], '"Not approved" shows the name only');
SELECT test.is(lfh.withdraw_own_request(:k4)::text, 'answered', 'MC-73: withdraw after the answer -> answered');
:as_parent_b
SELECT test.is(test.rows($$SELECT * FROM lfh.my_refused_requests()$$), 0::bigint, 'case 1: Parent B sees no refused request of Parent A');
:as_super
SET session_replication_role = replica;
UPDATE lfh.guardian_client_link SET closed_at = now() - interval '29 days' WHERE client_id = :k4;
SET session_replication_role = origin;
:as_parent_a
SELECT test.is(test.rows($$SELECT * FROM lfh.my_refused_requests()$$), 1::bigint, 'it still shows on day 29');
:as_super
UPDATE lfh.clinic_setting SET link_refused_shown = '28 days';
:as_parent_a
SELECT test.is(test.rows($$SELECT * FROM lfh.my_refused_requests()$$), 0::bigint, 'the clinic''s setting decides how long (§5.11)');
:as_super
UPDATE lfh.clinic_setting SET link_refused_shown = '30 days';
:as_parent_a
SELECT test.ok(test.ask('00000000-0000-7000-8000-000000003414', 'Kid', 'Four', date '2020-02-02', 'parent.a@example.invalid') IS NOT NULL, 'the parent asks again');
:as_coordinator
SELECT test.is(test.rows(format('SELECT * FROM lfh.possible_matches(%L)', '00000000-0000-7000-8000-000000003414')), 0::bigint, 'a refused request is not a child the clinic holds');
SELECT test.is(lfh.confirm_link_request(test.lk('00000000-0000-7000-8000-000000003414'), 1, NULL)::text, 'done', 'this time it is confirmed');
:as_parent_a
SELECT test.is(test.rows($$SELECT * FROM lfh.my_refused_requests()$$), 0::bigint, '"Not approved" goes once that child is linked');

-- ===== Withdrawn
SELECT test.ok(test.ask(:k5, 'Kid', 'Five', date '2020-02-02', 'parent.a@example.invalid') IS NOT NULL, 'a fifth child');
SELECT test.is(lfh.withdraw_own_request(:k5)::text, 'done', 'the parent withdraws -> done');
SELECT test.is(lfh.withdraw_own_request(:k5)::text, 'not_found', 'withdraw again -> not_found');
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.client WHERE id = %L', :k5)), 0::bigint, 'ADR 0051 Decision 8: after a withdrawal the parent reads nothing of the child');
:as_coordinator
SELECT test.is(lfh.confirm_link_request(test.lk(:k5), 1, NULL)::text, 'withdrawn', 'CL-67: an answer after a withdrawal -> withdrawn');
:as_super
SELECT test.is((SELECT row(status, closed_by_user_id)::text FROM lfh.guardian_client_link WHERE client_id = :k5), row('withdrawn'::lfh.link_status, test.uid('parent.a@example.invalid'))::text, 'withdrawn by the parent, kept (§12.13)');
SELECT test.is(test.mails(test.lk(:k5)), NULL, 'nothing is sent for a withdrawal');

-- ===== A link that ended
:as_parent_a
SELECT test.is(lfh.my_link_ended(), false, 'no link ended yet');
:as_coordinator
SELECT test.lives(format($$UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('coordinator@example.invalid'), revoked_at = now(), revoke_reason = 'custody_change' WHERE client_id = %L AND guardian_id = test.gid('parent.a@example.invalid')$$, :k1), 'the office ends Parent A''s link to a child Parent A added');
:as_super
SELECT test.is(test.mails(test.lk(:k1)), NULL, 'its "linked" email, not sent yet, is cancelled');
:as_parent_a
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.client WHERE id = %L', :k1)), 0::bigint, 'after the link ended the parent who added the child reads nothing of it');
SELECT test.is(test.affected(format('UPDATE lfh.client SET given_name = %L WHERE id = %L', 'Other', :k1)), 0::bigint, 'and edits nothing');
SELECT test.is(test.rows(format('SELECT 1 FROM lfh.guardian_client_link WHERE client_id = %L', :k1)), 0::bigint, 'and can''t read why');
SELECT test.is(lfh.my_link_ended(), true, 'MC-14: "a link ended", without saying which');
:as_parent_b
SELECT test.is(lfh.my_link_ended(), false, 'case 1: not for Parent B');
:as_super
UPDATE lfh.clinic_setting SET link_ended_shown = '1 day';
SET session_replication_role = replica;
UPDATE lfh.guardian_client_link SET revoked_at = now() - interval '2 days' WHERE status = 'revoked';
SET session_replication_role = origin;
:as_parent_a
SELECT test.is(lfh.my_link_ended(), false, 'the clinic''s setting decides how long (§5.11)');
-- The same child again: a new request, then a direct link, next to the ended one.
SELECT test.ok(test.ask('00000000-0000-7000-8000-000000003411', 'Kidd', 'One', date '2021-05-03', 'parent.a@example.invalid') IS NOT NULL, 'Parent A asks again after the link ended');
:as_coordinator
SELECT test.is(lfh.link_request_to_client(test.lk('00000000-0000-7000-8000-000000003411'), 1, :k1, true)::text, 'done', 'an ended link doesn''t block a new one');

-- ===== Requests per account in 24 hours (ADR 0051 Decision 5)
:as_super
SELECT test.is((SELECT count(*) FROM lfh.guardian_client_link WHERE requested_by_user_id = test.uid('parent.c@example.invalid') AND identity_checked_at IS NULL), 2::bigint, 'Parent C has sent 2 (one in the seed)');
UPDATE lfh.clinic_setting SET link_requests_per_day = 4;
:as_parent_c
SELECT test.is(lfh.child_request_wait(), 0, 'under the limit: no wait');
SELECT test.ok(test.ask('00000000-0000-7000-8000-000000003421', 'Kid', 'L1', date '2020-02-02', 'parent.c@example.invalid') IS NOT NULL, 'the third');
SELECT test.is(lfh.withdraw_own_request('00000000-0000-7000-8000-000000003421')::text, 'done', 'withdrawn');
SELECT test.ok(test.ask('00000000-0000-7000-8000-000000003422', 'Kid', 'L2', date '2020-02-02', 'parent.c@example.invalid') IS NOT NULL, 'the fourth');
SELECT test.ok(lfh.child_request_wait() BETWEEN 86000 AND 86400, 'now the wait is about 24 hours (the withdrawn one counts)');
SELECT test.throws($$SELECT test.ask('00000000-0000-7000-8000-000000003423', 'Kid', 'L3', date '2020-02-02', 'parent.c@example.invalid')$$, 'LF041', 'the fifth -> LF041');
SELECT test.is(test.affected($$UPDATE lfh.client SET given_name = 'Kit' WHERE id = '00000000-0000-7000-8000-000000003422'$$), 1::bigint, 'an edit doesn''t count');
:as_parent_b
SELECT test.is(lfh.child_request_wait(), 0, 'another account is not affected');
:as_super
UPDATE lfh.clinic_setting SET link_requests_per_day = 10;
SELECT test.throws($$UPDATE lfh.clinic_setting SET link_requests_per_day = 0$$, '23514', 'the limit is 1 to 100');

-- ===== The change log holds the answer, never a name (case 14)
SELECT test.ok((SELECT count(*) > 0 FROM audit.change_log WHERE table_name = 'guardian_client_link' AND new_row ->> 'status' = 'refused'), 'the change log has the refusal');
SELECT test.ok((SELECT count(*) > 0 FROM audit.change_log WHERE table_name = 'guardian_client_link' AND new_row ->> 'identity_checked_by_user_id' IS NOT NULL), 'and who confirmed the identity check');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE (coalesce(old_row::text, '') || coalesce(new_row::text, '')) ~ 'Kidd|2021-05-03'), 0::bigint, 'and no name or birth date of a child');

-- ===== Retention: an unanswered request goes after 90 days, with the details the parent typed
SET session_replication_role = replica;
UPDATE lfh.guardian_client_link SET created_at = now() - interval '91 days' WHERE id IN (test.lk('00000000-0000-7000-8000-000000003422'), test.lk('00000000-0000-7000-8000-000000003410'));
SET session_replication_role = origin;
:as_worker
SELECT test.lives($$SELECT lfh.run_retention()$$, 'the nightly job runs');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.client WHERE id IN ('00000000-0000-7000-8000-000000003422', '00000000-0000-7000-8000-000000003410')), 0::bigint, 'both expired requests and their children are gone');
SELECT test.is((SELECT count(*) FROM lfh.client WHERE id IN (:k1, :k2, :k4, :k5)), 4::bigint, 'linked, duplicate, refused and withdrawn ones stay (§12.13)');

-- ===== Erasure: a family with closed requests can still be erased
:as_super
INSERT INTO lfh.privacy_request (id, kind, guardian_id, received_at, identity_checked_by_user_id, status)
VALUES ('00000000-0000-7000-8000-000000003431', 'erasure', test.gid('parent.a@example.invalid'), now(), test.uid('admin.1@example.invalid'), 'in_progress');
-- The clinic books another guardian's link onto the refused child, so erasure meets a closed request on a shared child.
SET session_replication_role = replica;
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
VALUES (test.gid('parent.b@example.invalid'), :k4, 'father', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now());
SET session_replication_role = origin;
:as_admin
SELECT test.is(lfh.anonymise_family(test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000003431'), true, 'erasure runs with refused, withdrawn and duplicate requests');
:as_super
SELECT test.is((SELECT status::text FROM lfh.guardian_client_link WHERE id = test.lk(:k4)), 'refused', 'a closed request keeps its answer');
SELECT test.is((SELECT given_name FROM lfh.client WHERE id = :k5), 'Erased', 'the details of a withdrawn request are erased');
