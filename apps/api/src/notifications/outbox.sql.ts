// Every SQL statement the outbox worker sends on the lfh_worker login (SKILL.md §4.7, §8.5; DM 3.7).
// Parameterized only (§15.2). The worker reads the outbox and the account columns it is granted (email, role,
// status; DM 4.6). It never reads auth_code, a password hash, a child or a Zoom link (§4.10).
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
 * `created_at`, which is the time the transaction began. Never for the two notices (`change_email_notice`,
 * `recovery_codes_notice`; ADR 0045): they carry no code, and each one tells of its own change.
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
            (n.created_at + make_interval(mins => CASE WHEN n.kind IN ('change_email_notice', 'recovery_codes_notice') THEN $4::int ELSE $3::int END)
               <= now()) AS expired,
            (n.kind NOT IN ('change_email_notice', 'recovery_codes_notice') AND EXISTS (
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
         (n.created_at + make_interval(mins => CASE WHEN n.kind IN ('change_email_notice', 'recovery_codes_notice') THEN $3::int ELSE $2::int END)
            <= now()) AS expired,
         (n.kind NOT IN ('change_email_notice', 'recovery_codes_notice') AND EXISTS (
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

/** §8.7 "oldest unsent row": how many rows of our kinds wait, and how old the oldest is. */
export const UNSENT = `
  SELECT count(*)::int AS unsent,
         coalesce(extract(epoch FROM now() - min(n.created_at)), 0)::int AS oldest_seconds
  FROM lfh.notification n
  WHERE n.channel = 'email'
    AND n.kind = ANY($1::lfh.notification_kind[])
    AND n.status IN ('pending', 'sending')`;
