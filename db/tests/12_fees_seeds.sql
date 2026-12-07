-- Fees (ADR 0013, SKILL.md §14.5; DM 1.3a) and the seed data itself (SKILL.md §1.3, §12.12: synthetic only).
\ir _actors.psql
\ir _paid_dyad.psql

-- Seeds: synthetic only, no fee amounts.
:as_super
SELECT test.is((SELECT count(*) FROM lfh.app_user WHERE email NOT LIKE '%@example.invalid'), 0::bigint, 'seeds: every account email is @example.invalid');
SELECT test.is((SELECT count(*) FROM lfh.guardian WHERE contact_email IS NOT NULL AND contact_email NOT LIKE '%@example.invalid'), 0::bigint, 'seeds: every guardian email is @example.invalid');
SELECT test.is((SELECT count(*) FROM lfh.guardian WHERE mobile_phone IS NOT NULL AND mobile_phone !~ '^\+1555010\d{4}$'), 0::bigint,
               'seeds: every phone number is in the fictional +1 555-0100 range');
SELECT test.is((SELECT count(*) FROM lfh.meeting_link WHERE url NOT LIKE 'https://example.invalid/%'), 0::bigint, 'seeds: every meeting link is on example.invalid');
SELECT test.is((SELECT count(*) FROM lfh.fee WHERE amount_php IS NOT NULL), 0::bigint, 'seeds: no fee amount (WAITING §16.64; never invent fees)');
SELECT test.is((SELECT count(*) FROM lfh.app_user WHERE password_hash IS NOT NULL AND password_hash NOT LIKE '$argon2id$test-only$%'), 0::bigint,
               'seeds: password hashes are placeholders that verify nothing');
SELECT test.is((SELECT count(*) FROM lfh.booking_type WHERE rules_approved_at IS NOT NULL), 0::bigint,
               'seeds: no booking rule is marked approved (suggested values only, NEEDS SLP / CLINIC APPROVAL)');

-- No amount, no answer.
:as_parent_a
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_a')::uuid), NULL::numeric, 'WAITING §16.64: no amount set -> seat_amount_due() is NULL');

-- A test-only amount (never a real fee): the payer and the office see it; nobody else.
:as_admin
SELECT test.is(test.affected($$UPDATE lfh.fee SET amount_php = 1.00, updated_by_user_id = test.uid('admin.1@example.invalid') WHERE booking_type_id = test.btid('social_dyad')$$),
               1::bigint, 'admin sets a test-only amount on the Dyad fee line');
:as_coordinator
SELECT test.is(test.affected($$UPDATE lfh.fee SET amount_php = 2.00, updated_by_user_id = test.uid('coordinator@example.invalid') WHERE booking_type_id = test.btid('social_dyad')$$),
               0::bigint, 'a coordinator changes a fee -> 0 rows (admin only; no update policy)');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_b')::uuid), 1.00::numeric, 'the office sees the amount due for a seat');
:as_parent_a
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_a')::uuid), 1.00::numeric, 'Parent A sees the amount due on the own paid seat');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_b')::uuid), NULL::numeric, 'Parent A asks about Parent B''s seat -> NULL');
SELECT test.is(lfh.seat_amount_due(test.seat(test.dyad(), 'A1')), NULL::numeric, 'a seat that needs no payment -> NULL');
SELECT test.is(test.rows($$SELECT 1 FROM lfh.fee$$), 0::bigint, 'ADR 0013: parents read no fee rows (fees are sent by email on request)');
:as_therapist_1
SELECT test.is(test.rows($$SELECT 1 FROM lfh.fee$$), 0::bigint, 'therapists read no fee rows');
SELECT test.is(lfh.seat_amount_due(current_setting('test.seat_a')::uuid), NULL::numeric, 'Therapist 1 asks the amount due -> NULL');
:as_app_none
SELECT test.is(test.rows($$SELECT 1 FROM lfh.fee$$), 0::bigint, 'no actor -> no rows (require_actor)');
:as_super
SELECT test.ok((SELECT bool_and(coalesce(new_row ->> 'amount_php', '[redacted]') = '[redacted]' AND coalesce(old_row ->> 'amount_php', '[redacted]') = '[redacted]')
                FROM audit.change_log WHERE table_name = 'fee'), 'SKILL.md §14.5: fee amounts are [redacted] in the change log');
SELECT test.ok((SELECT count(*) FROM audit.change_log WHERE table_name = 'fee' AND operation = 'UPDATE') = 1, 'the fee change itself is logged (who and when)');
