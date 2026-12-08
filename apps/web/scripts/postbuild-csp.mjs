// Post-build step 1: add the per-page CSP meta (see csp.mjs) to every exported HTML file.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withCspMeta } from './csp.mjs';

const OUT = fileURLToPath(new URL('../out/', import.meta.url));

async function htmlFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files.push(...(await htmlFiles(p)));
    else if (e.name.endsWith('.html')) files.push(p);
  }
  return files;
}

const files = await htmlFiles(OUT);
for (const file of files) {
  await writeFile(file, withCspMeta(await readFile(file, 'utf8')));
}
process.stdout.write(`CSP meta added to ${files.length} pages\n`);
