// Every SQL statement the auth module sends on the lfh_auth login (SKILL.md §3.19, §4.7; DM 1.1).
// Parameterized only (§15.2). The signed-in user is found only through the current session hash ($1), never
// through a user ID from the request (DM 1.1 credential rule).
//
// The two gates (DM 1.1, H1): every statement keyed by `id_hash = $1` names the live gate and the second-factor
// gate `(u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)` in its own WHERE, except the five rows DM 1.1
// allows, each tagged below with `-- gate-exception: <row>`. test/auth-sql.test.ts fails on an untagged
// statement that lacks the gate (the CI check DM 1.1 asks for).

export const GATE_EXCEPTIONS = [
  'signin-replace', // sign-in: delete the browser's previous session, then insert the new one (M3)
  'request-lookup', // look up and extend the session on each request
  'second-factor', // pass the second factor at sign-in
  'enrol', // first TOTP enrolment, steps 1-3 (part 4 of the first staff sign-in)
  'signout-this-device', // sign out of this device
] as const;

// ---- locking and the cool-down (ADR 0015 Decision 2) -------------------------------------------------------
// Each attempt locks the account row first, then reads the cool-down in a later statement (new snapshot).
export const LOCK_TIMEOUT = "SET LOCAL lock_timeout = '2s'";

export const LOCK_USER_BY_EMAIL = `
  SELECT u.id, u.role, u.status, u.password_hash, u.email, u.display_name
  FROM lfh.app_user u
  WHERE u.email = $1
  FOR UPDATE OF u`;

export const COOLDOWN_UNTIL = 'SELECT lfh.auth_cooldown_until($1) AS until';

export const AUTH_EVENT = `
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id) VALUES ($1, $2, $3, $4)`;

// ---- sessions --------------------------------------------------------------------------------------------
export const SESSION_LOOKUP = `
  -- gate-exception: request-lookup
  SELECT s.user_id, s.mfa_verified_at, s.last_seen_at, u.role, u.email, u.display_name,
         EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = u.id) AS has_totp
  FROM lfh.user_session s
  JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active'`;

/** Extends the idle expiry, never past the absolute one; at most once a minute per session. */
export const SESSION_EXTEND = `
  -- gate-exception: request-lookup
  UPDATE lfh.user_session s
  SET last_seen_at = now(), idle_expires_at = least(now() + make_interval(hours => $2), s.absolute_expires_at)
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND s.last_seen_at < now() - interval '60 seconds'`;

export const SESSION_DELETE_PREVIOUS = `
  -- gate-exception: signin-replace
  DELETE FROM lfh.user_session WHERE id_hash = $1 RETURNING user_id`;

export const SESSION_INSERT = `
  -- gate-exception: signin-replace
  INSERT INTO lfh.user_session (id_hash, user_id, last_seen_at, idle_expires_at, absolute_expires_at)
  VALUES ($1, $2, now(), now() + make_interval(hours => $3), now() + make_interval(hours => $4))`;

export const SET_LAST_SIGNIN = 'UPDATE lfh.app_user SET last_signin_at = now() WHERE id = $1';

export const SIGN_OUT_THIS_DEVICE = `
  -- gate-exception: signout-this-device
  DELETE FROM lfh.user_session WHERE id_hash = $1 RETURNING user_id`;

export const SIGN_OUT_EVERYWHERE = `
  DELETE FROM lfh.user_session o
  USING lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)
    AND o.user_id = s.user_id
  RETURNING o.user_id`;

// ---- second factor at sign-in (DM 1.1) ---------------------------------------------------------------------
export const SECOND_FACTOR_LOCK = `
  -- gate-exception: second-factor
  SELECT u.id, s.mfa_verified_at, m.totp_secret_enc, m.last_used_step
  FROM lfh.user_session s
  JOIN lfh.app_user  u ON u.id = s.user_id
  JOIN lfh.staff_mfa m ON m.user_id = u.id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active' AND u.role <> 'parent'
  FOR UPDATE OF u`;

