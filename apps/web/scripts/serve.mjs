// Local stand-in for Caddy (infra/caddy/Caddyfile), for development and Playwright tests only:
// serves out/ the way Caddy does (clean URLs, 404.html with status 404, the same headers) and
// sends /api/* to the API on the same origin (SKILL.md §2.6). Listens on 127.0.0.1 only.
//   PORT=8080 API_ORIGIN=http://127.0.0.1:3000 node scripts/serve.mjs
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECURITY_HEADERS, cacheControl } from './headers.mjs';

// LFH_OUT=out-production serves the production check build (scripts/build-production-check.mjs).
const OUT = fileURLToPath(new URL(`../${process.env.LFH_OUT === 'out-production' ? 'out-production' : 'out'}`, import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);
const API = new URL(process.env.API_ORIGIN ?? 'http://127.0.0.1:3000');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

async function isFile(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/** Caddy: try_files {path} {path}.html {path}/index.html, else 404.html. */
async function resolve(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '');
  if (clean.split(/[\\/]/).includes('..')) return null;
  const base = join(OUT, clean);
  for (const candidate of [base, `${base}.html`, join(base, 'index.html')]) {
    if (candidate.startsWith(OUT) && (await isFile(candidate))) return candidate;
  }
  return null;
}

// Test hook for the browser tests of sign-in (e2e/account.spec.ts): every browser here comes from 127.0.0.1, so
// the API's per-IP limit (SKILL.md §3.18) would be shared by all tests. With E2E_CLIENT_IP=1, a synthetic
// client address in X-Test-Client-Ip stands in for the socket address. Caddy has nothing like it.
const CLIENT_IP_HOOK = process.env.E2E_CLIENT_IP === '1';
const TEST_IP = /^198\.51\.100\.\d{1,3}$/;

function clientIp(req) {
  const fake = req.headers['x-test-client-ip'];
  if (CLIENT_IP_HOOK && typeof fake === 'string' && TEST_IP.test(fake)) return fake;
  return req.socket.remoteAddress ?? '';
}

function proxy(req, res) {
  const headers = { ...req.headers, host: API.host, 'x-forwarded-for': clientIp(req), 'x-forwarded-proto': 'http' };
  delete headers['x-test-client-ip'];
  const upstream = http.request(
    { hostname: API.hostname, port: API.port, method: req.method, path: req.url, headers },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => {
    res.writeHead(502, { 'content-type': 'application/problem+json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ type: 'about:blank', title: 'Bad Gateway', status: 502, code: 'api_unreachable' }));
  });
  req.pipe(upstream);
}

// Test hook for the service-worker update test (e2e/pwa.spec.ts, SKILL.md §9.12). Only on when
// Playwright starts this server with SW_TEST_HOOK=1, and only for a browser that carries the
// cookie: /sw.js then comes back as a "new release" in which /offline has another revision.
// Caddy has nothing like it; production is never affected.
const TEST_HOOK = process.env.SW_TEST_HOOK === '1';
const TEST_COOKIE = 'lfh-sw-test-rev=';
const OFFLINE_ENTRY = new RegExp('"revision":"[^"]*","url":"/offline"');

function testRevision(cookieHeader) {
  const part = (cookieHeader ?? '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(TEST_COOKIE));
  const value = part?.slice(TEST_COOKIE.length) ?? '';
  return /^[a-z0-9-]{1,40}$/.test(value) ? value : null;
}

async function sendTestWorker(req, res, rev) {
  const source = await readFile(join(OUT, 'sw.js'), 'utf8');
  if (!OFFLINE_ENTRY.test(source)) {
    res.writeHead(500);
    res.end();
    return;
  }
  res.setHeader('Content-Type', TYPES['.js']);
  res.setHeader('Cache-Control', cacheControl('/sw.js'));
  res.writeHead(200);
  res.end(req.method === 'HEAD' ? undefined : source.replace(OFFLINE_ENTRY, `"revision":"${rev}","url":"/offline"`));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    proxy(req, res);
    return;
  }
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    res.end();
    return;
  }
  if (TEST_HOOK && url.pathname === '/sw.js') {
    const rev = testRevision(req.headers.cookie);
    if (rev) {
      sendTestWorker(req, res, rev);
      return;
    }
  }
  const file = await resolve(url.pathname);
  const target = file ?? join(OUT, '404.html');
  res.setHeader('Content-Type', TYPES[extname(target)] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', cacheControl(url.pathname));
  res.writeHead(file ? 200 : 404);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(target).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`Serving out/ on http://localhost:${PORT} (API at ${API.origin})\n`);
});
