-- Catalog checks (DM §10, 4.4-4.7; SKILL.md §4.7-4.14, §10, §12): logins, grants, row-level security,
-- function settings, change-log coverage. Runs as postgres against a fresh clone; changes nothing.
\ir _actors.psql
:as_super

-- Logins (infra/bootstrap.sql)
SELECT test.is((SELECT count(*) FROM pg_roles WHERE rolname IN ('lfh_owner', 'lfh_app', 'lfh_worker', 'lfh_auth', 'lfh_backup')
                AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolinherit), 5::bigint,
               'bootstrap: five logins, none superuser, createdb, createrole, replication or inherit');
SELECT test.is((SELECT array_agg(rolname ORDER BY rolname) FROM pg_roles WHERE rolname LIKE 'lfh\_%' AND rolbypassrls), '{lfh_backup}'::name[],
               'bootstrap: only lfh_backup bypasses row-level security');
SELECT test.is((SELECT count(*) FROM pg_auth_members am JOIN pg_roles m ON m.oid = am.member WHERE m.rolname LIKE 'lfh\_%'), 0::bigint,
               'bootstrap: no lfh login is a member of another role');
SELECT test.ok(NOT has_database_privilege('lfh_app', current_database(), 'TEMP')
               AND NOT has_database_privilege('lfh_worker', current_database(), 'TEMP')
               AND NOT has_database_privilege('lfh_auth', current_database(), 'TEMP'), 'bootstrap: no TEMP for app, worker or auth');
SELECT test.ok(NOT has_schema_privilege('lfh_app', 'public', 'CREATE') AND NOT has_schema_privilege('lfh_worker', 'public', 'CREATE')
               AND NOT has_schema_privilege('lfh_auth', 'public', 'CREATE'), 'bootstrap: no CREATE on schema public');
SELECT test.ok(NOT has_schema_privilege('lfh_app', 'lfh', 'CREATE') AND NOT has_schema_privilege('lfh_app', 'audit', 'CREATE'),
               'lfh_app cannot create objects in lfh or audit');
SELECT test.is(current_setting('log_statement'), 'ddl', 'bootstrap: log_statement = ddl (SKILL.md §12)');
SELECT test.ok(EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'), 'bootstrap: btree_gist installed');

-- Row-level security everywhere, with the restrictive require_actor policy (DM 4.4).
SELECT test.is((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname IN ('lfh', 'audit') AND c.relkind = 'r' AND NOT c.relrowsecurity), 0::bigint,
               'every lfh and audit table has row-level security enabled');
SELECT test.is((SELECT string_agg(n.nspname || '.' || c.relname, ', ') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname IN ('lfh', 'audit') AND c.relkind = 'r'
                  AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'require_actor' AND NOT p.polpermissive
                                  AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'lfh_app')]::oid[])),
               NULL, 'every lfh and audit table has the restrictive require_actor policy for lfh_app');
SELECT test.is((SELECT count(*) FROM pg_policy p WHERE p.polroles @> ARRAY[0::oid]), 0::bigint, 'no policy is written TO PUBLIC');
SELECT test.is((SELECT string_agg(n.nspname || '.' || c.relname, ', ') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname IN ('lfh', 'audit') AND c.relkind = 'v'
                  AND NOT coalesce(c.reloptions @> '{security_invoker=true}', false)), NULL,
               'SKILL.md §4.14: every view is security_invoker');

-- Grants: nothing to PUBLIC; payment images only for owner and backup (SKILL.md §5.26).
SELECT test.is((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                WHERE n.nspname IN ('lfh', 'audit') AND c.relkind IN ('r', 'v') AND a.grantee = 0), 0::bigint, 'no table or view privilege for PUBLIC');
SELECT test.is((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname IN ('lfh', 'audit') AND has_function_privilege('public', p.oid, 'EXECUTE')), 0::bigint,
               'no lfh or audit function is executable by PUBLIC');
SELECT test.ok(has_table_privilege('lfh_backup', 'lfh.payment_proof', 'SELECT') AND has_table_privilege('lfh_backup', 'audit.change_log', 'SELECT'),
               'lfh_backup can read every table (backups)');