export const SPEND_TOTP_STEP = `
  UPDATE lfh.staff_mfa SET last_used_step = $2
  WHERE user_id = $1 AND (last_used_step IS NULL OR last_used_step < $2)
    AND lfh.auth_cooldown_until($1) IS NULL`;

export const FIND_RECOVERY_CODE = `
  SELECT c.id FROM lfh.mfa_recovery_code c
  WHERE c.user_id = $1 AND c.used_at IS NULL AND c.code_hash = $2`;

export const SPEND_RECOVERY_CODE = `
  UPDATE lfh.mfa_recovery_code SET used_at = now()
  WHERE id = $1 AND user_id = $2 AND used_at IS NULL
    AND lfh.auth_cooldown_until($2) IS NULL`;

export const VERIFY_SESSION = `
  -- gate-exception: second-factor
  UPDATE lfh.user_session s SET mfa_verified_at = now()
  FROM lfh.app_user u
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.id = s.user_id AND u.status = 'active' AND u.role <> 'parent'
    AND lfh.auth_cooldown_until(u.id) IS NULL`;

// ---- codes (verify, reset, first password, change email) ---------------------------------------------------
// One lock order for every auth_code writer: the app_user row first (DM 1.1, sixth re-run L1).
export const CODES_SENT_LAST_HOUR = `
  SELECT count(*)::int AS n FROM lfh.auth_code
  WHERE user_id = $1 AND created_at > now() - interval '1 hour'`;

export const CONSUME_LIVE_CODE = `
  UPDATE lfh.auth_code SET consumed_at = now()
  WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL`;

/**
 * $2 = the purpose. For `set_password` the database itself refuses the row unless the account is an unclaimed
 * staff account (policy auth_code_auth_insert, migration 0009; ADR 0035 Decision 2).
 */
export const INSERT_CODE = `
  INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
  VALUES ($1, $2, $3, now() + interval '15 minutes')
  RETURNING id`;

/** The outbox row in the same transaction (SKILL.md §8.2): payload holds only what can't be read back (§8.8). */
export const QUEUE_CODE_EMAIL = `
  INSERT INTO lfh.notification (kind, channel, recipient_user_id, auth_code_id, payload, status)
  VALUES ($1, 'email', $2, $3, $4::jsonb, 'pending')`;

export const LOCK_LIVE_CODE = `
  SELECT c.id, c.code_hash, c.attempts, c.new_email
  FROM lfh.auth_code c
  WHERE c.user_id = $1 AND c.purpose = $2
    AND c.consumed_at IS NULL AND c.expires_at > now() AND c.attempts < 5
  FOR UPDATE OF c`;

export const COUNT_CODE_ATTEMPT = 'UPDATE lfh.auth_code SET attempts = attempts + 1 WHERE id = $1';

export const MARK_CODE_USED = 'UPDATE lfh.auth_code SET consumed_at = now() WHERE id = $1';

// ---- sign-up and email verification -------------------------------------------------------------------------
/**
 * Is this invite code live for this email (ADR 0027, ADR 0071, SKILL.md §3.20)? Yes or no only; it uses nothing up and
 * counts nothing. $1 = HMAC of the normalised code (CODE_HMAC_KEY), $2 = the lowercased email. Migration 0042.
 */
export const CHECK_INVITE = 'SELECT lfh.check_invite($1, $2) AS ok';

/** No password and no name yet (ADR 0072). display_name can't be empty, so $2 holds its place until the code comes. */
export const INSERT_PARENT = `
  INSERT INTO lfh.app_user (email, role, status, display_name)
  VALUES ($1, 'parent', 'pending_verification', $2)
  ON CONFLICT (email) DO NOTHING
  RETURNING id`;

/**
 * The end of sign-up: saves the password, the name, email_verified_at and status = 'active' together and uses the code
 * up (ADR 0072 Decisions 1, 2, 6). Only for a parent account that waits; the database refuses this login every other way
 * to make one active. $1 = the code row, $2 = the password's hash, $3 = the name. Migration 0042.
 */
export const FINISH_PARENT_SIGN_UP = 'SELECT lfh.finish_parent_sign_up($1, $2, $3) AS ok';

