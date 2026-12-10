import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filesToRemove, isProductionBuild, pageIsBuilt } from './gating.mjs';
import { precachePagePaths } from './precache.mjs';
import { hasStories } from './gating.mjs';

describe('build gating (spec-option-b §3.1, PRD FR-06)', () => {
  it('removes the testimonials page when there are no stories', () => {
    assert.deepEqual(filesToRemove({ stories: false, production: false }), ['testimonials.html', 'testimonials.txt', 'testimonials']);
    assert.deepEqual(filesToRemove({ stories: true, production: false }), []);
  });
  it('removes staging-only pages from a production build', () => {
    const list = filesToRemove({ stories: true, production: true });
    assert.ok(list.includes('staff/preview.html'));
    assert.ok(!list.includes('testimonials.html'));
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
