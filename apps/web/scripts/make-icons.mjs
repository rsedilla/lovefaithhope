// Makes the PWA icons (SKILL.md §9.2) and the default share image from the logo PNG, using the
// Playwright browser already installed for tests (no new image library, §15.3).
//
// INTERIM (SKILL.md §16.33): the only logo file is public/images/logo.png (389 x 315 px), so
// the 512 px icons are upscaled and slightly soft. Re-run `npm run icons` when the clinic
// sends its SVG or high-resolution logo, then commit the new files in public/icons/.
// These icons are for staging only: production waits for the approved logo, an item in
// the production gate in infra/README.md (§16.33 is open).
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const logo = `data:image/png;base64,${readFileSync(`${root}/public/images/logo.png`).toString('base64')}`;

// The house mark inside the logo (same crop as .logo-mark in globals.css).
const MARK = { x: 125, y: 18, w: 180, h: 200 };
const LOGO = { w: 389, h: 315 };

/** A square icon: the house mark, `fill` = share of the square its height takes. */
function iconHtml(size, fill) {
  const s = (size * fill) / MARK.h;
  const boxW = MARK.w * s;
  const boxH = MARK.h * s;
  return `<body style="margin:0;background:#fff;width:${size}px;height:${size}px;overflow:hidden;position:relative">
<div style="position:absolute;left:${(size - boxW) / 2}px;top:${(size - boxH) / 2}px;width:${boxW}px;height:${boxH}px;overflow:hidden">
<img src="${logo}" style="position:absolute;max-width:none;left:${-MARK.x * s}px;top:${-MARK.y * s}px;width:${LOGO.w * s}px;height:${LOGO.h * s}px"></div></body>`;
}

function ogHtml() {
  const s = 1.6;
  return `<body style="margin:0;background:#fff;width:1200px;height:630px;display:grid;place-items:center">
<img src="${logo}" style="width:${LOGO.w * s}px;height:${LOGO.h * s}px"></body>`;
}

const jobs = [
  ['icons/icon-192.png', 192, iconHtml(192, 0.86)],
  ['icons/icon-512.png', 512, iconHtml(512, 0.86)],
  // Maskable: keep the mark inside the 80% safe circle.
  ['icons/icon-512-maskable.png', 512, iconHtml(512, 0.6)],
  ['icons/apple-touch-icon.png', 180, iconHtml(180, 0.8)],
];

await mkdir(`${root}/public/icons`, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [file, size, html] of jobs) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: `${root}/public/${file}`, clip: { x: 0, y: 0, width: size, height: size } });
  }
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(ogHtml(), { waitUntil: 'load' });
  await page.screenshot({ path: `${root}/public/images/og-default.png`, clip: { x: 0, y: 0, width: 1200, height: 630 } });
} finally {
  await browser.close();
}
process.stdout.write(`Wrote ${jobs.length} icons and images/og-default.png\n`);
