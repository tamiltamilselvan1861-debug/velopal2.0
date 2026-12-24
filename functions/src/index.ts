import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

initializeApp();

const db = getFirestore();
const messaging = getMessaging();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'tamiltamilselvan301@gmail.com').trim().toLowerCase();

// Full 38 Tamil Nadu district coordinates (includes Villupuram and every supported district)
const TN_DISTRICT_COORDS: Record<string, { lat: number; lng: number }> = {
  ariyalur: { lat: 11.1401, lng: 79.0786 },
  chengalpattu: { lat: 12.6921, lng: 79.9765 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  coimbatore: { lat: 11.0168, lng: 76.9558 },
  cuddalore: { lat: 11.748, lng: 79.7714 },
  dharmapuri: { lat: 12.1211, lng: 78.1582 },
  dindigul: { lat: 10.3673, lng: 77.9803 },
  erode: { lat: 11.341, lng: 77.7172 },
  kallakurichi: { lat: 11.7384, lng: 78.9639 },
  kanchipuram: { lat: 12.8342, lng: 79.7036 },
  kanniyakumari: { lat: 8.0883, lng: 77.5385 },
  karur: { lat: 10.9601, lng: 78.0766 },
  krishnagiri: { lat: 12.5186, lng: 78.2137 },
  madurai: { lat: 9.9252, lng: 78.1198 },
  mayiladuthurai: { lat: 11.1018, lng: 79.652 },
  nagapattinam: { lat: 10.7672, lng: 79.8449 },
  namakkal: { lat: 11.2189, lng: 78.1674 },
  nilgiris: { lat: 11.4102, lng: 76.695 },
  perambalur: { lat: 11.2342, lng: 78.882 },
  pudukkottai: { lat: 10.3833, lng: 78.8001 },
  ramanathapuram: { lat: 9.3639, lng: 78.8395 },
  ranipet: { lat: 12.9273, lng: 79.333 },
  salem: { lat: 11.6643, lng: 78.146 },
  sivaganga: { lat: 9.8433, lng: 78.4809 },
  tenkasi: { lat: 8.9594, lng: 77.3152 },
  thanjavur: { lat: 10.787, lng: 79.1378 },
  theni: { lat: 10.0104, lng: 77.4768 },
  thoothukudi: { lat: 8.7642, lng: 78.1348 },
  tiruchirappalli: { lat: 10.7905, lng: 78.7047 },
  tirunelveli: { lat: 8.7139, lng: 77.7567 },
  tirupathur: { lat: 12.495, lng: 78.5678 },
  tiruppur: { lat: 11.1085, lng: 77.3411 },
  tiruvallur: { lat: 13.1438, lng: 79.9089 },
  tiruvannamalai: { lat: 12.2253, lng: 79.0747 },
  tiruvarur: { lat: 10.7725, lng: 79.6368 },
  vellore: { lat: 12.9165, lng: 79.1325 },
  viluppuram: { lat: 11.9401, lng: 79.4861 },
  villupuram: { lat: 11.9401, lng: 79.4861 }, // spelling alias
  virudhunagar: { lat: 9.568, lng: 77.9624 },
};

const FUN_MESSAGES = [
  {
    title: 'Yaaru unga inniki VeloPal? Come find out!',
    body: 'Open VeloPal for coffee, city walks & good vibes.',
  },
  {
    title: "Brooo! Who's your VeloPal today?",
    body: 'New partners are waiting. Come check them out!',
  },
  {
    title: 'Hey! New VeloPal partners just joined near you!',
    body: 'Check out verified pals active around your area.',
  },
  {
    title: 'Your next VeloPal partner might be nearby!',
    body: 'Someone new is waiting to connect!',
  },
  {
    title: "Come on! Let's make today more fun!",
    body: 'New partners are joining around your location!',
  },
  {
    title: 'VeloPal has something new for you!',
    body: 'Swing by VeloPal and say hello.',
  },
];

const COMEBACK_MESSAGE = {
  title: "Hey! VeloPal misses your visits. Come check what's new!",
  body: 'New partners and activities are waiting around your area.',
};

interface Prefs {
  nearbyPartners?: boolean;
  locationBased?: boolean;
  nearbyRadiusKm?: number;
  funUpdates?: boolean;
  reminders?: boolean;
  maxDailySmart?: number;
  quietHoursEnabled?: boolean;
  quietStart?: string;
  quietEnd?: string;
}

const LOCATION_ALIASES: Record<string, string> = {
  villupuram: 'viluppuram',
  villuppuram: 'viluppuram',
  trichy: 'tiruchirappalli',
  kanyakumari: 'kanniyakumari',
  tuticorin: 'thoothukudi',
  ooty: 'nilgiris',
};

function norm(v?: string): string {
  const cleaned = (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return LOCATION_ALIASES[cleaned] || cleaned;
}

function sanitizePushText(raw: string): string {
  return (raw || '')
    .replace(/[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}/g, '[redacted]')
    .replace(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/g, '[redacted]')
    .replace(/\b\d{12}\b/g, '[redacted]')
    .replace(/-?\d+\.\d{4,},\s*-?\d+\.\d{4,}/g, '[location]')
    .trim()
    .slice(0, 180);
}

function getIstParts(now = new Date()): { dateKey: string; mins: number } {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return {
    dateKey: `${y}-${m}-${d}`,
    mins: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

function isQuietInIst(prefs?: Prefs, now = new Date()): boolean {
  if (!prefs?.quietHoursEnabled) return false;
  const toMins = (s?: string) => {
    const [h, m] = (s || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const { mins } = getIstParts(now);
  const start = toMins(prefs.quietStart || '22:00');
  const end = toMins(prefs.quietEnd || '07:00');
  if (start === end) return false;
  return start < end ? mins >= start && mins < end : mins >= start || mins < end;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function createSmartNotifWithCap(params: {
  uid: string;
  notifId: string;
  title: string;
  body: string;
  type: 'partner' | 'fun' | 'system';
  prefs?: Prefs;
  dateKey: string;
}): Promise<boolean> {
  if (isQuietInIst(params.prefs)) return false;

  const maxDaily = Math.max(1, Math.min(10, params.prefs?.maxDailySmart ?? 3));
  const rateRef = db.doc(`users/${params.uid}/smart_notif_state/${params.dateKey}`);
  const notifRef = db.doc(`notifications/${params.notifId}`);

  try {
    return await db.runTransaction(async (tx) => {
      const [existingNotif, rateSnap] = await Promise.all([tx.get(notifRef), tx.get(rateRef)]);
      if (existingNotif.exists) return false; // atomic duplicate prevention
      const count = Number(rateSnap.data()?.count || 0);
      if (count >= maxDaily) return false; // daily frequency cap

      tx.set(notifRef, {
        userId: params.uid,
        title: sanitizePushText(params.title),
        body: sanitizePushText(params.body),
        type: params.type,
        targetScreen: 'home',
        targetId: '',
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(
        rateRef,
        {
          count: count + 1,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return true;
    });
  } catch (err) {
    console.error(`Failed creating smart notif ${params.notifId}:`, err);
    return false;
  }
}

/**
 * 1. Push delivery trigger: sends Web Push (FCM) to all registered tokens in
 * users/{userId}/devices whenever a notification doc is created (works when app is closed).
 */
export const sendPushOnNotificationCreate = onDocumentCreated(
  'notifications/{notifId}',
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const userId = String(data.userId || '').trim();
    if (!userId) return;

    const type = String(data.type || 'system');
    const isSos = type === 'sos';
    const isCall = type === 'call';
    const isHigh = isSos || isCall;
    const title = sanitizePushText(
      String(data.title || (isSos ? 'EMERGENCY SOS' : isCall ? 'Incoming VeloPal Call' : 'VeloPal'))
    );
    const body = sanitizePushText(String(data.body || 'Open VeloPal to check your update.'));
    const targetScreen = String(data.targetScreen || (isSos ? 'admin_sos_reports' : 'notifications'));
    const targetId = String(data.targetId || '');
    const callType = String(data.callType || 'audio');
    const tag =
      isCall && targetId
        ? `vp-call-${targetId}`
        : type === 'chat' && targetId
        ? `vp-chat-${targetId}`
        : isSos
        ? `vp-sos-${targetId || 'alert'}`
        : `vp-${type}`;

    const devicesSnap = await db.collection(`users/${userId}/devices`).get();
    if (devicesSnap.empty) return;

    const tokenEntries = devicesSnap.docs
      .map((d) => ({ ref: d.ref, token: String(d.data().token || '').trim() }))
      .filter((e) => e.token.length > 0);
    if (tokenEntries.length === 0) return;

    const response = await messaging.sendEachForMulticast({
      tokens: tokenEntries.map((e) => e.token),
      notification: { title, body },
      data: {
        type,
        targetScreen,
        targetId,
        callId: isCall ? targetId : '',
        callType: isCall ? callType : '',
        notifId: event.params.notifId,
      },
      android: isHigh
        ? {
            priority: 'high',
            ttl: isCall ? 45_000 : 300_000,
          }
        : undefined,
      apns: isHigh
        ? {
            headers: {
              'apns-priority': '10',
            },
            payload: {
              aps: {
                sound: 'default',
                contentAvailable: true,
              },
            },
          }
        : undefined,
      webpush: {
        headers: {
          Urgency: isHigh ? 'high' : 'normal',
          TTL: isCall ? '45' : isSos ? '300' : '86400',
        },
        notification: {
          title,
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/badge-96.png',
          tag,
          renotify: true,
          requireInteraction: isHigh,
          vibrate: isSos
            ? [300, 120, 300, 120, 400]
            : isCall
            ? [400, 200, 400, 200, 400]
            : [60, 40, 60],
        },
      },
    });

    const invalidCodes = new Set([
      'messaging/invalid-registration-token',
      'messaging/registration-token-not-registered',
    ]);
    const cleanup: Promise<unknown>[] = [];
    response.responses.forEach((res, idx) => {
      if (!res.success) {
        const code = res.error?.code || 'unknown';
        console.error(`FCM push failed for ${userId} (${code}):`, res.error?.message || '');
        if (invalidCodes.has(code)) {
          cleanup.push(tokenEntries[idx].ref.delete().catch(() => undefined));
        }
      }
    });
    if (cleanup.length > 0) await Promise.all(cleanup);
  }
);

/**
 * 2. Nearby & Location-Based Partner Notification trigger:
 * Runs when a partner newly joins or flips to available across ALL Tamil Nadu districts
 * (including Villupuram and every supported city/district).
 */
export const onPartnerAvailableNotify = onDocumentWritten('partners/{partnerId}', async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!after) return;

  const isNowLive = after.approved === true && after.available === true;
  const wasLive = before?.approved === true && before?.available === true;
  if (!isNowLive || wasLive) return;

  const partnerId = event.params.partnerId;
  const pDistrict = norm(String(after.district || ''));
  const pCity = norm(String(after.city || ''));
  const pCoords =
    typeof after.lat === 'number' && typeof after.lng === 'number'
      ? { lat: after.lat, lng: after.lng }
      : TN_DISTRICT_COORDS[pDistrict] || TN_DISTRICT_COORDS.chennai;

  const { dateKey } = getIstParts();
  const usersSnap = await db.collection('users').limit(500).get();

  const tasks: Promise<unknown>[] = [];
  for (const userDoc of usersSnap.docs) {
    const uid = userDoc.id;
    if (uid === partnerId) continue;
    const u = userDoc.data();
    const prefs = (u.notificationPrefs || {}) as Prefs;
    const uDistrict = norm(String(u.district || ''));
    const uCity = norm(String(u.city || ''));

    let matchedKind: 'nearby' | 'location' | null = null;
    let approxKm: number | undefined;

    if (prefs.nearbyPartners !== false) {
      if ((uCity && pCity && uCity === pCity && (!uDistrict || uDistrict === pDistrict)) || (uDistrict && pDistrict && uDistrict === pDistrict)) {
        matchedKind = 'nearby';
      }
    }

    if (
      !matchedKind &&
      prefs.locationBased !== false &&
      typeof u.approxLat === 'number' &&
      typeof u.approxLng === 'number'
    ) {
      const km = haversineKm(u.approxLat, u.approxLng, pCoords.lat, pCoords.lng);
      const radiusKm = Math.max(1, Math.min(200, Number(prefs.nearbyRadiusKm || 25)));
      if (km <= radiusKm) {
        matchedKind = 'location';
        approxKm = Math.max(1, Math.round(km));
      }
    }

    if (!matchedKind) continue;

    const notifId = `vp_${matchedKind}_${uid.slice(0, 8)}_${partnerId.slice(0, 12)}_${dateKey}`;
    const cityDisplay = String(after.city || after.district || 'your area');
    const title =
      matchedKind === 'location'
        ? 'Your next VeloPal partner might be nearby!'
        : `${cityDisplay} users! Someone new is available on VeloPal!`;
    const body =
      matchedKind === 'location' && approxKm
        ? `Hey! New VeloPal partners just joined ~${approxKm} km from you. Come check them out!`
        : `New partners are waiting in ${cityDisplay}. Come check them out!`;

    tasks.push(
      createSmartNotifWithCap({
        uid,
        notifId,
        title,
        body,
        type: 'partner',
        prefs,
        dateKey,
      })
    );
  }

  await Promise.all(tasks);
});

/**
 * 3. Scheduled Fun & Comeback Reminder Notifications:
 * Runs every 6 hours (IST). Respects quiet hours, user opt-ins, daily caps,
 * 48h inactivity threshold for comeback reminders, and 72h cooldown for fun alerts.
 */
export const sendFunAndReminderNotifications = onSchedule(
  {
    schedule: 'every 6 hours',
    timeZone: 'Asia/Kolkata',
  },
  async () => {
    const nowMs = Date.now();
    const { dateKey } = getIstParts(new Date(nowMs));
    const comebackThresholdMs = 48 * 60 * 60 * 1000;
    const funCooldownMs = 72 * 60 * 60 * 1000;
    const dayIdx = Math.floor(nowMs / (24 * 60 * 60 * 1000));

    const usersSnap = await db.collection('users').limit(500).get();
    const tasks: Promise<unknown>[] = [];

    for (const userDoc of usersSnap.docs) {
      const uid = userDoc.id;
      const u = userDoc.data();
      const prefs = (u.notificationPrefs || {}) as Prefs;
      if (isQuietInIst(prefs)) continue;

      const lastActiveMs = u.lastActiveAt?.toMillis?.() || 0;
      const lastReminderMs = u.lastReminderSentAt?.toMillis?.() || 0;
      const lastFunMs = u.lastFunSentAt?.toMillis?.() || 0;

      // Priority A: Smart comeback reminder if user hasn't opened app for >= 48h
      if (
        prefs.reminders !== false &&
        lastActiveMs > 0 &&
        nowMs - lastActiveMs >= comebackThresholdMs &&
        nowMs - lastReminderMs >= comebackThresholdMs
      ) {
        const notifId = `vp_rem_${uid.slice(0, 12)}_${dateKey}`;
        tasks.push(
          createSmartNotifWithCap({
            uid,
            notifId,
            title: COMEBACK_MESSAGE.title,
            body: COMEBACK_MESSAGE.body,
            type: 'system',
            prefs,
            dateKey,
          }).then((sent) => {
            if (sent) {
              return userDoc.ref.update({ lastReminderSentAt: FieldValue.serverTimestamp() }).catch(() => undefined);
            }
            return undefined;
          })
        );
        continue;
      }

      // Priority B: Occasional fun Gen Z engagement notification (every ~3 days)
      if (prefs.funUpdates !== false && nowMs - lastFunMs >= funCooldownMs) {
        const msg = FUN_MESSAGES[(dayIdx + uid.charCodeAt(0)) % FUN_MESSAGES.length];
        const notifId = `vp_fun_${uid.slice(0, 12)}_${dateKey}`;
        tasks.push(
          createSmartNotifWithCap({
            uid,
            notifId,
            title: msg.title,
            body: msg.body,
            type: 'fun',
            prefs,
            dateKey,
          }).then((sent) => {
            if (sent) {
              return userDoc.ref.update({ lastFunSentAt: FieldValue.serverTimestamp() }).catch(() => undefined);
            }
            return undefined;
          })
        );
      }
    }

    await Promise.all(tasks);
  }
);

// ---------- 4. Admin User Profile Activity Notifications (Real-time backend triggers) ----------

type ProfileActivityEventType =
  | 'profile_created'
  | 'profile_completed'
  | 'profile_updated'
  | 'photo_changed'
  | 'languages_updated'
  | 'interests_updated'
  | 'emergency_updated'
  | 'partner_application'
  | 'booking_created'
  | 'booking_status'
  | 'payment_submitted';

function normalizeList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((s) => String(s || '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
}

function sameList(a: unknown, b: unknown): boolean {
  const na = normalizeList(a);
  const nb = normalizeList(b);
  return na.length === nb.length && na.every((v, i) => v === nb[i]);
}

function sameEc(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined): boolean {
  const aa = a || null;
  const bb = b || null;
  if (!aa && !bb) return true;
  if (!aa || !bb) return false;
  return (
    String(aa.name || '').trim() === String(bb.name || '').trim() &&
    String(aa.phone || '').trim() === String(bb.phone || '').trim() &&
    String(aa.relation || '').trim() === String(bb.relation || '').trim()
  );
}

function computeCompletenessBackend(data: Record<string, unknown>): { percent: number; missing: string[] } {
  const ec = (data.emergencyContact || null) as Record<string, unknown> | null;
  const ecDigits = ec ? String(ec.phone || '').replace(/\D/g, '') : '';
  const checks: Array<{ ok: boolean; label: string }> = [
    { ok: Boolean(String(data.displayName || '').trim().length >= 2), label: 'Full name' },
    { ok: Boolean(String(data.photoThumb || data.photoURL || '').trim()), label: 'Photo' },
    { ok: Boolean(String(data.phone || '').replace(/\D/g, '').length >= 10), label: 'Phone number' },
    { ok: Boolean(String(data.dob || '').trim()), label: 'Date of birth' },
    { ok: Boolean(String(data.district || '').trim() && String(data.city || '').trim()), label: 'District & city' },
    { ok: Boolean(String(data.bio || '').trim().length >= 10), label: 'Short bio' },
    { ok: Array.isArray(data.languages) && data.languages.length > 0, label: 'Languages' },
    { ok: Array.isArray(data.interests) && data.interests.length > 0, label: 'Interests' },
    { ok: Boolean(ec && String(ec.name || '').trim() && ecDigits.length >= 10), label: 'Emergency contact' },
  ];
  const done = checks.filter((c) => c.ok).length;
  return {
    percent: Math.min(100, Math.max(0, Math.round((done / checks.length) * 100))),
    missing: checks.filter((c) => !c.ok).map((c) => c.label),
  };
}

function buildActivityDedupKey(
  userId: string,
  eventType: ProfileActivityEventType,
  changedFields: string[],
  nowMs = Date.now()
): string {
  const bucket = Math.floor(nowMs / 120_000);
  const sig = [...changedFields].sort().join('|') || 'none';
  let h = 2166136261;
  const input = `${userId}:${eventType}:${sig}:${bucket}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const safeUid = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14);
  const hashHex = (h >>> 0).toString(16).padStart(8, '0');
  return `pa_${safeUid}_${eventType.slice(0, 12)}_${hashHex}`;
}

function activityTitleFor(eventType: ProfileActivityEventType): string {
  switch (eventType) {
    case 'profile_created':
      return 'New user registered on VeloPal.';
    case 'profile_completed':
      return 'A user has completed their profile.';
    case 'photo_changed':
      return 'A user has changed their profile photo.';
    case 'interests_updated':
      return 'A user has updated their interests.';
    case 'languages_updated':
      return 'A user has updated their languages.';
    case 'emergency_updated':
      return 'Emergency contact details updated.';
    case 'partner_application':
      return 'New partner verification proof submitted.';
    case 'booking_created':
      return 'New booking request created.';
    case 'booking_status':
      return 'Booking status updated.';
    case 'payment_submitted':
      return 'New payment proof submitted.';
    default:
      return 'User profile information has been updated.';
  }
}

async function writeProfileActivityDedup(
  dedupKey: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const ref = db.doc(`admin_profile_activity/${dedupKey}`);
  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, payload);
      return true;
    });
  } catch (err) {
    console.error(`Failed writing admin profile activity ${dedupKey}:`, err);
    return false;
  }
}

export const onUserProfileActivity = onDocumentWritten('users/{uid}', async (event) => {
  const after = event.data?.after?.data() as Record<string, unknown> | undefined;
  if (!after) return;
  const before = event.data?.before?.data() as Record<string, unknown> | undefined;
  const uid = event.params.uid;
  const nowMs = Date.now();

  const afterComp = computeCompletenessBackend(after);
  let eventType: ProfileActivityEventType;
  let changedFields: string[];
  let summary: string;

  if (!before) {
    eventType = 'profile_created';
    changedFields = ['created'];
    summary = `${String(after.displayName || 'New member')} joined from ${String(after.city || after.district || 'Tamil Nadu')}.`;
  } else {
    const beforeComp = computeCompletenessBackend(before);
    changedFields = [];
    if (String(before.displayName || '').trim() !== String(after.displayName || '').trim()) changedFields.push('displayName');
    if (String(before.photoURL || '') !== String(after.photoURL || '') || String(before.photoThumb || '') !== String(after.photoThumb || '')) {
      changedFields.push('photo');
    }
    if (String(before.phone || '').trim() !== String(after.phone || '').trim()) changedFields.push('phone');
    if (String(before.dob || '').trim() !== String(after.dob || '').trim()) changedFields.push('dob');
    if (String(before.gender || '').trim() !== String(after.gender || '').trim()) changedFields.push('gender');
    if (String(before.bio || '').trim() !== String(after.bio || '').trim()) changedFields.push('bio');
    if (String(before.district || '').trim() !== String(after.district || '').trim()) changedFields.push('district');
    if (String(before.city || '').trim() !== String(after.city || '').trim()) changedFields.push('city');
    if (!sameList(before.languages, after.languages)) changedFields.push('languages');
    if (!sameList(before.interests, after.interests)) changedFields.push('interests');
    if (
      !sameEc(
        (before.emergencyContact || null) as Record<string, unknown> | null,
        (after.emergencyContact || null) as Record<string, unknown> | null
      )
    ) {
      changedFields.push('emergencyContact');
    }
    if (String(before.preferredLanguage || '') !== String(after.preferredLanguage || '')) changedFields.push('preferredLanguage');

    if (changedFields.length === 0) return;

    if (beforeComp.percent < 100 && afterComp.percent === 100) {
      eventType = 'profile_completed';
      summary = `${String(after.displayName || 'Member')} reached 100% profile completion.`;
    } else if (changedFields.length === 1 && changedFields[0] === 'photo') {
      eventType = 'photo_changed';
      summary = `${String(after.displayName || 'Member')} updated photo.`;
    } else if (changedFields.length === 1 && changedFields[0] === 'interests') {
      eventType = 'interests_updated';
      summary = `${String(after.displayName || 'Member')} updated interests.`;
    } else if (changedFields.length === 1 && changedFields[0] === 'languages') {
      eventType = 'languages_updated';
      summary = `${String(after.displayName || 'Member')} updated languages.`;
    } else if (changedFields.length === 1 && changedFields[0] === 'emergencyContact') {
      eventType = 'emergency_updated';
      summary = `${String(after.displayName || 'Member')} updated emergency contact.`;
    } else if (changedFields.includes('photo') && !changedFields.includes('emergencyContact') && changedFields.length <= 2) {
      eventType = 'photo_changed';
      summary = `${String(after.displayName || 'Member')} updated ${changedFields.join(', ')}.`;
    } else {
      eventType = 'profile_updated';
      summary = `${String(after.displayName || 'Member')} updated ${changedFields.join(', ')}.`;
    }
  }

  const hasPermittedLocation =
    typeof after.approxLat === 'number' &&
    typeof after.approxLng === 'number' &&
    Number.isFinite(after.approxLat) &&
    Number.isFinite(after.approxLng);

  const ec = (after.emergencyContact || null) as Record<string, unknown> | null;
  const dedupKey = buildActivityDedupKey(uid, eventType, changedFields, nowMs);

  await writeProfileActivityDedup(dedupKey, {
    userId: uid,
    displayName: String(after.displayName || 'VeloPal Member').slice(0, 80),
    photoURL: String(after.photoURL || '').slice(0, 500),
    photoThumb: String(after.photoThumb || '').slice(0, 25000),
    eventType,
    title: activityTitleFor(eventType),
    summary: sanitizePushText(summary),
    changedFields: changedFields.slice(0, 20),
    completionPercent: afterComp.percent,
    completionMissing: afterComp.missing.slice(0, 12),
    district: String(after.district || '').slice(0, 60),
    city: String(after.city || '').slice(0, 60),
    locationPermitted: hasPermittedLocation,
    approxLat: hasPermittedLocation ? after.approxLat : null,
    approxLng: hasPermittedLocation ? after.approxLng : null,
    languages: normalizeList(after.languages).slice(0, 12),
    interests: normalizeList(after.interests).slice(0, 20),
    emergencyContact: ec
      ? {
          name: String(ec.name || '').slice(0, 80),
          phone: String(ec.phone || '').slice(0, 20),
          relation: String(ec.relation || '').slice(0, 40),
        }
      : null,
    accountCreatedAt: after.createdAt || null,
    profileUpdatedAt: FieldValue.serverTimestamp(),
    dedupKey,
    read: false,
    source: 'backend',
    createdAt: FieldValue.serverTimestamp(),
  });
});

export const onPartnerInterestsActivity = onDocumentWritten('partners/{uid}', async (event) => {
  const before = event.data?.before?.data() as Record<string, unknown> | undefined;
  const after = event.data?.after?.data() as Record<string, unknown> | undefined;
  if (!before || !after) return;

  const changedFields: string[] = [];
  if (!sameList(before.interests, after.interests)) changedFields.push('interests');
  if (!sameList(before.languages, after.languages)) changedFields.push('languages');
  if (!sameList(before.activities, after.activities)) changedFields.push('interests');
  if (changedFields.length === 0) return;

  const uid = event.params.uid;
  const userSnap = await db.doc(`users/${uid}`).get();
  const userData = (userSnap.data() || {}) as Record<string, unknown>;
  const comp = computeCompletenessBackend(userData);
  const eventType: ProfileActivityEventType = changedFields.includes('interests')
    ? 'interests_updated'
    : 'languages_updated';
  const uniqueFields = [...new Set(changedFields)];
  const dedupKey = buildActivityDedupKey(uid, eventType, uniqueFields);

  const hasPermittedLocation =
    typeof userData.approxLat === 'number' &&
    typeof userData.approxLng === 'number' &&
    Number.isFinite(userData.approxLat) &&
    Number.isFinite(userData.approxLng);

  const ec = (userData.emergencyContact || null) as Record<string, unknown> | null;

  await writeProfileActivityDedup(dedupKey, {
    userId: uid,
    displayName: String(userData.displayName || after.displayName || 'VeloPal Member').slice(0, 80),
    photoURL: String(userData.photoURL || after.photoUrl || '').slice(0, 500),
    photoThumb: String(userData.photoThumb || after.thumbDataUrl || '').slice(0, 25000),
    eventType,
    title: activityTitleFor(eventType),
    summary: sanitizePushText(
      `${String(userData.displayName || after.displayName || 'Member')} updated ${uniqueFields.join(', ')}.`
    ),
    changedFields: uniqueFields,
    completionPercent: comp.percent,
    completionMissing: comp.missing.slice(0, 12),
    district: String(after.district || userData.district || '').slice(0, 60),
    city: String(after.city || userData.city || '').slice(0, 60),
    locationPermitted: hasPermittedLocation,
    approxLat: hasPermittedLocation ? userData.approxLat : null,
    approxLng: hasPermittedLocation ? userData.approxLng : null,
    languages: normalizeList(after.languages || userData.languages).slice(0, 12),
    interests: normalizeList(after.interests || after.activities || userData.interests).slice(0, 20),
    emergencyContact: ec
      ? {
          name: String(ec.name || '').slice(0, 80),
          phone: String(ec.phone || '').slice(0, 20),
          relation: String(ec.relation || '').slice(0, 40),
        }
      : null,
    accountCreatedAt: userData.createdAt || null,
    profileUpdatedAt: FieldValue.serverTimestamp(),
    dedupKey,
    read: false,
    source: 'backend',
    createdAt: FieldValue.serverTimestamp(),
  });
});

// ---------- 5. Real-time Admin & User Event Triggers (Verifications, Bookings, Payments) ----------

export const onPartnerVerificationNotify = onDocumentWritten(
  'partner_verifications/{uid}',
  async (event) => {
    const before = event.data?.before?.data() as Record<string, unknown> | undefined;
    const after = event.data?.after?.data() as Record<string, unknown> | undefined;
    if (!after) return;

    const uid = event.params.uid;
    const status = String(after.status || '');
    const prevStatus = String(before?.status || '');
    if (status === prevStatus) return;

    if (status === 'pending') {
      const dedupKey = buildActivityDedupKey(uid, 'partner_application', ['pending']);
      await writeProfileActivityDedup(dedupKey, {
        userId: uid,
        displayName: String(after.applicantName || 'Partner Applicant').slice(0, 80),
        photoURL: '',
        photoThumb: '',
        eventType: 'partner_application',
        title: activityTitleFor('partner_application'),
        summary: sanitizePushText(
          `${String(after.applicantName || 'Applicant')} uploaded ID, address proof & liveness video from ${String(after.city || after.district || 'Tamil Nadu')}.`
        ),
        changedFields: ['idProof', 'addressProof', 'livenessVideo'],
        completionPercent: 100,
        completionMissing: [],
        district: String(after.district || '').slice(0, 60),
        city: String(after.city || '').slice(0, 60),
        locationPermitted: false,
        approxLat: null,
        approxLng: null,
        languages: [],
        interests: [],
        emergencyContact: null,
        accountCreatedAt: null,
        profileUpdatedAt: FieldValue.serverTimestamp(),
        dedupKey,
        read: false,
        source: 'backend',
        createdAt: FieldValue.serverTimestamp(),
      });
    } else if (status === 'approved' || status === 'rejected') {
      const notifId = `vp_verif_${uid.slice(0, 14)}_${status}_${Math.floor(Date.now() / 60_000)}`;
      const ref = db.doc(`notifications/${notifId}`);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists) return;
        tx.set(ref, {
          userId: uid,
          title:
            status === 'approved'
              ? 'Partner verification approved!'
              : 'Partner verification needs update',
          body: sanitizePushText(
            status === 'approved'
              ? 'Welcome! Your Partner Dashboard & listing are now unlocked.'
              : String(after.rejectionReason || 'Please review the feedback and resubmit clear proofs.')
          ),
          type: 'approval',
          targetScreen: status === 'approved' ? 'partner_dashboard' : 'partner_verification',
          targetId: uid,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
      });
    }
  }
);

export const onBookingActivityNotify = onDocumentWritten('bookings/{bookingId}', async (event) => {
  const before = event.data?.before?.data() as Record<string, unknown> | undefined;
  const after = event.data?.after?.data() as Record<string, unknown> | undefined;
  if (!after) return;

  const bookingId = event.params.bookingId;
  const status = String(after.status || '');
  const prevStatus = String(before?.status || '');
  const customerId = String(after.customerId || '');
  const customerName = String(after.customerName || 'Customer');
  const partnerName = String(after.partnerName || 'Partner');

  if (!before) {
    const dedupKey = buildActivityDedupKey(customerId || bookingId, 'booking_created', [bookingId]);
    await writeProfileActivityDedup(dedupKey, {
      userId: customerId || bookingId,
      displayName: customerName.slice(0, 80),
      photoURL: '',
      photoThumb: '',
      eventType: 'booking_created',
      title: activityTitleFor('booking_created'),
      summary: sanitizePushText(
        `${customerName} requested ${String(after.activity || 'outing')} with ${partnerName} on ${String(after.date || '')}.`
      ),
      changedFields: [bookingId, 'created'],
      completionPercent: 100,
      completionMissing: [],
      district: String(after.district || '').slice(0, 60),
      city: String(after.city || '').slice(0, 60),
      locationPermitted: false,
      approxLat: null,
      approxLng: null,
      languages: [],
      interests: [],
      emergencyContact: null,
      accountCreatedAt: null,
      profileUpdatedAt: FieldValue.serverTimestamp(),
      dedupKey,
      read: false,
      source: 'backend',
      createdAt: FieldValue.serverTimestamp(),
    });
    return;
  }

  if (status !== prevStatus && status) {
    const dedupKey = buildActivityDedupKey(customerId || bookingId, 'booking_status', [bookingId, status]);
    await writeProfileActivityDedup(dedupKey, {
      userId: customerId || bookingId,
      displayName: customerName.slice(0, 80),
      photoURL: '',
      photoThumb: '',
      eventType: 'booking_status',
      title: activityTitleFor('booking_status'),
      summary: sanitizePushText(`${customerName} → ${partnerName} moved to ${status.replace(/_/g, ' ')}.`),
      changedFields: [bookingId, status],
      completionPercent: 100,
      completionMissing: [],
      district: String(after.district || '').slice(0, 60),
      city: String(after.city || '').slice(0, 60),
      locationPermitted: false,
      approxLat: null,
      approxLng: null,
      languages: [],
      interests: [],
      emergencyContact: null,
      accountCreatedAt: null,
      profileUpdatedAt: FieldValue.serverTimestamp(),
      dedupKey,
      read: false,
      source: 'backend',
      createdAt: FieldValue.serverTimestamp(),
    });
  }
});

export const onPaymentSubmittedNotify = onDocumentWritten('payments/{bookingId}', async (event) => {
  const before = event.data?.before?.data() as Record<string, unknown> | undefined;
  const after = event.data?.after?.data() as Record<string, unknown> | undefined;
  if (!after) return;

  const status = String(after.status || '');
  const prevStatus = String(before?.status || '');
  if (status !== 'pending_verification' || (before && prevStatus === status)) return;

  const bookingId = event.params.bookingId;
  const customerId = String(after.customerId || bookingId);
  const customerName = String(after.customerName || 'Customer');
  const dedupKey = buildActivityDedupKey(customerId, 'payment_submitted', [bookingId]);
  await writeProfileActivityDedup(dedupKey, {
    userId: customerId,
    displayName: customerName.slice(0, 80),
    photoURL: '',
    photoThumb: '',
    eventType: 'payment_submitted',
    title: activityTitleFor('payment_submitted'),
    summary: sanitizePushText(
      `${customerName} submitted payment proof (₹${Number(after.amount || 0)}) for ${String(after.partnerName || 'Partner')}.`
    ),
    changedFields: [bookingId, 'paymentProof'],
    completionPercent: 100,
    completionMissing: [],
    district: '',
    city: '',
    locationPermitted: false,
    approxLat: null,
    approxLng: null,
    languages: [],
    interests: [],
    emergencyContact: null,
    accountCreatedAt: null,
    profileUpdatedAt: FieldValue.serverTimestamp(),
    dedupKey,
    read: false,
    source: 'backend',
    createdAt: FieldValue.serverTimestamp(),
  });
});

// ---------- 6. Manual Payment Verification Sync, Wallet/Receipt Automation & Incoming Call Push ----------

export const onPaymentStatusChangeAutoProcess = onDocumentWritten(
  'payments/{bookingId}',
  async (event) => {
    const before = event.data?.before?.data() as Record<string, unknown> | undefined;
    const after = event.data?.after?.data() as Record<string, unknown> | undefined;
    if (!after) return;

    const bookingId = event.params.bookingId;
    const status = String(after.status || '');
    const prevStatus = String(before?.status || '');
    const customerId = String(after.customerId || '');
    const partnerId = String(after.partnerId || '');
    const customerName = String(after.customerName || 'Customer');
    const partnerName = String(after.partnerName || 'Partner');
    const amount = Number(after.amount || 0);
    const partnerEarning = Number(after.partnerEarning || Math.round(amount * 0.85));

    if (status === 'pending_verification' && prevStatus !== 'pending_verification' && customerId) {
      const notifRef = db.doc(`notifications/vp_pay_verif_${bookingId.slice(0, 20)}`);
      await notifRef
        .set(
          {
            userId: customerId,
            title: 'Payment Verification',
            body: "Your payment is being verified. We'll update you shortly.",
            type: 'payment',
            targetScreen: 'bookings',
            targetId: bookingId,
            read: false,
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        )
        .catch(() => undefined);
      return;
    }

    if (status === 'approved' && after.walletCredited !== true) {
      const payRef = db.doc(`payments/${bookingId}`);
      const bookingRef = db.doc(`bookings/${bookingId}`);
      const walletRef = db.doc(`wallets/${partnerId}`);
      const receiptId = String(
        after.receiptId ||
          `VPR-${bookingId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12)}`
      );
      const receiptRef = db.doc(`receipts/${receiptId}`);

      await db.runTransaction(async (tx) => {
        const [freshPaySnap, bookSnap, walletSnap, receiptSnap] = await Promise.all([
          tx.get(payRef),
          tx.get(bookingRef),
          partnerId ? tx.get(walletRef) : Promise.resolve(null),
          tx.get(receiptRef),
        ]);
        const freshPay = (freshPaySnap.data() || {}) as Record<string, unknown>;
        if (freshPay.walletCredited === true) return;

        const book = (bookSnap.data() || {}) as Record<string, unknown>;
        const paidAt = Number(freshPay.paidAt || Date.now());
        const commissionAmount = Math.max(0, amount - partnerEarning);

        tx.set(
          payRef,
          {
            walletCredited: true,
            receiptId,
            paidAt,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        if (bookSnap.exists) {
          tx.set(
            bookingRef,
            {
              paymentStatus: 'approved',
              status: String(book.status) === 'completed' ? 'completed' : 'confirmed',
              receiptId,
              paidAt,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        if (partnerId && walletSnap) {
          const w = (walletSnap.data() || {}) as Record<string, unknown>;
          tx.set(
            walletRef,
            {
              uid: partnerId,
              partnerId,
              partnerName,
              availableBalance: Number(w.availableBalance || 0) + partnerEarning,
              pendingBalance: Number(w.pendingBalance || 0),
              frozenBalance: Number(w.frozenBalance || 0),
              totalEarned: Number(w.totalEarned || 0) + partnerEarning,
              totalWithdrawn: Number(w.totalWithdrawn || 0),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        if (!receiptSnap.exists) {
          tx.set(receiptRef, {
            id: receiptId,
            bookingId,
            customerId,
            customerName,
            partnerId,
            partnerName,
            activity: String(book.activity || 'coffee'),
            outingDate: String(book.date || ''),
            outingStartTime: String(book.startTime || ''),
            durationHours: Number(book.durationHours || 1),
            meetingPlace: String(book.meetingPlace || ''),
            city: String(book.city || ''),
            district: String(book.district || ''),
            amount,
            platformFee: commissionAmount,
            partnerEarning,
            paymentStatus: 'PAID',
            transactionRef: String(freshPay.utrNumber || bookingId),
            verificationMethod: 'admin_manual_utr',
            upiIdUsed: String(freshPay.upiIdUsed || ''),
            issuedAtIso: new Date(paidAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        if (customerId) {
          tx.set(
            db.doc(`notifications/vp_paid_cust_${bookingId.slice(0, 20)}`),
            {
              userId: customerId,
              title: 'Payment Successful',
              body: 'Payment received successfully! Your booking is confirmed.',
              type: 'payment',
              targetScreen: 'bookings',
              targetId: bookingId,
              read: false,
              createdAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }
        if (partnerId) {
          tx.set(
            db.doc(`notifications/vp_paid_part_${bookingId.slice(0, 20)}`),
            {
              userId: partnerId,
              title: 'New Booking Confirmed',
              body: 'You have received a new booking!',
              type: 'booking',
              targetScreen: 'partner_dashboard',
              targetId: bookingId,
              read: false,
              createdAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        const msgPayRef = db.doc(`bookings/${bookingId}/messages/sys_${bookingId}_payment_confirmed`);
        const msgBookRef = db.doc(`bookings/${bookingId}/messages/sys_${bookingId}_booking_approved`);
        tx.set(
          msgPayRef,
          {
            bookingId,
            senderId: 'system',
            senderName: 'VeloPal System',
            text: `Payment confirmed (₹${amount}) — Receipt ${receiptId}`,
            isSystem: true,
            systemKey: 'payment_confirmed',
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        tx.set(
          msgBookRef,
          {
            bookingId,
            senderId: 'system',
            senderName: 'VeloPal System',
            text: 'Booking approved — Chat, voice & video calling are now active.',
            isSystem: true,
            systemKey: 'booking_approved',
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      });
    } else if (status === 'rejected' && prevStatus !== 'rejected' && customerId) {
      await db
        .doc(`notifications/vp_pay_fail_${bookingId.slice(0, 20)}`)
        .set(
          {
            userId: customerId,
            title: 'Payment Failed',
            body: String(after.rejectionReason || 'Payment verification failed. Please retry in My Bookings.'),
            type: 'payment',
            targetScreen: 'bookings',
            targetId: bookingId,
            read: false,
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        )
        .catch(() => undefined);
    }
  }
);

export const onCallCreatedNotify = onDocumentCreated('calls/{callId}', async (event) => {
  const data = event.data?.data() as Record<string, unknown> | undefined;
  if (!data) return;
  if (String(data.status || '') !== 'ringing') return;

  const callId = event.params.callId;
  const callerId = String(data.callerId || '').trim();
  const calleeId = String(data.calleeId || '').trim();
  const callerName = String(data.callerName || 'VeloPal Member').trim();
  const callType = String(data.type || data.callType || 'audio') === 'video' ? 'video' : 'audio';
  if (!calleeId) return;

  // Enforce callee block list server-side without exposing blockedCallers lists across users
  const calleeSnap = await db.doc(`users/${calleeId}`).get().catch(() => null);
  const blockedList = Array.isArray(calleeSnap?.data()?.blockedCallers)
    ? (calleeSnap!.data()!.blockedCallers as string[])
    : [];
  if (callerId && blockedList.includes(callerId)) {
    await db
      .doc(`calls/${callId}`)
      .update({
        status: 'declined',
        endedBy: calleeId,
        endedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
    return;
  }

  await db
    .doc(`notifications/vp_call_${callId.slice(0, 24)}`)
    .set(
      {
        userId: calleeId,
        title: `Incoming ${callType === 'video' ? 'Video' : 'Voice'} Call`,
        body: sanitizePushText(`${callerName} is calling you on VeloPal`),
        type: 'call',
        callType,
        targetScreen: 'chat',
        targetId: callId,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    )
    .catch(() => undefined);
});

export const onAnnouncementCreatedBroadcast = onDocumentCreated(
  'announcements/{annId}',
  async (event) => {
    const data = event.data?.data() as Record<string, unknown> | undefined;
    if (!data) return;

    const annId = event.params.annId;
    const title = sanitizePushText(String(data.title || 'VeloPal Update'));
    const body = sanitizePushText(String(data.body || 'Check out what is new on VeloPal!'));
    const targetDistrict = norm(String(data.targetDistrict || ''));
    const category = String(data.category || 'announcement');

    const usersSnap = await db.collection('users').limit(500).get();
    const tasks: Promise<unknown>[] = [];
    let sentCount = 0;

    for (const userDoc of usersSnap.docs) {
      const uid = userDoc.id;
      const u = userDoc.data();
      const prefs = (u.notificationPrefs || {}) as Prefs;
      if (isQuietInIst(prefs)) continue;
      if (targetDistrict && norm(String(u.district || '')) !== targetDistrict) continue;

      const notifRef = db.doc(`notifications/vp_ann_${annId.slice(0, 16)}_${uid.slice(0, 12)}`);
      sentCount += 1;
      tasks.push(
        notifRef
          .set(
            {
              userId: uid,
              title,
              body,
              type: category === 'partner_update' ? 'partner' : 'fun',
              targetScreen: 'home',
              targetId: annId,
              read: false,
              createdAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          )
          .catch(() => undefined)
      );
    }

    await Promise.all(tasks);
    await event.data?.ref
      .update({ sentCount, updatedAt: FieldValue.serverTimestamp() })
      .catch(() => undefined);
  }
);

function parseIstBookingStartMs(dateStr?: string, timeStr?: string): number | null {
  if (!dateStr || !timeStr) return null;
  const parsed = Date.parse(`${dateStr.trim()}T${timeStr.trim()}:00+05:30`);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * 7. Attendance Reminder & Automatic No-Show Detector:
 * Runs every 5 minutes. Sends 30m pre-meeting check-in reminders and flags
 * confirmed bookings missing partner check-in past the configured grace period.
 * Strictly exempts customer cancellations, active SOS emergencies, and already checked-in partners.
 */
export const monitorBookingAttendanceAndNoShow = onSchedule(
  {
    schedule: 'every 5 minutes',
    timeZone: 'Asia/Kolkata',
  },
  async () => {
    const nowMs = Date.now();
    const settingsSnap = await db.doc('settings/platform').get().catch(() => null);
    const graceMinutes = Math.max(
      5,
      Math.min(120, Number(settingsSnap?.data()?.noShowGraceMinutes || 15))
    );

    const [confirmedSnap, sosSnap] = await Promise.all([
      db.collection('bookings').where('status', '==', 'confirmed').limit(200).get(),
      db.collection('sos_alerts').where('status', '!=', 'resolved').limit(50).get(),
    ]);

    const activeSosBookingIds = new Set<string>();
    const activeSosUserIds = new Set<string>();
    sosSnap.docs.forEach((d) => {
      const s = d.data();
      if (s.bookingId) activeSosBookingIds.add(String(s.bookingId));
      if (s.userId) activeSosUserIds.add(String(s.userId));
    });

    const tasks: Promise<unknown>[] = [];

    for (const bookDoc of confirmedSnap.docs) {
      const b = bookDoc.data();
      const bookingId = bookDoc.id;
      const startMs = parseIstBookingStartMs(String(b.date || ''), String(b.startTime || ''));
      if (!startMs) continue;

      const customerId = String(b.customerId || '');
      const partnerId = String(b.partnerId || '');

      // A. Pre-meeting 30-min check-in reminder
      if (
        !b.reminder30Sent &&
        startMs - nowMs > 0 &&
        startMs - nowMs <= 35 * 60_000
      ) {
        tasks.push(
          bookDoc.ref
            .update({ reminder30Sent: true, updatedAt: FieldValue.serverTimestamp() })
            .then(() =>
              Promise.all([
                customerId
                  ? db.doc(`notifications/vp_rem30_cust_${bookingId.slice(0, 18)}`).set(
                      {
                        userId: customerId,
                        title: 'Outing starting soon',
                        body: `Your outing with ${String(b.partnerName || 'Partner')} starts at ${String(b.startTime || '')} (${String(b.meetingPlace || 'meeting spot')}).`,
                        type: 'booking',
                        targetScreen: 'bookings',
                        targetId: bookingId,
                        read: false,
                        createdAt: FieldValue.serverTimestamp(),
                      },
                      { merge: true }
                    )
                  : Promise.resolve(),
                partnerId
                  ? db.doc(`notifications/vp_rem30_part_${bookingId.slice(0, 18)}`).set(
                      {
                        userId: partnerId,
                        title: 'Check-in opens soon',
                        body: `Remember to tap "Check in at spot" for your ${String(b.startTime || '')} booking with ${String(b.customerName || 'Customer')}.`,
                        type: 'booking',
                        targetScreen: 'bookings',
                        targetId: bookingId,
                        read: false,
                        createdAt: FieldValue.serverTimestamp(),
                      },
                      { merge: true }
                    )
                  : Promise.resolve(),
              ])
            )
            .catch(() => undefined)
        );
      }

      // B. Automatic No-Show verification trigger after grace window
      if (b.cancelledBy === 'customer' || b.disputeFrozen) continue;
      if (b.partnerCheckedInAt || b.arrivedPartner) continue;
      if (b.noShowStatus && b.noShowStatus !== 'none') continue;
      if (
        activeSosBookingIds.has(bookingId) ||
        activeSosUserIds.has(partnerId) ||
        activeSosUserIds.has(customerId)
      ) {
        continue;
      }

      const deadlineMs = startMs + graceMinutes * 60_000;
      if (nowMs < deadlineMs) continue;

      tasks.push(
        db
          .runTransaction(async (tx) => {
            const fresh = await tx.get(bookDoc.ref);
            const fb = fresh.data() || {};
            if (
              fb.status !== 'confirmed' ||
              fb.partnerCheckedInAt ||
              fb.arrivedPartner ||
              (fb.noShowStatus && fb.noShowStatus !== 'none')
            ) {
              return;
            }
            const reason = `Partner missed scheduled check-in past ${graceMinutes}-minute grace window.`;
            tx.update(bookDoc.ref, {
              noShowStatus: 'no_show_pending',
              noShowDetectedAt: nowMs,
              noShowReason: reason,
              updatedAt: FieldValue.serverTimestamp(),
            });

            if (customerId) {
              tx.set(
                db.doc(`notifications/vp_ns_cust_${bookingId.slice(0, 18)}`),
                {
                  userId: customerId,
                  title: 'Partner No-Show Detected',
                  body: 'Your partner did not attend the scheduled booking. Full refund review is underway.',
                  type: 'refund',
                  targetScreen: 'bookings',
                  targetId: bookingId,
                  read: false,
                  createdAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
              );
            }
            if (partnerId) {
              tx.set(
                db.doc(`notifications/vp_ns_part_${bookingId.slice(0, 18)}`),
                {
                  userId: partnerId,
                  title: 'Missed Scheduled Booking',
                  body: 'You missed your scheduled booking. Your attendance record requires review.',
                  type: 'booking',
                  targetScreen: 'bookings',
                  targetId: bookingId,
                  read: false,
                  createdAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
              );
            }
            tx.set(
              db.doc(`admin_profile_activity/vp_ns_adm_${bookingId.slice(0, 18)}`),
              {
                userId: partnerId || bookingId,
                displayName: String(b.partnerName || 'Partner').slice(0, 80),
                photoURL: '',
                photoThumb: '',
                eventType: 'booking_status',
                title: 'Partner No-Show Reported',
                summary: 'A partner no-show has been reported. Review the booking.',
                changedFields: [bookingId, 'no_show_pending'],
                completionPercent: 100,
                completionMissing: [],
                district: String(b.district || '').slice(0, 60),
                city: String(b.city || '').slice(0, 60),
                locationPermitted: false,
                approxLat: null,
                approxLng: null,
                languages: [],
                interests: [],
                emergencyContact: null,
                accountCreatedAt: null,
                profileUpdatedAt: FieldValue.serverTimestamp(),
                dedupKey: `vp_ns_adm_${bookingId.slice(0, 18)}`,
                read: false,
                source: 'backend',
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          })
          .catch(() => undefined)
      );
    }

    await Promise.all(tasks);
  }
);

/**
 * 7. Companion Rating Aggregation:
 * Recomputes ratingAvg & ratingCount on partners/{toUid} and users/{toUid} whenever a review is created,
 * and notifies the reviewed companion/user.
 */
export const onReviewCreatedAggregate = onDocumentCreated('reviews/{reviewId}', async (event) => {
  const data = event.data?.data() as Record<string, unknown> | undefined;
  if (!data) return;

  const toUid = String(data.toUid || '').trim();
  const fromName = String(data.fromName || 'VeloPal Member').trim();
  const bookingId = String(data.bookingId || '').trim();
  const rating = Math.min(5, Math.max(1, Math.round(Number(data.rating || 5))));
  if (!toUid) return;

  const snap = await db.collection('reviews').where('toUid', '==', toUid).get();
  let total = 0;
  let count = 0;
  let partnerTotal = 0;
  let partnerCount = 0;

  for (const d of snap.docs) {
    const r = d.data();
    const val = Number(r.rating);
    if (!Number.isFinite(val) || val < 1 || val > 5) continue;
    total += val;
    count += 1;
    if (!r.role || r.role === 'customer_to_partner') {
      partnerTotal += val;
      partnerCount += 1;
    }
  }

  const avg = count > 0 ? Math.round((total / count) * 10) / 10 : 0;
  const partnerAvg = partnerCount > 0 ? Math.round((partnerTotal / partnerCount) * 10) / 10 : avg;

  await db
    .doc(`users/${toUid}`)
    .set(
      {
        ratingAvg: avg,
        ratingCount: count,
        flaggedLowRating: count >= 3 && avg < 3.5,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    )
    .catch(() => undefined);

  const partnerRef = db.doc(`partners/${toUid}`);
  const partnerSnap = await partnerRef.get().catch(() => null);
  if (partnerSnap?.exists) {
    await partnerRef
      .update({
        ratingAvg: partnerAvg,
        ratingCount: partnerCount > 0 ? partnerCount : count,
        updatedAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
  }

  await db
    .doc(`notifications/vp_rev_${event.params.reviewId.slice(0, 24)}`)
    .set(
      {
        userId: toUid,
        title: `New ${rating}★ review received`,
        body: sanitizePushText(`${fromName} left a ${rating}-star review on your completed outing.`),
        type: 'booking',
        targetScreen: data.role === 'customer_to_partner' ? 'partner_dashboard' : 'bookings',
        targetId: bookingId,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    )
    .catch(() => undefined);
});

// ---------- 8. Emergency SOS High-Priority Push & 20s x 30 Repeat Scheduler ----------

const SOS_PUSH_INTERVAL_MS = 20_000;
const SOS_PUSH_MAX_ATTEMPTS = 30;
const SOS_TRIGGER_LOOP_LIMIT = 20;

interface AdminTokenEntry {
  ref: DocumentReference;
  token: string;
}

async function resolveAdminTokenEntries(): Promise<AdminTokenEntry[]> {
  const adminUids = new Set<string>();
  try {
    const authUser = await getAuth().getUserByEmail(ADMIN_EMAIL);
    if (authUser?.uid) adminUids.add(authUser.uid);
  } catch {
    // fallback to private profile lookup if user record lookup fails
  }

  try {
    const privSnap = await db.collectionGroup('private').where('email', '==', ADMIN_EMAIL).get();
    privSnap.docs.forEach((d) => {
      const uid = d.ref.parent.parent?.id;
      if (uid) adminUids.add(uid);
    });
  } catch {
    // ignore if collectionGroup index is not deployed yet
  }

  const seenTokens = new Set<string>();
  const entries: AdminTokenEntry[] = [];
  for (const uid of adminUids) {
    const devicesSnap = await db.collection(`users/${uid}/devices`).get().catch(() => null);
    if (!devicesSnap) continue;
    for (const d of devicesSnap.docs) {
      const token = String(d.data().token || '').trim();
      if (!token || seenTokens.has(token)) continue;
      seenTokens.add(token);
      entries.push({ ref: d.ref, token });
    }
  }
  return entries;
}

function buildSosMulticastCopy(
  alertId: string,
  data: Record<string, unknown>,
  attempt: number
): { title: string; body: string; tag: string; url: string } {
  const safeName = sanitizePushText(String(data.name || 'VeloPal Member')) || 'VeloPal Member';
  const loc = sanitizePushText(String(data.city || data.district || ''));
  const roleLabel = String(data.role || 'customer') === 'partner' ? 'Partner' : 'Customer';
  const suffix = attempt > 1 ? ` (Alert #${attempt})` : '';
  const body = loc
    ? `${safeName} (${roleLabel}) in ${loc} triggered SOS! Tap to respond${suffix}.`
    : `${safeName} (${roleLabel}) triggered SOS! Tap to respond${suffix}.`;
  return {
    title: 'SOS EMERGENCY',
    body: sanitizePushText(body),
    tag: `vp-sos-${alertId}`,
    url: `/?notif=admin_sos_reports&alertId=${encodeURIComponent(alertId)}`,
  };
}

async function sendSosMulticastToAdmins(
  alertId: string,
  data: Record<string, unknown>,
  attempt: number
): Promise<boolean> {
  const tokenEntries = await resolveAdminTokenEntries();
  if (tokenEntries.length === 0) return false;

  const copy = buildSosMulticastCopy(alertId, data, attempt);
  const response = await messaging.sendEachForMulticast({
    tokens: tokenEntries.map((e) => e.token),
    notification: {
      title: copy.title,
      body: copy.body,
    },
    data: {
      type: 'sos',
      targetScreen: 'admin_sos_reports',
      targetId: alertId,
      alertId,
      attempt: String(attempt),
      url: copy.url,
    },
    android: {
      priority: 'high',
      ttl: SOS_PUSH_INTERVAL_MS,
    },
    apns: {
      headers: {
        'apns-priority': '10',
      },
      payload: {
        aps: {
          sound: 'default',
          contentAvailable: true,
        },
      },
    },
    webpush: {
      headers: {
        Urgency: 'high',
        TTL: '20',
      },
      fcmOptions: {
        link: copy.url,
      },
      notification: {
        title: copy.title,
        body: copy.body,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: copy.tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [400, 100, 400, 100, 500, 100, 400],
      },
    },
  });

  const invalidCodes = new Set([
    'messaging/invalid-registration-token',
    'messaging/registration-token-not-registered',
  ]);
  const cleanup: Promise<unknown>[] = [];
  response.responses.forEach((res, idx) => {
    if (!res.success && invalidCodes.has(res.error?.code || '')) {
      cleanup.push(tokenEntries[idx].ref.delete().catch(() => undefined));
    }
  });
  if (cleanup.length > 0) await Promise.all(cleanup);
  return response.successCount > 0;
}

const sleepMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const onSosAlertCreatedPush = onDocumentCreated(
  {
    document: 'sos_alerts/{alertId}',
    timeoutSeconds: 540,
  },
  async (event) => {
    const initialData = event.data?.data() as Record<string, unknown> | undefined;
    if (!initialData) return;
    if (String(initialData.status || 'active') !== 'active') return;

    const alertId = event.params.alertId;
    const alertRef = db.doc(`sos_alerts/${alertId}`);

    await sendSosMulticastToAdmins(alertId, initialData, 1);
    await alertRef
      .set(
        {
          pushAttemptCount: 1,
          lastPushAtMs: Date.now(),
        },
        { merge: true }
      )
      .catch(() => undefined);

    for (let attempt = 2; attempt <= SOS_TRIGGER_LOOP_LIMIT; attempt++) {
      await sleepMs(SOS_PUSH_INTERVAL_MS);
      const freshSnap = await alertRef.get().catch(() => null);
      if (!freshSnap?.exists) break;
      const fresh = freshSnap.data() as Record<string, unknown>;
      if (String(fresh.status || '') !== 'active') break;
      const currentCount = Number(fresh.pushAttemptCount || 0);
      if (currentCount >= SOS_PUSH_MAX_ATTEMPTS) break;

      await sendSosMulticastToAdmins(alertId, fresh, currentCount + 1);
      await alertRef
        .set(
          {
            pushAttemptCount: currentCount + 1,
            lastPushAtMs: Date.now(),
          },
          { merge: true }
        )
        .catch(() => undefined);
    }
  }
);

export const repeatUnacknowledgedSosPush = onSchedule(
  {
    schedule: 'every 1 minutes',
    timeoutSeconds: 120,
  },
  async () => {
    const processTick = async () => {
      const snap = await db
        .collection('sos_alerts')
        .where('status', '==', 'active')
        .limit(20)
        .get()
        .catch(() => null);
      if (!snap || snap.empty) return;

      const now = Date.now();
      const tasks: Promise<unknown>[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data() as Record<string, unknown>;
        const attempts = Number(d.pushAttemptCount || 0);
        const lastMs = Number(d.lastPushAtMs || 0);
        if (attempts >= SOS_PUSH_MAX_ATTEMPTS) continue;
        if (now - lastMs < SOS_PUSH_INTERVAL_MS - 1500) continue;

        const nextAttempt = attempts + 1;
        tasks.push(
          sendSosMulticastToAdmins(docSnap.id, d, nextAttempt).then(() =>
            docSnap.ref
              .set(
                {
                  pushAttemptCount: nextAttempt,
                  lastPushAtMs: Date.now(),
                },
                { merge: true }
              )
              .catch(() => undefined)
          )
        );
      }
      await Promise.all(tasks);
    };

    await processTick();
    await sleepMs(SOS_PUSH_INTERVAL_MS);
    await processTick();
    await sleepMs(SOS_PUSH_INTERVAL_MS);
    await processTick();
  }
);




