import { ACTIVITIES, COMMISSION_RATE, MIN_ACCOUNT_AGE_MS, VERIFIED_ACTIVITY_BADGES, type ActivityId } from '../constants/config';
import { getDistrictCoords } from '../constants/tamilNadu';
import type {
  BookingStatus,
  BookingTrackerStage,
  CommunityPost,
  EmergencyContact,
  NameMatchLevel,
  PartnerListing,
  PaymentDisplayCode,
  PaymentProviderId,
  PaymentStatus,
  PostCategory,
  PostFilterId,
  ReceiverVpaStatus,
  SupportTicketStatus,
  SystemMessageKey,
  UserProfile,
} from '../types';

export interface PlatformFeeConfig {
  commissionPercent?: number;
  fixedPlatformFee?: number;
  platformFeeEnabled?: boolean;
}

export interface NormalizedPlatformFeeConfig {
  platformFeeEnabled: boolean;
  commissionPercent: number;
  fixedPlatformFee: number;
}

export function normalizePlatformFeeConfig(feeConfig?: PlatformFeeConfig): NormalizedPlatformFeeConfig {
  const platformFeeEnabled = feeConfig?.platformFeeEnabled !== false;
  const rawPct = Number(feeConfig?.commissionPercent);
  const commissionPercent = Number.isFinite(rawPct)
    ? Math.max(0, Math.min(50, Math.round(rawPct)))
    : Math.round(COMMISSION_RATE * 100);
  const rawFixed = Number(feeConfig?.fixedPlatformFee);
  const fixedPlatformFee = Number.isFinite(rawFixed)
    ? Math.max(0, Math.min(1000, Math.round(rawFixed)))
    : 0;
  return {
    platformFeeEnabled,
    commissionPercent,
    fixedPlatformFee,
  };
}

export function formatPlatformFeeLabel(feeConfig?: PlatformFeeConfig): string {
  const cfg = normalizePlatformFeeConfig(feeConfig);
  if (!cfg.platformFeeEnabled) return 'Platform fee (Disabled)';
  if (cfg.commissionPercent > 0 && cfg.fixedPlatformFee > 0) {
    return `Platform fee (${cfg.commissionPercent}% + ₹${cfg.fixedPlatformFee})`;
  }
  if (cfg.fixedPlatformFee > 0) {
    return `Platform fee (₹${cfg.fixedPlatformFee} fixed)`;
  }
  return `Platform fee (${cfg.commissionPercent}%)`;
}

export interface BookingBreakdown {
  hourlyRate: number;
  durationHours: number;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  platformFeeEnabled: boolean;
  commissionPercent: number;
  fixedPlatformFee: number;
  feeSummaryLabel: string;
  summaryText: string;
}

/**
 * Computes exact booking pricing in whole rupees using 30-minute steps and configured fee rules.
 */
export function computeBookingBreakdown(
  hourlyRate: number,
  durationHours: number,
  feeConfig?: PlatformFeeConfig
): BookingBreakdown {
  if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
    throw new Error('Hourly rate must be a positive number.');
  }
  const cfg = normalizePlatformFeeConfig(feeConfig);
  const snappedDuration = Math.max(0.5, Math.round(durationHours * 2) / 2);
  const amount = Math.round(hourlyRate * snappedDuration);
  const percentPart = cfg.platformFeeEnabled ? Math.round((amount * cfg.commissionPercent) / 100) : 0;
  const rawFee = cfg.platformFeeEnabled ? percentPart + cfg.fixedPlatformFee : 0;
  const platformFee = Math.min(amount, Math.max(0, rawFee));
  const partnerEarning = Math.max(0, amount - platformFee);
  return {
    hourlyRate,
    durationHours: snappedDuration,
    amount,
    platformFee,
    partnerEarning,
    platformFeeEnabled: cfg.platformFeeEnabled,
    commissionPercent: cfg.commissionPercent,
    fixedPlatformFee: cfg.fixedPlatformFee,
    feeSummaryLabel: formatPlatformFeeLabel(cfg),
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
  const clean = (upiId || '').trim();
  if (!clean || /^vp_/i.test(clean) || /^upi:\/\//i.test(clean)) return false;
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,63}@[a-zA-Z0-9]{2,32}$/.test(clean);
}

/**
 * Strips underscores/dashes/punctuation from UPI transaction refs (`tr`) and uppercases
 * so PSPs (GPay, PhonePe, Paytm) never reject web intent links with unsupported parameter errors.
 */
export function formatUpiTransactionRef(raw: string): string {
  return (raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 35);
}

/**
 * Validates optional 4-digit NPCI Merchant Category Code (`mc`).
 */
export function validateMerchantCode(raw: string): { ok: boolean; normalized: string; error?: string } {
  const clean = (raw || '').trim();
  if (!clean) return { ok: true, normalized: '' };
  if (!/^\d{4}$/.test(clean) || clean === '0000') {
    return {
      ok: false,
      normalized: '',
      error: 'Merchant Category Code (mc) must be a valid 4-digit NPCI code (e.g. 5999 or 7399).',
    };
  }
  return { ok: true, normalized: clean };
}

const KNOWN_CONSUMER_P2P_HANDLES = new Set([
  'okaxis',
  'okicici',
  'okhdfcbank',
  'oksbi',
  'ybl',
  'ibl',
  'axl',
  'paytm',
  'ptsbi',
  'pthdfc',
  'ptaxis',
  'pticici',
  'apl',
  'upi',
  'waaxis',
  'wahdfcbank',
  'waicici',
  'wasbi',
  'pingpay',
  'fbl',
  'ikwik',
  'jupiteraxis',
  'sliceaxis',
  'naviaxis',
]);

export interface PaymentProviderConfig {
  id: PaymentProviderId;
  label: string;
  supportsManualUpi: boolean;
  requiresMerchantUpi: boolean;
  requiresMerchantCode: boolean;
  description: string;
}

export const PAYMENT_PROVIDERS: Record<PaymentProviderId, PaymentProviderConfig> = {
  manual_upi: {
    id: 'manual_upi',
    label: 'Manual UPI Transfer & Proof',
    supportsManualUpi: true,
    requiresMerchantUpi: false,
    requiresMerchantCode: false,
    description:
      'Displays the Admin-configured UPI ID & QR, lets customers enter UTR + upload proof, and keeps status PENDING until Admin independently verifies the transaction.',
  },
  merchant_upi_gateway: {
    id: 'merchant_upi_gateway',
    label: 'Strict Merchant UPI Gateway',
    supportsManualUpi: false,
    requiresMerchantUpi: true,
    requiresMerchantCode: true,
    description:
      'Enforces a verified Merchant UPI VPA and 4-digit NPCI Merchant Category Code (mc). Consumer VPAs are rejected.',
  },
};

export function getPaymentProviderConfig(provider?: string | null): PaymentProviderConfig {
  return provider === 'merchant_upi_gateway'
    ? PAYMENT_PROVIDERS.merchant_upi_gateway
    : PAYMENT_PROVIDERS.manual_upi;
}

export interface ReceiverVpaValidationResult {
  ok: boolean;
  normalized: string;
  handle: string;
  likelyConsumerP2p: boolean;
  paymentProvider: PaymentProviderId;
  error?: string;
  advisory?: string;
}

export function validateReceiverVpaDetailed(
  raw: string,
  options?: {
    receiverVpaStatus?: ReceiverVpaStatus;
    vpaLastError?: string;
    merchantCode?: string;
    paymentProvider?: PaymentProviderId;
  }
): ReceiverVpaValidationResult {
  const providerCfg = getPaymentProviderConfig(options?.paymentProvider);
  const basic = validateMerchantUpiId(raw);
  if (!basic.ok) {
    return {
      ok: false,
      normalized: '',
      handle: '',
      likelyConsumerP2p: false,
      paymentProvider: providerCfg.id,
      error: basic.error,
    };
  }
  const normalized = basic.normalized;
  const handle = (normalized.split('@')[1] || '').toLowerCase();
  const likelyConsumerP2p = KNOWN_CONSUMER_P2P_HANDLES.has(handle);

  if (options?.merchantCode) {
    const mcCheck = validateMerchantCode(options.merchantCode);
    if (!mcCheck.ok) {
      return {
        ok: false,
        normalized,
        handle,
        likelyConsumerP2p,
        paymentProvider: providerCfg.id,
        error: mcCheck.error,
      };
    }
  }

  if (providerCfg.requiresMerchantUpi) {
    if (options?.receiverVpaStatus === 'unsupported') {
      return {
        ok: false,
        normalized,
        handle,
        likelyConsumerP2p,
        paymentProvider: providerCfg.id,
        error:
          options.vpaLastError ||
          'Selected payment provider requires an active Merchant UPI ID. Configure a verified merchant VPA in Admin Settings.',
      };
    }
    if (likelyConsumerP2p && options?.receiverVpaStatus !== 'verified_merchant') {
      return {
        ok: false,
        normalized,
        handle,
        likelyConsumerP2p,
        paymentProvider: providerCfg.id,
        error: `Handle @${handle} is not a verified Merchant VPA. Strict Merchant UPI Gateway does not allow consumer VPAs.`,
      };
    }
    if (providerCfg.requiresMerchantCode && !(options?.merchantCode || '').trim()) {
      return {
        ok: false,
        normalized,
        handle,
        likelyConsumerP2p,
        paymentProvider: providerCfg.id,
        error: 'Strict Merchant UPI Gateway requires a 4-digit NPCI Merchant Category Code (mc).',
      };
    }
  }

  const advisory =
    providerCfg.supportsManualUpi && likelyConsumerP2p
      ? `Manual UPI workflow active (@${handle}): customers can pay via QR, copy UPI ID, or launch UPI apps and submit UTR + proof for Admin verification.`
      : likelyConsumerP2p && options?.receiverVpaStatus !== 'verified_merchant'
      ? `Handle @${handle} is commonly a personal consumer VPA.`
      : undefined;

  return {
    ok: true,
    normalized,
    handle,
    likelyConsumerP2p,
    paymentProvider: providerCfg.id,
    advisory,
  };
}

