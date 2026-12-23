import { COMMISSION_RATE, MIN_ACCOUNT_AGE_MS } from '../constants/config';
import type { NameMatchLevel } from '../types';

export interface BookingBreakdown {
  hourlyRate: number;
  durationHours: number;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  summaryText: string;
}

/**
 * Computes exact booking pricing in whole rupees using 30-minute steps.
 * Example: hourlyRate=600, durationHours=0.5 -> amount=300, platformFee=45, partnerEarning=255
 */
export function computeBookingBreakdown(hourlyRate: number, durationHours: number): BookingBreakdown {
  if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
    throw new Error('Hourly rate must be a positive number.');
  }
  const snappedDuration = Math.max(0.5, Math.round(durationHours * 2) / 2);
  const amount = Math.round(hourlyRate * snappedDuration);
  const platformFee = Math.round(amount * COMMISSION_RATE);
  const partnerEarning = amount - platformFee;
  return {
    hourlyRate,
    durationHours: snappedDuration,
    amount,
    platformFee,
    partnerEarning,
    summaryText: `₹${hourlyRate}/hr × ${snappedDuration} hr = ₹${amount}`,
  };
}

/**
 * Fuzzy name comparison between verified ID name and payout UPI holder name.
 */
export function matchNames(verifiedName: string, upiHolderName: string): NameMatchLevel {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const a = clean(verifiedName);
  const b = clean(upiHolderName);
  if (!a || !b) return 'mismatch';
  if (a === b) return 'match';

  const tokensA = a.split(' ').filter((t) => t.length > 0);
  const tokensB = b.split(' ').filter((t) => t.length > 0);
  const sigA = tokensA.filter((t) => t.length > 1);
  const sigB = tokensB.filter((t) => t.length > 1);

  if (sigA.length === 0 || sigB.length === 0) return 'mismatch';

  // Exact sorted significant tokens match (e.g. "Arun Kumar" vs "Kumar Arun" or "K Arun")
  const setA = new Set(sigA);
  const setB = new Set(sigB);
  const intersection = [...setA].filter((t) => setB.has(t));

  if (intersection.length === setA.size && intersection.length === setB.size) {
    return 'match';
  }
  if (intersection.length > 0) {
    return 'partial';
  }

  // Fallback: check substring containment for compound South Indian names
  const joinedA = sigA.join('');
  const joinedB = sigB.join('');
  if (joinedA.includes(joinedB) || joinedB.includes(joinedA)) {
    return 'partial';
  }

  // Check initial + token match (e.g. "S. Karthik" vs "Karthik Sundaram")
  const initMatch =
    (tokensA[0]?.length === 1 && tokensB.some((t) => t.startsWith(tokensA[0]))) ||
    (tokensB[0]?.length === 1 && tokensA.some((t) => t.startsWith(tokensB[0])));
  if (initMatch && intersection.length > 0) {
    return 'partial';
  }

  return 'mismatch';
}

const BANNED_TERMS = [
  'sex',
  'nude',
  'escort',
  'hookup',
  'kiss',
  'bed',
  'hotel room',
  'private flat',
  'my room',
  'your room',
  'dating',
  'girlfriend',
  'boyfriend',
  'pay directly',
  'gpay directly',
  'phonepe me',
  'send cash',
  'whatsapp me',
  'telegram',
];

export interface SanitizedChatResult {
  text: string;
  hadPhone: boolean;
  hadBannedTerm: boolean;
}

/**
 * Masks phone numbers and flags banned/off-platform/non-platonic wording in chat.
 */
export function sanitizeChatMessage(raw: string): SanitizedChatResult {
  let text = raw.trim();
  const phoneRegex = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|(?:\d[\s-]?){10,}/g;
  const hadPhone = phoneRegex.test(text);
  text = text.replace(phoneRegex, '[number hidden]');

  const lower = text.toLowerCase();
  const hadBannedTerm = BANNED_TERMS.some((term) => lower.includes(term));

  return { text, hadPhone, hadBannedTerm };
}

