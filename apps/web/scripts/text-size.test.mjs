import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// SKILL.md §13.4: body text is at least 16 px; short labels and control text may be smaller, at ONE token size.
// So the stylesheet may hold exactly one size under 16 px, the --text-label token, and nothing else under 16 px.

const src = fileURLToPath(new URL('../src', import.meta.url));
const css = readFileSync(join(src, 'app', 'globals.css'), 'utf8');

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

describe('text sizes (SKILL.md §13.4)', () => {
  it('has one size token under 16 px: --text-label', () => {
    const tokens = [...css.matchAll(/(--text-[\w-]+):\s*([\d.]+)px/g)].map((m) => [m[1], Number(m[2])]);
    assert.deepEqual(tokens.filter(([, px]) => px < 16), [['--text-label', 14]]);
  });

  it('every font-size in globals.css is 16 px or more, a clamp() of such sizes, or the label token', () => {
    const bad = [];
    for (const m of css.matchAll(/font-size:\s*([^;}]+)/g)) {
      const value = m[1].trim();
      if (value === 'var(--text-label)') continue;
      const sizes = [...value.matchAll(/([\d.]+)px/g)].map((n) => Number(n[1]));
      const known = /^[\d.]+px$/.test(value) || /^clamp\(/.test(value);
      if (!known || sizes.length === 0 || sizes.some((px) => px < 16)) bad.push(value);
    }
    assert.deepEqual(bad, []);
    assert.doesNotMatch(css, /\bfont:(?!\s*inherit)/, 'use font-size, not the font shorthand');
  });

  it('no component sets its own small size (no text-[..] or text-xs/text-sm utility, no inline font size)', () => {
    const bad = [];
    for (const file of sourceFiles(src)) {
      if (file.endsWith('globals.css') || file.endsWith('.d.ts')) continue;
      const text = readFileSync(file, 'utf8');
      // SVG drawings set fontSize in drawing units on <text>; those are pictures with their own alt text.
      const code = text.replace(/<text\b[^>]*>/g, '');
      if (/\btext-\[\d|\btext-(?:xs|sm)\b|fontSize|font-size/.test(code)) bad.push(file.slice(src.length + 1));
    }
    assert.deepEqual(bad, []);
  });
});
