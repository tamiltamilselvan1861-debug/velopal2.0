import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MapPin,
  Coffee,
  Footprints,
  FilmStrip,
  Ticket,
  Translate,
  Compass,
  ArrowUpRight,
  Star,
  BellRinging,
  SlidersHorizontal,
  UploadSimple,
  ShieldCheck,
  CalendarBlank,
  Clock,
  CaretDown,
  PaperPlaneTilt,
  Sparkle,
  CheckCircle,
  XCircle,
  SpinnerGap,
} from '@phosphor-icons/react';
import {
  collection,
  query,
  where,
  limit,
  onSnapshot,
  setDoc,
  doc,
  addDoc,
  getDocs,
  serverTimestamp,
  runTransaction,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { uploadImageWithFallback } from '../../lib/storageFallback';
import { buildValidatedUpiLink, generateUpiQrDataUrl } from '../../lib/upi';
import {
  ACTIVITIES,
  BOOKING_RATE_LIMIT_PER_HOUR,
  PAYMENT_SUBMISSIONS_LIMIT,
  type ActivityId,
} from '../../constants/config';
import { ALL_TN_DISTRICT_NAMES, getCitiesForDistrict, getDistrictCoords } from '../../constants/tamilNadu';
import type { AppSettings, Booking, PartnerListing, UserProfile } from '../../types';
import {
  buildDeterministicBookingId,
  checkTimeOverlap,
  computeBookingBreakdown,
  formatINR,
  isAccountOldEnough,
  isValidUtr,
  sanitizeErrorMessage,
} from '../../utils/logic';
import {
  BottomSheet,
  EmptyState,
  GlassPanel,
  GlassSkeleton,
  TickerStrip,
  VerifiedTick,
} from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import {
  LiquidCopy,
  LiveSearchPill,
  SlideToConfirm,
  StepperButton,
} from '../glass/SpecialButtons';
import { GlassDropdown, GlassFilterPills, useReducedEffects } from '../glass/AdminPrimitives';

const ACTIVITY_ICONS: Record<ActivityId, React.ReactNode> = {
  coffee: <Coffee size={18} weight="duotone" />,
  walks: <Footprints size={18} weight="duotone" />,
  movies: <FilmStrip size={18} weight="duotone" />,
  events: <Ticket size={18} weight="duotone" />,
  language: <Translate size={18} weight="duotone" />,
  travel: <Compass size={18} weight="duotone" />,
};

interface DiscoveryProps {
  userProfile: UserProfile;
  settings: AppSettings;
  selectedDistrict: string;
  selectedCity: string;
  onChangeLocation: (district: string, city: string) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  reduceEffects: boolean;
  onGoToBookings: () => void;
}

export const useApprovedPartners = (district: string, city: string) => {
  const [partners, setPartners] = useState<PartnerListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const path = 'partners';
    const q = city
      ? query(
          collection(db, path),
          where('approved', '==', true),
          where('available', '==', true),
          where('district', '==', district),
          where('city', '==', city),
          limit(20)
        )
      : query(
          collection(db, path),
          where('approved', '==', true),
          where('available', '==', true),
          where('district', '==', district),
          limit(20)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PartnerListing[] = snap.docs.map((d) => ({
          uid: d.id,
          ...(d.data() as Omit<PartnerListing, 'uid'>),
        }));
        setPartners(list.filter((p) => p.hourlyRate > 0));
        setLoading(false);
      },
      (err) => {
        setError('Could not load pals right now.');
        setLoading(false);
        try {
          handleFirestoreError(err, OperationType.LIST, path);
        } catch {
          // surfaced via UI error state
        }
      }
    );
    return unsub;
  }, [district, city]);

  return { partners, loading, error };
};

