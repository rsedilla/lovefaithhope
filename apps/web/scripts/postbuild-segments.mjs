// Post-build step: copy segment prefetch files to the names the browser asks for (segments.mjs).
import { copyFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dottedName } from './segments.mjs';

const OUT = fileURLToPath(new URL('../out', import.meta.url));

async function walk(dir) {
  const files = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (p !== join(OUT, '_next')) files.push(...(await walk(p)));
    } else files.push(p);
  }
  return files;
}

let n = 0;
for (const file of await walk(OUT)) {
  const dotted = dottedName(relative(OUT, file));
  if (dotted) {
    await copyFile(file, join(OUT, ...dotted.split('/')));
    n += 1;
  }
}
process.stdout.write(`Segment prefetch files copied: ${n}\n`);
