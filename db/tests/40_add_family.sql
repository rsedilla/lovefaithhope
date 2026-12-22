-- Adding a family and correcting its details (ADR 0054; SKILL.md §3.17, §3.22, §5.34, §10; migration 0037), straight
-- against the database, bypassing the app. Cases 1, 5, 8, 10, 14 and 16 (database half). Synthetic only.
\ir _actors.psql

:as_super
-- add_family() as the current actor, with only the parts a test names.
CREATE FUNCTION test.add(guardian uuid DEFAULT NULL, name text DEFAULT NULL, email text DEFAULT NULL, phone text DEFAULT NULL, client uuid DEFAULT NULL,
                         given text DEFAULT NULL, family text DEFAULT NULL, dob date DEFAULT NULL, rel text DEFAULT 'mother', checked boolean DEFAULT false,
                         different uuid[] DEFAULT NULL) RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT answer FROM lfh.add_family(guardian, name, email, phone, client, given, family, dob, rel::lfh.guardian_relationship, checked, different) $$;
CREATE FUNCTION test.found(given text, family text, dob date, email text, phone text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT string_agg(m.kind || ':' || m.same_email || ':' || m.same_phone, ',' ORDER BY m.kind, m.same_email) FROM lfh.family_matches(given, family, dob, email, phone) m $$;
CREATE FUNCTION test.g(p_name text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT id FROM lfh.guardian WHERE full_name = p_name $$;
CREATE FUNCTION test.g_row(p_name text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT concat_ws('|', full_name, contact_email, mobile_phone, user_id IS NOT NULL) FROM lfh.guardian WHERE full_name = p_name $$;
CREATE FUNCTION test.c_row(p_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT concat_ws('|', given_name, family_name, date_of_birth) FROM lfh.client WHERE id = p_id $$;
CREATE FUNCTION test.cv(p_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT lfh.row_version(updated_at) FROM lfh.client WHERE id = p_id $$;
CREATE FUNCTION test.gv(p_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT lfh.row_version(updated_at) FROM lfh.guardian WHERE id = p_id $$;
CREATE FUNCTION test.counts() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT concat_ws('/', (SELECT count(*) FROM lfh.guardian), (SELECT count(*) FROM lfh.client), (SELECT count(*) FROM lfh.guardian_client_link)) $$;
CREATE FUNCTION test.link_of(p_family text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT concat_ws('|', l.status, l.relationship, r.email, f.email, l.identity_checked_by_user_id IS NOT NULL, l.identity_checked_at IS NOT NULL)
  FROM lfh.guardian_client_link l JOIN lfh.app_user r ON r.id = l.requested_by_user_id JOIN lfh.app_user f ON f.id = l.confirmed_by_user_id
  WHERE l.client_id = test.cid(p_family) ORDER BY l.created_at DESC, l.id DESC LIMIT 1 $$;
CREATE FUNCTION test.dob(p_family text) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT date_of_birth FROM lfh.client WHERE family_name = p_family $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO PUBLIC;
SELECT (SELECT count(*) FROM lfh.notification) AS q0, (SELECT count(*) FROM lfh.link_invite) AS i0, (now() AT TIME ZONE 'Asia/Manila')::date AS today \gset

-- =========================================================================================================
-- 1. A new family, whole
-- =========================================================================================================
:as_coordinator
SELECT test.is(test.add(name => 'Kontakt Uno', email => 'uno@example.test', phone => '+639170000001', given => 'Kid', family => 'Uno', dob => '2019-04-05'),
               'done', 'the office adds a contact, a client and the link');
SELECT test.is(test.g_row('Kontakt Uno'), 'Kontakt Uno|uno@example.test|+639170000001|f', 'the contact is saved, without an account');
SELECT test.is(test.link_of('Uno'), 'confirmed|mother|coordinator@example.invalid|coordinator@example.invalid|f|f',
               'the link is confirmed by the office user, with no identity check to record');
SELECT test.is(test.add(name => 'Kontakt Phone', phone => '+639170000002', given => 'Kid', family => 'Phoneonly', dob => '2019-04-05'), 'done', 'a phone is enough');
SELECT test.is(test.add(name => 'Kontakt Mail', email => 'mail@example.test', given => 'Kid', family => 'Mailonly', dob => '2019-04-05'), 'done', 'an email is enough');
SELECT test.counts() AS n \gset
SELECT test.throws($$SELECT test.add(name => 'Kontakt None', given => 'Kid', family => 'None', dob => '2019-04-05')$$, '23514', 'no email and no phone -> 23514');
SELECT test.throws($$SELECT test.add(name => 'Kontakt Bad', phone => '0917 000 0003', given => 'Kid', family => 'Bad', dob => '2019-04-05')$$, '23514', 'a phone that isn''t in the stored form -> 23514');
SELECT test.throws($$SELECT test.add(name => 'Kontakt Bad', phone => '+639170000003', given => 'Kid', family => 'Bad', dob => (now() AT TIME ZONE 'Asia/Manila')::date + 1)$$,
                   '23514', 'a birth date after today -> 23514');
SELECT test.throws($$SELECT test.add(name => 'Kontakt Bad', phone => '+639170000003', given => '', family => '', dob => '2019-04-05')$$, '23514', 'an empty name -> 23514');
SELECT test.is(test.counts(), :'n', 'and a refused save leaves nothing behind, not even the contact');
-- An adult who is their own contact.
SELECT test.is(test.add(phone => '+639170000004', given => 'Adulta', family => 'Selbst', dob => (:'today'::date - interval '18 years')::date, rel => 'self'),
               'done', 'an adult on their 18th birthday is their own contact');
SELECT test.is(test.g_row('Adulta Selbst'), 'Adulta Selbst|+639170000004|f', 'the contact has the client''s name');
SELECT test.is(test.add(phone => '+639170000005', given => 'Fast', family => 'Adult', dob => (:'today'::date + 1 - interval '18 years')::date, rel => 'self'),
               'not_adult', 'one day short of 18 -> not_adult');

-- =========================================================================================================
-- 2. Matches stop a save until the person says they are someone else
-- =========================================================================================================
SELECT test.is(test.found(' KID ', 'uno', '2019-04-05', NULL, NULL), 'client:false:false', 'the same name and birth date, whatever the capitals and spaces');
SELECT test.is(test.found('Kid', 'Uno', '2019-04-06', NULL, NULL), NULL, 'another birth date is no match');
SELECT test.is(test.found(NULL, NULL, NULL, 'uno@example.test', '+639170000002'), 'contact:false:true,contact:true:false', 'the same email, and the same phone of another');
SELECT test.is(test.found(NULL, NULL, NULL, 'parent.a@example.invalid', NULL), 'contact:true:false', 'the email of an account counts as that contact''s');
SELECT test.is(test.found('Child', 'C1', test.dob('C1'), NULL, NULL), 'request:false:false', 'a waiting child request');
SELECT test.counts() AS n \gset
SELECT test.is(test.add(name => 'Other', phone => '+639170000006', given => 'kid', family => 'UNO', dob => '2019-04-05'), 'match_found', 'the same child -> match_found');
SELECT test.is(test.add(name => 'Other', email => 'uno@example.test', given => 'Kid', family => 'Neu', dob => '2019-04-05'), 'match_found', 'the same email -> match_found');
SELECT test.is(test.add(name => 'Other', phone => '+639170000006', given => 'Child', family => 'C1', dob => test.dob('C1')), 'match_found', 'a child a parent asked for -> match_found');
SELECT test.is(test.add(name => 'Other', email => 'uno@example.test', given => 'Kid', family => 'Uno', dob => '2019-04-05', different => ARRAY[test.cid('Uno')]),
               'match_found', 'one match judged, another not -> match_found');
SELECT test.is(test.add(name => 'Other', phone => '+639170000006', given => 'Kid', family => 'Uno', dob => '2019-04-05', different => ARRAY[test.gid('parent.a@example.invalid')]),
               'match_found', 'an ID that isn''t the match doesn''t help');
SELECT test.is(test.add(client => test.cid('A1'), name => 'Other', email => 'parent.b@example.invalid'), 'match_found', 'another guardian with a known email -> match_found');
SELECT test.is(test.counts(), :'n', 'nothing was saved');
SELECT test.is(test.add(name => 'Kontakt Share', email => 'uno@example.test', given => 'Kid', family => 'Neu', dob => '2019-04-05', different => ARRAY[test.g('Kontakt Uno')]),
               'done', 'a shared email, judged a different person: saved');

-- =========================================================================================================
-- 3. Another child, another parent or guardian
-- =========================================================================================================
SELECT test.is(test.add(guardian => test.g('Kontakt Uno'), given => 'Kid', family => 'Zwei', dob => '2021-01-01', rel => 'grandparent'), 'done', 'another child of a contact on record');
SELECT test.is(test.add(client => test.cid('Uno'), name => 'Kontakt Papa', phone => '+639170000007', rel => 'father'), 'done', 'another parent of a client on record');
SELECT test.is(test.add(client => test.cid('A1'), name => 'Kontakt Lola', phone => '+639170000008', rel => 'grandparent'), 'done',
               'another guardian, without an account, of a child whose parent has one');
SELECT test.is(test.add(guardian => test.g('Kontakt Papa'), client => test.cid('Uno')), 'already_linked', 'a pair linked already -> already_linked');
SELECT test.is(test.add(guardian => test.g('Kontakt Papa'), client => test.cid('Zwei'), rel => 'father'), 'done', 'two people on record, neither with an account');
SELECT test.is(test.add(guardian => test.cid('A1'), given => 'Kid', family => 'Nie', dob => '2021-01-01'), 'not_found', 'an ID that is no contact -> not_found');
SELECT test.is(test.add(client => test.cid('C1'), name => 'Other', phone => '+639170000009'), 'not_found', 'a child known only from a parent''s request -> not_found');

-- =========================================================================================================
-- 4. A contact with an account: the identity check (SKILL.md §3.22)
-- =========================================================================================================
SELECT test.counts() AS n \gset
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), given => 'Kid', family => 'Konto', dob => '2021-01-01'), 'check_required', 'no check -> check_required');
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), given => 'Kid', family => 'Konto', dob => '2021-01-01', checked => NULL), 'check_required', 'NULL is not a check');
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), client => test.cid('A1'), checked => true), 'request_needed',
               'a held child for a parent with an account needs their request, the check doesn''t help');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000004001', 'Kid', 'Konto', date '2021-01-01', test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
    VALUES (test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000004001', 'mother', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now())$$],
  'LF018', 'round the function: a new child linked to an account without the check -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000004001', 'Kid', 'Konto', date '2021-01-01', test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
    VALUES (test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000004001', 'mother', 'pending', test.uid('coordinator@example.invalid'))$$],
  'LF018', 'nor as a waiting link of the office''s own -> LF018');
SELECT test.is(test.counts(), :'n', 'nothing was saved');
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), given => 'Kid', family => 'Konto', dob => '2021-01-01', checked => true), 'done', 'with the check: saved');
SELECT test.is(test.link_of('Konto'), 'confirmed|mother|coordinator@example.invalid|coordinator@example.invalid|t|t', 'and the link keeps who checked and when');
:as_parent_b
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client WHERE family_name = 'Konto'$$), 1::bigint, 'the parent sees the child');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.notification), :q0::bigint, 'no email or push is queued by any of it');
SELECT test.is((SELECT count(*) FROM lfh.link_invite), :i0::bigint, 'and no invite');

