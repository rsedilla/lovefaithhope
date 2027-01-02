// Configuration comes only from environment variables (SKILL.md §1.11, §2.17).
// Error messages name the variable, never its value, so a secret or a fee amount can't
// end up in a log (SKILL.md §10.8, §14.5).

export type AppEnv = 'production' | 'staging' | 'development' | 'test';
export type MailTransportKind = 'smtp' | 'memory';

export interface FeeRow {
  readonly label: string;
  readonly amount: string;
}

export interface SmtpSettings {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly pass: string;
}

export interface AppConfig {
  readonly appEnv: AppEnv;
  /**
   * LFH_ACCOUNTS (SKILL.md §3.1; ADR 0042 Decision 2): true only when the setting is exactly `on`. While false the
   * API serves the Launch 1 routes only (app.ts ACCOUNTS_OFF_CONTROLLERS).
   */
  readonly accountsOn: boolean;
  /**
   * LFH_OUTBOX_WORKER: false only when the setting is `off`. Then this API never sends the outbox's queued emails,
   * whatever MAIL_TRANSPORT says; its direct emails (the request form) still go out. For the preview copy, which
   * shares staging's database (SKILL.md §2.13, ADR 0073). Nothing to do with accountsOn (§3.1).
   */
  readonly outboxWorkerOn: boolean;
  readonly port: number;
  /** The one origin allowed to send state-changing requests (SKILL.md §3.12). */
  readonly publicOrigin: string;
  /** Proxy hops in front of the API (Caddy = 1). Used to read the client IP for rate limits. */
  readonly trustProxyHops: number;
  readonly mailTransport: MailTransportKind;
  readonly smtp: SmtpSettings | null;
  readonly mailFrom: string;
  readonly clinicInbox: string;
  /**
   * STAGING_MAIL_ALLOWLIST (SKILL.md §2.13; ADR 0043 Decision 2): the only addresses email may be handed to the
   * mail server for, lower-cased. Null when the setting is not set: then no list applies. Required on staging
   * with MAIL_TRANSPORT=smtp; refused on production, even empty.
   */
  readonly stagingMailAllowlist: readonly string[] | null;
  /**
   * The clinic's fee list for the request confirmation email (SKILL.md §14.5, ADR 0013).
   * Empty until the clinic owner approves the amounts (§16.64); then the email says the
   * clinic will reply with its fees.
   */
  readonly feeList: readonly FeeRow[];
  readonly db: DbSettings;
  readonly keys: AuthKeys;
  readonly sessions: SessionLifetimes;
}

/** One PostgreSQL server; each login has its own password and pool (SKILL.md §4.7-4.9). */
export interface DbSettings {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly appPassword: string;
  readonly authPassword: string;
  /**
   * The lfh_worker login, used only by the outbox worker (SKILL.md §4.7, §4.9; ADR 0038 Decision 1). Required
   * when the worker runs (MAIL_TRANSPORT is smtp and LFH_OUTBOX_WORKER is not off); may be null otherwise.
   */
  readonly workerPassword: string | null;
}

/**
 * Server-side keys (SKILL.md §3.6, §3.13, §3.19; ADR 0003 secrets list as amended by ADR 0014). Never in the
 * database, the repo or a log.
 */
export interface AuthKeys {
  /** HMAC-SHA-256 key for short-lived codes: email codes and invite codes. */
  readonly codeHmac: Buffer;
  /** HMAC-SHA-256 key for MFA recovery codes. */
  readonly recoveryHmac: Buffer;
  /** AES-256-GCM key that encrypts TOTP secrets before they reach the database. */
  readonly totpEnc: Buffer;
}

/** Session lifetimes in hours (SKILL.md §3.9: settings, defaults below; owner question §16.3). */
export interface SessionLifetimes {
  readonly parentIdleHours: number;
  readonly parentAbsoluteHours: number;
  readonly staffIdleHours: number;
  readonly staffAbsoluteHours: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const APP_ENVS: readonly AppEnv[] = ['production', 'staging', 'development', 'test'];
const TRANSPORTS: readonly MailTransportKind[] = ['smtp', 'memory'];
const MAX_FEE_ROWS = 20;
const MAX_FEE_LABEL = 120;
const MAX_FEE_AMOUNT = 60;
// A plain email address, or "Name <address>" for MAIL_FROM.
const ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const NAMED_ADDRESS = /^[^<>\r\n]{1,80}<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$/;

type Env = Readonly<Record<string, string | undefined>>;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new ConfigError(`${name} is required`);
  }
  return value;
}

