-- Retention (DM 6.1; placeholder periods, WAITING SKILL.md §16.27 / §16.59), account deletion and family
-- erasure (DM 6.2; SKILL.md §12.13: history is anonymised, never dropped), append-only audit (SKILL.md §10.1).
\ir _actors.psql
\ir _paid_dyad.psql

-- 1. Append-only audit tables (one auth_event row first, so the row trigger has something to refuse).
:as_owner
INSERT INTO audit.auth_event (user_id, kind) VALUES (test.uid('admin.2@example.invalid'), 'signin_ok');
SELECT test.throws($$DELETE FROM audit.auth_event$$, 'LF900', 'SKILL.md §10.1: the owner login deletes audit rows -> LF900');
SELECT test.throws($$UPDATE audit.change_log SET actor_role = 'x'$$, 'LF900', 'SKILL.md §10.1: the owner login rewrites the change log -> LF900');
SELECT test.throws($$TRUNCATE audit.access_log$$, 'LF900', 'SKILL.md §10.1: the owner login truncates the access log -> LF900');
SELECT test.throws($$SELECT set_config('audit.retention_purge', 'on', false); DELETE FROM audit.auth_event$$, 'LF900',
                   'the purge flag alone does not help outside an lfh_worker session -> LF900');
:as_coordinator
SELECT test.throws($$DELETE FROM audit.access_log$$, '42501', 'lfh_app deletes audit rows -> permission denied');

-- 2. run_retention(): only the worker; old rows go, recent rows and history stay.
:as_owner
INSERT INTO audit.auth_event (user_id, kind, occurred_at) VALUES
  (test.uid('parent.a@example.invalid'), 'signin_ok', now() - interval '400 days'),
  (test.uid('parent.a@example.invalid'), 'signin_ok', now() - interval '10 days');
INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at, created_at) VALUES
  (test.h('old'),  test.uid('parent.a@example.invalid'), now() - interval '2 days', now() - interval '1 day', now() - interval '1 hour', now() - interval '2 days'),
  (test.h('live'), test.uid('parent.a@example.invalid'), now(), now() + interval '1 hour', now() + interval '1 day', now());
:as_parent_a
SELECT test.lives_seq(ARRAY[
  $$INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method, reference_no)
    VALUES ('00000000-0000-7000-8000-000000001301', current_setting('test.seat_a')::uuid, test.uid('parent.a@example.invalid'), 'gcash', 'TEST-1301')$$,
  $$INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ('00000000-0000-7000-8000-000000001301', 'image/png', test.png())$$,
  'SET CONSTRAINTS ALL IMMEDIATE'], 'Parent A uploads a proof');
:as_coordinator
SELECT test.is(lfh.reject_payment('00000000-0000-7000-8000-000000001301', 'unclear'), true, 'coordinator rejects it');
:as_super
-- Backdate the review by 100 days (test only: triggers off for this one superuser statement).
SET session_replication_role = replica;
UPDATE lfh.payment SET reviewed_at = now() - interval '100 days', updated_at = now() - interval '100 days' WHERE id = '00000000-0000-7000-8000-000000001301';
SET session_replication_role = origin;
:as_coordinator
SELECT test.throws($$SELECT lfh.run_retention()$$, '42501', 'run_retention() as lfh_app -> permission denied');
:as_auth
SELECT test.throws($$SELECT lfh.run_retention()$$, '42501', 'run_retention() as lfh_auth -> permission denied');
:as_worker
SELECT test.lives($$SELECT lfh.run_retention()$$, 'the worker runs retention');
:as_super
SELECT test.is((SELECT count(*) FROM audit.auth_event WHERE user_id = test.uid('parent.a@example.invalid') AND kind = 'signin_ok'), 1::bigint,
               'retention: the 400-day-old auth event is purged, the 10-day-old one kept (placeholder 1 year)');
SELECT test.is((SELECT count(*) FROM lfh.user_session WHERE user_id = test.uid('parent.a@example.invalid')), 1::bigint, 'retention: the expired session is gone, the live one stays');
SELECT test.ok((SELECT image_deleted_at IS NOT NULL AND reference_no = 'TEST-1301' AND status = 'rejected' FROM lfh.payment WHERE id = '00000000-0000-7000-8000-000000001301'),
               'WAITING §16.59 placeholder: the image of a proof reviewed 100 days ago is deleted, the payment record stays');
SELECT test.is((SELECT count(*) FROM lfh.payment_proof WHERE payment_id = '00000000-0000-7000-8000-000000001301'), 0::bigint, 'retention: the image row is gone');
SELECT test.ok((SELECT count(*) FROM audit.change_log) > 0, 'retention never purges the change log');
:as_parent_a
SELECT test.is(test.rows($$SELECT 1 FROM lfh.payment_proof_image('00000000-0000-7000-8000-000000001301')$$), 0::bigint, 'the uploader gets nothing for a deleted image');

