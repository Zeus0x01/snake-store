/* SNAKE Admin PWA Service Worker */
const CACHE = 'snake-admin-v2';
const OFFLINE_URL = '/admin-offline.html';
const PRECACHE = [
  OFFLINE_URL,
  '/icons/admin-192.png',
  '/icons/admin-512.png',
  '/icons/admin-maskable-512.png',
];

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

/**
 * Resolve a notification click target to a safe same-origin admin path.
 * Exported on the global scope so automated tests can exercise the exact handler logic.
 */
function resolveNotificationUrl(raw) {
  const fallback = '/admin/notifications';
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 500) return fallback;
  const value = raw.trim();
  if (/[\u0000-\u001f\u007f]/.test(value) || value.startsWith('//') || value.includes('\\')) return fallback;
  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin) return fallback;
    if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
self.resolveNotificationUrl = resolveNotificationUrl;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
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
        fetch(req).catch(() =>
          caches.match(OFFLINE_URL).then((r) => r || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })),
        ),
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
  const sound = payload.data && payload.data.sound === false ? false : true;
  const targetUrl = resolveNotificationUrl(payload.url);
  const options = {
    body: payload.body || 'لديك إشعار جديد',
    icon: '/icons/admin-192.png',
    badge: '/icons/admin-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: payload.notificationId || payload.tag || 'snake-admin',
    renotify: Boolean(payload.notificationId),
    silent: !sound,
    vibrate: sound ? [120, 60, 120] : undefined,
    data: {
      url: targetUrl,
      notificationId: payload.notificationId || null,
      orderId: payload.data && payload.data.orderId ? String(payload.data.orderId) : null,
      eventType: payload.eventType || null,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = resolveNotificationUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin) continue;
          if (clientUrl.pathname !== '/admin' && !clientUrl.pathname.startsWith('/admin/')) continue;
          if ('navigate' in client) {
            const navigated = await client.navigate(targetUrl).catch(() => null);
            if (navigated && 'focus' in navigated) {
              await navigated.focus();
              return;
            }
          }
          if ('focus' in client) {
            await client.focus();
            return;
          }
        } catch {
          // try the next window client
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    })(),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keyRes = await fetch('/api/admin/push', { credentials: 'same-origin', cache: 'no-store' });
        const keyData = await keyRes.json().catch(() => ({}));
        if (!keyRes.ok || !keyData.ok || !keyData.publicKey) return;
        const newSub =
          event.newSubscription ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
          }));
        const saveRes = await fetch('/api/admin/push', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: newSub.toJSON() }),
        });
        if (saveRes.ok && event.oldSubscription) {
          await event.oldSubscription.unsubscribe().catch(() => undefined);
        }
      } catch {
        // Browsers will retry or the admin can re-enable push from the Notifications screen.
      }
    })(),
  );
});