export function validateMerchantUpiId(
  raw: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  const clean = (raw || '').trim();
  if (!clean) {
    return {
      ok: false,
      error: 'Receiver UPI ID is not configured yet. Set a verified merchant VPA (name@bank) in Admin → Settings.',
    };
  }
  if (/^vp_/i.test(clean)) {
    return {
      ok: false,
      error: 'A booking reference ID cannot be used as the merchant UPI ID. Enter your real UPI VPA (name@bank).',
    };
  }
  if (/^upi:\/\//i.test(clean)) {
    return {
      ok: false,
      error: 'Paste only the UPI ID (name@bank), not a full upi:// payment link.',
    };
  }
  if (/\s/.test(clean)) {
    return {
      ok: false,
      error: 'UPI ID cannot contain spaces (expected name@bank).',
    };
  }
  const atParts = clean.split('@');
  if (atParts.length === 2 && atParts[1].includes('.')) {
    return {
      ok: false,
      error: 'That looks like an email address, not a UPI ID. Enter your bank VPA (expected name@bank).',
    };
  }
  if (!isValidUpiId(clean)) {
    return {
      ok: false,
      error: 'UPI ID format is invalid (expected name@bank, e.g. merchant@okaxis).',
    };
  }
  return { ok: true, normalized: clean };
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
  reference?: string;
  merchantCode?: string;
  mode?: string;
}): string {
  const cleanId = params.upiId.trim();
  const pa = encodeURIComponent(cleanId);
  const pn = encodeURIComponent(params.payeeName.trim().slice(0, 50) || 'VeloPal');
  const am = params.amount.toFixed(2);
  const tn = encodeURIComponent(params.note.trim().slice(0, 50) || 'VeloPal');
  const trRaw = formatUpiTransactionRef(params.reference || '');
  const mcCheck = params.merchantCode ? validateMerchantCode(params.merchantCode) : { ok: false, normalized: '' };
  const trPart = trRaw ? `&tr=${encodeURIComponent(trRaw)}` : '';
  const mcPart = mcCheck.ok && mcCheck.normalized ? `&mc=${encodeURIComponent(mcCheck.normalized)}` : '';
  const modePart = params.mode ? `&mode=${encodeURIComponent(params.mode)}` : '';
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}${trPart}${mcPart}${modePart}`;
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
  const aStart = parseTimeToMinutes(aStartTime);
  const bStart = parseTimeToMinutes(bStartTime);
  if (aStart === null || bStart === null) return false;
  const aEnd = aStart + Math.round(aDurationHours * 60);
  const bEnd = bStart + Math.round(bDurationHours * 60);
  return aStart < bEnd && bStart < aEnd;
}

export const ACTIVE_BOOKING_STATUSES = ['requested', 'payment_pending_verification', 'confirmed'] as const;
export const TERMINAL_BOOKING_STATUSES = ['cancelled', 'partner_declined', 'payment_failed'] as const;

export function isActiveBookingStatus(status?: string): boolean {
  return (ACTIVE_BOOKING_STATUSES as readonly string[]).includes(status || '');
}

export function isTerminalBookingStatus(status?: string): boolean {
  return (TERMINAL_BOOKING_STATUSES as readonly string[]).includes(status || '');
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatSlotLabel(hhmm: string): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function getLocalDateString(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Expands a booking window into 30-minute bucket keys ("HH:mm") floored to 30-min grid.
 * Returns null if start time or duration is invalid, or if the booking crosses midnight.
 */
export function expandSlotBuckets(startTime: string, durationHours: number): string[] | null {
  const startMins = parseTimeToMinutes(startTime);
  if (startMins === null) return null;
  if (!Number.isFinite(durationHours) || durationHours < 0.5 || durationHours > 12) return null;
  const snappedHours = Math.max(0.5, Math.round(durationHours * 2) / 2);
  const endMins = startMins + Math.round(snappedHours * 60);
  if (endMins > 24 * 60) return null;

  const firstBucket = Math.floor(startMins / 30) * 30;
  const buckets: string[] = [];
  for (let t = firstBucket; t < endMins; t += 30) {
    buckets.push(formatMinutesToTime(t));
  }
  return buckets;
}

/**
 * Deterministic per-partner, per-date, per-30-min-bucket lock ID (safe for Firestore doc IDs).
 * Different partners never collide because the full sanitized partnerId is included.
 */
export function buildPartnerSlotLockId(partnerId: string, date: string, slotTime: string): string {
  const clean = (s: string, max: number) => (s || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, max);
  return `sl_${clean(partnerId, 36)}_${clean(date, 16)}_${clean(slotTime, 8)}`;
}

export interface BusySlotLike {
  bookingId?: string;
  startTime?: string;
  durationHours?: number;
  active?: boolean;
}

export function hasSlotOverlap(
  busySlots: BusySlotLike[],
  startTime: string,
  durationHours: number,
  ignoreBookingId?: string
): boolean {
  return busySlots.some((slot) => {
    if (slot.active === false) return false;
    if (ignoreBookingId && slot.bookingId === ignoreBookingId) return false;
    if (typeof slot.startTime !== 'string' || typeof slot.durationHours !== 'number') return false;
    return checkTimeOverlap(slot.startTime, slot.durationHours, startTime, durationHours);
  });
}

export interface AvailableTimeSlot {
  time: string;
  label: string;
  available: boolean;
  reason?: 'booked' | 'past' | 'midnight';
}

export const DEFAULT_CANDIDATE_SLOT_STARTS: readonly string[] = Array.from({ length: 28 }, (_, i) =>
  formatMinutesToTime(8 * 60 + i * 30)
);

export function computeAvailableTimeSlots(params: {
  busySlots: BusySlotLike[];
  durationHours: number;
  date: string;
  todayDate?: string;
  nowMinutes?: number;
  candidateStarts?: readonly string[];
}): AvailableTimeSlot[] {
  const today = params.todayDate ?? getLocalDateString();
  const isToday = params.date === today;
  const nowMins =
    typeof params.nowMinutes === 'number'
      ? params.nowMinutes
      : new Date().getHours() * 60 + new Date().getMinutes();
  const starts = params.candidateStarts ?? DEFAULT_CANDIDATE_SLOT_STARTS;

  return starts.map((time) => {
    const mins = parseTimeToMinutes(time) ?? 0;
    const label = formatSlotLabel(time);
    if (isToday && mins <= nowMins) {
      return { time, label, available: false, reason: 'past' as const };
    }
    if (!expandSlotBuckets(time, params.durationHours)) {
      return { time, label, available: false, reason: 'midnight' as const };
    }
    if (hasSlotOverlap(params.busySlots, time, params.durationHours)) {
      return { time, label, available: false, reason: 'booked' as const };
    }
    return { time, label, available: true };
  });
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
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  // Never expose raw Firebase paths, tokens, emails, or UPI strings in UI/logs
  const lower = `${code} ${raw}`.toLowerCase();
  if (lower.includes('unauthenticated')) {
    return 'Your session expired. Please sign in again and retry.';
  }
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'You do not have permission for this action. Please sign in again if this persists.';
  }
  if (lower.includes('already-exists')) {
    return 'This booking request already exists for the selected time slot.';
  }
  if (lower.includes('failed-precondition')) {
    return 'This action cannot be completed right now. Refresh and try again.';
  }
  if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
    return 'You appear to be offline or the server is unreachable. Check your connection and try again.';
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

export interface BookingValidationInput {
  customerId: string;
  partnerId: string;
  meetingPlace: string;
  durationHours: number;
  hourlyRate: number;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  date: string;
  startTime: string;
}

export function validateBookingRequest(
  input: BookingValidationInput,
  feeConfig?: PlatformFeeConfig
): { ok: true } | { ok: false; error: string } {
  if (!input.customerId || !input.partnerId) {
    return { ok: false, error: 'Missing account or partner details. Please sign in again.' };
  }
  if (input.customerId === input.partnerId) {
    return { ok: false, error: 'You cannot book your own listing.' };
  }
  const place = input.meetingPlace.trim();
  if (place.length < 4) {
    return { ok: false, error: 'Enter a safe public meeting place (cafe, mall, park…).' };
  }
  if (place.length > 200) {
    return { ok: false, error: 'Meeting place must be 200 characters or fewer.' };
  }
  if (!input.date.trim() || !input.startTime.trim()) {
    return { ok: false, error: 'Choose a valid outing date and start time.' };
  }
  if (!Number.isFinite(input.durationHours) || input.durationHours < 0.5 || input.durationHours > 12) {
    return { ok: false, error: 'Booking duration must be between 30 minutes and 12 hours.' };
  }
  if (!Number.isFinite(input.hourlyRate) || input.hourlyRate < 100) {
    return { ok: false, error: 'Partner hourly rate is unavailable. Please try another pal.' };
  }
  const expected = computeBookingBreakdown(input.hourlyRate, input.durationHours, feeConfig);
  if (
    input.amount <= 0 ||
    input.amount !== expected.amount ||
    input.platformFee !== expected.platformFee ||
    input.partnerEarning !== expected.partnerEarning
  ) {
    return { ok: false, error: 'Booking pricing could not be verified. Please refresh and try again.' };
  }
  return { ok: true };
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

export interface SanitizedProfileUpdate {
  displayName: string;
  photoURL: string;
  photoThumb: string;
  phone: string;
  phoneHash: string;
  dob: string;
  gender: string;
  district: string;
  city: string;
  bio: string;
  languages: string[];
  interests: string[];
  preferredLanguage: 'en' | 'ta';
  emergencyContact: { name: string; phone: string; relation: string } | null;
}

/**
 * Sanitizes and clamps user-editable profile fields to match Firestore rules.
 * Strictly strips all admin/verified fields (role, isAdmin, partnerStatus, verifiedName, blocked, ratings).
 */
export function sanitizeProfileUpdatePayload(input: {
  displayName?: string;
  photoURL?: string;
  photoThumb?: string;
  phone?: string;
  phoneHash?: string;
  dob?: string;
  gender?: string;
  district?: string;
  city?: string;
  bio?: string;
  languages?: string[];
  interests?: string[];
  preferredLanguage?: string;
  emergencyContact?: { name?: string; phone?: string; relation?: string } | null;
}): SanitizedProfileUpdate {
  const cleanPhotoUrl =
    typeof input.photoURL === 'string' &&
    input.photoURL.trim().startsWith('https://') &&
    input.photoURL.trim().length <= 500
      ? input.photoURL.trim()
      : '';
  const cleanPhotoThumb =
    typeof input.photoThumb === 'string' && input.photoThumb.length <= 25000
      ? input.photoThumb
      : '';
  const cleanPhone = input.phone && input.phone.trim() ? normalizePhoneNumber(input.phone).slice(0, 20) : '';
  const cleanLanguages = Array.isArray(input.languages)
    ? [...new Set(input.languages.map((l) => String(l || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 12)
    : [];
  const cleanInterests = Array.isArray(input.interests)
    ? [...new Set(input.interests.map((i) => String(i || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 20)
    : [];
  const ecName = (input.emergencyContact?.name || '').trim().slice(0, 80);
  const ecPhoneRaw = (input.emergencyContact?.phone || '').trim();
  const ecPhone = ecPhoneRaw ? normalizePhoneNumber(ecPhoneRaw).slice(0, 20) : '';
  const ecRelation = (input.emergencyContact?.relation || '').trim().slice(0, 40) || 'Family';

  return {
    displayName: (input.displayName || '').trim().slice(0, 80) || 'VeloPal Member',
    photoURL: cleanPhotoUrl,
    photoThumb: cleanPhotoThumb,
    phone: cleanPhone,
    phoneHash: (input.phoneHash || '').trim().slice(0, 80),
    dob: (input.dob || '').trim().slice(0, 16),
    gender: (input.gender || '').trim().slice(0, 40),
    district: (input.district || '').trim().slice(0, 60),
    city: (input.city || '').trim().slice(0, 60),
    bio: (input.bio || '').trim().slice(0, 260),
    languages: cleanLanguages,
    interests: cleanInterests,
    preferredLanguage: input.preferredLanguage === 'ta' ? 'ta' : 'en',
    emergencyContact: ecName || ecPhone ? { name: ecName, phone: ecPhone, relation: ecRelation } : null,
  };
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
  interests?: string[];
  emergencyContact?: { name?: string; phone?: string } | null;
}): { percent: number; missing: string[] } {
  const checks: Array<{ label: string; ok: boolean }> = [
    { label: 'Photo', ok: Boolean((profile.photoThumb || profile.photoURL || '').trim()) },
    { label: 'Full name', ok: Boolean(profile.displayName && profile.displayName.trim().length >= 2) },
    { label: 'Phone number', ok: Boolean(profile.phone && isValidIndianPhone(profile.phone)) },
    { label: 'Date of birth', ok: Boolean(profile.dob && isAtLeast18(profile.dob).ok) },
    { label: 'District & city', ok: Boolean(profile.district?.trim() && profile.city?.trim()) },
    { label: 'Short bio', ok: Boolean(profile.bio && profile.bio.trim().length >= 10) },
    { label: 'Languages', ok: Boolean(profile.languages && profile.languages.length > 0) },
    { label: 'Interests', ok: Boolean(profile.interests && profile.interests.length > 0) },
    {
      label: 'Emergency contact',
      ok: Boolean(
        profile.emergencyContact?.name?.trim() &&
          profile.emergencyContact?.phone &&
          isValidIndianPhone(profile.emergencyContact.phone)
      ),
    },
  ];
  const done = checks.filter((c) => c.ok).length;
  return {
    percent: Math.min(100, Math.max(0, Math.round((done / checks.length) * 100))),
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

export interface PaymentStatusDisplay {
  code: PaymentDisplayCode;
  label: string;
  shortBadge: string;
  tone: 'pending' | 'approved' | 'rejected' | 'info';
}

export function getPaymentStatusDisplay(
  paymentStatusOrObj?:
    | PaymentStatus
    | string
    | null
    | {
        paymentStatus?: PaymentStatus | string | null;
        status?: BookingStatus | PaymentStatus | string | null;
        refunded?: boolean;
      },
  bookingStatus?: BookingStatus | string | null,
  refunded?: boolean
): PaymentStatusDisplay {
  let payStatus: string | null | undefined;
  let bookStatus: string | null | undefined;
  let isRefunded = Boolean(refunded);

  if (paymentStatusOrObj && typeof paymentStatusOrObj === 'object') {
    payStatus = paymentStatusOrObj.paymentStatus ?? null;
    bookStatus = paymentStatusOrObj.status ?? null;
    isRefunded = Boolean(paymentStatusOrObj.refunded || payStatus === 'refunded');
  } else {
    payStatus = paymentStatusOrObj;
    bookStatus = bookingStatus;
  }

  if (payStatus === 'refund_processing') {
    return {
      code: 'PAYMENT_REFUND_PROCESSING',
      label: 'Refund Processing',
      shortBadge: 'REFUNDING',
      tone: 'pending',
    };
  }
  if (isRefunded || payStatus === 'refunded' || bookStatus === 'cancelled') {
    if (payStatus === 'approved' || payStatus === 'refunded' || isRefunded) {
      return {
        code: 'PAYMENT_REFUNDED',
        label: 'Payment Refunded',
        shortBadge: 'REFUNDED',
        tone: 'info',
      };
    }
  }
  if (payStatus === 'approved' || bookStatus === 'confirmed' || bookStatus === 'completed') {
    return {
      code: 'PAYMENT_SUCCESSFUL',
      label: 'Approved',
      shortBadge: 'PAID',
      tone: 'approved',
    };
  }
  if (payStatus === 'rejected' || bookStatus === 'payment_failed') {
    return {
      code: 'PAYMENT_FAILED',
      label: 'Rejected',
      shortBadge: 'REJECTED',
      tone: 'rejected',
    };
  }
  if (payStatus === 'pending_verification' || bookStatus === 'payment_pending_verification') {
    return {
      code: 'PAYMENT_VERIFICATION',
      label: 'Pending Admin Verification',
      shortBadge: 'PENDING',
      tone: 'pending',
    };
  }
  return {
    code: 'PENDING_PAYMENT',
    label: 'Pending Payment',
    shortBadge: 'PENDING PAYMENT',
    tone: 'pending',
  };
}

export function buildReceiptId(bookingId: string): string {
  const clean = (bookingId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return `rec_${clean}`;
}

export function buildSystemMessageId(bookingId: string, key: SystemMessageKey): string {
  const clean = (bookingId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `sys_${clean}_${key}`;
}

export function isCallerBlocked(
  userProfile: { blockedCallers?: string[] } | null | undefined,
  otherUid?: string | null
): boolean {
  if (!userProfile || !otherUid) return false;
  return Array.isArray(userProfile.blockedCallers) && userProfile.blockedCallers.includes(otherUid);
}

export function canUsersInitiateCall(
  booking: { customerId: string; partnerId: string; status: BookingStatus | string } | null | undefined,
  callerUid?: string | null,
  blockLists?: { callerBlocked?: string[]; calleeBlocked?: string[] }
): boolean {
  if (!booking) return false;
  if (booking.status !== 'confirmed' && booking.status !== 'completed') return false;
  if (callerUid) {
    if (booking.customerId !== callerUid && booking.partnerId !== callerUid) return false;
    const otherUid = booking.customerId === callerUid ? booking.partnerId : booking.customerId;
    if (blockLists?.callerBlocked?.includes(otherUid)) return false;
    if (blockLists?.calleeBlocked?.includes(callerUid)) return false;
  }
  return true;
}

export function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseBookingStartMs(dateStr?: string, timeStr?: string): number | null {
  if (!dateStr || !timeStr) return null;
  const iso = `${dateStr.trim()}T${timeStr.trim()}:00+05:30`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface PartnerCheckInEvaluation {
  ok: boolean;
  reason?: string;
  locationVerified: boolean;
  locationStatus: 'verified' | 'outside_radius' | 'location_denied' | 'coords_unavailable';
  distanceMeters: number | null;
}

/**
 * Evaluates a partner check-in attempt. Crucially: missing or denied GPS records
 * `location_denied` / `coords_unavailable` rather than failing the check-in or assuming no-show!
 */
export function evaluatePartnerCheckIn(params: {
  scheduledDate: string;
  scheduledTime: string;
  durationHours: number;
  nowMs?: number;
  partnerLat?: number | null;
  partnerLng?: number | null;
  meetingLat?: number | null;
  meetingLng?: number | null;
  gpsDenied?: boolean;
  maxRadiusMeters?: number;
  graceMinutes?: number;
}): PartnerCheckInEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const startMs = parseBookingStartMs(params.scheduledDate, params.scheduledTime);
  if (!startMs) {
    return {
      ok: false,
      reason: 'Scheduled booking time is invalid.',
      locationVerified: false,
      locationStatus: 'coords_unavailable',
      distanceMeters: null,
    };
  }

  const graceMs = Math.max(5, params.graceMinutes ?? 15) * 60_000;
  const earliestMs = startMs - 45 * 60_000; // Check in up to 45m early
  const latestMs = startMs + Math.max(1, params.durationHours || 1) * 3_600_000 + graceMs;

  if (nowMs < earliestMs) {
    return {
      ok: false,
      reason: 'Check-in opens 45 minutes before your scheduled outing.',
      locationVerified: false,
      locationStatus: 'coords_unavailable',
      distanceMeters: null,
    };
  }

  if (nowMs > latestMs) {
    return {
      ok: false,
      reason: 'Check-in window for this outing has closed.',
      locationVerified: false,
      locationStatus: 'coords_unavailable',
      distanceMeters: null,
    };
  }

  if (params.gpsDenied) {
    return {
      ok: true,
      locationVerified: false,
      locationStatus: 'location_denied',
      distanceMeters: null,
    };
  }

  const hasPartnerCoords =
    typeof params.partnerLat === 'number' &&
    typeof params.partnerLng === 'number' &&
    Number.isFinite(params.partnerLat) &&
    Number.isFinite(params.partnerLng);
  const hasMeetingCoords =
    typeof params.meetingLat === 'number' &&
    typeof params.meetingLng === 'number' &&
    Number.isFinite(params.meetingLat) &&
    Number.isFinite(params.meetingLng);

  if (!hasPartnerCoords || !hasMeetingCoords) {
    return {
      ok: true,
      locationVerified: false,
      locationStatus: 'coords_unavailable',
      distanceMeters: null,
    };
  }

  const distanceMeters = Math.round(
    haversineDistanceMeters(
      params.partnerLat!,
      params.partnerLng!,
      params.meetingLat!,
      params.meetingLng!
    )
  );
  const maxRadius = Math.max(100, params.maxRadiusMeters ?? 500);
  if (distanceMeters <= maxRadius) {
    return {
      ok: true,
      locationVerified: true,
      locationStatus: 'verified',
      distanceMeters,
    };
  }

  return {
    ok: true,
    locationVerified: false,
    locationStatus: 'outside_radius',
    distanceMeters,
  };
}

export function detectPartnerNoShowEligibility(
  booking: {
    status?: string;
    cancelledBy?: string;
    disputeFrozen?: boolean;
    partnerCheckedInAt?: number | null;
    arrivedPartner?: boolean;
    date?: string;
    startTime?: string;
    noShowStatus?: string;
  },
  opts: {
    graceMinutes?: number;
    hasActiveSos?: boolean;
    nowMs?: number;
  } = {}
): { eligible: boolean; reason: string } {
  if (booking.status !== 'confirmed') {
    return { eligible: false, reason: 'Booking is not confirmed.' };
  }
  if (booking.cancelledBy === 'customer') {
    return { eligible: false, reason: 'Customer cancelled booking.' };
  }
  if (opts.hasActiveSos) {
    return { eligible: false, reason: 'Active SOS emergency exemption.' };
  }
  if (booking.disputeFrozen) {
    return { eligible: false, reason: 'Booking is frozen for dispute resolution.' };
  }
  if (booking.partnerCheckedInAt || booking.arrivedPartner) {
    return { eligible: false, reason: 'Partner already checked in.' };
  }
  if (
    booking.noShowStatus === 'confirmed_no_show' ||
    booking.noShowStatus === 'exception_approved'
  ) {
    return { eligible: false, reason: 'No-show already resolved.' };
  }

  const startMs = parseBookingStartMs(booking.date, booking.startTime);
  if (!startMs) {
    return { eligible: false, reason: 'Missing valid booking schedule.' };
  }

  const graceMinutes = Math.max(5, Math.min(120, opts.graceMinutes ?? 15));
  const deadlineMs = startMs + graceMinutes * 60_000;
  const nowMs = opts.nowMs ?? Date.now();
  if (nowMs < deadlineMs) {
    return { eligible: false, reason: 'Grace period still active.' };
  }

  return {
    eligible: true,
    reason: `Partner missed check-in past the ${graceMinutes}-minute grace window.`,
  };
}

export function calculatePartnerPenaltyAmount(
  booking: { amount?: number; partnerEarning?: number },
  settings?: { noShowPenaltyAmount?: number }
): number {
  const configured = Number(settings?.noShowPenaltyAmount || 0);
  if (Number.isFinite(configured) && configured > 0) {
    return Math.max(50, Math.min(5000, Math.round(configured)));
  }
  const base = Number(booking.amount || 0);
  if (!Number.isFinite(base) || base <= 0) return 200;
  return Math.max(100, Math.min(2000, Math.round(base * 0.25)));
}

export function buildNoShowRefundSummary(booking: {
  amount: number;
  refundProcessed?: boolean;
  noShowPenaltyApplied?: boolean;
}): {
  refundPercent: number;
  refundAmount: number;
  canIssueRefund: boolean;
  canApplyPenalty: boolean;
} {
  const amount = Math.max(0, Math.round(Number(booking.amount || 0)));
  return {
    refundPercent: 100,
    refundAmount: amount,
    canIssueRefund: !booking.refundProcessed && amount > 0,
    canApplyPenalty: !booking.noShowPenaltyApplied,
  };
}

export const REVIEW_HIGHLIGHT_TAGS = [
  'Punctual',
  'Friendly vibe',
  'Safe public outing',
  'Great conversation',
  'Respectful',
] as const;

export interface ReviewStatsSummary {
  avg: number;
  count: number;
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
}

export function computeReviewStats(
  reviews: ReadonlyArray<{ rating?: number | null }>
): ReviewStatsSummary {
  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let count = 0;
  for (const r of reviews) {
    const num = Number(r?.rating);
    if (!Number.isFinite(num) || num < 1 || num > 5) continue;
    const clamped = Math.min(5, Math.max(1, Math.round(num))) as 1 | 2 | 3 | 4 | 5;
    breakdown[clamped] += 1;
    sum += clamped;
    count += 1;
  }
  const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
  return { avg, count, breakdown };
}

export function buildReviewDocId(bookingId: string, fromUid: string): string {
  const cleanBook = (bookingId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const cleanUid = (fromUid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return `rev_${cleanBook}_${cleanUid}`;
}

export function canLeaveBookingReview(
  booking: {
    status?: string;
    customerId?: string;
    partnerId?: string;
    customerReviewed?: boolean;
    partnerReviewed?: boolean;
  } | null | undefined,
  uid: string,
  mode: 'customer' | 'partner'
): { ok: boolean; reason?: string } {
  if (!booking) return { ok: false, reason: 'Booking not found.' };
  if (booking.status !== 'completed') {
    return { ok: false, reason: 'Reviews open once the booking is marked completed.' };
  }
  if (mode === 'customer') {
    if (booking.customerId !== uid) return { ok: false, reason: 'Only the booking customer can leave this review.' };
    if (booking.customerReviewed) return { ok: false, reason: 'You have already reviewed this companion.' };
    return { ok: true };
  }
  if (booking.partnerId !== uid) return { ok: false, reason: 'Only the booking partner can leave this review.' };
  if (booking.partnerReviewed) return { ok: false, reason: 'You have already reviewed this outing.' };
  return { ok: true };
}

/**
 * Checks whether a bank/UPI alert SMS string (`sms_text`) contains the exact 12-digit UTR.
 * Avoids accidental matches inside longer digit sequences (such as 14+ digit account numbers).
 */
export function matchUtrInSmsText(smsText: unknown, utr: string): boolean {
  if (typeof smsText !== 'string') return false;
  const cleanUtr = (utr || '').trim();
  if (!isValidUtr(cleanUtr)) return false;
  const pattern = new RegExp(`(^|\\D)${cleanUtr}(?!\\d)`);
  return pattern.test(smsText);
}

export interface JarvisPaymentDocLike {
  id: string;
  sms_text?: unknown;
  amount?: unknown;
  sender?: unknown;
  timestamp?: unknown;
  [key: string]: unknown;
}

export interface UtrSmsVerifyResult {
  matched: boolean;
  utr: string;
  matchedDoc?: JarvisPaymentDocLike;
  checkedCount: number;
}

export function verifyUtrAcrossPaymentDocs(
  docs: ReadonlyArray<JarvisPaymentDocLike>,
  utr: string
): UtrSmsVerifyResult {
  const cleanUtr = (utr || '').trim();
  if (!isValidUtr(cleanUtr)) {
    return { matched: false, utr: cleanUtr, checkedCount: docs.length };
  }
  const matchedDoc = docs.find((d) => matchUtrInSmsText(d?.sms_text, cleanUtr));
  return {
    matched: Boolean(matchedDoc),
    utr: cleanUtr,
    matchedDoc,
    checkedCount: docs.length,
  };
}

/**
 * Normalizes and validates companion activity badges against the curated catalog.
 */
export function sanitizeActivityBadges(badges: ReadonlyArray<string> | null | undefined, maxCount = 6): string[] {
  if (!Array.isArray(badges)) return [];
  const allowed = new Set<string>(VERIFIED_ACTIVITY_BADGES as readonly string[]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of badges) {
    const clean = String(raw || '').trim();
    if (!clean || !allowed.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxCount) break;
  }
  return out;
}

const TRACKER_STAGE_ORDER: readonly BookingTrackerStage[] = [
  'requested',
  'partner_accepted',
  'confirmed',
  'on_the_way',
  'service_started',
  'completed',
];

export function deriveBookingTrackerStage(booking: {
  status?: BookingStatus | string;
  partnerDecision?: string;
  trackerStage?: BookingTrackerStage | string;
  arrivedPartner?: boolean;
  partnerCheckedInAt?: number;
  qrVerifiedAt?: number;
}): BookingTrackerStage {
  if (booking.status === 'completed' || booking.trackerStage === 'completed') {
    return 'completed';
  }
  if (booking.status === 'confirmed') {
    if (
      booking.trackerStage === 'service_started' ||
      Boolean(booking.qrVerifiedAt) ||
      Boolean(booking.arrivedPartner) ||
      Boolean(booking.partnerCheckedInAt)
    ) {
      return 'service_started';
    }
    if (booking.trackerStage === 'on_the_way') {
      return 'on_the_way';
    }
    return 'confirmed';
  }
  if (booking.trackerStage === 'partner_accepted' || booking.partnerDecision === 'accepted') {
    return 'partner_accepted';
  }
  return 'requested';
}

export function getTrackerStageIndex(stage: BookingTrackerStage): number {
  const idx = TRACKER_STAGE_ORDER.indexOf(stage);
  return idx >= 0 ? idx : 0;
}

export function canTransitionTrackerStage(
  booking: {
    status?: BookingStatus | string;
    partnerDecision?: string;
    trackerStage?: BookingTrackerStage | string;
    arrivedPartner?: boolean;
    partnerCheckedInAt?: number;
    qrVerifiedAt?: number;
  },
  nextStage: BookingTrackerStage
): { ok: boolean; reason?: string } {
  const current = deriveBookingTrackerStage(booking);
  if (booking.status === 'cancelled' || booking.status === 'partner_declined' || booking.status === 'payment_failed') {
    return { ok: false, reason: 'Booking is no longer active.' };
  }
  if (nextStage === 'partner_accepted') {
    if (booking.status !== 'requested' && booking.status !== 'payment_pending_verification') {
      return { ok: false, reason: 'Booking must be in requested/payment pending stage.' };
    }
    return { ok: true };
  }
  if (booking.status !== 'confirmed') {
    return { ok: false, reason: 'Booking payment must be confirmed first.' };
  }
  if (nextStage === 'on_the_way') {
    if (current !== 'confirmed') return { ok: false, reason: 'Only confirmed bookings can move to On the Way.' };
    return { ok: true };
  }
  if (nextStage === 'service_started') {
    if (current !== 'confirmed' && current !== 'on_the_way') {
      return { ok: false, reason: 'Service has already started or completed.' };
    }
    return { ok: true };
  }
  if (nextStage === 'completed') {
    if (current !== 'service_started' && current !== 'on_the_way' && current !== 'confirmed') {
      return { ok: false, reason: 'Booking is not ready to complete.' };
    }
    return { ok: true };
  }
  return { ok: false, reason: 'Invalid tracker stage transition.' };
}

/**
 * Generates deterministic verification token & scannable QR payload for confirmed bookings.
 */
export function buildBookingQrToken(bookingId: string, customerId: string, partnerId: string): string {
  const seed = `${bookingId}|${customerId}|${partnerId}|velopal_qr_v1`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 2246822507);
  }
  return `VP${((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).toUpperCase().slice(0, 10)}`;
}

export function buildBookingQrPayload(booking: {
  id: string;
  customerId: string;
  partnerId: string;
  qrToken?: string;
}): string {
  const token = (booking.qrToken || '').trim() || buildBookingQrToken(booking.id, booking.customerId, booking.partnerId);
  return `VPQR|${booking.id}|${token}`;
}

export function parseBookingQrPayload(
  raw: string
): { ok: true; bookingId: string; qrToken: string } | { ok: false; error: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Empty QR or verification code.' };
  }
  if (trimmed.startsWith('VPQR|')) {
    const parts = trimmed.split('|');
    const bookingId = (parts[1] || '').trim();
    const qrToken = (parts[2] || '').trim().toUpperCase();
    if (!bookingId || !/^VP[A-Z0-9]{4,20}$/.test(qrToken)) {
      return { ok: false, error: 'QR payload is damaged or invalid for VeloPal.' };
    }
    return { ok: true, bookingId, qrToken };
  }
  if (trimmed.startsWith('VP:')) {
    const parts = trimmed.split(':');
    const bookingId = (parts[1] || '').trim();
    const qrToken = (parts[2] || '').trim().toUpperCase();
    if (bookingId && /^VP[A-Z0-9]{4,20}$/.test(qrToken)) {
      return { ok: true, bookingId, qrToken };
    }
  }
  // Support manual token entry (just token or JSON)
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as { bookingId?: string; token?: string; qrToken?: string };
      const bookingId = String(obj.bookingId || '').trim();
      const qrToken = String(obj.qrToken || obj.token || '').trim().toUpperCase();
      if (bookingId && /^VP[A-Z0-9]{4,20}$/.test(qrToken)) {
        return { ok: true, bookingId, qrToken };
      }
    } catch {
      return { ok: false, error: 'Unrecognized JSON QR code.' };
    }
  }
  if (/^VP[A-Z0-9]{6,20}$/i.test(trimmed)) {
    return { ok: true, bookingId: '', qrToken: trimmed.toUpperCase() };
  }
  return { ok: false, error: 'Not a valid VeloPal check-in QR code.' };
}

export interface MonthlyAnalyticsReport {
  monthKey: string; // YYYY-MM
  label: string;
  totalBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  grossRevenue: number;
  platformCommission: number;
  partnerShare: number;
}

export interface AdminAnalyticsSummary {
  totalUsers: number;
  totalPartners: number;
  totalBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  activeConfirmedBookings: number;
  pendingPaymentsCount: number;
  pendingPaymentsAmount: number;
  grossRevenue: number;
  completedRevenue: number;
  platformCommission: number;
  partnerEarningsTotal: number;
  refundedTotal: number;
  netRevenueAfterRefunds: number;
  monthlyReports: MonthlyAnalyticsReport[];
}

export function computeAdminAnalytics(input: {
  usersCount: number;
  partnersCount: number;
  bookings: ReadonlyArray<{
    id?: string;
    date?: string;
    status?: BookingStatus | string;
    paymentStatus?: PaymentStatus | string;
    amount?: number;
    platformFee?: number;
    partnerEarning?: number;
    refunded?: boolean;
  }>;
  payments?: ReadonlyArray<{
    bookingId?: string;
    status?: PaymentStatus | string;
    amount?: number;
    refunded?: boolean;
  }>;
  refunds?: ReadonlyArray<{
    status?: string;
    refundAmount?: number;
  }>;
}): AdminAnalyticsSummary {
  let completedBookings = 0;
  let cancelledBookings = 0;
  let activeConfirmedBookings = 0;
  let grossRevenue = 0;
  let completedRevenue = 0;
  let platformCommission = 0;
  let partnerEarningsTotal = 0;
  const monthlyMap = new Map<string, MonthlyAnalyticsReport>();

  const formatMonthLabel = (key: string): string => {
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    if (!m) return key;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    return Number.isNaN(d.getTime())
      ? key
      : d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  };

  for (const b of input.bookings) {
    const amount = Math.max(0, Math.round(Number(b.amount || 0)));
    const fee = Math.max(0, Math.round(Number(b.platformFee ?? Math.round(amount * COMMISSION_RATE))));
    const earning = Math.max(0, Math.round(Number(b.partnerEarning ?? amount - fee)));
    const isPaidBooking =
      b.status === 'confirmed' || b.status === 'completed' || b.paymentStatus === 'approved';

    if (b.status === 'completed') completedBookings += 1;
    if (b.status === 'cancelled' || b.status === 'partner_declined') cancelledBookings += 1;
    if (b.status === 'confirmed') activeConfirmedBookings += 1;

    if (isPaidBooking && !b.refunded) {
      grossRevenue += amount;
      platformCommission += fee;
      partnerEarningsTotal += earning;
      if (b.status === 'completed') {
        completedRevenue += amount;
      }
    }

    const monthKey = typeof b.date === 'string' && /^\d{4}-\d{2}/.test(b.date) ? b.date.slice(0, 7) : 'Unknown';
    const existing = monthlyMap.get(monthKey) || {
      monthKey,
      label: formatMonthLabel(monthKey),
      totalBookings: 0,
      completedBookings: 0,
      cancelledBookings: 0,
      grossRevenue: 0,
      platformCommission: 0,
      partnerShare: 0,
    };
    existing.totalBookings += 1;
    if (b.status === 'completed') existing.completedBookings += 1;
    if (b.status === 'cancelled' || b.status === 'partner_declined') existing.cancelledBookings += 1;
    if (isPaidBooking && !b.refunded) {
      existing.grossRevenue += amount;
      existing.platformCommission += fee;
      existing.partnerShare += earning;
    }
    monthlyMap.set(monthKey, existing);
  }

  const pendingPaymentsList = (input.payments || []).filter((p) => p.status === 'pending_verification');
  const pendingPaymentsCount =
    pendingPaymentsList.length > 0
      ? pendingPaymentsList.length
      : input.bookings.filter((b) => b.status === 'payment_pending_verification').length;
  const pendingPaymentsAmount =
    pendingPaymentsList.length > 0
      ? pendingPaymentsList.reduce((acc, p) => acc + Math.max(0, Math.round(Number(p.amount || 0))), 0)
      : input.bookings
          .filter((b) => b.status === 'payment_pending_verification')
          .reduce((acc, b) => acc + Math.max(0, Math.round(Number(b.amount || 0))), 0);

  const refundedTotal = (input.refunds || [])
    .filter((r) => r.status === 'refunded')
    .reduce((acc, r) => acc + Math.max(0, Math.round(Number(r.refundAmount || 0))), 0);

  const monthlyReports = Array.from(monthlyMap.values()).sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );

  return {
    totalUsers: Math.max(0, input.usersCount),
    totalPartners: Math.max(0, input.partnersCount),
    totalBookings: input.bookings.length,
    completedBookings,
    cancelledBookings,
    activeConfirmedBookings,
    pendingPaymentsCount,
    pendingPaymentsAmount,
    grossRevenue,
    completedRevenue,
    platformCommission,
    partnerEarningsTotal,
    refundedTotal,
    netRevenueAfterRefunds: Math.max(0, grossRevenue - refundedTotal),
    monthlyReports,
  };
}

export interface PartnerEarningRow {
  bookingId: string;
  customerName: string;
  activity: string;
  date: string;
  startTime: string;
  status: BookingStatus | string;
  grossAmount: number;
  platformCommission: number;
  partnerShare: number;
}

export interface PartnerEarningsSummary {
  totalGrossEarned: number;
  completedEarnings: number;
  pendingEarnings: number;
  totalCommissionDeducted: number;
  completedCount: number;
  confirmedCount: number;
  rows: PartnerEarningRow[];
}

export function computePartnerEarningsBreakdown(
  bookings: ReadonlyArray<{
    id: string;
    customerName?: string;
    activity?: string;
    date?: string;
    startTime?: string;
    status?: BookingStatus | string;
    paymentStatus?: PaymentStatus | string;
    amount?: number;
    platformFee?: number;
    partnerEarning?: number;
    refunded?: boolean;
  }>
): PartnerEarningsSummary {
  let completedEarnings = 0;
  let pendingEarnings = 0;
  let totalCommissionDeducted = 0;
  let completedCount = 0;
  let confirmedCount = 0;
  const rows: PartnerEarningRow[] = [];

  for (const b of bookings) {
    if (b.refunded || b.status === 'cancelled' || b.status === 'partner_declined' || b.status === 'payment_failed') {
      continue;
    }
    const grossAmount = Math.max(0, Math.round(Number(b.amount || 0)));
    const platformCommission = Math.max(
      0,
      Math.round(Number(b.platformFee ?? Math.round(grossAmount * COMMISSION_RATE)))
    );
    const partnerShare = Math.max(0, Math.round(Number(b.partnerEarning ?? grossAmount - platformCommission)));

    if (b.status === 'completed') {
      completedEarnings += partnerShare;
      totalCommissionDeducted += platformCommission;
      completedCount += 1;
      rows.push({
        bookingId: b.id,
        customerName: b.customerName || 'Customer',
        activity: b.activity || 'coffee',
        date: b.date || '',
        startTime: b.startTime || '',
        status: b.status,
        grossAmount,
        platformCommission,
        partnerShare,
      });
    } else if (b.status === 'confirmed' || b.status === 'payment_pending_verification') {
      pendingEarnings += partnerShare;
      if (b.status === 'confirmed') {
        confirmedCount += 1;
        totalCommissionDeducted += platformCommission;
      }
      rows.push({
        bookingId: b.id,
        customerName: b.customerName || 'Customer',
        activity: b.activity || 'coffee',
        date: b.date || '',
        startTime: b.startTime || '',
        status: b.status || 'confirmed',
        grossAmount,
        platformCommission,
        partnerShare,
      });
    }
  }

  rows.sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));

  return {
    totalGrossEarned: completedEarnings + pendingEarnings,
    completedEarnings,
    pendingEarnings,
    totalCommissionDeducted,
    completedCount,
    confirmedCount,
    rows,
  };
}

export function isValidSupportStatusTransition(
  current: SupportTicketStatus,
  next: SupportTicketStatus
): boolean {
  if (current === next) return true;
  if (current === 'closed' && next !== 'open') return false;
  return ['open', 'in_progress', 'resolved', 'closed'].includes(next);
}

export interface PartnerMatchBreakdown {
  location: number;
  category: number;
  languages: number;
  availability: number;
  rating: number;
}

export interface PartnerMatchResult {
  eligible: boolean;
  score: number;
  tier: 'top' | 'strong' | 'good';
  reasons: string[];
  breakdown: PartnerMatchBreakdown;
  distanceKm?: number;
}

function normalizeMatchPlace(raw?: string): string {
  const cleaned = (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (cleaned === 'villupuram' || cleaned === 'villuppuram') return 'viluppuram';
  if (cleaned === 'trichy') return 'tiruchirappalli';
  if (cleaned === 'kanyakumari') return 'kanniyakumari';
  if (cleaned === 'tuticorin') return 'thoothukudi';
  if (cleaned === 'ooty') return 'nilgiris';
  return cleaned;
}

/**
 * Computes a real, deterministic compatibility score (0–100) from verified backend profile
 * & listing attributes (location, preferences/category, languages, availability, real ratings).
 * Never uses random or synthetic numbers.
 */
export function computePartnerMatchScore(
  user: Pick<UserProfile, 'uid' | 'district' | 'city' | 'interests' | 'languages' | 'approxLat' | 'approxLng'>,
  partner: Pick<
    PartnerListing,
    | 'uid'
    | 'district'
    | 'city'
    | 'approved'
    | 'available'
    | 'activities'
    | 'interests'
    | 'activityBadges'
    | 'verifiedBadges'
    | 'languages'
    | 'ratingAvg'
    | 'ratingCount'
    | 'completedMeets'
    | 'hourlyRate'
  >,
  context?: {
    selectedDistrict?: string;
    selectedCity?: string;
    activeCategory?: ActivityId | 'all';
    maxBudget?: number;
  }
): PartnerMatchResult {
  if (!partner.approved || !partner.available || partner.uid === user.uid || partner.hourlyRate <= 0) {
    return {
      eligible: false,
      score: 0,
      tier: 'good',
      reasons: [],
      breakdown: { location: 0, category: 0, languages: 0, availability: 0, rating: 0 },
    };
  }
  if (typeof context?.maxBudget === 'number' && partner.hourlyRate > context.maxBudget) {
    return {
      eligible: false,
      score: 0,
      tier: 'good',
      reasons: [],
      breakdown: { location: 0, category: 0, languages: 0, availability: 0, rating: 0 },
    };
  }

  const reasons: string[] = [];

  // 1. Location & permitted proximity (up to 30 pts)
  const targetDistrict = normalizeMatchPlace(context?.selectedDistrict || user.district);
  const targetCity = normalizeMatchPlace(context?.selectedCity || user.city);
  const pDistrict = normalizeMatchPlace(partner.district);
  const pCity = normalizeMatchPlace(partner.city);
  let locationPts = 0;
  let distanceKm: number | undefined;

  if (targetCity && pCity && targetCity === pCity && (!targetDistrict || targetDistrict === pDistrict)) {
    locationPts = 30;
    reasons.push(`In ${partner.city || partner.district}`);
  } else if (targetDistrict && pDistrict && targetDistrict === pDistrict) {
    locationPts = 22;
    reasons.push(`Same district (${partner.district})`);
  } else if (
    typeof user.approxLat === 'number' &&
    typeof user.approxLng === 'number' &&
    Number.isFinite(user.approxLat) &&
    Number.isFinite(user.approxLng)
  ) {
    const pCoords = getDistrictCoords(partner.district);
    const meters = haversineDistanceMeters(user.approxLat, user.approxLng, pCoords.lat, pCoords.lng);
    distanceKm = Math.round((meters / 1000) * 10) / 10;
    if (distanceKm <= 15) {
      locationPts = 26;
      reasons.push(`~${Math.max(1, Math.round(distanceKm))} km away`);
    } else if (distanceKm <= 40) {
      locationPts = 18;
      reasons.push(`~${Math.round(distanceKm)} km away`);
    } else if (distanceKm <= 80) {
      locationPts = 10;
      reasons.push(`~${Math.round(distanceKm)} km away`);
    }
  }

  // 2. Service category & customer interest alignment (up to 25 pts)
  const partnerActivities = partner.activities || [];
  const activeCat = context?.activeCategory && context.activeCategory !== 'all' ? context.activeCategory : undefined;
  let categoryPts = 0;
  const userTokens = (user.interests || [])
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);
  const partnerPreferenceTokens = new Set<string>([
    ...partnerActivities.map((a) => a.toLowerCase()),
    ...partnerActivities
      .map((a) => ACTIVITIES.find((m) => m.id === a)?.label.toLowerCase() || '')
      .filter(Boolean),
    ...(partner.interests || []).map((s) => s.trim().toLowerCase()),
    ...sanitizeActivityBadges(partner.verifiedBadges).map((s) => s.toLowerCase()),
    ...sanitizeActivityBadges(partner.activityBadges).map((s) => s.toLowerCase()),
  ]);

  let interestOverlap = 0;
  for (const tok of userTokens) {
    for (const pTok of partnerPreferenceTokens) {
      if (pTok === tok || pTok.includes(tok) || tok.includes(pTok)) {
        interestOverlap += 1;
        break;
      }
    }
  }

  if (activeCat) {
    if (partnerActivities.includes(activeCat)) {
      categoryPts += 15;
      const meta = ACTIVITIES.find((a) => a.id === activeCat);
      reasons.push(meta ? `${meta.shortLabel} match` : 'Category match');
    }
    categoryPts += Math.min(10, interestOverlap * 5);
  } else {
    if (interestOverlap >= 2) {
      categoryPts = 25;
      reasons.push(`${interestOverlap} shared interests`);
    } else if (interestOverlap === 1) {
      categoryPts = 16;
      reasons.push('Shared interest');
    } else if (partnerActivities.length >= 3) {
      categoryPts = 8;
    }
  }
  categoryPts = Math.min(25, categoryPts);

  // 3. Language overlap (up to 15 pts)
  const userLangs = new Set((user.languages || []).map((l) => l.trim().toLowerCase()).filter(Boolean));
  const sharedLangs = (partner.languages || []).filter((l) => userLangs.has(l.trim().toLowerCase()));
  const languagePts = sharedLangs.length >= 2 ? 15 : sharedLangs.length === 1 ? 10 : 0;
  if (sharedLangs.length > 0) {
    reasons.push(`Speaks ${sharedLangs.slice(0, 2).join(', ')}`);
  }

  // 4. Live availability (15 pts)
  const availabilityPts = 15;

  // 5. Real rating & track record (up to 15 pts — zero inflation for unrated partners)
  const ratingCount = Math.max(0, Number(partner.ratingCount || 0));
  const ratingAvg = ratingCount > 0 ? Math.min(5, Math.max(0, Number(partner.ratingAvg || 0))) : 0;
  const completedMeets = Math.max(0, Number(partner.completedMeets || 0));
  const ratingPts =
    (ratingCount > 0 ? Math.round((ratingAvg / 5) * 12) : 0) +
    (completedMeets >= 5 ? 3 : completedMeets >= 1 ? 1 : 0);
  if (ratingCount > 0 && ratingAvg >= 4.2) {
    reasons.push(`${ratingAvg.toFixed(1)}★ (${ratingCount})`);
  } else if (completedMeets >= 3) {
    reasons.push(`${completedMeets} meets done`);
  }

  const score = Math.min(100, Math.max(0, locationPts + categoryPts + languagePts + availabilityPts + ratingPts));
  const tier: PartnerMatchResult['tier'] = score >= 75 ? 'top' : score >= 55 ? 'strong' : 'good';

  return {
    eligible: true,
    score,
    tier,
    reasons: reasons.slice(0, 3),
    breakdown: {
      location: locationPts,
      category: categoryPts,
      languages: languagePts,
      availability: availabilityPts,
      rating: ratingPts,
    },
    ...(typeof distanceKm === 'number' ? { distanceKm } : {}),
  };
}

export interface EmergencyConfirmationSummary {
  hasEmergencyContact: boolean;
  emergencyContactLabel: string;
  bookingRefLabel: string;
  privacyNotice: string;
  honestyNotice: string;
  helplines: ReadonlyArray<{ label: string; number: string }>;
}

export function buildEmergencyConfirmationSummary(input: {
  bookingId?: string;
  meetingPlace?: string;
  otherPartyName?: string;
  emergencyContact?: EmergencyContact;
}): EmergencyConfirmationSummary {
  const ec = input.emergencyContact;
  const hasEmergencyContact = Boolean(ec?.name?.trim() && ec?.phone?.trim());
  const emergencyContactLabel = hasEmergencyContact
    ? `${ec!.name.trim()} (${ec!.relation || 'Contact'}) · ${ec!.phone.trim()}`
    : 'No emergency contact configured yet';

  const bookingParts = [
    input.bookingId ? `Booking #${input.bookingId.slice(0, 12)}` : '',
    input.otherPartyName ? `with ${input.otherPartyName}` : '',
    input.meetingPlace ? `at ${input.meetingPlace}` : '',
  ].filter(Boolean);

  return {
    hasEmergencyContact,
    emergencyContactLabel,
    bookingRefLabel: bookingParts.join(' · ') || 'General safety alert',
    privacyNotice:
      'Your location and emergency contact are shared strictly with the VeloPal Admin safety desk — never publicly or with other customers.',
    honestyNotice:
      'Submitting sends an immediate alert to the VeloPal Admin Dashboard. For urgent help, call local emergency services directly using the dial buttons below.',
    helplines: [
      { label: 'India Emergency', number: '112' },
      { label: 'Police', number: '100' },
      { label: 'Women Helpline', number: '181' },
    ],
  };
}

