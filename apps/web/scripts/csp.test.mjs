// node --test: the per-page CSP step (csp.mjs).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { inlineScripts, pagePolicy, sha256, withCspMeta } from './csp.mjs';

const page = `<!DOCTYPE html><html><head><meta charSet="utf-8"/><script src="/a.js" async=""></script></head><body>
<script>self.__next_f.push([1,"x"])</script><script type="application/ld+json">{"@type":"MedicalClinic"}</script>
<script id="_R_">var a=1;</script></body></html>`;

describe('CSP meta', () => {
  it('finds only inline scripts the browser runs (not src, not JSON-LD)', () => {
    assert.deepEqual(inlineScripts(page), ['self.__next_f.push([1,"x"])', 'var a=1;']);
  });

  it('hashes with sha256 in base64, as CSP expects', () => {
    const expected = createHash('sha256').update('var a=1;').digest('base64');
    assert.equal(sha256('var a=1;'), `'sha256-${expected}'`);
  });

  it('puts the meta first in <head>, before any script, with one hash per inline script', () => {
    const out = withCspMeta(page);
    const metaAt = out.indexOf('http-equiv="Content-Security-Policy"');
    assert.ok(metaAt > 0 && metaAt < out.indexOf('<script'));
    assert.equal((out.match(/'sha256-/g) ?? []).length, 2);
  });

  it('allows no inline styles, no eval and no other origin', () => {
    const policy = pagePolicy([sha256('x')]);
    assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval|https?:|\*/);
    assert.match(policy, /object-src 'none'/);
    assert.match(policy, /style-src 'self'(;|$)/);
  });

  it('refuses to run twice on the same page', () => {
    assert.throws(() => withCspMeta(withCspMeta(page)), /twice/);
  });
});

describe('segment prefetch copies', async () => {
  const { dottedName } = await import('./segments.mjs');
  it('maps folder names to the dotted names the browser asks for', () => {
    assert.equal(dottedName('contact/__next.contact/__PAGE__.txt'), 'contact/__next.contact.__PAGE__.txt');
    assert.equal(dottedName('about/story/__next.about/story/__PAGE__.txt'), 'about/story/__next.about.story.__PAGE__.txt');
    assert.equal(dottedName('services/aac/__next.services/$d$slug/__PAGE__.txt'), 'services/aac/__next.services.$d$slug.__PAGE__.txt');
    assert.equal(dottedName('about\\story\\__next.about\\story\\__PAGE__.txt'), 'about/story/__next.about.story.__PAGE__.txt');
    assert.equal(dottedName('contact/__next._tree.txt'), null);
    assert.equal(dottedName('contact.html'), null);
  });
});