-- 3. delete_own_account(): the login goes, the clinic's records stay. (IDs captured first: the lookups by
--    email stop working once an account is erased.)
:as_super
SELECT set_config('test.ga2', test.gid('parent.a2@example.invalid')::text, false), set_config('test.ua2', test.uid('parent.a2@example.invalid')::text, false),
       set_config('test.gb', test.gid('parent.b@example.invalid')::text, false);
:as_coordinator
SELECT test.is(lfh.delete_own_account(), false, 'delete_own_account() by staff -> false');
:as_parent_a2
SELECT test.is(lfh.delete_own_account(), true, 'Parent A2 deletes the own account');
:as_super
SELECT test.ok((SELECT status = 'erased' AND password_hash IS NULL AND email LIKE 'erased+%@invalid' AND erased_at IS NOT NULL
                FROM lfh.app_user WHERE id = current_setting('test.ua2')::uuid),
               'the account is erased: no password, email replaced');
SELECT test.is((SELECT count(*) FROM lfh.user_session s WHERE s.user_id = current_setting('test.ua2')::uuid), 0::bigint,
               'the erased account has no session');
SELECT test.ok((SELECT count(*) FROM lfh.guardian_client_link WHERE guardian_id = current_setting('test.ga2')::uuid) = 1, 'the guardian record and link stay (clinic records)');
SELECT test.ok((SELECT user_id IS NULL AND account_deleted_at IS NOT NULL FROM lfh.guardian WHERE id = current_setting('test.ga2')::uuid),
               'finding 7 / DM 6.2: the guardian is unlinked from the erased login and stamped account_deleted_at');
SELECT test.is((SELECT count(*) FROM lfh.privacy_request WHERE kind = 'account_deletion' AND status = 'completed' AND guardian_id = current_setting('test.ga2')::uuid),
               1::bigint, 'a completed account_deletion privacy request records it');
SELECT test.is((SELECT actor_role || '/' || (actor_user_id = current_setting('test.ua2')::uuid)::text FROM audit.change_log
                WHERE table_name = 'app_user' AND row_id = current_setting('test.ua2')::uuid AND operation = 'UPDATE' ORDER BY id DESC LIMIT 1),
               'parent/true', 'the self-deletion is change-logged with the parent as actor (log_change fallback for an actor erased in this transaction)');

-- 4. anonymise_family(): admin only, with an identity-checked erasure request.
:as_super
SELECT set_config('test.b1', test.cid('B1')::text, false), set_config('test.c1', test.cid('C1')::text, false),
       set_config('test.ub', test.uid('parent.b@example.invalid')::text, false), set_config('test.uc', test.uid('parent.c@example.invalid')::text, false);
:as_owner
INSERT INTO lfh.privacy_request (id, kind, guardian_id, requested_by_user_id, identity_checked_by_user_id, status)
VALUES ('00000000-0000-7000-8000-000000001311', 'erasure', test.gid('parent.b@example.invalid'), test.uid('parent.b@example.invalid'), test.uid('admin.1@example.invalid'), 'in_progress'),
       ('00000000-0000-7000-8000-000000001312', 'erasure', test.gid('parent.c@example.invalid'), test.uid('parent.c@example.invalid'), test.uid('admin.1@example.invalid'), 'in_progress'),
       ('00000000-0000-7000-8000-000000001313', 'erasure', test.gid('parent.a@example.invalid'), test.uid('parent.a@example.invalid'), NULL, 'in_progress');
:as_coordinator
SELECT test.is(lfh.anonymise_family(test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000001311'), false, 'anonymise_family() by a coordinator -> false');
:as_admin
SELECT test.is(lfh.anonymise_family(test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000001313'), false, 'without an identity check -> false');
SELECT test.is(lfh.anonymise_family(test.gid('parent.a@example.invalid'), '00000000-0000-7000-8000-000000001311'), false, 'a request for another guardian -> false');
-- Served family (Parent B, B1 in two Dyads): anonymised, history kept.
SELECT test.is(lfh.anonymise_family(test.gid('parent.b@example.invalid'), '00000000-0000-7000-8000-000000001311'), true, 'admin anonymises the served family B');
:as_super
SELECT test.ok((SELECT anonymised_at IS NOT NULL AND user_id IS NULL AND mobile_phone IS NULL AND full_name = 'Erased guardian' FROM lfh.guardian WHERE id = current_setting('test.gb')::uuid),
               'DM 6.2: guardian B anonymised and unlinked from the login');
SELECT test.ok((SELECT anonymised_at IS NOT NULL AND date_of_birth IS NULL AND given_name = 'Erased' FROM lfh.client WHERE id = current_setting('test.b1')::uuid),
               'DM 6.2: child B1 anonymised');
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant p JOIN lfh.guardian g ON g.id = p.guardian_id WHERE g.id = current_setting('test.gb')::uuid), 2::bigint,
               'SKILL.md §12.13: B1''s seats are kept (history), not deleted');
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant p JOIN lfh.guardian g ON g.id = p.guardian_id
                WHERE g.id = current_setting('test.gb')::uuid AND p.status <> 'cancelled'), 0::bigint, 'B1''s future seats are cancelled');
