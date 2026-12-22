// node --test: the service worker's precache list (SKILL.md §9.4–9.7).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { assertNoPrivateUrls, cleanUrl, globPatterns, isPrivate, pageFile, precachePagePaths } from './precache.mjs';

describe('precache list', () => {
  it('maps pages to export files and back', () => {
    assert.equal(pageFile('/'), 'index.html');
    assert.equal(pageFile('/about/story'), 'about/story.html');
    assert.equal(cleanUrl('index.html'), '/');
    assert.equal(cleanUrl('about/story.html'), '/about/story');
    assert.equal(cleanUrl('_next/static/chunks/a.js'), '/_next/static/chunks/a.js');
  });

  it('holds the public pages and /offline, and nothing private (§9.6)', () => {
    const paths = precachePagePaths();
    assert.ok(paths.includes('/offline'));
    assert.ok(paths.includes('/request'));
    assert.deepEqual(paths.filter(isPrivate), []);
  });

  it('holds no removed service page (one patient per session, §5.30, ADR 0019)', () => {
    const paths = precachePagePaths();
    assert.deepEqual(paths.filter((p) => /play-?group|dyad/i.test(p)), []);
    assert.deepEqual(
      paths.filter((p) => p.startsWith('/services/')).sort(),
      ['/services/aac', '/services/parent-coaching', '/services/speech-therapy'],
    );
  });

  it('fails when a private URL is in the list (§9.7)', () => {
    for (const bad of ['/api/v1/health', '/portal', '/portal/appointment', '/portal/children', '/portal/children/add.html', '/staff/child-links', '/portal/aac/request', '/portal/aac/withdraw.html', '/staff/aac', '/staff/aac/book', '/staff/clients', '/staff/clients/client.html', '/staff/clients/new', '/staff/clients/new.html', '/staff/history', '/portal/account', '/portal/account/phone.html', '/staff/clients/link', '/staff/clients/link/end.html', '/staff/today', '/account', '/sign-in', '/sign-in/code', '/sign-up.html', '/sign-up/confirm', '/forgot-password']) {
      assert.throws(() => assertNoPrivateUrls(['/', bad]), /Private URLs/, bad);
    }
    assert.doesNotThrow(() => assertNoPrivateUrls(['/', '/services', '/apiary-guide', '/staffing-news']));
  });

  it('only globs build files, icons, the manifest and listed pages', () => {
    for (const g of globPatterns()) {
      assert.match(g, /^(_next\/static\/|icons\/|manifest\.webmanifest$|[a-z0-9/-]+\.html$)/, g);
    }
  });

  it('the built worker (if present) precaches nothing private', { skip: !existsSync(new URL('../out/sw.js', import.meta.url)) }, () => {
    const sw = readFileSync(new URL('../out/sw.js', import.meta.url), 'utf8');
    const urls = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(urls.length > 20, 'manifest found in sw.js');
    assert.deepEqual(urls.filter(isPrivate), []);
    for (const p of precachePagePaths()) assert.ok(urls.includes(p), `missing ${p}`);
  });
});
