// Every SQL statement the outbox worker sends on the lfh_worker login (SKILL.md §4.7, §8.5; DM 3.7).
// Parameterized only (§15.2). The worker reads the outbox and the columns it is granted (DM 4.6): the account's
// email, role and status; the guardian's name and contact email; the appointment, seat, booking type and clinic
// setting columns a booking email needs. It never reads auth_code, a password hash, a child, a payment or the
// lfh.meeting_link table (§4.10, §5.29); a Zoom link only through lfh.meeting_link_for_notification() (§7.10).
//
// All times are the database's clock (now()), so the API host's clock never decides whether a code has run out.

/**
 * Claims due rows in one statement (DM 3.7, §8.5). $1 = the kinds this build sends (ADR 0038 Decision 2),
 * $2 = batch size, $3 = minutes a code can be used, $4 = minutes a notice (either kind) is retried.
 *   - a `pending` row that is due;
 *   - a `sending` row whose lock is older than 10 minutes (a worker that stopped half-way; DM 1.9).
 * SKIP LOCKED: two workers never claim the same row. The statement commits on its own; sending happens after.
 * `expired` says whether the row's time ran out before this claim (ADR 0038 Decision 4).
 * `superseded` says whether a newer row of the same kind exists for the same recipient: asking for a new code
 * makes the earlier code of that purpose unusable (auth module, DM 1.1), so the earlier email must not go
 * (§8.24). "Newer" is by `id` (uuidv7, made when the row is inserted, after the account row is locked), not by
 * `created_at`, which is the time the transaction began. Never for the three notices (`change_email_notice`,
 * `recovery_codes_notice`, ADR 0045; `details_changed_notice`, ADR 0055): they carry no code, and each one tells of
 * its own change.
 */
export const CLAIM_DUE = `
  WITH due AS (
    SELECT n.id
    FROM lfh.notification n
    WHERE n.channel = 'email'
      AND n.kind = ANY($1::lfh.notification_kind[])
      AND ((n.status = 'pending' AND n.next_attempt_at <= now() AND n.not_before <= now())
        OR (n.status = 'sending' AND n.locked_at < now() - interval '10 minutes'))
    ORDER BY n.next_attempt_at, n.id
    LIMIT $2
    FOR UPDATE SKIP LOCKED
  )
  UPDATE lfh.notification n
  SET status = 'sending', locked_at = now(), attempts = n.attempts + 1
  FROM due
  WHERE n.id = due.id
  RETURNING n.id, n.kind::text AS kind, n.attempts, n.recipient_user_id, n.payload, n.created_at,
            (n.created_at + make_interval(mins => CASE WHEN n.kind IN ('change_email_notice', 'recovery_codes_notice', 'details_changed_notice') THEN $4::int ELSE $3::int END)
               <= now()) AS expired,
            (n.kind NOT IN ('change_email_notice', 'recovery_codes_notice', 'details_changed_notice') AND EXISTS (
               SELECT 1 FROM lfh.notification m
               WHERE m.recipient_user_id = n.recipient_user_id AND m.kind = n.kind AND m.channel = 'email'
                 AND m.id > n.id)) AS superseded`;

/**
 * Read just before each send, so a row that waited behind slow sends in its batch is judged as things are now:
 * the account (ADR 0038 Decision 3; only granted columns, DM 4.6), whether the row's time has run out since the
 * claim, and whether a newer row of its kind has arrived since. $1 = the outbox row, $2 = minutes a code can be
 * used, $3 = minutes a notice is retried.
 */
export const BEFORE_SEND = `
  SELECT u.email, u.role::text AS role, u.status::text AS status,
         (n.created_at + make_interval(mins => CASE WHEN n.kind IN ('change_email_notice', 'recovery_codes_notice', 'details_changed_notice') THEN $3::int ELSE $2::int END)
            <= now()) AS expired,
         (n.kind NOT IN ('change_email_notice', 'recovery_codes_notice', 'details_changed_notice') AND EXISTS (
            SELECT 1 FROM lfh.notification m
            WHERE m.recipient_user_id = n.recipient_user_id AND m.kind = n.kind AND m.channel = 'email'
              AND m.id > n.id)) AS superseded
  FROM lfh.notification n
  JOIN lfh.app_user u ON u.id = n.recipient_user_id
  WHERE n.id = $1`;

/**
 * Each closing statement names the claim it closes ($2 = attempts after the claim), so a row another worker
 * reclaimed in the meantime is left alone.
 */
export const MARK_SENT = `
  UPDATE lfh.notification
  SET status = 'sent', sent_at = now(), payload = NULL, locked_at = NULL, last_error_code = NULL
  WHERE id = $1 AND status = 'sending' AND attempts = $2`;

