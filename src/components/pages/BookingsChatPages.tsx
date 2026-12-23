import React, { useEffect, useState } from 'react';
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
} from '@phosphor-icons/react';
import {
  collection,
  query,
  where,
  limit,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  setDoc,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import type { Booking, ChatMessage, LiveTrip, UserMode, UserProfile } from '../../types';
import {
  calculateRefundTier,
  formatINR,
  haversineDistanceMeters,
  sanitizeChatMessage,
  sanitizeErrorMessage,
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
import { ShareBloom } from '../glass/SpecialButtons';
import { LiveMap } from '../maps/LiveMap';

export const BookingsPage: React.FC<{
  userProfile: UserProfile;
  mode: UserMode;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOpenChat: (bookingId: string) => void;
  onOpenTracking: (booking: Booking) => void;
}> = ({ userProfile, mode, showToast, onOpenChat, onOpenTracking }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewBooking, setReviewBooking] = useState<Booking | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [reportBooking, setReportBooking] = useState<Booking | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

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

  const handlePartnerDecision = async (booking: Booking, decision: 'accepted' | 'declined') => {
    if (busyBookingId) return;
    setBusyBookingId(booking.id);
    try {
      await updateDoc(doc(db, 'bookings', booking.id), {
        partnerDecision: decision,
        status: decision === 'declined' ? 'partner_declined' : booking.status,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        userId: booking.customerId,
        title: decision === 'accepted' ? 'Partner accepted your outing' : 'Partner declined request',
        body: `${booking.partnerName} ${decision} your booking for ${booking.date}.`,
        type: 'booking',
        targetScreen: 'bookings',
        read: false,
        createdAt: serverTimestamp(),
      });
      showToast(decision === 'accepted' ? 'Request accepted!' : 'Request declined.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleRequestCancel = async (booking: Booking) => {
    if (busyBookingId) return;
    setBusyBookingId(booking.id);
    const startMs = new Date(`${booking.date}T${booking.startTime}:00`).getTime();
    const calc = calculateRefundTier(
      booking.amount,
      Number.isFinite(startMs) ? startMs : Date.now() + 86400000,
      Date.now(),
      mode === 'partner' ? 'partner' : 'customer'
    );
    try {
      await addDoc(collection(db, 'refunds'), {
        bookingId: booking.id,
        customerId: booking.customerId,
        customerName: booking.customerName,
        partnerId: booking.partnerId,
        amountPaid: booking.amount,
        refundAmount: calc.refundAmount,
        refundPercent: calc.refundPercent,
        reason: calc.reason,
        status: 'requested',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(`Cancel & refund requested (${calc.refundPercent}% eligible).`, 'info');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewBooking || modalBusy) return;
    setModalBusy(true);
    try {
      const toUid = mode === 'customer' ? reviewBooking.partnerId : reviewBooking.customerId;
      await addDoc(collection(db, 'reviews'), {
        bookingId: reviewBooking.id,
        fromUid: userProfile.uid,
        fromName: userProfile.displayName,
        toUid,
        role: mode === 'customer' ? 'customer_to_partner' : 'partner_to_customer',
        rating,
        comment: comment.trim().slice(0, 500),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'bookings', reviewBooking.id), {
        ...(mode === 'customer' ? { customerReviewed: true } : { partnerReviewed: true }),
        updatedAt: serverTimestamp(),
      });
      showToast('Review posted! Thanks for keeping VeloPal safe.', 'success');
      setReviewBooking(null);
      setComment('');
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

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        {mode === 'partner' ? 'Incoming bookings' : 'My bookings'}
      </h1>

      {bookings.length === 0 ? (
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
          {bookings.map((b) => (
            <GlassPanel key={b.id} className="p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    {mode === 'partner' ? b.customerName : b.partnerName}
                    {mode === 'customer' && b.partnerVerified && <VerifiedTick size={16} />}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-white/70 capitalize">
                    {b.activity} · {b.date} at {b.startTime} ({b.durationHours} hr)
                  </p>
                  <p className="text-xs text-slate-600 dark:text-white/70 flex items-center gap-1 mt-0.5">
                    <MapPin size={13} weight="duotone" />
                    {b.meetingPlace}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {formatINR(mode === 'partner' ? b.partnerEarning : b.amount)}
                  </p>
                  <StatusLabel
                    status={b.status === 'confirmed' ? 'Booking confirmed' : b.status.replace(/_/g, ' ')}
                    tone={toneForStatus(b.status)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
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

                {(b.status === 'confirmed' || b.status === 'completed') && (
                  <GlassButton size="sm" variant="secondary" onClick={() => onOpenChat(b.id)}>
                    <ChatCircleDots size={15} weight="duotone" /> Chat
                  </GlassButton>
                )}

                {b.status === 'confirmed' && (
                  <GlassButton size="sm" variant="secondary" onClick={() => onOpenTracking(b)}>
                    <NavigationArrow size={15} weight="duotone" /> Live track
                  </GlassButton>
                )}

                {b.status === 'completed' &&
                  ((mode === 'customer' && !b.customerReviewed) || (mode === 'partner' && !b.partnerReviewed)) && (
                    <GlassButton size="sm" onClick={() => setReviewBooking(b)}>
                      <Star size={15} weight="duotone" /> Rate meet
                    </GlassButton>
                  )}

                {['requested', 'payment_pending_verification', 'confirmed'].includes(b.status) && (
                  <GlassButton size="sm" variant="secondary" disabled={busyBookingId === b.id} onClick={() => handleRequestCancel(b)}>
                    Nah, cancel
                  </GlassButton>
                )}

                <GlassButton size="sm" variant="secondary" onClick={() => setReportBooking(b)}>
                  <Warning size={15} weight="duotone" /> Report
                </GlassButton>
              </div>
            </GlassPanel>
          ))}
        </div>
      )}

      <BottomSheet open={Boolean(reviewBooking)} onClose={() => setReviewBooking(null)} title="Rate this meet">
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-center gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer ${
                  n <= rating ? 'bg-amber-400 text-slate-950' : 'liquid-glass text-slate-500 dark:text-white/50'
                }`}
              >
                <Star size={22} weight={n <= rating ? 'fill' : 'regular'} />
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share how the outing went…"
            className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
          />
          <GlassButton fullWidth asyncState={modalBusy ? 'loading' : 'idle'} onClick={handleSubmitReview}>
            Save it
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
    </div>
  );
};

export const ChatPage: React.FC<{
  userProfile: UserProfile;
  mode: UserMode;
  activeBookingId: string | null;
  onSelectBooking: (id: string | null) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, mode, activeBookingId, onSelectBooking, showToast }) => {
  const [rooms, setRooms] = useState<Booking[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');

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

  return (
    <div className="flex flex-col gap-3 h-[calc(100vh-200px)] min-h-[420px]">
      <div className="flex items-center justify-between">
        <GlassButton variant="secondary" size="sm" onClick={() => onSelectBooking(null)}>
          All chats
        </GlassButton>
        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
          Numbers masked · Platonic only
        </span>
      </div>

      <GlassPanel className="flex-1 p-4 overflow-y-auto flex flex-col gap-2.5">
        {messages.length === 0 ? (
          <p className="text-xs text-center text-slate-600 dark:text-white/60 my-auto">
            Say hi and confirm the public meeting spot!
          </p>
        ) : (
          messages.map((m) => {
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

      <form onSubmit={handleSend} className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a message…"
          className="flex-1 h-12 rounded-full liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
        />
        <GlassButton type="submit" variant="icon" aria-label="Send message">
          <PaperPlaneTilt size={20} weight="duotone" />
        </GlassButton>
      </form>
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
                await updateDoc(doc(db, 'bookings', booking.id), {
                  ...(mode === 'partner' ? { arrivedPartner: true } : { arrivedCustomer: true }),
                  updatedAt: serverTimestamp(),
                });
                showToast?.('Marked arrived!', 'success');
              }}
            >
              I&apos;ve arrived
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={async () => {
                await setDoc(doc(db, 'live_trips', booking.id), { active: false }, { merge: true });
                setConsented(false);
                showToast?.('Meet tracking stopped.', 'info');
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