export interface FeeLedgerEntry {
  bookingId: string;
  date: string;
  startTime: string;
  customerName: string;
  partnerId: string;
  partnerName: string;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  status: string;
  feeLabel: string;
}

export interface PartnerCommissionSummary {
  partnerId: string;
  partnerName: string;
  bookingsCount: number;
  grossTotal: number;
  commissionTotal: number;
  netEarningsTotal: number;
}

export interface PlatformFeeLedgerSummary {
  totalPlatformEarnings: number;
  totalPartnerPayouts: number;
  totalGrossVolume: number;
  paidBookingsCount: number;
  bookingLedger: FeeLedgerEntry[];
  partnerCommissions: PartnerCommissionSummary[];
}

export function computePlatformFeeLedger(
  bookings: ReadonlyArray<{
    id: string;
    date?: string;
    startTime?: string;
    customerName?: string;
    partnerId?: string;
    partnerName?: string;
    amount?: number;
    platformFee?: number;
    partnerEarning?: number;
    commissionPercentApplied?: number;
    fixedFee?: number;
    platformFeeEnabledApplied?: boolean;
    status?: BookingStatus | string;
    paymentStatus?: PaymentStatus | string;
    refunded?: boolean;
  }>
): PlatformFeeLedgerSummary {
  let totalPlatformEarnings = 0;
  let totalPartnerPayouts = 0;
  let totalGrossVolume = 0;
  let paidBookingsCount = 0;
  const bookingLedger: FeeLedgerEntry[] = [];
  const byPartner = new Map<string, PartnerCommissionSummary>();

  for (const b of bookings) {
    const isPaid =
      (b.status === 'confirmed' || b.status === 'completed' || b.paymentStatus === 'approved') &&
      !b.refunded &&
      b.status !== 'cancelled' &&
      b.status !== 'partner_declined';

    if (!isPaid) continue;

    const amount = Math.max(0, Math.round(Number(b.amount || 0)));
    const platformFee = Math.max(
      0,
      Math.round(Number(b.platformFee ?? Math.round(amount * COMMISSION_RATE)))
    );
    const partnerEarning = Math.max(
      0,
      Math.round(Number(b.partnerEarning ?? Math.max(0, amount - platformFee)))
    );

    const feeLabel =
      b.platformFeeEnabledApplied === false || platformFee === 0
        ? 'No fee'
        : formatPlatformFeeLabel({
            commissionPercent: b.commissionPercentApplied,
            fixedPlatformFee: b.fixedFee,
            platformFeeEnabled: b.platformFeeEnabledApplied,
          });

    paidBookingsCount += 1;
    totalGrossVolume += amount;
    totalPlatformEarnings += platformFee;
    totalPartnerPayouts += partnerEarning;

    bookingLedger.push({
      bookingId: b.id,
      date: b.date || '',
      startTime: b.startTime || '',
      customerName: b.customerName || 'Customer',
      partnerId: b.partnerId || '',
      partnerName: b.partnerName || 'Partner',
      amount,
      platformFee,
      partnerEarning,
      status: String(b.status || 'confirmed'),
      feeLabel,
    });

    const pKey = b.partnerId || b.partnerName || 'unknown';
    const existing = byPartner.get(pKey) || {
      partnerId: pKey,
      partnerName: b.partnerName || 'Partner',
      bookingsCount: 0,
      grossTotal: 0,
      commissionTotal: 0,
      netEarningsTotal: 0,
    };
    existing.bookingsCount += 1;
    existing.grossTotal += amount;
    existing.commissionTotal += platformFee;
    existing.netEarningsTotal += partnerEarning;
    byPartner.set(pKey, existing);
  }

  bookingLedger.sort((a, b) => `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`));
  const partnerCommissions = Array.from(byPartner.values()).sort(
    (a, b) => b.commissionTotal - a.commissionTotal || b.grossTotal - a.grossTotal
  );

  return {
    totalPlatformEarnings,
    totalPartnerPayouts,
    totalGrossVolume,
    paidBookingsCount,
    bookingLedger,
    partnerCommissions,
  };
}

