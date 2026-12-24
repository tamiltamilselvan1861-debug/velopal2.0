/**
 * Free Cloudflare Worker option for VeloPal SOS Push Dispatcher.
 * Keeps all FCM/Firebase secrets in Cloudflare Worker environment variables (NEVER in client code).
 *
 * Required Worker Secrets:
 *   FIREBASE_PROJECT_ID       - e.g. gen-lang-client-xxxx
 *   FIREBASE_CLIENT_EMAIL     - service account client_email
 *   FIREBASE_PRIVATE_KEY      - service account private_key (with \n newlines)
 *   ADMIN_EMAIL               - admin Google account email (optional override)
 *   SOS_WEBHOOK_SECRET        - shared HMAC/bearer secret verified on POST triggers
 */

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore';
const MAX_REPEAT_ATTEMPTS = 30;
const REPEAT_INTERVAL_MS = 20_000;

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getGoogleAccessToken(env) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: env.FIREBASE_CLIENT_EMAIL,
      scope: FCM_SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const pem = String(env.FIREBASE_PRIVATE_KEY || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const binaryDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    binaryDer.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`));
  const assertion = `${header}.${claim}.${base64UrlEncode(sig)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function sendFcmV1Push(env, accessToken, deviceToken, payload) {
  const url = `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`;
  const deepLink = `/?notif=admin_sos_reports&alertId=${encodeURIComponent(payload.alertId)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        token: deviceToken,
        notification: {
          title: 'SOS EMERGENCY',
          body: payload.body,
        },
        data: {
          type: 'sos',
          targetScreen: 'admin_sos_reports',
          targetId: payload.alertId,
          alertId: payload.alertId,
          url: deepLink,
        },
        android: { priority: 'HIGH', ttl: '20s' },
        apns: {
          headers: { 'apns-priority': '10' },
          payload: { aps: { sound: 'default', 'content-available': 1 } },
        },
        webpush: {
          headers: { Urgency: 'high', TTL: '20' },
          fcm_options: { link: deepLink },
          notification: {
            title: 'SOS EMERGENCY',
            body: payload.body,
            icon: '/icons/icon-192.png',
            badge: '/icons/badge-96.png',
            tag: `vp-sos-${payload.alertId}`,
            renotify: true,
            requireInteraction: true,
            vibrate: [400, 100, 400, 100, 500, 100, 400],
          },
        },
      },
    }),
  });
  return { ok: res.ok, status: res.status };
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    const authHeader = request.headers.get('Authorization') || '';
    if (!env.SOS_WEBHOOK_SECRET || authHeader !== `Bearer ${env.SOS_WEBHOOK_SECRET}`) {
      return new Response('Unauthorized', { status: 401 });
    }
    const body = await request.json();
    const alertId = String(body.alertId || '').trim();
    const tokens = Array.isArray(body.tokens) ? body.tokens.filter(Boolean) : [];
    const name = String(body.userName || 'VeloPal Member').slice(0, 60);
    const city = String(body.city || '').slice(0, 40);
    const attempt = Number(body.attempt || 1);
    if (!alertId || tokens.length === 0 || attempt > MAX_REPEAT_ATTEMPTS) {
      return Response.json({ skipped: true });
    }

    const accessToken = await getGoogleAccessToken(env);
    const msgBody = city
      ? `${name} in ${city} triggered SOS! Tap to respond${attempt > 1 ? ` (Alert #${attempt})` : ''}.`
      : `${name} triggered SOS! Tap to respond${attempt > 1 ? ` (Alert #${attempt})` : ''}.`;
    const results = await Promise.all(
      tokens.map((token) => sendFcmV1Push(env, accessToken, token, { alertId, body: msgBody }))
    );
    return Response.json({ sent: results.filter((r) => r.ok).length, repeatIntervalMs: REPEAT_INTERVAL_MS });
  },
};