// ---- password reset (DM 1.1, staff with the TOTP step) -----------------------------------------------------
// The reset locks the account with LOCK_USER_BY_EMAIL (any status): an unclaimed staff account takes the
// set_password path below instead (ADR 0035); every other account must be active.
export const STAFF_TOTP = `
  SELECT m.totp_secret_enc, m.last_used_step FROM lfh.staff_mfa m WHERE m.user_id = $1`;

export const SET_PASSWORD_BY_RESET_CODE = `
  UPDATE lfh.app_user u SET password_hash = $2, password_changed_at = now()
  FROM lfh.auth_code c
  WHERE c.id = $1 AND c.user_id = u.id
    AND c.purpose = 'reset_password' AND c.consumed_at IS NULL AND c.expires_at > now() AND c.attempts < 5
    AND u.status = 'active'
    AND lfh.auth_cooldown_until(u.id) IS NULL`;

// ---- signed-in re-check and change of email (SKILL.md §3.17; DM 1.1 re-check rule) ---------------------------
export const RECHECK_LOCK = `
  SELECT u.id, u.email, u.password_hash
  FROM lfh.user_session s
  JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)
    AND u.status = 'active'
  FOR UPDATE OF u`;

export const EMAIL_IN_USE = 'SELECT 1 FROM lfh.app_user WHERE email = $1';

export const INSERT_CHANGE_EMAIL_CODE = `
  INSERT INTO lfh.auth_code (user_id, purpose, code_hash, new_email, expires_at)
  SELECT u.id, 'change_email', $2, $3, now() + interval '15 minutes'
  FROM lfh.user_session s
  JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)
    AND u.status = 'active'
    AND lfh.auth_cooldown_until(u.id) IS NULL
  RETURNING id`;

export const CONFIRM_EMAIL_CHANGE = `
  UPDATE lfh.app_user u SET email = c.new_email
  FROM lfh.user_session s, lfh.auth_code c
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL)
    AND u.id = s.user_id AND u.status = 'active'
    AND c.id = $2 AND c.user_id = u.id AND c.purpose = 'change_email'
    AND c.consumed_at IS NULL AND c.expires_at > now() AND c.attempts < 5`;

// ---- first password from a set_password code (ADR 0035; DM 1.1 "set_password", F8) --------------------------
/**
 * One statement sets the first password, email_verified_at (the code proves the address) and status = 'active'
 * together, so a staff account that is still pending_verification never has a password (DM 3.7, which the
 * outbox worker relies on). Only for an unclaimed staff account: pending, not a parent, no password yet.
 */
export const SET_FIRST_PASSWORD = `
  UPDATE lfh.app_user u
  SET password_hash = $2, password_changed_at = now(), email_verified_at = now(), status = 'active'
  FROM lfh.auth_code c
  WHERE c.id = $1 AND c.user_id = u.id
    AND c.purpose = 'set_password' AND c.consumed_at IS NULL AND c.expires_at > now() AND c.attempts < 5
    AND u.status = 'pending_verification' AND u.role <> 'parent' AND u.password_hash IS NULL
    AND lfh.auth_cooldown_until(u.id) IS NULL`;

// ---- first TOTP enrolment (DM 1.1 "TOTP enrolment"; ADR 0044 Decision 2) ------------------------------------
/** Step 1: lock the account row; `fresh` = the session was started less than 5 minutes ago (decided here). */
export const ENROL_LOCK = `
  -- gate-exception: enrol
  SELECT u.id, u.password_hash,
         s.created_at > now() - interval '5 minutes' AS fresh,
         EXISTS (SELECT 1 FROM lfh.staff_mfa m WHERE m.user_id = u.id) AS enrolled
  FROM lfh.user_session s JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active' AND u.role <> 'parent'
    AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
  FOR UPDATE OF u`;