function oneOf<T extends string>(env: Env, name: string, allowed: readonly T[]): T {
  const value = required(env, name);
  if (!(allowed as readonly string[]).includes(value)) {
    throw new ConfigError(`${name} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  if (!/^\d+$/.test(raw)) {
    throw new ConfigError(`${name} must be a whole number`);
  }
  const value = Number(raw);
  if (value < min || value > max) {
    throw new ConfigError(`${name} must be between ${min} and ${max}`);
  }
  return value;
}

function hasControlChars(value: string): boolean {
  return /\p{Cc}/u.test(value);
}

/** Parses FEE_LIST_JSON. Never includes the raw value or a parser message in errors. */
export function parseFeeList(raw: string | undefined): FeeRow[] {
  if (raw === undefined || raw.trim() === '') {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // The JSON.parse message can quote part of the input (a fee amount): drop it.
    throw new ConfigError('FEE_LIST_JSON is not valid JSON');
  }
  if (!Array.isArray(parsed)) {
    throw new ConfigError('FEE_LIST_JSON must be a JSON array of {"label","amount"} objects');
  }
  if (parsed.length > MAX_FEE_ROWS) {
    throw new ConfigError(`FEE_LIST_JSON may have at most ${MAX_FEE_ROWS} rows`);
  }
  return parsed.map((row: unknown, index: number): FeeRow => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      throw new ConfigError(`FEE_LIST_JSON row ${index + 1} must be an object`);
    }
    const keys = Object.keys(row);
    const { label, amount } = row as Record<string, unknown>;
    if (
      keys.length !== 2 ||
      typeof label !== 'string' ||
      typeof amount !== 'string' ||
      label.trim() === '' ||
      amount.trim() === '' ||
      label.length > MAX_FEE_LABEL ||
      amount.length > MAX_FEE_AMOUNT ||
      hasControlChars(label) ||
      hasControlChars(amount)
    ) {
      throw new ConfigError(
        `FEE_LIST_JSON row ${index + 1} must have exactly a non-empty "label" (max ${MAX_FEE_LABEL}) and "amount" (max ${MAX_FEE_AMOUNT})`,
      );
    }
    return Object.freeze({ label: label.trim(), amount: amount.trim() });
  });
}

/** A base64 key of at least 32 bytes. The message names the variable, never the value. */
function key(env: Env, name: string): Buffer {
  const raw = required(env, name);
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) {
    throw new ConfigError(`${name} must be base64 (for example: openssl rand -base64 32)`);
  }
  const bytes = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (bytes.length < 32) {
    throw new ConfigError(`${name} must hold at least 32 random bytes`);
  }
  return bytes;
}

function loadKeys(env: Env): AuthKeys {
  const keys = {
    codeHmac: key(env, 'CODE_HMAC_KEY'),
    recoveryHmac: key(env, 'RECOVERY_HMAC_KEY'),
    totpEnc: key(env, 'TOTP_ENC_KEY'),
  };
  const all = [keys.codeHmac, keys.recoveryHmac, keys.totpEnc];
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      if (all[i]!.equals(all[j]!)) {
        throw new ConfigError('CODE_HMAC_KEY, RECOVERY_HMAC_KEY and TOTP_ENC_KEY must all be different');
      }
    }
  }
  return Object.freeze(keys);
}

function loadSessions(env: Env): SessionLifetimes {
  const s = {
    parentIdleHours: integer(env, 'SESSION_PARENT_IDLE_HOURS', 30 * 24, 1, 365 * 24),
    parentAbsoluteHours: integer(env, 'SESSION_PARENT_ABSOLUTE_HOURS', 90 * 24, 1, 365 * 24),
    staffIdleHours: integer(env, 'SESSION_STAFF_IDLE_HOURS', 12, 1, 365 * 24),
    staffAbsoluteHours: integer(env, 'SESSION_STAFF_ABSOLUTE_HOURS', 7 * 24, 1, 365 * 24),
  };
  if (s.parentIdleHours > s.parentAbsoluteHours || s.staffIdleHours > s.staffAbsoluteHours) {
    throw new ConfigError('A session idle lifetime may not be longer than its absolute lifetime');
  }
  return Object.freeze(s);
}

function loadDb(env: Env, workerRuns: boolean): DbSettings {
  return Object.freeze({
    host: required(env, 'DB_HOST'),
    port: integer(env, 'DB_PORT', 5432, 1, 65535),
    database: required(env, 'DB_NAME'),
    appPassword: required(env, 'DB_APP_PASSWORD'),
    authPassword: required(env, 'DB_AUTH_PASSWORD'),
    workerPassword: workerRuns ? required(env, 'DB_WORKER_PASSWORD') : env.DB_WORKER_PASSWORD?.trim() || null,
  });
}

/** The staging recipient list may not grow into a mailing list: it names test inboxes only (§2.13). */
const MAX_ALLOWLIST = 10;
// One plain address, as the outbox worker accepts for a recipient: no display name, no separators.
const PLAIN_ADDRESS = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/;

/**
 * Parses STAGING_MAIL_ALLOWLIST: comma-separated plain addresses, trimmed and lower-cased; blank entries (a
 * trailing comma) are skipped. Null when unset or when it holds no address. A bad entry stops start-up rather than being dropped,
 * so a typo can't quietly leave a list that differs from what was meant. Messages give the entry's position,
 * never its value (§10.8).
 */
export function parseMailAllowlist(raw: string | undefined): readonly string[] | null {
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (entries.length === 0) {
    return null; // only commas and spaces: no address, so the same as not set
  }
  if (entries.length > MAX_ALLOWLIST) {
    throw new ConfigError(`STAGING_MAIL_ALLOWLIST may have at most ${MAX_ALLOWLIST} addresses`);
  }
  entries.forEach((entry, index) => {
    if (!PLAIN_ADDRESS.test(entry)) {
      throw new ConfigError(`STAGING_MAIL_ALLOWLIST entry ${index + 1} must be one plain email address`);
    }
  });
  return Object.freeze([...new Set(entries.map((entry) => entry.toLowerCase()))]);
}

function loadMailAllowlist(env: Env, appEnv: AppEnv, mailTransport: MailTransportKind): readonly string[] | null {
  if (appEnv === 'production') {
    // Production sends to real recipients; the list is for staging only (ADR 0043 Decision 2). Refused even
    // when empty, so a staging .env copied onto production is noticed.
    if (env.STAGING_MAIL_ALLOWLIST !== undefined) {
      throw new ConfigError('STAGING_MAIL_ALLOWLIST must not be set when APP_ENV is production');
    }
    return null;
  }
  const list = parseMailAllowlist(env.STAGING_MAIL_ALLOWLIST);
  // Fails closed (ADR 0043 Decision 2): staging hands nothing to a real mail server without a list.
  if (appEnv === 'staging' && mailTransport === 'smtp' && list === null) {
    throw new ConfigError('STAGING_MAIL_ALLOWLIST is required when APP_ENV is staging and MAIL_TRANSPORT is smtp');
  }
  return list;
}

/**
 * LFH_ACCOUNTS (SKILL.md §3.1): fails closed. Missing or empty is off, in every environment; anything but `on` or
 * `off` stops start-up, so a typo is noticed instead of guessed at.
 */
function loadAccountsOn(env: Env): boolean {
  const value = env.LFH_ACCOUNTS?.trim() || 'off';
  if (value !== 'on' && value !== 'off') {
    throw new ConfigError('LFH_ACCOUNTS must be one of: on, off');
  }
  return value === 'on';
}

/**
 * LFH_OUTBOX_WORKER (ADR 0073 Decision 4): missing or empty is on; anything but `on` or `off` stops start-up. Refused
 * as `off` on production: its queued emails would never go out.
 */
function loadOutboxWorkerOn(env: Env, appEnv: AppEnv): boolean {
  const value = env.LFH_OUTBOX_WORKER?.trim() || 'on';
  if (value !== 'on' && value !== 'off') {
    throw new ConfigError('LFH_OUTBOX_WORKER must be one of: on, off');
  }
  if (value === 'off' && appEnv === 'production') {
    throw new ConfigError('LFH_OUTBOX_WORKER must not be off when APP_ENV is production');
  }
  return value === 'on';
}

function origin(env: Env, name: string): string {
  const value = required(env, name);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${name} must be an origin such as https://example.org`);
  }
  if (url.origin !== value || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    throw new ConfigError(`${name} must be an origin with no path, such as https://example.org`);
  }
  return value;
}

