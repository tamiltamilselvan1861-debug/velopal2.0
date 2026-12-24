import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck,
  CheckCircle,
  ClockClockwise,
  CurrencyInr,
  DownloadSimple,
  FilePdf,
  MagnifyingGlassPlus,
  MapPin,
  Phone,
  Sparkle,
  UserCircle,
  XCircle,
  BellRinging,
} from '@phosphor-icons/react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { emitBookingSystemMessage } from '../../lib/autoMessages';
import { releaseBookingSlots } from '../../lib/bookingSlots';
import { emitAdminEvent, formatActivityDateTime } from '../../lib/profileActivity';
import { buildReceiptFromBooking, downloadReceiptPdf, persistReceiptRecord } from '../../lib/receiptPdf';
import { playNotificationSound } from '../../lib/sound';
import { isPdfProofUrl, isSafeProofUrl } from '../../lib/storageFallback';
import { ACTIVITIES } from '../../constants/config';
import type {
  AdminProfileActivityEvent,
  AppSettings,
  Booking,
  ChatMessage,
  PaymentRecord,
  UserPrivateInfo,
  UserProfile,
} from '../../types';
import {
  buildAdminBookingTimeline,
  buildReceiptId,
  computeAdminBookingCounts,
  detectAdminBookingChanges,
  filterAndSortAdminBookings,
  formatINR,
  formatPlatformFeeLabel,
  getPaymentStatusDisplay,
  sanitizeErrorMessage,
  type AdminBookingFilter,
  type AdminBookingSnapshotEntry,
} from '../../utils/logic';
import { AnimatedCheckbox } from '../glass/AdminPrimitives';
import { BookingTracker } from '../bookings/BookingTracker';
import { GlassButton, type GlassButtonAsyncState } from '../glass/GlassButton';
import { BottomSheet } from '../glass/GlassUI';
import { LiquidCopy } from '../glass/SpecialButtons';
import {
  AdminEmptyState,
  AdminSearchPill,
  AdminSkeletonList,
  AdminTitleBar,
  GlassFilterPills,
  mapStatusToTone,
  MediaZoomModal,
  RollingNumber,
  StatusChip,
} from '../glass/AdminPrimitives';

function getActivityLabel(activityId?: string): string {
  const found = ACTIVITIES.find((a) => a.id === activityId);
  return found ? found.label : activityId || 'Companion Outing';
}

