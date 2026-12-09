-- Synthetic test cast (CLAUDE.md "API permission test suite"; DM §10 item 8; SKILL.md §1.3, §12.12).
-- Local and staging only, never production. Every person, address and number here is invented:
-- emails end in @example.invalid, phones use the +1 555 01xx fiction range, meeting links are example.invalid.
-- Booking rule values are the SUGGESTIONS of clinical/booking-rules.md (NEEDS SLP APPROVAL), so every type has
-- rules_approved_at NULL. Fee lines have labels only and amount_php NULL (SKILL.md §1.8; WAITING §16.64).
-- Password hashes and TOTP secrets are placeholders that no real password or secret can match.
-- Run as lfh_owner after the migrations. Staging: dbmate runs this folder with its own table
-- (`--migrations-table seed_migrations`, infra/db/lfh-db.sh), so each seed file runs once. Tests: db/tests/run.sh
-- runs it with  psql -v ON_ERROR_STOP=1 -1 -f db/seeds/0001_test_cast.sql
-- A seed file is plain SQL only (no psql backslash commands), because dbmate runs it too.

-- migrate:up

-- Accounts. Staff are active with an enrolled (placeholder) TOTP; parents are active.
INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
SELECT e, r::lfh.user_role, 'active', d, '$argon2id$test-only$not-a-real-hash', now(), now()
FROM (VALUES
  ('admin.1@example.invalid',     'admin',       'Admin One'),
  ('admin.2@example.invalid',     'admin',       'Admin Two'),
  ('coordinator@example.invalid', 'coordinator', 'Coordinator Test'),
  ('therapist.1@example.invalid', 'therapist',   'Therapist One'),
  ('therapist.2@example.invalid', 'therapist',   'Therapist Two'),
  ('parent.a@example.invalid',    'parent',      'Parent A'),
  ('parent.a2@example.invalid',   'parent',      'Parent A2'),
  ('parent.b@example.invalid',    'parent',      'Parent B'),
  ('parent.c@example.invalid',    'parent',      'Parent C')
) AS v(e, r, d);

INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
SELECT u.id, '\x746573742d6f6e6c79'::bytea, now()            -- the bytes of 'test-only', not a secret
FROM lfh.app_user u WHERE u.role <> 'parent';

INSERT INTO lfh.therapist (user_id, display_name)
SELECT u.id, u.display_name FROM lfh.app_user u WHERE u.role = 'therapist';

-- Booking types: the booking-rules.md suggestions (section 1A/1B), not approved.
WITH v(code, name, svc, min_m, max_m, online, f2f, mins, minc, maxc, is_class, distinct_fam, mode,
       first_by_coord, needs_elig, cutoff, pay, prog) AS (VALUES
  ('initial_assessment', 'Initial Assessment',              NULL,             0,    191,  true,  true, 60, 1, 1, false, false, 'parent_request',   false, false, NULL,       true,  NULL::smallint),
  ('parent_coaching',    'Parent Coaching Program',         'parent_coaching', 0,    71,  true,  true, 60, 1, 1, false, false, 'parent_self_book', false, true,  NULL,       false, 24),
  ('play_group',         'Play Group Class',                'play_group',     36,    71,  false, true, 60, 1, 6, true,  false, 'parent_request',   false, true,  '48 hours', false, 24),
  ('speech_therapy',     'Speech Therapy',                  'speech_therapy', 36,   155,  true,  true, 60, 1, 1, false, false, 'parent_self_book', false, true,  NULL,       false, 24),
  ('social_dyad',        'Socialization and Dyad Therapy',  'social_dyad',    84,   191,  true,  true, 60, 2, 2, false, true,  'coordinator_only', false, true,  NULL,       false, 24),
  ('aac_screening',      'AAC Screening',                   'aac',            NULL, NULL, true,  true, 60, 1, 1, false, false, 'coordinator_only', false, false, NULL,       false, NULL),
  ('aac_intervention',   'AAC Intervention',                'aac',            NULL, NULL, true,  true, 60, 1, 1, false, false, 'parent_self_book', true,  false, NULL,       false, 24)
)
INSERT INTO lfh.booking_type (code, name, public_service_code, min_age_months, max_age_months, online_allowed,
                              face_to_face_allowed, duration_online_min, duration_face_to_face_min, min_clients,
                              max_clients, is_class, distinct_families_required, booking_mode,
                              first_booking_by_coordinator, requires_eligibility, min_lead_time, max_advance,
                              cancel_window, class_cutoff_before, requires_payment, program_length,
                              rules_source_version)
