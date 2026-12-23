import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { buildPartnerSlotLockId, expandSlotBuckets } from '../utils/logic';

export interface ReleaseBookingSlotsParams {
  bookingId: string;
  partnerId?: string;
  date?: string;
  startTime?: string;
  durationHours?: number;
}

/**
 * Safely releases a booking's busy-slot index entry and all matching 30-min slot locks.
 * Never throws and never releases a lock that has already been reclaimed by a newer booking.
 */
export async function releaseBookingSlots(
  db: Firestore,
  params: ReleaseBookingSlotsParams
): Promise<void> {
  const { bookingId } = params;
  if (!bookingId) return;

  let partnerId = params.partnerId || '';
  let date = params.date || '';
  let startTime = params.startTime || '';
  let durationHours = params.durationHours;

  if (!partnerId || !date || !startTime || typeof durationHours !== 'number') {
    try {
      const bookingSnap = await getDoc(doc(db, 'bookings', bookingId));
      if (bookingSnap.exists()) {
        const b = bookingSnap.data() as {
          partnerId?: string;
          date?: string;
          startTime?: string;
          durationHours?: number;
        };
        partnerId = partnerId || b.partnerId || '';
        date = date || b.date || '';
        startTime = startTime || b.startTime || '';
        durationHours = typeof durationHours === 'number' ? durationHours : b.durationHours;
      }
    } catch {
      // Non-fatal: continue releasing busy slot if possible
    }
  }

  try {
    await updateDoc(doc(db, 'partner_busy_slots', bookingId), {
      active: false,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: older bookings may not have a busy-slot doc
  }

  if (!partnerId || !date || !startTime || typeof durationHours !== 'number') return;

  const buckets = expandSlotBuckets(startTime, durationHours);
  if (!buckets || buckets.length === 0) return;

  await Promise.all(
    buckets.map(async (slotTime) => {
      const lockId = buildPartnerSlotLockId(partnerId, date, slotTime);
      const lockRef = doc(db, 'partner_slot_locks', lockId);
      try {
        const snap = await getDoc(lockRef);
        if (!snap.exists()) return;
        const data = snap.data() as { bookingId?: string; active?: boolean };
        if (data.bookingId === bookingId && data.active !== false) {
          await updateDoc(lockRef, {
            active: false,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-fatal: lock may not exist for legacy bookings
      }
    })
  );
}
