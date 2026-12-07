// Response headers for the site. infra/caddy/Caddyfile sends the same set in staging and production;
// serve.mjs (local stand-in for Caddy) imports them, so local tests run under the same CSP.
// Keep the two in step. See csp.mjs for why script-src allows inline here.

export const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP_HEADER,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Cache-Control by path: hashed build files forever, sw.js and pages always revalidated. */
export function cacheControl(path) {
  if (path.startsWith('/_next/static/')) return 'public, max-age=31536000, immutable';
  if (path === '/sw.js') return 'no-cache';
  if (path.startsWith('/icons/') || path.startsWith('/images/')) return 'public, max-age=86400';
  return 'no-cache';
}
