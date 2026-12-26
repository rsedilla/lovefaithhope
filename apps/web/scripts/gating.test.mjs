import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ACCOUNT_ROUTES, accountsOn, filesToRemove, isProductionBuild, pageIsBuilt } from './gating.mjs';
import { precachePagePaths } from './precache.mjs';
import { hasStories } from './gating.mjs';

describe('build gating (spec-option-b §3.1, PRD FR-06)', () => {
  it('removes the testimonials page when there are no stories', () => {
    assert.deepEqual(filesToRemove({ stories: false, production: false }), ['testimonials.html', 'testimonials.txt', 'testimonials']);
    assert.deepEqual(filesToRemove({ stories: true, production: false }), []);
  });
  it('a production build that has accounts keeps every account page; the staff Today preview is gone (ADR 0056)', () => {
    assert.deepEqual(filesToRemove({ stories: true, production: true, accounts: true }), []);
    for (const gone of ['app/staff/preview/page.tsx', 'content/sample-today.ts', 'components/staff/TodayView.tsx']) {
      assert.ok(!existsSync(new URL(`../src/${gone}`, import.meta.url)), gone);
    }
  });
  it('removes every account route when accounts are off (SKILL.md §3.1)', () => {
    const list = filesToRemove({ stories: true, production: true, accounts: false });
    for (const r of ACCOUNT_ROUTES) for (const f of [`${r}.html`, `${r}.txt`, r]) assert.ok(list.includes(f), f);
    assert.deepEqual(filesToRemove({ stories: true, production: false, accounts: true }), []);
  });
  it('My children and the child link requests go with the portal and staff routes (ADR 0042, §3.1)', () => {
    const list = filesToRemove({ stories: true, production: true, accounts: false });
    for (const page of ['portal/children', 'portal/children/add', 'portal/children/edit', 'portal/children/withdraw', 'staff/child-links', 'portal/aac/request', 'portal/aac/withdraw', 'staff/aac', 'staff/aac/request', 'staff/aac/book', 'staff/clients', 'staff/clients/client', 'staff/clients/new', 'staff/history', 'portal/account', 'portal/account/name', 'portal/account/phone', 'portal/account/email', 'staff/clients/link', 'staff/clients/link/relationship', 'staff/clients/link/end']) {
      assert.ok(existsSync(new URL(`../src/app/${page}/page.tsx`, import.meta.url)), page);
      assert.ok(list.includes(page.split('/')[0]), `${page}: its folder is deleted from a build without accounts`);
      // The written-out comparison lets the bundler drop the screen's code too (src/lib/site.ts).
      const source = readFileSync(new URL(`../src/app/${page}/page.tsx`, import.meta.url), 'utf8');
      assert.match(source, /process\.env\.NEXT_PUBLIC_LFH_SITE !== 'production'/, page);
      assert.match(source, /return ACCOUNTS \? <\w+ \/> : null;/, page);
    }
  });
  it('accounts: off by default in production, on by default in staging, NEXT_PUBLIC_LFH_ACCOUNTS decides', () => {
    assert.equal(accountsOn({ NEXT_PUBLIC_LFH_SITE: 'production' }), false);
    assert.equal(accountsOn({}), true);
    assert.equal(accountsOn({ NEXT_PUBLIC_LFH_SITE: 'production', NEXT_PUBLIC_LFH_ACCOUNTS: 'on' }), true);
    assert.equal(accountsOn({ NEXT_PUBLIC_LFH_ACCOUNTS: 'off' }), false);
    assert.equal(accountsOn({ NEXT_PUBLIC_LFH_SITE: 'production', NEXT_PUBLIC_LFH_ACCOUNTS: 'yes' }), false);
  });
  it('reads the production flag only from NEXT_PUBLIC_LFH_SITE=production', () => {
    assert.equal(isProductionBuild({ NEXT_PUBLIC_LFH_SITE: 'production' }), true);
    assert.equal(isProductionBuild({ NEXT_PUBLIC_LFH_SITE: 'staging' }), false);
    assert.equal(isProductionBuild({}), false);
  });
  it('a needsStories page is built only with stories', () => {
    assert.equal(pageIsBuilt({ path: '/testimonials', needsStories: true }, false), false);
    assert.equal(pageIsBuilt({ path: '/testimonials', needsStories: true }, true), true);
    assert.equal(pageIsBuilt({ path: '/fees' }, false), true);
  });
  it('the precache list follows the stories file', () => {
    assert.equal(precachePagePaths().includes('/testimonials'), hasStories());
  });
});