export function loadConfig(env: Env): AppConfig {
  const appEnv = oneOf(env, 'APP_ENV', APP_ENVS);
  const mailTransport = oneOf(env, 'MAIL_TRANSPORT', TRANSPORTS);
  const publicOrigin = origin(env, 'PUBLIC_ORIGIN');
  const outboxWorkerOn = loadOutboxWorkerOn(env, appEnv);

  if (appEnv === 'production') {
    if (mailTransport !== 'smtp') {
      throw new ConfigError('MAIL_TRANSPORT must be smtp when APP_ENV is production');
    }
    if (!publicOrigin.startsWith('https://')) {
      throw new ConfigError('PUBLIC_ORIGIN must use https when APP_ENV is production');
    }
  }

  const mailFrom = required(env, 'MAIL_FROM');
  if (!ADDRESS.test(mailFrom) && !NAMED_ADDRESS.test(mailFrom)) {
    throw new ConfigError('MAIL_FROM must be an address or "Name <address>"');
  }
  const clinicInbox = required(env, 'CLINIC_INBOX');
  if (!ADDRESS.test(clinicInbox)) {
    throw new ConfigError('CLINIC_INBOX must be one email address');
  }

  const smtp: SmtpSettings | null =
    mailTransport === 'smtp'
      ? {
          host: required(env, 'SMTP_HOST'),
          port: integer(env, 'SMTP_PORT', 587, 1, 65535),
          user: required(env, 'SMTP_USER'),
          pass: required(env, 'SMTP_PASS'),
        }
      : null;

  return Object.freeze({
    appEnv,
    accountsOn: loadAccountsOn(env),
    outboxWorkerOn,
    port: integer(env, 'PORT', 3000, 1, 65535),
    publicOrigin,
    trustProxyHops: integer(env, 'TRUST_PROXY_HOPS', 1, 0, 5),
    mailTransport,
    smtp,
    mailFrom,
    clinicInbox,
    stagingMailAllowlist: loadMailAllowlist(env, appEnv, mailTransport),
    feeList: Object.freeze(parseFeeList(env.FEE_LIST_JSON)),
    db: loadDb(env, mailTransport === 'smtp' && outboxWorkerOn),
    keys: loadKeys(env),
    sessions: loadSessions(env),
  });
}

export const APP_CONFIG = Symbol('APP_CONFIG');
