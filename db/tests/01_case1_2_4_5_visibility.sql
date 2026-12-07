-- Cases 1, 2, 4 and 5 (CLAUDE.md API permission test suite), database half: which rows each role sees.
-- "Not found" and "not allowed" look the same: zero rows, never an error that names the row.
\ir _actors.psql

-- Case 1: Parent A cannot read Parent B's child, seat or contact details by changing an ID.
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client WHERE id = test.cid('B1')$$), 0::bigint, 'case 1: Parent A reads B1 by id -> 0 rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 1::bigint, 'case 1: Parent A sees only A1');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment_participant WHERE client_id = test.cid('B1')$$), 0::bigint, 'case 1: Parent A reads B1 seats -> 0 rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian WHERE id = test.gid('parent.b@example.invalid')$$), 0::bigint, 'case 1: Parent A reads Parent B guardian row -> 0 rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian_client_link WHERE client_id = test.cid('B1')$$), 0::bigint, 'case 1: Parent A reads B1 links -> 0 rows');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.telepractice_consent WHERE client_id = test.cid('B1')$$), 0::bigint, 'case 1: Parent A reads B1 consent -> 0 rows');
SELECT test.is(test.affected($$UPDATE lfh.client SET given_name = 'X' WHERE id = test.cid('B1')$$), 0::bigint, 'case 1: Parent A updates B1 -> 0 rows');
SELECT test.is(test.affected($$UPDATE lfh.appointment_participant SET status = 'cancelled' WHERE client_id = test.cid('B1')$$), 0::bigint, 'case 1: Parent A cancels B1 seat -> 0 rows');
SELECT test.is(test.rows($$SELECT * FROM lfh.bookable_types(test.cid('B1'))$$), 0::bigint, 'case 1: bookable_types(B1) for Parent A -> empty');
SELECT test.is(test.rows($$SELECT * FROM lfh.guardian_contact(ARRAY[test.gid('parent.b@example.invalid')])$$), 0::bigint, 'case 1: guardian_contact(B) for Parent A -> empty');
SELECT test.is(test.rows($$SELECT * FROM lfh.guardian_contact(ARRAY[test.gid('parent.a@example.invalid')])$$), 1::bigint, 'case 1: guardian_contact(own) for Parent A -> 1 row');
SELECT test.throws($$SELECT mobile_phone FROM lfh.guardian$$, '42501', 'case 1: Parent A selects mobile_phone column -> permission denied');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.app_user$$), 1::bigint, 'case 1: Parent A sees only own account row');
:as_super
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE resource = 'guardian_contact' AND outcome = 'denied'
                AND guardian_id = test.gid('parent.b@example.invalid') AND actor_user_id = test.uid('parent.a@example.invalid')),
               1::bigint, 'case 1: denied guardian_contact probe logged with the probed guardian id');

-- Case 2: in the shared Dyad each family sees only its own seat.
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment_participant WHERE appointment_id = test.dyad()$$), 1::bigint, 'case 2: Parent A sees 1 Dyad seat');
SELECT test.is((SELECT client_id FROM lfh.appointment_participant WHERE appointment_id = test.dyad()), test.cid('A1'), 'case 2: the seat Parent A sees is A1');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment WHERE id = test.dyad()$$), 1::bigint, 'case 2: Parent A sees the Dyad appointment');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client_ready_for_dyad WHERE client_id <> test.cid('A1')$$), 0::bigint, 'case 2: client_ready_for_dyad shows Parent A no other family');
:as_parent_b
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment_participant WHERE appointment_id = test.dyad()$$), 1::bigint, 'case 2: Parent B sees 1 Dyad seat');
SELECT test.is((SELECT client_id FROM lfh.appointment_participant WHERE appointment_id = test.dyad()), test.cid('B1'), 'case 2: the seat Parent B sees is B1');
:as_parent_a2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment_participant WHERE appointment_id = test.dyad()$$), 1::bigint, 'case 2: second guardian of A1 sees the A1 seat only');

