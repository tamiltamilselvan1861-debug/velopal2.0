import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

initializeApp();

const db = getFirestore();
const messaging = getMessaging();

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
    title: 'Hey! A new partner just joined near you!',
    body: 'Someone new is waiting to connect!',
  },
  {
    title: 'Your next fun connection might be nearby!',
    body: 'Open VeloPal for coffee, city walks & good vibes.',
  },
  {
    title: 'Someone new is waiting to connect!',
    body: 'Check out verified pals active around you.',
  },
  {
    title: 'New partners are joining around your location!',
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
  type: 'partner' | 'system';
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
    const title = sanitizePushText(String(data.title || (isSos ? 'EMERGENCY SOS' : 'VeloPal')));
    const body = sanitizePushText(String(data.body || 'Open VeloPal to check your update.'));
    const targetScreen = String(data.targetScreen || (isSos ? 'admin_sos_reports' : 'notifications'));
    const targetId = String(data.targetId || '');
    const tag =
      type === 'chat' && targetId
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
        notifId: event.params.notifId,
      },
      webpush: {
        headers: {
          Urgency: isSos ? 'high' : 'normal',
          TTL: isSos ? '300' : '86400',
        },
        notification: {
          title,
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/badge-96.png',
          tag,
          renotify: true,
          requireInteraction: isSos,
          vibrate: isSos ? [300, 120, 300, 120, 400] : [60, 40, 60],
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
        ? 'New partners are joining around your location!'
        : 'Hey! A new partner just joined near you!';
    const body =
      matchedKind === 'location' && approxKm
        ? `Your next fun connection might be nearby (~${approxKm} km away)!`
        : `Someone new is waiting to connect in ${cityDisplay}!`;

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
            type: 'system',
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
  | 'emergency_updated';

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
  const checks: Array<{ ok: boolean; label: string }> = [
    { ok: Boolean(String(data.displayName || '').trim().length >= 2), label: 'Full name' },
    { ok: Boolean(String(data.photoThumb || data.photoURL || '').trim()), label: 'Profile photo' },
    { ok: Boolean(String(data.phone || '').replace(/\D/g, '').length >= 10), label: 'Phone number' },
    { ok: Boolean(String(data.dob || '').trim()), label: 'Date of birth' },
    { ok: Boolean(String(data.district || '').trim() && String(data.city || '').trim()), label: 'District & city' },
    { ok: Boolean(String(data.bio || '').trim().length >= 10), label: 'Short bio' },
    { ok: Array.isArray(data.languages) && data.languages.length > 0, label: 'Languages' },
    { ok: Boolean(ec && String(ec.name || '').trim() && String(ec.phone || '').trim()), label: 'Emergency contact' },
  ];
  const done = checks.filter((c) => c.ok).length;
  return {
    percent: Math.round((done / checks.length) * 100),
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