SELECT code, name, svc, min_m, max_m, online, f2f, CASE WHEN online THEN mins END, CASE WHEN f2f THEN mins END,
       minc, maxc, is_class, distinct_fam, mode::lfh.booking_mode, first_by_coord, needs_elig,
       interval '24 hours', interval '28 days', interval '24 hours', cutoff::interval, pay, prog,
       'booking-rules.md draft (suggestions)'
FROM v;
UPDATE lfh.booking_type b SET prerequisite_type_id = p.id
FROM lfh.booking_type p
WHERE p.code = 'initial_assessment' AND b.code IN ('parent_coaching', 'play_group', 'speech_therapy', 'social_dyad');
UPDATE lfh.booking_type b SET prerequisite_type_id = p.id
FROM lfh.booking_type p WHERE p.code = 'aac_screening' AND b.code = 'aac_intervention';

INSERT INTO lfh.room (name) VALUES ('Room 1'), ('Room 2');

-- Both therapists deliver every type; Monday to Saturday 08:00-17:00 Manila, online and face-to-face.
INSERT INTO lfh.therapist_booking_type (therapist_id, booking_type_id)
SELECT t.id, b.id FROM lfh.therapist t CROSS JOIN lfh.booking_type b;
INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
SELECT t.id, d, time '08:00', time '17:00', date '2026-01-01'
FROM lfh.therapist t CROSS JOIN generate_series(1, 6) AS d;

INSERT INTO lfh.meeting_link (therapist_id, url, updated_by_user_id)
SELECT t.id, 'https://example.invalid/meet/' || CASE u.email WHEN 'therapist.1@example.invalid' THEN 't1' ELSE 't2' END,
       (SELECT id FROM lfh.app_user WHERE email = 'admin.1@example.invalid')
FROM lfh.therapist t JOIN lfh.app_user u ON u.id = t.user_id;

-- Consent wording: synthetic, marked approved only so online test bookings work. Not real wording.
INSERT INTO lfh.telepractice_consent_text (version, body, approved_by_user_id, approved_at)
VALUES ('test-v1', 'Synthetic consent wording for tests only. Not for real use.',
        (SELECT id FROM lfh.app_user WHERE email = 'admin.1@example.invalid'), now());
UPDATE lfh.clinic_setting SET current_consent_version = 'test-v1';

-- Fee list: labels only, no amounts (SKILL.md §1.8; WAITING §16.64).
INSERT INTO lfh.fee (label, booking_type_id, sort_order, updated_by_user_id)
SELECT b.name || ' (test label)', b.id, row_number() OVER (ORDER BY b.code),
       (SELECT id FROM lfh.app_user WHERE email = 'admin.1@example.invalid')
FROM lfh.booking_type b;

-- Families. Parent A and Parent A2 both guard child A1; Parent B guards B1; Parent C has only a pending link to
-- C1, a child Parent C added (case 4).
INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id)
SELECT u.id, u.display_name || ' (synthetic)', p, u.id
FROM lfh.app_user u
JOIN (VALUES ('parent.a@example.invalid', '+15550100001'), ('parent.a2@example.invalid', '+15550100002'),
             ('parent.b@example.invalid', '+15550100003'), ('parent.c@example.invalid', NULL)) AS v(e, p)
  ON v.e = u.email;

INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
SELECT g, f, ((now() AT TIME ZONE 'Asia/Manila')::date - interval '9 years 2 months')::date,
       (SELECT id FROM lfh.app_user WHERE email = c)
FROM (VALUES ('Child', 'A1', 'coordinator@example.invalid'), ('Child', 'B1', 'coordinator@example.invalid'),
             ('Child', 'C1', 'parent.c@example.invalid')) AS v(g, f, c);

INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id,
                                      confirmed_by_user_id, confirmed_at)