export interface RefundCalculation {
  refundPercent: number;
  refundAmount: number;
  reason: string;
}

/**
 * Computes cancellation refund tier based on policy:
 * - Partner cancels: 100%
 * - > 24 hours before start: 100%
 * - Inside 24 hours before start: 50%
 * - After start time: 0% (unless admin approves safety case)
 */
export function calculateRefundTier(
  amountPaid: number,
  meetStartMs: number,
  nowMs: number,
  cancelledBy: 'customer' | 'partner' | 'admin'
): RefundCalculation {
  if (cancelledBy === 'partner' || cancelledBy === 'admin') {
    return {
      refundPercent: 100,
      refundAmount: Math.round(amountPaid),
      reason: cancelledBy === 'partner' ? 'Full refund (partner cancelled)' : 'Full refund (admin override)',
    };
  }
  const diffMs = meetStartMs - nowMs;
  const twentyFourHoursMs = 24 * 60 * 60 * 1000;
  if (diffMs > twentyFourHoursMs) {
    return {
      refundPercent: 100,
      refundAmount: Math.round(amountPaid),
      reason: 'Free cancellation (>24 hours before meet)',
    };
  }
  if (diffMs > 0) {
    return {
      refundPercent: 50,
      refundAmount: Math.round(amountPaid * 0.5),
      reason: '50% refund (within 24 hours of meet)',
    };
  }
  return {
    refundPercent: 0,
    refundAmount: 0,
    reason: 'No refund after start (request Admin review for safety cases)',
  };
}

export function isValidUpiId(upiId: string): boolean {
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(upiId.trim());
}

export function isValidUtr(utr: string): boolean {
  return /^\d{12}$/.test(utr.trim());
}

export function isValidPincode(pin: string): boolean {
  return /^6\d{5}$/.test(pin.trim()); // Tamil Nadu pincodes start with 6
}

export function isValidRate(rate: number, minRate: number, maxRate: number): boolean {
  return Number.isFinite(rate) && rate >= minRate && rate <= maxRate;
}

export function generateLivenessCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = 100000 + (arr[0] % 900000);
  return String(num);
}

export function buildUpiDeepLink(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): string {
  const pa = encodeURIComponent(params.upiId.trim());
  const pn = encodeURIComponent(params.payeeName.trim().slice(0, 50));
  const am = params.amount.toFixed(2);
  const tn = encodeURIComponent(params.note.trim().slice(0, 50));
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
}

export function buildDeterministicBookingId(
  customerId: string,
  partnerId: string,
  date: string,
  startTime: string
): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  return `vp_${clean(customerId)}_${clean(partnerId)}_${clean(date)}_${clean(startTime)}`;
}

export function checkTimeOverlap(
  aStartTime: string,
  aDurationHours: number,
  bStartTime: string,
  bDurationHours: number
): boolean {
  const toMins = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const aStart = toMins(aStartTime);
  const aEnd = aStart + Math.round(aDurationHours * 60);
  const bStart = toMins(bStartTime);
  const bEnd = bStart + Math.round(bDurationHours * 60);
  return aStart < bEnd && bStart < aEnd;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isAccountOldEnough(createdAtMs: number | null | undefined, nowMs = Date.now()): {
  ok: boolean;
  waitMinutes: number;
} {
  if (!createdAtMs) return { ok: true, waitMinutes: 0 };
  const age = nowMs - createdAtMs;
  if (age >= MIN_ACCOUNT_AGE_MS) return { ok: true, waitMinutes: 0 };
  return { ok: false, waitMinutes: Math.max(1, Math.ceil((MIN_ACCOUNT_AGE_MS - age) / 60000)) };
}

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatRelativeSeconds(timestampMs: number | undefined, nowMs = Date.now()): string {
  if (!timestampMs) return 'Waiting for GPS…';
  const secs = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (secs < 5) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  return `${mins}m ago`;
}

export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Something went wrong');
  // Never expose raw Firebase paths, tokens, emails, or UPI strings in UI/logs
  const lower = raw.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'You do not have permission for this action.';
  }
  if (lower.includes('offline') || lower.includes('network')) {
    return 'You appear to be offline. Check your connection and try again.';
  }
  if (lower.includes('too-many-requests') || lower.includes('429')) {
    return 'Too many attempts. Please wait a moment and try Google sign-in.';
  }
  if (lower.includes('quota')) {
    return 'Daily database quota reached. Please try again after midnight Pacific.';
  }
  return raw
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted]')
    .replace(/\b\d{12}\b/g, '[redacted]')
    .slice(0, 180);
}