/**
 * Ends a row without another try: $3 = 'cancelled' or 'failed'. The payload is cleared (§8.8). $4 = 1 when
 * this claim sent nothing to the mail server, so `attempts` keeps counting real tries only. $5 = a short error
 * code, or NULL to keep the one from the last real try.
 */
export const MARK_ENDED = `
  UPDATE lfh.notification
  SET status = $3::lfh.notification_status, payload = NULL, locked_at = NULL,
      attempts = (attempts - $4::int)::smallint,
      last_error_code = coalesce($5, last_error_code)
  WHERE id = $1 AND status = 'sending' AND attempts = $2`;

/**
 * After a temporary error: back to `pending` with the next try $3 seconds from now (§8.6), but only if that try
 * still falls inside the row's time ($4 minutes from when it was queued; ADR 0038 Decision 4). Otherwise the
 * row is `failed` now and its payload cleared, so a plain code never waits for a try that cannot happen.
 */
export const RETRY_OR_FAIL = `
  UPDATE lfh.notification n
  SET status = (CASE WHEN now() + make_interval(secs => $3::int) < n.created_at + make_interval(mins => $4::int)
                     THEN 'pending' ELSE 'failed' END)::lfh.notification_status,
      payload = CASE WHEN now() + make_interval(secs => $3::int) < n.created_at + make_interval(mins => $4::int)
                     THEN n.payload ELSE NULL END,
      next_attempt_at = now() + make_interval(secs => $3::int),
      locked_at = NULL,
      last_error_code = $5
  WHERE n.id = $1 AND n.status = 'sending' AND n.attempts = $2
  RETURNING n.status::text AS status`;

/**
 * §8.7 "oldest unsent row": how many rows of our kinds are due and wait, and how long the oldest has been due. A
 * reminder queued weeks ahead is not due until its not_before, so it is not counted before then.
 */
export const UNSENT = `
  SELECT count(*)::int AS unsent,
         coalesce(extract(epoch FROM now() - min(CASE WHEN n.kind = 'reminder' THEN n.not_before ELSE n.created_at END)), 0)::int AS oldest_seconds
  FROM lfh.notification n
  WHERE n.channel = 'email'
    AND n.kind = ANY($1::lfh.notification_kind[])
    AND n.status IN ('pending', 'sending')
    AND n.not_before <= now()`;

// ---- booking emails (ADR 0046 step (a); SKILL.md §7.9, §7.10, §8.4, §8.6; DM 3.7) ------------------------------

/**
 * Claims due booking rows (the family notices of a single-client booking), and due child link rows. $1 = the kinds, $2 = batch size.
 * Same claim as CLAIM_DUE: due `pending` rows (a reminder is due at its not_before), or a `sending` row whose
 * lock is older than 10 minutes; SKIP LOCKED, so two workers never claim the same row (§8.5, §15.9). Whether
 * the row is still worth sending is read just before the send (BOOKING_BEFORE_SEND).
 */
export const CLAIM_DUE_BOOKING = `
  WITH due AS (
    SELECT n.id
    FROM lfh.notification n
    WHERE n.channel = 'email'
      AND n.kind = ANY($1::lfh.notification_kind[])
      AND ((n.status = 'pending' AND n.next_attempt_at <= now() AND n.not_before <= now())
        OR (n.status = 'sending' AND n.locked_at < now() - interval '10 minutes'))
    ORDER BY n.next_attempt_at, n.id
    LIMIT $2
    FOR UPDATE SKIP LOCKED
  )
  UPDATE lfh.notification n
  SET status = 'sending', locked_at = now(), attempts = n.attempts + 1
  FROM due
  WHERE n.id = due.id
  RETURNING n.id, n.kind::text AS kind, n.attempts`;

/**
 * Everything one booking email needs, read just before its send, as things are now (the worker never stores a
 * copy; §8.8). $1 = the outbox row, $2 = minutes a booking row is worked on from when it was due (§8.6).
 *   - `expired`: due longer ago than that (a temporary error that never cleared, or a server that switched from
 *     memory to smtp later): not sent late;
 *   - `superseded`: the appointment moved on to a newer revision (§8.4);
 *   - `started`: the session has begun;
 *   - `own_seat`: the row's family is the seat's family (§8.12);
 *   - the address: the account email of the guardian's login, else the guardian's contact email (DM 3.7).
 * Inner joins: a row whose appointment or seat is gone returns nothing (its row is gone too, ON DELETE CASCADE).
 */
