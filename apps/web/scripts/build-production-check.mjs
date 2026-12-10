// Builds the site as production would (NEXT_PUBLIC_LFH_SITE=production) into out-production/, for the e2e test
// that checks a production build has no sample content and no staging-only pages, and still shows the approval
// flags (ADR 0029 Decisions 3-4).
// Accounts stay off there (SKILL.md §3.1) unless LFH_PROD_ACCOUNTS=on is set for the run.
// Then `npm run build` makes the normal (staging) out/ again. Used by `npm run build:all`.
import { execSync } from 'node:child_process';
import { rm, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../out', import.meta.url));
const prod = fileURLToPath(new URL('../out-production', import.meta.url));

execSync('npm run build', { cwd: root, stdio: 'inherit', env: { ...process.env, NEXT_PUBLIC_LFH_SITE: 'production', NEXT_PUBLIC_LFH_ACCOUNTS: process.env.LFH_PROD_ACCOUNTS ?? '' } });
await rm(prod, { recursive: true, force: true });
await rename(out, prod);
process.stdout.write('Production check build in out-production/\n');
