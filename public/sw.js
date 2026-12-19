/* SNAKE Admin PWA Service Worker */
const CACHE = 'snake-admin-v1';
const OFFLINE_URL = '/admin-offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, '/icons/admin-192.png']))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache admin APIs or authenticated HTML pages.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) {
    if (req.mode === 'navigate') {
      event.respondWith(
        fetch(req).catch(() => caches.match(OFFLINE_URL).then((r) => r || Response.error())),
      );
    }
    return;
  }
  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/img/')) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => undefined);
            }
            return res;
          }),
      ),
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'SNAKE Admin', body: event.data ? event.data.text() : 'لديك إشعار جديد' };
  }
  const title = payload.title || 'SNAKE Admin';
  const options = {
    body: payload.body || 'لديك إشعار جديد',
    icon: '/icons/admin-192.png',
    badge: '/icons/admin-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: payload.notificationId || 'snake-admin',
    renotify: true,
    vibrate: [120, 60, 120],
    data: {
      url: payload.url || '/admin/notifications',
      notificationId: payload.notificationId || null,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/admin/notifications';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => undefined);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    }),
  );
});
