import { defineConfig } from '@playwright/test';

// Browser tests for the site (SKILL.md §13.1, §15.10, §15.12). They run against the exported site in
// out/ and out-production/ (run `npm run build:all` first), served by scripts/serve.mjs the way Caddy serves it, with the real API
// behind /api on the same origin, using the memory mailer: no email leaves the machine. The API runs on a
// throwaway database built for the run (scripts/e2e-api.mjs); all data is synthetic (§1.3).
const WEB = 'http://localhost:8080';
const API_PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: { baseURL: WEB, trace: 'off', serviceWorkers: 'allow' },
  projects: [
    { name: 'phone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { name: 'laptop', use: { browserName: 'chromium', viewport: { width: 1366, height: 900 } } },
  ],
  webServer: [
    {
      command: 'npm run build --prefix ../api && node scripts/e2e-api.mjs',
      url: `http://127.0.0.1:${API_PORT}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        APP_ENV: 'development',
        LFH_ACCOUNTS: 'on', // the API serves no account route without it (SKILL.md §3.1)
        PORT: String(API_PORT),
        PUBLIC_ORIGIN: WEB,
        TRUST_PROXY_HOPS: '1',
        MAIL_TRANSPORT: 'memory',
        MAIL_FROM: 'Love Faith Hope <no-reply@example.invalid>',
        CLINIC_INBOX: 'clinic@example.invalid',
      },
    },
    {
      command: 'node scripts/serve.mjs',
      url: WEB,
      reuseExistingServer: false,
      // SW_TEST_HOOK: lets e2e/pwa.spec.ts serve a "new release" of /sw.js (see serve.mjs).
      // E2E_CLIENT_IP: a synthetic client address per test, so the per-IP sign-in limit isn't shared (serve.mjs).
      env: { PORT: '8080', API_ORIGIN: `http://127.0.0.1:${API_PORT}`, SW_TEST_HOOK: '1', E2E_CLIENT_IP: '1' },
    },
    {
      // The production check build (npm run build:all): e2e/option-b.spec.ts proves it has no sample content and no
      // account pages, and that the approval flags still show (ADR 0029 Decision 3).
      command: 'node scripts/serve.mjs',
      url: 'http://localhost:8081',
      reuseExistingServer: false,
      env: { PORT: '8081', LFH_OUT: 'out-production', API_ORIGIN: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
