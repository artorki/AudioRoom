/**
 * Service Worker برای اجرای مستقل وب‌اپلیکیشن (PWA) روی مرورگر گوشی
 * فقط فایل‌های استاتیک پوسته (App Shell) کش می‌شوند؛
 * درخواست‌های Google Apps Script، PeerJS و سایر APIهای زنده هرگز کش نمی‌شوند.
 */

const CACHE_NAME = 'persian-audio-room-shell-v2';
const STATIC_ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './js/api.js',
  './js/audio.js',
  './js/app.js',
  './manifest.json',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(STATIC_ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;

  // هرگز درخواست‌های غیر GET (مثل POST به Google Apps Script) را کش نکن
  if (req.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // هرگز درخواست‌های Google Apps Script، PeerJS و دامنه‌های خارجی سیگنالینگ را کش نکن
  const host = url.hostname.toLowerCase();
  if (
    host.indexOf('script.google.com') !== -1 ||
    host.indexOf('script.googleusercontent.com') !== -1 ||
    host.indexOf('peerjs.com') !== -1 ||
    host.indexOf('unpkg.com') !== -1
  ) {
    return;
  }

  // فقط فایل‌های هم‌دامنه (Same-Origin) با استراتژی Network-First کش شوند تا آپدیت‌ها سریع اعمال شوند
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.endsWith('/js/config.js')) {
  return;
}

  event.respondWith(
    fetch(req)
      .then(function (networkRes) {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          const cloned = networkRes.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, cloned);
          });
        }
        return networkRes;
      })
      .catch(function () {
        return caches.match(req).then(function (cached) {
          return cached || caches.match('./index.html');
        });
      })
  );
});