export const PartnerCard: React.FC<{
  partner: PartnerListing;
  onSelect: (p: PartnerListing) => void;
  reduceEffects: boolean;
}> = ({ partner, onSelect, reduceEffects }) => {
  const photo = partner.thumbDataUrl || partner.photoUrl;
  return (
    <motion.button
      type="button"
      layoutId={`partner-card-${partner.uid}`}
      whileHover={reduceEffects ? undefined : { y: -4, rotateX: 2, rotateY: -2 }}
      whileTap={{ scale: 0.96 }}
      onClick={() => onSelect(partner)}
      className="group text-left w-full rounded-[32px] overflow-hidden relative aspect-[4/5] liquid-glass liquid-rim shadow-xl glass-focus cursor-pointer"
      style={{ transformStyle: 'preserve-3d' }}
    >
      {photo ? (
        <img
          src={photo}
          alt={partner.displayName}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-fuchsia-600 to-pink-500 flex items-center justify-center text-white/90 text-5xl font-extrabold">
          {partner.displayName.slice(0, 1).toUpperCase()}
        </div>
      )}

      {/* Measured contrast scrim */}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />

      {/* Top row price & rating */}
      <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
        <span className="px-3 py-1.5 rounded-full bg-slate-950/55 backdrop-blur-md border border-white/25 text-white text-xs font-extrabold tabular-nums">
          {formatINR(partner.hourlyRate)}/hr
        </span>
        <span className="px-2.5 py-1.5 rounded-full bg-slate-950/55 backdrop-blur-md border border-white/25 text-amber-300 text-xs font-bold flex items-center gap-1 tabular-nums">
          <Star size={13} weight="fill" />
          {partner.ratingCount > 0 ? partner.ratingAvg.toFixed(1) : 'New'}
        </span>
      </div>

      {/* Bottom floating clear-glass info panel */}
      <div className="absolute inset-x-3 bottom-3 rounded-[24px] bg-white/14 backdrop-blur-md border border-white/30 p-3.5 text-white flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold flex items-center gap-1.5 truncate">
            <span className="truncate">{partner.displayName}</span>
            <VerifiedTick size={17} />
          </h3>
          <p className="text-xs text-white/80 flex items-center gap-1 truncate mt-0.5">
            <MapPin size={12} weight="duotone" />
            {partner.city}, {partner.district}
          </p>
        </div>
        <span className="w-10 h-10 rounded-full bg-white text-slate-950 flex items-center justify-center shrink-0 shadow-md">
          <ArrowUpRight size={18} weight="bold" />
        </span>
      </div>
    </motion.button>
  );
};