SELECT test.is((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname IN ('lfh', 'audit') AND c.relkind = 'r'
                  AND (has_table_privilege('lfh_backup', c.oid, 'INSERT') OR has_table_privilege('lfh_backup', c.oid, 'UPDATE')
                       OR has_table_privilege('lfh_backup', c.oid, 'DELETE'))), 0::bigint, 'lfh_backup writes nothing');
SELECT test.is((SELECT count(*) FROM (VALUES ('lfh_app'), ('lfh_worker'), ('lfh_auth')) r(rol)
                CROSS JOIN (VALUES ('audit.change_log'), ('audit.access_log'), ('audit.auth_event')) t(tbl)
                WHERE has_table_privilege(r.rol, t.tbl, 'UPDATE') OR has_table_privilege(r.rol, t.tbl, 'DELETE')
                   OR has_table_privilege(r.rol, t.tbl, 'TRUNCATE')), 0::bigint,
               'SKILL.md §10.1: no login may update, delete or truncate audit rows');
SELECT test.ok(NOT has_table_privilege('lfh_app', 'audit.change_log', 'INSERT') AND NOT has_any_column_privilege('lfh_app', 'audit.change_log', 'INSERT'),
               'only the change-log trigger writes audit.change_log');
SELECT test.ok(NOT has_column_privilege('lfh_app', 'audit.access_log', 'occurred_at', 'INSERT')
               AND NOT has_column_privilege('lfh_auth', 'audit.auth_event', 'occurred_at', 'INSERT'),
               'ADR 0015: no login chooses occurred_at of an audit row');
SELECT test.ok(NOT has_column_privilege('lfh_app', 'lfh.app_user', 'password_hash', 'SELECT')
               AND NOT has_column_privilege('lfh_app', 'lfh.guardian', 'mobile_phone', 'SELECT')
               AND NOT has_column_privilege('lfh_app', 'lfh.guardian', 'contact_email', 'SELECT')
               AND NOT has_column_privilege('lfh_app', 'lfh.link_invite', 'code_hash', 'SELECT')
               AND NOT has_column_privilege('lfh_app', 'lfh.notification', 'payload', 'SELECT')
               AND NOT has_table_privilege('lfh_app', 'lfh.user_session', 'SELECT')
               AND NOT has_table_privilege('lfh_app', 'lfh.staff_mfa', 'SELECT'),
               'lfh_app cannot read password hashes, contact columns (guardian_contact() only), invite codes, outbox payloads, sessions or TOTP secrets');
SELECT test.ok(NOT has_table_privilege('lfh_app', 'lfh.appointment_participant', 'DELETE') AND NOT has_table_privilege('lfh_app', 'lfh.appointment', 'DELETE')
               AND NOT has_table_privilege('lfh_app', 'lfh.payment', 'DELETE') AND NOT has_table_privilege('lfh_app', 'lfh.client', 'DELETE'),
               'SKILL.md §12.13: lfh_app deletes no appointment, seat, payment or client (history is kept)');
SELECT test.ok(NOT has_column_privilege('lfh_app', 'lfh.app_user', 'password_hash', 'UPDATE') AND NOT has_column_privilege('lfh_app', 'lfh.app_user', 'email', 'UPDATE'),
               'only lfh_auth changes passwords and emails');

