import QRCode from 'qrcode';
import { isMissingOrPlaceholder } from '../constants/env';
import type { PaymentProviderId, ReceiverVpaStatus } from '../types';
import {
  buildUpiDeepLink,
  formatUpiTransactionRef,
  validateReceiverVpaDetailed,
} from '../utils/logic';

export interface UpiLinkResult {
  ok: boolean;
  link?: string;
  qrDataUrl?: string;
  upiId?: string;
  advisory?: string;
  error?: string;
}

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'bhim' | 'chooser';

export type UpiLaunchOutcome =
  | 'idle'
  | 'launching'
  | 'returned'
  | 'not_installed'
  | 'unsupported_device'
  | 'iframe_hint'
  | 'failed'
  | 'cancelled';

export interface UpiAppOption {
  id: UpiAppId;
  label: string;
  shortLabel: string;
  androidPackage?: string;
  iosScheme?: string;
  accentClass: string;
}

export const UPI_APPS: readonly UpiAppOption[] = [
  {
    id: 'gpay',
    label: 'Google Pay',
    shortLabel: 'GPay',
    androidPackage: 'com.google.android.apps.nbu.paisa.user',
    iosScheme: 'tez://upi/pay',
    accentClass: 'from-sky-500 to-blue-600',
  },
  {
    id: 'phonepe',
    label: 'PhonePe',
    shortLabel: 'PhonePe',
    androidPackage: 'com.phonepe.app',
    iosScheme: 'phonepe://pay',
    accentClass: 'from-purple-600 to-indigo-600',
  },
  {
    id: 'paytm',
    label: 'Paytm',
    shortLabel: 'Paytm',
    androidPackage: 'net.one97.paytm',
    iosScheme: 'paytmmp://pay',
    accentClass: 'from-cyan-500 to-sky-600',
  },
  {
    id: 'bhim',
    label: 'BHIM',
    shortLabel: 'BHIM',
    androidPackage: 'in.org.npci.upiapp',
    iosScheme: 'bhim://pay',
    accentClass: 'from-orange-500 to-emerald-600',
  },
  {
    id: 'chooser',
    label: 'Other UPI app',
    shortLabel: 'All apps',
    accentClass: 'from-emerald-500 to-teal-500',
  },
] as const;

export interface UpiEnvironment {
  platform: 'android' | 'ios' | 'desktop';
  inIframe: boolean;
  supportsAppLaunch: boolean;
}

export function detectUpiEnvironment(
  userAgent?: string,
  inIframeOverride?: boolean
): UpiEnvironment {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
      ? navigator.userAgent || ''
      : '';
  const lower = ua.toLowerCase();
  const isAndroid = lower.includes('android');
  const isIos = /iphone|ipad|ipod/.test(lower);
  const platform: UpiEnvironment['platform'] = isAndroid
    ? 'android'
    : isIos
    ? 'ios'
    : 'desktop';

  let inIframe = false;
  if (typeof inIframeOverride === 'boolean') {
    inIframe = inIframeOverride;
  } else if (typeof window !== 'undefined') {
    try {
      inIframe = window.self !== window.top;
    } catch {
      inIframe = true;
    }
  }

  return {
    platform,
    inIframe,
    supportsAppLaunch: platform === 'android' || platform === 'ios',
  };
}

/**
 * Builds a strictly validated upi://pay deep link with two-decimal amount,
 * strictly alphanumeric transaction reference (`tr`), optional MCC (`mc`),
 * and URL-encoded payee name & note.
 * Refuses empty, malformed, booking-ID, email, unsupported, or placeholder UPI IDs.
 */
