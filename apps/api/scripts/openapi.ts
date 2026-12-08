// Writes openapi.json from the controllers and DTOs (SKILL.md §11.7). With --check it
// writes nothing and fails if the committed file is out of date (CI runs this).
// Uses a synthetic config: building the document starts no server and sends no mail.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { openApiDocument } from '../src/common/openapi.js';
import { loadConfig } from '../src/config/config.js';
import { MemoryMailer } from '../src/mail/memory-mailer.js';

const target = fileURLToPath(new URL('../../openapi.json', import.meta.url));

const config = loadConfig({
  APP_ENV: 'development',
  PUBLIC_ORIGIN: 'http://localhost:8080',
  MAIL_TRANSPORT: 'memory',
  MAIL_FROM: 'Love Faith Hope <no-reply@example.invalid>',
  CLINIC_INBOX: 'clinic@example.invalid',
});
const app = await createApp(config, new MemoryMailer());
const json = `${JSON.stringify(openApiDocument(app), null, 2)}\n`;
await app.close();

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {
    // Missing file counts as out of date.
  }
  if (current.replace(/\r\n/g, '\n') !== json) {
    process.stderr.write('apps/api/openapi.json is out of date: run `npm run openapi`.\n');
    process.exit(1);
  }
  process.stdout.write('apps/api/openapi.json is up to date.\n');
} else {
  writeFileSync(target, json);
  process.stdout.write('Wrote apps/api/openapi.json\n');
}
