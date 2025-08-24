// public/sw.js
const CACHE_VERSION = 'v1';
const APP_SHELL = `app-shell-${CACHE_VERSION}`;
const RUNTIME = `runtime-${CACHE_VERSION}`;

// Precache *only* the HTML shell. Vite’s assets are hashed, so we’ll cache them at runtime.
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(APP_SHELL).then(async (cache) => {
            try {
                // Warm the shell so navigations work offline
                const resp = await fetch('/index.html', { cache: 'no-cache' });
                await cache.put('/index.html', resp);
                console.log('[SW] precached index.html');
            } catch (e) {
                console.warn('[SW] failed to precache index.html', e);
            }
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    // Clean old caches when we bump CACHE_VERSION
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => ![APP_SHELL, RUNTIME].includes(k))
                    .map((k) => caches.delete(k))
            )
        )
    );
    self.clients.claim();
    console.log('[SW] activate');
});

self.addEventListener('fetch', (event) => {
    const { request } = event;

    // 1) Handle navigations: serve cached shell (index.html)
    if (request.mode === 'navigate') {
        event.respondWith(
            (async () => {
                const cache = await caches.open(APP_SHELL);
                const cached = await cache.match('/index.html');
                if (cached) return cached;

                // First-ever visit (no cache yet) — go to network and store
                try {
                    const resp = await fetch(request);
                    await cache.put('/index.html', resp.clone());
                    return resp;
                } catch {
                    // (Step 4 will add a custom offline page here)
                    return new Response('You are offline.', {
                        headers: { 'Content-Type': 'text/plain' },
                        status: 200,
                    });
                }
            })()
        );
        return;
    }

    // 2) Cache-first for static assets from Vite build (hashed files under /assets/)
    const url = new URL(request.url);
    const isSameOrigin = url.origin === self.location.origin;
    const isBuiltAsset = isSameOrigin && url.pathname.startsWith('/assets/');

    if (isBuiltAsset) {
        event.respondWith(
            (async () => {
                const cache = await caches.open(RUNTIME);
                const cached = await cache.match(request);
                if (cached) return cached;

                try {
                    const resp = await fetch(request);
                    // Only cache successful, safe GETs
                    if (resp.ok && request.method === 'GET') {
                        cache.put(request, resp.clone());
                    }
                    return resp;
                } catch (e) {
                    // If we’re offline and don’t have it cached, just fail through
                    return new Response('Offline asset missing from cache.', {
                        status: 503,
                        statusText: 'Service Unavailable',
                    });
                }
            })()
        );
    }
});