export type AdminBookingFilter = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled';

export interface AdminBookingSnapshotEntry {
  status: BookingStatus | string;
  trackerStage?: BookingTrackerStage | string;
}

export interface AdminBookingLike {
  id: string;
  customerId?: string;
  customerName?: string;
  partnerId?: string;
  partnerName?: string;
  activity?: string;
  date?: string;
  startTime?: string;
  durationHours?: number;
  meetingPlace?: string;
  city?: string;
  district?: string;
  amount?: number;
  platformFee?: number;
  partnerEarning?: number;
  status: BookingStatus | string;
  paymentStatus?: PaymentStatus | string;
  trackerStage?: BookingTrackerStage | string;
  partnerDecision?: string;
  cancellationReason?: string;
  cancelledBy?: string;
  receiptId?: string;
  onTheWayAt?: number;
  serviceStartedAt?: number;
  qrVerifiedAt?: number;
  completedAt?: number;
  paidAt?: { toMillis?: () => number } | number | null;
  refundedAt?: { toMillis?: () => number } | number | null;
  createdAt?: { toMillis?: () => number } | number | null;
  updatedAt?: { toMillis?: () => number } | number | null;
}

export function extractTimestampMs(value?: { toMillis?: () => number } | number | null): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && typeof value.toMillis === 'function') {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function matchesAdminBookingFilter(
  status: BookingStatus | string,
  filter: AdminBookingFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'pending') {
    return status === 'requested' || status === 'payment_pending_verification';
  }
  if (filter === 'confirmed') return status === 'confirmed';
  if (filter === 'completed') return status === 'completed';
  if (filter === 'cancelled') {
    return status === 'cancelled' || status === 'partner_declined' || status === 'payment_failed';
  }
  return true;
}