/** Step 2. $2 = the secret sealed with TOTP_ENC_KEY; $3 = true only when the password was re-checked here. */
export const ENROL_INSERT = `
  -- gate-exception: enrol
  INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at)
  SELECT s.user_id, $2, now()
  FROM lfh.user_session s
  JOIN lfh.app_user u ON u.id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND u.status = 'active' AND u.role <> 'parent'
    AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
    AND lfh.auth_cooldown_until(u.id) IS NULL
    AND ($3 OR s.created_at > now() - interval '5 minutes')
  ON CONFLICT (user_id) DO NOTHING`;

/** Step 3, only after step 2 inserted exactly 1 row: the enrolling session is verified. */
export const ENROL_VERIFY = `
  -- gate-exception: enrol
  UPDATE lfh.user_session s SET mfa_verified_at = now()
  FROM lfh.staff_mfa m
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND m.user_id = s.user_id AND m.enrolled_at = now()`;

// ---- recovery codes (DM 1.1 "New recovery codes", "Count of unused recovery codes"; ADR 0045) ----------------
// Both gates, written as in every other session-keyed statement: `(u.role = 'parent' OR s.mfa_verified_at IS
// NOT NULL) AND u.role <> 'parent'` is DM 1.1's `s.mfa_verified_at IS NOT NULL` for staff.

/**
 * Step 2: delete the old set and, from the deleted rows, queue the notice and write the auth event (ADR 0045).
 * At first enrolment nothing is deleted, so nothing is queued. $2 = the request ID.
 */
export const DELETE_RECOVERY_CODES = `
  WITH old AS (
    DELETE FROM lfh.mfa_recovery_code c
    USING lfh.user_session s, lfh.app_user u, lfh.staff_mfa m
    WHERE s.id_hash = $1 AND c.user_id = s.user_id AND u.id = s.user_id AND m.user_id = s.user_id
      AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
      AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND u.role <> 'parent'
      AND u.status = 'active'
      AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
      AND lfh.auth_cooldown_until(u.id) IS NULL
    RETURNING c.user_id
  ), who AS (
    SELECT DISTINCT user_id FROM old
  ), notice AS (
    INSERT INTO lfh.notification (kind, channel, recipient_user_id, status)
    SELECT 'recovery_codes_notice'::lfh.notification_kind, 'email'::lfh.notification_channel,
           user_id, 'pending'::lfh.notification_status
    FROM who
    ON CONFLICT DO NOTHING
  )
  INSERT INTO audit.auth_event (user_id, kind, actor_user_id, request_id)
  SELECT user_id, 'recovery_codes_replaced'::audit.auth_event_kind, user_id, $2
  FROM who`;

/** Step 3: the new set. $2 = bytea[] of HMAC-SHA-256 hashes (RECOVERY_HMAC_KEY), never a code. */
export const INSERT_RECOVERY_CODES = `
  INSERT INTO lfh.mfa_recovery_code (user_id, code_hash)
  SELECT s.user_id, h
  FROM lfh.user_session s
  JOIN lfh.app_user  u ON u.id = s.user_id
  JOIN lfh.staff_mfa m ON m.user_id = s.user_id
  CROSS JOIN unnest($2::bytea[]) AS h
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND u.role <> 'parent'
    AND u.status = 'active'
    AND s.created_at > coalesce(u.mfa_reset_at, '-infinity')
    AND lfh.auth_cooldown_until(u.id) IS NULL`;

/** Numbers only: unused codes and the size of the set. No row when a gate fails (GROUP BY). */
export const COUNT_RECOVERY_CODES = `
  SELECT count(c.id) FILTER (WHERE c.used_at IS NULL)::int AS unused,
         count(c.id)::int AS set_size
  FROM lfh.user_session s
  JOIN lfh.app_user  u ON u.id = s.user_id
  JOIN lfh.staff_mfa m ON m.user_id = s.user_id
  LEFT JOIN lfh.mfa_recovery_code c ON c.user_id = s.user_id
  WHERE s.id_hash = $1
    AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
    AND (u.role = 'parent' OR s.mfa_verified_at IS NOT NULL) AND u.role <> 'parent'
    AND u.status = 'active'
  GROUP BY s.id_hash`;