SELECT gd.id, cl.id, 'mother', v.st::lfh.link_status, rq.id,
       CASE WHEN v.st = 'confirmed' THEN co.id END, CASE WHEN v.st = 'confirmed' THEN now() END
FROM (VALUES ('parent.a@example.invalid',  'A1', 'confirmed', 'coordinator@example.invalid'),
             ('parent.a2@example.invalid', 'A1', 'confirmed', 'coordinator@example.invalid'),
             ('parent.b@example.invalid',  'B1', 'confirmed', 'coordinator@example.invalid'),
             ('parent.c@example.invalid',  'C1', 'pending',   'parent.c@example.invalid')) AS v(e, child, st, req)
JOIN lfh.app_user pu ON pu.email = v.e
JOIN lfh.guardian gd ON gd.user_id = pu.id
JOIN lfh.client cl   ON cl.family_name = v.child
JOIN lfh.app_user rq ON rq.email = v.req
CROSS JOIN (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid') co;

-- A1 and B1: Initial Assessment done (marked by staff, existing clients) and ready for the Dyad, both granted
-- by Therapist 1, so Therapist 1 sees them and Therapist 2 does not (case 5).
INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id)
SELECT c.id, b.id, 'marked_by_staff', (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')
FROM lfh.client c CROSS JOIN lfh.booking_type b
WHERE c.family_name IN ('A1', 'B1') AND b.code = 'initial_assessment';
INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
SELECT c.id, b.id, 'after_initial_assessment', (SELECT id FROM lfh.app_user WHERE email = 'therapist.1@example.invalid')
FROM lfh.client c CROSS JOIN lfh.booking_type b
WHERE c.family_name IN ('A1', 'B1') AND b.code IN ('social_dyad', 'speech_therapy');

-- Telepractice consent (current version) for both Dyad children and for speech therapy, given by each parent.
INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method,
                                      recorded_by_user_id)
SELECT c.id, b.id, g.id, 'test-v1', 'recorded_by_staff',
       (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')
FROM lfh.client c
JOIN lfh.app_user u ON u.email = CASE c.family_name WHEN 'A1' THEN 'parent.a@example.invalid'
                                                    ELSE 'parent.b@example.invalid' END
JOIN lfh.guardian g ON g.user_id = u.id
CROSS JOIN lfh.booking_type b
WHERE c.family_name IN ('A1', 'B1') AND b.code IN ('social_dyad', 'speech_therapy', 'initial_assessment');

-- The shared online Dyad with Therapist 1, two weeks ahead on a Monday at 10:00 Manila, both seats pending.
INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
SELECT b.id, t.id, 'online',
       tstzrange(s, s + interval '60 minutes'), (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')
FROM lfh.booking_type b
CROSS JOIN lfh.therapist t JOIN lfh.app_user tu ON tu.id = t.user_id AND tu.email = 'therapist.1@example.invalid'
CROSS JOIN LATERAL (SELECT ((date_trunc('week', now() AT TIME ZONE 'Asia/Manila') + interval '14 days 10 hours')
                            AT TIME ZONE 'Asia/Manila') AS s) x
WHERE b.code = 'social_dyad';

-- Two seats in one transaction: take both client keys first, in ascending order (DM 3.1 lock order).
SELECT lfh.lock_booking_clients(ARRAY(SELECT id FROM lfh.client WHERE family_name IN ('A1', 'B1')));
INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id,
                                         telepractice_consent_id)
SELECT a.id, c.id, g.id, (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'), tc.id
FROM lfh.appointment a
JOIN lfh.booking_type b ON b.id = a.booking_type_id AND b.code = 'social_dyad'
CROSS JOIN lfh.client c
JOIN lfh.telepractice_consent tc ON tc.client_id = c.id AND tc.booking_type_id = b.id
JOIN lfh.guardian g ON g.id = tc.guardian_id
WHERE c.family_name IN ('A1', 'B1')
ORDER BY c.family_name;

-- migrate:down
-- No undo: a staging database with a bad seed is recreated (ADR 0020 Decision 5). Comments only here,
-- because psql (db/tests/run.sh) runs this part of the file too.
