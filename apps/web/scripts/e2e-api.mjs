// Starts the API for the browser tests (playwright.config.ts), on a throwaway database with synthetic data
// only (SKILL.md §1.3): db/tests/make-db.sh builds it (bootstrap, migrations, seeds), keys are made for this
// run, and the API runs with the memory mailer. The test-only settings (the owner password and the keys, so
// tests can set up synthetic staff accounts and read codes from the outbox) go to a git-ignored file that is
// replaced on every run. Never used outside tests.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const API_DIR = fileURLToPath(new URL('../../api/', import.meta.url));
const DB_ENV = fileURLToPath(new URL('../../api/dist-test/e2e-db.env', import.meta.url));
export const E2E_ENV = fileURLToPath(new URL('../../api/dist-test/e2e-test.env', import.meta.url));
const MAKE_DB = fileURLToPath(new URL('../../../db/tests/make-db.sh', import.meta.url));

mkdirSync(fileURLToPath(new URL('../../api/dist-test/', import.meta.url)), { recursive: true });
execFileSync('bash', [MAKE_DB, 'lfh_web_e2e', DB_ENV], { stdio: 'inherit' });

const db = Object.fromEntries(
  readFileSync(DB_ENV, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const keys = {
  CODE_HMAC_KEY: randomBytes(32).toString('base64'),
  RECOVERY_HMAC_KEY: randomBytes(32).toString('base64'),
  TOTP_ENC_KEY: randomBytes(32).toString('base64'),
};
const testOnly = { ...db, ...keys };
writeFileSync(E2E_ENV, `${Object.entries(testOnly).map(([k, v]) => `${k}=${v}`).join('\n')}\n`, { mode: 0o600 });

const apiEnv = {
  ...process.env,
  DB_HOST: db.DB_HOST,
  DB_PORT: db.DB_PORT,
  DB_NAME: db.DB_NAME,
  DB_APP_PASSWORD: db.DB_APP_PASSWORD,
  DB_AUTH_PASSWORD: db.DB_AUTH_PASSWORD,
  ...keys,
};
const child = spawn(process.execPath, ['dist/main.js'], { cwd: API_DIR, env: apiEnv, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