export function isLowEndDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (navigator.hardwareConcurrency || 8) <= 4;
}

export function triggerHaptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported devices
  }
}

export function safeExternalUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'upi:' || u.protocol === 'tel:' || u.protocol === 'sms:') {
      return u.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

export function isValidIndianPhone(raw: string): boolean {
  const digits = normalizePhoneNumber(raw);
  return /^[6-9]\d{9}$/.test(digits);
}

export function normalizePhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function hashPhoneKey(normalizedPhone: string): string {
  const clean = normalizePhoneNumber(normalizedPhone);
  let h1 = 2166136261;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  const salted = `vp_tn_${clean}_v1`;
  for (let i = 0; i < salted.length; i++) {
    const c = salted.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 ^= c + i;
    h2 = Math.imul(h2, 2246822507);
  }
  return `ph_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

export function isAtLeast18(dobIso: string, nowDate = new Date()): { ok: boolean; age: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dobIso || '').trim());
  if (!m) return { ok: false, age: 0 };
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dob = new Date(year, month, day);
  if (Number.isNaN(dob.getTime()) || dob.getFullYear() !== year || dob.getMonth() !== month || dob.getDate() !== day) {
    return { ok: false, age: 0 };
  }
  let age = nowDate.getFullYear() - year;
  const monthDiff = nowDate.getMonth() - month;
  if (monthDiff < 0 || (monthDiff === 0 && nowDate.getDate() < day)) {
    age--;
  }
  return { ok: age >= 18 && age <= 120, age };
}

export function computeProfileCompleteness(profile: {
  displayName?: string;
  photoURL?: string;
  photoThumb?: string;
  phone?: string;
  dob?: string;
  district?: string;
  city?: string;
  bio?: string;
  languages?: string[];
  emergencyContact?: { name?: string; phone?: string };
}): { percent: number; missing: string[] } {
  const checks: Array<{ label: string; ok: boolean }> = [
    { label: 'Photo', ok: Boolean(profile.photoThumb || profile.photoURL) },
    { label: 'Full name', ok: Boolean(profile.displayName && profile.displayName.trim().length >= 2) },
    { label: 'Phone number', ok: Boolean(profile.phone && isValidIndianPhone(profile.phone)) },
    { label: 'Date of birth', ok: Boolean(profile.dob && isAtLeast18(profile.dob).ok) },
    { label: 'District & city', ok: Boolean(profile.district && profile.city) },
    { label: 'Short bio', ok: Boolean(profile.bio && profile.bio.trim().length >= 10) },
    { label: 'Languages', ok: Boolean(profile.languages && profile.languages.length > 0) },
    { label: 'Emergency contact', ok: Boolean(profile.emergencyContact?.name && profile.emergencyContact?.phone) },
  ];
  const done = checks.filter((c) => c.ok).length;
  return {
    percent: Math.round((done / checks.length) * 100),
    missing: checks.filter((c) => !c.ok).map((c) => c.label),
  };
}

export function sanitizePushText(raw: string): string {
  return (raw || '')
    .replace(/[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}/g, '[redacted]')
    .replace(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/g, '[redacted]')
    .replace(/\b\d{12}\b/g, '[redacted]')
    .replace(/-?\d+\.\d{4,},\s*-?\d+\.\d{4,}/g, '[location]')
    .trim();
}

