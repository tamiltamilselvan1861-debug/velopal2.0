import QRCode from 'qrcode';
import { isMissingOrPlaceholder } from '../constants/env';
import { isValidUpiId } from '../utils/logic';

export interface UpiLinkResult {
  ok: boolean;
  link?: string;
  qrDataUrl?: string;
  error?: string;
}

/**
 * Builds a strictly validated upi://pay deep link with two-decimal amount
 * and URL-encoded payee name & transaction note.
 * Refuses empty, malformed, or demo/placeholder UPI IDs.
 */
export function buildValidatedUpiLink(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): UpiLinkResult {
  const cleanId = (params.upiId || '').trim();
  if (isMissingOrPlaceholder(cleanId)) {
    return {
      ok: false,
      error: 'Platform UPI ID is not configured yet. Ask Admin to set a live UPI ID in Settings.',
    };
  }
  if (!isValidUpiId(cleanId)) {
    return {
      ok: false,
      error: 'Configured UPI ID format is invalid (expected name@bank).',
    };
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return {
      ok: false,
      error: 'Payment amount must be greater than zero.',
    };
  }

  const formattedAmount = params.amount.toFixed(2);
  const pn = encodeURIComponent((params.payeeName || 'VeloPal').trim().slice(0, 50));
  const tn = encodeURIComponent((params.note || 'VeloPal booking').trim().slice(0, 50));
  const pa = encodeURIComponent(cleanId);
  const link = `upi://pay?pa=${pa}&pn=${pn}&am=${formattedAmount}&cu=INR&tn=${tn}`;
  return { ok: true, link };
}

export async function generateUpiQrDataUrl(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): Promise<UpiLinkResult> {
  const built = buildValidatedUpiLink(params);
  if (!built.ok || !built.link) return built;
  try {
    const qrDataUrl = await QRCode.toDataURL(built.link, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
    });
    return { ok: true, link: built.link, qrDataUrl };
  } catch {
    return { ok: false, link: built.link, error: 'Could not generate payment QR code.' };
  }
}
