import { doc, serverTimestamp, setDoc, addDoc, collection } from 'firebase/firestore';
import { db } from './firebase';
import type { SystemMessageKey } from '../types';
import { buildSystemMessageId } from '../utils/logic';

const SYSTEM_COPY: Record<Exclude<SystemMessageKey, 'call_log'>, string> = {
  booking_requested: 'Booking request received. Complete UPI payment to confirm your slot.',
  payment_pending: 'Payment pending verification. We will notify you as soon as it clears.',
  payment_confirmed: 'Payment confirmed! Thank you — your transaction is verified.',
  booking_approved: 'Booking approved and confirmed! You can now chat and place voice/video calls.',
  booking_cancelled: 'Booking cancelled. Any applicable refund will be processed per policy.',
  booking_completed: 'Booking completed! Hope you had a great public outing on VeloPal.',
};

/**
 * Writes an idempotent system status message inside bookings/{bookingId}/messages/{sys_...}
 * so duplicate triggers or retries never duplicate timeline events.
 */
export async function emitBookingSystemMessage(params: {
  bookingId: string;
  senderId: string;
  systemKey: Exclude<SystemMessageKey, 'call_log'>;
  customText?: string;
}): Promise<void> {
  try {
    const msgId = buildSystemMessageId(params.bookingId, params.systemKey);
    await setDoc(
      doc(db, 'bookings', params.bookingId, 'messages', msgId),
      {
        bookingId: params.bookingId,
        senderId: params.senderId,
        senderName: 'VeloPal',
        text: params.customText || SYSTEM_COPY[params.systemKey],
        isSystem: true,
        systemKey: params.systemKey,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal so primary booking/payment write always succeeds cleanly
  }
}

export async function postCallLogMessage(params: {
  bookingId: string;
  senderId: string;
  callId: string;
  callType: 'audio' | 'video';
  outcome: 'completed' | 'missed' | 'declined' | 'cancelled';
  durationSeconds?: number;
}): Promise<void> {
  const kindLabel = params.callType === 'video' ? 'Video call' : 'Voice call';
  let summary = `${kindLabel} ${params.outcome}`;
  if (params.outcome === 'completed' && typeof params.durationSeconds === 'number') {
    const mins = Math.floor(params.durationSeconds / 60);
    const secs = params.durationSeconds % 60;
    summary = `${kindLabel} ended · ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  } else if (params.outcome === 'missed') {
    summary = `Missed ${kindLabel.toLowerCase()}`;
  } else if (params.outcome === 'declined') {
    summary = `${kindLabel} declined`;
  } else if (params.outcome === 'cancelled') {
    summary = `${kindLabel} cancelled`;
  }

  try {
    await addDoc(collection(db, 'bookings', params.bookingId, 'messages'), {
      bookingId: params.bookingId,
      senderId: params.senderId,
      senderName: 'VeloPal Call',
      text: summary,
      isSystem: true,
      systemKey: 'call_log',
      callMeta: {
        callId: params.callId,
        callType: params.callType,
        outcome: params.outcome,
        ...(typeof params.durationSeconds === 'number' ? { durationSeconds: params.durationSeconds } : {}),
      },
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}
