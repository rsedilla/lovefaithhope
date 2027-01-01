-- Case 13 (SKILL.md §4.7-4.10, §5.29; DM 4.6): the sign-in login reads no clinical or payment data; the worker
-- login reads no payment proof, no client and no Zoom link. Tried as real statements, then checked in the catalog.
\ir _actors.psql

:as_auth
SELECT test.throws($$SELECT 1 FROM lfh.client$$,                  '42501', 'case 13: lfh_auth reads children -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.appointment$$,             '42501', 'case 13: lfh_auth reads appointments -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.appointment_participant$$, '42501', 'case 13: lfh_auth reads seats -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.meeting_link$$,            '42501', 'case 13: lfh_auth reads Zoom links -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.payment$$,                 '42501', 'case 13: lfh_auth reads payments -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.payment_proof$$,           '42501', 'case 13: lfh_auth reads payment proofs -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.guardian$$,                '42501', 'case 13: lfh_auth reads guardians (phones) -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.telepractice_consent$$,    '42501', 'case 13: lfh_auth reads consents -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.aac_screening_request$$,   '42501', 'case 13: lfh_auth reads screening answers -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.client_eligibility$$,      '42501', 'case 13: lfh_auth reads eligibility -> permission denied');
SELECT test.throws($$SELECT * FROM lfh.join_link(test.dyad())$$,  '42501', 'case 13: lfh_auth calls join_link() -> permission denied');
SELECT test.throws($$SELECT lfh.payment_proof_image(gen_random_uuid())$$, '42501', 'case 13: lfh_auth calls payment_proof_image() -> permission denied');
SELECT test.ok(test.rows($$SELECT 1 FROM lfh.app_user$$) > 0, 'positive control: lfh_auth reads accounts');

:as_worker
SELECT test.throws($$SELECT 1 FROM lfh.payment$$,                 '42501', 'case 13: lfh_worker reads payments -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.payment_proof$$,           '42501', 'case 13: lfh_worker reads payment proofs -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.client$$,                  '42501', 'lfh_worker reads children -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.meeting_link$$,            '42501', 'SKILL.md §7.4: lfh_worker reads the Zoom link table -> permission denied');
SELECT test.throws($$SELECT client_id FROM lfh.appointment_participant$$, '42501', 'lfh_worker reads a seat''s child -> permission denied');
SELECT test.throws($$SELECT mobile_phone FROM lfh.guardian$$,     '42501', 'SKILL.md §1.4: lfh_worker reads phone numbers -> permission denied');
SELECT test.throws($$SELECT communication_methods, note FROM lfh.aac_screening_request$$, '42501', 'lfh_worker reads screening answers -> permission denied');
SELECT test.throws($$SELECT password_hash FROM lfh.app_user$$,    '42501', 'lfh_worker reads password hashes -> permission denied');
SELECT test.throws($$SELECT 1 FROM lfh.user_session$$,            '42501', 'lfh_worker reads sessions -> permission denied');
SELECT test.throws($$UPDATE lfh.appointment_participant SET status = 'cancelled'$$, '42501', 'WAITING §16.58: lfh_worker changes seats -> permission denied');
SELECT test.throws($$SELECT lfh.payment_proof_image(gen_random_uuid())$$, '42501', 'lfh_worker calls payment_proof_image() -> permission denied');
SELECT test.throws($$SELECT * FROM lfh.join_link(test.dyad())$$,  '42501', 'lfh_worker calls join_link() -> permission denied');
SELECT test.ok(test.rows($$SELECT id, guardian_id, status FROM lfh.appointment_participant$$) > 0, 'positive control: lfh_worker reads the seat columns it needs');

-- Catalog: no privilege at all on the payment tables for lfh_auth or lfh_worker, column by column too.
:as_super
SELECT test.is((SELECT count(*) FROM (VALUES ('lfh_auth'), ('lfh_worker')) r(rol)
                CROSS JOIN (VALUES ('lfh.payment'), ('lfh.payment_proof')) t(tbl)
                CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
                WHERE has_table_privilege(r.rol, t.tbl, p.priv)
                   OR (p.priv <> 'DELETE' AND has_any_column_privilege(r.rol, t.tbl, p.priv))), 0::bigint,
               'case 13: catalog - lfh_auth and lfh_worker hold no table or column privilege on payment or payment_proof');
SELECT test.is((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'lfh' AND c.relkind IN ('r', 'v')
                  AND c.relname IN ('client', 'appointment', 'appointment_participant', 'meeting_link', 'payment', 'payment_proof',
                                    'guardian', 'telepractice_consent', 'aac_screening_request', 'client_eligibility', 'client_step_done',
                                    'guardian_client_link', 'link_invite', 'fee', 'play_group_class', 'client_ready_for_dyad')
                  AND has_any_column_privilege('lfh_auth', c.oid, 'SELECT')), 0::bigint,
               'case 13: catalog - lfh_auth has no SELECT on any family, clinical, link or payment table');
SELECT test.is((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname IN ('lfh', 'audit') AND has_function_privilege('lfh_auth', p.oid, 'EXECUTE')),
               3::bigint, 'catalog - lfh_auth may execute exactly three functions (auth_cooldown_until, check_invite, finish_parent_sign_up; ADR 0027, ADR 0072)');
