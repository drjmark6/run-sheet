// Delivery Run Sheet - keeps the app itself on the phone so it opens with no signal.
// Data (deliveries, cash, photos) is NOT cached here; the app keeps that in its own storage
// and talks to the Google server directly. Only this site's own files are handled.
var CACHE = 'drs-app-2.5.3';
var FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (file) {
      return fetch(file + '?release=' + CACHE, { cache: 'reload' }).then(function (res) {
        if (!res.ok || res.redirected) throw new Error('App download failed');
        if (file !== 'index.html' && file !== './') return c.put(file, res);
        return res.clone().text().then(function (html) {
          if (html.indexOf("var APP_VERSION = '" + CACHE.slice(8) + "'") < 0) throw new Error('Incomplete app update');
          return c.put(file, res);
        });
      });
    }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('drs-app-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || req.url.indexOf(self.registration.scope) !== 0) return;
  var isPage = req.mode === 'navigate';
  var file = new URL(req.url).pathname.slice(new URL(self.registration.scope).pathname.length) || './';
  if (FILES.indexOf(file) < 0) return;
  var key = isPage ? 'index.html' : file;
  var cache = caches.open(CACHE);
  var cached = cache.then(function (c) { return c.match(key); });
  // WebKit can fail a cold start in airplane mode if navigation waits on a fetch.
  // Install the new shell with each worker version and use that copy immediately.
  var webkit = /AppleWebKit/.test(self.navigator.userAgent) && !/Chrome\/|Chromium\//.test(self.navigator.userAgent);
  if (!isPage || webkit) {
    e.respondWith(cached.then(function (hit) { return hit || fetch(req); }));
    return;
  }
  // Prefer the latest page, but do not strand a driver on a stalled connection.
  var controller = new AbortController();
  var fresh = fetch('index.html', { cache: 'no-cache', signal: controller.signal }).then(function (res) {
    if (!res.ok || res.redirected || !/^text\/html/i.test(res.headers.get('content-type') || '')) return null;
    return res.clone().text().then(function (html) {
      return html.indexOf('<title>Delivery Run Sheet</title>') >= 0 ? res : null;
    });
  }).catch(function () { return null; });
  e.waitUntil(fresh.then(function (res) {
    if (res) {
      var copy = res.clone();
      return cache.then(function (c) { return c.put(key, copy); });
    }
  }).catch(function () {}));
  e.respondWith(cached.then(function (hit) {
    var timer = hit && setTimeout(function () { controller.abort(); }, 1200);
    return fresh.then(function (res) {
      clearTimeout(timer);
      return res || hit || Response.error();
    });
  }));
});
