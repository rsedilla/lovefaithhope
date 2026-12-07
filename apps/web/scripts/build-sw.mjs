// Post-build step 2: compile sw/sw.ts with tsc and inject the precache list over out/
// (SKILL.md §9.3). Runs after postbuild-csp.mjs so the page revisions match the files Caddy
// serves. The worker has no imports, so no bundler is needed (TypeScript is already here).
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { injectManifest } from '@serwist/build';
import { assertNoPrivateUrls, cleanUrl, globPatterns, precachePagePaths } from './precache.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = `${root}/.sw-build`;
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
execFileSync(process.execPath, [tsc, '-p', `${root}/sw/tsconfig.json`], { stdio: 'inherit' });

let finalUrls = [];
const { count, size, warnings } = await injectManifest({
  swSrc: `${tmp}/sw.js`,
  swDest: `${root}/out/sw.js`,
  globDirectory: `${root}/out`,
  globPatterns: globPatterns(),
  globStrict: true,
  // Hashed build files never change under the same name: no extra revision needed.
  dontCacheBustURLsMatching: /^_next\/static\//,
  manifestTransforms: [
    (entries) => {
      const manifest = entries.map((e) => ({ ...e, url: cleanUrl(e.url) }));
      finalUrls = manifest.map((e) => e.url);
      return { manifest, warnings: [] };
    },
  ],
});

assertNoPrivateUrls(finalUrls);
const missing = precachePagePaths().filter((p) => !finalUrls.includes(p));
if (missing.length > 0) {
  throw new Error(`Public pages missing from the precache list: ${missing.join(', ')}`);
}
if (warnings.length > 0) {
  process.stderr.write(`Serwist warnings:\n${warnings.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`Service worker written: ${count} files precached (${Math.round(size / 1024)} KiB)\n`);