-- =========================================================================================================
-- 4a. An adult who is their own contact, on a contact on record: only with the same name (§5.34, Decision 11)
-- =========================================================================================================
:as_coordinator
SELECT test.is(test.add(name => 'Sigrid Eigen', phone => '+639170000021', given => 'Kid', family => 'Eigen', dob => '2019-04-05'), 'done', 'fixture: a contact whose name a client will share');
SELECT test.is(test.add(name => 'Sohn Altmann', phone => '+639170000022', given => 'Alt', family => 'Altmann', dob => '1980-01-01', rel => 'other_relative'), 'done', 'fixture: an adult client on record');
SELECT test.counts() AS n, test.g_row('Sigrid Eigen') AS sig, test.link_of('Eigen') AS siglink \gset
SELECT test.is(test.add(guardian => test.g('Sigrid Eigen'), given => 'Bruno', family => 'Eigen', dob => '1990-01-01', rel => 'self'), 'not_same_person', 'a new client on a contact with another name -> not_same_person');
SELECT test.is(test.add(guardian => test.g('Sigrid Eigen'), client => test.cid('Altmann'), rel => 'self'), 'not_same_person', 'a held client: the same');
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), given => 'Bruno', family => 'Eigen', dob => '1990-01-01', rel => 'self', checked => true), 'not_same_person',
               'a contact with an account: the check doesn''t help');
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), client => test.cid('Altmann'), rel => 'self', checked => true), 'not_same_person', 'nor for a held client');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000004003', 'Bruno', 'Eigen', date '1990-01-01', test.uid('coordinator@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
    VALUES (test.g('Sigrid Eigen'), '00000000-0000-7000-8000-000000004003', 'self', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now())$$],
  'LF018', 'round the function: a direct own-contact link with another name -> LF018');