export const PartnerProfileBookingSheet: React.FC<{
  partner: PartnerListing | null;
  onClose: () => void;
  userProfile: UserProfile;
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onGoToBookings: () => void;
}> = ({ partner, onClose, userProfile, settings, showToast, onGoToBookings }) => {
  const [step, setStep] = useState<'profile' | 'book' | 'pay'>('profile');
  const [activity, setActivity] = useState<ActivityId>('coffee');
  const [date, setDate] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [startTime, setStartTime] = useState('17:00');
  const [durationHours, setDurationHours] = useState(1);
  const [meetingPlace, setMeetingPlace] = useState('');
  const [notes, setNotes] = useState('');
  const [bookingState, setBookingState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [bookingError, setBookingError] = useState('');
  const [createdBooking, setCreatedBooking] = useState<Booking | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [upiError, setUpiError] = useState('');
  const [upiLink, setUpiLink] = useState('');
  const [utr, setUtr] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [payState, setPayState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const reducedMotion = useReducedEffects();
  const isOsReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  useEffect(() => {
    if (partner) {
      setStep('profile');
      setActivity(partner.activities?.[0] || 'coffee');
      setCreatedBooking(null);
      setQrDataUrl('');
      setUpiError('');
      setUpiLink('');
      setUtr('');
      setScreenshotFile(null);
      setBookingState('idle');
      setBookingError('');
      setPayState('idle');
    }
  }, [partner]);

  const breakdown = useMemo(() => {
    if (!partner) return null;
    return computeBookingBreakdown(partner.hourlyRate, durationHours);
  }, [partner, durationHours]);

  useEffect(() => {
    if (step !== 'pay' || !createdBooking) return;
    let active = true;
    generateUpiQrDataUrl({
      upiId: settings.upiId,
      payeeName: 'VeloPal',
      amount: createdBooking.amount,
      note: createdBooking.id,
    }).then((res) => {
      if (!active) return;
      if (res.ok && res.link) {
        setUpiError('');
        setUpiLink(res.link);
        setQrDataUrl(res.qrDataUrl || '');
      } else {
        setUpiLink('');
        setQrDataUrl('');
        setUpiError(res.error || 'Platform UPI ID is unavailable.');
      }
    });
    return () => {
      active = false;
    };
  }, [step, createdBooking, settings.upiId]);

  if (!partner || !breakdown) return null;

  const handleCreateBooking = async () => {
    if (!userProfile.district || !userProfile.city) {
      showToast('Complete your city in Profile before booking.', 'error');
      return;
    }
    const createdMs = userProfile.createdAt?.toMillis?.() || null;
    const ageCheck = isAccountOldEnough(createdMs);
    if (!ageCheck.ok) {
      showToast(`New accounts wait ${ageCheck.waitMinutes}m before booking.`, 'error');
      return;
    }
    if (meetingPlace.trim().length < 4) {
      showToast('Enter a safe public meeting place (cafe, mall, park…).', 'error');
      return;
    }
    if (userProfile.blocked) {
      showToast('Your account is currently restricted.', 'error');
      return;
    }

    setBookingError('');
    setBookingState('loading');
    try {
      // Rate limit check: <= 10 booking attempts in last hour
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const recentSnap = await getDocs(
        query(collection(db, 'bookings'), where('customerId', '==', userProfile.uid), limit(25))
      );
      const recentCount = recentSnap.docs.filter(
        (d) => (d.data().createdAt?.toMillis?.() || 0) >= oneHourAgo
      ).length;
      if (recentCount >= BOOKING_RATE_LIMIT_PER_HOUR) {
        showToast('Booking limit reached (10/hr). Wait a bit and try again.', 'error');
        setBookingState('idle');
        return;
      }

      // Check overlapping partner slots on same date
      const partnerDaySnap = await getDocs(
        query(
          collection(db, 'bookings'),
          where('partnerId', '==', partner.uid),
          limit(25)
        )
      );
      const conflict = partnerDaySnap.docs.some((d) => {
        const b = d.data() as Booking;
        return (
          b.date === date &&
          ['requested', 'payment_pending_verification', 'confirmed'].includes(b.status) &&
          checkTimeOverlap(b.startTime, b.durationHours, startTime, durationHours)
        );
      });
      if (conflict) {
        showToast('This slot overlaps another booking. Pick another time.', 'error');
        setBookingState('idle');
        return;
      }

      const bookingId = buildDeterministicBookingId(userProfile.uid, partner.uid, date, startTime);
      const coords = getDistrictCoords(partner.district);
      const newBooking: Booking = {
        id: bookingId,
        customerId: userProfile.uid,
        customerName: userProfile.displayName,
        customerPhoto: userProfile.photoURL || '',
        partnerId: partner.uid,
        partnerName: partner.displayName,
        partnerPhoto: partner.thumbDataUrl || '',
        partnerVerified: partner.approved,
        district: partner.district,
        city: partner.city,
        activity,
        date,
        startTime,
        durationHours: breakdown.durationHours,
        meetingPlace: meetingPlace.trim(),
        meetingLat: coords.lat,
        meetingLng: coords.lng,
        notes: notes.trim().slice(0, 200),
        hourlyRate: breakdown.hourlyRate,
        amount: breakdown.amount,
        platformFee: breakdown.platformFee,
        partnerEarning: breakdown.partnerEarning,
        status: 'requested',
        partnerDecision: 'pending',
        paymentAttempts: 0,
      };

      await runTransaction(db, async (tx) => {
        const ref = doc(db, 'bookings', bookingId);
        const existing = await tx.get(ref);
        if (existing.exists()) {
          throw new Error('You already sent a request for this exact time slot.');
        }
        tx.set(ref, {
          ...newBooking,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await addDoc(collection(db, 'notifications'), {
        userId: partner.uid,
        title: 'New booking request',
        body: `${userProfile.displayName} requested ${activity} on ${date} at ${startTime}.`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: bookingId,
        read: false,
        createdAt: serverTimestamp(),
      });

      setCreatedBooking(newBooking);
      setBookingState('success');
      showToast(`Request sent to ${partner.displayName}`, 'success');
      setTimeout(() => {
        setStep('pay');
        setBookingState('idle');
      }, 1050);
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      setBookingError(msg);
      setBookingState('error');
      showToast(msg, 'error');
      setTimeout(() => setBookingState('idle'), 2600);
    }
  };

  const handleOpenUpiApp = () => {
    if (!createdBooking) return;
    const built = buildValidatedUpiLink({
      upiId: settings.upiId,
      payeeName: 'VeloPal',
      amount: createdBooking.amount,
      note: createdBooking.id,
    });
    if (!built.ok || !built.link) {
      showToast(built.error || 'Platform UPI ID is not configured yet.', 'error');
      return;
    }
    showToast('Opening your UPI app…', 'info');
    window.location.href = built.link;
  };

  const handleSubmitPayment = async () => {
    if (!createdBooking) return;
    const cleanUtr = utr.trim();
    if (!cleanUtr && !screenshotFile) {
      showToast('Enter a 12-digit UTR or upload a payment screenshot.', 'error');
      return;
    }
    if (cleanUtr && !isValidUtr(cleanUtr)) {
      showToast('UTR must be exactly 12 digits.', 'error');
      return;
    }
    if ((createdBooking.paymentAttempts || 0) >= PAYMENT_SUBMISSIONS_LIMIT) {
      showToast('Max 5 payment submissions per booking reached.', 'error');
      return;
    }

    setPayState('loading');
    try {
      // Duplicate UTR check
      if (cleanUtr) {
        const dupSnap = await getDocs(
          query(collection(db, 'payments'), where('utrNumber', '==', cleanUtr), limit(3))
        );
        const dup = dupSnap.docs.some((d) => d.id !== createdBooking.id);
        if (dup) {
          showToast('This UTR has already been used for another booking.', 'error');
          setPayState('idle');
          return;
        }
      }

      let screenshotStorageType: 'storage' | 'firestore_inline' | 'none' = 'none';
      let screenshotUrl = '';
      if (screenshotFile) {
        try {
          const uploaded = await uploadImageWithFallback({
            storagePath: `payments/${createdBooking.id}/proof.jpg`,
            file: screenshotFile,
            maxDim: 1000,
            maxBytes: 200_000,
          });
          screenshotStorageType = uploaded.storageType === 'storage' ? 'storage' : 'firestore_inline';
          screenshotUrl = uploaded.url || '';
        } catch {
          // A failed screenshot must NOT block the UTR
          if (!cleanUtr) {
            throw new Error('Screenshot upload failed. Enter your 12-digit UTR instead.');
          }
          showToast('Screenshot failed, submitting UTR only.', 'info');
        }
      }

      await setDoc(doc(db, 'payments', createdBooking.id), {
        bookingId: createdBooking.id,
        customerId: userProfile.uid,
        customerName: userProfile.displayName,
        partnerId: createdBooking.partnerId,
        partnerName: createdBooking.partnerName,
        amount: createdBooking.amount,
        platformFee: createdBooking.platformFee,
        partnerEarning: createdBooking.partnerEarning,
        upiIdUsed: settings.upiId,
        utrNumber: cleanUtr,
        screenshotStorageType,
        screenshotUrl,
        status: 'pending_verification',
        submittedAt: serverTimestamp(),
      });

      await setDoc(
        doc(db, 'bookings', createdBooking.id),
        {
          status: 'payment_pending_verification',
          paymentAttempts: (createdBooking.paymentAttempts || 0) + 1,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setPayState('success');
      showToast('Payment submitted — awaiting Admin verification.', 'success');
      setTimeout(() => {
        onClose();
        onGoToBookings();
      }, 900);
    } catch (err) {
      setPayState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setPayState('idle'), 1600);
    }
  };

  return (
    <BottomSheet
      open={Boolean(partner)}
      onClose={onClose}
      title={step === 'profile' ? partner.displayName : step === 'book' ? 'Book outing' : 'UPI payment'}
    >
      {step === 'profile' && (
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-full overflow-hidden liquid-glass shrink-0">
              {partner.thumbDataUrl || partner.photoUrl ? (
                <img
                  src={partner.thumbDataUrl || partner.photoUrl}
                  alt={partner.displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center text-2xl font-extrabold text-white">
                  {partner.displayName.slice(0, 1)}
                </div>
              )}
            </div>
            <div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                {partner.displayName}
                <VerifiedTick size={19} />
              </h3>
              <p className="text-xs font-medium text-slate-600 dark:text-white/70">
                {partner.area ? `${partner.area}, ` : ''}{partner.city}, {partner.district}
              </p>
              <p className="text-sm font-extrabold text-pink-600 dark:text-pink-300 mt-1 tabular-nums">
                {formatINR(partner.hourlyRate)}/hr · Strictly platonic
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <GlassPanel className="p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                {partner.ratingCount > 0 ? partner.ratingAvg.toFixed(1) : 'New'}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-white/65">Rating</p>
            </GlassPanel>
            <GlassPanel className="p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                {partner.completedMeets || 0}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-white/65">Meets</p>
            </GlassPanel>
            <GlassPanel className="p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white">
                {partner.languages?.length || 1}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-white/65">Languages</p>
            </GlassPanel>
          </div>

          {partner.headline && (
            <p className="text-sm font-bold text-slate-900 dark:text-white">{partner.headline}</p>
          )}
          <p className="text-sm text-slate-700 dark:text-white/80 leading-relaxed">
            {partner.bio || 'Verified VeloPal companion available for public, platonic outings.'}
          </p>

          <div className="flex flex-wrap gap-2">
            {(partner.activities || []).map((a) => (
              <span key={a} className="px-3 py-1.5 rounded-full liquid-glass text-xs font-semibold text-slate-800 dark:text-white/90 capitalize">
                {a}
              </span>
            ))}
          </div>

          <GlassButton fullWidth gradient="white" onClick={() => setStep('book')}>
            Let&apos;s go · Book now
          </GlassButton>
        </div>
      )}

      {step === 'book' && (
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-white/80 mb-2">Pick an activity</p>
            <div className="flex flex-wrap gap-2">
              {ACTIVITIES.map((a) => (
                <GlassButton
                  key={a.id}
                  variant="chip"
                  selected={activity === a.id}
                  onClick={() => setActivity(a.id)}
                >
                  {ACTIVITY_ICONS[a.id]}
                  <span>{a.shortLabel}</span>
                </GlassButton>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
              <span className="flex items-center gap-1"><CalendarBlank size={14} weight="duotone" /> Date</span>
              <input
                type="date"
                value={date}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDate(e.target.value)}
                className="h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
              <span className="flex items-center gap-1"><Clock size={14} weight="duotone" /> Start time</span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white outline-none"
              />
            </label>
          </div>

          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-white/80 mb-2">Duration (30-min steps)</p>
            <StepperButton
              hours={durationHours}
              hourlyRate={partner.hourlyRate}
              onChange={setDurationHours}
            />
          </div>

          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            <span>Public meeting place (required)</span>
            <input
              type="text"
              value={meetingPlace}
              onChange={(e) => setMeetingPlace(e.target.value)}
              placeholder="e.g. Starbucks Anna Nagar Tower Park"
              className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/45 outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            <span>Notes (optional, strictly platonic)</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Practicing conversational Tamil over coffee"
              className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/45 outline-none"
            />
          </label>

          <GlassPanel className="p-4 text-xs flex flex-col gap-1.5">
            <div className="flex justify-between font-bold text-slate-900 dark:text-white">
              <span>{breakdown.summaryText}</span>
              <span className="tabular-nums">{formatINR(breakdown.amount)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-white/70">
              <span>Platform fee (15%)</span>
              <span className="tabular-nums">{formatINR(breakdown.platformFee)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-white/70">
              <span>Partner earning (85%)</span>
              <span className="tabular-nums">{formatINR(breakdown.partnerEarning)}</span>
            </div>
          </GlassPanel>

          <p className="text-[11px] text-slate-600 dark:text-white/70 flex items-center gap-1.5">
            <ShieldCheck size={15} weight="duotone" className="text-emerald-500 shrink-0" />
            Free cancel &gt;24h before · 50% inside 24h · Public places only.
          </p>

          {/* Inline failure shake + red cross message */}
          <AnimatePresence>
            {bookingState === 'error' && bookingError && (
              <motion.div
                initial={isOsReduced ? { opacity: 0 } : { opacity: 0, x: 0 }}
                animate={
                  isOsReduced || reducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, x: [0, -8, 8, -6, 6, -3, 0] }
                }
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
                className="rounded-2xl bg-rose-500/18 border border-rose-400/55 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-200"
              >
                <XCircle size={18} weight="fill" className="text-rose-500 shrink-0" />
                <span>{bookingError}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Paper-plane + sparkle trail + "Request sent" glass card overlay (only after real write succeeds) */}
          <AnimatePresence>
            {bookingState === 'success' && (
              <motion.div
                initial={isOsReduced ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="relative overflow-hidden rounded-[26px] liquid-glass-strong liquid-rim border border-emerald-300/50 p-5 flex flex-col items-center text-center gap-2.5 shadow-2xl"
              >
                {!reducedMotion && !isOsReduced && (
                  <div className="relative h-10 w-full flex items-center justify-center pointer-events-none">
                    {/* Small sparkle trail */}
                    {[0, 1, 2].map((i) => (
                      <motion.span
                        key={i}
                        aria-hidden="true"
                        initial={{ opacity: 0, x: -10 - i * 10, y: 8 + i * 5, scale: 0.5 }}
                        animate={{
                          opacity: [0, 0.95, 0],
                          x: 18 + i * 10,
                          y: -16 - i * 6,
                          scale: [0.6, 1.1, 0.3],
                        }}
                        transition={{ duration: 0.72, delay: i * 0.08, ease: 'easeOut' }}
                        className="absolute text-amber-300 dark:text-cyan-300"
                      >
                        <Sparkle size={14 - i * 2} weight="fill" />
                      </motion.span>
                    ))}
                    {/* Flying glass paper-plane */}
                    <motion.div
                      initial={{ opacity: 0, x: -24, y: 18, scale: 0.85, rotate: -10 }}
                      animate={{ opacity: [0, 1, 1, 0], x: [ -24, 6, 48 ], y: [ 18, -6, -34 ], scale: [0.85, 1.12, 0.8], rotate: [-10, 0, 14] }}
                      transition={{ duration: 0.88, ease: [0.22, 1, 0.36, 1] }}
                      className="w-11 h-11 rounded-full liquid-glass-strong border border-white/60 flex items-center justify-center text-pink-500 dark:text-cyan-300 shadow-lg"
                    >
                      <PaperPlaneTilt size={20} weight="duotone" />
                    </motion.div>
                  </div>
                )}

                <motion.div
                  initial={isOsReduced ? { opacity: 0 } : { opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.25, delay: reducedMotion || isOsReduced ? 0 : 0.14 }}
                  className="w-11 h-11 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-500"
                >
                  <CheckCircle size={26} weight="duotone" />
                </motion.div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Request sent to {partner.displayName}
                </p>
                <p className="text-[11px] font-medium text-slate-600 dark:text-white/75">
                  Opening UPI payment…
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          {bookingState !== 'success' && (
            <div className="flex gap-2 items-center justify-center">
              <GlassButton variant="secondary" disabled={bookingState === 'loading'} onClick={() => setStep('profile')}>
                Back
              </GlassButton>
              <div className="flex-1 flex justify-center">
                {bookingState === 'loading' ? (
                  <motion.button
                    type="button"
                    disabled
                    aria-label="Sending request"
                    initial={isOsReduced ? { opacity: 0.9 } : { scale: 1 }}
                    animate={{ scale: isOsReduced ? 1 : [0.92, 1] }}
                    transition={{ duration: 0.2 }}
                    className="w-[52px] h-[52px] rounded-full bg-gradient-to-r from-pink-500 via-fuchsia-500 to-violet-600 border border-white/55 text-white flex items-center justify-center shadow-[0_14px_36px_-10px_rgba(217,70,239,0.65)]"
                  >
                    <SpinnerGap size={22} weight="bold" className="animate-spin" />
                  </motion.button>
                ) : (
                  <GlassButton
                    fullWidth
                    asyncState={bookingState === 'error' ? 'error' : 'idle'}
                    errorLabel="Retry"
                    onClick={handleCreateBooking}
                  >
                    Let&apos;s go · {formatINR(breakdown.amount)}
                  </GlassButton>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {step === 'pay' && createdBooking && (
        <div className="flex flex-col gap-4">
          <GlassPanel className="p-4 text-center flex flex-col items-center gap-3">
            <p className="text-xs font-bold text-amber-600 dark:text-amber-300">
              Booking requested — pay via UPI so Admin can confirm it
            </p>
            <p className="text-3xl font-extrabold font-dot text-slate-900 dark:text-white">
              {formatINR(createdBooking.amount)}
            </p>
            {upiError ? (
              <p className="text-xs font-bold text-rose-600 dark:text-rose-300 bg-rose-500/15 border border-rose-400/40 rounded-2xl p-3">
                {upiError}
              </p>
            ) : (
              <>
                {qrDataUrl && (
                  <img src={qrDataUrl} alt="UPI payment QR code" className="w-44 h-44 rounded-2xl bg-white p-2 shadow-lg" />
                )}
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-white/90">{settings.upiId}</span>
                  <LiquidCopy value={settings.upiId} label="Copy" />
                </div>
              </>
            )}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-600 dark:text-white/65">ID: {createdBooking.id}</span>
              <LiquidCopy value={createdBooking.id} label="Copy ID" />
            </div>
          </GlassPanel>

          <SlideToConfirm
            label={`Slide to pay ${formatINR(createdBooking.amount)}`}
            disabled={!upiLink || Boolean(upiError)}
            onConfirm={handleOpenUpiApp}
          />

          <div className="flex flex-col gap-2.5 pt-2 border-t border-white/15">
            <p className="text-xs font-bold text-slate-700 dark:text-white/80">
              After paying, enter your 12-digit UTR and/or upload a screenshot:
            </p>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              value={utr}
              onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))}
              placeholder="12-digit UTR number"
              className="h-12 rounded-2xl liquid-glass px-4 text-sm tabular-nums text-slate-900 dark:text-white outline-none"
            />
            <label className="h-12 rounded-2xl liquid-glass px-4 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white cursor-pointer">
              <span className="flex items-center gap-2 truncate">
                <UploadSimple size={18} weight="duotone" />
                {screenshotFile ? screenshotFile.name : 'Upload screenshot (optional)'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setScreenshotFile(e.target.files?.[0] || null)}
              />
            </label>
            <GlassButton
              fullWidth
              asyncState={payState}
              successLabel="Submitted for verification"
              onClick={handleSubmitPayment}
            >
              Submit payment proof
            </GlassButton>
            <p className="text-[11px] text-center text-slate-600 dark:text-white/65">
              Never marked Paid or Confirmed until Admin verifies your UTR.
            </p>
          </div>
        </div>
      )}
    </BottomSheet>
  );
};

export const HomePage: React.FC<DiscoveryProps> = ({
  userProfile,
  settings,
  selectedDistrict,
  selectedCity,
  onChangeLocation,
  showToast,
  reduceEffects,
  onGoToBookings,
}) => {
  const [activityFilter, setActivityFilter] = useState<ActivityId>('coffee');
  const [citySheetOpen, setCitySheetOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<PartnerListing | null>(null);
  const { partners, loading, error } = useApprovedPartners(selectedDistrict, selectedCity);

  const filtered = useMemo(
    () => partners.filter((p) => (p.activities || []).includes(activityFilter)),
    [partners, activityFilter]
  );

  const firstName = (userProfile.displayName || 'friend').split(' ')[0];

  const handleNotifyMe = async () => {
    try {
      await addDoc(collection(db, 'notify_requests'), {
        userId: userProfile.uid,
        district: selectedDistrict,
        city: selectedCity || 'All',
        createdAt: serverTimestamp(),
      });
      showToast('Got it! We’ll ping you when someone goes live.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const locationLabel = selectedCity || selectedDistrict;
  const isOsReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  return (
    <div className="flex flex-col gap-5">
      {/* Greeting */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
          Hey {firstName}, who&apos;s your pal today?
        </h1>

        {/* Full-width location row under greeting (16px side padding provided by AppShell main container) */}
        <div className="mt-3 w-full flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate leading-tight">
              Pals near you
            </p>
            <p className="hidden sm:block text-[11px] font-bold tracking-wide text-pink-600 dark:text-pink-300 truncate mt-0.5">
              Tamil Nadu · 18+ strictly platonic
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCitySheetOpen(true)}
            aria-label={`Change city, currently ${locationLabel}`}
            className="shrink-0 h-11 min-h-[44px] px-4 rounded-full liquid-glass liquid-rim inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white glass-focus cursor-pointer active:scale-95 transition-transform overflow-hidden"
          >
            <MapPin size={16} weight="duotone" className="text-pink-500 shrink-0" />
            <span className="relative inline-flex items-center overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={locationLabel}
                  initial={isOsReduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={isOsReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                  className="whitespace-nowrap inline-block"
                >
                  {locationLabel}
                </motion.span>
              </AnimatePresence>
            </span>
            <CaretDown size={13} weight="bold" className="opacity-70 shrink-0" />
          </button>
        </div>
      </div>

      <TickerStrip />

      {/* Activity filter pills with smooth slide-down animation & sliding white selected pill */}
      <GlassFilterPills
        ariaLabel="Filter companions by activity"
        layoutId="home-activity-pill"
        value={activityFilter}
        onChange={setActivityFilter}
        options={ACTIVITIES.map((a) => ({
          id: a.id,
          label: a.shortLabel,
          icon: ACTIVITY_ICONS[a.id],
        }))}
      />

      {/* 3D Y-axis flip featured vibe card */}
      <div className="perspective-1200">
        <AnimatePresence mode="wait">
          <motion.div
            key={activityFilter}
            initial={reduceEffects ? { opacity: 0 } : { rotateY: -90, opacity: 0 }}
            animate={reduceEffects ? { opacity: 1 } : { rotateY: 0, opacity: 1 }}
            exit={reduceEffects ? { opacity: 0 } : { rotateY: 90, opacity: 0 }}
            transition={{ duration: 0.42, ease: 'easeOut' }}
          >
            {(() => {
              const meta = ACTIVITIES.find((x) => x.id === activityFilter)!;
              const featured = filtered[0];
              return (
                <GlassPanel strong glint className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className={`w-14 h-14 rounded-[22px] bg-gradient-to-br ${meta.accent} text-white flex items-center justify-center shadow-lg shrink-0`}>
                      {ACTIVITY_ICONS[meta.id]}
                    </div>
                    <div>
                      <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">{meta.label}</h2>
                      <p className="text-xs text-slate-600 dark:text-white/75">{meta.tagline} · Public places only</p>
                    </div>
                  </div>
                  {featured ? (
                    <GlassButton size="sm" onClick={() => setSelectedPartner(featured)}>
                      View {featured.displayName}
                    </GlassButton>
                  ) : (
                    <GlassButton size="sm" variant="secondary" onClick={handleNotifyMe}>
                      <BellRinging size={15} weight="duotone" />
                      Ping me when live
                    </GlassButton>
                  )}
                </GlassPanel>
              );
            })()}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Partners grid or honest empty state */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <GlassSkeleton className="h-80" />
          <GlassSkeleton className="h-80" />
          <GlassSkeleton className="h-80 hidden lg:block" />
        </div>
      ) : error ? (
        <EmptyState
          icon={<MapPin size={30} weight="duotone" />}
          title="Could not load pals"
          subtitle={error}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Compass size={32} weight="duotone" />}
          title="No pals here yet. Wait pannu!"
          subtitle={`No verified companions are live for ${ACTIVITIES.find((x) => x.id === activityFilter)?.label} in ${selectedCity || selectedDistrict} right now.`}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <GlassButton onClick={handleNotifyMe}>
                <BellRinging size={18} weight="duotone" />
                Ping me when someone&apos;s live
              </GlassButton>
              <GlassButton variant="secondary" onClick={() => setCitySheetOpen(true)}>
                Change city
              </GlassButton>
            </div>
          }
        />
      ) : (
        <motion.div
          key={`${selectedDistrict}-${selectedCity}-${activityFilter}`}
          initial="hidden"
          animate="show"
          variants={{
            hidden: {},
            show: {
              transition: {
                staggerChildren: reduceEffects || isOsReduced ? 0 : 0.055,
              },
            },
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filtered.map((p) => (
            <motion.div
              key={p.uid}
              variants={{
                hidden: isOsReduced ? { opacity: 0 } : { opacity: 0, y: reduceEffects ? 0 : 14, scale: reduceEffects ? 0.98 : 0.97 },
                show: {
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  transition: { duration: reduceEffects || isOsReduced ? 0.18 : 0.3, ease: [0.22, 1, 0.36, 1] },
                },
              }}
            >
              <PartnerCard
                partner={p}
                onSelect={setSelectedPartner}
                reduceEffects={reduceEffects}
              />
            </motion.div>
          ))}
        </motion.div>
      )}

      {/* City Picker BottomSheet */}
      <BottomSheet open={citySheetOpen} onClose={() => setCitySheetOpen(false)} title="Where to? (Tamil Nadu)">
        <div className="flex flex-col gap-4">
          <GlassDropdown
            label="District"
            value={selectedDistrict}
            onChange={(val) => onChangeLocation(val, '')}
            options={ALL_TN_DISTRICT_NAMES.map((d) => ({ value: d, label: d }))}
          />
          <div className="flex flex-wrap gap-2">
            <GlassButton
              variant="chip"
              selected={selectedCity === ''}
              onClick={() => {
                onChangeLocation(selectedDistrict, '');
                setCitySheetOpen(false);
              }}
            >
              All {selectedDistrict}
            </GlassButton>
            {getCitiesForDistrict(selectedDistrict).map((c) => (
              <GlassButton
                key={c}
                variant="chip"
                selected={selectedCity === c}
                onClick={() => {
                  onChangeLocation(selectedDistrict, c);
                  setCitySheetOpen(false);
                }}
              >
                {c}
              </GlassButton>
            ))}
          </div>
        </div>
      </BottomSheet>

      <PartnerProfileBookingSheet
        partner={selectedPartner}
        onClose={() => setSelectedPartner(null)}
        userProfile={userProfile}
        settings={settings}
        showToast={showToast}
        onGoToBookings={onGoToBookings}
      />
    </div>
  );
};

export const SearchPage: React.FC<DiscoveryProps> = ({
  userProfile,
  settings,
  selectedDistrict,
  selectedCity,
  onChangeLocation,
  showToast,
  reduceEffects,
  onGoToBookings,
}) => {
  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState(5000);
  const [selectedActivity, setSelectedActivity] = useState<ActivityId | 'all'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<PartnerListing | null>(null);
  const { partners, loading } = useApprovedPartners(selectedDistrict, selectedCity);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryText.trim().toLowerCase()), 220);
    return () => clearTimeout(t);
  }, [queryText]);

  const results = useMemo(() => {
    return partners.filter((p) => {
      if (p.hourlyRate > maxPrice) return false;
      if (selectedActivity !== 'all' && !(p.activities || []).includes(selectedActivity)) return false;
      if (!debouncedQuery) return true;
      const blob = `${p.displayName} ${p.city} ${p.district} ${p.area} ${p.headline} ${(p.languages || []).join(' ')}`.toLowerCase();
      return blob.includes(debouncedQuery);
    });
  }, [partners, maxPrice, selectedActivity, debouncedQuery]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <LiveSearchPill
          value={queryText}
          onChange={setQueryText}
          resultCount={results.length}
          cityLabel={selectedCity || selectedDistrict}
        />
        <GlassButton variant="icon" aria-label="Open filters" onClick={() => setFiltersOpen(true)}>
          <SlidersHorizontal size={20} weight="duotone" />
        </GlassButton>
      </div>

      <motion.div
        initial={reduceEffects ? { opacity: 0 } : { opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduceEffects ? { duration: 0.14 } : { type: 'spring', stiffness: 380, damping: 28 }}
      >
        <GlassFilterPills
          ariaLabel="Filter search results by vibe"
          layoutId="search-activity-pill"
          value={selectedActivity}
          onChange={setSelectedActivity}
          options={[
            { id: 'all', label: 'All vibes' },
            ...ACTIVITIES.map((a) => ({
              id: a.id,
              label: a.shortLabel,
              icon: ACTIVITY_ICONS[a.id],
            })),
          ]}
        />
      </motion.div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <GlassSkeleton className="h-72" />
          <GlassSkeleton className="h-72" />
        </div>
      ) : results.length === 0 ? (
        <EmptyState
          icon={<MapPin size={30} weight="duotone" />}
          title="No pals here yet. Wait pannu!"
          subtitle="Try clearing filters or picking another Tamil Nadu district."
          action={
            <GlassButton variant="secondary" onClick={() => setFiltersOpen(true)}>
              Change city &amp; filters
            </GlassButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {results.map((p) => (
            <PartnerCard
              key={p.uid}
              partner={p}
              onSelect={setSelectedPartner}
              reduceEffects={reduceEffects}
            />
          ))}
        </div>
      )}

      <BottomSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters & City">
        <div className="flex flex-col gap-4">
          <GlassDropdown
            label="District"
            value={selectedDistrict}
            onChange={(val) => onChangeLocation(val, '')}
            options={ALL_TN_DISTRICT_NAMES.map((d) => ({ value: d, label: d }))}
          />
          <GlassDropdown
            label="City"
            value={selectedCity}
            onChange={(val) => onChangeLocation(selectedDistrict, val)}
            options={[
              { value: '', label: `All cities in ${selectedDistrict}` },
              ...getCitiesForDistrict(selectedDistrict).map((c) => ({ value: c, label: c })),
            ]}
          />
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Max hourly rate: {formatINR(maxPrice)}
            <input
              type="range"
              min={200}
              max={5000}
              step={100}
              value={maxPrice}
              onChange={(e) => setMaxPrice(Number(e.target.value))}
            />
          </label>
          <GlassButton fullWidth onClick={() => setFiltersOpen(false)}>
            Find a pal
          </GlassButton>
        </div>
      </BottomSheet>

      <PartnerProfileBookingSheet
        partner={selectedPartner}
        onClose={() => setSelectedPartner(null)}
        userProfile={userProfile}
        settings={settings}
        showToast={showToast}
        onGoToBookings={onGoToBookings}
      />
    </div>
  );
};
