// Content Security Policy for the static site.
//
// Next.js puts small inline <script> tags in every exported page. Instead of allowing all
// inline scripts, the post-build step (postbuild-csp.mjs) hashes the inline scripts of each
// page and writes a per-page <meta http-equiv="Content-Security-Policy"> with those hashes.
// Caddy also sends a CSP header (infra/caddy/Caddyfile) with the directives a meta tag can't carry
// (frame-ancestors). The browser applies both, so a script must pass both: Caddy's header
// allows 'self' + inline, and the meta narrows inline scripts to the hashed ones.
// No 'unsafe-inline' for styles: the site has no style attributes or inline <style> tags.

import { createHash } from 'node:crypto';

const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const EXECUTABLE_TYPE = /^(|text\/javascript|application\/javascript|module)$/i;

/** Inline scripts the browser would run: no src, and a JavaScript type (or none). */
export function inlineScripts(html) {
  const found = [];
  for (const m of html.matchAll(SCRIPT_TAG)) {
    const attrs = m[1] ?? '';
    if (/\ssrc\s*=/i.test(attrs)) continue;
    const type = /\stype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs)?.[1] ?? '';
    if (!EXECUTABLE_TYPE.test(type)) continue;
    found.push(m[2] ?? '');
  }
  return found;
}

export function sha256(text) {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

/** The per-page policy. Every source is our own origin; nothing from third parties. */
export function pagePolicy(hashes) {
  const unique = [...new Set(hashes)];
  return [
    "default-src 'self'",
    `script-src 'self' ${unique.join(' ')}`.trim(),
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

const META_MARK = 'http-equiv="Content-Security-Policy"';

/** Returns the page with the CSP meta as the first element in <head>, before any script. */
export function withCspMeta(html) {
  if (html.includes(META_MARK)) {
    throw new Error('Page already has a CSP meta tag (post-build step ran twice?)');
  }
  const head = /<head[^>]*>/i.exec(html);
  if (!head) {
    throw new Error('Page has no <head>');
  }
  const policy = pagePolicy(inlineScripts(html).map(sha256));
  const meta = `<meta ${META_MARK} content="${policy}"/>`;
  const at = head.index + head[0].length;
  return html.slice(0, at) + meta + html.slice(at);
}