-- Case 4: Parent C has only a pending link to C1 (a child Parent C added): sees what they submitted only.
:as_parent_c
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 1::bigint, 'case 4: Parent C sees the submitted child only');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian_client_link$$), 1::bigint, 'case 4: Parent C sees the own pending link');
SELECT test.is(test.rows($$SELECT * FROM lfh.bookable_types(test.cid('C1'))$$), 0::bigint, 'case 4: bookable_types(C1) with a pending link -> empty');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment$$), 0::bigint, 'case 4: Parent C sees no appointment');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client WHERE id = test.cid('A1')$$), 0::bigint, 'case 4: Parent C reads A1 -> 0 rows');
:as_owner
-- A coordinator links a second, clinic-held guardian to C1: Parent C then no longer sees C1 (no longer only theirs).
INSERT INTO lfh.guardian (full_name, mobile_phone, created_by_user_id)
VALUES ('Guardian Test 01 (synthetic)', '+15550100009', test.uid('coordinator@example.invalid'));
INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
SELECT g.id, test.cid('C1'), 'father', 'confirmed', test.uid('coordinator@example.invalid'), test.uid('coordinator@example.invalid'), now()
FROM lfh.guardian g WHERE g.full_name = 'Guardian Test 01 (synthetic)';
:as_parent_c
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'case 4: once the clinic confirms another guardian, Parent C (still pending) sees nothing of C1');

-- Case 5: Therapist 2 cannot read Therapist 1's appointments, links or clients.
:as_therapist_2
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment$$), 0::bigint, 'case 5: Therapist 2 sees no appointment of Therapist 1');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment_participant$$), 0::bigint, 'case 5: Therapist 2 sees no seat');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 0::bigint, 'case 5: Therapist 2 sees no client');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.meeting_link$$), 1::bigint, 'case 5: Therapist 2 sees only the own meeting link');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.meeting_link WHERE therapist_id = test.tid('therapist.1@example.invalid')$$), 0::bigint, 'case 5: Therapist 2 reads Therapist 1 link -> 0 rows');
SELECT test.is(lfh.join_link(test.dyad()), NULL::text, 'case 5: join_link(Therapist 1 Dyad) for Therapist 2 -> NULL');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian$$), 0::bigint, 'case 5: Therapist 2 sees no guardian');
SELECT test.throws($$SELECT mobile_phone FROM lfh.guardian$$, '42501', 'case 5 (F10): therapist selects guardian.mobile_phone -> permission denied');
SELECT test.throws($$SELECT contact_email FROM lfh.guardian$$, '42501', 'case 5 (F10): therapist selects guardian.contact_email -> permission denied');
SELECT test.is(test.rows($$SELECT * FROM lfh.guardian_contact(ARRAY[test.gid('parent.a@example.invalid')])$$), 0::bigint, 'case 5 (F10): guardian_contact for a therapist -> empty');
:as_therapist_1
SELECT test.is(test.rows($$SELECT 1 FROM lfh.appointment_participant WHERE appointment_id = test.dyad()$$), 2::bigint, 'case 5: Therapist 1 sees both seats of the own Dyad');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 2::bigint, 'case 5: Therapist 1 sees A1 and B1 only');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.guardian$$), 2::bigint + 1, 'case 5: Therapist 1 sees the guardians of A1 and B1 (A, A2, B)');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.meeting_link$$), 1::bigint, 'case 5: Therapist 1 sees only the own meeting link');
:as_coordinator
SELECT test.is(test.rows($$SELECT 1 FROM lfh.client$$), 3::bigint, 'office: coordinator sees every client');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.meeting_link$$), 2::bigint, 'office: coordinator sees every meeting link');
SELECT test.is(test.rows($$SELECT * FROM lfh.guardian_contact(ARRAY[test.gid('parent.a@example.invalid'), test.gid('parent.b@example.invalid')])$$), 2::bigint, 'office: guardian_contact for two guardians -> 2 rows');
:as_super
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE resource = 'guardian_contact' AND outcome = 'allowed'
                AND actor_user_id = test.uid('coordinator@example.invalid')), 2::bigint, 'office: one allowed access-log row per guardian asked for');
SELECT test.is((SELECT count(*) FROM audit.access_log WHERE resource = 'guardian_contact' AND outcome = 'denied'
                AND actor_user_id = test.uid('therapist.2@example.invalid')), 1::bigint, 'F10: the therapist probe is logged as denied');
