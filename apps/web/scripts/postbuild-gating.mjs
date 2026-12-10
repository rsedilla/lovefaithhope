// Post-build step: delete pages this build must not ship (gating.mjs). With zero parent stories the testimonials
// page and its link are absent (the address answers 404); a production build has no staging-only preview pages, and no account pages unless accounts are on (SKILL.md §3.1).
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountsOn, filesToRemove, hasStories, isProductionBuild } from './gating.mjs';

const OUT = fileURLToPath(new URL('../out', import.meta.url));
const list = filesToRemove({ stories: hasStories(), production: isProductionBuild(), accounts: accountsOn() });
for (const f of list) await rm(join(OUT, ...f.split('/')), { recursive: true, force: true });
process.stdout.write(`Gated files removed: ${list.length ? list.join(', ') : 'none'}\n`);
