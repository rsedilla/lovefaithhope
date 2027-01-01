import { type Page, type TestInfo, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Screenshots for the owner and QA go to qa/dev-screens/option-b (SKILL.md §15.12).
export const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/option-b', import.meta.url));

/** Collects console errors, page errors and CSP violations; call before page.goto. */
export function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  return problems;
}

/**
 * Full-page shots make the window as tall as the page first (as the design's screens did), so
 * the sticky phone bar sits at the end instead of over the middle of the page.
 */
export async function shot(page: Page, info: TestInfo, name: string, fullPage = true, dir = SHOTS): Promise<void> {
  const file = path.join(dir, `${name}-${info.project.name}.png`);
  const size = page.viewportSize();
  if (!fullPage || !size) {
    await page.screenshot({ path: file, animations: 'disabled' });
    return;
  }
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) });
  await page.screenshot({ path: file, animations: 'disabled' });
  await page.setViewportSize(size);
}

/**
 * WCAG 2.2 AA automated checks (SKILL.md §13.1). The header wordmark (.logo-word) is left out:
 * it is the clinic's logotype in its brand colours, which WCAG 1.4.3 exempts ("text that is
 * part of a logo or brand name"); it is aria-hidden and the link's label names the clinic.
 */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .exclude('.logo-word')
    .analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
  expect(summary, 'axe violations').toEqual([]);
}

/** Synthetic answers only (SKILL.md §1.3). */
export const SAMPLE = {
  name: 'Ana Halimbawa',
  phone: '0917 123 4567',
  email: 'ana.halimbawa@example.invalid',
} as const;

/** Tabs through the whole page, or from where focus is until it leaves `within` (an open menu); returns each focused item that a fixed or sticky bar hides completely (WCAG 2.4.11). */
export async function hiddenFocus(page: Page, within?: string): Promise<string[]> {
  const hidden: string[] = [];
  for (let i = 0; i < 150; i += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate((inside) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || (inside && !el.closest(inside))) return null;
      const r = el.getBoundingClientRect();
      const overlay = (n: Element | null) => {
        for (let e = n; e && e !== document.body; e = e.parentElement) {
          if (['fixed', 'sticky'].includes(getComputedStyle(e).position) && !e.contains(el)) return true;
        }
        return false;
      };
      // Look at points over the item: it is hidden when every one is off the screen or covered by a bar.
      let seen = false;
      for (const fx of [0.05, 0.5, 0.95]) {
        for (const fy of [0.1, 0.5, 0.9]) {
          const x = r.left + r.width * fx;
          const y = r.top + r.height * fy;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          if (!overlay(document.elementFromPoint(x, y))) seen = true;
        }
      }
      return { seen, name: `${el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.top)}-${Math.round(r.bottom)}` };
    }, within);
    if (at === null) {
      // Every page has at least the skip link, the logo, its own links and the footer's: fewer means Tab didn't work.
      expect(i, 'Tab stops on the page').toBeGreaterThanOrEqual(within ? 5 : 8);
      return hidden;
    }
    if (!at.seen) hidden.push(at.name);
  }
  throw new Error('more than 150 Tab stops');
}
