import { doc, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { computeProfileCompleteness } from '../utils/logic';
import type {
  AdminProfileActivityEvent,
  EmergencyContact,
  ProfileActivityEventType,
  SubPage,
  UserProfile,
} from '../types';

export interface ProfileSnapshotLike {
  uid: string;
  displayName?: string;
  photoURL?: string;
  photoThumb?: string;
  phone?: string;
  dob?: string;
  gender?: string;
  bio?: string;
  languages?: string[];
  interests?: string[];
  district?: string;
  city?: string;
  approxLat?: number | null;
  approxLng?: number | null;
  preferredLanguage?: string;
  emergencyContact?: EmergencyContact | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DetectedProfileActivity {
  eventType: ProfileActivityEventType;
  title: string;
  summary: string;
  changedFields: string[];
  completionPercent: number;
  completionMissing: string[];
  dedupKey: string;
}

const IGNORED_ACTIVITY_KEYS = new Set([
  'lastActiveAt',
  'updatedAt',
  'locationUpdatedAt',
  'notificationPrefs',
  'soundPrefs',
  'ratingAvg',
  'ratingCount',
  'flaggedLowRating',
  'blocked',
  'blockedReason',
  'partnerStatus',
  'verifiedName',
]);

export function normalizeStringArray(arr?: string[]): string[] {
  if (!Array.isArray(arr)) return [];
  return [...new Set(arr.map((s) => String(s || '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
}

function sameStringArray(a?: string[], b?: string[]): boolean {
  const na = normalizeStringArray(a);
  const nb = normalizeStringArray(b);
  if (na.length !== nb.length) return false;
  return na.every((v, i) => v === nb[i]);
}

function sameEmergencyContact(a?: EmergencyContact | null, b?: EmergencyContact | null): boolean {
  const aa = a || null;
  const bb = b || null;
  if (!aa && !bb) return true;
  if (!aa || !bb) return false;
  return (
    (aa.name || '').trim() === (bb.name || '').trim() &&
    (aa.phone || '').trim() === (bb.phone || '').trim() &&
    (aa.relation || '').trim() === (bb.relation || '').trim()
  );
}

/**
 * Deterministic event ID for atomic duplicate prevention across client & Cloud Function triggers.
 * Uses a 2-minute bucket + event type + changed fields hash so retries/dual-writes collapse cleanly.
 */
export function buildProfileActivityDedupKey(
  userId: string,
  eventType: ProfileActivityEventType,
  changedFields: string[],
  timestampMs = Date.now()
): string {
  const bucket = Math.floor(timestampMs / 120_000); // 2-minute window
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

export function buildProfileActivityTitle(eventType: ProfileActivityEventType): string {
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
    case 'partner_profile_edited':
      return 'Partner edited profile or listing.';
    case 'booking_created':
      return 'New booking request created.';
    case 'booking_status':
      return 'Booking status updated.';
    case 'booking_cancelled':
      return 'Booking cancelled by member.';
    case 'payment_submitted':
      return 'New payment proof submitted.';
    case 'payment_verified':
      return 'Payment verified & booking confirmed.';
    case 'payout_requested':
      return 'Partner requested UPI payout.';
    case 'refund_requested':
      return 'Customer requested booking refund.';
    case 'support_created':
      return 'New support ticket created.';
    case 'sos_submitted':
      return 'Emergency Help alert submitted.';
    case 'profile_updated':
    default:
      return 'User profile information has been updated.';
  }
}

export function resolveAdminActivitySubPage(eventType: ProfileActivityEventType): SubPage {
  switch (eventType) {
    case 'partner_application':
      return 'admin_verifications';
    case 'partner_profile_edited':
      return 'admin_users';
    case 'booking_created':
    case 'booking_status':
    case 'booking_cancelled':
      return 'admin_bookings';
    case 'payment_submitted':
    case 'payment_verified':
      return 'admin_payments';
    case 'payout_requested':
      return 'admin_payouts';
    case 'refund_requested':
      return 'admin_refunds';
    case 'support_created':
      return 'admin_support';
    case 'sos_submitted':
      return 'admin_sos_reports';
    default:
      return 'admin_users';
  }
}

/**
 * Pure diff detector: returns null when only irrelevant/heartbeat fields changed
 * so admins are ONLY notified about meaningful profile activities.
 */
export function detectProfileActivity(
  before: ProfileSnapshotLike | null,
  after: ProfileSnapshotLike,
  nowMs = Date.now()
): DetectedProfileActivity | null {
  const afterComp = computeProfileCompleteness({
    displayName: after.displayName,
    photoURL: after.photoURL,
    photoThumb: after.photoThumb,
    phone: after.phone,
    dob: after.dob,
    district: after.district,
    city: after.city,
    bio: after.bio,
    languages: after.languages,
    interests: after.interests,
    emergencyContact: after.emergencyContact || undefined,
  });

  if (!before) {
    const changed = ['created'];
    return {
      eventType: 'profile_created',
      title: buildProfileActivityTitle('profile_created'),
      summary: `${after.displayName || 'New member'} joined from ${after.city || after.district || 'Tamil Nadu'}.`,
      changedFields: changed,
      completionPercent: afterComp.percent,
      completionMissing: afterComp.missing,
      dedupKey: buildProfileActivityDedupKey(after.uid, 'profile_created', changed, nowMs),
    };
  }

  const beforeComp = computeProfileCompleteness({
    displayName: before.displayName,
    photoURL: before.photoURL,
    photoThumb: before.photoThumb,
    phone: before.phone,
    dob: before.dob,
    district: before.district,
    city: before.city,
    bio: before.bio,
    languages: before.languages,
    interests: before.interests,
    emergencyContact: before.emergencyContact || undefined,
  });

  const changedFields: string[] = [];

  if ((before.displayName || '').trim() !== (after.displayName || '').trim()) changedFields.push('displayName');
  if ((before.photoURL || '') !== (after.photoURL || '') || (before.photoThumb || '') !== (after.photoThumb || '')) {
    changedFields.push('photo');
  }
  if ((before.phone || '').trim() !== (after.phone || '').trim()) changedFields.push('phone');
  if ((before.dob || '').trim() !== (after.dob || '').trim()) changedFields.push('dob');
  if ((before.gender || '').trim() !== (after.gender || '').trim()) changedFields.push('gender');
  if ((before.bio || '').trim() !== (after.bio || '').trim()) changedFields.push('bio');
  if ((before.district || '').trim() !== (after.district || '').trim()) changedFields.push('district');
  if ((before.city || '').trim() !== (after.city || '').trim()) changedFields.push('city');
  if (!sameStringArray(before.languages, after.languages)) changedFields.push('languages');
  if (!sameStringArray(before.interests, after.interests)) changedFields.push('interests');
  if (!sameEmergencyContact(before.emergencyContact, after.emergencyContact)) changedFields.push('emergencyContact');
  if ((before.preferredLanguage || '') !== (after.preferredLanguage || '')) changedFields.push('preferredLanguage');

  const meaningful = changedFields.filter((f) => !IGNORED_ACTIVITY_KEYS.has(f));
  if (meaningful.length === 0) return null;

  let eventType: ProfileActivityEventType = 'profile_updated';
  if (beforeComp.percent < 100 && afterComp.percent === 100) {
    eventType = 'profile_completed';
  } else if (meaningful.length === 1 && meaningful[0] === 'photo') {
    eventType = 'photo_changed';
  } else if (meaningful.length === 1 && meaningful[0] === 'interests') {
    eventType = 'interests_updated';
  } else if (meaningful.length === 1 && meaningful[0] === 'languages') {
    eventType = 'languages_updated';
  } else if (meaningful.length === 1 && meaningful[0] === 'emergencyContact') {
    eventType = 'emergency_updated';
  } else if (meaningful.includes('photo') && !meaningful.includes('emergencyContact') && meaningful.length <= 2) {
    eventType = 'photo_changed';
  }

  const fieldLabels: Record<string, string> = {
    displayName: 'name',
    photo: 'photo',
    phone: 'phone',
    dob: 'date of birth',
    gender: 'gender',
    bio: 'bio',
    district: 'district',
    city: 'city',
    languages: 'languages',
    interests: 'interests',
    emergencyContact: 'emergency contact',
    preferredLanguage: 'language preference',
  };
  const labelList = meaningful.map((k) => fieldLabels[k] || k).join(', ');
  const summary =
    eventType === 'profile_completed'
      ? `${after.displayName || 'Member'} reached 100% profile completion.`
      : `${after.displayName || 'Member'} updated ${labelList}.`;

  return {
    eventType,
    title: buildProfileActivityTitle(eventType),
    summary,
    changedFields: meaningful,
    completionPercent: afterComp.percent,
    completionMissing: afterComp.missing,
    dedupKey: buildProfileActivityDedupKey(after.uid, eventType, meaningful, nowMs),
  };
}

export function formatActivityDateTime(ts?: Timestamp | null): string {
  const d = ts?.toDate?.();
  if (!d) return 'Just now';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Emits a deduplicated profile activity event into the admin-only collection
 * (only readable/listable/updatable by authorized admins).
 * Works seamlessly on the free Spark plan AND deduplicates cleanly against the
 * server-side Cloud Function trigger via deterministic doc IDs.
 */
export async function emitAdminProfileActivity(
  before: ProfileSnapshotLike | null,
  after: ProfileSnapshotLike,
  source: 'client' = 'client'
): Promise<boolean> {
  const detected = detectProfileActivity(before, after);
  if (!detected) return false;

  const hasPermittedLocation =
    typeof after.approxLat === 'number' &&
    typeof after.approxLng === 'number' &&
    Number.isFinite(after.approxLat) &&
    Number.isFinite(after.approxLng);

  const payload: Omit<AdminProfileActivityEvent, 'id' | 'createdAt' | 'accountCreatedAt' | 'profileUpdatedAt'> & {
    accountCreatedAt: Timestamp | ReturnType<typeof serverTimestamp> | null;
    profileUpdatedAt: ReturnType<typeof serverTimestamp>;
    createdAt: ReturnType<typeof serverTimestamp>;
  } = {
    userId: after.uid,
    displayName: (after.displayName || 'VeloPal Member').slice(0, 80),
    photoURL: (after.photoURL || '').slice(0, 500),
    photoThumb: (after.photoThumb || '').slice(0, 25000),
    eventType: detected.eventType,
    title: detected.title,
    summary: detected.summary.slice(0, 240),
    changedFields: detected.changedFields.slice(0, 20),
    completionPercent: detected.completionPercent,
    completionMissing: detected.completionMissing.slice(0, 12),
    district: (after.district || '').slice(0, 60),
    city: (after.city || '').slice(0, 60),
    locationPermitted: hasPermittedLocation,
    approxLat: hasPermittedLocation ? after.approxLat! : null,
    approxLng: hasPermittedLocation ? after.approxLng! : null,
    languages: normalizeStringArray(after.languages).slice(0, 12),
    interests: normalizeStringArray(after.interests).slice(0, 20),
    emergencyContact: after.emergencyContact
      ? {
          name: (after.emergencyContact.name || '').slice(0, 80),
          phone: (after.emergencyContact.phone || '').slice(0, 20),
          relation: (after.emergencyContact.relation || '').slice(0, 40),
        }
      : null,
    accountCreatedAt: after.createdAt || null,
    profileUpdatedAt: serverTimestamp(),
    dedupKey: detected.dedupKey,
    read: false,
    source,
    createdAt: serverTimestamp(),
  };

  try {
    // Deterministic doc ID prevents duplicates; rules disallow overwriting existing docs.
    await setDoc(doc(db, 'admin_profile_activity', detected.dedupKey), payload);
    return true;
  } catch {
    // Already created (duplicate prevented) or offline — ignore silently
    return false;
  }
}

export function buildProfileSnapshotFromUser(u: UserProfile, overrides?: Partial<ProfileSnapshotLike>): ProfileSnapshotLike {
  return {
    uid: u.uid,
    displayName: u.displayName,
    photoURL: u.photoURL,
    photoThumb: u.photoThumb,
    phone: u.phone,
    dob: u.dob,
    gender: u.gender,
    bio: u.bio,
    languages: u.languages,
    interests: u.interests,
    district: u.district,
    city: u.city,
    approxLat: u.approxLat ?? null,
    approxLng: u.approxLng ?? null,
    preferredLanguage: u.preferredLanguage,
    emergencyContact: u.emergencyContact || null,
    createdAt: u.createdAt || null,
    updatedAt: u.updatedAt || null,
    ...overrides,
  };
}

/**
 * Emits a deduplicated operational event (partner verification submission, new booking,
 * booking status update, or payment proof upload) to the admin-only activity feed.
 * Uses deterministic doc IDs so retries and backend triggers never create duplicates.
 */
export async function emitAdminEvent(params: {
  userId: string;
  displayName: string;
  photoURL?: string;
  photoThumb?: string;
  eventType: ProfileActivityEventType;
  title?: string;
  summary: string;
  changedFields?: string[];
  district?: string;
  city?: string;
  approxLat?: number | null;
  approxLng?: number | null;
  locationPermitted?: boolean;
  dedupRef?: string;
}): Promise<boolean> {
  const fields = params.changedFields && params.changedFields.length > 0
    ? params.changedFields
    : [params.dedupRef || params.eventType];
  const dedupKey = buildProfileActivityDedupKey(params.userId, params.eventType, fields);

  const hasValidCoords =
    typeof params.approxLat === 'number' &&
    typeof params.approxLng === 'number' &&
    Number.isFinite(params.approxLat) &&
    Number.isFinite(params.approxLng);

  try {
    await setDoc(doc(db, 'admin_profile_activity', dedupKey), {
      userId: params.userId,
      displayName: (params.displayName || 'VeloPal Member').slice(0, 80),
      photoURL: (params.photoURL || '').slice(0, 500),
      photoThumb: (params.photoThumb || '').slice(0, 25000),
      eventType: params.eventType,
      title: (params.title || buildProfileActivityTitle(params.eventType)).slice(0, 120),
      summary: params.summary.slice(0, 240),
      changedFields: fields.slice(0, 12),
      completionPercent: 100,
      completionMissing: [],
      district: (params.district || '').slice(0, 60),
      city: (params.city || '').slice(0, 60),
      locationPermitted: Boolean(params.locationPermitted ?? hasValidCoords),
      approxLat: hasValidCoords ? params.approxLat! : null,
      approxLng: hasValidCoords ? params.approxLng! : null,
      languages: [],
      interests: [],
      emergencyContact: null,
      accountCreatedAt: null,
      profileUpdatedAt: serverTimestamp(),
      dedupKey,
      read: false,
      source: 'client',
      createdAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}