-- Functions: every lfh / audit function pins search_path and is owned by lfh_owner.
SELECT test.is((SELECT string_agg(p.proname, ', ') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname IN ('lfh', 'audit') AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search\_path=pg\_catalog%')),
               NULL, 'every lfh and audit function pins search_path (pg_catalog first)');
SELECT test.is((SELECT string_agg(p.proname, ', ') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname IN ('lfh', 'audit') AND pg_get_userbyid(p.proowner) <> 'lfh_owner'), NULL, 'every function is owned by lfh_owner');
SELECT test.is((SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'lfh' AND has_function_privilege('lfh_app', p.oid, 'EXECUTE')),
               '{aac_may_ask,actor_guardian_id,actor_id,actor_role,actor_therapist_id,add_family,admin_reset_mfa,anonymise_family,approve_payment,bookable_types,can_see_appointment,can_see_client,change_own_name,change_own_phone,child_name_key,child_request_wait,class_seats,client_created_by_actor,clinic_holds_client,close_screening_request,confirm_link_request,consume_invite,correct_client,correct_contact,correct_link_relationship,create_invite,delete_own_account,end_link,family_matches,free_slots,guardian_contact,guardian_has_email,is_office,is_own_pending_submission,join_link,link_request_kept,link_request_to_client,lock_booking_clients,lock_own_request,mark_screening_contacted,my_closed_screenings,my_details,my_link_ended,my_refused_requests,on_actors_caseload,parent_may_join_appointment,parent_may_pay_seat,parent_notice_queued,parent_seat_proofs,payment_proof_image,payment_uploaded_by_actor,phone_changed_by_parent,possible_matches,record_effects,refuse_link_request,register_push,reject_payment,row_version,rule_prerequisite_done,schedule_screening,screening_may_book,seat_amount_due,sessions_outside_age,set_contact_email,staff_proof_status,withdraw_own_request,withdraw_screening_request}'::text[],
               'DM 4.7: lfh_app may execute exactly the catalogued functions');
SELECT test.is((SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname IN ('lfh', 'audit') AND has_function_privilege('lfh_worker', p.oid, 'EXECUTE')),
               '{meeting_link_for_notification,notification_link_ended,run_retention}'::text[], 'DM 4.7: lfh_worker may execute exactly three functions (0040: the ended-link check)');
SELECT test.is((SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname IN ('lfh', 'audit') AND has_function_privilege('lfh_auth', p.oid, 'EXECUTE')),
               '{auth_cooldown_until,check_invite,finish_parent_sign_up}'::text[], 'DM 4.7: lfh_auth may execute exactly three functions (ADR 0027, ADR 0072)');
SELECT test.ok((SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.notification_failed_ref_guard()'::regprocedure),
               'draft 3.3 L3: notification_failed_ref_guard is SECURITY DEFINER');
SELECT test.ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.auth_cooldown_until(uuid)'::regprocedure), 'auth_cooldown_until is SECURITY INVOKER');
SELECT test.ok((SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.recovery_codes_notice_guard()'::regprocedure)
               AND NOT has_function_privilege('lfh_auth', 'lfh.recovery_codes_notice_guard()', 'EXECUTE')
               AND NOT has_function_privilege('lfh_app', 'lfh.recovery_codes_notice_guard()', 'EXECUTE')
               AND NOT has_function_privilege('lfh_worker', 'lfh.recovery_codes_notice_guard()', 'EXECUTE'),
               'ADR 0045, DM 4.7: recovery_codes_notice_guard is SECURITY DEFINER with no grant to any login');
SELECT test.ok((SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.appointment_therapist_link()'::regprocedure)
               AND NOT has_function_privilege('lfh_auth', 'lfh.appointment_therapist_link()', 'EXECUTE')
               AND NOT has_function_privilege('lfh_app', 'lfh.appointment_therapist_link()', 'EXECUTE')
               AND NOT has_function_privilege('lfh_worker', 'lfh.appointment_therapist_link()', 'EXECUTE'),
               'migration 0015, DM 4.7: appointment_therapist_link is SECURITY DEFINER with no grant to any login');
SELECT test.is((SELECT string_agg(c.relname || '.' || t.tgname || ':' || t.tgdeferrable || t.tginitdeferred, ', ' ORDER BY c.relname)
                FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE t.tgfoid = 'lfh.recovery_codes_notice_guard()'::regprocedure),
               'mfa_recovery_code.recovery_codes_notice_on_delete:truetrue, notification.recovery_codes_notice_on_insert:truetrue',
               'ADR 0045: the guard runs from two deferred constraint triggers');
SELECT test.ok(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['lfh_app', 'lfh_worker', 'lfh_auth']) r
                           WHERE has_column_privilege(r, 'lfh.notification', 'created_at', 'INSERT')
                              OR has_column_privilege(r, 'lfh.notification', 'created_at', 'UPDATE')),
               'DM 3.7: no login may set notification.created_at (the key of notification_recovery_once)');
SELECT test.ok((SELECT indisunique AND indisvalid AND pg_get_expr(indpred, indrelid) LIKE '%recovery_codes_notice%'
                FROM pg_index WHERE indexrelid = 'lfh.notification_recovery_once'::regclass),
               'DM 3.7: notification_recovery_once is a valid partial unique index');
SELECT test.is((SELECT count(*) FROM pg_constraint WHERE conrelid = 'lfh.notification'::regclass
                  AND conname IN ('notification_staff_or_code', 'notification_code_email', 'notification_recovery_notice') AND convalidated),
               3::bigint, 'DM 1.12: the three notification CHECKs are validated (0013)');
SELECT test.ok((SELECT prosecdef AND provolatile = 's' FROM pg_proc WHERE oid = 'lfh.check_invite(bytea, text)'::regprocedure),
               'ADR 0027: check_invite is SECURITY DEFINER and STABLE (reads only)');
SELECT test.ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.payment_guard()'::regprocedure)
               AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.payment_insert_scope()'::regprocedure),
               'guards that test current_user are SECURITY INVOKER');
SELECT test.ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.appointment_lock_keys()'::regprocedure)
               AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.participant_lock_keys()'::regprocedure),
               'DM 3.1: the booking write-key triggers are SECURITY INVOKER (no new read path)');
