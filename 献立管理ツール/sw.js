/* オフラインでも開けるようにするための仕組み（Service Worker）
   アプリを更新したら VERSION の数字を上げる */
const VERSION = 'kondate-v2.10.0';
const FILES = ['./', './index.html', './style.css?v=2.10.0', './data.js?v=2.10.0', './app.js?v=2.10.0', './ai.js?v=2.10.0', './extra.js?v=2.10.0', './drive.js?v=2.10.0', './manifest.json', './apple-touch-icon.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* ネットにつながるときは最新版を取りに行き、つながらないときは保存済みの版を使う */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