export function buildValidatedUpiLink(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
  reference?: string;
  merchantCode?: string;
  paymentProvider?: PaymentProviderId;
  receiverVpaStatus?: ReceiverVpaStatus;
  vpaLastError?: string;
}): UpiLinkResult {
  const cleanId = (params.upiId || '').trim();
  if (isMissingOrPlaceholder(cleanId)) {
    return {
      ok: false,
      error: 'Receiver UPI ID is not configured yet. Ask Admin to configure a valid UPI ID in Settings.',
    };
  }
  const check = validateReceiverVpaDetailed(cleanId, {
    receiverVpaStatus: params.receiverVpaStatus,
    vpaLastError: params.vpaLastError,
    merchantCode: params.merchantCode,
    paymentProvider: params.paymentProvider,
  });
  if (!check.ok) {
    return {
      ok: false,
      error: check.error || 'Receiver UPI VPA is invalid or unsupported.',
    };
  }
  if (params.reference && check.normalized.toLowerCase() === params.reference.trim().toLowerCase()) {
    return {
      ok: false,
      error: 'A booking reference ID cannot be used as the receiver UPI ID.',
    };
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return {
      ok: false,
      error: 'Payment amount must be greater than zero.',
    };
  }

  const cleanNote = (params.note || 'VeloPal booking')
    .replace(/[^a-zA-Z0-9 ._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);

  const link = buildUpiDeepLink({
    upiId: check.normalized,
    payeeName: params.payeeName || 'VeloPal',
    amount: params.amount,
    note: cleanNote || 'VeloPal booking',
    reference: formatUpiTransactionRef(params.reference || ''),
    merchantCode: params.merchantCode,
  });
  return { ok: true, link, upiId: check.normalized, advisory: check.advisory };
}

/**
 * Converts a validated upi://pay?... link into the platform-appropriate launch URL
 * for Android Intents (chooser or targeted package) or iOS app URL schemes.
 */
export function buildUpiAppLaunchUrl(
  baseUpiLink: string,
  appId: UpiAppId,
  platform: UpiEnvironment['platform']
): string {
  if (!baseUpiLink || !baseUpiLink.startsWith('upi://pay?')) return '';
  const query = baseUpiLink.slice('upi://pay?'.length);
  if (!query || !query.includes('pa=') || !query.includes('am=')) return '';

  const option = UPI_APPS.find((a) => a.id === appId);
  if (platform === 'android') {
    if (option?.androidPackage) {
      return `intent://pay?${query}#Intent;scheme=upi;package=${option.androidPackage};action=android.intent.action.VIEW;end`;
    }
    return `intent://pay?${query}#Intent;scheme=upi;action=android.intent.action.VIEW;end`;
  }
  if (platform === 'ios' && option?.iosScheme) {
    return `${option.iosScheme}?${query}`;
  }
  return baseUpiLink;
}

export async function generateUpiQrDataUrl(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
  reference?: string;
  merchantCode?: string;
  paymentProvider?: PaymentProviderId;
  receiverVpaStatus?: ReceiverVpaStatus;
  vpaLastError?: string;
}): Promise<UpiLinkResult> {
  const built = buildValidatedUpiLink(params);
  if (!built.ok || !built.link) return built;
  try {
    const qrDataUrl = await QRCode.toDataURL(built.link, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
    });
    return {
      ok: true,
      link: built.link,
      upiId: built.upiId,
      advisory: built.advisory,
      qrDataUrl,
    };
  } catch {
    return {
      ok: false,
      link: built.link,
      upiId: built.upiId,
      error: 'Could not generate payment QR code.',
    };
  }
}

export interface VpaServerVerifyResult {
  ok: boolean;
  vpa: string;
  status: ReceiverVpaStatus;
  customerName?: string;
  message: string;
}

export async function validateReceiverVpaViaApi(
  vpa: string,
  merchantCode?: string,
  authToken?: string,
  paymentProvider: PaymentProviderId = 'manual_upi'
): Promise<VpaServerVerifyResult> {
  try {
    const res = await fetch('/api/payments/validate-vpa', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ vpa, merchantCode, paymentProvider }),
    });
    const data = (await res.json()) as Partial<VpaServerVerifyResult>;
    return {
      ok: Boolean(data.ok),
      vpa: String(data.vpa || vpa),
      status: (data.status as ReceiverVpaStatus) || (data.ok ? 'format_valid_unverified' : 'unsupported'),
      customerName: data.customerName,
      message: String(data.message || 'Checked receiver VPA.'),
    };
  } catch {
    const local = validateReceiverVpaDetailed(vpa, { merchantCode, paymentProvider });
    return {
      ok: local.ok,
      vpa: local.normalized || vpa,
      status: local.ok ? 'format_valid_unverified' : 'unsupported',
      message: local.error || local.advisory || 'Format valid locally (server check unreachable).',
    };
  }
}

