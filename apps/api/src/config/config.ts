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
   * The clinic's fee list for the request confirmation email (SKILL.md §14.5, ADR 0013).
   * Empty until the clinic owner approves the amounts (§16.64); then the email says the
   * clinic will reply with its fees.
   */
  readonly feeList: readonly FeeRow[];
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
    port: integer(env, 'PORT', 3000, 1, 65535),
    publicOrigin,
    trustProxyHops: integer(env, 'TRUST_PROXY_HOPS', 1, 0, 5),
    mailTransport,
    smtp,
    mailFrom,
    clinicInbox,
    feeList: Object.freeze(parseFeeList(env.FEE_LIST_JSON)),
  });
}

export const APP_CONFIG = Symbol('APP_CONFIG');
