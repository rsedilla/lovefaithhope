// Service worker (SKILL.md §9, ADR 0006). A classic script with no imports: tsc compiles it
// (sw/tsconfig.json) and scripts/build-sw.mjs runs Serwist's injectManifest over out/, which
// puts the precache list in place of self.__SW_MANIFEST (§9.3). Served as /sw.js, scope /.
//
// - Deny-list first (§9.6): /api/ and other origins are never touched; non-GET requests too.
// - Allow-list (§9.4): the precache list made at build time (hashed build files, icons, the
//   public pages from content/public-pages.json and /offline), plus /images/
//   (stale-while-revalidate, at most 60 entries).
// - Any other page is fetched from the network only and never stored; when offline, /offline
//   is shown (§9.10). /portal, /staff, /account, /sign-in, /sign-up and /forgot-password are never cached:
//   nothing below stores them, and build-sw.mjs fails the build if one is precached (§9.7).
// - A new worker waits until the page asks it to take over (§9.12): no skipWaiting, no claim.

interface PrecacheEntry {
  url: string;
  revision: string | null;
}

// Merges into the lib type so self.__SW_MANIFEST (replaced at build time) is typed.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
interface WorkerGlobalScope {
  __SW_MANIFEST: (PrecacheEntry | string)[];
}

const sw = self as unknown as ServiceWorkerGlobalScope;

const PRECACHE = 'lfh-precache-v1';
const IMAGES = 'lfh-images';
const IMAGES_MAX = 60;
const OFFLINE_URL = '/offline';
// "?service=aac" on the request page is not personal data; the cached page serves it.
const IGNORED_PARAMS = [/^utm_/, /^fbclid$/, /^service$/];

// Page URL (path + search) -> cache key. A changed revision gives a new key, so a new
// worker fetches only what changed and the old worker keeps serving until it hands over.
const precacheKeys = new Map<string, string>();
for (const entry of self.__SW_MANIFEST) {
  const { url, revision } = typeof entry === 'string' ? { url: entry, revision: null } : entry;
  const abs = new URL(url, sw.location.href);
  const key = new URL(abs.href);
  if (revision) key.searchParams.set('__rev', revision);
  precacheKeys.set(abs.pathname + abs.search, key.href);
}

function plainCopy(response: Response): Promise<Response> {
  // A redirected response can't answer a navigation; store a plain copy instead.
  if (!response.redirected) return Promise.resolve(response);
  return response.blob().then(
    (body) => new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers }),
  );
}

async function precacheAll(): Promise<void> {
  const cache = await caches.open(PRECACHE);
  await Promise.all(
    [...precacheKeys].map(async ([path, key]) => {
      if (await cache.match(key)) return;
      const response = await fetch(new Request(path, { cache: 'reload', credentials: 'same-origin' }));
      if (!response.ok) throw new Error(`Precache failed: ${path} (${response.status})`);
      await cache.put(key, await plainCopy(response));
    }),
  );
}

async function cleanUp(): Promise<void> {
  const wanted = new Set(precacheKeys.values());
  const cache = await caches.open(PRECACHE);
  for (const request of await cache.keys()) {
    if (!wanted.has(request.url)) await cache.delete(request);
  }
  for (const name of await caches.keys()) {
    if (name !== PRECACHE && name !== IMAGES) await caches.delete(name);
  }
}

function precacheKeyFor(url: URL): string | undefined {
  const clean = new URL(url.href);
  clean.hash = '';
  for (const name of [...clean.searchParams.keys()]) {
    if (IGNORED_PARAMS.some((re) => re.test(name))) clean.searchParams.delete(name);
  }
  return precacheKeys.get(clean.pathname + clean.search);
}

async function fromPrecache(key: string, request: Request): Promise<Response> {
  const cached = await caches.match(key, { cacheName: PRECACHE });
  return cached ?? fetch(request);
}

async function trimImages(cache: Cache): Promise<void> {
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - IMAGES_MAX))) await cache.delete(old);
}

async function staleWhileRevalidate(event: FetchEvent): Promise<Response> {
  const cache = await caches.open(IMAGES);
  const cached = await cache.match(event.request);
  const update = fetch(event.request).then(async (response) => {
    if (response.ok && response.type === 'basic') {
      await cache.delete(event.request);
      await cache.put(event.request, response.clone());
      await trimImages(cache);
    }
    return response;
  });
  if (cached) {
    event.waitUntil(update.catch(() => undefined));
    return cached;
  }
  return update;
}

async function networkOrOffline(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const key = precacheKeys.get(OFFLINE_URL);
    const offline = key ? await caches.match(key, { cacheName: PRECACHE }) : undefined;
    if (offline) return offline;
    throw error;
  }
}

sw.addEventListener('install', (event) => {
  event.waitUntil(precacheAll());
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(cleanUp());
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const key = precacheKeyFor(url);
  if (key) {
    event.respondWith(fromPrecache(key, request));
    return;
  }
  if (url.pathname.startsWith('/images/')) {
    event.respondWith(staleWhileRevalidate(event));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkOrOffline(request));
  }
  // Anything else goes to the network as if there were no worker.
});

// The page's "Refresh" button asks the waiting worker to take over (§9.12).
sw.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});