export const BOOKING_BEFORE_SEND = `
  SELECT n.kind::text AS kind,
         n.payload IS NOT NULL AS has_payload,
         (n.recipient_guardian_id IS NOT NULL AND n.recipient_user_id IS NULL) AS family_row,
         (greatest(n.created_at, n.not_before) + make_interval(mins => $2::int) <= now()) AS expired,
         (n.appointment_revision IS DISTINCT FROM a.revision) AS superseded,
         (lower(a.slot) <= now()) AS started,
         (p.guardian_id = n.recipient_guardian_id) AS own_seat,
         a.id AS appointment_id, a.mode::text AS mode, a.status::text AS appointment_status,
         a.cancellation_reason::text AS cancellation_reason, lower(a.slot) AS starts_at, upper(a.slot) AS ends_at,
         p.status::text AS seat_status, p.payment_required,
         b.name AS service, (extract(epoch FROM b.cancel_window) / 60)::int AS notice_minutes,
         g.full_name, g.contact_email, g.user_id IS NOT NULL AS has_login,
         u.email AS account_email, u.role::text AS account_role, u.status::text AS account_status,
         s.email_includes_meeting_link AS link_setting,
         -- §8.25 (0040): the person's link to the client ended; nothing more goes to them about it.
         coalesce(lfh.notification_link_ended(n.id), false) AS link_ended,
         -- E67a (0025): the cancelled screening's request waits again. Only the columns the worker is granted; an
         -- AAC Screening has one seat (max_clients 1), so the appointment names the request.
         EXISTS (SELECT 1 FROM lfh.aac_screening_request q
                 WHERE q.previous_appointment_id = a.id AND q.status IN ('submitted', 'under_review')) AS aac_rebook
  FROM lfh.notification n
  JOIN lfh.appointment a ON a.id = n.appointment_id
  JOIN lfh.appointment_participant p ON p.id = n.participant_id AND p.appointment_id = n.appointment_id
  JOIN lfh.booking_type b ON b.id = a.booking_type_id
  LEFT JOIN lfh.guardian g ON g.id = n.recipient_guardian_id
  LEFT JOIN lfh.app_user u ON u.id = g.user_id
  CROSS JOIN lfh.clinic_setting s
  WHERE n.id = $1`;

/**
 * The Zoom link for this row, decided by the database (DM 4.7, migration 0014): a confirmation, reminder or
 * changed-time email of the family's own confirmed seat of an online, confirmed appointment at the row's revision,
 * while this worker holds the row, with the setting on. NULL otherwise. The value is used for this one email and
 * never written anywhere (§7.8, §7.10).
 */
export const MEETING_LINK = `SELECT lfh.meeting_link_for_notification($1) AS url`;

/**
 * After a temporary error on a booking row: back to `pending` with the next try $3 seconds from now (§8.6), if that
 * try still falls inside the row's time ($4 minutes from when it was due: a reminder is due at its not_before, not
 * when it was queued); otherwise `failed` now. Booking rows carry no payload; it is cleared anyway.
 */
export const BOOKING_RETRY_OR_FAIL = `
  UPDATE lfh.notification n
  SET status = (CASE WHEN now() + make_interval(secs => $3::int) < greatest(n.created_at, n.not_before) + make_interval(mins => $4::int)
                     THEN 'pending' ELSE 'failed' END)::lfh.notification_status,
      payload = NULL,
      next_attempt_at = now() + make_interval(secs => $3::int),
      locked_at = NULL,
      last_error_code = $5
  WHERE n.id = $1 AND n.status = 'sending' AND n.attempts = $2
  RETURNING n.status::text AS status`;

/**
 * What one child link email, or closed AAC request email (0025), needs, read just before its send (migration 0020; booking-emails spec §6.7, §6.8): the
 * parent's account, nothing about the child or the answer (the worker can't read either). $1 = the outbox row, $2 =
 * minutes a row is worked on. A link that ended before its email went out has its row cancelled by the database.
 */
export const LINK_BEFORE_SEND = `
  SELECT n.payload IS NOT NULL AS has_payload,
         (CASE n.kind WHEN 'screening_update' THEN n.screening_request_id IS NOT NULL ELSE n.link_id IS NOT NULL END
          AND n.recipient_guardian_id IS NOT NULL AND n.recipient_user_id IS NULL) AS link_row,
         (n.created_at + make_interval(mins => $2::int) <= now()) AS expired,
         g.full_name, u.email AS account_email, u.role::text AS account_role, u.status::text AS account_status,
         coalesce(lfh.notification_link_ended(n.id), false) AS link_ended          -- §8.25 (0040)
  FROM lfh.notification n
  LEFT JOIN lfh.guardian g ON g.id = n.recipient_guardian_id
  LEFT JOIN lfh.app_user u ON u.id = g.user_id
  WHERE n.id = $1`;

/** §8.7: reminders more than 30 minutes past their time and still not sent (the late-reminder alert reads it). */
export const LATE_REMINDERS = `
  SELECT count(*)::int AS late
  FROM lfh.notification n
  WHERE n.channel = 'email' AND n.kind = 'reminder' AND n.status IN ('pending', 'sending')
    AND n.not_before < now() - interval '30 minutes'`;
