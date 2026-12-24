/* shift-calendar PWA – Service Worker（自托管依赖，完整离线） */

const VERSION = '20261225f'; // 修改 SW 时递增
const APP_CACHE = `app-${VERSION}`;

/* ======================
   核心壳（必须全部成功，否则安装失败）
====================== */
const CORE_SHELL = [
  '/',
  '/index.html',
  '/new.html',
  '/manifest.webmanifest',
  '/service-worker.js?v=20261225f',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon-180.png'
];

/* ======================
   附加预缓存（失败不阻断安装）
   注意：字体 URL 带 ?anssl 查询串，必须原样预缓存
====================== */
const EXTRA_PRECACHE = [
  '/a.html',
  '/b.html',
  '/vendor/bootstrap6/css/bootstrap.min.css',
  '/vendor/bootstrap6/js/bootstrap.bundle.min.js',
  '/vendor/bootstrap-icons2/font/bootstrap-icons.min.css',
  '/vendor/bootstrap-icons2/font/fonts/bootstrap-icons.woff2?e34853135f9e39acf64315236852cd5a',
  '/vendor/bootstrap-icons2/font/fonts/bootstrap-icons.woff?e34853135f9e39acf64315236852cd5a',
  '/vendor/bootstrap/css/bootstrap.min.css',
  '/vendor/bootstrap/js/bootstrap.bundle.min.js',
  '/vendor/bootstrap-icons/font/bootstrap-icons.min.css',
  '/vendor/bootstrap-icons/font/fonts/bootstrap-icons.woff2?anssl',
  '/vendor/bootstrap-icons/font/fonts/bootstrap-icons.woff?anssl',
  '/vendor/fullcalendar/index.global.min.js',
  '/vendor/lunar/lunar-1.7.8.min.js',
  '/vendor/lunar/lunar-1.7.7.js'
];

/* ======================
   install
====================== */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    // 核心壳：任何一个失败都让安装失败，避免装出半残缓存
    await cache.addAll(CORE_SHELL);
    // 附加资源：逐个缓存，失败只记录
    const results = await Promise.allSettled(
      EXTRA_PRECACHE.map(async (url) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url} -> ${res.status}`);
        await cache.put(url, res);
      })
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.warn('[sw] precache failed:', EXTRA_PRECACHE[i], r.reason);
      }
    });
  })());

  self.skipWaiting();
});

/* ======================
   activate
====================== */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.map((key) => {
        if (key !== APP_CACHE) {
          return caches.delete(key);
        }
        return null;
      })
    );
    await self.clients.claim();
  })());
});

/* ======================
   fetch
====================== */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  /* ---- 页面导航：网络优先，离线回退到已缓存页面 ---- */
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        // cache:'reload' 绕过浏览器 HTTP 缓存（源站 max-age=600 会导致重载拿到旧页）
        const fresh = await fetch(req, { cache: 'reload' });
        const cache = await caches.open(APP_CACHE);
        await cache.put(req, fresh.clone());
        return fresh;
      } catch {
        const cache = await caches.open(APP_CACHE);
        return (
          (await cache.match(req)) ||
          (await cache.match('/index.html')) ||
          new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
        );
      }
    })());
    return;
  }

  /* ---- 同源资源：缓存优先 ---- */
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(APP_CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;

      try {
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      } catch {
        return new Response('', { status: 503, statusText: 'Offline' });
      }
    })());
  }

  /* ---- 其他请求（理论上已无外部依赖）：直连网络 ---- */
});
