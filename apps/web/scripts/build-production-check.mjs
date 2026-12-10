// Builds the site as production would (NEXT_PUBLIC_LFH_SITE=production) into out-production/, for the e2e test
// that checks a production build has no flags, no sample stories and no staging-only pages (spec-option-b §1).
// Then `npm run build` makes the normal (staging) out/ again. Used by `npm run build:all`.
import { execSync } from 'node:child_process';
import { rm, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../out', import.meta.url));
const prod = fileURLToPath(new URL('../out-production', import.meta.url));

execSync('npm run build', { cwd: root, stdio: 'inherit', env: { ...process.env, NEXT_PUBLIC_LFH_SITE: 'production' } });
await rm(prod, { recursive: true, force: true });
await rename(out, prod);
process.stdout.write('Production check build in out-production/\n');
