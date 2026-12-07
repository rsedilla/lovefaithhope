-- Case 15 (SKILL.md §5.25-5.26), database half: Parent A cannot read, download or replace Parent B's proof by
-- changing an ID (answers like "not found"); therapists read no proof; in the shared Dyad Parent A cannot see,
-- count or download Parent B's proof.
\ir _actors.psql
\ir _paid_dyad.psql

:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000b11', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'TEST-A')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000b11', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads a proof for seat A1');
:as_parent_b
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000000b12', current_setting('test.seat_b')::uuid, test.uid('parent.b@example.invalid'), 'gcash', 'TEST-B')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000b12', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent B uploads a proof for seat B1');

-- Parent A: own row only; B's proof neither visible, countable nor downloadable.
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 1::bigint, 'case 15: Parent A sees exactly one payment row (the own one)');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000000b12'$$), 0::bigint, 'case 15: Parent A asks for Parent B''s payment by id -> no row');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment WHERE participant_id = current_setting('test.seat_b')::uuid$$), 0::bigint, 'case 15: Parent A cannot count proofs on Parent B''s seat');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000b12')$$), 0::bigint, 'case 15: Parent A downloads Parent B''s image -> empty');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-0000000000ff')$$), 0::bigint, 'case 15: an unknown payment id -> the same empty answer');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000b11')$$), 1::bigint, 'positive control: Parent A downloads the own image');
SELECT test.throws($$SELECT 1 FROM lfh.payment_proof$$, '42501', 'case 15: nobody on lfh_app reads payment_proof directly');
SELECT test.throws($$INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES (current_setting('test.seat_b')::uuid, test.uid('parent.a@example.invalid'), 'gcash')$$,
                   '42501', 'case 15: Parent A inserts a payment for Parent B''s seat -> RLS message, no hint about the seat');
SELECT test.throws($$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000000b12', 'image/png', test.png())$$,
                   '42501', 'case 15: Parent A adds an image to Parent B''s payment -> 42501');
SELECT test.throws($$UPDATE lfh.payment_proof SET image = test.png() WHERE payment_id = '00000000-0000-7000-8000-000000000b12'$$,
                   '42501', 'case 15: Parent A replaces Parent B''s image -> permission denied');
SELECT test.throws($$DELETE FROM lfh.payment_proof WHERE payment_id = '00000000-0000-7000-8000-000000000b12'$$, '42501', 'case 15: Parent A deletes Parent B''s image -> permission denied');
SELECT test.throws($$DELETE FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000000b12'$$, '42501', 'case 15: Parent A deletes Parent B''s payment -> permission denied');
SELECT test.is(test.affected($$UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = '00000000-0000-7000-8000-000000000b12'$$), 0::bigint,
               'case 15: Parent A withdraws Parent B''s proof -> 0 rows (cannot see it)');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_b')::uuid), NULL::numeric, 'Parent A asks the amount due on Parent B''s seat -> NULL');

-- The second guardian of A1 (A2) sees none of Parent A's uploads (uploader only, SKILL.md §5.26).
:as_parent_a2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'case 15: A1''s second guardian sees none of Parent A''s uploads');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000b11')$$), 0::bigint, 'case 15: and cannot download Parent A''s image');
:as_parent_c
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'Parent C (not in the Dyad) sees no payments');

-- Therapists: no payment, no proof.
:as_therapist_1
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'case 15: Therapist 1 (own Dyad) sees no payment rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000b11')$$), 0::bigint, 'case 15: Therapist 1 downloads a proof -> empty');
SELECT test.throws($$SELECT 1 FROM lfh.payment_proof$$, '42501', 'case 15: Therapist 1 reads payment_proof -> permission denied');
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 0::bigint, 'case 15: Therapist 2 sees no payment rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000b12')$$), 0::bigint, 'case 15: Therapist 2 downloads a proof -> empty');

-- Office sees both; downloads work.
:as_coordinator
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment$$), 2::bigint, 'the office sees both payments');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000000b12')$$), 1::bigint, 'the office downloads Parent B''s image');

-- Logged outcomes: denied and not_found probes write rows that hold only the probed payment id.
:as_super
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE resource = 'payment_proof' AND outcome = 'denied'), 4::bigint,
               'every denied download is access-logged (A on B, A2 on A, Therapist 1, Therapist 2)');
SELECT test.ok((SELECT bool_and(client_id IS NULL AND appointment_id IS NULL) FROM audit.access_log WHERE resource = 'payment_proof' AND outcome <> 'allowed'),
               'a denied or not_found probe logs no client or appointment id');
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE resource = 'payment_proof' AND outcome = 'not_found'), 1::bigint, 'the unknown id is logged as not_found');
-- The same rules hold with RLS bypassed for the grant check: no login but the backup role can SELECT the image.
SELECT test.is((SELECT count(*) FROM pg_roles r WHERE r.rolname LIKE 'lfh\_%' AND r.rolname NOT IN ('lfh_owner', 'lfh_backup')
                AND has_any_column_privilege(r.rolname, 'lfh.payment_proof', 'SELECT')), 0::bigint,
               'SKILL.md §5.26: only lfh_owner and lfh_backup may SELECT payment_proof');
