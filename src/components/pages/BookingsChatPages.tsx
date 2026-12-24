import React, { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  CalendarCheck,
  ChatCircleDots,
  PaperPlaneTilt,
  MapPin,
  Star,
  Warning,
  NavigationArrow,
  CheckCircle,
  XCircle,
  UploadSimple,
  CurrencyInr,
  DownloadSimple,
  PhoneCall,
  VideoCamera,
  Prohibit,
  QrCode,
  Siren,
  Trash,
} from '@phosphor-icons/react';
import {
  collection,
  query,
  where,
  limit,
  onSnapshot,
  doc,
  getDoc,
  updateDoc,
  addDoc,
  setDoc,
  orderBy,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { releaseBookingSlots } from '../../lib/bookingSlots';
import { emitAdminEvent } from '../../lib/profileActivity';
import { emitBookingSystemMessage } from '../../lib/autoMessages';
import { buildReceiptFromBooking, downloadReceiptPdf } from '../../lib/receiptPdf';
import {
  PROOF_ACCEPT_ATTR,
  uploadProofFileWithFallback,
  validateProofFile,
} from '../../lib/storageFallback';
import {
  clearPendingUpiSession,
  generateUpiQrDataUrl,
} from '../../lib/upi';
import { PAYMENT_SUBMISSIONS_LIMIT } from '../../constants/config';
import type {
  AppSettings,
  Booking,
  CallType,
  ChatMessage,
  LiveTrip,
  PaymentRecord,
  Review,
  SosAlert,
  UserMode,
  UserProfile,
} from '../../types';
import {
  buildReviewDocId,
  calculateRefundTier,
  canCustomerArchiveBooking,
  canLeaveBookingReview,
  canUsersInitiateCall,
  deriveBookingTrackerStage,
  evaluatePartnerCheckIn,
  formatINR,
  getPaymentStatusDisplay,
  getTrackerStageIndex,
  haversineDistanceMeters,
  isBookingVisibleInCustomerList,
  isCallerBlocked,
  isValidUtr,
  REVIEW_HIGHLIGHT_TAGS,
  sanitizeChatMessage,
  sanitizeErrorMessage,
  triggerHaptic,
  validateMerchantUpiId,
  type FloatingSosOverlayKind,
} from '../../utils/logic';
import {
  BottomSheet,
  EmptyState,
  GlassPanel,
  GlassSkeleton,
  StatusLabel,
  VerifiedTick,
} from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { LiquidCopy, ShareBloom } from '../glass/SpecialButtons';
import { LiveMap } from '../maps/LiveMap';
import { BookingTracker } from '../bookings/BookingTracker';
import { CustomerQrPassSheet, PartnerQrScannerSheet } from '../bookings/BookingQrModal';
import { EmergencyHelpSheet } from '../sos/EmergencyHelpSheet';

export const BookingsPage: React.FC<{
  userProfile: UserProfile;
  settings: AppSettings;
  mode: UserMode;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOpenChat: (bookingId: string) => void;
  onOpenTracking: (booking: Booking) => void;
  onOpenEmergencyContact?: () => void;
  onSosCreated?: (alert: SosAlert) => void;
  onModalVisibilityChange?: (kind: FloatingSosOverlayKind) => void;
}> = ({
  userProfile,
  settings,
  mode,
  showToast,
  onOpenChat,
  onOpenTracking,
  onOpenEmergencyContact,
  onSosCreated,
  onModalVisibilityChange,
}) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [paymentsByBooking, setPaymentsByBooking] = useState<Record<string, PaymentRecord>>({});
  const [loading, setLoading] = useState(true);
  const [myReviewsByBooking, setMyReviewsByBooking] = useState<Record<string, Review>>({});
  const [reviewBooking, setReviewBooking] = useState<Booking | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewTags, setReviewTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [reportBooking, setReportBooking] = useState<Booking | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [explainBooking, setExplainBooking] = useState<Booking | null>(null);
  const [explainText, setExplainText] = useState('');
  const [cancelBooking, setCancelBooking] = useState<Booking | null>(null);
  const [cancelPreset, setCancelPreset] = useState('Schedule changed');
  const [cancelReason, setCancelReason] = useState('');
  const [qrCustomerBooking, setQrCustomerBooking] = useState<Booking | null>(null);
  const [qrPartnerBooking, setQrPartnerBooking] = useState<Booking | null>(null);
  const [emergencyBooking, setEmergencyBooking] = useState<Booking | null>(null);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [payBooking, setPayBooking] = useState<Booking | null>(null);
  const [payQrUrl, setPayQrUrl] = useState('');
  const [payUpiError, setPayUpiError] = useState('');
  const [payUpiAdvisory, setPayUpiAdvisory] = useState('');
  const [payUtr, setPayUtr] = useState('');
  const [payFile, setPayFile] = useState<File | null>(null);
  const [payState, setPayState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [archiveTarget, setArchiveTarget] = useState<Booking | null>(null);
  const [archiveConfirmStep, setArchiveConfirmStep] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const payUtrInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressStartPointRef = useRef<{ x: number; y: number } | null>(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPointRef.current = null;
  };

  useEffect(() => {
    return () => cancelLongPress();
  }, []);

  useEffect(() => {
    if (!onModalVisibilityChange) return;
    if (payBooking) {
      onModalVisibilityChange('payment');
    } else if (
      reviewBooking ||
      reportBooking ||
      explainBooking ||
      cancelBooking ||
      qrCustomerBooking ||
      qrPartnerBooking ||
      emergencyBooking ||
      archiveTarget
    ) {
      onModalVisibilityChange('other_modal');
    } else {
      onModalVisibilityChange('none');
    }
  }, [
    payBooking,
    reviewBooking,
    reportBooking,
    explainBooking,
    cancelBooking,
    qrCustomerBooking,
    qrPartnerBooking,
    emergencyBooking,
    archiveTarget,
    onModalVisibilityChange,
  ]);

  useEffect(() => {
    if (!payBooking) return;
    let active = true;
    generateUpiQrDataUrl({
      upiId: settings.upiId,
      payeeName: settings.payeeName || 'VeloPal',
      amount: payBooking.amount,
      note: `VeloPal ${payBooking.id}`,
      reference: payBooking.id,
      merchantCode: settings.merchantCode,
      paymentProvider: settings.paymentProvider || 'manual_upi',
      receiverVpaStatus: settings.receiverVpaStatus,
      vpaLastError: settings.vpaLastError,
    }).then((res) => {
      if (!active) return;
      if (res.ok && res.link) {
        setPayUpiError('');
        setPayUpiAdvisory(res.advisory || '');
        setPayQrUrl(res.qrDataUrl || '');
      } else {
        setPayQrUrl('');
        setPayUpiAdvisory('');
        setPayUpiError(res.error || 'Receiver UPI VPA is unavailable.');
      }
    });
    return () => {
      active = false;
    };
  }, [
    payBooking,
    settings.upiId,
    settings.payeeName,
    settings.merchantCode,
    settings.paymentProvider,
    settings.receiverVpaStatus,
    settings.vpaLastError,
  ]);

  useEffect(() => {
    setLoading(true);
    const field = mode === 'partner' ? 'partnerId' : 'customerId';
    const q = query(
      collection(db, 'bookings'),
      where(field, '==', userProfile.uid),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setBookings(list);
        setLoading(false);

        // One-time confetti burst when customer sees a booking transition to confirmed
        if (mode === 'customer') {
          const reduced =
            typeof window !== 'undefined' &&
            (document.documentElement.classList.contains('reduce-effects') ||
              Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches));
          list.forEach((b) => {
            if (b.status === 'confirmed') {
              const key = `vp_conf_seen_${b.id}`;
              try {
                if (localStorage.getItem(key) !== 'true') {
                  localStorage.setItem(key, 'true');
                  if (!reduced) {
                    confetti({ particleCount: 75, spread: 68, origin: { y: 0.62 } });
                  }
                  showToast('Booking confirmed!', 'success');
                }
              } catch {
                // ignore storage errors
              }
            }
          });
        }
      },
      (err) => {
        setLoading(false);
        try {
          handleFirestoreError(err, OperationType.LIST, 'bookings');
        } catch {
          showToast('Could not load bookings.', 'error');
        }
      }
    );
    return unsub;
  }, [userProfile.uid, mode, showToast]);

  useEffect(() => {
    const field = mode === 'partner' ? 'partnerId' : 'customerId';
    const q = query(
      collection(db, 'payments'),
      where(field, '==', userProfile.uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const map: Record<string, PaymentRecord> = {};
        snap.docs.forEach((d) => {
          map[d.id] = { ...(d.data() as PaymentRecord), bookingId: d.id };
        });
        setPaymentsByBooking(map);
      },
      () => {
        // Non-fatal: fallback to booking status fields
      }
    );
  }, [userProfile.uid, mode]);

  useEffect(() => {
    const q = query(collection(db, 'reviews'), where('fromUid', '==', userProfile.uid), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const map: Record<string, Review> = {};
        snap.docs.forEach((d) => {
          const data = { id: d.id, ...(d.data() as Omit<Review, 'id'>) };
          if (data.bookingId) map[data.bookingId] = data;
        });
        setMyReviewsByBooking(map);
      },
      () => setMyReviewsByBooking({})
    );
  }, [userProfile.uid]);

  const handlePartnerDecision = async (booking: Booking, decision: 'accepted' | 'declined') => {
    if (busyBookingId) return;
    setBusyBookingId(booking.id);
    try {
      await updateDoc(doc(db, 'bookings', booking.id), {
        partnerDecision: decision,
        trackerStage: decision === 'accepted' ? 'partner_accepted' : booking.trackerStage || 'requested',
        status: decision === 'declined' ? 'partner_declined' : booking.status,
        updatedAt: serverTimestamp(),
      });
      if (decision === 'declined') {
        await releaseBookingSlots(db, {
          bookingId: booking.id,
          partnerId: booking.partnerId,
          date: booking.date,
          startTime: booking.startTime,
          durationHours: booking.durationHours,
        });
      }
      await addDoc(collection(db, 'notifications'), {
        userId: booking.customerId,
        title: decision === 'accepted' ? 'Partner accepted your outing' : 'Partner declined request',
        body: `${booking.partnerName} ${decision} your booking for ${booking.date}.`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: booking.id,
        read: false,
        createdAt: serverTimestamp(),
      });
      void emitAdminEvent({
        userId: userProfile.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'booking_status',
        title: 'Booking status updated.',
        summary: `${booking.partnerName} ${decision} outing with ${booking.customerName} (${booking.date}).`,
        changedFields: [booking.id, decision],
        district: booking.district,
        city: booking.city,
        dedupRef: `${booking.id}_${decision}`,
      });
      showToast(decision === 'accepted' ? 'Request accepted!' : 'Request declined.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handlePartnerTrackerAdvance = async (
    booking: Booking,
    nextStage: 'on_the_way' | 'completed'
  ) => {
    if (busyBookingId) return;
    setBusyBookingId(booking.id);
    const nowMs = Date.now();
    try {
      if (nextStage === 'on_the_way') {
        await updateDoc(doc(db, 'bookings', booking.id), {
          trackerStage: 'on_the_way',
          onTheWayAt: nowMs,
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          userId: booking.customerId,
          title: 'Partner is on the way',
          body: `${booking.partnerName} is heading to ${booking.meetingPlace}.`,
          type: 'booking',
          targetScreen: 'bookings',
          targetId: booking.id,
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
        void emitAdminEvent({
          userId: userProfile.uid,
          displayName: userProfile.displayName,
          photoURL: userProfile.photoURL,
          photoThumb: userProfile.photoThumb,
          eventType: 'booking_status',
          title: 'Booking status updated.',
          summary: `${booking.partnerName} is on the way to ${booking.meetingPlace} (${booking.customerName}).`,
          changedFields: [booking.id, 'on_the_way'],
          district: booking.district,
          city: booking.city,
          dedupRef: `${booking.id}_on_the_way`,
        });
        showToast('Updated status: On the way!', 'success');
      } else {
        await updateDoc(doc(db, 'bookings', booking.id), {
          status: 'completed',
          trackerStage: 'completed',
          completedAt: nowMs,
          updatedAt: serverTimestamp(),
        });
        await releaseBookingSlots(db, {
          bookingId: booking.id,
          partnerId: booking.partnerId,
          date: booking.date,
          startTime: booking.startTime,
          durationHours: booking.durationHours,
        });
        await addDoc(collection(db, 'notifications'), {
          userId: booking.customerId,
          title: 'Outing Completed! Leave a rating',
          body: `Your outing with ${booking.partnerName} is complete. Rate your experience in Bookings.`,
          type: 'booking',
          targetScreen: 'bookings',
          targetId: booking.id,
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
        void emitBookingSystemMessage({
          bookingId: booking.id,
          senderId: userProfile.uid,
          systemKey: 'booking_completed',
        });
        void emitAdminEvent({
          userId: userProfile.uid,
          displayName: userProfile.displayName,
          photoURL: userProfile.photoURL,
          photoThumb: userProfile.photoThumb,
          eventType: 'booking_status',
          title: 'Booking status updated.',
          summary: `${booking.partnerName} marked outing with ${booking.customerName} (${booking.date}) completed.`,
          changedFields: [booking.id, 'completed'],
          district: booking.district,
          city: booking.city,
          dedupRef: `${booking.id}_partner_completed`,
        });
        showToast('Outing marked completed!', 'success');
      }
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleConfirmCancelAndRefund = async () => {
    if (!cancelBooking || modalBusy) return;
    setModalBusy(true);
    const startMs = new Date(`${cancelBooking.date}T${cancelBooking.startTime}:00`).getTime();
    const calc = calculateRefundTier(
      cancelBooking.amount,
      Number.isFinite(startMs) ? startMs : Date.now() + 86400000,
      Date.now(),
      mode === 'partner' ? 'partner' : 'customer'
    );
    const userNote = cancelReason.trim() || cancelPreset;
    const finalReason = `${userNote} (${calc.reason})`.slice(0, 300);

    try {
      const refundRef = doc(db, 'refunds', cancelBooking.id);
      const existing = await getDoc(refundRef).catch(() => null);
      if (existing && existing.exists()) {
        showToast('A refund request already exists for this booking.', 'info');
        setCancelBooking(null);
        setCancelReason('');
        return;
      }

      await setDoc(refundRef, {
        id: cancelBooking.id,
        bookingId: cancelBooking.id,
        customerId: cancelBooking.customerId,
        customerName: cancelBooking.customerName,
        partnerId: cancelBooking.partnerId,
        amountPaid: cancelBooking.amount,
        refundAmount: calc.refundAmount,
        refundPercent: calc.refundPercent,
        reason: finalReason,
        status: 'requested',
        refundSource: 'customer_cancel',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'bookings', cancelBooking.id), {
        cancellationReason: finalReason,
        cancelledBy: mode === 'partner' ? 'partner' : 'customer',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);

      const otherUid = mode === 'partner' ? cancelBooking.customerId : cancelBooking.partnerId;
      await addDoc(collection(db, 'notifications'), {
        userId: otherUid,
        title: 'Cancellation requested',
        body: `${userProfile.displayName} requested cancellation for ${cancelBooking.date} (${calc.refundPercent}% refund tier).`,
        type: 'refund',
        targetScreen: 'bookings',
        targetId: cancelBooking.id,
        read: false,
        createdAt: serverTimestamp(),
      });
      void emitBookingSystemMessage({
        bookingId: cancelBooking.id,
        senderId: userProfile.uid,
        systemKey: 'booking_cancelled',
        customText: `Cancellation requested: ${userNote} (${calc.refundPercent}% refund tier eligible).`,
      });
      void emitAdminEvent({
        userId: userProfile.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: calc.refundAmount > 0 ? 'refund_requested' : 'booking_cancelled',
        title: calc.refundAmount > 0 ? 'Customer requested booking refund.' : 'Booking cancelled by member.',
        summary: `${userProfile.displayName} cancelled ${cancelBooking.date} (${calc.refundPercent}% refund tier · ${formatINR(calc.refundAmount)}).`,
        changedFields: [cancelBooking.id, 'cancel_requested'],
        district: cancelBooking.district,
        city: cancelBooking.city,
        dedupRef: `${cancelBooking.id}_cancel`,
      });
      showToast(`Cancel & refund requested (${calc.refundPercent}% eligible).`, 'info');
      setCancelBooking(null);
      setCancelReason('');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setModalBusy(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewBooking || modalBusy) return;
    const guard = canLeaveBookingReview(reviewBooking, userProfile.uid, mode);
    if (!guard.ok) {
      showToast(guard.reason || 'This booking cannot be reviewed right now.', 'error');
      return;
    }
    setModalBusy(true);
    try {
      const toUid = mode === 'customer' ? reviewBooking.partnerId : reviewBooking.customerId;
      const reviewId = buildReviewDocId(reviewBooking.id, userProfile.uid);
      await setDoc(doc(db, 'reviews', reviewId), {
        bookingId: reviewBooking.id,
        fromUid: userProfile.uid,
        fromName: (userProfile.displayName || 'VeloPal Member').trim().slice(0, 80),
        toUid,
        partnerName: reviewBooking.partnerName,
        role: mode === 'customer' ? 'customer_to_partner' : 'partner_to_customer',
        rating,
        tags: reviewTags.slice(0, 6),
        comment: comment.trim().slice(0, 500),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'bookings', reviewBooking.id), {
        ...(mode === 'customer' ? { customerReviewed: true } : { partnerReviewed: true }),
        updatedAt: serverTimestamp(),
      });
      showToast('Review posted! Companion rating updated.', 'success');
      setReviewBooking(null);
      setComment('');
      setReviewTags([]);
      setRating(5);
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setModalBusy(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!reportBooking || modalBusy) return;
    if (reportReason.trim().length < 5) {
      showToast('Describe what happened so Admin can review.', 'error');
      return;
    }
    setModalBusy(true);
    try {
      await addDoc(collection(db, 'reports'), {
        bookingId: reportBooking.id,
        reporterId: userProfile.uid,
        reporterName: userProfile.displayName,
        targetUid: mode === 'customer' ? reportBooking.partnerId : reportBooking.customerId,
        reason: reportReason.trim().slice(0, 800),
        status: 'open',
        createdAt: serverTimestamp(),
      });
      showToast('Report submitted to Admin.', 'info');
      setReportBooking(null);
      setReportReason('');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setModalBusy(false);
    }
  };

  const handlePartnerCheckIn = async (booking: Booking) => {
    if (busyBookingId) return;
    setBusyBookingId(booking.id);
    try {
      let coords: { lat: number; lng: number } | null = null;
      let gpsDenied = false;

      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              resolve();
            },
            (err) => {
              if (err.code === err.PERMISSION_DENIED) gpsDenied = true;
              resolve();
            },
            { enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 }
          );
        });
      }

      const evalRes = evaluatePartnerCheckIn({
        scheduledDate: booking.date,
        scheduledTime: booking.startTime,
        durationHours: booking.durationHours,
        nowMs: Date.now(),
        partnerLat: coords ? (coords as { lat: number }).lat : null,
        partnerLng: coords ? (coords as { lng: number }).lng : null,
        meetingLat: booking.meetingLat ?? null,
        meetingLng: booking.meetingLng ?? null,
        gpsDenied,
        graceMinutes: settings.noShowGraceMinutes ?? 15,
      });

      if (!evalRes.ok) {
        showToast(evalRes.reason || 'Check-in is unavailable right now.', 'info');
        return;
      }

      await updateDoc(doc(db, 'bookings', booking.id), {
        arrivedPartner: true,
        partnerCheckedInAt: Date.now(),
        partnerCheckInLat: coords ? (coords as { lat: number }).lat : null,
        partnerCheckInLng: coords ? (coords as { lng: number }).lng : null,
        partnerCheckInVerified: evalRes.locationVerified,
        partnerCheckInDistanceMeters: evalRes.distanceMeters,
        partnerCheckInLocationDenied: evalRes.locationStatus === 'location_denied',
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'notifications'), {
        userId: booking.customerId,
        title: 'Partner Checked In',
        body: evalRes.locationVerified
          ? `${booking.partnerName} checked in at ${booking.meetingPlace}.`
          : `${booking.partnerName} checked in for your outing.`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: booking.id,
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => undefined);

      showToast(
        evalRes.locationVerified
          ? 'Checked in! Location verified near meeting spot.'
          : gpsDenied
            ? 'Checked in! Note: GPS permission denied (recorded cleanly without penalty).'
            : 'Checked in for your scheduled outing!',
        'success'
      );
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleSubmitNoShowExplanation = async () => {
    if (!explainBooking || modalBusy) return;
    if (explainText.trim().length < 5) {
      showToast('Enter a brief explanation for Admin review.', 'error');
      return;
    }
    setModalBusy(true);
    try {
      await updateDoc(doc(db, 'bookings', explainBooking.id), {
        partnerExplanation: explainText.trim().slice(0, 600),
        updatedAt: serverTimestamp(),
      });
      void emitAdminEvent({
        userId: userProfile.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'booking_status',
        title: 'Partner submitted no-show explanation.',
        summary: `${userProfile.displayName} submitted explanation for booking ${explainBooking.id}.`,
        changedFields: [explainBooking.id, 'partnerExplanation'],
        district: explainBooking.district,
        city: explainBooking.city,
        dedupRef: `${explainBooking.id}_explain`,
      });
      showToast('Explanation submitted for Admin review.', 'success');
      setExplainBooking(null);
      setExplainText('');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setModalBusy(false);
    }
  };

  const startBookingLongPress = (booking: Booking, e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'customer') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button, a, input, textarea, select, label')) return;
    cancelLongPress();
    pressStartPointRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      pressStartPointRef.current = null;
      triggerHaptic(14);
      setArchiveConfirmStep(false);
      setArchiveTarget(booking);
    }, 550);
  };

  const handleBookingPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pressStartPointRef.current || longPressTimerRef.current === null) return;
    const dx = e.clientX - pressStartPointRef.current.x;
    const dy = e.clientY - pressStartPointRef.current.y;
    if (dx * dx + dy * dy > 64) {
      cancelLongPress();
    }
  };

  const handleConfirmArchiveBooking = async () => {
    if (!archiveTarget || archiveBusy) return;
    const eligibility = canCustomerArchiveBooking(
      archiveTarget,
      userProfile.uid,
      paymentsByBooking[archiveTarget.id]?.status
    );
    if (!eligibility.eligible) {
      showToast(eligibility.reason, 'error');
      return;
    }
    setArchiveBusy(true);
    try {
      await updateDoc(doc(db, 'bookings', archiveTarget.id), {
        customerArchived: true,
        customerArchivedAt: Date.now(),
        updatedAt: serverTimestamp(),
      });
      setArchiveTarget(null);
      setArchiveConfirmStep(false);
      showToast('Booking removed from My Bookings.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleSubmitBookingProof = async () => {
    if (!payBooking || payState === 'loading') return;
    const cachedPay = paymentsByBooking[payBooking.id];
    if (cachedPay?.status === 'pending_verification' || cachedPay?.status === 'approved') {
      showToast(
        cachedPay.status === 'approved'
          ? 'Payment is already verified and PAID.'
          : 'Payment proof is already PENDING Admin verification.',
        'info'
      );
      return;
    }
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userProfile.uid) {
      showToast('Please sign in again before submitting payment proof.', 'error');
      return;
    }
    const cleanUtr = payUtr.trim();
    if (!isValidUtr(cleanUtr)) {
      showToast('Enter a valid 12-digit UTR / transaction reference number.', 'error');
      payUtrInputRef.current?.focus();
      return;
    }
    if ((payBooking.paymentAttempts || 0) >= PAYMENT_SUBMISSIONS_LIMIT) {
      showToast('Max 5 payment submissions per booking reached.', 'error');
      return;
    }
    setPayState('loading');
    try {
      const token = await activeUser.getIdToken();
      if (!token) throw new Error('Your session expired. Please sign in again.');

      const existingPaySnap = await getDoc(doc(db, 'payments', payBooking.id));
      if (existingPaySnap.exists()) {
        const existingStatus = String(existingPaySnap.data()?.status || '');
        if (existingStatus === 'pending_verification' || existingStatus === 'approved') {
          setPayState('idle');
          showToast(
            existingStatus === 'approved'
              ? 'Payment is already verified and PAID.'
              : 'Payment proof already submitted and PENDING Admin verification.',
            'info'
          );
          return;
        }
      }

      if (cleanUtr) {
        const utrSnap = await getDoc(doc(db, 'utr_index', cleanUtr));
        if (utrSnap.exists() && utrSnap.data()?.bookingId !== payBooking.id) {
          showToast('This UTR has already been used for another booking.', 'error');
          setPayState('idle');
          return;
        }
      }

      let screenshotStorageType: 'storage' | 'firestore_inline' | 'none' = 'none';
      let screenshotUrl = '';
      let screenshotMimeType = '';
      if (payFile) {
        try {
          const uploaded = await uploadProofFileWithFallback({
            storagePathBase: `payments/${payBooking.id}/${activeUser.uid}/proof`,
            file: payFile,
            maxDim: 1000,
            maxImageBytes: 200_000,
          });
          screenshotStorageType = uploaded.storageType === 'storage' ? 'storage' : 'firestore_inline';
          screenshotUrl = uploaded.url || '';
          screenshotMimeType = uploaded.mimeType || payFile.type || 'image/jpeg';
        } catch (uploadErr) {
          if (!cleanUtr) {
            throw new Error(
              uploadErr instanceof Error
                ? uploadErr.message
                : 'Proof upload failed. Enter your 12-digit UTR or upload a smaller JPG/PNG/PDF.'
            );
          }
          showToast('File upload failed, submitting UTR only.', 'info');
        }
      }

      const upiCheck = validateMerchantUpiId(settings.upiId || '');
      const validMerchantUpi = upiCheck.ok ? upiCheck.normalized.slice(0, 100) : '';

      await setDoc(
        doc(db, 'payments', payBooking.id),
        {
          bookingId: payBooking.id,
          customerId: activeUser.uid,
          customerName: (userProfile.displayName || 'VeloPal Member').trim().slice(0, 80),
          partnerId: payBooking.partnerId,
          partnerName: payBooking.partnerName,
          amount: payBooking.amount,
          platformFee: payBooking.platformFee,
          partnerEarning: payBooking.partnerEarning,
          upiIdUsed: validMerchantUpi,
          utrNumber: cleanUtr,
          screenshotStorageType,
          screenshotUrl,
          screenshotMimeType,
          status: 'pending_verification',
          rejectionReason: '',
          submittedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await updateDoc(doc(db, 'bookings', payBooking.id), {
        status: 'payment_pending_verification',
        paymentStatus: 'pending_verification',
        paymentAttempts: (payBooking.paymentAttempts || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      void emitBookingSystemMessage({
        bookingId: payBooking.id,
        senderId: activeUser.uid,
        systemKey: 'payment_pending',
      });

      if (cleanUtr) {
        try {
          await setDoc(doc(db, 'utr_index', cleanUtr), {
            uid: activeUser.uid,
            bookingId: payBooking.id,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal
        }
      }

      void emitAdminEvent({
        userId: activeUser.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'payment_submitted',
        title: 'New payment proof submitted.',
        summary: `${userProfile.displayName} submitted ₹${payBooking.amount} proof for ${payBooking.partnerName}${cleanUtr ? ` (UTR ${cleanUtr})` : ''}.`,
        changedFields: [payBooking.id, 'paymentProof'],
        district: payBooking.district,
        city: payBooking.city,
        dedupRef: `${payBooking.id}_pay_${(payBooking.paymentAttempts || 0) + 1}`,
      });

      clearPendingUpiSession();
      setPayState('success');
      showToast('Payment proof submitted — awaiting verification.', 'success');
      setTimeout(() => {
        setPayBooking(null);
        setPayUtr('');
        setPayFile(null);
        setPayState('idle');
      }, 900);
    } catch (err) {
      setPayState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setPayState('idle'), 1500);
    }
  };

  const handleDownloadReceipt = async (booking: Booking) => {
    try {
      let payData: Partial<PaymentRecord> | null = null;
      try {
        const snap = await getDoc(doc(db, 'payments', booking.id));
        if (snap.exists()) payData = snap.data() as PaymentRecord;
      } catch {
        // Proceed cleanly with booking fields
      }
      const receipt = buildReceiptFromBooking(booking, payData);
      downloadReceiptPdf(receipt);
      showToast(`Receipt ${receipt.receiptId} downloaded.`, 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const toneForStatus = (status: Booking['status']) => {
    if (status === 'confirmed' || status === 'completed') return 'success';
    if (status === 'payment_failed' || status === 'cancelled' || status === 'partner_declined' || status === 'disputed') return 'danger';
    return 'warning';
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <GlassSkeleton className="h-32" />
        <GlassSkeleton className="h-32" />
      </div>
    );
  }

  const visibleBookings =
    mode === 'customer' ? bookings.filter((b) => isBookingVisibleInCustomerList(b)) : bookings;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          {mode === 'partner' ? 'Incoming bookings' : 'My bookings'}
        </h1>
        {mode === 'customer' && visibleBookings.length > 0 && (
          <p className="text-xs text-slate-600 dark:text-white/70">
            Press and hold any completed or cancelled booking to remove it from this list.
          </p>
        )}
      </div>

      {visibleBookings.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck size={32} weight="duotone" />}
          title="No bookings yet"
          subtitle={
            mode === 'partner'
              ? 'Once your listing is approved and live, booking requests will pop up here.'
              : 'Find a verified pal in your Tamil Nadu city to book your first outing.'
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {visibleBookings.map((b) => (
            <div
              key={b.id}
              onPointerDown={(e) => startBookingLongPress(b, e)}
              onPointerMove={handleBookingPointerMove}
              onPointerUp={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onContextMenu={(e) => {
                if (mode !== 'customer') return;
                if ((e.target as HTMLElement | null)?.closest('button, a, input, textarea, select, label')) return;
                e.preventDefault();
                setArchiveConfirmStep(false);
                setArchiveTarget(b);
              }}
            >
            <GlassPanel className="p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                    <span className="break-words">{mode === 'partner' ? b.customerName : b.partnerName}</span>
                    {mode === 'customer' && b.partnerVerified && <VerifiedTick size={16} />}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-white/70 capitalize break-words">
                    {b.activity} · {b.date} at {b.startTime} ({b.durationHours} hr)
                  </p>
                  <p className="text-xs text-slate-600 dark:text-white/70 flex items-start gap-1 mt-0.5 break-words">
                    <MapPin size={13} weight="duotone" className="shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words">{b.meetingPlace}</span>
                  </p>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-0.5 max-w-[46%]">
                  <p className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {formatINR(mode === 'partner' ? b.partnerEarning : b.amount)}
                  </p>
                  <StatusLabel
                    status={b.status === 'confirmed' ? 'Booking confirmed' : b.status.replace(/_/g, ' ')}
                    tone={toneForStatus(b.status)}
                  />
                  {(() => {
                    const payDoc = paymentsByBooking[b.id];
                    const pDisp = getPaymentStatusDisplay(payDoc?.status || b.paymentStatus, b.status, b.refunded || payDoc?.refunded);
                    return (
                      <span className="text-[10px] font-bold text-slate-600 dark:text-white/70">
                        {pDisp.shortBadge} · {pDisp.label}
                      </span>
                    );
                  })()}
                  {b.partnerCheckedInAt && (
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                      {b.partnerCheckInVerified ? 'Partner checked in (GPS verified)' : 'Partner checked in'}
                    </span>
                  )}
                  {b.noShowStatus && b.noShowStatus !== 'none' && (
                    <span className="text-[10px] font-bold text-rose-600 dark:text-rose-300">
                      {b.noShowStatus === 'confirmed_no_show'
                        ? 'Confirmed No-Show'
                        : b.noShowStatus === 'exception_approved'
                          ? 'No-Show Waived'
                          : 'No-Show Review'}
                    </span>
                  )}
                </div>
              </div>

              <BookingTracker booking={b} />

              {mode === 'customer' &&
                (b.status === 'payment_failed' || paymentsByBooking[b.id]?.status === 'rejected') && (
                  <div className="rounded-2xl bg-rose-500/12 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex flex-col gap-0.5">
                    <span className="font-extrabold">Payment Rejected</span>
                    <span>
                      {paymentsByBooking[b.id]?.rejectionReason || 'UTR could not be verified. Please re-submit your 12-digit UTR and screenshot.'}
                    </span>
                  </div>
                )}

              <div className="flex flex-wrap gap-2">
                {mode === 'customer' &&
                  paymentsByBooking[b.id]?.status !== 'pending_verification' &&
                  paymentsByBooking[b.id]?.status !== 'approved' &&
                  (b.status === 'requested' ||
                    b.status === 'payment_failed' ||
                    paymentsByBooking[b.id]?.status === 'rejected') && (
                    <GlassButton
                      size="sm"
                      onClick={() => {
                        setPayUtr('');
                        setPayFile(null);
                        setPayState('idle');
                        setPayUpiError('');
                        setPayBooking(b);
                      }}
                    >
                      <CurrencyInr size={15} weight="duotone" />{' '}
                      {b.status === 'payment_failed' || paymentsByBooking[b.id]?.status === 'rejected'
                        ? 'Re-submit payment proof'
                        : 'Submit Payment Proof'}
                    </GlassButton>
                  )}

                {mode === 'partner' && b.status === 'requested' && b.partnerDecision === 'pending' && (
                  <>
                    <GlassButton size="sm" disabled={busyBookingId === b.id} onClick={() => handlePartnerDecision(b, 'accepted')}>
                      <CheckCircle size={15} weight="duotone" /> Accept
                    </GlassButton>
                    <GlassButton size="sm" variant="danger" disabled={busyBookingId === b.id} onClick={() => handlePartnerDecision(b, 'declined')}>
                      <XCircle size={15} weight="duotone" /> Decline
                    </GlassButton>
                  </>
                )}

                {mode === 'partner' &&
                  b.status === 'confirmed' &&
                  getTrackerStageIndex(deriveBookingTrackerStage(b)) < 3 && (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      disabled={busyBookingId === b.id}
                      onClick={() => handlePartnerTrackerAdvance(b, 'on_the_way')}
                    >
                      <NavigationArrow size={15} weight="duotone" /> On the Way
                    </GlassButton>
                  )}

                {mode === 'partner' && b.status === 'confirmed' && !b.partnerCheckedInAt && (
                  <GlassButton
                    size="sm"
                    disabled={busyBookingId === b.id}
                    onClick={() => handlePartnerCheckIn(b)}
                  >
                    <CheckCircle size={15} weight="duotone" /> Check in at spot
                  </GlassButton>
                )}

                {mode === 'partner' && b.status === 'confirmed' && !b.qrVerifiedAt && (
                  <GlassButton
                    size="sm"
                    onClick={() => setQrPartnerBooking(b)}
                  >
                    <QrCode size={15} weight="duotone" /> Scan Check-In QR
                  </GlassButton>
                )}

                {mode === 'partner' && b.status === 'confirmed' && (
                  <GlassButton
                    size="sm"
                    variant="success"
                    disabled={busyBookingId === b.id}
                    onClick={() => handlePartnerTrackerAdvance(b, 'completed')}
                  >
                    <CheckCircle size={15} weight="bold" /> Complete Service
                  </GlassButton>
                )}

                {mode === 'customer' && b.status === 'confirmed' && (
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() => setQrCustomerBooking(b)}
                  >
                    <QrCode size={15} weight="duotone" /> Check-In QR
                  </GlassButton>
                )}

                {mode === 'partner' &&
                  (b.noShowStatus === 'no_show_pending' || b.noShowStatus === 'confirmed_no_show') && (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setExplainText(b.partnerExplanation || '');
                        setExplainBooking(b);
                      }}
                    >
                      {b.partnerExplanation ? 'Update explanation' : 'Submit explanation'}
                    </GlassButton>
                  )}

                {(b.status === 'confirmed' || b.status === 'completed') && (
                  <GlassButton size="sm" variant="secondary" onClick={() => onOpenChat(b.id)}>
                    <ChatCircleDots size={15} weight="duotone" /> Chat
                  </GlassButton>
                )}

                {(b.status === 'confirmed' ||
                  b.status === 'completed' ||
                  b.paymentStatus === 'approved' ||
                  b.paymentStatus === 'refund_processing' ||
                  b.paymentStatus === 'refunded' ||
                  b.refunded) && (
                  <GlassButton size="sm" variant="secondary" onClick={() => handleDownloadReceipt(b)}>
                    <DownloadSimple size={15} weight="duotone" /> {b.refunded || b.paymentStatus === 'refunded' ? 'Refund Receipt' : 'Receipt'}
                  </GlassButton>
                )}

                {b.status === 'confirmed' && (
                  <GlassButton size="sm" variant="secondary" onClick={() => onOpenTracking(b)}>
                    <NavigationArrow size={15} weight="duotone" /> Live track
                  </GlassButton>
                )}

                {b.status === 'completed' &&
                  ((mode === 'customer' && !b.customerReviewed && !myReviewsByBooking[b.id]) ||
                    (mode === 'partner' && !b.partnerReviewed && !myReviewsByBooking[b.id])) && (
                    <GlassButton
                      size="sm"
                      onClick={() => {
                        setRating(5);
                        setReviewTags([]);
                        setComment('');
                        setReviewBooking(b);
                      }}
                    >
                      <Star size={15} weight="duotone" /> {mode === 'customer' ? 'Rate companion' : 'Rate meet'}
                    </GlassButton>
                  )}

                {['requested', 'payment_pending_verification', 'confirmed'].includes(b.status) && (
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    disabled={busyBookingId === b.id}
                    onClick={() => {
                      setCancelPreset('Schedule changed');
                      setCancelReason('');
                      setCancelBooking(b);
                    }}
                  >
                    Cancel booking
                  </GlassButton>
                )}

                {['requested', 'payment_pending_verification', 'confirmed'].includes(b.status) && (
                  <GlassButton
                    size="sm"
                    variant="danger"
                    onClick={() => setEmergencyBooking(b)}
                  >
                    <Siren size={15} weight="duotone" /> Emergency Help
                  </GlassButton>
                )}

                <GlassButton size="sm" variant="secondary" onClick={() => setReportBooking(b)}>
                  <Warning size={15} weight="duotone" /> Report
                </GlassButton>
              </div>

              {b.status === 'completed' && myReviewsByBooking[b.id] && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                      Your rating
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-amber-400" aria-label={`Rated ${myReviewsByBooking[b.id].rating} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          size={13}
                          weight={n <= myReviewsByBooking[b.id].rating ? 'fill' : 'regular'}
                        />
                      ))}
                    </span>
                  </div>
                  {myReviewsByBooking[b.id].tags && myReviewsByBooking[b.id].tags!.length > 0 && (
                    <p className="text-[11px] font-semibold text-slate-700 dark:text-white/75">
                      {myReviewsByBooking[b.id].tags!.join(' · ')}
                    </p>
                  )}
                  {myReviewsByBooking[b.id].comment && (
                    <p className="text-xs text-slate-700 dark:text-white/85">
                      &ldquo;{myReviewsByBooking[b.id].comment}&rdquo;
                    </p>
                  )}
                </div>
              )}
            </GlassPanel>
            </div>
          ))}
        </div>
      )}

      <BottomSheet
        open={Boolean(reviewBooking)}
        onClose={() => setReviewBooking(null)}
        title={mode === 'customer' ? 'Rate your companion' : 'Rate this meet'}
      >
        <div className="flex flex-col gap-4">
          {reviewBooking && (
            <div className="rounded-2xl liquid-glass px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {mode === 'customer' ? reviewBooking.partnerName : reviewBooking.customerName}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-white/70 capitalize truncate">
                  {reviewBooking.activity} · {reviewBooking.date}
                </p>
              </div>
              <span className="text-xs font-extrabold text-amber-500 tabular-nums shrink-0">
                {rating}/5 ★
              </span>
            </div>
          )}

          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`Rate ${n} ${n === 1 ? 'star' : 'stars'}`}
                  aria-pressed={rating === n}
                  onClick={() => setRating(n)}
                  className={`w-12 h-12 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
                    n <= rating
                      ? 'bg-amber-400 text-slate-950 shadow-md'
                      : 'liquid-glass text-slate-500 dark:text-white/50'
                  }`}
                >
                  <Star size={22} weight={n <= rating ? 'fill' : 'regular'} />
                </button>
              ))}
            </div>
            <p className="text-xs font-bold text-slate-700 dark:text-white/80">
              {rating === 5
                ? 'Amazing outing!'
                : rating === 4
                ? 'Great experience'
                : rating === 3
                ? 'Good overall'
                : rating === 2
                ? 'Could be better'
                : 'Needs improvement'}
            </p>
          </div>

          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-white/80 mb-2">
              Highlights (optional)
            </p>
            <div className="flex flex-wrap gap-2">
              {REVIEW_HIGHLIGHT_TAGS.map((tag) => {
                const selected = reviewTags.includes(tag);
                return (
                  <GlassButton
                    key={tag}
                    size="sm"
                    variant="chip"
                    selected={selected}
                    onClick={() =>
                      setReviewTags((prev) =>
                        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                      )
                    }
                  >
                    {tag}
                  </GlassButton>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <textarea
              rows={3}
              maxLength={500}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Write a review about punctuality, friendliness, and the outing…"
              className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
            <span className="text-[11px] text-right text-slate-500 dark:text-white/55 tabular-nums">
              {comment.trim().length}/500
            </span>
          </div>

          <GlassButton fullWidth asyncState={modalBusy ? 'loading' : 'idle'} onClick={handleSubmitReview}>
            Submit rating &amp; review
          </GlassButton>
        </div>
      </BottomSheet>

      <BottomSheet open={Boolean(reportBooking)} onClose={() => setReportBooking(null)} title="Report a safety problem">
        <div className="flex flex-col gap-4">
          <p className="text-xs text-slate-600 dark:text-white/75">
            Admin reviews all safety reports immediately and can freeze payouts during investigation.
          </p>
          <textarea
            rows={4}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Describe what happened…"
            className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
          />
          <GlassButton fullWidth variant="danger" asyncState={modalBusy ? 'loading' : 'idle'} onClick={handleSubmitReport}>
            Submit report
          </GlassButton>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(explainBooking)}
        onClose={() => setExplainBooking(null)}
        title="No-Show Explanation"
      >
        <div className="flex flex-col gap-4">
          <p className="text-xs text-slate-600 dark:text-white/75">
            Share what happened (e.g. emergency, customer request, or technical check-in issue). Admin reviews all records before applying penalties.
          </p>
          <textarea
            rows={4}
            value={explainText}
            onChange={(e) => setExplainText(e.target.value)}
            placeholder="Explain your attendance record…"
            className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
          />
          <GlassButton fullWidth asyncState={modalBusy ? 'loading' : 'idle'} onClick={handleSubmitNoShowExplanation}>
            Submit explanation
          </GlassButton>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(archiveTarget)}
        onClose={() => {
          setArchiveTarget(null);
          setArchiveConfirmStep(false);
        }}
        title="Delete Booking"
      >
        {archiveTarget && (() => {
          const eligibility = canCustomerArchiveBooking(
            archiveTarget,
            userProfile.uid,
            paymentsByBooking[archiveTarget.id]?.status
          );
          return (
            <div className="flex flex-col gap-4">
              <GlassPanel className="p-4 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-extrabold text-sm text-slate-900 dark:text-white break-words">
                    {archiveTarget.partnerName}
                  </span>
                  <span className="font-extrabold text-sm tabular-nums text-slate-900 dark:text-white shrink-0">
                    {formatINR(archiveTarget.amount)}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-white/70 capitalize">
                  {archiveTarget.activity} · {archiveTarget.date} at {archiveTarget.startTime}
                </p>
                <p className="text-[11px] font-bold text-slate-600 dark:text-white/75 capitalize">
                  Status: {archiveTarget.status.replace(/_/g, ' ')}
                </p>
              </GlassPanel>

              {!eligibility.eligible ? (
                <>
                  <div className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-3.5 text-xs font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                    {eligibility.reason}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {eligibility.needsCancellation && (
                      <GlassButton
                        fullWidth
                        variant="secondary"
                        onClick={() => {
                          const target = archiveTarget;
                          setArchiveTarget(null);
                          setCancelPreset('Schedule changed');
                          setCancelReason('');
                          setCancelBooking(target);
                        }}
                      >
                        Cancel booking first
                      </GlassButton>
                    )}
                    <GlassButton fullWidth onClick={() => setArchiveTarget(null)}>
                      Keep booking
                    </GlassButton>
                  </div>
                </>
              ) : !archiveConfirmStep ? (
                <>
                  <p className="text-xs text-slate-600 dark:text-white/75 leading-relaxed">
                    {eligibility.reason}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <GlassButton
                      fullWidth
                      variant="danger"
                      onClick={() => setArchiveConfirmStep(true)}
                    >
                      <Trash size={16} weight="duotone" />
                      Delete Booking
                    </GlassButton>
                    <GlassButton
                      fullWidth
                      variant="secondary"
                      onClick={() => setArchiveTarget(null)}
                    >
                      Cancel
                    </GlassButton>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 p-3.5 text-xs font-bold text-rose-900 dark:text-rose-200 leading-relaxed">
                    Confirm removal from My Bookings? Payment receipts, partner records, and Admin history will remain preserved.
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <GlassButton
                      fullWidth
                      variant="danger"
                      asyncState={archiveBusy ? 'loading' : 'idle'}
                      onClick={handleConfirmArchiveBooking}
                    >
                      <Trash size={16} weight="bold" />
                      Confirm Delete
                    </GlassButton>
                    <GlassButton
                      fullWidth
                      variant="secondary"
                      disabled={archiveBusy}
                      onClick={() => setArchiveConfirmStep(false)}
                    >
                      Back
                    </GlassButton>
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </BottomSheet>

      <BottomSheet
        open={Boolean(payBooking)}
        onClose={() => {
          setPayBooking(null);
          setPayUtr('');
          setPayFile(null);
          setPayState('idle');
        }}
        title="Submit Payment Proof"
      >
        {payBooking && (
          <div className="flex flex-col gap-4">
            <GlassPanel className="p-4 text-center flex flex-col items-center gap-3">
              <p className="text-xs font-bold text-amber-600 dark:text-amber-300">
                {payBooking.status === 'payment_failed' || paymentsByBooking[payBooking.id]?.status === 'rejected'
                  ? `Rejected: ${paymentsByBooking[payBooking.id]?.rejectionReason || 'Previous proof was rejected'} — scan the QR and re-submit proof below`
                  : 'Complete your UPI payment, then submit proof for Admin verification'}
              </p>
              <p className="text-3xl font-extrabold font-dot text-slate-900 dark:text-white tabular-nums">
                {formatINR(payBooking.amount)}
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-white/70 tabular-nums">
                {formatINR(payBooking.hourlyRate)}/hr × {payBooking.durationHours} hr (Fee {formatINR(payBooking.platformFee)} · Partner {formatINR(payBooking.partnerEarning)})
              </p>
              {payUpiError ? (
                <p className="text-xs font-bold text-rose-600 dark:text-rose-300 bg-rose-500/15 border border-rose-400/40 rounded-2xl p-3">
                  {payUpiError}
                </p>
              ) : (
                <>
                  {payQrUrl && (
                    <img src={payQrUrl} alt="UPI payment QR code" className="w-44 h-44 rounded-2xl bg-white p-2 shadow-lg" />
                  )}
                  <div className="w-full flex items-center justify-center flex-wrap gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-white/90 break-all">{settings.upiId.trim()}</span>
                    <LiquidCopy value={settings.upiId.trim()} label="Copy UPI ID" />
                  </div>
                  {payUpiAdvisory && (
                    <p className="text-[11px] font-semibold text-slate-700 dark:text-white/80 bg-white/30 dark:bg-white/10 border border-white/30 rounded-2xl px-3 py-2">
                      {payUpiAdvisory}
                    </p>
                  )}
                </>
              )}
            </GlassPanel>

            <div className="rounded-2xl liquid-glass border border-cyan-400/35 bg-cyan-500/10 px-3.5 py-3 text-left">
              <p className="text-xs font-bold text-slate-900 dark:text-white leading-relaxed">
                Please open your UPI app, scan the QR code and complete your payment. After successful payment, submit your payment proof for Admin verification.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <p className="text-xs font-bold text-slate-700 dark:text-white/80">
                Enter your 12-digit UTR / transaction ID and upload your payment screenshot:
              </p>
              <input
                ref={payUtrInputRef}
                type="text"
                inputMode="numeric"
                maxLength={12}
                value={payUtr}
                onChange={(e) => setPayUtr(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="12-digit UTR / transaction reference (required)"
                className="h-12 rounded-2xl liquid-glass px-4 text-sm tabular-nums text-slate-900 dark:text-white outline-none"
              />
              <label className="h-12 rounded-2xl liquid-glass px-4 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white cursor-pointer">
                <span className="flex items-center gap-2 truncate">
                  <UploadSimple size={18} weight="duotone" />
                  {payFile
                    ? `${payFile.name} (${Math.max(1, Math.round(payFile.size / 1024))} KB)`
                    : 'Upload payment screenshot (JPG, PNG or PDF)'}
                </span>
                <input
                  type="file"
                  accept={PROOF_ACCEPT_ATTR}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (!f) { setPayFile(null); return; }
                    const v = validateProofFile(f);
                    if (!v.ok) {
                      showToast(v.error || 'Only JPG, PNG, or PDF files are allowed.', 'error');
                      e.target.value = '';
                      return;
                    }
                    setPayFile(f);
                    showToast('Payment screenshot attached.', 'info');
                  }}
                />
              </label>
              <GlassButton
                fullWidth
                asyncState={payState}
                successLabel="PENDING Admin verification"
                onClick={handleSubmitBookingProof}
              >
                Submit payment proof
              </GlassButton>
              <p className="text-[11px] text-center text-slate-600 dark:text-white/65">
                Status stays <strong>PENDING</strong> until Admin independently verifies the transaction and marks it <strong>PAID</strong>.
              </p>
            </div>
          </div>
        )}
      </BottomSheet>
      <BottomSheet
        open={Boolean(cancelBooking)}
        onClose={() => setCancelBooking(null)}
        title="Cancel Booking & Request Refund"
      >
        {cancelBooking && (
          <div className="flex flex-col gap-4">
            {(() => {
              const startMs = new Date(`${cancelBooking.date}T${cancelBooking.startTime}:00`).getTime();
              const calc = calculateRefundTier(
                cancelBooking.amount,
                Number.isFinite(startMs) ? startMs : Date.now() + 86400000,
                Date.now(),
                mode === 'partner' ? 'partner' : 'customer'
              );
              return (
                <GlassPanel className="p-3.5 text-xs flex flex-col gap-1">
                  <div className="flex items-center justify-between font-extrabold text-slate-900 dark:text-white">
                    <span>Eligible refund ({calc.refundPercent}%)</span>
                    <span className="tabular-nums">{formatINR(calc.refundAmount)}</span>
                  </div>
                  <p className="text-slate-600 dark:text-white/70">{calc.reason}</p>
                </GlassPanel>
              );
            })()}
            <div className="flex flex-wrap gap-2">
              {['Schedule changed', 'Emergency / Unwell', 'Partner unavailable', 'Other reason'].map((preset) => (
                <GlassButton
                  key={preset}
                  size="sm"
                  variant="chip"
                  selected={cancelPreset === preset}
                  onClick={() => setCancelPreset(preset)}
                >
                  {preset}
                </GlassButton>
              ))}
            </div>
            <textarea
              rows={3}
              maxLength={250}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Optional note for Admin refund review…"
              className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
            <p className="text-[11px] text-slate-600 dark:text-white/70">
              For manual UPI bookings, Admin verifies and transfers your refund manually before marking it refunded.
            </p>
            <div className="flex gap-2">
              <GlassButton variant="secondary" disabled={modalBusy} onClick={() => setCancelBooking(null)}>
                Keep booking
              </GlassButton>
              <div className="flex-1">
                <GlassButton
                  fullWidth
                  variant="danger"
                  asyncState={modalBusy ? 'loading' : 'idle'}
                  onClick={handleConfirmCancelAndRefund}
                >
                  Confirm cancel &amp; request refund
                </GlassButton>
              </div>
            </div>
          </div>
        )}
      </BottomSheet>

      <CustomerQrPassSheet
        booking={qrCustomerBooking}
        onClose={() => setQrCustomerBooking(null)}
      />

      <PartnerQrScannerSheet
        booking={qrPartnerBooking}
        partnerProfile={userProfile}
        onClose={() => setQrPartnerBooking(null)}
        showToast={showToast}
      />

      <EmergencyHelpSheet
        open={Boolean(emergencyBooking)}
        booking={emergencyBooking}
        userProfile={userProfile}
        mode={mode}
        onClose={() => setEmergencyBooking(null)}
        onConfigureEmergencyContact={onOpenEmergencyContact}
        onAlertSubmitted={onSosCreated}
        showToast={showToast}
      />
    </div>
  );
};

export const ChatPage: React.FC<{
  userProfile: UserProfile;
  mode: UserMode;
  activeBookingId: string | null;
  onSelectBooking: (id: string | null) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onStartCall?: (booking: Booking, callType: CallType) => void;
  onOpenEmergencyContact?: () => void;
  onSosCreated?: (alert: SosAlert) => void;
  onModalVisibilityChange?: (kind: FloatingSosOverlayKind) => void;
}> = ({
  userProfile,
  mode,
  activeBookingId,
  onSelectBooking,
  showToast,
  onStartCall,
  onOpenEmergencyContact,
  onSosCreated,
  onModalVisibilityChange,
}) => {
  const [rooms, setRooms] = useState<Booking[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [emergencyOpen, setEmergencyOpen] = useState(false);

  useEffect(() => {
    onModalVisibilityChange?.(emergencyOpen ? 'other_modal' : 'none');
  }, [emergencyOpen, onModalVisibilityChange]);

  useEffect(() => {
    const field = mode === 'partner' ? 'partnerId' : 'customerId';
    const q = query(
      collection(db, 'bookings'),
      where(field, '==', userProfile.uid),
      limit(20)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }))
        .filter((b) => b.status === 'confirmed' || b.status === 'completed');
      setRooms(list);
    }, () => {
      setRooms([]);
    });
    return unsub;
  }, [userProfile.uid, mode]);

  useEffect(() => {
    if (!activeBookingId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'bookings', activeBookingId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const unsub = onSnapshot(q, (snap) => {
      setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) })));
    }, () => {
      setMessages([]);
    });
    return unsub;
  }, [activeBookingId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBookingId || !draft.trim()) return;
    const clean = sanitizeChatMessage(draft);
    if (clean.hadPhone) {
      showToast('Phone numbers are hidden for your safety.', 'info');
    }
    if (clean.hadBannedTerm) {
      showToast('Keep chat strictly platonic & on-platform.', 'error');
      return;
    }
    try {
      await addDoc(collection(db, 'bookings', activeBookingId, 'messages'), {
        bookingId: activeBookingId,
        senderId: userProfile.uid,
        senderName: userProfile.displayName,
        text: clean.text,
        flagged: clean.hadPhone,
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  if (!activeBookingId) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Chat</h1>
        {rooms.length === 0 ? (
          <EmptyState
            icon={<ChatCircleDots size={32} weight="duotone" />}
            title="Chat unlocks after confirmation"
            subtitle="Once Admin verifies payment and confirms your booking, your safe in-app chat appears here."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectBooking(r.id)}
                className="text-left liquid-glass liquid-rim rounded-[24px] p-4 flex items-center justify-between cursor-pointer glass-focus"
              >
                <div>
                  <p className="font-extrabold text-slate-900 dark:text-white">
                    {mode === 'partner' ? r.customerName : r.partnerName}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-white/70">
                    {r.date} · {r.meetingPlace}
                  </p>
                </div>
                <ChatCircleDots size={22} weight="duotone" className="text-pink-500" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const activeRoom = rooms.find((r) => r.id === activeBookingId) || null;
  const peerUid = activeRoom
    ? mode === 'partner'
      ? activeRoom.customerId
      : activeRoom.partnerId
    : '';
  const peerBlocked = Boolean(peerUid && isCallerBlocked(userProfile, peerUid));
  const canCall = Boolean(
    activeRoom &&
      !peerBlocked &&
      canUsersInitiateCall(activeRoom, userProfile.uid, { callerBlocked: userProfile.blockedCallers })
  );

  const handleToggleBlockCaller = async () => {
    if (!peerUid) return;
    try {
      await updateDoc(doc(db, 'users', userProfile.uid), {
        blockedCallers: peerBlocked ? arrayRemove(peerUid) : arrayUnion(peerUid),
        updatedAt: serverTimestamp(),
      });
      showToast(
        peerBlocked ? 'Calls unblocked for this user.' : 'Caller blocked. They can no longer ring you.',
        'info'
      );
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  return (
    <div className="flex flex-col gap-3 h-[calc(100vh-200px)] min-h-[420px]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <GlassButton variant="secondary" size="sm" onClick={() => onSelectBooking(null)}>
            All chats
          </GlassButton>
          {activeRoom && (
            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              {mode === 'partner' ? activeRoom.customerName : activeRoom.partnerName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canCall && activeRoom && onStartCall && (
            <>
              <GlassButton
                size="sm"
                variant="secondary"
                aria-label="Start voice call"
                onClick={() => onStartCall(activeRoom, 'audio')}
              >
                <PhoneCall size={16} weight="duotone" />
                <span className="hidden sm:inline">Voice</span>
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                aria-label="Start video call"
                onClick={() => onStartCall(activeRoom, 'video')}
              >
                <VideoCamera size={16} weight="duotone" />
                <span className="hidden sm:inline">Video</span>
              </GlassButton>
            </>
          )}
          {activeRoom && peerUid && (
            <GlassButton
              size="sm"
              variant={peerBlocked ? 'danger' : 'secondary'}
              aria-label={peerBlocked ? 'Unblock caller' : 'Block caller'}
              onClick={handleToggleBlockCaller}
            >
              <Prohibit size={15} weight="duotone" />
              <span className="hidden sm:inline">{peerBlocked ? 'Unblock calls' : 'Block calls'}</span>
            </GlassButton>
          )}
          {activeRoom && (
            <GlassButton
              size="sm"
              variant="danger"
              aria-label="Emergency Help"
              onClick={() => setEmergencyOpen(true)}
            >
              <Siren size={15} weight="duotone" />
              <span className="hidden sm:inline">SOS</span>
            </GlassButton>
          )}
          <span className="hidden md:inline text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
            Numbers masked
          </span>
        </div>
      </div>

      <GlassPanel className="flex-1 p-4 overflow-y-auto flex flex-col gap-2.5">
        {messages.length === 0 ? (
          <p className="text-xs text-center text-slate-600 dark:text-white/60 my-auto">
            Say hi and confirm the public meeting spot!
          </p>
        ) : (
          messages.map((m) => {
            if (m.isSystem) {
              return (
                <div key={m.id} className="flex justify-center my-1">
                  <span className="px-3 py-1 rounded-full bg-slate-900/8 dark:bg-white/10 border border-white/25 text-[11px] font-semibold text-slate-700 dark:text-white/80 text-center">
                    {m.text}
                  </span>
                </div>
              );
            }
            const mine = m.senderId === userProfile.uid;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] px-4 py-2.5 rounded-[20px] text-sm ${
                    mine
                      ? 'bg-gradient-to-r from-pink-500 to-violet-600 text-white'
                      : 'liquid-glass-strong text-slate-900 dark:text-white'
                  }`}
                >
                  <p>{m.text}</p>
                </div>
              </div>
            );
          })
        )}
      </GlassPanel>

      <form onSubmit={handleSend} data-sos-avoid="bottom-bar" className="sticky bottom-2 z-20 flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a message…"
          className="flex-1 h-12 rounded-full liquid-glass-strong px-4 text-sm text-slate-900 dark:text-white outline-none"
        />
        <GlassButton type="submit" variant="icon" aria-label="Send message">
          <PaperPlaneTilt size={20} weight="duotone" />
        </GlassButton>
      </form>

      <EmergencyHelpSheet
        open={emergencyOpen}
        booking={activeRoom}
        userProfile={userProfile}
        mode={mode}
        onClose={() => setEmergencyOpen(false)}
        onConfigureEmergencyContact={onOpenEmergencyContact}
        onAlertSubmitted={onSosCreated}
        showToast={showToast}
      />
    </div>
  );
};

export const LiveTrackingPage: React.FC<{
  booking: Booking | null;
  tripBookingId?: string;
  userProfile?: UserProfile;
  mode?: UserMode;
  showToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ booking, tripBookingId, userProfile, mode, showToast }) => {
  const targetId = tripBookingId || booking?.id || '';
  const [trip, setTrip] = useState<LiveTrip | null>(null);
  const [tripError, setTripError] = useState('');
  const [consented, setConsented] = useState(false);
  const [farWarning, setFarWarning] = useState(false);

  useEffect(() => {
    if (!targetId) return;
    setTripError('');
    const unsub = onSnapshot(
      doc(db, 'live_trips', targetId),
      (snap) => {
        if (snap.exists()) {
          setTrip(snap.data() as LiveTrip);
        } else if (tripBookingId) {
          setTripError('No active trip found for this link.');
        }
      },
      () => {
        setTripError('Sign in as the trip participant or Admin to view this live trip.');
      }
    );
    return unsub;
  }, [targetId, tripBookingId]);

  useEffect(() => {
    if (!consented || !booking || !userProfile) return;
    if (!navigator.geolocation) {
      showToast?.('Geolocation is not supported on this device.', 'error');
      setConsented(false);
      return;
    }
    let lastLat = 0;
    let lastLng = 0;
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (lastLat && haversineDistanceMeters(lastLat, lastLng, lat, lng) < 15) return;
        lastLat = lat;
        lastLng = lng;
        const distFromPlace = haversineDistanceMeters(
          lat,
          lng,
          booking.meetingLat || 13.0827,
          booking.meetingLng || 80.2707
        );
        setFarWarning(distFromPlace > 1500);
        const posField = mode === 'partner' ? 'partnerPos' : 'customerPos';
        await setDoc(
          doc(db, 'live_trips', booking.id),
          {
            bookingId: booking.id,
            customerId: booking.customerId,
            partnerId: booking.partnerId,
            meetingPlace: booking.meetingPlace,
            meetingLat: booking.meetingLat || 13.0827,
            meetingLng: booking.meetingLng || 80.2707,
            [posField]: { lat, lng, ts: Date.now() },
            active: true,
            expiresAt: Date.now() + 24 * 60 * 60 * 1000,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      },
      () => showToast?.('Location permission denied.', 'error'),
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [consented, booking, userProfile, mode, showToast]);

  const markers = [];
  if (trip) {
    markers.push({ lat: trip.meetingLat, lng: trip.meetingLng, label: trip.meetingPlace, color: '#f59e0b' });
    if (trip.customerPos) markers.push({ lat: trip.customerPos.lat, lng: trip.customerPos.lng, label: 'Customer', color: '#38bdf8' });
    if (trip.partnerPos) markers.push({ lat: trip.partnerPos.lat, lng: trip.partnerPos.lng, label: 'Partner', color: '#ec4899' });
  } else if (booking) {
    markers.push({ lat: booking.meetingLat || 13.0827, lng: booking.meetingLng || 80.2707, label: booking.meetingPlace, color: '#f59e0b' });
  }

  const shareUrl = `${window.location.origin}/?trip=${targetId}`;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        Live trip safety
      </h1>

      {tripError && (
        <div className="rounded-2xl bg-amber-500/20 border border-amber-400/50 p-3 text-xs font-bold text-amber-800 dark:text-amber-200">
          {tripError}
        </div>
      )}

      {farWarning && (
        <div className="rounded-2xl bg-amber-500/20 border border-amber-400/50 p-3 text-xs font-bold text-amber-700 dark:text-amber-200">
          Heads up: your current GPS looks far from the agreed public meeting place.
        </div>
      )}

      <LiveMap
        center={{
          lat: trip?.meetingLat || booking?.meetingLat || 13.0827,
          lng: trip?.meetingLng || booking?.meetingLng || 80.2707,
        }}
        markers={markers}
        heightClass="h-80"
      />

      {booking && userProfile && !tripBookingId && (
        <GlassPanel className="p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <GlassButton size="sm" onClick={() => setConsented((c) => !c)}>
              {consented ? 'Sharing live GPS (stop)' : 'Opt in to live tracking'}
            </GlassButton>
            <ShareBloom
              shareUrl={shareUrl}
              shareText={`Track my VeloPal outing at ${booking.meetingPlace}`}
              onCopied={() => showToast?.('Trip link copied!', 'success')}
            />
          </div>
          <div className="flex gap-2">
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={async () => {
                try {
                  await updateDoc(doc(db, 'bookings', booking.id), {
                    ...(mode === 'partner' ? { arrivedPartner: true } : { arrivedCustomer: true }),
                    updatedAt: serverTimestamp(),
                  });
                  showToast?.('Marked arrived!', 'success');
                } catch (err) {
                  showToast?.(sanitizeErrorMessage(err), 'error');
                }
              }}
            >
              I&apos;ve arrived
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={async () => {
                try {
                  await setDoc(doc(db, 'live_trips', booking.id), { active: false }, { merge: true });
                  setConsented(false);
                  showToast?.('Meet tracking stopped.', 'info');
                } catch (err) {
                  showToast?.(sanitizeErrorMessage(err), 'error');
                }
              }}
            >
              Meet finished
            </GlassButton>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-white/65">
            Coordinates overwrite in real time (no history) and auto-clear within 24 hours.
          </p>
        </GlassPanel>
      )}
    </div>
  );
};
