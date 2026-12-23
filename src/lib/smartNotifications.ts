import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { getDistrictCoords } from '../constants/tamilNadu';
import { haversineDistanceMeters } from '../utils/logic';
import { DEFAULT_NOTIFICATION_PREFS, isInQuietHours } from './sound';
import { showSystemNotification } from './push';
import type { NotificationPrefs, PartnerListing, PreferredLanguage, UserProfile } from '../types';

export const NEARBY_RADIUS_OPTIONS_KM = [5, 10, 25, 50] as const;
export const DAILY_SMART_LIMIT_OPTIONS = [1, 2, 3, 5] as const;
export const COMEBACK_THRESHOLD_MS = 48 * 60 * 60 * 1000; // 48 hours
export const LAST_ACTIVE_THROTTLE_MS = 15 * 60 * 1000; // 15 minutes

export const FUN_NOTIFICATION_MESSAGES = [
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
] as const;

export type NotificationCategory =
  | 'all'
  | 'unread'
  | 'bookings'
  | 'partner'
  | 'approvals'
  | 'payments'
  | 'support'
  | 'fun';

export function classifyNotificationCategory(n: {
  type?: string;
  targetScreen?: string;
  title?: string;
  body?: string;
}): Exclude<NotificationCategory, 'all' | 'unread'> {
  const t = (n.type || '').toLowerCase();
  const s = (n.targetScreen || '').toLowerCase();
  const text = `${n.title || ''} ${n.body || ''}`.toLowerCase();

  if (t === 'support' || t === 'sos' || s === 'support' || s === 'admin_support' || s === 'emergency' || s === 'admin_sos_reports') {
    return 'support';
  }
  if (t === 'approval' || text.includes('approved') || text.includes('rejected') || text.includes('revoked')) {
    if (t === 'payment' || s === 'partner_wallet') return 'payments';
    if (t === 'approval' || s === 'partner_verification' || s === 'partner_dashboard' || text.includes('verification') || text.includes('partner')) {
      return 'approvals';
    }
  }
  if (t === 'payment' || t === 'refund' || s === 'partner_wallet' || s === 'receipts') return 'payments';
  if (t === 'booking' || t === 'chat' || s === 'bookings' || s === 'chat') return 'bookings';
  if (t === 'partner' || s === 'partner_dashboard' || s === 'partner_verification') return 'partner';
  if (t === 'fun' || t === 'system') return 'fun';
  return 'fun';
}

export function resolveNotificationRoute(n: {
  type?: string;
  targetScreen?: string;
  targetId?: string;
}): { tab?: 'home' | 'bookings' | 'chat' | 'profile'; subPage?: string | null; bookingId?: string } {
  const screen = (n.targetScreen || '').toLowerCase();
  if (screen === 'bookings') return { tab: 'bookings', subPage: null, bookingId: n.targetId || undefined };
  if (screen === 'chat') return { tab: 'chat', subPage: null, bookingId: n.targetId || undefined };
  if (screen === 'support') return { subPage: 'support' };
  if (screen === 'receipts') return { subPage: 'receipts' };
  if (screen === 'emergency') return { subPage: 'emergency' };
  if (screen === 'partner_dashboard') return { subPage: 'partner_dashboard' };
  if (screen === 'partner_verification') return { subPage: 'partner_verification' };
  if (screen === 'partner_wallet') return { subPage: 'partner_wallet' };
  if (screen === 'profile_edit') return { subPage: 'profile_edit' };
  if (screen === 'settings') return { subPage: 'settings' };
  if (screen === 'admin_analytics') return { subPage: 'admin_analytics' };
  if (screen === 'admin_reviews') return { subPage: 'admin_reviews' };
  if (screen === 'admin_support') return { subPage: 'admin_support' };
  if (screen === 'admin_qr_history') return { subPage: 'admin_qr_history' };
  if (screen === 'admin_payments') return { subPage: 'admin_payments' };
  if (screen === 'admin_refunds') return { subPage: 'admin_refunds' };
  if (screen === 'admin_sos_reports') return { subPage: 'admin_sos_reports' };
  if (screen === 'home') return { tab: 'home', subPage: null };

  switch ((n.type || '').toLowerCase()) {
    case 'support':
      return { subPage: 'support' };
    case 'sos':
      return { subPage: 'emergency' };
    case 'booking':
    case 'refund':
      return { tab: 'bookings', subPage: null, bookingId: n.targetId || undefined };
    case 'chat':
      return { tab: 'chat', subPage: null, bookingId: n.targetId || undefined };
    case 'payment':
      return { tab: 'bookings', subPage: null, bookingId: n.targetId || undefined };
    case 'approval':
    case 'partner':
      return { tab: 'home', subPage: null };
    default:
      return { tab: 'home', subPage: null };
  }
}