SELECT test.ok(NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'lfh.lock_booking_clients(uuid[])'::regprocedure)
               AND NOT has_function_privilege('lfh_worker', 'lfh.lock_booking_clients(uuid[])', 'EXECUTE')
               AND NOT has_function_privilege('lfh_auth', 'lfh.lock_booking_clients(uuid[])', 'EXECUTE'),
               'DM 3.1: lock_booking_clients is SECURITY INVOKER, for lfh_app only');
SELECT test.is((SELECT string_agg(c.relname || '.' || t.tgname, ', ' ORDER BY c.relname)
                FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE t.tgname IN ('y_lock_appointment_keys', 'y_lock_participant_keys') AND t.tgenabled = 'O'),
               'appointment.y_lock_appointment_keys, appointment_participant.y_lock_participant_keys',
               'DM 3.1: the booking write-key triggers are on appointment and appointment_participant');

-- Change-log coverage (DM 3.8; SKILL.md §10.6): every column of every audited table is classified exactly once.
SELECT test.is((SELECT string_agg(c.relname || '.' || a.attname, ', ')
                FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                CROSS JOIN LATERAL audit.column_policy(c.relname) p
                WHERE t.tgname = 'zz_change_log'
                  AND NOT (a.attname = ANY (coalesce(p.logged, '{}') || coalesce(p.redacted, '{}') || coalesce(p.fingerprinted, '{}') || coalesce(p.ignored, '{}')))),
               NULL, 'every column of every change-logged table is classified in audit.column_policy()');
SELECT test.is((SELECT string_agg(c.relname, ', ') FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE t.tgname = 'zz_change_log' AND (SELECT logged FROM audit.column_policy(c.relname)) IS NULL), NULL,
               'every change-logged table has a column_policy entry');
SELECT test.is((SELECT string_agg(x.tbl || '.' || x.col, ', ') FROM (
                  SELECT c.relname AS tbl, unnest(coalesce(p.logged, '{}') || coalesce(p.redacted, '{}') || coalesce(p.fingerprinted, '{}') || coalesce(p.ignored, '{}')) AS col
                  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN LATERAL audit.column_policy(c.relname) p
                  WHERE n.nspname = 'lfh' AND c.relkind = 'r' AND p.logged IS NOT NULL) x
                WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ('lfh.' || x.tbl)::regclass AND a.attname = x.col AND NOT a.attisdropped)),
               NULL, 'column_policy names no column that does not exist');
SELECT test.is((SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE t.tgname = 'zz_change_log' AND c.relname IN ('payment_proof', 'user_session', 'auth_code', 'mfa_recovery_code', 'notification', 'idempotency_key')),
               0::bigint, 'DM 1.11: images, sessions, codes and the outbox are not change-logged');
SELECT test.ok((SELECT 'url' = ANY (fingerprinted) FROM audit.column_policy('meeting_link')), 'SKILL.md §7.11: meeting_link.url is fingerprinted');
SELECT test.ok((SELECT 'reference_no' = ANY (redacted) FROM audit.column_policy('payment')), 'SKILL.md §5.27: payment.reference_no is redacted');
SELECT test.ok((SELECT 'amount_php' = ANY (redacted) FROM audit.column_policy('fee')), 'SKILL.md §14.5: fee.amount_php is redacted');
SELECT test.is((SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'audit' AND c.relkind = 'r' AND t.tgfoid = 'audit.block_mutation()'::regprocedure), 6::bigint,
               'SKILL.md §10.1: the three audit tables have the append-only and no-truncate triggers');