SELECT test.throws(format('UPDATE lfh.guardian_client_link SET relationship = %L WHERE guardian_id = %L', 'self', test.g('Sohn Altmann')), '42501', 'nor by changing a link -> 42501');
SELECT test.is(concat_ws('/', test.counts(), test.g_row('Sigrid Eigen'), test.link_of('Eigen')), concat_ws('/', :'n', :'sig', :'siglink'),
               'nothing was saved, and the other person''s record and link are unchanged');
SELECT test.is(test.add(guardian => test.g('Sigrid Eigen'), given => ' sigrid', family => 'EIGEN ', dob => '1990-01-01', rel => 'self'), 'done', 'the same name, whatever the capitals and spaces: saved');
SELECT split_part(full_name, ' ', 1) AS bg, substr(full_name, strpos(full_name, ' ') + 1) AS bf FROM lfh.guardian WHERE id = test.gid('parent.b@example.invalid') \gset
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), given => :'bg', family => :'bf', dob => '1990-01-01', rel => 'self'), 'check_required',
               'the same name as an account holder still needs the check');
SELECT test.is(test.add(guardian => test.gid('parent.b@example.invalid'), given => :'bg', family => :'bf', dob => '1990-01-01', rel => 'self', checked => true), 'done', 'and is saved with it');

