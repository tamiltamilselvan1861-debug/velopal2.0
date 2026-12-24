const CACHE_NAME = 'velopal-pwa-v2';
const APP_SHELL = [
  '/',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/badge-96.png',
  '/sounds/pop-pop-ding.wav',
  '/sounds/sparkle.wav',
  '/sounds/soft-bell.wav',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache Firebase/API endpoints
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/').then((res) => res || new Response('Offline', { status: 503 })))
    );
    return;
  }

  // Static sounds & icons: cache-first
  if (url.pathname.startsWith('/sounds/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.json') {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        });
      })
    );
  }
});

// Handle Web Push messages (including FCM payloads) cleanly with grouping & SOS urgency
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { notification: { title: 'VeloPal', body: event.data ? event.data.text() : 'New update' } };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const type = String(data.type || 'system');
  const isSos = type === 'sos';
  const alertId = String(data.alertId || data.targetId || '');
  const title = notif.title || data.title || (isSos ? 'SOS EMERGENCY' : 'VeloPal');
  const body = notif.body || data.body || 'Open VeloPal to check your update.';
  const tag = type === 'chat' && data.targetId ? `vp-chat-${data.targetId}` : isSos ? `vp-sos-${alertId || 'alert'}` : `vp-${type}`;

  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag,
    renotify: true,
    requireInteraction: isSos,
    silent: false,
    vibrate: isSos ? [400, 100, 400, 100, 500, 100, 400] : [60, 40, 60],
    data: {
      url: data.url || '/',
      targetScreen: data.targetScreen || (isSos ? 'admin_sos_reports' : type === 'support' ? 'support' : 'notifications'),
      targetId: data.targetId || alertId || '',
      alertId,
      type,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetScreen = data.targetScreen || 'notifications';
  const alertId = data.alertId || data.targetId || '';
  const targetIdParam = data.targetId ? `&id=${encodeURIComponent(data.targetId)}` : '';
  const alertIdParam = alertId ? `&alertId=${encodeURIComponent(alertId)}` : '';
  const targetUrl = data.url && data.url !== '/' ? data.url : `/?notif=${encodeURIComponent(targetScreen)}${targetIdParam}${alertIdParam}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'VP_NOTIF_CLICK',
            notifType: data.type || 'system',
            targetScreen,
            targetId: data.targetId || '',
            alertId,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