export const COMEBACK_REMINDER_MESSAGE = {
  title: "Hey! VeloPal misses your visits. Come check what's new!",
  body: 'New partners and activities are waiting around your area.',
} as const;

const LOCATION_ALIASES: Record<string, string> = {
  villupuram: 'viluppuram',
  villuppuram: 'viluppuram',
  trichy: 'tiruchirappalli',
  kanyakumari: 'kanniyakumari',
  tuticorin: 'thoothukudi',
  ooty: 'nilgiris',
};

export function normalizeLocationName(raw?: string): string {
  const cleaned = (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return LOCATION_ALIASES[cleaned] || cleaned;
}

export function getDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildSmartDedupKey(kind: 'nearby' | 'location' | 'fun' | 'reminder', refId: string, dateKey = getDateKey()): string {
  const safeRef = (refId || 'all').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36);
  return `vp_${kind}_${safeRef}_${dateKey}`;
}

export function pickFunNotificationMessage(seed = 0): { title: string; body: string } {
  const idx = Math.abs(Math.floor(seed)) % FUN_NOTIFICATION_MESSAGES.length;
  return FUN_NOTIFICATION_MESSAGES[idx];
}

export interface NearbyMatchResult {
  matched: boolean;
  reason: 'city' | 'district' | 'distance' | 'none';
  distanceKm?: number;
}

/**
 * Pure location matcher supporting ALL Tamil Nadu cities & districts (including Villupuram)
 * plus optional Haversine distance-based matching from user's permitted coordinates.
 */
export function matchPartnerToUser(
  user: {
    uid: string;
    district?: string;
    city?: string;
    approxLat?: number;
    approxLng?: number;
    notificationPrefs?: Partial<NotificationPrefs>;
  },
  partner: {
    uid: string;
    district: string;
    city: string;
    approved: boolean;
    available: boolean;
    lat?: number;
    lng?: number;
  },
  selectedDistrict?: string,
  selectedCity?: string
): NearbyMatchResult {
  if (!partner.approved || !partner.available) return { matched: false, reason: 'none' };
  if (partner.uid === user.uid) return { matched: false, reason: 'none' };

  const prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...(user.notificationPrefs || {}) };

  const targetDistrict = normalizeLocationName(selectedDistrict || user.district);
  const targetCity = normalizeLocationName(selectedCity || user.city);
  const pDistrict = normalizeLocationName(partner.district);
  const pCity = normalizeLocationName(partner.city);

  if (prefs.nearbyPartners !== false) {
    if (targetCity && pCity && targetCity === pCity && (!targetDistrict || targetDistrict === pDistrict)) {
      return { matched: true, reason: 'city' };
    }
    if (targetDistrict && pDistrict && targetDistrict === pDistrict) {
      return { matched: true, reason: 'district' };
    }
  }

  if (
    prefs.locationBased !== false &&
    typeof user.approxLat === 'number' &&
    typeof user.approxLng === 'number' &&
    Number.isFinite(user.approxLat) &&
    Number.isFinite(user.approxLng)
  ) {
    const pCoords =
      typeof partner.lat === 'number' && typeof partner.lng === 'number'
        ? { lat: partner.lat, lng: partner.lng }
        : getDistrictCoords(partner.district);
    const meters = haversineDistanceMeters(user.approxLat, user.approxLng, pCoords.lat, pCoords.lng);
    const distanceKm = Math.round((meters / 1000) * 10) / 10;
    const radiusKm = Math.max(1, Math.min(200, prefs.nearbyRadiusKm || 25));
    if (distanceKm <= radiusKm) {
      return { matched: true, reason: 'distance', distanceKm };
    }
  }

  return { matched: false, reason: 'none' };
}