-- A parent can't ask for an own-contact link, which the office's answer would carry on (case 9).
SELECT test.counts() AS n9 \gset
:as_parent_a
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000004004', 'Bruno', 'Eigen', date '1990-01-01', test.uid('parent.a@example.invalid'))$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
    VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000004004', 'self', 'pending', test.uid('parent.a@example.invalid'))$$],
  'LF018', 'case 9: a parent asks for an own-contact link with another name -> LF018');
SELECT test.throws_seq(ARRAY[
  $$INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id)
    SELECT '00000000-0000-7000-8000-000000004004', split_part(full_name, ' ', 1), substr(full_name, strpos(full_name, ' ') + 1), date '1990-01-01', user_id FROM lfh.guardian WHERE id = test.gid('parent.a@example.invalid')$$,
  $$INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
    VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000004004', 'self', 'pending', test.uid('parent.a@example.invalid'))$$],
  'LF018', 'case 9: nor with their own name -> LF018');
SELECT test.is(test.counts(), :'n9', 'nothing was saved');
BEGIN;
INSERT INTO lfh.client (id, given_name, family_name, date_of_birth, created_by_user_id) VALUES ('00000000-0000-7000-8000-000000004004', 'Kid', 'Bitte', date '2021-01-01', test.uid('parent.a@example.invalid'));
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
VALUES (test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000004004', 'grandparent', 'pending', test.uid('parent.a@example.invalid'));
COMMIT;
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian_client_link WHERE client_id = '00000000-0000-7000-8000-000000004004' AND status = 'pending'$$), 1::bigint, 'positive control: an ordinary relationship is asked for as before');

