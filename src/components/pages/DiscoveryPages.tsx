import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  updateDoc,
  doc,
  addDoc,
  getDoc,
  getDocs,
  serverTimestamp,
  runTransaction,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { emitAdminEvent } from '../../lib/profileActivity';
import { emitBookingSystemMessage } from '../../lib/autoMessages';
import {
  PROOF_ACCEPT_ATTR,
  uploadProofFileWithFallback,
  validateProofFile,
} from '../../lib/storageFallback';
import {
  clearPendingUpiSession,
  generateUpiQrDataUrl,
} from '../../lib/upi';
import {
  ACTIVITIES,
  BOOKING_RATE_LIMIT_PER_HOUR,
  PAYMENT_SUBMISSIONS_LIMIT,
  type ActivityId,
} from '../../constants/config';
import { ALL_TN_DISTRICT_NAMES, getCitiesForDistrict, getDistrictCoords } from '../../constants/tamilNadu';
import type { AppSettings, Booking, PartnerListing, Review, UserProfile } from '../../types';
import {
  buildDeterministicBookingId,
  buildBookingQrToken,
  buildPartnerSlotLockId,
  computeAvailableTimeSlots,
  computeBookingBreakdown,
  computePartnerMatchScore,
  computeReviewStats,
  expandSlotBuckets,
  formatINR,
  formatSlotLabel,
  getLocalDateString,
  getPartnerBookingPresentation,
  hasSlotOverlap,
  isAccountOldEnough,
  isTerminalBookingStatus,
  isValidUtr,
  sanitizeActivityBadges,
  sanitizeErrorMessage,
  validateBookingRequest,
  validateMerchantUpiId,
  type BusySlotLike,
  type FloatingSosOverlayKind,
  type PartnerMatchResult,
} from '../../utils/logic';
import {
  BottomSheet,
  EmptyState,
  FullScreenPage,
  GlassPanel,
  GlassSkeleton,
  TickerStrip,
  VerifiedTick,
} from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import {
  LiquidCopy,
  LiveSearchPill,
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
  onModalVisibilityChange?: (kind: FloatingSosOverlayKind) => void;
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

export const useSmartMatchedPartners = (
  userProfile: UserProfile,
  district: string,
  city: string,
  activeCategory: ActivityId | 'all',
  maxBudget = 5000
) => {
  const [rawPartners, setRawPartners] = useState<PartnerListing[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const q = query(
      collection(db, 'partners'),
      where('approved', '==', true),
      where('available', '==', true),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PartnerListing[] = snap.docs.map((d) => ({
          uid: d.id,
          ...(d.data() as Omit<PartnerListing, 'uid'>),
        }));
        setRawPartners(list.filter((p) => p.hourlyRate > 0));
        setLoading(false);
      },
      () => {
        setRawPartners([]);
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  const matched = useMemo(() => {
    return rawPartners
      .map((partner) => ({
        partner,
        match: computePartnerMatchScore(userProfile, partner, {
          selectedDistrict: district,
          selectedCity: city,
          activeCategory,
          maxBudget,
        }),
      }))
      .filter((entry) => entry.match.eligible && entry.match.score > 0)
      .sort((a, b) => {
        if (b.match.score !== a.match.score) return b.match.score - a.match.score;
        if (b.partner.ratingAvg !== a.partner.ratingAvg) return b.partner.ratingAvg - a.partner.ratingAvg;
        return (b.partner.completedMeets || 0) - (a.partner.completedMeets || 0);
      });
  }, [rawPartners, userProfile, district, city, activeCategory, maxBudget]);

  return { matched, loading };
};

export const PartnerCard: React.FC<{
  partner: PartnerListing;
  onSelect: (p: PartnerListing) => void;
  reduceEffects: boolean;
  matchInfo?: PartnerMatchResult;
}> = ({ partner, onSelect, reduceEffects, matchInfo }) => {
  const photo = partner.thumbDataUrl || partner.photoUrl;
  const badges = useMemo(() => {
    const adminBadges = sanitizeActivityBadges(partner.verifiedBadges);
    if (adminBadges.length > 0) return adminBadges;
    return partner.approved ? sanitizeActivityBadges(partner.activityBadges) : [];
  }, [partner.verifiedBadges, partner.activityBadges, partner.approved]);

  return (
    <motion.button
      type="button"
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

      {/* Top row price, optional match & rating */}
      <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-1.5">
        <span className="px-3 py-1.5 rounded-full bg-slate-950/55 backdrop-blur-md border border-white/25 text-white text-xs font-extrabold tabular-nums">
          {formatINR(partner.hourlyRate)}/hr
        </span>
        <div className="flex items-center gap-1.5">
          {matchInfo && matchInfo.eligible && matchInfo.score >= 45 && (
            <span className="px-2.5 py-1.5 rounded-full bg-emerald-500/75 backdrop-blur-md border border-emerald-200/50 text-white text-[11px] font-extrabold tabular-nums flex items-center gap-1">
              <Sparkle size={11} weight="fill" />
              {matchInfo.score}%
            </span>
          )}
          <span className="px-2.5 py-1.5 rounded-full bg-slate-950/55 backdrop-blur-md border border-white/25 text-amber-300 text-xs font-bold flex items-center gap-1 tabular-nums">
            <Star size={13} weight="fill" />
            {partner.ratingCount > 0 ? partner.ratingAvg.toFixed(1) : 'New'}
          </span>
        </div>
      </div>

      {/* Bottom floating clear-glass info panel */}
      <div className="absolute inset-x-3 bottom-3 rounded-[24px] bg-white/14 backdrop-blur-md border border-white/30 p-3.5 text-white flex flex-col gap-2">
        <div className="flex items-end justify-between gap-2">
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

        {badges.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {badges.slice(0, 2).map((badge) => (
              <span
                key={badge}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-300/45 text-[10px] font-extrabold text-cyan-100 truncate max-w-[140px]"
              >
                <ShieldCheck size={11} weight="fill" className="text-cyan-300 shrink-0" />
                <span className="truncate">{badge}</span>
              </span>
            ))}
            {badges.length > 2 && (
              <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] font-extrabold text-white/90">
                +{badges.length - 2}
              </span>
            )}
          </div>
        )}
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
  onStepOverlayKindChange?: (kind: FloatingSosOverlayKind) => void;
}> = ({ partner, onClose, userProfile, settings, showToast, onGoToBookings, onStepOverlayKindChange }) => {
  const [step, setStep] = useState<'profile' | 'book' | 'confirm' | 'pay'>('profile');
  const [activity, setActivity] = useState<ActivityId>('coffee');
  const [date, setDate] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return getLocalDateString(d);
  });
  const [startTime, setStartTime] = useState('17:00');
  const [durationHours, setDurationHours] = useState(1);
  const [meetingPlace, setMeetingPlace] = useState('');
  const [notes, setNotes] = useState('');
  const [busySlots, setBusySlots] = useState<BusySlotLike[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [bookingState, setBookingState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [bookingError, setBookingError] = useState('');
  const [createdBooking, setCreatedBooking] = useState<Booking | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [upiError, setUpiError] = useState('');
  const [upiAdvisory, setUpiAdvisory] = useState('');
  const [utr, setUtr] = useState('');
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [payState, setPayState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [proofSubmitted, setProofSubmitted] = useState(false);
  const [partnerReviews, setPartnerReviews] = useState<Review[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const utrInputRef = useRef<HTMLInputElement | null>(null);
  const sheetBodyRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedEffects();
  const isOsReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  useEffect(() => {
    if (!onStepOverlayKindChange) return;
    if (!partner) {
      onStepOverlayKindChange('none');
      return;
    }
    if (step === 'profile') onStepOverlayKindChange('partner_profile');
    else if (step === 'book') onStepOverlayKindChange('booking_form');
    else if (step === 'confirm') onStepOverlayKindChange('confirmation');
    else onStepOverlayKindChange('payment');
  }, [partner, step, onStepOverlayKindChange]);

  useEffect(() => {
    if (sheetBodyRef.current) {
      sheetBodyRef.current.scrollTop = 0;
    }
  }, [step, partner?.uid]);

  useEffect(() => {
    if (partner) {
      setStep('profile');
      setActivity(partner.activities?.[0] || 'coffee');
      setCreatedBooking(null);
      setQrDataUrl('');
      setUpiError('');
      setUpiAdvisory('');
      setUtr('');
      setScreenshotFile(null);
      setBookingState('idle');
      setBookingError('');
      setPayState('idle');
      setProofSubmitted(false);
      setBusySlots([]);
    }
  }, [partner]);

  useEffect(() => {
    if (!partner) {
      setPartnerReviews([]);
      return;
    }
    setReviewsLoading(true);
    const q = query(collection(db, 'reviews'), where('toUid', '==', partner.uid), limit(25));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Review, 'id'>) }))
          .filter((r) => !r.role || r.role === 'customer_to_partner');
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setPartnerReviews(list);
        setReviewsLoading(false);
      },
      () => {
        setPartnerReviews([]);
        setReviewsLoading(false);
      }
    );
    return unsub;
  }, [partner]);

  // Real-time partner busy-slot subscription so availability updates immediately on create/cancel/reject
  useEffect(() => {
    if (!partner || step !== 'book' || !date) return;
    setSlotsLoading(true);
    const q = query(
      collection(db, 'partner_busy_slots'),
      where('partnerId', '==', partner.uid),
      where('date', '==', date),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const active = snap.docs
          .map((d) => d.data() as BusySlotLike)
          .filter((slot) => slot.active === true);
        setBusySlots(active);
        setSlotsLoading(false);
      },
      () => {
        setBusySlots([]);
        setSlotsLoading(false);
      }
    );
    return unsub;
  }, [partner, step, date]);

  const breakdown = useMemo(() => {
    if (!partner) return null;
    return computeBookingBreakdown(partner.hourlyRate, durationHours, {
      commissionPercent: settings.commissionPercent,
      fixedPlatformFee: settings.fixedPlatformFee,
      platformFeeEnabled: settings.platformFeeEnabled,
    });
  }, [partner, durationHours, settings.commissionPercent, settings.fixedPlatformFee, settings.platformFeeEnabled]);

  const availableSlots = useMemo(() => {
    if (!date) return [];
    return computeAvailableTimeSlots({
      busySlots,
      durationHours: breakdown?.durationHours ?? durationHours,
      date,
    });
  }, [busySlots, breakdown?.durationHours, durationHours, date]);

  const selectedSlotIssue = useMemo(() => {
    if (!date || !startTime) return '';
    const dur = breakdown?.durationHours ?? durationHours;
    if (!expandSlotBuckets(startTime, dur)) {
      return 'Bookings must end by midnight. Choose an earlier start time or shorter duration.';
    }
    if (hasSlotOverlap(busySlots, startTime, dur)) {
      return 'This time slot overlaps another booking. Pick an available slot below.';
    }
    return '';
  }, [busySlots, startTime, durationHours, breakdown?.durationHours, date]);

  const nextOpenSlot = useMemo(
    () => availableSlots.find((s) => s.available && s.time !== startTime) || null,
    [availableSlots, startTime]
  );

  useEffect(() => {
    if (step !== 'pay' || !createdBooking) return;
    let active = true;
    generateUpiQrDataUrl({
      upiId: settings.upiId,
      payeeName: settings.payeeName || 'VeloPal',
      amount: createdBooking.amount,
      note: `VeloPal ${createdBooking.id}`,
      reference: createdBooking.id,
      merchantCode: settings.merchantCode,
      paymentProvider: settings.paymentProvider || 'manual_upi',
      receiverVpaStatus: settings.receiverVpaStatus,
      vpaLastError: settings.vpaLastError,
    }).then((res) => {
      if (!active) return;
      if (res.ok && res.link) {
        setUpiError('');
        setUpiAdvisory(res.advisory || '');
        setQrDataUrl(res.qrDataUrl || '');
      } else {
        setQrDataUrl('');
        setUpiAdvisory('');
        setUpiError(res.error || 'Receiver UPI VPA is unavailable.');
      }
    });
    return () => {
      active = false;
    };
  }, [
    step,
    createdBooking,
    settings.upiId,
    settings.payeeName,
    settings.merchantCode,
    settings.paymentProvider,
    settings.receiverVpaStatus,
    settings.vpaLastError,
  ]);

  if (!partner || !breakdown) return null;

  const handleCreateBooking = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userProfile.uid) {
      const msg = 'Please sign in again before booking an outing.';
      setBookingError(msg);
      showToast(msg, 'error');
      return;
    }
    if (partner.uid === userProfile.uid) {
      const msg = 'You cannot book your own listing.';
      setBookingError(msg);
      showToast(msg, 'error');
      return;
    }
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
      // Ensure a valid Firebase ID token is attached before writing
      const token = await activeUser.getIdToken();
      if (!token) {
        throw new Error('Your session expired. Please sign in again.');
      }

      // Re-fetch live partner doc so approval status and hourly rate match Firestore rules
      let livePartner: PartnerListing;
      try {
        const partnerSnap = await getDoc(doc(db, 'partners', partner.uid));
        if (!partnerSnap.exists()) {
          throw new Error('This partner is no longer available for booking.');
        }
        const data = partnerSnap.data() as PartnerListing;
        if (!data.approved || !data.available) {
          throw new Error('This partner is currently unavailable for booking.');
        }
        livePartner = { ...partner, ...data, uid: partnerSnap.id };
      } catch (partnerErr) {
        const code =
          typeof partnerErr === 'object' && partnerErr !== null && 'code' in partnerErr
            ? String((partnerErr as { code?: unknown }).code || '')
            : '';
        if (code === 'permission-denied') {
          throw new Error('This partner is no longer available for booking.');
        }
        throw partnerErr;
      }

      const feeCfg = {
        commissionPercent: settings.commissionPercent,
        fixedPlatformFee: settings.fixedPlatformFee,
        platformFeeEnabled: settings.platformFeeEnabled,
      };
      const liveBreakdown = computeBookingBreakdown(livePartner.hourlyRate, durationHours, feeCfg);
      const cleanPlace = meetingPlace.trim().slice(0, 200);
      const validation = validateBookingRequest({
        customerId: activeUser.uid,
        partnerId: livePartner.uid,
        meetingPlace: cleanPlace,
        durationHours: liveBreakdown.durationHours,
        hourlyRate: liveBreakdown.hourlyRate,
        amount: liveBreakdown.amount,
        platformFee: liveBreakdown.platformFee,
        partnerEarning: liveBreakdown.partnerEarning,
        date,
        startTime,
      }, feeCfg);
      if (!validation.ok) {
        setBookingError(validation.error);
        showToast(validation.error, 'error');
        setBookingState('idle');
        return;
      }

      // Rate limit check: <= 10 booking attempts in last hour (owner-only list query)
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const recentSnap = await getDocs(
        query(collection(db, 'bookings'), where('customerId', '==', activeUser.uid), limit(25))
      );
      const recentCount = recentSnap.docs.filter(
        (d) => (d.data().createdAt?.toMillis?.() || 0) >= oneHourAgo
      ).length;
      if (recentCount >= BOOKING_RATE_LIMIT_PER_HOUR) {
        showToast('Booking limit reached (10/hr). Wait a bit and try again.', 'error');
        setBookingState('idle');
        return;
      }

      // Validate 30-min bucket expansion before starting transaction
      const slotBuckets = expandSlotBuckets(startTime, liveBreakdown.durationHours);
      if (!slotBuckets || slotBuckets.length === 0) {
        const msg = 'Bookings must end by midnight. Choose an earlier start time or shorter duration.';
        setBookingError(msg);
        showToast(msg, 'error');
        setBookingState('idle');
        return;
      }

      // Fast pre-check against privacy-safe partner_busy_slots (transaction below guarantees atomicity)
      try {
        const busySnap = await getDocs(
          query(
            collection(db, 'partner_busy_slots'),
            where('partnerId', '==', livePartner.uid),
            where('date', '==', date),
            limit(40)
          )
        );
        const liveBusy = busySnap.docs
          .map((d) => d.data() as BusySlotLike)
          .filter((slot) => slot.active === true);
        if (hasSlotOverlap(liveBusy, startTime, liveBreakdown.durationHours)) {
          const msg = 'This time slot overlaps another booking. Pick an available slot.';
          setBookingError(msg);
          showToast(msg, 'error');
          setBookingState('error');
          return;
        }
      } catch {
        // Non-fatal: atomic slot locks inside runTransaction still guarantee zero double-bookings
      }

      const baseBookingId = buildDeterministicBookingId(activeUser.uid, livePartner.uid, date, startTime);
      const coords = getDistrictCoords(livePartner.district);
      let committedBooking: Booking | null = null;

      await runTransaction(db, async (tx) => {
        // 1. ALL reads must execute BEFORE any write in a Firestore transaction
        const baseRef = doc(db, 'bookings', baseBookingId);
        const baseSnap = await tx.get(baseRef);

        const lockEntries = slotBuckets.map((slotTime) => ({
          slotTime,
          ref: doc(db, 'partner_slot_locks', buildPartnerSlotLockId(livePartner.uid, date, slotTime)),
        }));
        const lockSnaps = await Promise.all(lockEntries.map((entry) => tx.get(entry.ref)));

        // 2. Reject if ANY 30-min bucket for this partner & date is actively locked
        const conflictingSnap = lockSnaps.find((snap) => snap.exists() && snap.data()?.active === true);
        if (conflictingSnap) {
          throw new Error('This time slot overlaps another booking. Pick an available slot.');
        }

        // 3. Never overwrite an existing booking; allow re-booking only if prior booking is terminal
        let finalBookingId = baseBookingId;
        if (baseSnap.exists()) {
          const priorStatus = String(baseSnap.data()?.status || '');
          if (!isTerminalBookingStatus(priorStatus)) {
            throw new Error('You already sent a request for this exact time slot.');
          }
          finalBookingId = `${baseBookingId}_r${Date.now().toString(36).slice(-4)}`;
        }

        const bookingDoc: Booking = {
          id: finalBookingId,
          customerId: activeUser.uid,
          customerName: (userProfile.displayName || 'VeloPal Member').trim().slice(0, 80),
          customerPhoto: userProfile.photoURL || '',
          partnerId: livePartner.uid,
          partnerName: livePartner.displayName,
          partnerPhoto: livePartner.thumbDataUrl || '',
          partnerVerified: livePartner.approved,
          district: livePartner.district,
          city: livePartner.city,
          activity,
          date,
          startTime,
          durationHours: liveBreakdown.durationHours,
          meetingPlace: cleanPlace,
          meetingLat: coords.lat,
          meetingLng: coords.lng,
          notes: notes.trim().slice(0, 200),
          hourlyRate: liveBreakdown.hourlyRate,
          amount: liveBreakdown.amount,
          platformFee: liveBreakdown.platformFee,
          partnerEarning: liveBreakdown.partnerEarning,
          fixedFee: liveBreakdown.fixedPlatformFee,
          commissionPercentApplied: liveBreakdown.commissionPercent,
          platformFeeEnabledApplied: liveBreakdown.platformFeeEnabled,
          status: 'requested',
          partnerDecision: 'pending',
          trackerStage: 'requested',
          qrToken: buildBookingQrToken(finalBookingId, activeUser.uid, livePartner.uid),
          paymentAttempts: 0,
        };

        // 4. Atomically commit booking, busy-slot index, and every 30-min slot lock
        tx.set(doc(db, 'bookings', finalBookingId), {
          ...bookingDoc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'partner_busy_slots', finalBookingId), {
          partnerId: livePartner.uid,
          date,
          startTime,
          durationHours: liveBreakdown.durationHours,
          bookingId: finalBookingId,
          active: true,
          updatedAt: serverTimestamp(),
        });
        lockEntries.forEach((entry) => {
          tx.set(entry.ref, {
            partnerId: livePartner.uid,
            date,
            slotTime: entry.slotTime,
            bookingId: finalBookingId,
            active: true,
            updatedAt: serverTimestamp(),
          });
        });

        committedBooking = bookingDoc;
      });

      if (!committedBooking) {
        throw new Error('Booking could not be confirmed. Please try again.');
      }
      const newBooking: Booking = committedBooking;
      const bookingId = newBooking.id;

      try {
        await addDoc(collection(db, 'notifications'), {
          userId: livePartner.uid,
          title: 'New booking request',
          body: `${newBooking.customerName} requested ${activity} on ${date} at ${startTime}.`.slice(0, 300),
          type: 'booking',
          targetScreen: 'bookings',
          targetId: bookingId,
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal
      }

      void emitBookingSystemMessage({
        bookingId,
        senderId: activeUser.uid,
        systemKey: 'booking_requested',
      });

      void emitAdminEvent({
        userId: activeUser.uid,
        displayName: newBooking.customerName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'booking_created',
        title: 'New booking request created.',
        summary: `${newBooking.customerName} requested ${activity} with ${livePartner.displayName} on ${date} at ${startTime}.`,
        changedFields: [bookingId, 'created'],
        district: livePartner.district,
        city: livePartner.city,
        dedupRef: bookingId,
      });

      setCreatedBooking(newBooking);
      setBookingState('success');
      showToast('Booking request created! Scan the UPI QR code and submit payment proof.', 'success');
      setTimeout(() => {
        setStep('confirm');
        setBookingState('idle');
      }, 950);
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      setBookingError(msg);
      setBookingState('error');
      showToast(msg, 'error');
      setTimeout(() => setBookingState('idle'), 2600);
    }
  };

  const handleSubmitPayment = async () => {
    if (!createdBooking) return;
    if (proofSubmitted || payState === 'loading') {
      showToast('Payment proof already submitted and currently PENDING Admin verification.', 'info');
      return;
    }
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userProfile.uid) {
      showToast('Please sign in again before submitting payment proof.', 'error');
      return;
    }
    const cleanUtr = utr.trim();
    if (!isValidUtr(cleanUtr)) {
      showToast('Enter a valid 12-digit UTR / transaction reference number.', 'error');
      utrInputRef.current?.focus();
      return;
    }
    if ((createdBooking.paymentAttempts || 0) >= PAYMENT_SUBMISSIONS_LIMIT) {
      showToast('Max 5 payment submissions per booking reached.', 'error');
      return;
    }

    setPayState('loading');
    try {
      const token = await activeUser.getIdToken();
      if (!token) {
        throw new Error('Your session expired. Please sign in again.');
      }

      // Duplicate submission guard: never overwrite a payment currently PENDING or already PAID
      const existingPaySnap = await getDoc(doc(db, 'payments', createdBooking.id));
      if (existingPaySnap.exists()) {
        const existingStatus = String(existingPaySnap.data()?.status || '');
        if (existingStatus === 'pending_verification' || existingStatus === 'approved') {
          setProofSubmitted(true);
          setPayState('success');
          showToast(
            existingStatus === 'approved'
              ? 'This booking payment is already verified and PAID.'
              : 'Payment proof already submitted and PENDING Admin verification.',
            'info'
          );
          return;
        }
      }

      // Duplicate UTR check using privacy-safe utr_index document get
      if (cleanUtr) {
        const utrSnap = await getDoc(doc(db, 'utr_index', cleanUtr));
        if (utrSnap.exists() && utrSnap.data()?.bookingId !== createdBooking.id) {
          showToast('This UTR has already been used for another booking.', 'error');
          setPayState('idle');
          return;
        }
      }

      let screenshotStorageType: 'storage' | 'firestore_inline' | 'none' = 'none';
      let screenshotUrl = '';
      let screenshotMimeType = '';
      if (screenshotFile) {
        try {
          const uploaded = await uploadProofFileWithFallback({
            storagePathBase: `payments/${createdBooking.id}/${activeUser.uid}/proof`,
            file: screenshotFile,
            maxDim: 1000,
            maxImageBytes: 200_000,
          });
          screenshotStorageType = uploaded.storageType === 'storage' ? 'storage' : 'firestore_inline';
          screenshotUrl = uploaded.url || '';
          screenshotMimeType = uploaded.mimeType || screenshotFile.type || 'image/jpeg';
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

      // Atomic creation/update only if no pending_verification/approved payment exists
      await setDoc(
        doc(db, 'payments', createdBooking.id),
        {
          bookingId: createdBooking.id,
          customerId: activeUser.uid,
          customerName: (userProfile.displayName || 'VeloPal Member').trim().slice(0, 80),
          partnerId: createdBooking.partnerId,
          partnerName: createdBooking.partnerName,
          amount: createdBooking.amount,
          platformFee: createdBooking.platformFee,
          partnerEarning: createdBooking.partnerEarning,
          upiIdUsed: validMerchantUpi,
          utrNumber: cleanUtr,
          screenshotStorageType,
          screenshotUrl,
          screenshotMimeType,
          status: 'pending_verification',
          submittedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await updateDoc(doc(db, 'bookings', createdBooking.id), {
        status: 'payment_pending_verification',
        paymentStatus: 'pending_verification',
        paymentAttempts: (createdBooking.paymentAttempts || 0) + 1,
        updatedAt: serverTimestamp(),
      });

      void emitBookingSystemMessage({
        bookingId: createdBooking.id,
        senderId: activeUser.uid,
        systemKey: 'payment_pending',
      });

      if (cleanUtr) {
        try {
          await setDoc(doc(db, 'utr_index', cleanUtr), {
            uid: activeUser.uid,
            bookingId: createdBooking.id,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal: payment proof is already saved for Admin review
        }
      }

      void emitAdminEvent({
        userId: activeUser.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'payment_submitted',
        title: 'New payment proof submitted.',
        summary: `${userProfile.displayName} submitted ₹${createdBooking.amount} proof for ${createdBooking.partnerName}${cleanUtr ? ` (UTR ${cleanUtr})` : ''}.`,
        changedFields: [createdBooking.id, 'paymentProof'],
        district: createdBooking.district,
        city: createdBooking.city,
        dedupRef: `${createdBooking.id}_pay`,
      });

      clearPendingUpiSession();
      setProofSubmitted(true);
      setPayState('success');
      showToast('Payment proof submitted (PENDING Admin verification).', 'success');
      setTimeout(() => {
        onClose();
        onGoToBookings();
      }, 950);
    } catch (err) {
      setPayState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setPayState('idle'), 1600);
    }
  };

  const presentation = getPartnerBookingPresentation(
    step,
    partner.displayName,
    step === 'profile'
      ? `${partner.area ? `${partner.area}, ` : ''}${partner.city}, ${partner.district} · ${formatINR(partner.hourlyRate)}/hr`
      : step === 'book'
      ? `${partner.city}, ${partner.district} · ${formatINR(partner.hourlyRate)}/hr`
      : step === 'pay' && createdBooking
      ? `${formatINR(createdBooking.amount)} · Manual UPI QR`
      : undefined
  );

  const handleHeaderBack = () => {
    if (step === 'book') {
      setStep('profile');
    } else if (step === 'pay') {
      setStep('confirm');
    } else if (step === 'confirm') {
      onClose();
      onGoToBookings();
    } else {
      onClose();
    }
  };

  const sheetFooter =
    step === 'profile' ? (
      <div data-sos-avoid="bottom-bar" className="w-full">
        <GlassButton fullWidth size="lg" gradient="white" onClick={() => setStep('book')}>
          Book now · {formatINR(partner.hourlyRate)}/hr
        </GlassButton>
      </div>
    ) : step === 'book' && bookingState !== 'success' ? (
      <div data-sos-avoid="bottom-bar" className="flex gap-2 items-center justify-center w-full">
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
              size="lg"
              disabled={Boolean(selectedSlotIssue)}
              asyncState={bookingState === 'error' ? 'error' : 'idle'}
              errorLabel="Retry"
              onClick={handleCreateBooking}
            >
              {selectedSlotIssue ? 'Pick an open slot' : `Confirm booking · ${formatINR(breakdown.amount)}`}
            </GlassButton>
          )}
        </div>
      </div>
    ) : step === 'confirm' && createdBooking ? (
      <div data-sos-avoid="bottom-bar" className="flex flex-col sm:flex-row gap-2 w-full">
        <GlassButton
          variant="secondary"
          fullWidth
          onClick={() => {
            onClose();
            onGoToBookings();
          }}
        >
          View My Bookings
        </GlassButton>
        <GlassButton fullWidth size="lg" onClick={() => setStep('pay')}>
          Submit Payment Proof · {formatINR(createdBooking.amount)}
        </GlassButton>
      </div>
    ) : step === 'pay' && createdBooking ? (
      <div data-sos-avoid="bottom-bar" className="flex flex-col gap-1.5 w-full">
        <GlassButton
          fullWidth
          size="lg"
          disabled={proofSubmitted}
          asyncState={proofSubmitted ? 'success' : payState}
          successLabel="PENDING Admin verification"
          onClick={handleSubmitPayment}
        >
          {proofSubmitted ? 'Status: PENDING Admin verification' : 'Submit payment proof'}
        </GlassButton>
        <p className="text-[11px] text-center text-slate-600 dark:text-white/65">
          Payment stays <strong>PENDING</strong> until Admin independently verifies your UTR &amp; marks it <strong>PAID</strong>.
        </p>
      </div>
    ) : null;

  return (
    <FullScreenPage
      open={Boolean(partner)}
      onClose={onClose}
      onBack={handleHeaderBack}
      backLabel={presentation.backLabel}
      closeLabel={presentation.closeLabel}
      title={presentation.title}
      subtitle={presentation.subtitle}
      bodyRef={sheetBodyRef}
      footer={sheetFooter}
      testId={`partner-fullscreen-${step}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          initial={reducedMotion || isOsReduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion || isOsReduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
          transition={{ duration: reducedMotion || isOsReduced ? 0.12 : 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
      {step === 'profile' && (() => {
        const liveStats = computeReviewStats(partnerReviews);
        const displayCount = liveStats.count > 0 ? liveStats.count : partner.ratingCount;
        const displayAvg = liveStats.count > 0 ? liveStats.avg : partner.ratingAvg;
        const realMatch = computePartnerMatchScore(userProfile, partner, {
          selectedDistrict: userProfile.district || partner.district,
          selectedCity: userProfile.city || partner.city,
        });
        const adminBadges = sanitizeActivityBadges(partner.verifiedBadges);
        const displayBadges =
          adminBadges.length > 0
            ? adminBadges
            : partner.approved
              ? sanitizeActivityBadges(partner.activityBadges)
              : [];
        const heroPhoto = partner.photoUrl || partner.thumbDataUrl;

        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start pb-2">
            {/* Left column: Hero Portrait, Key Metrics & Smart Match Score */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              <GlassPanel strong className="p-2.5 overflow-hidden">
                <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] lg:aspect-[4/4] rounded-[22px] overflow-hidden bg-gradient-to-br from-pink-500 via-fuchsia-500 to-violet-600">
                  {heroPhoto ? (
                    <img
                      src={heroPhoto}
                      alt={partner.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-5xl font-extrabold text-white">
                      {partner.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />
                  <div className="absolute inset-x-4 bottom-4 flex flex-col gap-1 text-white">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xl sm:text-2xl font-extrabold flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{partner.displayName}</span>
                        <VerifiedTick size={20} />
                      </h3>
                      <span className="shrink-0 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md border border-white/30 text-xs font-extrabold tabular-nums">
                        {formatINR(partner.hourlyRate)}/hr
                      </span>
                    </div>
                    <p className="text-xs font-medium text-white/85 flex items-center gap-1 truncate">
                      <MapPin size={14} weight="duotone" className="shrink-0 text-pink-300" />
                      <span>
                        {partner.area ? `${partner.area}, ` : ''}{partner.city}, {partner.district} · Strictly platonic
                      </span>
                    </p>
                  </div>
                </div>
              </GlassPanel>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <GlassPanel className="p-3">
                  <p className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white flex items-center justify-center gap-1">
                    <Star size={16} weight="fill" className="text-amber-400" />
                    {displayCount > 0 ? displayAvg.toFixed(1) : 'New'}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-white/65 tabular-nums">
                    {displayCount > 0 ? `${displayCount} ${displayCount === 1 ? 'review' : 'reviews'}` : 'Rating'}
                  </p>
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

              {realMatch.eligible && (
                <GlassPanel className="p-4 border border-emerald-400/35 bg-emerald-500/10 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                      <Sparkle size={13} weight="fill" /> Smart Match Score
                    </span>
                    <span className="text-sm font-extrabold tabular-nums text-emerald-700 dark:text-emerald-200">
                      {realMatch.score}% compatible
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-white/80">
                    {realMatch.reasons.length > 0
                      ? realMatch.reasons.join(' · ')
                      : `Available in ${partner.city}, ${partner.district}`}
                  </p>
                </GlassPanel>
              )}
            </div>

            {/* Right column: Bio, Activities, Verified Badges & Full Customer Reviews */}
            <div className="lg:col-span-7 flex flex-col gap-4">
              <GlassPanel strong className="p-4 sm:p-5 flex flex-col gap-3">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-white/65">
                  About {partner.displayName}
                </h4>
                {partner.headline && (
                  <p className="text-base font-extrabold text-slate-900 dark:text-white">{partner.headline}</p>
                )}
                <p className="text-sm text-slate-700 dark:text-white/85 leading-relaxed whitespace-pre-line">
                  {partner.bio || 'Verified VeloPal companion available for public, platonic outings.'}
                </p>

                {partner.languages && partner.languages.length > 0 && (
                  <p className="text-xs font-semibold text-slate-600 dark:text-white/70 pt-1">
                    Speaks: <span className="text-slate-900 dark:text-white font-bold">{partner.languages.join(', ')}</span>
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {(partner.activities || []).map((a) => (
                    <span key={a} className="px-3 py-1.5 rounded-full liquid-glass text-xs font-semibold text-slate-800 dark:text-white/90 capitalize">
                      {a}
                    </span>
                  ))}
                </div>
              </GlassPanel>

              {displayBadges.length > 0 && (
                <GlassPanel className="p-4 flex flex-col gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
                    <ShieldCheck size={13} weight="fill" /> Verified Activity Badges
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {displayBadges.map((badge) => (
                      <span
                        key={badge}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-cyan-500/18 to-indigo-500/18 border border-cyan-400/45 text-xs font-extrabold text-cyan-900 dark:text-cyan-100"
                      >
                        <Sparkle size={12} weight="fill" className="text-cyan-500 dark:text-cyan-300" />
                        {badge}
                      </span>
                    ))}
                  </div>
                </GlassPanel>
              )}

              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-white/75">
                    Customer reviews
                  </h4>
                  {liveStats.count > 0 && (
                    <span className="text-xs font-bold text-amber-500 tabular-nums">
                      {liveStats.avg.toFixed(1)} ★ ({liveStats.count})
                    </span>
                  )}
                </div>

                {reviewsLoading ? (
                  <p className="text-xs text-slate-600 dark:text-white/65">Loading reviews…</p>
                ) : partnerReviews.length === 0 ? (
                  <GlassPanel className="p-4 text-xs text-slate-600 dark:text-white/70">
                    No reviews yet — be the first to rate {partner.displayName} after a completed outing.
                  </GlassPanel>
                ) : (
                  <>
                    <GlassPanel className="p-4 flex flex-col gap-1.5">
                      {([5, 4, 3, 2, 1] as const).map((star) => {
                        const cnt = liveStats.breakdown[star] || 0;
                        const pct = liveStats.count > 0 ? Math.round((cnt / liveStats.count) * 100) : 0;
                        return (
                          <div key={star} className="flex items-center gap-2 text-[11px] tabular-nums">
                            <span className="w-6 font-bold text-slate-700 dark:text-white/80">{star}★</span>
                            <div className="flex-1 h-1.5 rounded-full bg-slate-300/40 dark:bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-amber-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-6 text-right text-slate-600 dark:text-white/65">{cnt}</span>
                          </div>
                        );
                      })}
                    </GlassPanel>
                    <div className="flex flex-col gap-2.5">
                      {partnerReviews.slice(0, 6).map((rev) => (
                        <GlassPanel key={rev.id} className="p-4 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {rev.fromName || 'VeloPal Customer'}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-amber-400 shrink-0">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <Star key={n} size={12} weight={n <= rev.rating ? 'fill' : 'regular'} />
                              ))}
                            </span>
                          </div>
                          {rev.tags && rev.tags.length > 0 && (
                            <p className="text-[11px] font-semibold text-pink-600 dark:text-pink-300">
                              {rev.tags.join(' · ')}
                            </p>
                          )}
                          {rev.comment ? (
                            <p className="text-xs text-slate-700 dark:text-white/80 leading-relaxed">
                              {rev.comment}
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-500 dark:text-white/55">
                              Verified {rev.rating}-star rating
                            </p>
                          )}
                        </GlassPanel>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {step === 'book' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start pb-2">
          <div className="lg:col-span-7 flex flex-col gap-4">
            <GlassPanel className="p-3.5 flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-full overflow-hidden liquid-glass shrink-0">
                {partner.thumbDataUrl || partner.photoUrl ? (
                  <img
                    src={partner.thumbDataUrl || partner.photoUrl}
                    alt={partner.displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center text-base font-extrabold text-white">
                    {partner.displayName.slice(0, 1)}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1 truncate">
                  <span className="truncate">{partner.displayName}</span>
                  <VerifiedTick size={15} />
                </p>
                <p className="text-xs text-slate-600 dark:text-white/70 truncate">
                  {partner.city}, {partner.district} · {formatINR(partner.hourlyRate)}/hr
                </p>
              </div>
            </GlassPanel>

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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80 min-w-0">
                <span className="flex items-center gap-1"><CalendarBlank size={14} weight="duotone" /> Date</span>
                <input
                  type="date"
                  value={date}
                  min={getLocalDateString()}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setBookingError('');
                    if (bookingState === 'error') setBookingState('idle');
                  }}
                  className="w-full min-w-0 h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80 min-w-0">
                <span className="flex items-center gap-1"><Clock size={14} weight="duotone" /> Start time</span>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setBookingError('');
                    if (bookingState === 'error') setBookingState('idle');
                  }}
                  className="w-full min-w-0 h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white outline-none"
                />
              </label>
            </div>

            <div>
              <p className="text-xs font-bold text-slate-700 dark:text-white/80 mb-2">Duration (30-min steps)</p>
              <StepperButton
                hours={durationHours}
                hourlyRate={partner.hourlyRate}
                onChange={(next) => {
                  setDurationHours(next);
                  setBookingError('');
                  if (bookingState === 'error') setBookingState('idle');
                }}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-slate-700 dark:text-white/80">
                  Available time slots
                </p>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-white/60">
                  {slotsLoading
                    ? 'Checking…'
                    : `${availableSlots.filter((s) => s.available).length} open`}
                </span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {availableSlots
                  .filter((s) => s.reason !== 'past')
                  .map((slot) => {
                    const isSelected = startTime === slot.time;
                    return (
                      <button
                        key={slot.time}
                        type="button"
                        disabled={!slot.available}
                        onClick={() => {
                          setStartTime(slot.time);
                          setBookingError('');
                          if (bookingState === 'error') setBookingState('idle');
                        }}
                        className={`shrink-0 min-h-[36px] px-3 py-1.5 rounded-full text-[11px] font-bold border transition ${
                          !slot.available
                            ? 'bg-slate-200/50 dark:bg-white/5 border-slate-300/40 dark:border-white/10 text-slate-400 dark:text-white/30 line-through cursor-not-allowed'
                            : isSelected
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950 dark:border-white shadow-sm'
                            : 'liquid-glass border-white/40 dark:border-white/15 text-slate-800 dark:text-white hover:bg-white/40 dark:hover:bg-white/15'
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
              </div>
              {selectedSlotIssue && (
                <div className="mt-2 rounded-2xl bg-amber-500/15 border border-amber-400/50 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                  <span>{selectedSlotIssue}</span>
                  {nextOpenSlot && (
                    <button
                      type="button"
                      onClick={() => {
                        setStartTime(nextOpenSlot.time);
                        setBookingError('');
                        if (bookingState === 'error') setBookingState('idle');
                      }}
                      className="shrink-0 underline underline-offset-2 whitespace-nowrap"
                    >
                      Use {formatSlotLabel(nextOpenSlot.time)}
                    </button>
                  )}
                </div>
              )}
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
          </div>

          <div className="lg:col-span-5 flex flex-col gap-4">
            <GlassPanel strong className="p-4 sm:p-5 text-xs flex flex-col gap-2">
              <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-white/65">
                Payment summary
              </h4>
              <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                <span>{breakdown.summaryText}</span>
                <span className="tabular-nums">{formatINR(breakdown.amount)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-white/70">
                <span>{breakdown.feeSummaryLabel}</span>
                <span className="tabular-nums">{formatINR(breakdown.platformFee)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-white/70">
                <span>Partner earning (after fee)</span>
                <span className="tabular-nums">{formatINR(breakdown.partnerEarning)}</span>
              </div>
              <div className="flex justify-between pt-2 mt-1 border-t border-white/20 font-extrabold text-sm text-slate-900 dark:text-white">
                <span>Total payable</span>
                <span className="tabular-nums">{formatINR(breakdown.amount)}</span>
              </div>
            </GlassPanel>

            <GlassPanel className="p-4 text-[11px] text-slate-600 dark:text-white/75 flex items-start gap-2 leading-relaxed">
              <ShieldCheck size={16} weight="duotone" className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Free cancel &gt;24h before · 50% inside 24h · Meet strictly in verified public venues.</span>
            </GlassPanel>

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
                      <motion.div
                        initial={{ opacity: 0, x: -24, y: 18, scale: 0.85, rotate: -10 }}
                        animate={{ opacity: [0, 1, 1, 0], x: [-24, 6, 48], y: [18, -6, -34], scale: [0.85, 1.12, 0.8], rotate: [-10, 0, 14] }}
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
                    Opening booking confirmation…
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {step === 'confirm' && createdBooking && (
        <div className="max-w-xl mx-auto w-full flex flex-col gap-4 py-2">
          <GlassPanel strong className="p-6 border border-emerald-400/45 bg-emerald-500/12 flex flex-col items-center text-center gap-2.5">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-500">
              <CheckCircle size={32} weight="duotone" />
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Booking request created!
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-white/75 leading-relaxed">
              Complete UPI payment so Admin can verify the transaction and confirm your outing with {createdBooking.partnerName}.
            </p>
            <div className="w-full mt-1 rounded-2xl liquid-glass border border-white/30 dark:border-white/15 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-left">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-white/60">
                  Booking ID
                </p>
                <p className="text-xs font-extrabold text-slate-900 dark:text-white break-all tabular-nums leading-snug">
                  {createdBooking.id}
                </p>
              </div>
              <div className="shrink-0 self-start sm:self-center">
                <LiquidCopy value={createdBooking.id} label="Copy ID" />
              </div>
            </div>
          </GlassPanel>

          <GlassPanel strong className="p-5 text-xs sm:text-sm flex flex-col gap-2.5">
            <div className="flex justify-between items-start gap-3">
              <span className="text-slate-600 dark:text-white/70 shrink-0">Companion</span>
              <span className="font-extrabold text-slate-900 dark:text-white text-right break-words min-w-0">{createdBooking.partnerName}</span>
            </div>
            <div className="flex justify-between items-start gap-3">
              <span className="text-slate-600 dark:text-white/70 shrink-0">Activity</span>
              <span className="font-bold text-slate-900 dark:text-white capitalize text-right">{createdBooking.activity}</span>
            </div>
            <div className="flex justify-between items-start gap-3">
              <span className="text-slate-600 dark:text-white/70 shrink-0">Date &amp; time</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums text-right break-words min-w-0">
                {createdBooking.date} · {createdBooking.startTime} ({createdBooking.durationHours} hr)
              </span>
            </div>
            <div className="flex justify-between items-start gap-3">
              <span className="text-slate-600 dark:text-white/70 shrink-0">Meeting spot</span>
              <span className="font-bold text-slate-900 dark:text-white text-right break-words min-w-0 max-w-[65%]">
                {createdBooking.meetingPlace}
              </span>
            </div>
            <div className="flex justify-between gap-2 pt-2 border-t border-white/15 font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
              <span>Total payable</span>
              <span className="tabular-nums">{formatINR(createdBooking.amount)}</span>
            </div>
          </GlassPanel>
        </div>
      )}

      {step === 'pay' && createdBooking && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start pb-2">
          <div className="lg:col-span-5 flex flex-col gap-4">
            <GlassPanel strong className="p-5 text-center flex flex-col items-center gap-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-[11px] font-extrabold text-amber-800 dark:text-amber-200 uppercase tracking-wider">
                {proofSubmitted ? 'Status: PENDING Admin verification' : 'Awaiting UPI Payment'}
              </span>
              <p className="text-3xl font-extrabold font-dot text-slate-900 dark:text-white tabular-nums">
                {formatINR(createdBooking.amount)}
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-white/70 tabular-nums">
                {formatINR(createdBooking.hourlyRate)}/hr × {createdBooking.durationHours} hr (Fee {formatINR(createdBooking.platformFee)} · Partner {formatINR(createdBooking.partnerEarning)})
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
                  <div className="w-full flex items-center justify-center flex-wrap gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-white/90 break-all">{settings.upiId.trim()}</span>
                    <LiquidCopy value={settings.upiId.trim()} label="Copy UPI ID" />
                  </div>
                  {upiAdvisory && (
                    <p className="text-[11px] font-semibold text-slate-700 dark:text-white/80 bg-white/30 dark:bg-white/10 border border-white/30 rounded-2xl px-3 py-2">
                      {upiAdvisory}
                    </p>
                  )}
                </>
              )}
            </GlassPanel>
          </div>

          <div className="lg:col-span-7 flex flex-col gap-4">
            <GlassPanel strong className="p-4 border border-cyan-400/35 bg-cyan-500/10 text-left">
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                Please open your UPI app, scan the QR code and complete your payment. After successful payment, submit your payment proof for Admin verification.
              </p>
            </GlassPanel>

            <GlassPanel strong className="p-4 sm:p-5 flex flex-col gap-3">
              <p className="text-xs font-bold text-slate-700 dark:text-white/80">
                Enter your 12-digit UTR / transaction ID and upload your payment screenshot:
              </p>
              <input
                ref={utrInputRef}
                type="text"
                inputMode="numeric"
                maxLength={12}
                disabled={proofSubmitted}
                value={utr}
                onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="12-digit UTR / transaction reference (required)"
                className="h-12 rounded-2xl liquid-glass px-4 text-sm tabular-nums text-slate-900 dark:text-white outline-none disabled:opacity-60"
              />
              <label className={`h-12 rounded-2xl liquid-glass px-4 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white ${proofSubmitted ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                <span className="flex items-center gap-2 truncate">
                  <UploadSimple size={18} weight="duotone" />
                  {screenshotFile
                    ? `${screenshotFile.name} (${Math.max(1, Math.round(screenshotFile.size / 1024))} KB)`
                    : 'Upload payment screenshot (JPG, PNG or PDF)'}
                </span>
                <input
                  type="file"
                  accept={PROOF_ACCEPT_ATTR}
                  disabled={proofSubmitted}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (!f) { setScreenshotFile(null); return; }
                    const v = validateProofFile(f);
                    if (!v.ok) {
                      showToast(v.error || 'Only JPG, PNG, or PDF files are allowed.', 'error');
                      e.target.value = '';
                      return;
                    }
                    setScreenshotFile(f);
                    showToast('Payment screenshot attached.', 'info');
                  }}
                />
              </label>
            </GlassPanel>
          </div>
        </div>
      )}
        </motion.div>
      </AnimatePresence>
    </FullScreenPage>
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
  onModalVisibilityChange,
}) => {
  const [activityFilter, setActivityFilter] = useState<ActivityId>('coffee');
  const [citySheetOpen, setCitySheetOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<PartnerListing | null>(null);
  const [sheetOverlayKind, setSheetOverlayKind] = useState<FloatingSosOverlayKind>('none');
  const { partners, loading, error } = useApprovedPartners(selectedDistrict, selectedCity);
  const { matched: smartMatches } = useSmartMatchedPartners(
    userProfile,
    selectedDistrict,
    selectedCity,
    activityFilter
  );

  useEffect(() => {
    if (!onModalVisibilityChange) return;
    if (selectedPartner) {
      onModalVisibilityChange(sheetOverlayKind === 'none' ? 'partner_profile' : sheetOverlayKind);
    } else if (citySheetOpen) {
      onModalVisibilityChange('other_modal');
    } else {
      onModalVisibilityChange('none');
    }
  }, [selectedPartner, sheetOverlayKind, citySheetOpen, onModalVisibilityChange]);

  const matchByUid = useMemo(() => {
    const map = new Map<string, PartnerMatchResult>();
    smartMatches.forEach((m) => map.set(m.partner.uid, m.match));
    return map;
  }, [smartMatches]);

  const filtered = useMemo(
    () =>
      partners
        .filter((p) => (p.activities || []).includes(activityFilter))
        .sort((a, b) => (matchByUid.get(b.uid)?.score || 0) - (matchByUid.get(a.uid)?.score || 0)),
    [partners, activityFilter, matchByUid]
  );

  const topRecommended = useMemo(() => smartMatches.slice(0, 4), [smartMatches]);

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

      {/* Real-time Smart Partner Matching recommendations (never fake or random) */}
      {!loading && topRecommended.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkle size={16} weight="fill" className="text-emerald-500" />
              Smart Picks for You
            </h2>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-white/60">
              Matched by location, interests &amp; rating
            </span>
          </div>
          <motion.div
            key={`smart-${selectedDistrict}-${selectedCity}-${activityFilter}`}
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
            className="flex gap-3 overflow-x-auto pb-1 no-scrollbar"
          >
            {topRecommended.map(({ partner, match }) => (
              <motion.button
                key={partner.uid}
                type="button"
                variants={{
                  hidden: isOsReduced ? { opacity: 0 } : { opacity: 0, y: reduceEffects ? 0 : 10, scale: 0.97 },
                  show: {
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    transition: { duration: reduceEffects || isOsReduced ? 0.16 : 0.28, ease: [0.22, 1, 0.36, 1] },
                  },
                }}
                onClick={() => setSelectedPartner(partner)}
                className="shrink-0 w-64 text-left rounded-[26px] liquid-glass liquid-rim p-3.5 flex flex-col gap-2 hover:bg-white/25 dark:hover:bg-white/10 transition cursor-pointer glass-focus"
              >
                <div className="flex items-center gap-2.5">
                  {partner.thumbDataUrl || partner.photoUrl ? (
                    <img
                      src={partner.thumbDataUrl || partner.photoUrl}
                      alt={partner.displayName}
                      className="w-11 h-11 rounded-full object-cover shrink-0 border border-white/40"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center text-white font-extrabold shrink-0">
                      {partner.displayName.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate flex items-center gap-1">
                      <span className="truncate">{partner.displayName}</span>
                      <VerifiedTick size={14} />
                    </p>
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-white/70 truncate">
                      {partner.city}, {partner.district}
                    </p>
                  </div>
                  <span className="px-2 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-200 tabular-nums shrink-0">
                    {match.score}%
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-slate-700 dark:text-white/80 truncate">
                  {match.reasons.length > 0 ? match.reasons.join(' · ') : 'Available in your region'}
                </p>
                <div className="flex items-center justify-between text-[11px] font-extrabold pt-0.5">
                  <span className="text-amber-500 flex items-center gap-1 tabular-nums">
                    <Star size={12} weight="fill" />
                    {partner.ratingCount > 0 ? partner.ratingAvg.toFixed(1) : 'New'}
                  </span>
                  <span className="text-pink-600 dark:text-pink-300 tabular-nums">
                    {formatINR(partner.hourlyRate)}/hr · Book →
                  </span>
                </div>
              </motion.button>
            ))}
          </motion.div>
        </div>
      )}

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
                matchInfo={matchByUid.get(p.uid)}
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
        onStepOverlayKindChange={setSheetOverlayKind}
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
  onModalVisibilityChange,
}) => {
  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState(5000);
  const [selectedActivity, setSelectedActivity] = useState<ActivityId | 'all'>('all');
  const [sortBy, setSortBy] = useState<'match' | 'rating' | 'price'>('match');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<PartnerListing | null>(null);
  const [sheetOverlayKind, setSheetOverlayKind] = useState<FloatingSosOverlayKind>('none');
  const { partners, loading } = useApprovedPartners(selectedDistrict, selectedCity);
  const { matched: smartMatches } = useSmartMatchedPartners(
    userProfile,
    selectedDistrict,
    selectedCity,
    selectedActivity,
    maxPrice
  );
  const isOsReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  useEffect(() => {
    if (!onModalVisibilityChange) return;
    if (selectedPartner) {
      onModalVisibilityChange(sheetOverlayKind === 'none' ? 'partner_profile' : sheetOverlayKind);
    } else if (filtersOpen) {
      onModalVisibilityChange('other_modal');
    } else {
      onModalVisibilityChange('none');
    }
  }, [selectedPartner, sheetOverlayKind, filtersOpen, onModalVisibilityChange]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryText.trim().toLowerCase()), 220);
    return () => clearTimeout(t);
  }, [queryText]);

  const matchByUid = useMemo(() => {
    const map = new Map<string, PartnerMatchResult>();
    smartMatches.forEach((m) => map.set(m.partner.uid, m.match));
    return map;
  }, [smartMatches]);

  const results = useMemo(() => {
    const filteredList = partners.filter((p) => {
      if (p.hourlyRate > maxPrice) return false;
      if (selectedActivity !== 'all' && !(p.activities || []).includes(selectedActivity)) return false;
      if (!debouncedQuery) return true;
      const blob = `${p.displayName} ${p.city} ${p.district} ${p.area} ${p.headline} ${(p.languages || []).join(' ')} ${(p.verifiedBadges || []).join(' ')} ${(p.activityBadges || []).join(' ')}`.toLowerCase();
      return blob.includes(debouncedQuery);
    });
    return [...filteredList].sort((a, b) => {
      if (sortBy === 'price') return a.hourlyRate - b.hourlyRate;
      if (sortBy === 'rating') return (b.ratingAvg || 0) - (a.ratingAvg || 0);
      return (matchByUid.get(b.uid)?.score || 0) - (matchByUid.get(a.uid)?.score || 0);
    });
  }, [partners, maxPrice, selectedActivity, debouncedQuery, sortBy, matchByUid]);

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

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="text-[11px] font-bold text-slate-500 dark:text-white/60 mr-1 shrink-0">Sort:</span>
        {(
          [
            { id: 'match', label: 'Best match' },
            { id: 'rating', label: 'Top rated' },
            { id: 'price', label: 'Lowest price' },
          ] as const
        ).map((s) => (
          <GlassButton
            key={s.id}
            variant="chip"
            selected={sortBy === s.id}
            onClick={() => setSortBy(s.id)}
          >
            {s.label}
          </GlassButton>
        ))}
      </div>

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
        <motion.div
          key={`${selectedDistrict}-${selectedCity}-${selectedActivity}-${sortBy}-${debouncedQuery}`}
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
          {results.map((p) => (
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
                matchInfo={matchByUid.get(p.uid)}
              />
            </motion.div>
          ))}
        </motion.div>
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
        onStepOverlayKindChange={setSheetOverlayKind}
      />
    </div>
  );
};
