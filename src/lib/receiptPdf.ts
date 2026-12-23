import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { Booking, PaymentRecord, PaymentVerificationMethod, ReceiptRecord } from '../types';
import { buildReceiptId } from '../utils/logic';

function escapePdfText(input: string): string {
  // Replace non-ASCII characters cleanly (PDF Type1 Helvetica uses WinAnsi)
  const ascii = (input || '')
    .replace(/₹/g, 'INR ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  return ascii;
}

export interface ReceiptPdfInput {
  receiptId: string;
  bookingId: string;
  customerName: string;
  partnerName: string;
  activity: string;
  outingDate: string;
  outingStartTime: string;
  durationHours: number;
  meetingPlace: string;
  city: string;
  district: string;
  amount: number;
  platformFee: number;
  partnerEarning: number;
  paymentStatus: 'PAID' | 'REFUNDED';
  transactionRef: string;
  verificationMethod: PaymentVerificationMethod;
  upiIdUsed?: string;
  issuedAtIso: string;
}

function verificationMethodLabel(_method: PaymentVerificationMethod): string {
  return 'Admin Verified UPI Reference';
}

/**
 * Pure TypeScript valid PDF-1.4 document generator with exact byte-accurate xref table.
 */
export function buildReceiptPdfBytes(data: ReceiptPdfInput): Uint8Array {
  const lines: string[] = [
    'BT',
    '/F2 20 Tf',
    '48 760 Td',
    `(VeloPal Payment Receipt) Tj`,
    '/F1 10 Tf',
    '0 -18 Td',
    `(Tamil Nadu Public Companion Outings  |  Official Tax & Booking Receipt) Tj`,
    '0 -28 Td',
    '/F2 12 Tf',
    `(Receipt ID: ${escapePdfText(data.receiptId)}) Tj`,
    '/F1 10 Tf',
    '0 -16 Td',
    `(Payment Status: ${escapePdfText(data.paymentStatus)}  |  Issued: ${escapePdfText(data.issuedAtIso)}) Tj`,
    '0 -26 Td',
    '/F2 11 Tf',
    '(Outing Details) Tj',
    '/F1 10 Tf',
    '0 -16 Td',
    `(Booking ID: ${escapePdfText(data.bookingId)}) Tj`,
    '0 -15 Td',
    `(Customer Name: ${escapePdfText(data.customerName)}) Tj`,
    '0 -15 Td',
    `(Partner Name: ${escapePdfText(data.partnerName)}) Tj`,
    '0 -15 Td',
    `(Activity & Schedule: ${escapePdfText(data.activity)} on ${escapePdfText(data.outingDate)} at ${escapePdfText(data.outingStartTime)} (${data.durationHours} hr)) Tj`,
    '0 -15 Td',
    `(Location: ${escapePdfText(`${data.meetingPlace}, ${data.city}, ${data.district}`.slice(0, 88))}) Tj`,
    '0 -26 Td',
    '/F2 11 Tf',
    '(Payment Breakdown) Tj',
    '/F1 10 Tf',
    '0 -16 Td',
    `(Total Paid: INR ${Math.round(data.amount).toLocaleString('en-IN')}.00) Tj`,
    '0 -15 Td',
    `(Platform Fee (15%): INR ${Math.round(data.platformFee).toLocaleString('en-IN')}.00) Tj`,
    '0 -15 Td',
    `(Partner Earning (85%): INR ${Math.round(data.partnerEarning).toLocaleString('en-IN')}.00) Tj`,
    '0 -15 Td',
    `(Transaction Ref / UTR: ${escapePdfText(data.transactionRef || 'N/A')}) Tj`,
    '0 -15 Td',
    `(Verification Mode: ${escapePdfText(verificationMethodLabel(data.verificationMethod))}) Tj`,
  ];

  if (data.upiIdUsed) {
    lines.push('0 -15 Td');
    lines.push(`(Receiver VPA: ${escapePdfText(data.upiIdUsed)}) Tj`);
  }

  lines.push(
    '0 -34 Td',
    '/F1 9 Tf',
    '(Generated automatically by VeloPal upon verified payment confirmation.) Tj',
    '0 -13 Td',
    '(All outings take place in public venues and comply with VeloPal 18+ safety policies.) Tj',
    'ET'
  );

  const streamContent = lines.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    offset += bytes.length;
  };

  pushStr('%PDF-1.4\n');
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(offset);
    pushStr(obj);
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  pushStr(xref);

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

export function buildReceiptFromBooking(
  booking: Booking,
  payment?: Partial<PaymentRecord> | null,
  statusOverride?: 'PAID' | 'REFUNDED'
): ReceiptPdfInput {
  const receiptId = booking.receiptId || payment?.receiptId || buildReceiptId(booking.id);
  const paymentStatus: 'PAID' | 'REFUNDED' =
    statusOverride ||
    (payment?.refunded || booking.refunded || booking.paymentStatus === 'refunded' || (booking.status === 'cancelled' && Boolean(booking.refundTxnRef))
      ? 'REFUNDED'
      : 'PAID');
  const readMs = (val: unknown): number | undefined => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
      return (val as { toMillis: () => number }).toMillis();
    }
    return undefined;
  };
  const issuedMs =
    readMs(booking.refundedAt) ||
    readMs(payment?.paidAt) ||
    readMs(booking.paidAt) ||
    readMs(payment?.reviewedAt) ||
    Date.now();
  return {
    receiptId,
    bookingId: booking.id,
    customerName: booking.customerName,
    partnerName: booking.partnerName,
    activity: booking.activity,
    outingDate: booking.date,
    outingStartTime: booking.startTime,
    durationHours: booking.durationHours,
    meetingPlace: booking.meetingPlace,
    city: booking.city,
    district: booking.district,
    amount: booking.amount,
    platformFee: booking.platformFee,
    partnerEarning: booking.partnerEarning,
    paymentStatus,
    transactionRef:
      (paymentStatus === 'REFUNDED' ? booking.refundTxnRef : undefined) ||
      payment?.utrNumber ||
      booking.id,
    verificationMethod: 'admin_manual_utr',
    upiIdUsed: payment?.upiIdUsed || '',
    issuedAtIso: new Date(issuedMs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
  };
}

export function downloadReceiptPdf(data: ReceiptPdfInput): void {
  const bytes = buildReceiptPdfBytes(data);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `VeloPal_Receipt_${data.receiptId}.pdf`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
      a.remove();
    } catch {
      // ignore
    }
  }, 1500);
}

export async function persistReceiptRecord(data: ReceiptPdfInput, customerId: string, partnerId: string): Promise<void> {
  const record: Omit<ReceiptRecord, 'createdAt'> = {
    id: data.receiptId,
    bookingId: data.bookingId,
    customerId,
    customerName: data.customerName,
    partnerId,
    partnerName: data.partnerName,
    activity: data.activity,
    outingDate: data.outingDate,
    outingStartTime: data.outingStartTime,
    durationHours: data.durationHours,
    meetingPlace: data.meetingPlace,
    city: data.city,
    district: data.district,
    amount: data.amount,
    platformFee: data.platformFee,
    partnerEarning: data.partnerEarning,
    paymentStatus: data.paymentStatus,
    transactionRef: data.transactionRef,
    verificationMethod: data.verificationMethod,
    upiIdUsed: data.upiIdUsed,
    issuedAtIso: data.issuedAtIso,
  };
  await setDoc(
    doc(db, 'receipts', data.receiptId),
    {
      ...record,
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );
}