-- =========================================================================================================
-- 5. Who may (cases 1, 5, 8 and 10)
-- =========================================================================================================
SELECT test.counts() AS n \gset
:as_parent_a
SELECT test.is(test.add(name => 'Other', phone => '+639170000011', given => 'Kid', family => 'Nie', dob => '2021-01-01'), 'not_found', 'case 10: a parent adds nothing');
SELECT test.is(test.found('Kid', 'Uno', '2019-04-05', 'parent.b@example.invalid', '+639170000001'), NULL, 'case 1: a parent finds nobody');
SELECT test.is(lfh.correct_client(test.cid('A1'), test.cv(test.cid('A1')), 'X', 'A1', '2019-01-01'), 'not_found', 'a parent corrects no client, their own included');
SELECT test.is(lfh.correct_contact(test.g('Kontakt Uno'), test.gv(test.g('Kontakt Uno')), 'X', NULL), 'not_found', 'nor a contact');
SELECT test.is(test.rows(format('SELECT lfh.sessions_outside_age(%L)', test.cid('B1'))), 0::bigint, 'nor lists another family''s sessions');
SELECT test.is(lfh.guardian_has_email(test.g('Kontakt Lola')), NULL, 'nor learns whether a contact has an email, also one of their own child');
:as_therapist_1
SELECT test.is(test.add(name => 'Other', phone => '+639170000011', given => 'Kid', family => 'Nie', dob => '2021-01-01'), 'not_found', 'case 5: a therapist adds nothing');
SELECT test.is(test.found('Kid', 'Uno', '2019-04-05', NULL, NULL), NULL, 'a therapist finds nobody');
SELECT test.is(lfh.correct_client(test.cid('A1'), test.cv(test.cid('A1')), 'X', 'A1', '2019-01-01'), 'not_found', 'a therapist corrects no client, their own included');
SELECT test.is(lfh.correct_contact(test.g('Kontakt Uno'), test.gv(test.g('Kontakt Uno')), 'X', NULL), 'not_found', 'nor a contact');
SELECT test.is(lfh.guardian_has_email(test.g('Kontakt Uno')), NULL, 'case 5: nor whether a stranger''s contact has an email');
:as_app_none
SELECT test.is(test.add(name => 'Other', phone => '+639170000011', given => 'Kid', family => 'Nie', dob => '2021-01-01'), 'not_found', 'nobody signed in adds nothing');
:as_super
SELECT test.is(test.counts(), :'n', 'and nothing was saved');
:as_coordinator
SELECT test.is(lfh.guardian_has_email(test.g('Kontakt Uno')) || '/' || lfh.guardian_has_email(test.g('Kontakt Phone')) || '/' || lfh.guardian_has_email(test.gid('parent.a@example.invalid')),
               'true/false/true', 'the office: an email on file, none, and an account');

-- =========================================================================================================
-- 6. Corrections
-- =========================================================================================================
SELECT test.cv(test.cid('Uno')) AS v, test.cid('Uno') AS uno \gset
SELECT test.is(lfh.correct_client(:'uno', :'v', 'Kidd', 'Uno', '2019-04-05'), 'done', 'a client''s name is corrected at the version seen');
SELECT test.is(lfh.correct_client(:'uno', :'v', 'Kiddo', 'Uno', '2019-04-05'), 'changed', 'the old version -> changed');
SELECT test.is(lfh.correct_client(:'uno', NULL, 'Kiddo', 'Uno', '2019-04-05'), 'changed', 'no version -> changed');
SELECT test.is(lfh.correct_client(:'uno', test.cv(:'uno'), 'Kidd', 'Uno', '2019-04-05'), 'same', 'nothing different -> same');
SELECT test.throws(format('SELECT lfh.correct_client(%L, %L, %L, %L, %L)', :'uno', test.cv(:'uno'), 'Kidd', 'Uno', :'today'::date + 1), '23514', 'a birth date after today -> 23514');
SELECT test.is(test.c_row(:'uno'), 'Kidd|Uno|2019-04-05', 'only the first correction was saved');
SELECT test.is(lfh.correct_client(test.cid('C1'), test.cv(test.cid('C1')), 'X', 'C1', '2019-01-01'), 'not_found', 'a child of a waiting request: the parent edits it');