function formatEpochMs(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return 'Just now';
  return new Date(ms).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const AvatarBadge: React.FC<{ src?: string; name?: string; size?: 'sm' | 'lg' }> = ({
  src,
  name,
  size = 'sm',
}) => {
  const initials = (name || 'V')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'V';
  const dim = size === 'lg' ? 'w-12 h-12 text-sm' : 'w-9 h-9 text-xs';
  const safeSrc = src && isSafeProofUrl(src) && !isPdfProofUrl(src) ? src : '';

  if (safeSrc) {
    return (
      <img
        src={safeSrc}
        alt={name || 'Member'}
        referrerPolicy="no-referrer"
        className={`${dim} rounded-2xl object-cover border border-white/40 dark:border-white/15 shrink-0 bg-slate-800/30`}
      />
    );
  }
  return (
    <div
      className={`${dim} rounded-2xl bg-gradient-to-br from-indigo-500/35 to-cyan-400/25 border border-cyan-300/40 text-slate-900 dark:text-white font-extrabold flex items-center justify-center shrink-0`}
    >
      {initials}
    </div>
  );
};

export const AdminBookingsPage: React.FC<{
  settings?: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onTriggerConfetti?: () => void;
}> = ({ settings, showToast, onTriggerConfetti }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AdminBookingFilter>('all');
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [recentNewBooking, setRecentNewBooking] = useState<Booking | null>(null);

  // Live detail state for the open booking
  const [paymentRecord, setPaymentRecord] = useState<PaymentRecord | null>(null);
  const [customerProfile, setCustomerProfile] = useState<UserProfile | null>(null);
  const [customerPrivate, setCustomerPrivate] = useState<UserPrivateInfo | null>(null);
  const [partnerProfile, setPartnerProfile] = useState<UserProfile | null>(null);
  const [partnerPrivate, setPartnerPrivate] = useState<UserPrivateInfo | null>(null);
  const [bookingMessages, setBookingMessages] = useState<ChatMessage[]>([]);
  const [activityEvents, setActivityEvents] = useState<AdminProfileActivityEvent[]>([]);

  // Action controls
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [actionState, setActionState] = useState<Record<string, GlassButtonAsyncState>>({});
  const [zoomMedia, setZoomMedia] = useState<{ src: string; alt: string } | null>(null);

  const initialLoadRef = useRef(true);
  const prevSnapshotMapRef = useRef<Map<string, AdminBookingSnapshotEntry>>(new Map());

  // Live Bookings listener (auto-updates list and active details without refresh)
  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'bookings'), limit(120)),
      (snap) => {
        const nextList = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }));
        if (initialLoadRef.current) {
          const map = new Map<string, AdminBookingSnapshotEntry>();
          nextList.forEach((b) => map.set(b.id, { status: b.status, trackerStage: b.trackerStage }));
          prevSnapshotMapRef.current = map;
          initialLoadRef.current = false;
        } else {
          const diff = detectAdminBookingChanges(prevSnapshotMapRef.current, nextList);
          prevSnapshotMapRef.current = diff.nextMap;
          if (diff.added.length > 0) {
            setRecentNewBooking(diff.added[0]);
            playNotificationSound(undefined, undefined, false);
          }
        }
        setBookings(nextList);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
  }, []);

  const selectedBooking = useMemo(
    () => bookings.find((b) => b.id === selectedBookingId) || null,
    [bookings, selectedBookingId]
  );

  // Live detail listeners for the selected booking
  useEffect(() => {
    if (!selectedBooking) {
      setPaymentRecord(null);
      setCustomerProfile(null);
      setCustomerPrivate(null);
      setPartnerProfile(null);
      setPartnerPrivate(null);
      setBookingMessages([]);
      setActivityEvents([]);
      setRejectOpen(false);
      setRejectReason('');
      return;
    }

    const ignoreErr = () => {};
    const uPay = onSnapshot(
      doc(db, 'payments', selectedBooking.id),
      (s) => setPaymentRecord(s.exists() ? (s.data() as PaymentRecord) : null),
      () => setPaymentRecord(null)
    );
    const uCust = onSnapshot(
      doc(db, 'users', selectedBooking.customerId),
      (s) => setCustomerProfile(s.exists() ? (s.data() as UserProfile) : null),
      ignoreErr
    );
    const uCustPriv = onSnapshot(
      doc(db, 'users', selectedBooking.customerId, 'private', 'info'),
      (s) => setCustomerPrivate(s.exists() ? (s.data() as UserPrivateInfo) : null),
      ignoreErr
    );
    const uPart = onSnapshot(
      doc(db, 'users', selectedBooking.partnerId),
      (s) => setPartnerProfile(s.exists() ? (s.data() as UserProfile) : null),
      ignoreErr
    );
    const uPartPriv = onSnapshot(
      doc(db, 'users', selectedBooking.partnerId, 'private', 'info'),
      (s) => setPartnerPrivate(s.exists() ? (s.data() as UserPrivateInfo) : null),
      ignoreErr
    );
    const uMsgs = onSnapshot(
      query(collection(db, 'bookings', selectedBooking.id, 'messages'), limit(80)),
      (s) => setBookingMessages(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))),
      () => setBookingMessages([])
    );
    const uActs = onSnapshot(
      query(collection(db, 'admin_profile_activity'), limit(120)),
      (s) => {
        const matched = s.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AdminProfileActivityEvent, 'id'>) }))
          .filter((ev) => Array.isArray(ev.changedFields) && ev.changedFields.includes(selectedBooking.id));
        setActivityEvents(matched);
      },
      () => setActivityEvents([])
    );

    return () => {
      uPay();
      uCust();
      uCustPriv();
      uPart();
      uPartPriv();
      uMsgs();
      uActs();
    };
  }, [selectedBooking?.id, selectedBooking?.customerId, selectedBooking?.partnerId]);

  const counts = useMemo(() => computeAdminBookingCounts(bookings), [bookings]);
  const list = useMemo(
    () => filterAndSortAdminBookings(bookings, filter, search),
    [bookings, filter, search]
  );

  const timeline = useMemo(() => {
    if (!selectedBooking) return [];
    return buildAdminBookingTimeline({
      booking: selectedBooking,
      messages: bookingMessages,
      activityEvents,
    });
  }, [selectedBooking, bookingMessages, activityEvents]);

  const handleDownloadReceipt = async (b: Booking, pay?: PaymentRecord | null) => {
    try {
      let resolvedPay = pay ?? null;
      if (!resolvedPay) {
        const paySnap = await getDoc(doc(db, 'payments', b.id));
        resolvedPay = paySnap.exists() ? (paySnap.data() as PaymentRecord) : null;
      }
      const receipt = buildReceiptFromBooking(
        b,
        resolvedPay,
        b.status === 'cancelled' || resolvedPay?.refunded ? 'REFUNDED' : 'PAID'
      );
      downloadReceiptPdf(receipt);
      showToast(`Receipt ${receipt.receiptId} downloaded.`, 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const [bankVerifiedMap, setBankVerifiedMap] = useState<Record<string, boolean>>({});

  const handleApproveBooking = async (b: Booking) => {
    if (b.status !== 'payment_pending_verification') {
      showToast('Booking can only be approved after customer submits UPI payment proof.', 'info');
      return;
    }
    if (!bankVerifiedMap[b.id]) {
      showToast('Confirm you independently verified this transaction (UTR & amount) in your bank/UPI app first.', 'error');
      return;
    }
    setActionState((s) => ({ ...s, [`approve-${b.id}`]: 'loading' }));
    try {
      let approvedPay: PaymentRecord | null = null;
      let receiptId = b.receiptId || buildReceiptId(b.id);

      await runTransaction(db, async (tx) => {
        const payRef = doc(db, 'payments', b.id);
        const bookingRef = doc(db, 'bookings', b.id);
        const paySnap = await tx.get(payRef);
        const bookingSnap = await tx.get(bookingRef);
        if (!paySnap.exists()) {
          throw new Error('No payment proof document found for this booking yet.');
        }
        const freshPay = paySnap.data() as PaymentRecord;
        if (freshPay.status === 'approved' || freshPay.walletCredited) {
          throw new Error('Payment is already approved and credited.');
        }
        if (freshPay.status !== 'pending_verification') {
          throw new Error('Only pending payments can be approved.');
        }
        if (!bookingSnap.exists() || bookingSnap.data().status !== 'payment_pending_verification') {
          throw new Error('Booking is no longer awaiting payment verification.');
        }

        approvedPay = freshPay;
        receiptId = b.receiptId || freshPay.receiptId || buildReceiptId(b.id);
        const creditAmount = freshPay.partnerEarning || b.partnerEarning;

        tx.update(payRef, {
          status: 'approved',
          verificationMethod: 'admin_manual_utr',
          verificationNote: 'Admin independently verified UTR and credit in bank/UPI statement',
          verifiedByAdminAt: Date.now(),
          receiptId,
          walletCredited: true,
          paidAt: serverTimestamp(),
          reviewedAt: serverTimestamp(),
        });
        tx.update(bookingRef, {
          status: 'confirmed',
          paymentStatus: 'approved',
          trackerStage: 'confirmed',
          receiptId,
          paymentMethod: 'admin_manual_utr',
          paidAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(
          doc(db, 'wallets', b.partnerId),
          {
            uid: b.partnerId,
            availableBalance: increment(creditAmount),
            pendingBalance: increment(0),
            totalEarned: increment(creditAmount),
            frozenBalance: increment(0),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        tx.set(doc(collection(db, 'notifications')), {
          userId: b.customerId,
          title: 'Booking Approved & Confirmed!',
          body: `Your ₹${b.amount} UPI payment is verified (PAID) and your booking with ${b.partnerName} on ${b.date} is CONFIRMED.`,
          type: 'booking',
          targetScreen: 'bookings',
          targetId: b.id,
          read: false,
          createdAt: serverTimestamp(),
        });
        tx.set(doc(collection(db, 'notifications')), {
          userId: b.partnerId,
          title: 'Booking Confirmed by Admin!',
          body: `${b.customerName}'s payment is verified for ${b.date}. ${formatINR(b.partnerEarning)} added to your wallet.`,
          type: 'booking',
          targetScreen: 'bookings',
          targetId: b.id,
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      if (approvedPay) {
        const receipt = buildReceiptFromBooking(
          { ...b, receiptId, paymentMethod: 'admin_manual_utr' },
          { ...(approvedPay as PaymentRecord), status: 'approved', receiptId, verificationMethod: 'admin_manual_utr' },
          'PAID'
        );
        void persistReceiptRecord(receipt, b.customerId, b.partnerId);
      }

      const actorUid = auth.currentUser?.uid || b.customerId;
      void emitBookingSystemMessage({
        bookingId: b.id,
        senderId: actorUid,
        systemKey: 'payment_confirmed',
        customText: `Payment independently verified (UTR ${(approvedPay as PaymentRecord | null)?.utrNumber || 'manual'}) by Admin.`,
      });
      void emitBookingSystemMessage({
        bookingId: b.id,
        senderId: actorUid,
        systemKey: 'booking_approved',
        customText: `Booking approved and confirmed for ${b.date} with ${b.partnerName}.`,
      });
      void emitAdminEvent({
        userId: b.customerId,
        displayName: b.customerName,
        eventType: 'payment_verified',
        title: 'Payment verified & booking confirmed.',
        summary: `Admin approved booking #${b.id.slice(0, 8)} (${b.customerName} → ${b.partnerName}, ${formatINR(b.amount)}).`,
        changedFields: [b.id, 'admin_approved'],
        district: b.district,
        city: b.city,
        dedupRef: `${b.id}_admin_approved`,
      });

      onTriggerConfetti?.();
      setActionState((s) => ({ ...s, [`approve-${b.id}`]: 'success' }));
      showToast('Booking approved & confirmed!', 'success');
      setTimeout(() => setActionState((s) => ({ ...s, [`approve-${b.id}`]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [`approve-${b.id}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [`approve-${b.id}`]: 'idle' })), 1400);
    }
  };

  const handleRejectBooking = async (b: Booking) => {
    setActionState((s) => ({ ...s, [`reject-${b.id}`]: 'loading' }));
    const reasonText =
      rejectReason.trim().slice(0, 280) ||
      (b.status === 'payment_pending_verification'
        ? 'Payment verification rejected by Admin.'
        : 'Booking cancelled/rejected by Admin.');
    try {
      const paySnap = await getDoc(doc(db, 'payments', b.id)).catch(() => null);
      const hasPay = Boolean(paySnap && paySnap.exists());
      const nextBookingStatus = b.status === 'payment_pending_verification' && hasPay ? 'payment_failed' : 'cancelled';

      const batch = writeBatch(db);
      if (hasPay && paySnap?.data()?.status !== 'approved') {
        batch.update(doc(db, 'payments', b.id), {
          status: 'rejected',
          rejectionReason: reasonText,
          reviewedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'bookings', b.id), {
        status: nextBookingStatus,
        ...(nextBookingStatus === 'payment_failed' ? { paymentStatus: 'rejected' } : {}),
        cancellationReason: reasonText,
        cancelledBy: 'admin',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: b.customerId,
        title: nextBookingStatus === 'payment_failed' ? 'Booking Payment Rejected' : 'Booking Cancelled by Admin',
        body:
          nextBookingStatus === 'payment_failed'
            ? `${reasonText} Please review your UTR & resubmit payment proof.`
            : `Your booking with ${b.partnerName} on ${b.date} was cancelled: ${reasonText}`,
        type: nextBookingStatus === 'payment_failed' ? 'payment' : 'booking',
        targetScreen: 'bookings',
        targetId: b.id,
        read: false,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: b.partnerId,
        title: 'Booking Update from Admin',
        body: `Outing with ${b.customerName} on ${b.date} was marked ${nextBookingStatus.replace(/_/g, ' ')}.`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: b.id,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      await releaseBookingSlots(db, {
        bookingId: b.id,
        partnerId: b.partnerId,
        date: b.date,
        startTime: b.startTime,
        durationHours: b.durationHours,
      });

      const actorUid = auth.currentUser?.uid || b.customerId;
      void emitBookingSystemMessage({
        bookingId: b.id,
        senderId: actorUid,
        systemKey: 'booking_cancelled',
        customText: `Admin update: ${reasonText}`,
      });
      void emitAdminEvent({
        userId: actorUid,
        displayName: 'VeloPal Admin',
        eventType: 'booking_cancelled',
        title: 'Booking rejected or cancelled by Admin.',
        summary: `Booking #${b.id.slice(0, 8)} (${b.customerName} → ${b.partnerName}): ${reasonText}`,
        changedFields: [b.id, nextBookingStatus],
        district: b.district,
        city: b.city,
        dedupRef: `${b.id}_admin_reject`,
      });

      setRejectOpen(false);
      setRejectReason('');
      setActionState((s) => ({ ...s, [`reject-${b.id}`]: 'success' }));
      showToast(
        nextBookingStatus === 'payment_failed'
          ? 'Payment rejected & customer notified.'
          : 'Booking cancelled & slots released.',
        'info'
      );
      setTimeout(() => setActionState((s) => ({ ...s, [`reject-${b.id}`]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [`reject-${b.id}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [`reject-${b.id}`]: 'idle' })), 1400);
    }
  };

  const handleMarkCompleted = async (b: Booking) => {
    setActionState((s) => ({ ...s, [`complete-${b.id}`]: 'loading' }));
    const nowMs = Date.now();
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'bookings', b.id), {
        status: 'completed',
        trackerStage: 'completed',
        completedAt: nowMs,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: b.customerId,
        title: 'Outing completed!',
        body: `Hope you enjoyed meeting ${b.partnerName}. Leave a rating in Bookings!`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: b.id,
        read: false,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: b.partnerId,
        title: 'Outing marked completed',
        body: `Your outing with ${b.customerName} on ${b.date} is complete.`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: b.id,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      const actorUid = auth.currentUser?.uid || b.customerId;
      void emitBookingSystemMessage({
        bookingId: b.id,
        senderId: actorUid,
        systemKey: 'booking_completed',
        customText: `Outing with ${b.partnerName} was marked completed by Admin. Leave a review anytime!`,
      });
      void emitAdminEvent({
        userId: actorUid,
        displayName: 'VeloPal Admin',
        eventType: 'booking_status',
        title: 'Booking status updated.',
        summary: `Admin marked booking #${b.id.slice(0, 8)} (${b.customerName} → ${b.partnerName}) completed.`,
        changedFields: [b.id, 'completed'],
        district: b.district,
        city: b.city,
        dedupRef: `${b.id}_admin_completed`,
      });
      await releaseBookingSlots(db, {
        bookingId: b.id,
        partnerId: b.partnerId,
        date: b.date,
        startTime: b.startTime,
        durationHours: b.durationHours,
      });

      setActionState((s) => ({ ...s, [`complete-${b.id}`]: 'success' }));
      showToast('Booking marked completed & both users notified!', 'success');
      setTimeout(() => setActionState((s) => ({ ...s, [`complete-${b.id}`]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [`complete-${b.id}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [`complete-${b.id}`]: 'idle' })), 1400);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Bookings Management"
        subtitle={
          counts.needsApproval > 0
            ? `${counts.needsApproval} booking(s) awaiting Admin approval · Live real-time feed`
            : 'Real-time booking tracker, payouts breakdown & activity history'
        }
        icon={<CalendarCheck size={22} weight="duotone" />}
        badge={bookings.length}
      />

      {recentNewBooking && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[24px] bg-gradient-to-r from-cyan-500/20 via-indigo-500/20 to-emerald-500/20 border border-cyan-300/50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-cyan-300 text-slate-950 flex items-center justify-center shrink-0">
              <BellRinging size={17} weight="duotone" />
            </span>
            <div className="min-w-0">
              <p className="font-extrabold text-slate-900 dark:text-white">New Booking Received!</p>
              <p className="text-slate-700 dark:text-white/80 truncate">
                {recentNewBooking.customerName} → {recentNewBooking.partnerName} · {recentNewBooking.city} · {formatINR(recentNewBooking.amount)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <GlassButton
              size="sm"
              onClick={() => {
                setSelectedBookingId(recentNewBooking.id);
                setRecentNewBooking(null);
              }}
            >
              Inspect
            </GlassButton>
            <button
              type="button"
              onClick={() => setRecentNewBooking(null)}
              className="text-[11px] font-bold text-slate-600 dark:text-white/70 hover:underline px-1.5 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </motion.div>
      )}

      <AdminSearchPill
        value={search}
        onChange={setSearch}
        placeholder="Search Booking ID, customer name, partner, or city…"
        resultCount={list.length}
      />

      <GlassFilterPills
        layoutId="admin-bookings-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: 'All', count: counts.all },
          { id: 'pending', label: 'Pending', count: counts.pending },
          { id: 'confirmed', label: 'Confirmed', count: counts.confirmed },
          { id: 'completed', label: 'Completed', count: counts.completed },
          { id: 'cancelled', label: 'Cancelled', count: counts.cancelled },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : list.length === 0 ? (
        <AdminEmptyState
          icon={<CalendarCheck size={30} weight="duotone" />}
          title="No matching bookings"
          subtitle="Bookings matching your current filter or search will appear live."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {list.map((b) => {
            const payDisp = getPaymentStatusDisplay(b);
            const feeLabel =
              b.platformFeeEnabledApplied === false || b.platformFee === 0
                ? 'No fee'
                : formatPlatformFeeLabel({
                    commissionPercent: b.commissionPercentApplied ?? settings?.commissionPercent,
                    fixedPlatformFee: b.fixedFee ?? settings?.fixedPlatformFee,
                    platformFeeEnabled: b.platformFeeEnabledApplied ?? settings?.platformFeeEnabled,
                  });
            return (
              <motion.button
                key={b.id}
                type="button"
                whileTap={{ scale: 0.99 }}
                onClick={() => setSelectedBookingId(b.id)}
                className="admin-glass-surface admin-rim rounded-[28px] p-4 text-left flex flex-col gap-3 cursor-pointer glass-focus"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <AvatarBadge src={b.customerPhoto} name={b.customerName} />
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                        {b.customerName} → {b.partnerName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600 dark:text-white/65 truncate">
                        ID: #{b.id.slice(0, 12)} · {getActivityLabel(b.activity)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {b.status === 'payment_pending_verification' && (
                      <span className="px-2.5 py-1 rounded-full bg-amber-400/25 border border-amber-400/50 text-[10px] font-extrabold text-amber-800 dark:text-amber-200">
                        Approval needed
                      </span>
                    )}
                    <StatusChip label={payDisp.shortBadge} tone={payDisp.tone} />
                    <StatusChip label={b.status.replace(/_/g, ' ')} tone={mapStatusToTone(b.status)} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-2xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 px-3 py-2">
                    <span className="text-slate-600 dark:text-white/60 block">Schedule</span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums truncate block">
                      {b.date} · {b.startTime}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 px-3 py-2">
                    <span className="text-slate-600 dark:text-white/60 block">Meeting Spot</span>
                    <span className="font-bold text-slate-900 dark:text-white truncate block">
                      {b.city} · {b.meetingPlace}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 px-3 py-2">
                    <span className="text-slate-600 dark:text-white/60 block">Total · {feeLabel}</span>
                    <span className="font-extrabold font-dot text-slate-900 dark:text-white tabular-nums">
                      {formatINR(b.amount)} <span className="font-sans font-semibold text-slate-600 dark:text-white/70">({formatINR(b.platformFee)} fee)</span>
                    </span>
                  </div>
                  <div className="rounded-2xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 px-3 py-2">
                    <span className="text-slate-600 dark:text-white/60 block">Partner Earnings</span>
                    <span className="font-extrabold font-dot text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatINR(b.partnerEarning)}
                    </span>
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(selectedBooking)}
        onClose={() => setSelectedBookingId(null)}
        title={selectedBooking ? `Booking #${selectedBooking.id.slice(0, 10)}` : 'Booking Details'}
      >
        {selectedBooking && (() => {
          const payDisp = getPaymentStatusDisplay(
            paymentRecord?.status ?? selectedBooking.paymentStatus,
            selectedBooking.status,
            Boolean(paymentRecord?.refunded || selectedBooking.refunded)
          );
          const customerPhoto = customerProfile?.photoThumb || customerProfile?.photoURL || selectedBooking.customerPhoto;
          const partnerPhoto = partnerProfile?.photoThumb || partnerProfile?.photoURL || selectedBooking.partnerPhoto;
          const customerPhone = customerProfile?.phone || customerPrivate?.phone || 'Not provided';
          const partnerPhone = partnerProfile?.phone || partnerPrivate?.phone || 'Not provided';
          const partnerEmail = partnerPrivate?.email || 'Hidden / Not recorded';
          const partnerUpi = partnerPrivate?.payoutUpiId || 'Not configured';
          const feeLabel =
            selectedBooking.platformFeeEnabledApplied === false || selectedBooking.platformFee === 0
              ? 'Platform fee (Disabled)'
              : formatPlatformFeeLabel({
                  commissionPercent: selectedBooking.commissionPercentApplied ?? settings?.commissionPercent,
                  fixedPlatformFee: selectedBooking.fixedFee ?? settings?.fixedPlatformFee,
                  platformFeeEnabled: selectedBooking.platformFeeEnabledApplied ?? settings?.platformFeeEnabled,
                });
          const canReceipt =
            ['confirmed', 'completed'].includes(selectedBooking.status) ||
            Boolean(selectedBooking.receiptId) ||
            paymentRecord?.status === 'approved';
          const canAdminReject = ['requested', 'payment_pending_verification', 'confirmed'].includes(
            selectedBooking.status
          );
          const proofUrl = paymentRecord?.screenshotUrl;
          const hasProofImage = Boolean(proofUrl && isSafeProofUrl(proofUrl));

          return (
            <div className="flex flex-col gap-3.5 text-xs pb-2">
              {/* Booking ID & Status Header */}
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-slate-600 dark:text-white/65">
                    Full Booking ID · Created {formatActivityDateTime(selectedBooking.createdAt)}
                  </p>
                  <p className="font-mono text-xs font-extrabold text-slate-900 dark:text-white break-all mt-0.5">
                    {selectedBooking.id}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <LiquidCopy value={selectedBooking.id} label="Copy ID" />
                  <StatusChip label={selectedBooking.status.replace(/_/g, ' ')} tone={mapStatusToTone(selectedBooking.status)} />
                </div>
              </div>

              {/* Live Booking Tracker */}
              <BookingTracker booking={selectedBooking} />

              {/* Customer & Partner Contact Cards (Authorised Admin Only) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                      Customer (Admin View)
                    </span>
                    <UserCircle size={15} weight="duotone" className="text-cyan-600 dark:text-cyan-300" />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <AvatarBadge src={customerPhoto} name={selectedBooking.customerName} size="lg" />
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                        {customerProfile?.verifiedName || customerProfile?.displayName || selectedBooking.customerName}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-white/60 truncate">
                        UID: {selectedBooking.customerId.slice(0, 12)}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/35 dark:bg-white/6 px-2.5 py-2 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-slate-700 dark:text-white/80 font-semibold truncate">
                      <Phone size={13} weight="duotone" className="shrink-0" />
                      {customerPhone}
                    </span>
                    {customerPhone !== 'Not provided' && <LiquidCopy value={customerPhone} label="Copy" />}
                  </div>
                </div>

                <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                      Partner (Admin View)
                    </span>
                    <Sparkle size={15} weight="duotone" className="text-indigo-600 dark:text-indigo-300" />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <AvatarBadge src={partnerPhoto} name={selectedBooking.partnerName} size="lg" />
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                        {partnerProfile?.verifiedName || partnerProfile?.displayName || selectedBooking.partnerName}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-white/60 truncate">
                        UID: {selectedBooking.partnerId.slice(0, 12)}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/35 dark:bg-white/6 px-2.5 py-2 flex flex-col gap-1 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-white/85 truncate">
                        <Phone size={13} weight="duotone" className="shrink-0" />
                        {partnerPhone}
                      </span>
                      {partnerPhone !== 'Not provided' && <LiquidCopy value={partnerPhone} label="Copy" />}
                    </div>
                    <p className="text-slate-600 dark:text-white/70 truncate">Email: {partnerEmail}</p>
                    <p className="text-slate-600 dark:text-white/70 truncate font-mono">UPI: {partnerUpi}</p>
                  </div>
                </div>
              </div>

              {/* Activity, Schedule & Meeting Location */}
              <div className="rounded-2xl liquid-glass p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] font-bold text-slate-600 dark:text-white/65">Selected Activity &amp; Schedule</p>
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                    {getActivityLabel(selectedBooking.activity)}
                  </p>
                  <p className="text-slate-700 dark:text-white/80 mt-0.5 tabular-nums">
                    {selectedBooking.date} · {selectedBooking.startTime} ({selectedBooking.durationHours} hr)
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-white/60 mt-1">
                    Last updated: {formatActivityDateTime(selectedBooking.updatedAt)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold text-slate-600 dark:text-white/65">Meeting Location</p>
                  <p className="font-extrabold text-slate-900 dark:text-white mt-0.5 flex items-start gap-1">
                    <MapPin size={14} weight="duotone" className="shrink-0 mt-0.5 text-cyan-600 dark:text-cyan-300" />
                    <span>{selectedBooking.meetingPlace}</span>
                  </p>
                  <p className="text-slate-700 dark:text-white/75 mt-0.5">
                    {selectedBooking.city}, {selectedBooking.district}
                  </p>
                  {typeof selectedBooking.meetingLat === 'number' && typeof selectedBooking.meetingLng === 'number' && (
                    <a
                      href={`https://maps.google.com/?q=${selectedBooking.meetingLat},${selectedBooking.meetingLng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-[11px] font-bold text-cyan-700 dark:text-cyan-300 hover:underline mt-1"
                    >
                      Open pinned map coordinates →
                    </a>
                  )}
                </div>
                {selectedBooking.notes && (
                  <div className="sm:col-span-2 rounded-xl bg-white/35 dark:bg-white/6 px-3 py-2 text-slate-700 dark:text-white/80">
                    <span className="font-bold">Booking Notes:</span> {selectedBooking.notes}
                  </div>
                )}
              </div>

              {/* Financial Breakdown & Payment Status */}
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <CurrencyInr size={17} weight="duotone" className="text-emerald-600 dark:text-emerald-300" />
                    <span className="font-extrabold text-slate-900 dark:text-white">Payment &amp; Earnings Breakdown</span>
                  </div>
                  <StatusChip label={`${payDisp.shortBadge} · ${payDisp.label}`} tone={payDisp.tone} />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-white/40 dark:bg-white/8 p-2.5">
                    <p className="text-[10px] font-bold text-slate-600 dark:text-white/65">Total Booking</p>
                    <p className="font-extrabold font-dot text-sm text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      <RollingNumber value={formatINR(selectedBooking.amount)} />
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/40 dark:bg-white/8 p-2.5">
                    <p className="text-[10px] font-bold text-slate-600 dark:text-white/65 truncate" title={feeLabel}>
                      Platform Fee
                    </p>
                    <p className="font-extrabold font-dot text-sm text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
                      {formatINR(selectedBooking.platformFee)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/40 dark:bg-white/8 p-2.5">
                    <p className="text-[10px] font-bold text-slate-600 dark:text-white/65">Partner Earnings</p>
                    <p className="font-extrabold font-dot text-sm text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                      {formatINR(selectedBooking.partnerEarning)}
                    </p>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-white/70">
                  Rule applied: <span className="font-bold text-slate-800 dark:text-white">{feeLabel}</span>
                  {selectedBooking.receiptId ? ` · Receipt ${selectedBooking.receiptId}` : ''}
                </p>

                {paymentRecord && (
                  <div className="rounded-xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 p-2.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-bold text-slate-600 dark:text-white/60">Submitted UTR Reference</p>
                        <p className="font-dot font-extrabold text-slate-900 dark:text-white">
                          {paymentRecord.utrNumber || 'Not entered'}
                        </p>
                      </div>
                      {paymentRecord.utrNumber && <LiquidCopy value={paymentRecord.utrNumber} label="Copy UTR" />}
                    </div>
                    {hasProofImage && proofUrl && (
                      isPdfProofUrl(proofUrl, paymentRecord.screenshotMimeType) ? (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/50 text-white px-3 py-2">
                          <span className="flex items-center gap-1.5 font-bold">
                            <FilePdf size={16} weight="duotone" className="text-rose-400" />
                            PDF Proof Attached
                          </span>
                          <a
                            href={proofUrl}
                            download={`payment_proof_${selectedBooking.id}.pdf`}
                            className="underline font-bold"
                          >
                            Download
                          </a>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setZoomMedia({ src: proofUrl, alt: `Payment proof — ${selectedBooking.customerName}` })}
                          className="relative rounded-xl overflow-hidden border border-white/25 max-h-40 w-full cursor-zoom-in bg-black/25"
                        >
                          <img
                            src={proofUrl}
                            alt="Payment proof"
                            referrerPolicy="no-referrer"
                            className="w-full max-h-40 object-cover"
                          />
                          <span className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-slate-950/75 text-white flex items-center justify-center">
                            <MagnifyingGlassPlus size={14} weight="bold" />
                          </span>
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Admin Booking Controls (Approve / Reject / Complete / Receipt) */}
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2.5">
                <p className="font-extrabold text-slate-900 dark:text-white">Admin Booking Actions</p>

                {selectedBooking.status === 'requested' && (
                  <p className="text-[11px] rounded-xl bg-amber-500/12 border border-amber-400/35 px-3 py-2 text-amber-800 dark:text-amber-200">
                    Awaiting customer UPI payment proof submission before this booking can be approved &amp; confirmed.
                  </p>
                )}

                {selectedBooking.status === 'payment_pending_verification' && (
                  <div className="rounded-xl bg-amber-500/12 border border-amber-400/35 p-3 flex flex-col gap-2">
                    <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-100 leading-relaxed">
                      Verify ₹{selectedBooking.amount} and UTR{' '}
                      <span className="font-mono font-bold">{paymentRecord?.utrNumber || 'entered'}</span> directly in
                      your bank/UPI statement before approving (never by screenshot alone).
                    </p>
                    <AnimatedCheckbox
                      checked={Boolean(bankVerifiedMap[selectedBooking.id])}
                      onChange={(next) =>
                        setBankVerifiedMap((m) => ({ ...m, [selectedBooking.id]: next }))
                      }
                      label="I independently verified this credit & UTR in bank/UPI records"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {selectedBooking.status === 'payment_pending_verification' && (
                    <GlassButton
                      size="sm"
                      variant="success"
                      disabled={!bankVerifiedMap[selectedBooking.id]}
                      asyncState={actionState[`approve-${selectedBooking.id}`] || 'idle'}
                      successLabel="Approved"
                      onClick={() => handleApproveBooking(selectedBooking)}
                    >
                      <CheckCircle size={15} weight="bold" />
                      Verify &amp; Approve Booking
                    </GlassButton>
                  )}

                  {selectedBooking.status === 'confirmed' && (
                    <GlassButton
                      size="sm"
                      variant="success"
                      asyncState={actionState[`complete-${selectedBooking.id}`] || 'idle'}
                      successLabel="Completed"
                      onClick={() => handleMarkCompleted(selectedBooking)}
                    >
                      <CheckCircle size={15} weight="bold" />
                      Mark Completed
                    </GlassButton>
                  )}

                  {canAdminReject && (
                    <GlassButton
                      size="sm"
                      variant="danger"
                      onClick={() => setRejectOpen((o) => !o)}
                    >
                      <XCircle size={15} weight="bold" />
                      {selectedBooking.status === 'payment_pending_verification' ? 'Reject Booking' : 'Cancel Booking'}
                    </GlassButton>
                  )}

                  {canReceipt && (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      onClick={() => handleDownloadReceipt(selectedBooking, paymentRecord)}
                    >
                      <DownloadSimple size={15} weight="bold" />
                      Receipt PDF
                    </GlassButton>
                  )}
                </div>

                {rejectOpen && canAdminReject && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-400/35 p-3 flex flex-col gap-2 mt-1">
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Enter reason (e.g. UTR mismatch, schedule conflict, policy hold)…"
                      className="w-full rounded-xl bg-white/60 dark:bg-white/10 border border-white/35 dark:border-white/15 p-2.5 text-xs text-slate-900 dark:text-white outline-none glass-focus resize-none"
                    />
                    <GlassButton
                      size="sm"
                      variant="danger"
                      asyncState={actionState[`reject-${selectedBooking.id}`] || 'idle'}
                      onClick={() => handleRejectBooking(selectedBooking)}
                    >
                      Confirm Reject &amp; Notify Both
                    </GlassButton>
                  </div>
                )}
              </div>

              {/* Complete Booking Activity History */}
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ClockClockwise size={16} weight="duotone" className="text-cyan-600 dark:text-cyan-300" />
                    Booking Activity History ({timeline.length})
                  </span>
                  <span className="text-[10px] font-bold text-slate-500 dark:text-white/55">Live sync</span>
                </div>

                {timeline.length === 0 ? (
                  <p className="text-slate-500 dark:text-white/60">No status changes or timeline logs recorded yet.</p>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
                    {timeline.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white truncate">{ev.title}</span>
                          <span className="text-[10px] text-slate-500 dark:text-white/60 shrink-0 tabular-nums">
                            {formatEpochMs(ev.timestampMs)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700 dark:text-white/75 mt-0.5">{ev.detail}</p>
                        <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-white/55 mt-0.5">
                          Actor: {ev.actor}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      <MediaZoomModal src={zoomMedia?.src || null} alt={zoomMedia?.alt || ''} onClose={() => setZoomMedia(null)} />
    </div>
  );
};