const PENDING_UPI_STORAGE_KEY = 'vp_pending_upi_payment';
const PENDING_UPI_MAX_AGE_MS = 15 * 60 * 1000;

export interface PendingUpiSession {
  bookingId: string;
  amount: number;
  appId: UpiAppId;
  appLabel: string;
  launchedAt: number;
}

export function savePendingUpiSession(session: PendingUpiSession): void {
  try {
    sessionStorage.setItem(PENDING_UPI_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage limits / private browsing errors
  }
}

export function readPendingUpiSession(nowMs = Date.now()): PendingUpiSession | null {
  try {
    const raw = sessionStorage.getItem(PENDING_UPI_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingUpiSession>;
    if (
      !parsed ||
      typeof parsed.bookingId !== 'string' ||
      !parsed.bookingId ||
      typeof parsed.launchedAt !== 'number' ||
      nowMs - parsed.launchedAt > PENDING_UPI_MAX_AGE_MS
    ) {
      sessionStorage.removeItem(PENDING_UPI_STORAGE_KEY);
      return null;
    }
    return {
      bookingId: parsed.bookingId,
      amount: Number(parsed.amount) || 0,
      appId: (parsed.appId as UpiAppId) || 'chooser',
      appLabel: typeof parsed.appLabel === 'string' ? parsed.appLabel : 'UPI app',
      launchedAt: parsed.launchedAt,
    };
  } catch {
    return null;
  }
}

export function clearPendingUpiSession(): void {
  try {
    sessionStorage.removeItem(PENDING_UPI_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Monitors whether the browser actually switched out to an external UPI app and when
 * the user returned to VeloPal. Never marks payment as succeeded.
 */
export function observeUpiAppLaunch(params: {
  bookingId: string;
  amount: number;
  appId: UpiAppId;
  onOutcome: (outcome: UpiLaunchOutcome) => void;
  timeoutMs?: number;
}): () => void {
  const option = UPI_APPS.find((a) => a.id === params.appId);
  savePendingUpiSession({
    bookingId: params.bookingId,
    amount: params.amount,
    appId: params.appId,
    appLabel: option?.label || 'UPI app',
    launchedAt: Date.now(),
  });

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let settled = false;
  let didLeave = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onLeave);
    window.removeEventListener('blur', onLeave);
    window.removeEventListener('focus', onReturn);
  };

  const onLeave = () => {
    didLeave = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const onReturn = () => {
    if (!didLeave || settled) return;
    settled = true;
    cleanup();
    params.onOutcome('returned');
  };

  const onVisibility = () => {
    if (document.hidden) {
      onLeave();
    } else if (didLeave) {
      onReturn();
    }
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onLeave);
  window.addEventListener('blur', onLeave);
  window.addEventListener('focus', onReturn);

  timer = setTimeout(() => {
    if (settled || didLeave) return;
    settled = true;
    cleanup();
    params.onOutcome('not_installed');
  }, params.timeoutMs ?? 2100);

  return cleanup;
}

/**
 * Triggers a validated upi://pay or Android intent://pay deep link from a user gesture.
 * Returns true if navigation was dispatched without throwing.
 */
export function openUpiDeepLink(
  baseUpiLink: string,
  appId: UpiAppId = 'chooser',
  env: UpiEnvironment = detectUpiEnvironment()
): boolean {
  const launchUrl = buildUpiAppLaunchUrl(baseUpiLink, appId, env.platform);
  if (!launchUrl) return false;
  try {
    const a = document.createElement('a');
    a.href = launchUrl;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        a.remove();
      } catch {
        // ignore
      }
    }, 600);
    return true;
  } catch {
    try {
      window.location.href = launchUrl;
      return true;
    } catch {
      return false;
    }
  }
}
