/* 沿途记账的离线外壳。账本数据在 localStorage，不会进入缓存。 */

const CACHE_NAME = 'yantu-ledger-shell-v12';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/favicon-32.png',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './src/styles.css',
  './src/main.js',
  './src/core/money.js',
  './src/core/dates.js',
  './src/core/avatar.js',
  './src/core/model.js',
  './src/core/csv.js',
  './src/core/backup.js',
  './src/core/storage.js',
  './src/core/together.js',
  './src/core/errors.js',
  './src/core/story.js',
  './src/core/sync-crypto.js',
  './src/core/sync.js',
  './src/core/sync-api.js',
  './src/core/sync-manager.js',
  './src/ui/router.js',
  './src/ui/icons.js',
  './src/ui/dom.js',
  './src/ui/feedback.js',
  './src/ui/components.js',
  './src/ui/app.js',
  './src/ui/payer-avatar.js',
  './src/ui/pages/home.js',
  './src/ui/pages/entry.js',
  './src/ui/pages/ledger.js',
  './src/ui/pages/stats.js',
  './src/ui/pages/trips.js',
  './src/ui/pages/together.js',
  './src/ui/pages/budget.js',
  './src/ui/pages/profile.js',
  './src/ui/pages/options.js',
  './src/ui/pages/timeline.js',
  './src/ui/pages/sync.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('yantu-ledger-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      // 页面入口始终以网络最新版本为准，同时把新版本留给离线时使用。
      cache.put('./index.html', response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    const cached = (await cache.match('./index.html')) || (await cache.match('./'));
    if (cached) return cached;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>沿途记账</title><p>现在处于离线状态，而且还没有可用的离线页面。连接网络后再打开一次即可。</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // 静态资源先用本地缓存保证离线秒开，同时在后台取一份新版本供下次使用。
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: true });
    const networkPromise = fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(networkPromise);
      return cached;
    }

    const fresh = await networkPromise;
    if (fresh) return fresh;
    if (request.destination === 'image') {
      return new Response('', { status: 503, statusText: 'offline' });
    }
    return new Response('现在处于离线状态，这部分内容还没有缓存。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  })());
});