export function canSendSmartNotification(
  kind: 'nearby' | 'location' | 'fun' | 'reminder',
  prefs: Partial<NotificationPrefs> | undefined,
  dailyCountSent: number,
  alreadySentKeys: Set<string>,
  dedupKey: string,
  now = new Date()
): { allowed: boolean; reason?: string } {
  const merged = { ...DEFAULT_NOTIFICATION_PREFS, ...(prefs || {}) };

  if (alreadySentKeys.has(dedupKey)) {
    return { allowed: false, reason: 'duplicate' };
  }
  if (isInQuietHours(merged, now)) {
    return { allowed: false, reason: 'quiet_hours' };
  }
  if (kind === 'nearby' && merged.nearbyPartners === false) {
    return { allowed: false, reason: 'disabled' };
  }
  if (kind === 'location' && merged.locationBased === false) {
    return { allowed: false, reason: 'disabled' };
  }
  if (kind === 'fun' && merged.funUpdates === false) {
    return { allowed: false, reason: 'disabled' };
  }
  if (kind === 'reminder' && merged.reminders === false) {
    return { allowed: false, reason: 'disabled' };
  }

  const maxDaily = Math.max(1, Math.min(10, merged.maxDailySmart || 3));
  if (dailyCountSent >= maxDaily) {
    return { allowed: false, reason: 'frequency_limit' };
  }

  return { allowed: true };
}

function getLocalLedgerKey(uid: string): string {
  return `vp_smart_notif_ledger_${uid}`;
}

function readLocalLedger(uid: string): { date: string; count: number; keys: string[] } {
  const today = getDateKey();
  try {
    const raw = localStorage.getItem(getLocalLedgerKey(uid));
    if (!raw) return { date: today, count: 0, keys: [] };
    const parsed = JSON.parse(raw) as { date?: string; count?: number; keys?: string[] };
    if (parsed.date !== today) {
      return { date: today, count: 0, keys: [] };
    }
    return {
      date: today,
      count: Number(parsed.count || 0),
      keys: Array.isArray(parsed.keys) ? parsed.keys.slice(-60) : [],
    };
  } catch {
    return { date: today, count: 0, keys: [] };
  }
}

function writeLocalLedger(uid: string, ledger: { date: string; count: number; keys: string[] }): void {
  try {
    localStorage.setItem(getLocalLedgerKey(uid), JSON.stringify(ledger));
  } catch {
    // ignore storage limits
  }
}

/**
 * Throttled lastActiveAt update so the backend reminder scheduler knows inactive users
 * without burning Firestore writes.
 */
export async function touchUserLastActive(uid: string): Promise<void> {
  const throttleKey = `vp_last_active_write_${uid}`;
  try {
    const last = Number(localStorage.getItem(throttleKey) || 0);
    if (Date.now() - last < LAST_ACTIVE_THROTTLE_MS) return;
    localStorage.setItem(throttleKey, String(Date.now()));
    await updateDoc(doc(db, 'users', uid), {
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

/**
 * Saves approximate (~1 km rounded) coordinates ONLY after user taps/grants location permission.
 * Never stores or broadcasts exact home address coordinates.
 */
export async function syncPermittedApproxLocation(uid: string): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { ok: false, error: 'Location is unavailable on this device.' };
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const approxLat = Math.round(pos.coords.latitude * 100) / 100;
          const approxLng = Math.round(pos.coords.longitude * 100) / 100;
          await updateDoc(doc(db, 'users', uid), {
            approxLat,
            approxLng,
            locationUpdatedAt: serverTimestamp(),
          });
          resolve({ ok: true });
        } catch {
          resolve({ ok: false, error: 'Could not save approximate location.' });
        }
      },
      (err) => {
        resolve({
          ok: false,
          error:
            err.code === err.PERMISSION_DENIED
              ? 'Location blocked. Allow Location in Permissions Center to enable distance alerts.'
              : 'Could not read your location right now.',
        });
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 120000 }
    );
  });
}