-- History (SKILL.md §12.13; DM "ON DELETE"): CASCADE only on rows that mean nothing without their parent.
SELECT test.is((SELECT string_agg(DISTINCT conrelid::regclass::text, ', ') FROM pg_constraint
                WHERE contype = 'f' AND confdeltype = 'c' AND connamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
                  AND conrelid::regclass::text NOT IN ('lfh.user_session', 'lfh.auth_code', 'lfh.mfa_recovery_code', 'lfh.staff_mfa',
                        'lfh.push_subscription', 'lfh.notification', 'lfh.notification_preference', 'lfh.link_invite', 'lfh.meeting_link',
                        'lfh.therapist_booking_type', 'lfh.booking_type_room', 'lfh.idempotency_key',
                        'lfh.therapist_weekly_hours', 'lfh.therapist_time_off')),
               NULL, 'ON DELETE CASCADE only on sessions, codes, subscriptions, outbox rows, invites, meeting links, join tables and availability (DM)');
SELECT test.is((SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND connamespace = 'audit'::regnamespace), 0::bigint,
               'audit tables hold no foreign keys (rows outlive what they describe)');

-- Keys, foreign keys, types (SKILL.md §12.7-12.9).
SELECT test.is((SELECT string_agg(c.conrelid::regclass::text || '(' || c.conname || ')', ', ') FROM pg_constraint c
                WHERE c.contype = 'f' AND c.connamespace IN ('lfh'::regnamespace, 'audit'::regnamespace)
                  AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid
                                  AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey)), NULL,
               'SKILL.md §12.7: every foreign key has a child-side index');
SELECT test.is((SELECT string_agg(c.conrelid::regclass::text, ', ') FROM pg_constraint c
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
                LEFT JOIN pg_attrdef d ON d.adrelid = c.conrelid AND d.adnum = a.attnum
                WHERE c.contype = 'p' AND array_length(c.conkey, 1) = 1 AND c.connamespace = 'lfh'::regnamespace
                  AND a.atttypid = 'uuid'::regtype AND coalesce(pg_get_expr(d.adbin, d.adrelid), '') <> 'uuidv7()'
                  AND NOT EXISTS (SELECT 1 FROM pg_constraint f WHERE f.contype = 'f' AND f.conrelid = c.conrelid AND f.conkey = c.conkey)), NULL,
               'SKILL.md §12.8: every uuid entity key defaults to uuidv7()');
SELECT test.is((SELECT string_agg(c.conrelid::regclass::text, ', ') FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
                WHERE c.contype = 'p' AND c.connamespace = 'audit'::regnamespace AND a.atttypid <> 'bigint'::regtype), NULL,
               'SKILL.md §12.8: audit tables use bigint identity keys');
SELECT test.is((SELECT count(*) FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid
                WHERE r.relnamespace IN ('lfh'::regnamespace, 'audit'::regnamespace) AND r.relkind = 'r' AND NOT a.attisdropped
                  AND a.atttypid IN ('varchar'::regtype, 'bpchar'::regtype)), 0::bigint, 'SKILL.md §12.9: no varchar(n) or char(n) columns');
SELECT test.is((SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname, ', ') FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid
                WHERE r.relnamespace = 'lfh'::regnamespace AND r.relkind = 'r' AND a.attname ~ 'email' AND a.atttypid = 'text'::regtype AND NOT a.attisdropped
                  AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = a.attrelid AND c.contype = 'c' AND a.attnum = ANY (c.conkey)
                                  AND pg_get_constraintdef(c.oid) ~ 'lower')), NULL,
               'SKILL.md §12.9: every email column has a lowercase CHECK');

-- No SMS anywhere (SKILL.md §1.4, §8.5).
SELECT test.is((SELECT count(*) FROM pg_enum e WHERE e.enumlabel ILIKE '%sms%'), 0::bigint, 'no enum value mentions SMS');