SELECT test.gv(test.g('Kontakt Uno')) AS v, test.g('Kontakt Uno') AS k, test.g('Kontakt Phone') AS kp \gset
SELECT test.is(lfh.correct_contact(:'k', :'v', 'Kontakt Eins', '+639170000012'), 'done', 'a contact without an account: name and phone');
SELECT test.is(lfh.correct_contact(:'k', :'v', 'Kontakt One', '+639170000012'), 'changed', 'the old version -> changed');
SELECT test.is(lfh.correct_contact(:'k', test.gv(:'k'), 'Kontakt Eins', '+639170000012'), 'same', 'nothing different -> same');
SELECT test.is(lfh.correct_contact(:'k', test.gv(:'k'), 'Kontakt Eins', NULL), 'done', 'the phone goes, the email stays');
SELECT test.is(test.g_row('Kontakt Eins'), 'Kontakt Eins|uno@example.test|f', 'and the contact is still reachable');
SELECT test.is(lfh.correct_contact(:'kp', test.gv(:'kp'), 'Kontakt Phone', NULL), 'unreachable', 'the only way to reach them can''t go');
SELECT test.throws(format('UPDATE lfh.guardian SET mobile_phone = NULL WHERE id = %L', :'kp'), '23514', 'nor directly -> 23514');
-- A contact with an account changes their own.
SELECT test.is(lfh.correct_contact(test.gid('parent.a@example.invalid'), test.gv(test.gid('parent.a@example.invalid')), 'X', NULL), 'has_account', 'a contact with an account -> has_account');
SELECT test.throws($$UPDATE lfh.guardian SET full_name = 'X' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018', 'round the function, the name -> LF018');
SELECT test.throws($$UPDATE lfh.guardian SET mobile_phone = '+639170000013' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018', 'the phone -> LF018');
SELECT test.throws($$UPDATE lfh.guardian SET contact_email = 'x@example.test' WHERE id = test.gid('parent.a@example.invalid')$$, 'LF018', 'the email -> LF018');
:as_parent_a
SELECT current_setting('app.request_id') AS rid \gset
:as_auth
INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
VALUES (test.uid('parent.a@example.invalid'), 'phone_recheck_passed', test.uid('parent.a@example.invalid'), :'rid');
:as_parent_a
SELECT set_config('app.request_id', :'rid', false) IS NOT NULL AS same_request \gset
SELECT test.is(lfh.change_own_phone('+639170000013'), 'done', 'positive control: the parent changes their own phone (ADR 0055: through change_own_phone())');

-- =========================================================================================================
-- 7. Sessions the age rule doesn't allow at the corrected birth date (Decision 10)
-- =========================================================================================================
:as_super
UPDATE lfh.booking_type SET min_age_months = 36, max_age_months = 120, requires_payment = false WHERE code = 'speech_therapy';
-- A session p_days from now, for B1 unless another is named, in its own hour. p_override: booked as an age exception.
CREATE FUNCTION test.sess(p_n integer, p_days integer, p_status text, p_override boolean DEFAULT false, p_pay boolean DEFAULT false,
                          p_client uuid DEFAULT test.cid('B1'), p_guardian uuid DEFAULT test.gid('parent.b@example.invalid')) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_a uuid;
  v_p uuid;
BEGIN
  SET LOCAL session_replication_role = replica;                                   -- fixtures only: no trigger runs
  INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id, status, cancelled_at, cancellation_reason)
  VALUES (test.btid('speech_therapy'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'),
          tstzrange(now() + make_interval(days => p_days, hours => p_n), now() + make_interval(days => p_days, hours => p_n + 1)), test.uid('coordinator@example.invalid'),
          CASE p_status WHEN 'cancelled' THEN 'cancelled' WHEN 'confirmed' THEN 'confirmed' ELSE 'pending' END::lfh.appointment_status,
          CASE WHEN p_status = 'cancelled' THEN now() END, CASE WHEN p_status = 'cancelled' THEN 'other' END::lfh.cancellation_reason)
  RETURNING id INTO v_a;
  INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, status, booked_by_user_id, slot, payment_required, override_rules, rule_override_reason, cancelled_at)
  SELECT v_a, p_client, p_guardian, p_status::lfh.participant_status, test.uid('coordinator@example.invalid'), a.slot, p_pay,
         CASE WHEN p_override THEN '{age}' ELSE '{}' END::lfh.override_rule[], CASE WHEN p_override THEN (enum_range(NULL::lfh.rule_override_reason))[1] END,
         CASE WHEN p_status = 'cancelled' THEN now() END
  FROM lfh.appointment a WHERE a.id = v_a
  RETURNING id INTO v_p;
  SET LOCAL session_replication_role = origin;
  RETURN v_p;
END $$;
SELECT test.sess(1, 40, 'confirmed') AS s1, test.sess(2, 41, 'pending') AS s2, test.sess(3, 42, 'cancelled') AS s3, test.sess(4, 43, 'confirmed', true) AS s4,
       test.sess(5, -40, 'confirmed') AS s5, test.sess(6, 44, 'pending', false, true) AS s6 \gset
CREATE FUNCTION test.seats() RETURNS text LANGUAGE sql STABLE AS $$ SELECT md5(string_agg(p::text, '|' ORDER BY p.id)) FROM lfh.appointment_participant p $$;
SELECT test.seats() AS seats \gset
:as_coordinator
SELECT test.is((SELECT count(*) FROM lfh.sessions_outside_age(test.cid('B1'))), 0::bigint, 'at 9 every session is allowed');
SELECT test.is(lfh.correct_client(test.cid('B1'), test.cv(test.cid('B1')), 'Child', 'B1', (:'today'::date - interval '12 years')::date), 'done', 'the birth date is corrected to 12 years ago');
SELECT test.is((SELECT array_agg(s ORDER BY s) FROM lfh.sessions_outside_age(test.cid('B1')) s), (SELECT array_agg(s ORDER BY s) FROM unnest(ARRAY[:'s1', :'s2', :'s6']::uuid[]) s),
               'the coming sessions are listed: not the cancelled, the past, or the one booked as an age exception');
:as_super
SELECT test.is(test.seats(), :'seats', 'and no seat is moved, cancelled or touched');
-- A waiting session can't be confirmed while the age doesn't fit (design AF-83), by an approved payment or directly.
BEGIN;
INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method)
VALUES ('00000000-0000-7000-8000-000000004002', :'s6', test.uid('parent.b@example.invalid'), 'bank_transfer');
INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000004002', 'image/png', decode('89504E470D0A1A0A', 'hex'));
COMMIT;
:as_coordinator
SELECT test.throws($$SELECT lfh.approve_payment('00000000-0000-7000-8000-000000004002')$$, 'LF004', 'case 16: approving the payment of a session outside the age -> LF004');
:as_owner
SELECT test.throws(format('UPDATE lfh.appointment_participant SET status = %L WHERE id = %L', 'confirmed', :'s2'), 'LF004', 'confirming a waiting session outside the age -> LF004');
SELECT test.is((SELECT p.status::text || '/' || y.status::text FROM lfh.payment y JOIN lfh.appointment_participant p ON p.id = y.participant_id WHERE y.id = '00000000-0000-7000-8000-000000004002'),
               'pending/submitted', 'and the proof still waits');

