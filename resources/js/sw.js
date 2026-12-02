// The offline service worker. See docs/runbooks/service-worker.md.
//
// SwController serves this as /sw.js, after two globals and sw-routing.js:
//   const BUILD = {version, files};   the files to pre-cache, from Vite's manifest
//   const ADMIN_PATH = null;   always null: the admin path is secret, and the routing is an allowlist
//   function route(url, method, adminPath, origin, staticFiles)
// It is a classic script, so it imports nothing.
//
// Lifecycle rules, so nobody is stranded on an old build:
// - It never claims open pages: an open page never changes code mid-session.
// - It skips waiting only when a page asks with {type: 'skip-waiting'}.

/* global BUILD, ADMIN_PATH, route */

const SHELL_CACHE = `lwtv-shell-${BUILD.version}`;
const DATA_CACHE = 'lwtv-data';
const FIRST_INSTALL_ROUTES = ['/api/shows', '/api/availability'];
const NAVIGATION_TIMEOUT_MS = 3000;
// Pre-cached files served from the cache. `/` is the shell page, served only to navigations.
const STATIC_FILES = BUILD.files.filter((f) => f !== '/');

self.addEventListener('install', (event) => {
    // No active worker means this is the first install on this device.
    const firstInstall = !self.registration.active;

    event.waitUntil(
        (async () => {
            // Skip the HTTP cache, so the shell page matches this build's files.
            // If any file fails, the install fails and the current worker stays.
            const shell = await caches.open(SHELL_CACHE);
            await shell.addAll(BUILD.files.map((url) => new Request(url, { cache: 'reload' })));

            // The page that installed us isn't controlled, so its own data
            // requests skipped us. Fetch them now so the app opens offline.
            if (firstInstall) {
                try {
                    const data = await caches.open(DATA_CACHE);
                    await Promise.all(
                        FIRST_INSTALL_ROUTES.map(async (path) => {
                            const response = await fetch(path, { cache: 'no-store' });
                            if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
                            await data.put(path, response);
                        }),
                    );
                } catch (error) {
                    console.warn('LezWatch.TV: could not save the show list for offline use yet.', error);
                }
            }
        })(),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const names = await caches.keys();
            await Promise.all(
                names
                    .filter((name) => name.startsWith('lwtv-shell-') && name !== SHELL_CACHE)
                    .map((name) => caches.delete(name)),
            );
        })(),
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const kind = route(request.url, request.method, ADMIN_PATH, self.location.origin, STATIC_FILES);

    if (kind === 'shell' && request.mode === 'navigate') {
        event.respondWith(shellPage(request));
    } else if (kind === 'data') {
        // waitUntil is called now, while the event is live, for the cache
        // write and the revalidation that finish after the answer is sent.
        const work = dataRoute(request);
        event.respondWith(work.then((w) => w.response));
        event.waitUntil(work.then((w) => w.background, () => {}));
    } else if (kind === 'static') {
        event.respondWith(staticFile(request));
    }
    // Anything else: no respondWith, so the browser goes to the network as usual.
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'skip-waiting') {
        self.skipWaiting();
    }
});

/**
 * Network first, with a 3-second timeout, then this build's cached shell.
 * Every shell route is the same page, so the cached `/` answers all of them.
 * The cache is never refreshed from here: the cached page must match the
 * cached build files, and only an install writes both.
 */
async function shellPage(request) {
    const network = fetch(request);
    network.catch(() => {}); // Handled below; don't report a late failure.

    let response = null;
    try {
        response = await Promise.race([
            network,
            new Promise((resolve) => setTimeout(() => resolve(null), NAVIGATION_TIMEOUT_MS)),
        ]);
    } catch {
        response = null;
    }
    if (response && response.status < 500) return response;

    const cached = await (await caches.open(SHELL_CACHE)).match('/');
    if (cached) return cached;

    // Nothing cached: a server error as it came, or keep waiting for the network.
    return response ?? network;
}

/** This build's cached copy first, then the network. Never writes to the cache. */
async function staticFile(request) {
    const cached = await (await caches.open(SHELL_CACHE)).match(new URL(request.url).pathname);
    return cached ?? fetch(request);
}

/**
 * Cached copy straight away, revalidated with its ETag; the network when
 * nothing is cached. Returns the answer, and the work left after it.
 */
async function dataRoute(request) {
    const path = new URL(request.url).pathname;
    const cache = await caches.open(DATA_CACHE);
    const cached = await cache.match(path);

    if (!cached) {
        const response = await fetch(request);
        const background = response.status === 200 ? cache.put(path, response.clone()) : Promise.resolve();
        return { response, background };
    }

    const headers = new Headers(cached.headers);
    headers.set('X-LWTV-Cache', 'hit');
    return {
        response: new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers }),
        background: revalidate(cache, path, cached),
    };
}

async function revalidate(cache, path, cached) {
    const etag = cached.headers.get('ETag');
    let response;
    try {
        response = await fetch(path, { cache: 'no-store', headers: etag ? { 'If-None-Match': etag } : {} });
    } catch {
        return; // Offline: keep the cached copy.
    }
    if (response.status !== 200) return; // 304, or a server error: keep the cached copy.

    await cache.put(path, response.clone());

    // Only announce a real change. Without this, a server that never sends
    // a 304 would make the home screen reload its data in a loop.
    if (response.headers.get('ETag') === etag) return;

    const pages = await self.clients.matchAll({ type: 'window' });
    for (const page of pages) {
        page.postMessage({ type: 'data-updated', route: path });
    }
}