async function emitDeduplicatedSmartNotif(params: {
  uid: string;
  kind: 'nearby' | 'location' | 'fun' | 'reminder';
  dedupKey: string;
  title: string;
  body: string;
  lang?: PreferredLanguage;
  onForegroundToast?: (title: string, body: string) => void;
}): Promise<boolean> {
  try {
    await setDoc(doc(db, 'notifications', params.dedupKey), {
      userId: params.uid,
      title: params.title,
      body: params.body,
      type:
        params.kind === 'nearby' || params.kind === 'location'
          ? 'partner'
          : params.kind === 'fun'
          ? 'fun'
          : 'system',
      targetScreen: 'home',
      targetId: '',
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Doc already exists (dedup) or offline — skip cleanly
    return false;
  }

  void showSystemNotification(params.title, params.body, {
    tag: params.dedupKey,
    targetScreen: 'home',
  });
  params.onForegroundToast?.(params.title, params.body);
  return true;
}

/**
 * Real-time client-side nearby & distance partner watcher (works on free Spark plan
 * even when Cloud Functions are not deployed). Deduplicates via local ledger +
 * deterministic Firestore doc IDs.
 */
export function startNearbyPartnerWatcher(params: {
  userProfileRef: { current: UserProfile | null };
  selectedDistrictRef: { current: string };
  selectedCityRef: { current: string };
  uid: string;
  onNotify?: (title: string, body: string) => void;
}): () => void {
  let initialLoad = true;
  const knownAvailableIds = new Set<string>();

  const q = query(
    collection(db, 'partners'),
    where('approved', '==', true),
    where('available', '==', true),
    limit(40)
  );

  return onSnapshot(
    q,
    (snap) => {
      if (initialLoad) {
        snap.docs.forEach((d) => knownAvailableIds.add(d.id));
        initialLoad = false;
        return;
      }
      const user = params.userProfileRef.current;
      if (!user) return;

      snap.docChanges().forEach((chg) => {
        if (chg.type !== 'added') return;
        const pid = chg.doc.id;
        if (knownAvailableIds.has(pid)) return;
        knownAvailableIds.add(pid);

        const partner = { uid: pid, ...(chg.doc.data() as Omit<PartnerListing, 'uid'>) };
        const match = matchPartnerToUser(
          user,
          partner,
          params.selectedDistrictRef.current,
          params.selectedCityRef.current
        );
        if (!match.matched) return;

        const kind: 'nearby' | 'location' = match.reason === 'distance' ? 'location' : 'nearby';
        const dedupKey = buildSmartDedupKey(kind, `${user.uid.slice(0, 8)}_${pid}`);
        const ledger = readLocalLedger(user.uid);
        const gate = canSendSmartNotification(
          kind,
          user.notificationPrefs,
          ledger.count,
          new Set(ledger.keys),
          dedupKey
        );
        if (!gate.allowed) return;

        const cityOrDist = partner.city || partner.district || 'your area';
        const copy =
          kind === 'location'
            ? {
                title: 'New partners are joining around your location!',
                body:
                  typeof match.distanceKm === 'number'
                    ? `Your next VeloPal partner might be nearby (~${Math.max(1, Math.round(match.distanceKm))} km away)!`
                    : 'Your next VeloPal partner might be nearby!',
              }
            : {
                title: `${cityOrDist} users! Someone new is available on VeloPal!`,
                body: `Hey! New VeloPal partners just joined near you in ${cityOrDist}. Come check them out!`,
              };

        ledger.count += 1;
        ledger.keys.push(dedupKey);
        writeLocalLedger(user.uid, ledger);

        void emitDeduplicatedSmartNotif({
          uid: user.uid,
          kind,
          dedupKey,
          title: copy.title,
          body: copy.body,
          lang: user.preferredLanguage,
          onForegroundToast: params.onNotify,
        });
      });
    },
    () => {
      // Ignore permission/offline errors silently
    }
  );
}

/**
 * Checks if returning user has been away >= 48 hours and triggers a friendly
 * comeback reminder respecting preferences, quiet hours, dedup & daily limit.
 */
export async function checkComebackReminder(
  user: UserProfile,
  onNotify?: (title: string, body: string) => void
): Promise<void> {
  const lastMs = user.lastActiveAt?.toMillis?.() || 0;
  if (!lastMs) return;
  if (Date.now() - lastMs < COMEBACK_THRESHOLD_MS) return;

  const dedupKey = buildSmartDedupKey('reminder', user.uid.slice(0, 12));
  const ledger = readLocalLedger(user.uid);
  const gate = canSendSmartNotification(
    'reminder',
    user.notificationPrefs,
    ledger.count,
    new Set(ledger.keys),
    dedupKey
  );
  if (!gate.allowed) return;

  ledger.count += 1;
  ledger.keys.push(dedupKey);
  writeLocalLedger(user.uid, ledger);

  await emitDeduplicatedSmartNotif({
    uid: user.uid,
    kind: 'reminder',
    dedupKey,
    title: COMEBACK_REMINDER_MESSAGE.title,
    body: COMEBACK_REMINDER_MESSAGE.body,
    lang: user.preferredLanguage,
    onForegroundToast: onNotify,
  });
}