-- =========================================================================================================
-- 7a. guardian_has_email() tells a therapist no more than row-level security shows them (case 5)
-- =========================================================================================================
:as_super
SELECT test.g('Kontakt Share') AS ks, test.g('Kontakt Mail') AS km, test.g('Kontakt Phone') AS kp,
       test.sess(7, 45, 'cancelled', false, false, test.cid('Neu'), test.g('Kontakt Share')) AS s7,
       test.sess(8, 46, 'confirmed', false, false, test.cid('Mailonly'), test.g('Kontakt Mail')) AS s8,
       test.sess(9, 47, 'confirmed', false, false, test.cid('Phoneonly'), test.g('Kontakt Phone')) AS s9 \gset
:as_therapist_1
SELECT test.is(lfh.guardian_has_email(:'ks'), NULL, 'case 5: only a cancelled seat, the therapist learns nothing');
SELECT test.is(lfh.guardian_has_email(:'km') || '/' || lfh.guardian_has_email(:'kp'), 'true/false', 'positive control: a live seat, yes and no');
SELECT test.is((SELECT count(*) FROM lfh.guardian WHERE id IN (:'ks', :'km', :'kp')), 2::bigint, 'the same contacts row-level security shows');
:as_super
UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = test.uid('coordinator@example.invalid'), revoked_at = now(), revoke_reason = 'other' WHERE guardian_id = :'km';
:as_therapist_1
SELECT test.is(lfh.guardian_has_email(:'km'), NULL, 'case 5: a live seat whose link has ended, nothing either');
:as_coordinator
SELECT test.is(lfh.guardian_has_email(:'ks') || '/' || lfh.guardian_has_email(:'km'), 'true/true', 'the office still gets an answer for both');

-- =========================================================================================================
-- 8. The change log (§10.6, §10.8, case 14): who and which field, never a value
-- =========================================================================================================
:as_super
SELECT test.ok((SELECT count(*) FROM audit.change_log c WHERE c.table_name = 'guardian' AND c.actor_user_id = test.uid('coordinator@example.invalid')) >= 8, 'adding and correcting are in the change log');
SELECT test.is((SELECT count(*) FROM audit.change_log c WHERE c::text ~* 'kontakt|sigrid|altmann|@example\.test|\+63917|2019-04-05|Selbst|Konto'), 0::bigint, 'with no name, email, phone or birth date');