SELECT test.ok((SELECT status = 'pending' FROM lfh.appointment_participant WHERE id = current_setting('test.seat_a')::uuid),
               'Parent A''s seat in the shared Dyad is untouched');
SELECT test.ok((SELECT status = 'completed' AND outcome_code = 'anonymised' FROM lfh.privacy_request WHERE id = '00000000-0000-7000-8000-000000001311'), 'the request is completed (anonymised)');
SELECT test.ok((SELECT status = 'erased' AND password_hash IS NULL FROM lfh.app_user WHERE id = current_setting('test.ub')::uuid),
               'Parent B''s login is erased');
SELECT test.is((SELECT count(*) FROM audit.change_log WHERE table_name IN ('guardian', 'client') AND (to_jsonb(new_row)::text LIKE '%Erased%' OR to_jsonb(old_row)::text LIKE '%(synthetic)%')),
               0::bigint, 'the change log of the erasure holds no names (old or new)');
-- Never-served family (Parent C, C1 only pending): hard delete.
:as_admin
SELECT test.is(lfh.anonymise_family(test.gid('parent.c@example.invalid'), '00000000-0000-7000-8000-000000001312'), true, 'admin erases the never-served family C');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.guardian WHERE id = test.gid('parent.c@example.invalid')), 0::bigint, 'DM 6.2: never served -> guardian C deleted');
SELECT test.is((SELECT count(*) FROM lfh.client WHERE id = current_setting('test.c1')::uuid), 0::bigint, 'and child C1 deleted');
SELECT test.ok((SELECT status = 'erased' FROM lfh.app_user WHERE id = current_setting('test.uc')::uuid), 'Parent C''s login is erased (the row stays for the change log''s user ids)');
SELECT test.ok((SELECT status = 'completed' AND outcome_code = 'deleted' AND guardian_id IS NULL FROM lfh.privacy_request WHERE id = '00000000-0000-7000-8000-000000001312'),
               'the request is completed (deleted) and no longer points at the guardian');

-- 5. Guardian finding 4: a dependent row never makes the nightly run fail. Two past waitlisted seats in a past
--    class, one with an override row (FK ON DELETE RESTRICT). Built with triggers off (test-only superuser
--    setup: no login can create past seats).
:as_super
SET session_replication_role = replica;
INSERT INTO lfh.appointment (id, booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id, status, class_capacity, class_min_to_run, class_cutoff_at, revision)
VALUES ('00000000-0000-7000-8000-000000001351', test.btid('play_group'), test.tid('therapist.1@example.invalid'), 'face_to_face', test.room('Room 1'),
        tstzrange(now() - interval '60 days', now() - interval '60 days' + interval '1 hour'), test.uid('coordinator@example.invalid'), 'completed', 6, 1, now() - interval '62 days', 1);
INSERT INTO lfh.appointment_participant (id, appointment_id, client_id, guardian_id, booked_by_user_id, status, slot, waitlisted_at, payment_required) VALUES
  ('00000000-0000-7000-8000-000000001352', '00000000-0000-7000-8000-000000001351', test.cid('A1'), test.gid('parent.a@example.invalid'), test.uid('coordinator@example.invalid'),
   'waitlisted', tstzrange(now() - interval '60 days', now() - interval '60 days' + interval '1 hour'), now() - interval '61 days', false),
  ('00000000-0000-7000-8000-000000001353', '00000000-0000-7000-8000-000000001351', test.cid('Client'), current_setting('test.gb')::uuid, test.uid('coordinator@example.invalid'),
   'waitlisted', tstzrange(now() - interval '60 days', now() - interval '60 days' + interval '1 hour'), now() - interval '61 days', false);
INSERT INTO lfh.booking_override (participant_id, rule, reason, approved_by_user_id)
VALUES ('00000000-0000-7000-8000-000000001352', 'age', 'clinic_decision', test.uid('coordinator@example.invalid'));
SET session_replication_role = origin;
:as_worker
SELECT test.lives($$SELECT lfh.run_retention()$$, 'finding 4: retention runs although a past waitlisted seat has an override row');
:as_super
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000001352'), 1::bigint,
               'finding 4: the seat with a history row is kept');
SELECT test.is((SELECT count(*) FROM lfh.appointment_participant WHERE id = '00000000-0000-7000-8000-000000001353'), 0::bigint,
               'finding 4: the past waitlisted seat without dependents is purged (placeholder 30 days)');