export function computeAdminBookingCounts<T extends { status: BookingStatus | string }>(bookings: ReadonlyArray<T>) {
  let pending = 0;
  let needsApproval = 0;
  let confirmed = 0;
  let completed = 0;
  let cancelled = 0;
  for (const b of bookings) {
    if (b.status === 'requested' || b.status === 'payment_pending_verification') pending += 1;
    if (b.status === 'payment_pending_verification') needsApproval += 1;
    if (b.status === 'confirmed') confirmed += 1;
    if (b.status === 'completed') completed += 1;
    if (b.status === 'cancelled' || b.status === 'partner_declined' || b.status === 'payment_failed') {
      cancelled += 1;
    }
  }
  return {
    all: bookings.length,
    pending,
    needsApproval,
    confirmed,
    completed,
    cancelled,
  };
}

export function filterAndSortAdminBookings<T extends AdminBookingLike>(
  bookings: ReadonlyArray<T>,
  filter: AdminBookingFilter,
  searchQuery: string
): T[] {
  const q = searchQuery.trim().toLowerCase();
  const filtered = bookings.filter((b) => {
    if (!matchesAdminBookingFilter(b.status, filter)) return false;
    if (!q) return true;
    const haystack = [
      b.id,
      b.customerName,
      b.partnerName,
      b.city,
      b.district,
      b.activity,
      b.meetingPlace,
      b.date,
      b.receiptId,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...filtered].sort((a, b) => {
    const aMs = Math.max(extractTimestampMs(a.createdAt), extractTimestampMs(a.updatedAt));
    const bMs = Math.max(extractTimestampMs(b.createdAt), extractTimestampMs(b.updatedAt));
    if (bMs !== aMs) return bMs - aMs;
    return `${b.date || ''} ${b.startTime || ''}`.localeCompare(`${a.date || ''} ${a.startTime || ''}`);
  });
}

export function detectAdminBookingChanges<T extends AdminBookingLike>(
  prevMap: ReadonlyMap<string, AdminBookingSnapshotEntry>,
  nextBookings: ReadonlyArray<T>
): {
  added: T[];
  statusChanged: Array<{ booking: T; previousStatus: string; previousStage?: string }>;
  nextMap: Map<string, AdminBookingSnapshotEntry>;
} {
  const added: T[] = [];
  const statusChanged: Array<{ booking: T; previousStatus: string; previousStage?: string }> = [];
  const nextMap = new Map<string, AdminBookingSnapshotEntry>();

  for (const booking of nextBookings) {
    const prev = prevMap.get(booking.id);
    if (!prev) {
      added.push(booking);
    } else if (
      prev.status !== booking.status ||
      (booking.trackerStage && prev.trackerStage !== booking.trackerStage)
    ) {
      statusChanged.push({
        booking,
        previousStatus: String(prev.status),
        previousStage: prev.trackerStage ? String(prev.trackerStage) : undefined,
      });
    }
    nextMap.set(booking.id, {
      status: booking.status,
      trackerStage: booking.trackerStage,
    });
  }

  return { added, statusChanged, nextMap };
}

export interface BookingTimelineEvent {
  id: string;
  title: string;
  detail: string;
  actor: 'customer' | 'partner' | 'admin' | 'system';
  timestampMs: number;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
}

export function buildAdminBookingTimeline(input: {
  booking: AdminBookingLike;
  messages?: ReadonlyArray<{
    id: string;
    senderName?: string;
    text: string;
    isSystem?: boolean;
    systemKey?: string;
    createdAt?: { toMillis?: () => number } | number | null;
  }>;
  activityEvents?: ReadonlyArray<{
    id: string;
    displayName?: string;
    eventType?: string;
    title: string;
    summary: string;
    changedFields?: string[];
    createdAt?: { toMillis?: () => number } | number | null;
  }>;
}): BookingTimelineEvent[] {
  const { booking, messages = [], activityEvents = [] } = input;
  const items: BookingTimelineEvent[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (dedupKey: string, item: BookingTimelineEvent) => {
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    items.push(item);
  };

  const createdMs = extractTimestampMs(booking.createdAt);
  if (createdMs > 0) {
    pushUnique('milestone:created', {
      id: 'milestone_created',
      title: 'Booking created',
      detail: `${booking.customerName || 'Customer'} requested ${booking.activity || 'outing'} with ${booking.partnerName || 'Partner'}.`,
      actor: 'customer',
      timestampMs: createdMs,
      tone: 'info',
    });
  }

  if (booking.paidAt) {
    const paidMs = extractTimestampMs(booking.paidAt);
    if (paidMs > 0) {
      pushUnique('milestone:paid', {
        id: 'milestone_paid',
        title: 'Payment verified',
        detail: `${formatINR(booking.amount || 0)} marked PAID${booking.receiptId ? ` · Receipt ${booking.receiptId}` : ''}.`,
        actor: 'admin',
        timestampMs: paidMs,
        tone: 'success',
      });
    }
  }

  if (booking.onTheWayAt && booking.onTheWayAt > 0) {
    pushUnique('milestone:on_the_way', {
      id: 'milestone_on_the_way',
      title: 'Partner on the way',
      detail: `${booking.partnerName || 'Partner'} started heading to ${booking.meetingPlace || 'the meeting spot'}.`,
      actor: 'partner',
      timestampMs: booking.onTheWayAt,
      tone: 'info',
    });
  }

  if (booking.serviceStartedAt && booking.serviceStartedAt > 0) {
    pushUnique('milestone:service_started', {
      id: 'milestone_service_started',
      title: booking.qrVerifiedAt ? 'QR check-in verified · Service started' : 'Service started',
      detail: `Outing session began at ${booking.meetingPlace || 'the public venue'}.`,
      actor: 'partner',
      timestampMs: booking.serviceStartedAt,
      tone: 'success',
    });
  }

  if (booking.completedAt && booking.completedAt > 0) {
    pushUnique('milestone:completed', {
      id: 'milestone_completed',
      title: 'Outing completed',
      detail: `Booking marked completed with ${booking.partnerName || 'Partner'}.`,
      actor: 'partner',
      timestampMs: booking.completedAt,
      tone: 'success',
    });
  }

  if (booking.refundedAt) {
    const refMs = extractTimestampMs(booking.refundedAt);
    if (refMs > 0) {
      pushUnique('milestone:refunded', {
        id: 'milestone_refunded',
        title: 'Refund processed',
        detail: booking.cancellationReason || 'Booking refund recorded.',
        actor: 'admin',
        timestampMs: refMs,
        tone: 'warning',
      });
    }
  }

  for (const ev of activityEvents) {
    const ts = extractTimestampMs(ev.createdAt);
    const key = `act:${ev.eventType || ''}:${ev.title}:${ev.summary}`;
    const actor: BookingTimelineEvent['actor'] =
      ev.eventType === 'payment_verified'
        ? 'admin'
        : ev.displayName && booking.partnerName && ev.displayName === booking.partnerName
        ? 'partner'
        : 'customer';
    pushUnique(key, {
      id: `act_${ev.id}`,
      title: ev.title,
      detail: ev.summary,
      actor,
      timestampMs: ts,
      tone:
        ev.eventType === 'booking_cancelled' || ev.eventType === 'refund_requested'
          ? 'danger'
          : ev.eventType === 'payment_verified'
          ? 'success'
          : 'info',
    });
  }

  for (const msg of messages) {
    if (!msg.isSystem) continue;
    const ts = extractTimestampMs(msg.createdAt);
    pushUnique(`msg:${msg.systemKey || msg.id}:${msg.text}`, {
      id: `msg_${msg.id}`,
      title: msg.senderName || 'Booking Timeline',
      detail: msg.text,
      actor: 'system',
      timestampMs: ts,
      tone:
        msg.systemKey === 'booking_cancelled'
          ? 'danger'
          : msg.systemKey === 'payment_confirmed' ||
            msg.systemKey === 'booking_approved' ||
            msg.systemKey === 'booking_completed'
          ? 'success'
          : 'neutral',
    });
  }

  return items.sort((a, b) => b.timestampMs - a.timestampMs);
}

export function validateCommunityPostInput(input: {
  title?: string;
  body?: string;
  category?: string;
  district?: string;
  city?: string;
}):
  | {
      ok: true;
      data: {
        title: string;
        body: string;
        category: PostCategory;
        district: string;
        city: string;
      };
    }
  | { ok: false; error: string } {
  const rawTitle = (input.title || '').trim();
  const rawBody = (input.body || '').trim();
  if (rawTitle.length < 3 || rawTitle.length > 90) {
    return { ok: false, error: 'Title must be between 3 and 90 characters.' };
  }
  if (rawBody.length < 8 || rawBody.length > 600) {
    return { ok: false, error: 'Post message must be between 8 and 600 characters.' };
  }
  const titleCheck = sanitizeChatMessage(rawTitle);
  const bodyCheck = sanitizeChatMessage(rawBody);
  if (titleCheck.hadBannedTerm || bodyCheck.hadBannedTerm) {
    return { ok: false, error: 'Posts must stay platonic and strictly on VeloPal.' };
  }
  const validCategories: readonly PostCategory[] = ['looking_for_pal', 'free_weekend', 'general'];
  const category: PostCategory = validCategories.includes(input.category as PostCategory)
    ? (input.category as PostCategory)
    : 'looking_for_pal';
  const district = (input.district || '').trim().slice(0, 60) || 'Chennai';
  const city = (input.city || '').trim().slice(0, 60) || district;

  return {
    ok: true,
    data: {
      title: titleCheck.text,
      body: bodyCheck.text,
      category,
      district,
      city,
    },
  };
}

function normalizeCityToken(value?: string): string {
  return (value || '').trim().toLowerCase();
}

export function matchesUserCityOrDistrict(
  post: Pick<CommunityPost, 'city' | 'district'>,
  userCity?: string,
  userDistrict?: string
): boolean {
  const targetCity = normalizeCityToken(userCity);
  const targetDistrict = normalizeCityToken(userDistrict);
  const postCity = normalizeCityToken(post.city);
  const postDistrict = normalizeCityToken(post.district);

  if (targetCity) {
    return postCity === targetCity || (!postCity && postDistrict === targetDistrict);
  }
  if (targetDistrict) {
    return postDistrict === targetDistrict || postCity === targetDistrict;
  }
  return false;
}

export function filterCommunityPosts(params: {
  posts: ReadonlyArray<CommunityPost>;
  filter: PostFilterId;
  currentUid: string;
  userCity?: string;
  userDistrict?: string;
  blockedAuthorIds?: ReadonlyArray<string>;
  search?: string;
}): CommunityPost[] {
  const blocked = new Set(params.blockedAuthorIds || []);
  const q = (params.search || '').trim().toLowerCase();

  return params.posts
    .filter((post) => {
      if (post.removedByAdmin) return false;
      if (blocked.has(post.authorId) && post.authorId !== params.currentUid) return false;
      if (params.filter === 'my_posts') {
        if (post.authorId !== params.currentUid) return false;
      } else if (params.filter === 'my_city') {
        if (!matchesUserCityOrDistrict(post, params.userCity, params.userDistrict)) return false;
      } else if (params.filter === 'looking_for_pal') {
        if (post.category !== 'looking_for_pal') return false;
      } else if (params.filter === 'free_weekend') {
        if (post.category !== 'free_weekend') return false;
      }
      if (!q) return true;
      return `${post.title} ${post.body} ${post.city} ${post.district} ${post.authorName}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function hasUnreadCityPosts(params: {
  posts: ReadonlyArray<Pick<CommunityPost, 'authorId' | 'city' | 'district' | 'removedByAdmin' | 'createdAtMs'>>;
  currentUid: string;
  userCity?: string;
  userDistrict?: string;
  lastVisitedMs: number;
  blockedAuthorIds?: ReadonlyArray<string>;
}): boolean {
  const blocked = new Set(params.blockedAuthorIds || []);
  return params.posts.some((post) => {
    if (post.removedByAdmin) return false;
    if (post.authorId === params.currentUid) return false;
    if (blocked.has(post.authorId)) return false;
    if (post.createdAtMs <= params.lastVisitedMs) return false;
    return matchesUserCityOrDistrict(post, params.userCity, params.userDistrict);
  });
}

export type FloatingSosOverlayKind =
  | 'none'
  | 'partner_profile'
  | 'partner_details'
  | 'booking_form'
  | 'payment'
  | 'confirmation'
  | 'other_modal';

export function hasRelevantActiveOrConfirmedBooking(
  activeBookings?: ReadonlyArray<{ status?: string; trackerStage?: string }>
): boolean {
  if (!Array.isArray(activeBookings)) return false;
  return activeBookings.some((b) => {
    if (b.status === 'confirmed') return true;
    return b.trackerStage === 'on_the_way' || b.trackerStage === 'service_started';
  });
}

export function isLiveOrActiveBookingSosEnlarged(params: {
  subPage?: string | null;
  activeBookings?: ReadonlyArray<{ status?: string; trackerStage?: string }>;
}): boolean {
  if (params.subPage === 'live_tracking') return true;
  return hasRelevantActiveOrConfirmedBooking(params.activeBookings);
}

/**
 * Strict floating SOS visibility:
 * - Never shown on partner profile popup, partner details, partner selection (Search),
 *   booking form, payment screen, or booking confirmation popup.
 * - Shown ONLY on Home (when no sheet/popup is open) or during an active/confirmed booking
 *   (live_tracking, or Bookings/Chat while an active or confirmed booking exists).
 */
export function shouldShowFloatingSos(params: {
  hasActiveSosOverlay?: boolean;
  activeTab: string;
  subPage?: string | null;
  modalKind?: FloatingSosOverlayKind;
  activeBookings?: ReadonlyArray<{ status?: string; trackerStage?: string }>;
}): boolean {
  if (params.hasActiveSosOverlay) return false;
  if (params.modalKind && params.modalKind !== 'none') return false;

  const sub = params.subPage || null;
  if (sub === 'live_tracking') return true;
  if (sub) return false;

  if (params.activeTab === 'home') return true;

  if (params.activeTab === 'bookings' || params.activeTab === 'chat') {
    return hasRelevantActiveOrConfirmedBooking(params.activeBookings);
  }

  return false;
}

export type PartnerBookingStep = 'profile' | 'book' | 'confirm' | 'pay';

export interface PartnerBookingPresentation {
  step: PartnerBookingStep;
  mode: 'fullscreen';
  title: string;
  subtitle?: string;
  backLabel: string;
  closeLabel: string;
  overlayKind: FloatingSosOverlayKind;
  showFloatingSos: false;
  showBottomNav: false;
}

export function getPartnerBookingPresentation(
  step: PartnerBookingStep,
  partnerName: string,
  subtitle?: string
): PartnerBookingPresentation {
  const safeName = (partnerName || 'Companion').trim() || 'Companion';
  switch (step) {
    case 'profile':
      return {
        step: 'profile',
        mode: 'fullscreen',
        title: safeName,
        subtitle,
        backLabel: 'Back to browse',
        closeLabel: 'Close partner profile',
        overlayKind: 'partner_profile',
        showFloatingSos: false,
        showBottomNav: false,
      };
    case 'book':
      return {
        step: 'book',
        mode: 'fullscreen',
        title: 'Book outing',
        subtitle: `with ${safeName}`,
        backLabel: 'Back to partner profile',
        closeLabel: 'Close booking',
        overlayKind: 'booking_form',
        showFloatingSos: false,
        showBottomNav: false,
      };
    case 'confirm':
      return {
        step: 'confirm',
        mode: 'fullscreen',
        title: 'Booking created',
        subtitle: `with ${safeName}`,
        backLabel: 'View My Bookings',
        closeLabel: 'Close booking confirmation',
        overlayKind: 'confirmation',
        showFloatingSos: false,
        showBottomNav: false,
      };
    case 'pay':
      return {
        step: 'pay',
        mode: 'fullscreen',
        title: 'UPI payment',
        subtitle,
        backLabel: 'Back to booking summary',
        closeLabel: 'Close payment',
        overlayKind: 'payment',
        showFloatingSos: false,
        showBottomNav: false,
      };
  }
}

export interface VisualViewportFrame {
  useDynamicViewportHeight: boolean;
  heightPx: number | null;
  topPx: number;
  keyboardOpen: boolean;
}

/**
 * Keeps full-screen pages sized to 100dvh normally, and shrinks cleanly to
 * visualViewport.height when an on-screen mobile keyboard opens so sticky CTAs
 * and inputs are never hidden behind iOS/Android keyboards or browser bars.
 */
export function computeVisualViewportFrame(params: {
  windowHeight: number;
  visualHeight?: number | null;
  visualOffsetTop?: number | null;
}): VisualViewportFrame {
  const wh = Math.max(320, Math.round(params.windowHeight || 0));
  const vh =
    typeof params.visualHeight === 'number' && Number.isFinite(params.visualHeight) && params.visualHeight > 180
      ? Math.round(params.visualHeight)
      : null;
  const topPx =
    typeof params.visualOffsetTop === 'number' && Number.isFinite(params.visualOffsetTop) && params.visualOffsetTop > 0
      ? Math.round(params.visualOffsetTop)
      : 0;

  if (vh !== null && wh - vh > 90) {
    return {
      useDynamicViewportHeight: false,
      heightPx: vh,
      topPx,
      keyboardOpen: true,
    };
  }

  return {
    useDynamicViewportHeight: true,
    heightPx: null,
    topPx: 0,
    keyboardOpen: false,
  };
}

export interface FloatingSosPlacement {
  rightPx: number;
  anchorTop: number;
  offsetY: number;
  minOffset: number;
  maxOffset: number;
  resolvedTop: number;
  buttonSize: number;
  profileCenterX: number;
}

/**
 * Computes one unified floating SOS button placement across the entire app:
 * - Centered horizontally directly above the Profile tab icon (using measured rect or exact nav math)
 * - Positioned 12px above the top edge of the floating tab bar (or safe baseline with safe-area inset)
 * - Automatically lifted 12px above any active sticky bottom bar or open soft keyboard
 * - Draggable only upward up to the sticky header clearance (never onto the tab bar/sticky bar/keyboard)
 */
export function computeFloatingSosPlacement(params: {
  viewportWidth: number;
  viewportHeight: number;
  enlarged?: boolean;
  savedOffsetY?: number;
  safeAreaBottom?: number;
  keyboardInset?: number;
  avoidBarTopPx?: number | null;
  tabBarTopPx?: number | null;
  profileCenterX?: number | null;
}): FloatingSosPlacement {
  const vw = Math.max(280, Math.round(params.viewportWidth || 412));
  const vh = Math.max(420, Math.round(params.viewportHeight || 800));
  const buttonSize = params.enlarged ? 64 : 56;
  const headerSafeTop = 84;
  const safeBottom = Math.max(0, Math.round(params.safeAreaBottom || 0));
  const keyboardInset = Math.max(0, Math.round(params.keyboardInset || 0));

  // Mirror <nav class="w-[calc(100%-24px)] max-w-md"> + inner "p-1.5 grid grid-cols-5"
  const fallbackNavWidth = Math.min(Math.max(240, vw - 24), 448);
  const fallbackNavRightGap = (vw - fallbackNavWidth) / 2;
  const fallbackColWidth = (fallbackNavWidth - 12) / 5;
  const fallbackProfileCenterX = vw - (fallbackNavRightGap + 6 + fallbackColWidth / 2);

  const profileCenterX =
    typeof params.profileCenterX === 'number' && Number.isFinite(params.profileCenterX)
      ? params.profileCenterX
      : fallbackProfileCenterX;

  const profileCenterFromRight = vw - profileCenterX;
  const rawRight = Math.round(profileCenterFromRight - buttonSize / 2);
  const rightPx = Math.min(vw - buttonSize - 8, Math.max(8, rawRight));

  // Floating tab bar sits bottom-3 (12px) + safeBottom, height = 60px (p-1.5 + h-12) -> top at vh - 72 - safeBottom
  const defaultTabBarTop = vh - 72 - safeBottom;
  const resolvedTabBarTop =
    typeof params.tabBarTopPx === 'number' && Number.isFinite(params.tabBarTopPx)
      ? Math.min(defaultTabBarTop, params.tabBarTopPx)
      : defaultTabBarTop;

  let maxBottomEdge = resolvedTabBarTop - 12;

  if (typeof params.avoidBarTopPx === 'number' && Number.isFinite(params.avoidBarTopPx)) {
    maxBottomEdge = Math.min(maxBottomEdge, Math.round(params.avoidBarTopPx) - 12);
  }
  if (keyboardInset > 0) {
    maxBottomEdge = Math.min(maxBottomEdge, vh - keyboardInset - 12);
  }

  const anchorTop = Math.max(headerSafeTop, Math.round(maxBottomEdge - buttonSize));
  const minOffset = Math.min(0, headerSafeTop - anchorTop);
  const maxOffset = 0;

  const rawSaved = Number.isFinite(params.savedOffsetY) ? Number(params.savedOffsetY) : 0;
  // Saved offsets are stored <= 0 (distance lifted above anchorTop)
  const offsetY = Math.min(maxOffset, Math.max(minOffset, Math.min(0, Math.round(rawSaved))));

  return {
    rightPx,
    anchorTop,
    offsetY,
    minOffset,
    maxOffset,
    resolvedTop: Math.max(headerSafeTop, anchorTop + offsetY),
    buttonSize,
    profileCenterX,
  };
}

export interface SimpleRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function sosRectsOverlap(a: SimpleRect, b: SimpleRect, pad = 0): boolean {
  return !(
    a.right + pad <= b.left ||
    a.left - pad >= b.right ||
    a.bottom + pad <= b.top ||
    a.top - pad >= b.bottom
  );
}

export const FLOATING_SOS_REQUIRED_SCREENS = [
  'Home',
  'ActiveBooking',
] as const;

export function auditFloatingSosCoverage(
  coveredScreens: ReadonlyArray<string>,
  hasOverlapViolation = false
): { ok: boolean; missing: string[]; covered: string[]; overlapViolation: boolean } {
  const set = new Set(coveredScreens.map((s) => s.trim().toLowerCase()));
  const missing = FLOATING_SOS_REQUIRED_SCREENS.filter((s) => !set.has(s.toLowerCase()));
  return {
    ok: missing.length === 0 && !hasOverlapViolation,
    missing: [...missing],
    covered: [...FLOATING_SOS_REQUIRED_SCREENS],
    overlapViolation: hasOverlapViolation,
  };
}

export const SOS_ESCALATION_SECONDS = 60;
export const SOS_PUSH_REPEAT_INTERVAL_MS = 20_000;
export const SOS_PUSH_MAX_REPEATS = 30;
export const HONEST_BROWSER_ALARM_NOTICE =
  'Browsers cannot play a looping alarm when the app is fully closed. For guaranteed alerts keep Alarm mode on, or use the future native app.';
export const IOS_PUSH_SOUND_NOTICE =
  'On iPhone, tap Share, then Add to Home Screen, then open VeloPal from the Home Screen. iOS only plays a normal notification sound.';

export function getSosAlertCreatedAtMs(alert: {
  createdAtMs?: number;
  lastLocationAt?: number;
  createdAt?: { toMillis?: () => number } | null;
}): number {
  if (typeof alert.createdAtMs === 'number' && Number.isFinite(alert.createdAtMs) && alert.createdAtMs > 0) {
    return alert.createdAtMs;
  }
  const fromTs = alert.createdAt?.toMillis?.();
  if (typeof fromTs === 'number' && Number.isFinite(fromTs) && fromTs > 0) {
    return fromTs;
  }
  if (typeof alert.lastLocationAt === 'number' && Number.isFinite(alert.lastLocationAt) && alert.lastLocationAt > 0) {
    return alert.lastLocationAt;
  }
  return Date.now();
}

export interface SosEscalationState {
  elapsedSeconds: number;
  isUnacknowledged: boolean;
  isEscalated60s: boolean;
  sirenCadence: 'stopped' | 'normal' | 'escalated';
  userBannerText: string | null;
}

export function getSosEscalationState(
  alert: {
    status?: string;
    createdAtMs?: number;
    lastLocationAt?: number;
    createdAt?: { toMillis?: () => number } | null;
  } | null | undefined,
  nowMs = Date.now()
): SosEscalationState {
  if (!alert || alert.status !== 'active') {
    return {
      elapsedSeconds: 0,
      isUnacknowledged: false,
      isEscalated60s: false,
      sirenCadence: 'stopped',
      userBannerText: null,
    };
  }
  const createdMs = getSosAlertCreatedAtMs(alert);
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
  const isEscalated60s = elapsedSeconds >= SOS_ESCALATION_SECONDS;
  return {
    elapsedSeconds,
    isUnacknowledged: true,
    isEscalated60s,
    sirenCadence: isEscalated60s ? 'escalated' : 'normal',
    userBannerText: isEscalated60s
      ? 'No admin has responded. Tap Call 112 immediately if you are in danger.'
      : null,
  };
}

export function buildSosPushPayloadSpec(input: {
  alertId: string;
  userName?: string;
  city?: string;
  district?: string;
  role?: string;
  attempt?: number;
}): {
  title: string;
  body: string;
  tag: string;
  renotify: true;
  requireInteraction: true;
  targetScreen: 'admin_sos_reports';
  targetId: string;
  url: string;
} {
  const safeName = (input.userName || 'VeloPal Member').trim().slice(0, 60) || 'VeloPal Member';
  const loc = (input.city || input.district || '').trim().slice(0, 40);
  const roleLabel = input.role === 'partner' ? 'Partner' : 'Customer';
  const attemptSuffix = input.attempt && input.attempt > 1 ? ` (Alert #${input.attempt})` : '';
  const body = loc
    ? `${safeName} (${roleLabel}) in ${loc} triggered SOS! Tap to respond${attemptSuffix}.`
    : `${safeName} (${roleLabel}) triggered SOS! Tap to respond${attemptSuffix}.`;

  return {
    title: 'SOS EMERGENCY',
    body,
    tag: `vp-sos-${input.alertId}`,
    renotify: true,
    requireInteraction: true,
    targetScreen: 'admin_sos_reports',
    targetId: input.alertId,
    url: `/?notif=admin_sos_reports&alertId=${encodeURIComponent(input.alertId)}`,
  };
}

export function shouldRepeatSosPush(input: {
  status?: string;
  attemptCount: number;
  lastPushAtMs: number;
  nowMs?: number;
}): boolean {
  if (input.status !== 'active') return false;
  if (input.attemptCount >= SOS_PUSH_MAX_REPEATS) return false;
  const now = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  return now - input.lastPushAtMs >= SOS_PUSH_REPEAT_INTERVAL_MS;
}

export const CUSTOMER_ARCHIVABLE_BOOKING_STATUSES: ReadonlyArray<string> = [
  'cancelled',
  'completed',
  'partner_declined',
  'payment_failed',
];

export interface CustomerArchiveEligibility {
  eligible: boolean;
  needsCancellation: boolean;
  reason: string;
}

export function canCustomerArchiveBooking(
  booking: { customerId?: string; status?: string; customerArchived?: boolean },
  viewerUid: string,
  paymentStatus?: string
): CustomerArchiveEligibility {
  if (!viewerUid || booking.customerId !== viewerUid) {
    return {
      eligible: false,
      needsCancellation: false,
      reason: 'Only the customer who created this booking can remove it.',
    };
  }
  if (booking.customerArchived) {
    return {
      eligible: false,
      needsCancellation: false,
      reason: 'This booking has already been removed from My Bookings.',
    };
  }
  if (booking.status === 'disputed') {
    return {
      eligible: false,
      needsCancellation: false,
      reason: 'Disputed bookings remain locked until Admin finishes the review.',
    };
  }
  if (!booking.status || !CUSTOMER_ARCHIVABLE_BOOKING_STATUSES.includes(booking.status)) {
    return {
      eligible: false,
      needsCancellation: booking.status === 'requested' || booking.status === 'confirmed' || booking.status === 'payment_pending_verification',
      reason: 'Active bookings cannot be deleted. Please cancel this booking first.',
    };
  }
  if (paymentStatus === 'pending_verification') {
    return {
      eligible: false,
      needsCancellation: false,
      reason: 'This booking has a payment proof awaiting Admin verification and cannot be removed yet.',
    };
  }
  return {
    eligible: true,
    needsCancellation: false,
    reason: 'Removes this booking from My Bookings while keeping payment receipts and Admin history intact.',
  };
}

export function isBookingVisibleInCustomerList(booking: { customerArchived?: boolean }): boolean {
  return booking.customerArchived !== true;
}





