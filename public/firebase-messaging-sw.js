// Firebase Cloud Messaging background push handler (config-free, CSP-clean).
// Supports standard updates, emergency SOS, and high-priority incoming voice/video calls with Accept/Decline actions.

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
  const isCall = type === 'call';
  const alertId = String(data.alertId || data.targetId || '');
  const callId = String(data.callId || data.targetId || '');
  const callType = String(data.callType || 'audio');

  const title =
    notif.title ||
    data.title ||
    (isSos ? 'SOS EMERGENCY' : isCall ? `Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call` : 'VeloPal');
  const body = notif.body || data.body || 'Tap to view in VeloPal.';
  const tag =
    isCall && callId
      ? `vp-call-${callId}`
      : type === 'chat' && data.targetId
      ? `vp-chat-${data.targetId}`
      : isSos
      ? `vp-sos-${alertId || 'alert'}`
      : `vp-${type}`;

  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag,
    renotify: true,
    requireInteraction: isSos || isCall,
    vibrate: isSos
      ? [400, 100, 400, 100, 500, 100, 400]
      : isCall
      ? [400, 200, 400, 200, 400]
      : [60, 40, 60],
    data: {
      url: data.url || '/',
      targetScreen: data.targetScreen || (isSos ? 'admin_sos_reports' : type === 'support' ? 'support' : 'notifications'),
      targetId: data.targetId || alertId || '',
      alertId,
      callId,
      callType,
      type,
    },
  };

  if (isCall && callId) {
    options.actions = [
      { action: 'accept', title: 'Accept' },
      { action: 'decline', title: 'Decline' },
    ];
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const type = String(data.type || '');
  const callId = String(data.callId || data.targetId || '');
  const callAction = event.action === 'accept' || event.action === 'decline' ? event.action : 'open';

  if (type === 'call' && callId) {
    const targetUrl = `/?call=${encodeURIComponent(callId)}&action=${encodeURIComponent(callAction)}`;
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            client.postMessage({ type: 'VP_CALL_ACTION', callId, action: callAction });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
    );
    return;
  }

  const targetScreen = data.targetScreen || 'notifications';
  const alertId = data.alertId || data.targetId || '';
  const targetIdParam = data.targetId ? `&id=${encodeURIComponent(data.targetId)}` : '';
  const alertIdParam = alertId ? `&alertId=${encodeURIComponent(alertId)}` : '';
  const targetUrl = data.url && data.url !== '/' ? data.url : `/?notif=${encodeURIComponent(targetScreen)}${targetIdParam}${alertIdParam}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({
            type: 'VP_NOTIF_CLICK',
            notifType: type || 'system',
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
