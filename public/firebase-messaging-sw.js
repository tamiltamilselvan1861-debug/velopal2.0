// Firebase Cloud Messaging background push handler (config-free, CSP-clean).
// Works with FCM Web Push payloads without hardcoding Firebase keys inside /public.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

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
  const title = notif.title || data.title || (isSos ? 'EMERGENCY SOS' : 'VeloPal');
  const body = notif.body || data.body || 'Tap to view in VeloPal.';
  const tag =
    type === 'chat' && data.targetId
      ? `vp-chat-${data.targetId}`
      : isSos
      ? `vp-sos-${data.targetId || 'alert'}`
      : `vp-${type}`;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag,
      renotify: true,
      requireInteraction: isSos,
      vibrate: isSos ? [300, 120, 300, 120, 400] : [60, 40, 60],
      data: {
        targetScreen: data.targetScreen || (isSos ? 'admin_sos_reports' : 'notifications'),
        targetId: data.targetId || '',
        type,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetScreen = data.targetScreen || 'notifications';
  const targetId = data.targetId ? `&id=${encodeURIComponent(data.targetId)}` : '';
  const targetUrl = `/?notif=${encodeURIComponent(targetScreen)}${targetId}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'VP_NOTIF_CLICK', targetScreen, targetId: data.targetId || '' });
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
