import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  IdentificationCard,
  CurrencyInr,
  Wallet,
  ArrowCounterClockwise,
  CalendarCheck,
  Users,
  Siren,
  NavigationArrow,
  Heartbeat,
  Bug,
  CheckSquare,
  GearSix,
  CheckCircle,
  XCircle,
  MagnifyingGlassPlus,
  PlayCircle,
  ShieldCheck,
  BookOpenText,
  Sparkle,
  WarningCircle,
  BellRinging,
  FilePdf,
  DownloadSimple,
  ArrowSquareOut,
  Receipt,
  Trash,
  ChartBar,
  Star,
  Lifebuoy,
  QrCode,
  Sliders,
  ArrowRight,
  Eye,
  ToggleLeft,
  ToggleRight,
  Newspaper,
  SpeakerHigh,
} from '@phosphor-icons/react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  writeBatch,
  updateDoc,
  setDoc,
  getDoc,
  getDocs,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import {
  appCheckInitialized,
  auth,
  db,
  getFirebaseRuntimeDebug,
  isAdmin,
  runNonAdminSecurityProbes,
  sendTestEmail,
  testConnection,
  withTimeout,
} from '../../lib/firebase';
import { releaseBookingSlots } from '../../lib/bookingSlots';
import {
  isPdfProofUrl,
  isSafeProofUrl,
  loadVerificationVideoChunks,
} from '../../lib/storageFallback';
import { emitAdminEvent, formatActivityDateTime } from '../../lib/profileActivity';
import {
  buildValidatedUpiLink,
  generateUpiQrDataUrl,
  openUpiDeepLink,
  validateReceiverVpaViaApi,
} from '../../lib/upi';
import { queryPermissionStatus } from '../../lib/permissions';
import {
  buildLocalizedPushCopy,
  createAppNotification,
  getRegisteredSwStatus,
  hasSavedDeviceToken,
  showSystemNotification,
} from '../../lib/push';
import { detectIsIOS } from '../../hooks/usePWAInstall';
import { isAudioUnlocked, playNotificationSound, playSosSiren, unlockAudio } from '../../lib/sound';
import { emitBookingSystemMessage } from '../../lib/autoMessages';
import { buildReceiptFromBooking, downloadReceiptPdf, persistReceiptRecord } from '../../lib/receiptPdf';
import { readPostReports, subscribePostsStore } from '../../lib/postsStore';
import {
  ENV_STATUS_MAP,
  getEnvAuditList,
  isEmailJsConfigured,
  isMissingOrPlaceholder,
  isRecaptchaConfigured,
} from '../../constants/env';
import { VERIFIED_ACTIVITY_BADGES } from '../../constants/config';
import { TAMIL_NADU_DISTRICTS } from '../../constants/tamilNadu';
import type {
  AdminProfileActivityEvent,
  AppNotification,
  AppSettings,
  Booking,
  ErrorLog,
  LiveTrip,
  PartnerListing,
  PartnerPenalty,
  PartnerVerificationRecord,
  PaymentProviderId,
  PaymentRecord,
  PayoutRequest,
  PlatformAnnouncement,
  QrVerificationRecord,
  ReceiptRecord,
  ReceiverVpaStatus,
  RefundRecord,
  Review,
  SafetyReport,
  SosAlert,
  SubPage,
  UserProfile,
} from '../../types';
import {
  FLOATING_SOS_REQUIRED_SCREENS,
  HONEST_BROWSER_ALARM_NOTICE,
  IOS_PUSH_SOUND_NOTICE,
  PAYMENT_PROVIDERS,
  auditFloatingSosCoverage,
  buildNoShowRefundSummary,
  buildReceiptId,
  calculatePartnerPenaltyAmount,
  computeAdminAnalytics,
  computeBookingBreakdown,
  computePlatformFeeLedger,
  computeReviewStats,
  detectPartnerNoShowEligibility,
  formatINR,
  formatPlatformFeeLabel,
  getPaymentProviderConfig,
  getPaymentStatusDisplay,
  matchNames,
  normalizePlatformFeeConfig,
  sanitizeActivityBadges,
  sanitizeErrorMessage,
  shouldShowFloatingSos,
  sosRectsOverlap,
  validateMerchantCode,
  validateMerchantUpiId,
  validateReceiverVpaDetailed,
} from '../../utils/logic';
import { BottomSheet } from '../glass/GlassUI';
import { GlassButton, type GlassButtonAsyncState } from '../glass/GlassButton';
import { HoldToConfirm, LiquidCopy, SlideToConfirm } from '../glass/SpecialButtons';
import {
  AdminEmptyState,
  AdminRevenueChart,
  AdminSearchPill,
  AdminSkeletonList,
  AdminTitleBar,
  AnimatedCheckbox,
  DeltaChip,
  GlassFilterPills,
  mapStatusToTone,
  MediaZoomModal,
  RollingNumber,
  StatusChip,
  StickyActionBar,
  TiltGlassTile,
} from '../glass/AdminPrimitives';

interface AdminProps {
  settings: AppSettings;
  onOpenSubPage: (page: SubPage) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onTriggerConfetti?: () => void;
  alarmModeOn?: boolean;
  onToggleAlarmMode?: (next: boolean) => void | Promise<void>;
  wakeLockActive?: boolean;
  audioReady?: boolean;
  onEnableAlerts?: () => void | Promise<void>;
}

const ProofPreviewCard: React.FC<{
  url?: string;
  mimeType?: string;
  storageType?: string;
  label: string;
  onZoom: (src: string, alt: string) => void;
}> = ({ url, mimeType, storageType, label, onZoom }) => {
  if (!url || !isSafeProofUrl(url)) {
    return (
      <div className="rounded-[22px] border border-white/20 bg-white/10 dark:bg-white/5 aspect-[4/3] flex flex-col items-center justify-center p-3 text-center text-[11px] text-slate-600 dark:text-white/60">
        <span>{label}</span>
        <span className="opacity-75 mt-0.5">Not attached</span>
      </div>
    );
  }
  const isPdf = isPdfProofUrl(url, mimeType);
  if (isPdf) {
    return (
      <div className="rounded-[22px] overflow-hidden border border-cyan-300/40 bg-slate-950/60 p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-xs text-white">
          <span className="flex items-center gap-1.5 font-extrabold truncate">
            <FilePdf size={18} weight="duotone" className="text-rose-400 shrink-0" />
            {label} (PDF)
          </span>
          {storageType && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15 shrink-0">
              {storageType === 'storage' ? 'Storage' : 'Inline'}
            </span>
          )}
        </div>
        <iframe
          src={url}
          title={label}
          className="w-full h-44 rounded-xl bg-white"
        />
        <div className="flex flex-wrap gap-2">
          <a
            href={url}
            download={`${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`}
            className="flex-1 h-9 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center justify-center gap-1.5"
          >
            <DownloadSimple size={14} weight="bold" /> Download PDF
          </a>
          {url.startsWith('https://') && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3 rounded-full bg-cyan-400/25 hover:bg-cyan-400/35 text-cyan-100 text-[11px] font-bold flex items-center justify-center gap-1"
            >
              <ArrowSquareOut size={14} weight="bold" /> Open
            </a>
          )}
        </div>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onZoom(url, label)}
      className="relative group rounded-[22px] overflow-hidden border border-white/25 cursor-zoom-in bg-black/25 aspect-[4/3] w-full"
    >
      <img src={url} alt={label} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-slate-950/70 text-white text-[10px] font-bold">
        {label}
      </span>
      <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-slate-950/75 text-white flex items-center justify-center">
        <MagnifyingGlassPlus size={15} weight="bold" />
      </span>
    </button>
  );
};

function buildLast7DaysRevenue(bookings: Booking[]) {
  const days: Array<{ key: string; label: string; fullLabel: string; value: number }> = [];
  const weekdayShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push({
      key,
      label: weekdayShort[d.getDay()],
      fullLabel: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
      value: 0,
    });
  }
  const byKey = new Map(days.map((d) => [d.key, d]));
  bookings.forEach((b) => {
    if (!['confirmed', 'completed'].includes(b.status)) return;
    const key = b.date || '';
    const slot = byKey.get(key);
    if (slot) slot.value += b.amount || 0;
  });
  return days;
}

export const AdminDashboardPage: React.FC<AdminProps> = ({
  settings,
  onOpenSubPage,
  alarmModeOn = false,
  onToggleAlarmMode,
  wakeLockActive = false,
  audioReady = false,
  onEnableAlerts,
}) => {
  const [counts, setCounts] = useState({
    verifications: 0,
    approvedPartners: 0,
    payments: 0,
    payouts: 0,
    refunds: 0,
    noShows: 0,
    receipts: 0,
    notifications: 0,
    bookings: 0,
    confirmedBookings: 0,
    volume: 0,
    commission: 0,
    users: 0,
    sos: 0,
    reports: 0,
    trips: 0,
    errors: 0,
    profileActivity: 0,
    reviews: 0,
    supportOpen: 0,
    qrChecks: 0,
    postReports: 0,
  });
  const [allBookings, setAllBookings] = useState<Booking[]>([]);
  const [selectedDayIdx, setSelectedDayIdx] = useState(6);

  useEffect(() => {
    const ignoreErr = () => {};
    const u1 = onSnapshot(query(collection(db, 'partner_verifications'), limit(80)), (s) => {
      setCounts((c) => ({ ...c, verifications: s.docs.filter((d) => d.data().status === 'pending').length }));
    }, ignoreErr);
    const u2 = onSnapshot(query(collection(db, 'payments'), limit(80)), (s) => {
      setCounts((c) => ({ ...c, payments: s.docs.filter((d) => d.data().status === 'pending_verification').length }));
    }, ignoreErr);
    const u3 = onSnapshot(query(collection(db, 'payout_requests'), limit(80)), (s) => {
      setCounts((c) => ({ ...c, payouts: s.docs.filter((d) => d.data().status === 'pending').length }));
    }, ignoreErr);
    const u4 = onSnapshot(query(collection(db, 'refunds'), limit(80)), (s) => {
      setCounts((c) => ({
        ...c,
        refunds: s.docs.filter((d) => ['requested', 'refund_processing', 'approved'].includes(String(d.data().status))).length,
      }));
    }, ignoreErr);
    const u5 = onSnapshot(query(collection(db, 'bookings'), limit(120)), (s) => {
      let vol = 0;
      let comm = 0;
      let confirmedCount = 0;
      let noShowCount = 0;
      const list: Booking[] = [];
      s.docs.forEach((d) => {
        const b = { id: d.id, ...(d.data() as Omit<Booking, 'id'>) };
        list.push(b);
        if (['confirmed', 'completed'].includes(b.status)) {
          confirmedCount += 1;
          vol += b.amount || 0;
          comm += b.platformFee || 0;
        }
        if (
          b.noShowStatus === 'no_show_pending' ||
          detectPartnerNoShowEligibility(b, { graceMinutes: settings.noShowGraceMinutes }).eligible
        ) {
          noShowCount += 1;
        }
      });
      setAllBookings(list);
      setCounts((c) => ({
        ...c,
        bookings: s.size,
        confirmedBookings: confirmedCount,
        noShows: noShowCount,
        volume: vol,
        commission: comm,
      }));
    }, ignoreErr);
    const u6 = onSnapshot(query(collection(db, 'sos_alerts'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, sos: s.docs.filter((d) => d.data().status !== 'resolved').length }));
    }, ignoreErr);
    const u7 = onSnapshot(query(collection(db, 'error_logs'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, errors: s.size }));
    }, ignoreErr);
    const u8 = onSnapshot(query(collection(db, 'admin_profile_activity'), limit(100)), (s) => {
      setCounts((c) => ({ ...c, profileActivity: s.docs.filter((d) => d.data().read === false).length }));
    }, ignoreErr);
    const u9 = onSnapshot(query(collection(db, 'partners'), limit(100)), (s) => {
      setCounts((c) => ({ ...c, approvedPartners: s.docs.filter((d) => d.data().approved === true).length }));
    }, ignoreErr);
    const u10 = onSnapshot(query(collection(db, 'receipts'), limit(100)), (s) => {
      setCounts((c) => ({ ...c, receipts: s.size }));
    }, ignoreErr);
    const u11 = onSnapshot(query(collection(db, 'notifications'), limit(100)), (s) => {
      setCounts((c) => ({ ...c, notifications: s.docs.filter((d) => d.data().read === false).length }));
    }, ignoreErr);
    const u12 = onSnapshot(query(collection(db, 'reviews'), limit(100)), (s) => {
      setCounts((c) => ({ ...c, reviews: s.size }));
    }, ignoreErr);
    const u13 = onSnapshot(query(collection(db, 'support_tickets'), limit(80)), (s) => {
      setCounts((c) => ({
        ...c,
        supportOpen: s.docs.filter((d) => ['open', 'in_progress'].includes(String(d.data().status))).length,
      }));
    }, ignoreErr);
    const u14 = onSnapshot(query(collection(db, 'qr_verifications'), limit(80)), (s) => {
      setCounts((c) => ({ ...c, qrChecks: s.size }));
    }, ignoreErr);
    const syncPostReports = () => {
      const openLocal = readPostReports().filter((r) => r.status === 'open').length;
      setCounts((c) => ({ ...c, postReports: openLocal }));
    };
    syncPostReports();
    const u15 = subscribePostsStore(syncPostReports);
    return () => {
      u1(); u2(); u3(); u4(); u5(); u6(); u7(); u8(); u9(); u10(); u11(); u12(); u13(); u14(); u15();
    };
  }, [settings.noShowGraceMinutes]);

  const revenuePoints = useMemo(() => buildLast7DaysRevenue(allBookings), [allBookings]);
  const pendingQueue = counts.verifications + counts.payments + counts.payouts + counts.refunds + counts.noShows + counts.supportOpen;
  const confirmRate = counts.bookings > 0 ? Math.round((counts.confirmedBookings / counts.bookings) * 100) : 0;
  const feeConfig = useMemo(
    () =>
      normalizePlatformFeeConfig({
        commissionPercent: settings.commissionPercent,
        fixedPlatformFee: settings.fixedPlatformFee,
        platformFeeEnabled: settings.platformFeeEnabled,
      }),
    [settings.commissionPercent, settings.fixedPlatformFee, settings.platformFeeEnabled]
  );
  const commShare = counts.volume > 0 ? Math.round((counts.commission / counts.volume) * 100) : feeConfig.commissionPercent;

  const tiles: Array<{
    id: SubPage;
    label: string;
    desc: string;
    count?: number;
    icon: React.ReactNode;
    tint: string;
    badgeClass?: string;
  }> = [
    {
      id: 'admin_verifications',
      label: 'Partner Verification',
      desc: `${counts.approvedPartners} approved · Review KYC`,
      count: counts.verifications,
      icon: <IdentificationCard size={24} weight="duotone" />,
      tint: 'from-indigo-500/28 via-violet-500/18 to-cyan-500/10',
    },
    {
      id: 'admin_payments',
      label: 'Payment Proofs',
      desc: 'UTR checks, screenshots & history',
      count: counts.payments,
      icon: <CurrencyInr size={24} weight="duotone" />,
      tint: 'from-emerald-500/26 via-teal-500/16 to-cyan-500/10',
      badgeClass: 'bg-emerald-300 text-slate-950 shadow-[0_0_16px_rgba(52,211,153,0.75)]',
    },
    {
      id: 'admin_receipts',
      label: 'Receipts',
      desc: 'Issued PDF payment receipts',
      count: counts.receipts,
      icon: <Receipt size={24} weight="duotone" />,
      tint: 'from-cyan-500/24 via-emerald-500/14 to-sky-500/10',
    },
    {
      id: 'admin_payouts',
      label: 'Payouts',
      desc: 'Match names & send partner UPI',
      count: counts.payouts,
      icon: <Wallet size={24} weight="duotone" />,
      tint: 'from-cyan-500/26 via-sky-500/16 to-indigo-500/12',
    },
    {
      id: 'admin_refunds',
      label: 'Refunds',
      desc: 'Process cancellation tiers',
      count: counts.refunds,
      icon: <ArrowCounterClockwise size={24} weight="duotone" />,
      tint: 'from-amber-500/26 via-orange-500/16 to-rose-500/10',
      badgeClass: 'bg-amber-300 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.75)]',
    },
    {
      id: 'admin_no_shows',
      label: 'No-Shows & Penalties',
      desc: 'Attendance reviews, 100% refunds & appeals',
      count: counts.noShows,
      icon: <WarningCircle size={24} weight="duotone" />,
      tint: 'from-rose-500/26 via-amber-500/16 to-orange-500/10',
      badgeClass: 'bg-rose-400 text-white shadow-[0_0_16px_rgba(244,63,94,0.75)]',
    },
    {
      id: 'admin_bookings',
      label: 'Bookings',
      desc: 'Every outing across Tamil Nadu',
      count: counts.bookings,
      icon: <CalendarCheck size={24} weight="duotone" />,
      tint: 'from-sky-500/26 via-blue-500/16 to-indigo-500/10',
    },
    {
      id: 'admin_analytics',
      label: 'Analytics',
      desc: 'Revenue, commission & CSV reports',
      icon: <ChartBar size={24} weight="duotone" />,
      tint: 'from-violet-500/28 via-indigo-500/18 to-cyan-500/12',
    },
    {
      id: 'admin_reviews',
      label: 'Reviews',
      desc: 'Moderate ratings & companion reviews',
      count: counts.reviews,
      icon: <Star size={24} weight="duotone" />,
      tint: 'from-amber-500/26 via-yellow-500/14 to-orange-500/10',
    },
    {
      id: 'admin_posts',
      label: 'Posts Moderation',
      desc: 'Review reported posts & clean feed',
      count: counts.postReports,
      icon: <Newspaper size={24} weight="duotone" />,
      tint: 'from-pink-500/26 via-fuchsia-500/16 to-violet-500/10',
      badgeClass: 'bg-rose-400 text-white shadow-[0_0_16px_rgba(244,63,94,0.75)]',
    },
    {
      id: 'admin_support',
      label: 'Support Desk',
      desc: 'User help tickets & replies',
      count: counts.supportOpen,
      icon: <Lifebuoy size={24} weight="duotone" />,
      tint: 'from-cyan-500/28 via-teal-500/16 to-emerald-500/10',
      badgeClass: 'bg-cyan-300 text-slate-950 shadow-[0_0_16px_rgba(103,232,249,0.75)]',
    },
    {
      id: 'admin_qr_history',
      label: 'QR Check-Ins',
      desc: 'Verified booking start log',
      count: counts.qrChecks,
      icon: <QrCode size={24} weight="duotone" />,
      tint: 'from-emerald-500/26 via-cyan-500/16 to-sky-500/10',
    },
    {
      id: 'admin_users',
      label: 'Users',
      desc: `${counts.approvedPartners} partners · Manage safety`,
      icon: <Users size={24} weight="duotone" />,
      tint: 'from-indigo-500/24 via-cyan-500/14 to-blue-500/12',
    },
    {
      id: 'admin_notifications',
      label: 'Notifications',
      desc: 'Booking, payment & call pushes',
      count: counts.notifications,
      icon: <BellRinging size={24} weight="duotone" />,
      tint: 'from-violet-500/26 via-indigo-500/16 to-cyan-500/10',
    },
    {
      id: 'admin_profile_activity',
      label: 'Profile Activity',
      desc: 'Real-time profile changes & sign-ups',
      count: counts.profileActivity,
      icon: <BellRinging size={24} weight="duotone" />,
      tint: 'from-cyan-500/28 via-indigo-500/18 to-sky-500/12',
      badgeClass: 'bg-cyan-300 text-slate-950 shadow-[0_0_16px_rgba(103,232,249,0.75)]',
    },
    {
      id: 'admin_sos_reports',
      label: 'SOS & Reports',
      desc: 'Emergency desk & incident log',
      count: counts.sos,
      icon: <Siren size={24} weight="duotone" />,
      tint: 'from-rose-500/30 via-red-500/20 to-orange-500/10',
      badgeClass: 'bg-rose-400 text-white shadow-[0_0_18px_rgba(244,63,94,0.85)]',
    },
    {
      id: 'admin_active_meets',
      label: 'Active Meets',
      desc: 'Live opted-in trip sessions',
      icon: <NavigationArrow size={24} weight="duotone" />,
      tint: 'from-blue-500/26 via-indigo-500/18 to-violet-500/10',
    },
    {
      id: 'admin_health',
      label: 'Health',
      desc: 'Safety & Spark storage status',
      icon: <Heartbeat size={24} weight="duotone" />,
      tint: 'from-teal-500/26 via-emerald-500/16 to-cyan-500/10',
    },
    {
      id: 'admin_errors',
      label: 'Error Logs',
      desc: 'Anonymous client error feed',
      count: counts.errors,
      icon: <Bug size={24} weight="duotone" />,
      tint: 'from-orange-500/24 via-rose-500/14 to-indigo-500/10',
      badgeClass: 'bg-amber-300 text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.65)]',
    },
    {
      id: 'admin_self_check',
      label: 'Self-check',
      desc: 'Audit keys, rules, UPI & tiles',
      icon: <CheckSquare size={24} weight="duotone" />,
      tint: 'from-fuchsia-500/24 via-indigo-500/18 to-cyan-500/12',
    },
    {
      id: 'admin_settings',
      label: 'Settings',
      desc: 'Receiver VPA, MCC & Setup Guide',
      icon: <GearSix size={24} weight="duotone" />,
      tint: 'from-slate-500/24 via-indigo-500/18 to-cyan-500/12',
    },
  ];

  const feeLabelShort = feeConfig.platformFeeEnabled
    ? `${feeConfig.commissionPercent}%${feeConfig.fixedPlatformFee > 0 ? ` + ₹${feeConfig.fixedPlatformFee}` : ''}`
    : 'Fee Off';

  const quickNavItems: Array<{ id: SubPage; label: string; badge?: number; icon: React.ReactNode }> = [
    { id: 'admin_verifications', label: 'Verifications', badge: counts.verifications, icon: <IdentificationCard size={17} weight="duotone" /> },
    { id: 'admin_payments', label: 'Payment Proofs', badge: counts.payments, icon: <CurrencyInr size={17} weight="duotone" /> },
    { id: 'admin_payouts', label: 'Payouts', badge: counts.payouts, icon: <Wallet size={17} weight="duotone" /> },
    { id: 'admin_refunds', label: 'Refunds', badge: counts.refunds, icon: <ArrowCounterClockwise size={17} weight="duotone" /> },
    { id: 'admin_users', label: 'Users & Reapproval', icon: <Users size={17} weight="duotone" /> },
    { id: 'admin_profile_activity', label: 'Live Activity', badge: counts.profileActivity, icon: <BellRinging size={17} weight="duotone" /> },
    { id: 'admin_analytics', label: 'Fee Ledger & CSV', icon: <ChartBar size={17} weight="duotone" /> },
    { id: 'admin_settings', label: 'Platform Fee Rules', icon: <Sliders size={17} weight="duotone" /> },
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[260px_minmax(0,1fr)] gap-4 pb-6 items-start">
      {/* iOS 26 Liquid Glass Desktop Command Rail */}
      <aside className="hidden xl:flex flex-col gap-3 sticky top-20 admin-glass-rail admin-rim rounded-[30px] p-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/25 dark:border-white/10">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-cyan-300">
              VeloPal Control
            </p>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">Admin Workspace</p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold whitespace-nowrap border ${
              feeConfig.platformFeeEnabled
                ? 'bg-emerald-400/20 text-emerald-900 dark:text-emerald-200 border-emerald-400/45'
                : 'bg-amber-400/20 text-amber-900 dark:text-amber-200 border-amber-400/45'
            }`}
          >
            {feeLabelShort}
          </span>
        </div>

        <nav aria-label="Admin quick navigation" className="flex flex-col gap-1.5">
          {quickNavItems.map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => onOpenSubPage(nav.id)}
              className="w-full min-h-[42px] px-3 py-2 rounded-2xl text-left text-xs font-bold text-slate-800 dark:text-white/90 hover:bg-white/60 dark:hover:bg-white/12 border border-transparent hover:border-white/40 dark:hover:border-white/15 flex items-center justify-between gap-2 cursor-pointer transition-colors glass-focus"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span className="text-indigo-600 dark:text-cyan-300 shrink-0">{nav.icon}</span>
                <span className="truncate">{nav.label}</span>
              </span>
              {typeof nav.badge === 'number' && nav.badge > 0 ? (
                <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-cyan-300 text-slate-950 text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shrink-0">
                  {nav.badge}
                </span>
              ) : (
                <ArrowRight size={13} className="opacity-45 shrink-0" />
              )}
            </button>
          ))}
        </nav>

        <div className="rounded-2xl bg-white/40 dark:bg-white/6 border border-white/35 dark:border-white/10 p-3 text-[11px] flex flex-col gap-1">
          <p className="font-extrabold text-slate-900 dark:text-white">Active Fee Rule</p>
          <p className="text-slate-600 dark:text-white/70">{formatPlatformFeeLabel(feeConfig)}</p>
        </div>
      </aside>

      <div className="flex flex-col gap-4 min-w-0">
        {/* Emergency SOS Alarm Mode & Wake Lock Control */}
        <div
          data-testid="admin-alarm-mode-card"
          className={`admin-glass-surface admin-rim rounded-[26px] p-4 flex flex-col gap-2.5 border ${
            alarmModeOn
              ? 'border-emerald-400/50 bg-emerald-500/10'
              : 'border-rose-400/35 bg-rose-500/8'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 border ${
                  alarmModeOn
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-700 dark:text-emerald-200'
                    : 'bg-rose-500/20 border-rose-400/45 text-rose-700 dark:text-rose-200'
                }`}
              >
                <Siren size={20} weight="duotone" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white">
                    Emergency Alarm Mode
                  </p>
                  {alarmModeOn && (
                    <span
                      data-testid="admin-listening-sos-badge"
                      className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-extrabold inline-flex items-center gap-1 shadow-[0_0_12px_rgba(16,185,129,0.65)]"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      Listening for SOS
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-white/75 mt-0.5">
                  {alarmModeOn
                    ? `Keep browser tab open · ${wakeLockActive ? 'Screen kept awake (Wake Lock active)' : 'Audio unlocked & watching live'}`
                    : 'Turn on to keep screen awake, unlock siren sound & catch live SOS alerts instantly'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!audioReady && onEnableAlerts && (
                <button
                  type="button"
                  onClick={() => void onEnableAlerts()}
                  className="min-h-[40px] px-3 rounded-full bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <SpeakerHigh size={15} weight="bold" />
                  Unlock Sound
                </button>
              )}
              {onToggleAlarmMode && (
                <button
                  type="button"
                  data-testid="admin-alarm-mode-toggle"
                  onClick={() => void onToggleAlarmMode(!alarmModeOn)}
                  className={`min-h-[44px] px-3.5 rounded-full text-xs font-extrabold inline-flex items-center gap-2 border cursor-pointer glass-focus transition-colors ${
                    alarmModeOn
                      ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-900 dark:text-emerald-100'
                      : 'bg-white/55 dark:bg-white/10 border-white/50 dark:border-white/25 text-slate-900 dark:text-white'
                  }`}
                >
                  {alarmModeOn ? <ToggleRight size={20} weight="fill" /> : <ToggleLeft size={20} weight="duotone" />}
                  <span>{alarmModeOn ? 'Alarm mode on' : 'Turn Alarm mode on'}</span>
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-white/70 leading-relaxed">
            {HONEST_BROWSER_ALARM_NOTICE}
            {detectIsIOS() ? ` ${IOS_PUSH_SOUND_NOTICE}` : ''}
          </p>
        </div>

        {/* Mobile/Tablet Platform Fee Status Capsule */}
        <div className="xl:hidden admin-glass-surface admin-rim rounded-[24px] p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Sliders size={18} weight="duotone" className="text-indigo-600 dark:text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <p className="font-extrabold text-slate-900 dark:text-white truncate">{formatPlatformFeeLabel(feeConfig)}</p>
              <p className="text-[11px] text-slate-600 dark:text-white/70 truncate">Applied to new bookings</p>
            </div>
          </div>
          <GlassButton size="sm" variant="secondary" onClick={() => onOpenSubPage('admin_settings')}>
            Configure
          </GlassButton>
        </div>

        {/* 4 gradient glass stat capsules with big dot-matrix numerals & delta chips */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 bg-gradient-to-br from-indigo-500/20 via-blue-500/8 to-transparent flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Total bookings</p>
              <DeltaChip value={`${confirmRate}%`} positive={confirmRate >= 0} />
            </div>
            <p className="text-2xl sm:text-3xl font-extrabold font-dot text-slate-900 dark:text-white tabular-nums">
              <RollingNumber value={counts.bookings} />
            </p>
          </div>

          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 bg-gradient-to-br from-cyan-500/20 via-sky-500/8 to-transparent flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Booking volume</p>
              <DeltaChip value={`${counts.confirmedBookings} paid`} positive />
            </div>
            <p className="text-xl sm:text-2xl font-extrabold font-dot text-slate-900 dark:text-white truncate tabular-nums">
              <RollingNumber value={formatINR(counts.volume)} />
            </p>
          </div>

          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 bg-gradient-to-br from-emerald-500/20 via-teal-500/8 to-transparent flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Platform fees</p>
              <DeltaChip value={feeConfig.platformFeeEnabled ? `${commShare}% avg` : 'Disabled'} positive={feeConfig.platformFeeEnabled} />
            </div>
            <p className="text-xl sm:text-2xl font-extrabold font-dot text-emerald-700 dark:text-emerald-300 truncate tabular-nums">
              <RollingNumber value={formatINR(counts.commission)} />
            </p>
          </div>

          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 bg-gradient-to-br from-amber-500/22 via-orange-500/8 to-transparent flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Pending queue</p>
              <DeltaChip value={pendingQueue === 0 ? 'Clear' : `${pendingQueue} open`} positive={pendingQueue === 0} />
            </div>
            <p className="text-2xl sm:text-3xl font-extrabold font-dot text-amber-700 dark:text-amber-300 tabular-nums">
              <RollingNumber value={pendingQueue} />
            </p>
          </div>
        </div>

        {/* Responsive Liquid Glass tile grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {tiles.map((t) => (
            <TiltGlassTile
              key={t.id}
              layoutId={`admin-tile-${t.id}`}
              icon={t.icon}
              title={t.label}
              description={t.desc}
              count={t.count}
              tintClass={t.tint}
              badgeClass={t.badgeClass}
              onClick={() => onOpenSubPage(t.id)}
            />
          ))}
        </div>

        {/* Glass revenue chart panel */}
        <AdminRevenueChart
          points={revenuePoints}
          selectedIndex={selectedDayIdx}
          onSelect={setSelectedDayIdx}
          formatValue={(v) => formatINR(v)}
        />
      </div>
    </div>
  );
};

export const AdminVerificationsPage: React.FC<{
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, showToast }) => {
  const [items, setItems] = useState<PartnerVerificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [videoMap, setVideoMap] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, { face: boolean; code: boolean; name: boolean; addr: boolean }>>({});
  const [rejectTarget, setRejectTarget] = useState<PartnerVerificationRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionState, setActionState] = useState<Record<string, GlassButtonAsyncState>>({});
  const [zoomMedia, setZoomMedia] = useState<{ src: string; alt: string } | null>(null);
  const [partnerBadges, setPartnerBadges] = useState<string[]>([]);
  const [badgesSaving, setBadgesSaving] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'partner_verifications'), limit(30)), (snap) => {
      setItems(snap.docs.map((d) => d.data() as PartnerVerificationRecord));
      setLoading(false);
    }, () => {
      setLoading(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!selectedUid) {
      setPartnerBadges([]);
      return;
    }
    const unsub = onSnapshot(doc(db, 'partners', selectedUid), (snap) => {
      if (snap.exists()) {
        const p = snap.data() as PartnerListing;
        setPartnerBadges(sanitizeActivityBadges(p.verifiedBadges));
      } else {
        setPartnerBadges([]);
      }
    }, () => {});
    return unsub;
  }, [selectedUid]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      return `${r.applicantName} ${r.city} ${r.district} ${r.pincode}`.toLowerCase().includes(q);
    });
  }, [items, filter, search]);

  const selected = items.find((r) => r.uid === selectedUid) || null;

  const loadVideo = async (rec: PartnerVerificationRecord) => {
    if (rec.videoUrl) {
      setVideoMap((m) => ({ ...m, [rec.uid]: rec.videoUrl! }));
      return;
    }
    const reassembled = await loadVerificationVideoChunks(rec.uid);
    if (reassembled) setVideoMap((m) => ({ ...m, [rec.uid]: reassembled }));
    else showToast('Video chunks missing.', 'error');
  };

  const approve = async (rec: PartnerVerificationRecord) => {
    const c = checks[rec.uid];
    if (!c || !c.face || !c.code || !c.name || !c.addr) {
      showToast('Tick all 4 checklist items before approving.', 'error');
      return;
    }
    setActionState((s) => ({ ...s, [rec.uid]: 'loading' }));
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partner_verifications', rec.uid), {
        status: 'approved',
        verifiedName: rec.applicantName,
        checklist: {
          faceMatchesId: c.face,
          saidCorrectNumber: c.code,
          nameMatchesId: c.name,
          addressClear: c.addr,
        },
        reviewedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', rec.uid), {
        partnerStatus: 'approved',
        verifiedName: rec.applicantName,
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'partners', rec.uid),
        {
          uid: rec.uid,
          displayName: rec.applicantName,
          verifiedName: rec.applicantName,
          district: rec.district,
          city: rec.city,
          area: '',
          headline: 'Verified VeloPal companion',
          bio: '',
          languages: ['Tamil', 'English'],
          interests: [],
          activities: ['coffee', 'walks'],
          availabilityDays: ['Sat', 'Sun'],
          available: false,
          approved: true,
          hourlyRate: settings.minRate,
          ratingAvg: 0,
          ratingCount: 0,
          completedMeets: 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(collection(db, 'notifications')), {
        userId: rec.uid,
        title: 'Partner verification approved!',
        body: 'Welcome! Your Partner Dashboard and listing are now unlocked.',
        type: 'approval',
        targetScreen: 'partner_dashboard',
        targetId: rec.uid,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setActionState((s) => ({ ...s, [rec.uid]: 'success' }));
      showToast(`${rec.applicantName} approved & notified!`, 'success');
      setTimeout(() => setActionState((s) => ({ ...s, [rec.uid]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [rec.uid]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [rec.uid]: 'idle' })), 1400);
    }
  };

  const rejectOrRevoke = async (rec: PartnerVerificationRecord, mode: 'rejected' | 'revoke', customReason?: string) => {
    setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'loading' }));
    const reasonText =
      (customReason ?? rejectReason).trim() ||
      (mode === 'revoke' ? 'Approval revoked by Admin' : 'Re-submit clearly');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partner_verifications', rec.uid), {
        status: 'rejected',
        rejectionReason: reasonText,
        reviewedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', rec.uid), { partnerStatus: 'rejected', updatedAt: serverTimestamp() });
      batch.set(doc(db, 'partners', rec.uid), { approved: false, available: false }, { merge: true });
      batch.set(doc(collection(db, 'notifications')), {
        userId: rec.uid,
        title: mode === 'revoke' ? 'Partner approval revoked' : 'Partner verification rejected',
        body: reasonText,
        type: 'approval',
        targetScreen: 'partner_verification',
        targetId: rec.uid,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'success' }));
      setRejectTarget(null);
      setRejectReason('');
      showToast(mode === 'revoke' ? 'Partner revoked & notified.' : 'Partner rejected & notified.', 'info');
      setTimeout(() => setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'idle' })), 1400);
    }
  };

  if (selected) {
    const c = checks[selected.uid] || { face: false, code: false, name: false, addr: false };
    const toggle = (k: keyof typeof c) => setChecks((prev) => ({ ...prev, [selected.uid]: { ...c, [k]: !c[k] } }));
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar
          title={selected.applicantName}
          subtitle={`${selected.city}, ${selected.district} · ${selected.pincode}`}
          icon={<IdentificationCard size={22} weight="duotone" />}
          action={
            <GlassButton size="sm" variant="secondary" onClick={() => setSelectedUid(null)}>
              All records
            </GlassButton>
          }
        />

        <div className="liquid-glass-lite admin-rim rounded-[32px] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold text-indigo-700 dark:text-cyan-300">Expected liveness code</p>
              <p className="font-dot text-2xl font-extrabold text-slate-900 dark:text-white">{selected.livenessCode}</p>
            </div>
            <StatusChip label={selected.status} tone={mapStatusToTone(selected.status)} />
          </div>

          {/* Media on top */}
          <div className="flex flex-col gap-3">
            {videoMap[selected.uid] ? (
              <video src={videoMap[selected.uid]} controls className="w-full max-h-72 rounded-[24px] bg-black border border-white/15" />
            ) : (
              <GlassButton variant="secondary" fullWidth onClick={() => loadVideo(selected)}>
                <PlayCircle size={18} weight="duotone" />
                Load liveness video
              </GlassButton>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ProofPreviewCard
                url={selected.idProofUrl}
                mimeType={selected.idProofMimeType}
                storageType={selected.idProofStorageType}
                label="ID Proof"
                onZoom={(src, alt) => setZoomMedia({ src, alt: `${selected.applicantName} — ${alt}` })}
              />
              <ProofPreviewCard
                url={selected.addressProofUrl}
                mimeType={selected.addressProofMimeType}
                storageType={selected.addressProofStorageType}
                label="Address Proof"
                onZoom={(src, alt) => setZoomMedia({ src, alt: `${selected.applicantName} — ${alt}` })}
              />
            </div>
          </div>

          {/* Info grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Full address</p>
              <p className="font-bold text-slate-900 dark:text-white mt-0.5">{selected.fullAddress}</p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Location &amp; Applicant ID</p>
              <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                {selected.city}, {selected.district} · {selected.pincode}
              </p>
              <p className="font-mono text-[10px] text-slate-600 dark:text-white/65 mt-1 truncate">
                UID: {selected.uid} · {formatActivityDateTime(selected.updatedAt || selected.createdAt)}
              </p>
            </div>
          </div>

          {selected.status === 'pending' && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-extrabold text-indigo-700 dark:text-cyan-300">Verification checklist</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <AnimatedCheckbox checked={c.face} onChange={() => toggle('face')} label="Face matches ID photo" />
                <AnimatedCheckbox checked={c.code} onChange={() => toggle('code')} label={`Said code ${selected.livenessCode} aloud`} />
                <AnimatedCheckbox checked={c.name} onChange={() => toggle('name')} label="Name matches ID proof" />
                <AnimatedCheckbox checked={c.addr} onChange={() => toggle('addr')} label="Address proof is clear" />
              </div>
            </div>
          )}

          {selected.status === 'approved' && (
            <div className="flex flex-col gap-3">
              <div className="rounded-[24px] bg-white/35 dark:bg-white/6 border border-white/35 dark:border-white/15 p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-indigo-700 dark:text-cyan-300">
                      Admin Verified Activity Badges
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-white/65">
                      Toggle up to 6 verified badges shown on this partner&apos;s public profile ({partnerBadges.length}/6)
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VERIFIED_ACTIVITY_BADGES.map((badge) => {
                    const active = partnerBadges.includes(badge);
                    return (
                      <button
                        key={badge}
                        type="button"
                        onClick={() =>
                          setPartnerBadges((prev) =>
                            prev.includes(badge)
                              ? prev.filter((b) => b !== badge)
                              : prev.length >= 6
                              ? prev
                              : [...prev, badge]
                          )
                        }
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-sm'
                            : 'bg-white/40 dark:bg-white/8 text-slate-800 dark:text-white/80 border-white/40 dark:border-white/15'
                        }`}
                      >
                        {active ? '✓ ' : ''}{badge}
                      </button>
                    );
                  })}
                </div>
                <GlassButton
                  size="sm"
                  gradient="indigo-cyan"
                  asyncState={badgesSaving ? 'loading' : 'idle'}
                  onClick={async () => {
                    setBadgesSaving(true);
                    try {
                      const clean = sanitizeActivityBadges(partnerBadges, 6);
                      await setDoc(
                        doc(db, 'partners', selected.uid),
                        { verifiedBadges: clean, updatedAt: serverTimestamp() },
                        { merge: true }
                      );
                      showToast('Verified activity badges saved!', 'success');
                    } catch (err) {
                      showToast(sanitizeErrorMessage(err), 'error');
                    } finally {
                      setBadgesSaving(false);
                    }
                  }}
                >
                  Save Verified Badges
                </GlassButton>
              </div>
              <HoldToConfirm
                label="Hold 2s to revoke approval"
                plainAltLabel="Revoke partner approval"
                onConfirm={() => rejectOrRevoke(selected, 'revoke')}
              />
            </div>
          )}
        </div>

        {selected.status === 'pending' && (
          <StickyActionBar>
            <div className="flex-1">
              <GlassButton
                fullWidth
                variant="success"
                asyncState={actionState[selected.uid] || 'idle'}
                successLabel="Approved!"
                onClick={() => approve(selected)}
              >
                <CheckCircle size={18} weight="bold" />
                Approve
              </GlassButton>
            </div>
            <div className="flex-1">
              <GlassButton
                fullWidth
                variant="danger"
                asyncState={actionState[`rej-${selected.uid}`] || 'idle'}
                successLabel="Rejected"
                onClick={() => setRejectTarget(selected)}
              >
                <XCircle size={18} weight="bold" />
                Reject
              </GlassButton>
            </div>
          </StickyActionBar>
        )}

        <BottomSheet open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reason for rejection">
          <div className="flex flex-col gap-3">
            <p className="text-xs text-slate-600 dark:text-white/75">
              Tell {rejectTarget?.applicantName} clearly what needs to be re-submitted.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. ID photo is blurry or liveness code was not audible"
              className="w-full rounded-[22px] liquid-glass-lite p-3.5 text-sm text-slate-900 dark:text-white outline-none glass-focus resize-none"
            />
            <GlassButton
              fullWidth
              variant="danger"
              asyncState={rejectTarget ? actionState[`rej-${rejectTarget.uid}`] || 'idle' : 'idle'}
              onClick={() => rejectTarget && rejectOrRevoke(rejectTarget, 'rejected')}
            >
              Confirm reject
            </GlassButton>
          </div>
        </BottomSheet>

        <MediaZoomModal src={zoomMedia?.src || null} alt={zoomMedia?.alt || ''} onClose={() => setZoomMedia(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Partner Verification"
        subtitle="Review 6-digit liveness videos & masked ID proofs"
        icon={<IdentificationCard size={22} weight="duotone" />}
        badge={items.filter((i) => i.status === 'pending').length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search applicant, city, or pincode…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-verif-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'pending', label: 'Pending', count: items.filter((i) => i.status === 'pending').length },
          { id: 'approved', label: 'Approved', count: items.filter((i) => i.status === 'approved').length },
          { id: 'rejected', label: 'Rejected', count: items.filter((i) => i.status === 'rejected').length },
          { id: 'all', label: 'All', count: items.length },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<IdentificationCard size={30} weight="duotone" />} subtitle="Partner KYC submissions will appear here in real time." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((rec) => (
            <motion.button
              key={rec.uid}
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => setSelectedUid(rec.uid)}
              className="liquid-glass-lite admin-rim rounded-[28px] p-4 text-left flex items-center justify-between gap-3 cursor-pointer glass-focus"
            >
              <div className="min-w-0">
                <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{rec.applicantName}</p>
                <p className="text-xs text-slate-600 dark:text-white/70 truncate mt-0.5">
                  {rec.city}, {rec.district} · Code <span className="font-dot font-bold">{rec.livenessCode}</span>
                </p>
              </div>
              <StatusChip label={rec.status} tone={mapStatusToTone(rec.status)} />
            </motion.button>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminPaymentsPage: React.FC<{
  settings?: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onTriggerConfetti?: () => void;
}> = ({ settings, showToast, onTriggerConfetti }) => {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [bookingsMap, setBookingsMap] = useState<Record<string, Booking>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'pending_verification' | 'history' | 'approved' | 'rejected' | 'refunded' | 'all'>('pending_verification');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<UserProfile | null>(null);
  const [selectedCustomerPrivate, setSelectedCustomerPrivate] = useState<{ phone?: string; email?: string } | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<PaymentRecord | null>(null);
  const [verifyConfirmed, setVerifyConfirmed] = useState(false);
  const [verificationNote, setVerificationNote] = useState('');
  const [rejectTarget, setRejectTarget] = useState<PaymentRecord | null>(null);
  const [reason, setReason] = useState('');
  const [actionState, setActionState] = useState<Record<string, GlassButtonAsyncState>>({});
  const [zoomMedia, setZoomMedia] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'payments'), limit(60)), (snap) => {
      setPayments(snap.docs.map((d) => d.data() as PaymentRecord));
      setLoading(false);
    }, () => {
      setLoading(false);
    });
    const u2 = onSnapshot(query(collection(db, 'bookings'), limit(100)), (snap) => {
      const next: Record<string, Booking> = {};
      snap.docs.forEach((d) => {
        next[d.id] = { id: d.id, ...(d.data() as Omit<Booking, 'id'>) };
      });
      setBookingsMap(next);
    }, () => {});
    return () => {
      u1();
      u2();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = payments.filter((p) => {
      if (filter === 'history') {
        if (!['approved', 'rejected'].includes(p.status) && !p.refunded) return false;
      } else if (filter === 'refunded' && !p.refunded) return false;
      else if (filter === 'approved' && (p.status !== 'approved' || p.refunded)) return false;
      else if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      return `${p.customerName} ${p.partnerName} ${p.utrNumber} ${p.bookingId}`.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      const aTime =
        (filter === 'history' ? a.verifiedByAdminAt || a.reviewedAt?.toMillis?.() : 0) ||
        a.submittedAt?.toMillis?.() ||
        a.paidAt?.toMillis?.() ||
        0;
      const bTime =
        (filter === 'history' ? b.verifiedByAdminAt || b.reviewedAt?.toMillis?.() : 0) ||
        b.submittedAt?.toMillis?.() ||
        b.paidAt?.toMillis?.() ||
        0;
      return bTime - aTime;
    });
  }, [payments, filter, search]);

  const selected = payments.find((p) => p.bookingId === selectedId) || null;

  useEffect(() => {
    let active = true;
    const customerId = selected?.customerId;
    if (!customerId) {
      setSelectedCustomer(null);
      setSelectedCustomerPrivate(null);
      return;
    }
    Promise.all([
      getDoc(doc(db, 'users', customerId)).catch(() => null),
      getDoc(doc(db, 'users', customerId, 'private', 'info')).catch(() => null),
    ]).then(([pubSnap, privSnap]) => {
      if (!active) return;
      setSelectedCustomer(pubSnap?.exists() ? (pubSnap.data() as UserProfile) : null);
      setSelectedCustomerPrivate(
        privSnap?.exists() ? (privSnap.data() as { phone?: string; email?: string }) : null
      );
    });
    return () => {
      active = false;
    };
  }, [selected?.customerId]);

  const downloadReceiptForPayment = async (p: PaymentRecord) => {
    try {
      let b = bookingsMap[p.bookingId];
      if (!b) {
        const snap = await getDoc(doc(db, 'bookings', p.bookingId));
        if (snap.exists()) {
          b = { id: snap.id, ...(snap.data() as Omit<Booking, 'id'>) };
        }
      }
      if (!b) {
        showToast('Booking details could not be loaded for receipt.', 'error');
        return;
      }
      const receipt = buildReceiptFromBooking(b, p, p.refunded ? 'REFUNDED' : 'PAID');
      downloadReceiptPdf(receipt);
      showToast(`Receipt ${receipt.receiptId} downloaded.`, 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const openApproveVerification = (p: PaymentRecord) => {
    if (p.walletCredited || p.status === 'approved') {
      showToast('Payment already verified and marked PAID.', 'info');
      return;
    }
    setVerifyTarget(p);
    setVerifyConfirmed(false);
    setVerificationNote('');
  };

  const approvePayment = async (p: PaymentRecord, note = '') => {
    if (p.walletCredited || p.status === 'approved') {
      showToast('Payment already verified and wallet credited.', 'info');
      return;
    }
    if (!verifyConfirmed) {
      showToast('Confirm that you independently verified the transaction in your bank/UPI app first.', 'error');
      return;
    }
    setActionState((s) => ({ ...s, [p.bookingId]: 'loading' }));
    const cleanNote =
      note.trim().slice(0, 200) ||
      'Admin independently verified UTR and credit in bank/UPI statement';
    try {
      const receiptId = p.receiptId || buildReceiptId(p.bookingId);
      let bookingData: Booking | undefined = bookingsMap[p.bookingId];

      await runTransaction(db, async (tx) => {
        const payRef = doc(db, 'payments', p.bookingId);
        const bookingRef = doc(db, 'bookings', p.bookingId);
        const freshPaySnap = await tx.get(payRef);
        const freshBookingSnap = await tx.get(bookingRef);
        if (!freshPaySnap.exists()) {
          throw new Error('Payment submission record does not exist.');
        }
        const freshPay = freshPaySnap.data() as PaymentRecord;
        if (freshPay.walletCredited || freshPay.status === 'approved') {
          throw new Error('Payment has already been verified and credited.');
        }
        if (freshPay.status !== 'pending_verification') {
          throw new Error('Only PENDING payments can be approved.');
        }
        if (freshBookingSnap.exists()) {
          bookingData = {
            id: freshBookingSnap.id,
            ...(freshBookingSnap.data() as Omit<Booking, 'id'>),
          };
        }

        tx.update(payRef, {
          status: 'approved',
          verificationMethod: 'admin_manual_utr',
          verificationNote: cleanNote,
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
          doc(db, 'wallets', freshPay.partnerId),
          {
            uid: freshPay.partnerId,
            availableBalance: increment(freshPay.partnerEarning),
            pendingBalance: increment(0),
            totalEarned: increment(freshPay.partnerEarning),
            frozenBalance: increment(0),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        tx.set(doc(collection(db, 'notifications')), {
          userId: freshPay.customerId,
          title: 'Payment Approved',
          body: `Your ₹${freshPay.amount} UPI payment is approved (PAID) and your booking with ${freshPay.partnerName} is CONFIRMED.`,
          type: 'payment',
          targetScreen: 'bookings',
          targetId: p.bookingId,
          read: false,
          createdAt: serverTimestamp(),
        });
        tx.set(doc(collection(db, 'notifications')), {
          userId: freshPay.partnerId,
          title: 'You have received a new booking!',
          body: `Confirmed with ${freshPay.customerName}. ${formatINR(freshPay.partnerEarning)} net payout (after ${formatINR(freshPay.platformFee)} fee) added to your wallet.`,
          type: 'payment',
          targetScreen: 'partner_wallet',
          targetId: p.bookingId,
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      if (bookingData) {
        const receipt = buildReceiptFromBooking(
          { ...bookingData, receiptId, paymentMethod: 'admin_manual_utr' },
          { ...p, status: 'approved', receiptId, verificationMethod: 'admin_manual_utr' },
          'PAID'
        );
        void persistReceiptRecord(receipt, p.customerId, p.partnerId);
      }

      const actorUid = auth.currentUser?.uid || p.customerId;
      void emitBookingSystemMessage({
        bookingId: p.bookingId,
        senderId: actorUid,
        systemKey: 'payment_confirmed',
        customText: `Payment independently verified (UTR ${p.utrNumber || 'manual'}). Status marked PAID & booking confirmed!`,
      });
      void emitBookingSystemMessage({
        bookingId: p.bookingId,
        senderId: actorUid,
        systemKey: 'booking_approved',
        customText: `Booking confirmed for ${bookingData?.date || 'your outing'} with ${p.partnerName}. In-app chat & calls are unlocked.`,
      });
      void emitAdminEvent({
        userId: p.customerId,
        displayName: p.customerName,
        eventType: 'payment_verified',
        title: 'Payment verified & booking confirmed.',
        summary: `${p.customerName} → ${p.partnerName}: ${formatINR(p.amount)} verified (Fee ${formatINR(p.platformFee)} · Net ${formatINR(p.partnerEarning)}).`,
        changedFields: [p.bookingId, 'payment_verified'],
        dedupRef: `${p.bookingId}_verified`,
      });

      onTriggerConfetti?.();
      setVerifyTarget(null);
      setVerifyConfirmed(false);
      setVerificationNote('');
      setActionState((s) => ({ ...s, [p.bookingId]: 'success' }));
      showToast('Payment independently verified (PAID) & booking confirmed!', 'success');
      setTimeout(() => setActionState((s) => ({ ...s, [p.bookingId]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [p.bookingId]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [p.bookingId]: 'idle' })), 1400);
    }
  };

  const rejectPayment = async (p: PaymentRecord) => {
    setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'loading' }));
    const rejectionReason = reason.trim() || 'UTR could not be verified';
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', p.bookingId), {
        status: 'rejected',
        rejectionReason,
        reviewedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'bookings', p.bookingId), {
        status: 'payment_failed',
        paymentStatus: 'rejected',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: p.customerId,
        title: 'Payment Rejected',
        body: `${rejectionReason}. Please re-submit your 12-digit UTR and payment screenshot.`,
        type: 'payment',
        targetScreen: 'bookings',
        targetId: p.bookingId,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await releaseBookingSlots(db, { bookingId: p.bookingId });
      setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'success' }));
      setRejectTarget(null);
      setReason('');
      showToast('Payment rejected & customer notified to resubmit proof.', 'info');
      setTimeout(() => setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'idle' })), 1400);
    }
  };

  if (selected) {
    const payStatus = getPaymentStatusDisplay(
      selected.status,
      bookingsMap[selected.bookingId]?.status,
      selected.refunded || bookingsMap[selected.bookingId]?.refunded
    );
    const selectedCustomerName =
      selectedCustomer?.verifiedName || selectedCustomer?.displayName || selected.customerName;
    const selectedCustomerContact =
      selectedCustomer?.phone || selectedCustomerPrivate?.phone || selectedCustomerPrivate?.email || 'Not provided';
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar
          title={`${selectedCustomerName} → ${selected.partnerName}`}
          subtitle={`Payment Proof · ${payStatus.label}`}
          icon={<CurrencyInr size={22} weight="duotone" />}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {(selected.status === 'approved' || selected.refunded) && (
                <GlassButton size="sm" variant="secondary" onClick={() => downloadReceiptForPayment(selected)}>
                  <FilePdf size={15} weight="duotone" />
                  Receipt
                </GlassButton>
              )}
              <GlassButton size="sm" variant="secondary" onClick={() => setSelectedId(null)}>
                All proofs
              </GlassButton>
            </div>
          }
        />

        <div className="liquid-glass-lite admin-rim rounded-[32px] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-3xl font-extrabold font-dot text-slate-900 dark:text-white tabular-nums">
              <RollingNumber value={formatINR(selected.amount)} />
            </p>
            <StatusChip label={`${payStatus.shortBadge} · ${payStatus.label}`} tone={payStatus.tone} />
          </div>

          {selected.screenshotUrl ? (
            <div className="flex flex-col gap-2">
              <ProofPreviewCard
                url={selected.screenshotUrl}
                mimeType={selected.screenshotMimeType}
                storageType={selected.screenshotStorageType}
                label="Payment Screenshot"
                onZoom={(src, alt) => setZoomMedia({ src, alt: `${alt} — ${selectedCustomerName}` })}
              />
              {!isPdfProofUrl(selected.screenshotUrl, selected.screenshotMimeType) && (
                <GlassButton
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setZoomMedia({
                      src: selected.screenshotUrl!,
                      alt: `Payment Screenshot — ${selectedCustomerName}`,
                    })
                  }
                >
                  <Eye size={15} weight="duotone" />
                  Open screenshot
                </GlassButton>
              )}
            </div>
          ) : (
            <div className="rounded-[20px] bg-white/25 dark:bg-white/6 border border-white/25 p-3 text-xs font-semibold text-slate-600 dark:text-white/70">
              No payment screenshot was attached to this submission.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Partner share (Post-fee)</p>
              <p className="font-extrabold font-dot text-sm text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">{formatINR(selected.partnerEarning)}</p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">
                {bookingsMap[selected.bookingId]?.platformFeeEnabledApplied === false || selected.platformFee === 0
                  ? 'Platform fee'
                  : formatPlatformFeeLabel(
                      bookingsMap[selected.bookingId]
                        ? {
                            commissionPercent: bookingsMap[selected.bookingId].commissionPercentApplied,
                            fixedPlatformFee: bookingsMap[selected.bookingId].fixedFee,
                            platformFeeEnabled: bookingsMap[selected.bookingId].platformFeeEnabledApplied,
                          }
                        : settings
                    )}
              </p>
              <p className="font-extrabold font-dot text-sm text-slate-900 dark:text-white mt-0.5 tabular-nums">{formatINR(selected.platformFee)}</p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 sm:col-span-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-slate-600 dark:text-white/60 font-semibold">Actual UTR / transaction ID</p>
                <p className="font-bold text-slate-900 dark:text-white font-dot break-all mt-0.5 tabular-nums">
                  {selected.utrNumber || 'Not provided'}
                </p>
              </div>
              {selected.utrNumber && (
                <div className="shrink-0 self-start sm:self-center">
                  <LiquidCopy value={selected.utrNumber} label="Copy UTR" />
                </div>
              )}
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 sm:col-span-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-slate-600 dark:text-white/60 font-semibold">Booking ID &amp; Receiver UPI ID</p>
                <p className="font-mono text-[11px] font-bold text-slate-900 dark:text-white break-all mt-0.5">{selected.bookingId}</p>
                <p className="text-[11px] text-slate-600 dark:text-white/70 break-all mt-0.5">
                  UPI: {selected.upiIdUsed || 'Not recorded'}
                </p>
              </div>
              <div className="shrink-0 self-start sm:self-center">
                <LiquidCopy value={selected.bookingId} label="Copy ID" />
              </div>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 sm:col-span-2 flex flex-col gap-1">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Customer details</p>
              <p className="font-extrabold text-slate-900 dark:text-white break-words">
                {selectedCustomerName}
              </p>
              <p className="text-[11px] text-slate-700 dark:text-white/80 break-all">
                Contact: {selectedCustomerContact} · UID: <span className="font-mono">{selected.customerId}</span>
              </p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 sm:col-span-2 flex flex-col gap-1.5">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Verification history</p>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-slate-600 dark:text-white/70">Submitted</span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatActivityDateTime(selected.submittedAt || selected.paidAt)}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-slate-600 dark:text-white/70">Reviewed</span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {selected.verifiedByAdminAt
                    ? new Date(selected.verifiedByAdminAt).toLocaleString('en-IN')
                    : selected.reviewedAt
                    ? formatActivityDateTime(selected.reviewedAt)
                    : 'Awaiting Admin review'}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-slate-600 dark:text-white/70">Status</span>
                <span className="font-bold text-slate-900 dark:text-white">{payStatus.label}</span>
              </div>
              {selected.receiptId && (
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-slate-600 dark:text-white/70">Receipt ID</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white break-all">{selected.receiptId}</span>
                </div>
              )}
              {selected.verificationNote && (
                <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-500/10 border border-emerald-400/30 rounded-xl px-2.5 py-1.5 break-words">
                  Verification note: {selected.verificationNote}
                </p>
              )}
              {selected.rejectionReason && (
                <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-200 bg-rose-500/10 border border-rose-400/30 rounded-xl px-2.5 py-1.5 break-words">
                  Rejection reason: {selected.rejectionReason}
                </p>
              )}
            </div>
          </div>
        </div>

        {selected.status === 'pending_verification' && (
          <StickyActionBar>
            <div className="flex-1">
              <GlassButton
                fullWidth
                variant="success"
                asyncState={actionState[selected.bookingId] || 'idle'}
                successLabel="Approved!"
                onClick={() => openApproveVerification(selected)}
              >
                <CheckCircle size={18} weight="bold" />
                Verify &amp; Approve
              </GlassButton>
            </div>
            <div className="flex-1">
              <GlassButton
                fullWidth
                variant="danger"
                asyncState={actionState[`rej-${selected.bookingId}`] || 'idle'}
                successLabel="Rejected"
                onClick={() => setRejectTarget(selected)}
              >
                <XCircle size={18} weight="bold" />
                Reject
              </GlassButton>
            </div>
          </StickyActionBar>
        )}

        <BottomSheet
          open={Boolean(verifyTarget)}
          onClose={() => {
            setVerifyTarget(null);
            setVerifyConfirmed(false);
          }}
          title="Independent Transaction Verification"
        >
          {verifyTarget && (
            <div className="flex flex-col gap-3.5 text-xs">
              <div className="rounded-[22px] bg-amber-500/15 border border-amber-400/40 p-3.5 text-amber-900 dark:text-amber-100 leading-relaxed">
                <p className="font-extrabold">Verify in your bank / UPI app first</p>
                <p className="mt-1">
                  Never approve payments from uploaded screenshots alone. Confirm that{' '}
                  <strong>{formatINR(verifyTarget.amount)}</strong> with UTR{' '}
                  <strong className="font-mono">{verifyTarget.utrNumber || 'missing'}</strong> actually arrived in{' '}
                  <strong className="font-mono">{verifyTarget.upiIdUsed || settings?.upiId || 'your UPI account'}</strong>.
                </p>
              </div>
              <input
                type="text"
                maxLength={200}
                value={verificationNote}
                onChange={(e) => setVerificationNote(e.target.value)}
                placeholder="Optional bank/statement ref note…"
                className="h-11 rounded-2xl liquid-glass-lite px-3.5 text-xs text-slate-900 dark:text-white outline-none glass-focus"
              />
              <AnimatedCheckbox
                checked={verifyConfirmed}
                onChange={setVerifyConfirmed}
                label={`I independently verified ₹${verifyTarget.amount} credit & UTR ${verifyTarget.utrNumber || ''} in bank/UPI records (not screenshot alone)`}
              />
              <GlassButton
                fullWidth
                variant="success"
                disabled={!verifyConfirmed}
                asyncState={actionState[verifyTarget.bookingId] || 'idle'}
                onClick={() => approvePayment(verifyTarget, verificationNote)}
              >
                <CheckCircle size={18} weight="bold" />
                Confirm PAID &amp; Unlock Booking
              </GlassButton>
            </div>
          )}
        </BottomSheet>

        <BottomSheet open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject payment proof">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                'UTR not found in bank statement',
                'Amount mismatch',
                'Duplicate or reused UTR',
                'Unclear or invalid screenshot',
              ].map((preset) => (
                <GlassButton
                  key={preset}
                  size="sm"
                  variant="chip"
                  selected={reason === preset}
                  onClick={() => setReason(preset)}
                >
                  {preset}
                </GlassButton>
              ))}
            </div>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. UTR not found in bank statement"
              className="w-full rounded-[22px] liquid-glass-lite p-3.5 text-sm text-slate-900 dark:text-white outline-none glass-focus resize-none"
            />
            <GlassButton
              fullWidth
              variant="danger"
              asyncState={rejectTarget ? actionState[`rej-${rejectTarget.bookingId}`] || 'idle' : 'idle'}
              onClick={() => rejectTarget && rejectPayment(rejectTarget)}
            >
              Confirm reject
            </GlassButton>
          </div>
        </BottomSheet>

        <MediaZoomModal src={zoomMedia?.src || null} alt={zoomMedia?.alt || ''} onClose={() => setZoomMedia(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Payment Proofs"
        subtitle="Review customer UTRs, payment screenshots & verification history"
        icon={<CurrencyInr size={22} weight="duotone" />}
        badge={payments.filter((p) => p.status === 'pending_verification').length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search name, booking ID, or UTR…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-pay-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'pending_verification', label: 'Pending', count: payments.filter((p) => p.status === 'pending_verification').length },
          { id: 'history', label: 'History', count: payments.filter((p) => ['approved', 'rejected'].includes(p.status) || Boolean(p.refunded)).length },
          { id: 'approved', label: 'Approved', count: payments.filter((p) => p.status === 'approved' && !p.refunded).length },
          { id: 'rejected', label: 'Rejected', count: payments.filter((p) => p.status === 'rejected').length },
          { id: 'refunded', label: 'Refunded', count: payments.filter((p) => Boolean(p.refunded)).length },
          { id: 'all', label: 'All', count: payments.length },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<CurrencyInr size={30} weight="duotone" />} subtitle="Submitted manual UPI payment proofs appear here." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((p) => {
            const payStatus = getPaymentStatusDisplay(
              p.status,
              bookingsMap[p.bookingId]?.status,
              p.refunded || bookingsMap[p.bookingId]?.refunded
            );
            return (
              <div
                key={p.bookingId}
                className="liquid-glass-lite admin-rim rounded-[28px] p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedId(p.bookingId)}
                    className="min-w-0 flex-1 text-left cursor-pointer glass-focus rounded-xl flex flex-col gap-1"
                  >
                    <p className="font-extrabold text-sm text-slate-900 dark:text-white break-words">
                      {p.customerName} → {p.partnerName}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-white/80 tabular-nums break-all">
                      <span className="font-dot font-bold text-slate-900 dark:text-white">{formatINR(p.amount)}</span> · UTR: <span className="font-mono font-bold">{p.utrNumber || 'Not entered'}</span>
                    </p>
                    <p className="text-[11px] font-mono text-slate-600 dark:text-white/70 break-all">
                      Booking ID: {p.bookingId}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-white/65">
                      Submitted: {formatActivityDateTime(p.submittedAt || p.paidAt)}
                    </p>
                  </button>
                  <div className="flex flex-col items-end gap-1.5 shrink-0 max-w-[42%]">
                    <StatusChip label={payStatus.shortBadge} tone={payStatus.tone} />
                    {(p.status === 'approved' || p.refunded) && (
                      <GlassButton size="sm" variant="secondary" onClick={() => downloadReceiptForPayment(p)}>
                        <DownloadSimple size={14} weight="bold" />
                        PDF
                      </GlassButton>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <LiquidCopy value={p.bookingId} label="Copy ID" />
                  {p.utrNumber && <LiquidCopy value={p.utrNumber} label="Copy UTR" />}
                  {p.screenshotUrl && !isPdfProofUrl(p.screenshotUrl, p.screenshotMimeType) && (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      onClick={() => setZoomMedia({ src: p.screenshotUrl!, alt: `Payment Screenshot — ${p.customerName}` })}
                    >
                      <Eye size={14} weight="duotone" />
                      Open screenshot
                    </GlassButton>
                  )}
                </div>

                {p.screenshotUrl && (
                  <ProofPreviewCard
                    url={p.screenshotUrl}
                    mimeType={p.screenshotMimeType}
                    storageType={p.screenshotStorageType}
                    label="Payment Screenshot"
                    onZoom={(src, alt) => setZoomMedia({ src, alt: `${alt} — ${p.customerName}` })}
                  />
                )}

                {p.status !== 'pending_verification' && (p.verificationNote || p.rejectionReason || p.verifiedByAdminAt || p.reviewedAt) && (
                  <div className="rounded-2xl bg-white/30 dark:bg-white/6 border border-white/20 px-3 py-2 text-[11px] text-slate-700 dark:text-white/80 flex flex-col gap-0.5">
                    <span className="font-bold">
                      {p.status === 'approved' ? 'Verified' : p.status === 'rejected' ? 'Rejected' : 'Updated'}:{' '}
                      {p.verifiedByAdminAt
                        ? new Date(p.verifiedByAdminAt).toLocaleString('en-IN')
                        : formatActivityDateTime(p.reviewedAt || p.submittedAt)}
                    </span>
                    {(p.rejectionReason || p.verificationNote) && (
                      <span className="break-words">{p.rejectionReason || p.verificationNote}</span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {p.status === 'pending_verification' && (
                    <>
                      <GlassButton
                        size="sm"
                        variant="success"
                        asyncState={actionState[p.bookingId] || 'idle'}
                        successLabel="Approved"
                        onClick={() => openApproveVerification(p)}
                      >
                        <CheckCircle size={15} weight="bold" />
                        Verify &amp; Approve
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        variant="danger"
                        asyncState={actionState[`rej-${p.bookingId}`] || 'idle'}
                        successLabel="Rejected"
                        onClick={() => {
                          setReason('');
                          setRejectTarget(p);
                        }}
                      >
                        <XCircle size={15} weight="bold" />
                        Reject
                      </GlassButton>
                    </>
                  )}
                  <GlassButton size="sm" variant="secondary" onClick={() => setSelectedId(p.bookingId)}>
                    Customer &amp; History
                  </GlassButton>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(verifyTarget)}
        onClose={() => {
          setVerifyTarget(null);
          setVerifyConfirmed(false);
        }}
        title="Independent Transaction Verification"
      >
        {verifyTarget && (
          <div className="flex flex-col gap-3.5 text-xs">
            <div className="rounded-[22px] bg-amber-500/15 border border-amber-400/40 p-3.5 text-amber-900 dark:text-amber-100 leading-relaxed">
              <p className="font-extrabold">Verify in your bank / UPI app first</p>
              <p className="mt-1">
                Never approve payments from uploaded screenshots alone. Confirm that{' '}
                <strong>{formatINR(verifyTarget.amount)}</strong> with UTR{' '}
                <strong className="font-mono">{verifyTarget.utrNumber || 'missing'}</strong> actually arrived in{' '}
                <strong className="font-mono">{verifyTarget.upiIdUsed || settings?.upiId || 'your UPI account'}</strong>.
              </p>
            </div>
            <input
              type="text"
              maxLength={200}
              value={verificationNote}
              onChange={(e) => setVerificationNote(e.target.value)}
              placeholder="Optional bank/statement ref note…"
              className="h-11 rounded-2xl liquid-glass-lite px-3.5 text-xs text-slate-900 dark:text-white outline-none glass-focus"
            />
            <AnimatedCheckbox
              checked={verifyConfirmed}
              onChange={setVerifyConfirmed}
              label={`I independently verified ₹${verifyTarget.amount} credit & UTR ${verifyTarget.utrNumber || ''} in bank/UPI records (not screenshot alone)`}
            />
            <GlassButton
              fullWidth
              variant="success"
              disabled={!verifyConfirmed}
              asyncState={actionState[verifyTarget.bookingId] || 'idle'}
              onClick={() => approvePayment(verifyTarget, verificationNote)}
            >
              <CheckCircle size={18} weight="bold" />
              Confirm PAID &amp; Unlock Booking
            </GlassButton>
          </div>
        )}
      </BottomSheet>

      <BottomSheet open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject payment proof">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              'UTR not found in bank statement',
              'Amount mismatch',
              'Duplicate or reused UTR',
              'Unclear or invalid screenshot',
            ].map((preset) => (
              <GlassButton
                key={preset}
                size="sm"
                variant="chip"
                selected={reason === preset}
                onClick={() => setReason(preset)}
              >
                {preset}
              </GlassButton>
            ))}
          </div>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. UTR not found in bank statement"
            className="w-full rounded-[22px] liquid-glass-lite p-3.5 text-sm text-slate-900 dark:text-white outline-none glass-focus resize-none"
          />
          <GlassButton
            fullWidth
            variant="danger"
            asyncState={rejectTarget ? actionState[`rej-${rejectTarget.bookingId}`] || 'idle' : 'idle'}
            onClick={() => rejectTarget && rejectPayment(rejectTarget)}
          >
            Confirm reject
          </GlassButton>
        </div>
      </BottomSheet>

      <MediaZoomModal src={zoomMedia?.src || null} alt={zoomMedia?.alt || ''} onClose={() => setZoomMedia(null)} />
    </div>
  );
};

export const AdminPayoutsPage: React.FC<{ showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void }> = ({ showToast }) => {
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'paid' | 'rejected'>('pending');
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [utrMap, setUtrMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [asyncMap, setAsyncMap] = useState<Record<string, GlassButtonAsyncState>>({});

  useEffect(() => {
    return onSnapshot(query(collection(db, 'payout_requests'), limit(40)), (snap) => {
      setPayouts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayoutRequest, 'id'>) })));
      setLoading(false);
    }, () => {
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payouts.filter((p) => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      return `${p.partnerName} ${p.upiId} ${p.upiHolderName}`.toLowerCase().includes(q);
    });
  }, [payouts, filter, search]);

  const markPaid = async (p: PayoutRequest) => {
    if (busyId) return;
    if (p.status !== 'pending') {
      showToast('This payout request is already finalized.', 'info');
      return;
    }
    if (!checkedMap[p.id]) {
      showToast('Confirm UPI app name matches verified name first.', 'error');
      return;
    }
    setBusyId(p.id);
    setAsyncMap((m) => ({ ...m, [p.id]: 'loading' }));
    try {
      const cleanUtr = (utrMap[p.id] || '').trim().slice(0, 40);
      await runTransaction(db, async (tx) => {
        const payoutRef = doc(db, 'payout_requests', p.id);
        const walletRef = doc(db, 'wallets', p.partnerId);
        const payoutSnap = await tx.get(payoutRef);
        const walletSnap = await tx.get(walletRef);
        if (!payoutSnap.exists()) {
          throw new Error('Payout request record not found.');
        }
        const freshPayout = payoutSnap.data() as PayoutRequest;
        if (freshPayout.status !== 'pending') {
          throw new Error('Duplicate payout blocked: this withdrawal was already paid.');
        }
        const currentBalance = Number(walletSnap.data()?.availableBalance || 0);
        if (currentBalance < freshPayout.amount) {
          throw new Error('Insufficient partner wallet balance to release payout.');
        }

        tx.update(payoutRef, {
          status: 'paid',
          utrNumber: cleanUtr,
          paidAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(
          walletRef,
          {
            availableBalance: currentBalance - freshPayout.amount,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        tx.set(doc(collection(db, 'notifications')), {
          userId: freshPayout.partnerId,
          title: 'Payout sent!',
          body: `${formatINR(freshPayout.amount)} has been paid to ${freshPayout.upiId}.`,
          type: 'payment',
          targetScreen: 'partner_wallet',
          targetId: p.id,
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      setAsyncMap((m) => ({ ...m, [p.id]: 'success' }));
      showToast('Payout marked paid & partner notified!', 'success');
      setTimeout(() => setAsyncMap((m) => ({ ...m, [p.id]: 'idle' })), 1400);
    } catch (err) {
      setAsyncMap((m) => ({ ...m, [p.id]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setAsyncMap((m) => ({ ...m, [p.id]: 'idle' })), 1400);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Payouts"
        subtitle="Check verified name match before releasing partner funds"
        icon={<Wallet size={22} weight="duotone" />}
        badge={payouts.filter((p) => p.status === 'pending').length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search partner or UPI ID…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-payout-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'pending', label: 'Pending', count: payouts.filter((p) => p.status === 'pending').length },
          { id: 'paid', label: 'Paid', count: payouts.filter((p) => p.status === 'paid').length },
          { id: 'rejected', label: 'Rejected', count: payouts.filter((p) => p.status === 'rejected').length },
          { id: 'all', label: 'All', count: payouts.length },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<Wallet size={30} weight="duotone" />} subtitle="Partner withdrawal requests appear here." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((p) => {
            const match = p.nameMatch || matchNames(p.verifiedName || p.partnerName, p.upiHolderName || '');
            return (
              <div key={p.id} className="liquid-glass-lite admin-rim rounded-[30px] p-4 sm:p-5 flex flex-col gap-3 text-xs">
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-extrabold text-slate-900 dark:text-white truncate">{p.partnerName}</p>
                    <p className="font-dot text-xl font-extrabold text-cyan-700 dark:text-cyan-300 mt-0.5">
                      {formatINR(p.amount)}
                    </p>
                  </div>
                  <StatusChip label={p.status} tone={mapStatusToTone(p.status)} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="rounded-[18px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
                    <p className="text-slate-600 dark:text-white/60 font-semibold">UPI ID &amp; Holder</p>
                    <p className="font-bold text-slate-900 dark:text-white break-all mt-0.5">{p.upiId}</p>
                    <p className="text-slate-700 dark:text-white/75">{p.upiHolderName || '—'}</p>
                  </div>
                  <div className="rounded-[18px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 flex items-center justify-between">
                    <div>
                      <p className="text-slate-600 dark:text-white/60 font-semibold">Name match</p>
                      <p className="font-extrabold capitalize text-slate-900 dark:text-white mt-0.5">{match}</p>
                    </div>
                    <StatusChip label={match} tone={match === 'match' ? 'approved' : match === 'partial' ? 'pending' : 'rejected'} />
                  </div>
                </div>

                {p.status === 'pending' && (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <LiquidCopy value={p.upiId} label="Copy UPI" />
                      {p.utrNumber && <LiquidCopy value={p.utrNumber} label="Copy UTR" />}
                      <input
                        type="text"
                        placeholder="Payout UTR"
                        value={utrMap[p.id] || ''}
                        onChange={(e) => setUtrMap((m) => ({ ...m, [p.id]: e.target.value }))}
                        className="h-11 min-h-[44px] flex-1 min-w-[140px] rounded-full bg-white/40 dark:bg-white/10 border border-white/40 dark:border-white/20 px-4 text-xs font-semibold text-slate-900 dark:text-white outline-none glass-focus"
                      />
                    </div>
                    <AnimatedCheckbox
                      checked={Boolean(checkedMap[p.id])}
                      onChange={(next) => setCheckedMap((m) => ({ ...m, [p.id]: next }))}
                      label={`Name in my UPI app matches verified name (${p.verifiedName || p.partnerName})`}
                    />
                    <SlideToConfirm
                      label={`Slide to pay ${formatINR(p.amount)}`}
                      disabled={!checkedMap[p.id]}
                      onConfirm={() => {
                        const built = buildValidatedUpiLink({
                          upiId: p.upiId,
                          payeeName: p.upiHolderName || p.partnerName,
                          amount: p.amount,
                          note: `VeloPal payout ${p.id.slice(0, 8)}`,
                          paymentProvider: 'manual_upi',
                        });
                        if (!built.ok || !built.link) {
                          showToast(built.error || 'Partner UPI ID is invalid.', 'error');
                          return;
                        }
                        showToast('Opening your UPI app…', 'info');
                        openUpiDeepLink(built.link);
                      }}
                    />
                    <GlassButton
                      fullWidth
                      variant="success"
                      asyncState={asyncMap[p.id] || 'idle'}
                      successLabel="Marked paid!"
                      onClick={() => markPaid(p)}
                    >
                      <CheckCircle size={18} weight="bold" />
                      Mark as paid
                    </GlassButton>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const AdminRefundsPage: React.FC<{ showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void }> = ({ showToast }) => {
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'requested' | 'refund_processing' | 'refunded' | 'rejected'>('requested');
  const [rejectTarget, setRejectTarget] = useState<RefundRecord | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<RefundRecord | null>(null);
  const [refundUtrInput, setRefundUtrInput] = useState('');
  const [confirmAdminNote, setConfirmAdminNote] = useState('');
  const [transferConfirmedCheck, setTransferConfirmedCheck] = useState(false);
  const [asyncMap, setAsyncMap] = useState<Record<string, GlassButtonAsyncState>>({});

  useEffect(() => {
    return onSnapshot(query(collection(db, 'refunds'), limit(50)), (s) => {
      setRefunds(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RefundRecord, 'id'>) })));
      setLoading(false);
    }, () => {
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return refunds.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      return `${r.customerName} ${r.reason} ${r.bookingId} ${r.refundUtr || ''}`.toLowerCase().includes(q);
    });
  }, [refunds, filter, search]);

  const handleApproveToProcessing = async (r: RefundRecord) => {
    if (r.status === 'refunded' || r.confirmedTransfer) {
      showToast('This refund has already been completed.', 'error');
      return;
    }
    setAsyncMap((m) => ({ ...m, [`proc-${r.id}`]: 'loading' }));
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'refunds', r.id), {
        status: 'refund_processing',
        updatedAt: serverTimestamp(),
      });
      const paySnap = await getDoc(doc(db, 'payments', r.bookingId));
      if (paySnap.exists() && paySnap.data().status !== 'refunded') {
        batch.update(doc(db, 'payments', r.bookingId), {
          status: 'refund_processing',
          reviewedAt: serverTimestamp(),
        });
      }
      batch.set(doc(collection(db, 'notifications')), {
        userId: r.customerId,
        title: 'Refund request approved',
        body: `Your ${formatINR(r.refundAmount)} refund request is approved. Manual UPI transfer is in progress.`,
        type: 'refund',
        targetScreen: 'bookings',
        targetId: r.bookingId,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setAsyncMap((m) => ({ ...m, [`proc-${r.id}`]: 'success' }));
      showToast('Approved — now confirm actual UPI refund transfer once sent.', 'success');
      setTimeout(() => setAsyncMap((m) => ({ ...m, [`proc-${r.id}`]: 'idle' })), 1400);
    } catch (err) {
      setAsyncMap((m) => ({ ...m, [`proc-${r.id}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setAsyncMap((m) => ({ ...m, [`proc-${r.id}`]: 'idle' })), 1400);
    }
  };

  const handleConfirmManualRefundCompleted = async () => {
    if (!confirmTarget) return;
    if (confirmTarget.status === 'refunded' || confirmTarget.confirmedTransfer) {
      showToast('Duplicate refund blocked: already marked refunded.', 'error');
      setConfirmTarget(null);
      return;
    }
    const cleanUtr = refundUtrInput.trim();
    if (cleanUtr.length < 6) {
      showToast('Enter the refund UPI / UTR reference (min 6 characters).', 'error');
      return;
    }
    if (!transferConfirmedCheck) {
      showToast('Confirm you have sent the actual manual UPI refund first.', 'error');
      return;
    }

    const r = confirmTarget;
    setAsyncMap((m) => ({ ...m, [r.id]: 'loading' }));
    try {
      const bookingRef = doc(db, 'bookings', r.bookingId);
      type BookingSlotInfo = {
        status?: string;
        partnerId?: string;
        date?: string;
        startTime?: string;
        durationHours?: number;
        receiptId?: string;
      };
      let bookingData: BookingSlotInfo | null = null;
      try {
        const bSnap = await getDoc(bookingRef);
        if (bSnap.exists()) {
          bookingData = bSnap.data() as BookingSlotInfo;
        }
      } catch {
        // Non-fatal
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'refunds', r.id), {
        status: 'refunded',
        refundUtr: cleanUtr,
        refundTxnRef: cleanUtr,
        adminNote: confirmAdminNote.trim() || undefined,
        confirmedTransfer: true,
        refundConfirmedAt: Date.now(),
        updatedAt: serverTimestamp(),
      });
      if (bookingData) {
        batch.update(bookingRef, {
          status: bookingData.status === 'completed' ? 'completed' : 'cancelled',
          refunded: true,
          refundTxnRef: cleanUtr,
          refundProcessed: true,
          refundedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const paySnap = await getDoc(doc(db, 'payments', r.bookingId));
      if (paySnap.exists()) {
        batch.update(doc(db, 'payments', r.bookingId), {
          status: 'refunded',
          refunded: true,
          reviewedAt: serverTimestamp(),
        });
      }
      const recId = r.receiptId || bookingData?.receiptId || buildReceiptId(r.bookingId);
      const recSnap = await getDoc(doc(db, 'receipts', recId));
      if (recSnap.exists()) {
        batch.update(doc(db, 'receipts', recId), {
          paymentStatus: 'REFUNDED',
          transactionRef: cleanUtr,
        });
      }
      batch.set(doc(collection(db, 'notifications')), {
        userId: r.customerId,
        title: 'Refund completed!',
        body: `${formatINR(r.refundAmount)} (${r.refundPercent}%) sent via UPI. Ref: ${cleanUtr}`,
        type: 'refund',
        targetScreen: 'bookings',
        targetId: r.bookingId,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await releaseBookingSlots(db, {
        bookingId: r.bookingId,
        partnerId: bookingData?.partnerId,
        date: bookingData?.date,
        startTime: bookingData?.startTime,
        durationHours: bookingData?.durationHours,
      });
      setAsyncMap((m) => ({ ...m, [r.id]: 'success' }));
      setConfirmTarget(null);
      setRefundUtrInput('');
      setConfirmAdminNote('');
      setTransferConfirmedCheck(false);
      showToast('Manual UPI refund confirmed & slot released!', 'success');
      setTimeout(() => setAsyncMap((m) => ({ ...m, [r.id]: 'idle' })), 1400);
    } catch (err) {
      setAsyncMap((m) => ({ ...m, [r.id]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setAsyncMap((m) => ({ ...m, [r.id]: 'idle' })), 1400);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Refunds"
        subtitle="Two-step manual UPI refund verification & duplicate prevention"
        icon={<ArrowCounterClockwise size={22} weight="duotone" />}
        badge={refunds.filter((r) => ['requested', 'refund_processing'].includes(r.status)).length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search customer, UTR, or reason…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-refund-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'requested', label: 'Requested', count: refunds.filter((r) => r.status === 'requested').length },
          { id: 'refund_processing', label: 'Processing', count: refunds.filter((r) => r.status === 'refund_processing').length },
          { id: 'refunded', label: 'Refunded', count: refunds.filter((r) => r.status === 'refunded').length },
          { id: 'rejected', label: 'Rejected', count: refunds.filter((r) => r.status === 'rejected').length },
          { id: 'all', label: 'All', count: refunds.length },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<ArrowCounterClockwise size={30} weight="duotone" />} subtitle="Cancellation and refund requests appear here." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((r) => (
            <div key={r.id} className="liquid-glass-lite admin-rim rounded-[28px] p-4 flex flex-col gap-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white">{r.customerName}</p>
                  <p className="font-dot text-lg font-extrabold text-amber-700 dark:text-amber-300">
                    {formatINR(r.refundAmount)} <span className="font-sans text-xs font-bold">({r.refundPercent}% of {formatINR(r.amountPaid)})</span>
                  </p>
                  <p className="font-mono text-[10px] text-slate-600 dark:text-white/60 mt-0.5">
                    Booking: {r.bookingId}
                  </p>
                </div>
                <StatusChip label={r.status} tone={mapStatusToTone(r.status)} />
              </div>
              <p className="text-slate-700 dark:text-white/80 rounded-[18px] bg-white/30 dark:bg-white/6 border border-white/25 dark:border-white/10 p-3">
                {r.reason}
              </p>
              {r.refundUtr && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2 text-emerald-800 dark:text-emerald-200 font-semibold">
                  Confirmed Refund UTR: <span className="font-mono">{r.refundUtr}</span>
                </div>
              )}
              {r.adminNote && (
                <p className="text-[11px] text-slate-600 dark:text-white/70">Admin note: {r.adminNote}</p>
              )}
              {r.status !== 'refunded' && r.status !== 'rejected' && (
                <div className="flex flex-wrap gap-2">
                  {r.status === 'requested' && (
                    <div className="flex-1 min-w-[120px]">
                      <GlassButton
                        fullWidth
                        size="sm"
                        variant="secondary"
                        asyncState={asyncMap[`proc-${r.id}`] || 'idle'}
                        onClick={() => handleApproveToProcessing(r)}
                      >
                        Approve Request
                      </GlassButton>
                    </div>
                  )}
                  <div className="flex-1 min-w-[140px]">
                    <GlassButton
                      fullWidth
                      size="sm"
                      variant="success"
                      asyncState={asyncMap[r.id] || 'idle'}
                      successLabel="Refunded!"
                      onClick={() => {
                        setConfirmTarget(r);
                        setRefundUtrInput(r.refundUtr || '');
                        setConfirmAdminNote(r.adminNote || '');
                        setTransferConfirmedCheck(false);
                      }}
                    >
                      Confirm Refund Sent
                    </GlassButton>
                  </div>
                  <div className="flex-1 min-w-[100px]">
                    <GlassButton fullWidth size="sm" variant="danger" onClick={() => setRejectTarget(r)}>
                      Reject
                    </GlassButton>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <BottomSheet
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title="Confirm actual manual UPI refund"
      >
        <div className="flex flex-col gap-3">
          {confirmTarget && (
            <div className="rounded-[20px] bg-amber-500/15 border border-amber-400/35 p-3 text-xs text-slate-800 dark:text-white">
              <p className="font-extrabold">
                {confirmTarget.customerName} · {formatINR(confirmTarget.refundAmount)} ({confirmTarget.refundPercent}%)
              </p>
              <p className="opacity-80 mt-0.5">
                Manual UPI refunds are never automatic. Complete the UPI transfer from your merchant bank first, then record the refund UTR below.
              </p>
            </div>
          )}
          <input
            type="text"
            value={refundUtrInput}
            onChange={(e) => setRefundUtrInput(e.target.value)}
            placeholder="Refund UTR / Transaction Ref (min 6 chars)"
            className="h-11 rounded-2xl liquid-glass-lite px-4 text-sm font-mono text-slate-900 dark:text-white outline-none glass-focus"
          />
          <textarea
            rows={2}
            value={confirmAdminNote}
            onChange={(e) => setConfirmAdminNote(e.target.value)}
            placeholder="Optional internal / customer note…"
            className="w-full rounded-[20px] liquid-glass-lite p-3 text-xs text-slate-900 dark:text-white outline-none glass-focus resize-none"
          />
          <AnimatedCheckbox
            checked={transferConfirmedCheck}
            onChange={setTransferConfirmedCheck}
            label="I confirm the actual UPI refund transfer has been completed"
          />
          <GlassButton
            fullWidth
            variant="success"
            disabled={!transferConfirmedCheck || refundUtrInput.trim().length < 6}
            asyncState={confirmTarget ? asyncMap[confirmTarget.id] || 'idle' : 'idle'}
            onClick={handleConfirmManualRefundCompleted}
          >
            Mark Refund Completed
          </GlassButton>
        </div>
      </BottomSheet>

      <BottomSheet open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject refund request">
        <div className="flex flex-col gap-3">
          <textarea
            rows={3}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Reason for rejecting this refund request…"
            className="w-full rounded-[22px] liquid-glass-lite p-3.5 text-sm text-slate-900 dark:text-white outline-none glass-focus resize-none"
          />
          <GlassButton
            fullWidth
            variant="danger"
            onClick={async () => {
              if (!rejectTarget) return;
              try {
                const noteText = rejectNote.trim();
                const batch = writeBatch(db);
                batch.update(doc(db, 'refunds', rejectTarget.id), {
                  status: 'rejected',
                  adminNote: noteText || undefined,
                  updatedAt: serverTimestamp(),
                });
                batch.set(doc(collection(db, 'notifications')), {
                  userId: rejectTarget.customerId,
                  title: 'Refund request rejected',
                  body: noteText || 'Contact support if you need help with this booking.',
                  type: 'refund',
                  targetScreen: 'bookings',
                  targetId: rejectTarget.bookingId,
                  read: false,
                  createdAt: serverTimestamp(),
                });
                await batch.commit();
                setRejectTarget(null);
                setRejectNote('');
                showToast('Refund rejected & customer notified.', 'info');
              } catch (err) {
                showToast(sanitizeErrorMessage(err), 'error');
              }
            }}
          >
            Confirm reject
          </GlassButton>
        </div>
      </BottomSheet>
    </div>
  );
};

export const AdminNoShowsPage: React.FC<{
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, showToast }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [penalties, setPenalties] = useState<Record<string, PartnerPenalty>>({});
  const [refundsMap, setRefundsMap] = useState<Record<string, RefundRecord>>({});
  const [paymentsMap, setPaymentsMap] = useState<Record<string, PaymentRecord>>({});
  const [activeSosUsers, setActiveSosUsers] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'pending_review' | 'appeals' | 'confirmed' | 'exceptions' | 'all'>('pending_review');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manualRefundTarget, setManualRefundTarget] = useState<{ booking: Booking; refund?: RefundRecord } | null>(null);
  const [manualRefundUtr, setManualRefundUtr] = useState('');
  const [waiveTarget, setWaiveTarget] = useState<{ booking: Booking; penalty?: PartnerPenalty } | null>(null);
  const [waiveNote, setWaiveNote] = useState('');

  useEffect(() => {
    const ignoreErr = () => setLoading(false);
    const u1 = onSnapshot(query(collection(db, 'bookings'), limit(120)), (snap) => {
      setBookings(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) })));
      setLoading(false);
    }, ignoreErr);
    const u2 = onSnapshot(query(collection(db, 'partner_penalties'), limit(100)), (snap) => {
      const map: Record<string, PartnerPenalty> = {};
      snap.docs.forEach((d) => {
        map[d.id] = { id: d.id, ...(d.data() as Omit<PartnerPenalty, 'id'>) };
      });
      setPenalties(map);
    }, () => {});
    const u3 = onSnapshot(query(collection(db, 'refunds'), limit(100)), (snap) => {
      const map: Record<string, RefundRecord> = {};
      snap.docs.forEach((d) => {
        const rec = { id: d.id, ...(d.data() as Omit<RefundRecord, 'id'>) };
        map[rec.bookingId || d.id] = rec;
      });
      setRefundsMap(map);
    }, () => {});
    const u4 = onSnapshot(query(collection(db, 'payments'), limit(100)), (snap) => {
      const map: Record<string, PaymentRecord> = {};
      snap.docs.forEach((d) => {
        map[d.id] = { bookingId: d.id, ...(d.data() as Omit<PaymentRecord, 'bookingId'>) };
      });
      setPaymentsMap(map);
    }, () => {});
    const u5 = onSnapshot(query(collection(db, 'sos_alerts'), limit(50)), (snap) => {
      const uids = new Set<string>();
      snap.docs.forEach((d) => {
        const data = d.data() as { userId?: string; status?: string };
        if (data.status !== 'resolved' && data.userId) uids.add(data.userId);
      });
      setActiveSosUsers(uids);
    }, () => {});
    return () => {
      u1(); u2(); u3(); u4(); u5();
    };
  }, []);

  const enriched = useMemo(() => {
    return bookings
      .map((b) => {
        const hasActiveSos = activeSosUsers.has(b.customerId) || activeSosUsers.has(b.partnerId);
        const eligibility = detectPartnerNoShowEligibility(b, {
          graceMinutes: settings.noShowGraceMinutes,
          hasActiveSos,
        });
        const penalty = penalties[b.id];
        const refund = refundsMap[b.id];
        const payment = paymentsMap[b.id];
        const isPendingReview =
          b.noShowStatus === 'no_show_pending' ||
          (eligibility.eligible && b.noShowStatus !== 'confirmed_no_show' && b.noShowStatus !== 'exception_approved');
        const isAppealed = penalty?.status === 'appealed';
        const isRelevant =
          isPendingReview ||
          Boolean(penalty) ||
          (b.noShowStatus && b.noShowStatus !== 'none') ||
          refund?.refundSource === 'partner_noshow';
        return {
          booking: b,
          hasActiveSos,
          eligibility,
          penalty,
          refund,
          payment,
          isPendingReview,
          isAppealed,
          isRelevant,
        };
      })
      .filter((item) => item.isRelevant);
  }, [bookings, penalties, refundsMap, paymentsMap, activeSosUsers, settings.noShowGraceMinutes]);

  const counts = useMemo(
    () => ({
      pendingReview: enriched.filter((e) => e.isPendingReview).length,
      appeals: enriched.filter((e) => e.isAppealed).length,
      confirmed: enriched.filter((e) => e.booking.noShowStatus === 'confirmed_no_show').length,
      exceptions: enriched.filter((e) => e.booking.noShowStatus === 'exception_approved').length,
      all: enriched.length,
    }),
    [enriched]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((item) => {
      if (filter === 'pending_review' && !item.isPendingReview) return false;
      if (filter === 'appeals' && !item.isAppealed) return false;
      if (filter === 'confirmed' && item.booking.noShowStatus !== 'confirmed_no_show') return false;
      if (filter === 'exceptions' && item.booking.noShowStatus !== 'exception_approved') return false;
      if (!q) return true;
      return `${item.booking.id} ${item.booking.customerName} ${item.booking.partnerName} ${item.booking.meetingPlace} ${item.booking.partnerExplanation || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [enriched, filter, search]);

  const handleConfirmNoShow = async (item: (typeof enriched)[number]) => {
    const b = item.booking;
    if (busyId) return;
    if (b.cancelledBy === 'customer' || b.disputeFrozen || item.hasActiveSos) {
      showToast('Exempt booking (customer cancel, dispute, or active SOS) cannot be penalized.', 'error');
      return;
    }
    if (b.partnerCheckedInAt || b.arrivedPartner) {
      showToast('Partner already checked in for this booking. Review as exception instead.', 'info');
      return;
    }

    setBusyId(b.id);
    try {
      const summary = buildNoShowRefundSummary(b);
      const penaltyAmount = calculatePartnerPenaltyAmount(b, settings);
      const hasPaidCustomer =
        b.paymentStatus === 'approved' ||
        item.payment?.status === 'approved' ||
        b.status === 'confirmed';

      const targetRefundStatus: 'refund_processing' | 'refunded' = 'refund_processing';

      await runTransaction(db, async (tx) => {
        const bRef = doc(db, 'bookings', b.id);
        const rRef = doc(db, 'refunds', b.id);
        const pRef = doc(db, 'payments', b.id);
        const penRef = doc(db, 'partner_penalties', b.id);
        const wRef = doc(db, 'wallets', b.partnerId);

        const [bSnap, rSnap, pSnap, penSnap, wSnap] = await Promise.all([
          tx.get(bRef),
          tx.get(rRef),
          tx.get(pRef),
          tx.get(penRef),
          tx.get(wRef),
        ]);
        if (!bSnap.exists()) throw new Error('Booking no longer exists.');
        const curB = bSnap.data() as Booking;

        const alreadyRefunded = Boolean(curB.refundProcessed || rSnap.exists());
        const alreadyPenalized = Boolean(curB.noShowPenaltyApplied || penSnap.exists());
        const nowMs = Date.now();

        tx.update(bRef, {
          status: 'cancelled',
          cancelledBy: 'partner',
          noShowStatus: 'confirmed_no_show',
          noShowDetectedAt: curB.noShowDetectedAt || nowMs,
          noShowResolvedAt: nowMs,
          noShowReason: curB.noShowReason || item.eligibility.reason || 'Partner missed scheduled outing',
          noShowPenaltyApplied: true,
          refundProcessed: hasPaidCustomer ? true : Boolean(curB.refundProcessed),
          ...(hasPaidCustomer
            ? {
                paymentStatus: targetRefundStatus,
                refunded: false,
              }
            : {}),
          updatedAt: serverTimestamp(),
        });

        if (pSnap.exists() && hasPaidCustomer && !alreadyRefunded) {
          tx.update(pRef, {
            status: targetRefundStatus,
            refunded: false,
            reviewedAt: serverTimestamp(),
          });
        }

        if (hasPaidCustomer && !alreadyRefunded) {
          tx.set(rRef, {
            id: b.id,
            bookingId: b.id,
            customerId: b.customerId,
            customerName: b.customerName,
            partnerId: b.partnerId,
            amountPaid: summary.refundAmount,
            refundAmount: summary.refundAmount,
            refundPercent: 100,
            reason: 'Partner did not attend the scheduled booking (100% refund)',
            status: targetRefundStatus,
            refundSource: 'partner_noshow',
            adminNote: 'Manual UPI refund queued — enter bank/UPI refund UTR once sent',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!alreadyPenalized) {
          tx.set(penRef, {
            id: b.id,
            bookingId: b.id,
            partnerId: b.partnerId,
            partnerName: b.partnerName,
            customerId: b.customerId,
            customerName: b.customerName,
            amount: penaltyAmount,
            reason: 'Missed scheduled booking without valid check-in',
            status: 'applied',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const wData = wSnap.exists() ? wSnap.data() : {};
          const avail = Math.max(0, Number(wData.availableBalance || 0));
          const deductNow = Math.min(avail, penaltyAmount);
          const remainingDue = Math.max(0, penaltyAmount - deductNow);
          const newAvail = Math.max(0, avail - deductNow);
          const newPenaltyDue = Math.max(0, Number(wData.penaltyDueBalance || 0)) + remainingDue;
          const newTotalPenalties = Math.max(0, Number(wData.totalPenalties || 0)) + penaltyAmount;

          tx.set(
            wRef,
            {
              uid: b.partnerId,
              availableBalance: newAvail,
              pendingBalance: Number(wData.pendingBalance || 0),
              totalEarned: Number(wData.totalEarned || 0),
              frozenBalance: Number(wData.frozenBalance || 0),
              penaltyDueBalance: newPenaltyDue,
              totalPenalties: newTotalPenalties,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }

        if (hasPaidCustomer && !alreadyRefunded) {
          tx.set(doc(collection(db, 'notifications')), {
            userId: b.customerId,
            title: 'Full refund initiated',
            body: 'Your partner did not attend the scheduled booking. Your full refund has been initiated.',
            type: 'refund',
            targetScreen: 'bookings',
            targetId: b.id,
            read: false,
            createdAt: serverTimestamp(),
          });
        }

        if (!alreadyPenalized) {
          tx.set(doc(collection(db, 'notifications')), {
            userId: b.partnerId,
            title: 'No-show confirmed & wallet penalty',
            body: `You missed your scheduled booking. Your attendance record requires review (wallet penalty ${formatINR(penaltyAmount)}).`,
            type: 'booking',
            targetScreen: 'partner_wallet',
            targetId: b.id,
            read: false,
            createdAt: serverTimestamp(),
          });
        }

        return { alreadyRefunded, alreadyPenalized };
      });

      await releaseBookingSlots(db, {
        bookingId: b.id,
        partnerId: b.partnerId,
        date: b.date,
        startTime: b.startTime,
        durationHours: b.durationHours,
      }).catch(() => undefined);

      showToast(
        'No-show confirmed, 100% manual UPI refund queued & wallet penalty applied.',
        'success'
      );
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteManualRefund = async () => {
    if (!manualRefundTarget) return;
    const b = manualRefundTarget.booking;
    const utr = manualRefundUtr.trim();
    if (utr.length < 6) {
      showToast('Enter a valid bank/UPI refund transaction reference (min 6 characters).', 'error');
      return;
    }
    setBusyId(b.id);
    try {
      const nowMs = Date.now();
      await runTransaction(db, async (tx) => {
        const bRef = doc(db, 'bookings', b.id);
        const rRef = doc(db, 'refunds', b.id);
        const pRef = doc(db, 'payments', b.id);
        const [pSnap, rSnap] = await Promise.all([tx.get(pRef), tx.get(rRef)]);
        tx.update(bRef, {
          paymentStatus: 'refunded',
          refunded: true,
          refundProcessed: true,
          refundTxnRef: utr,
          refundedAt: nowMs,
          updatedAt: serverTimestamp(),
        });
        if (pSnap.exists()) {
          tx.update(pRef, {
            status: 'refunded',
            refunded: true,
            reviewedAt: serverTimestamp(),
          });
        }
        if (rSnap.exists()) {
          tx.update(rRef, {
            status: 'refunded',
            refundUtr: utr,
            refundTxnRef: utr,
            updatedAt: serverTimestamp(),
          });
        }
        tx.set(doc(collection(db, 'notifications')), {
          userId: b.customerId,
          title: '100% refund completed',
          body: `${formatINR(b.amount)} full refund sent (Ref: ${utr}). Download your refund receipt in Bookings.`,
          type: 'refund',
          targetScreen: 'bookings',
          targetId: b.id,
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      const rec = buildReceiptFromBooking(
        { ...b, refunded: true, refundTxnRef: utr, refundedAt: nowMs },
        {
          receiptId: b.receiptId || buildReceiptId(b.id),
          utrNumber: utr,
          verificationMethod: b.paymentMethod || 'admin_manual_utr',
        },
        'REFUNDED'
      );
      await persistReceiptRecord(rec, b.customerId, b.partnerId).catch(() => undefined);

      setManualRefundTarget(null);
      setManualRefundUtr('');
      showToast('Manual 100% refund marked completed & REFUNDED receipt generated.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveExceptionOrWaive = async () => {
    if (!waiveTarget) return;
    const { booking: b, penalty } = waiveTarget;
    const reason = waiveNote.trim() || 'Approved exception / waived by Admin';
    setBusyId(b.id);
    try {
      await runTransaction(db, async (tx) => {
        const bRef = doc(db, 'bookings', b.id);
        const penRef = doc(db, 'partner_penalties', b.id);
        const wRef = doc(db, 'wallets', b.partnerId);

        const [penSnap, wSnap] = await Promise.all([tx.get(penRef), tx.get(wRef)]);
        tx.update(bRef, {
          noShowStatus: 'exception_approved',
          exceptionApprovedReason: reason,
          noShowResolvedAt: Date.now(),
          updatedAt: serverTimestamp(),
        });

        if (penSnap.exists()) {
          const pData = penSnap.data() as PartnerPenalty;
          if (pData.status !== 'waived') {
            tx.update(penRef, {
              status: 'waived',
              resolvedNote: reason,
              updatedAt: serverTimestamp(),
            });
            const pAmt = Math.max(0, Number(pData.amount || penalty?.amount || 0));
            if (pAmt > 0 && wSnap.exists()) {
              const wData = wSnap.data();
              const curDue = Math.max(0, Number(wData.penaltyDueBalance || 0));
              const reduceDue = Math.min(curDue, pAmt);
              const restoreAvail = Math.max(0, pAmt - reduceDue);
              tx.update(wRef, {
                penaltyDueBalance: Math.max(0, curDue - reduceDue),
                availableBalance: Math.max(0, Number(wData.availableBalance || 0)) + restoreAvail,
                totalPenalties: Math.max(0, Number(wData.totalPenalties || 0) - pAmt),
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        tx.set(doc(collection(db, 'notifications')), {
          userId: b.partnerId,
          title: 'Exception approved & penalty waived',
          body: reason,
          type: 'booking',
          targetScreen: 'partner_wallet',
          targetId: b.id,
          read: false,
          createdAt: serverTimestamp(),
        });
      });
      setWaiveTarget(null);
      setWaiveNote('');
      showToast('Exception approved & any wallet penalty restored.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="No-Shows, Refunds & Penalties"
        subtitle="Verify partner attendance, issue 100% refunds & manage wallet penalty appeals"
        icon={<WarningCircle size={22} weight="duotone" />}
        badge={counts.pendingReview + counts.appeals}
      />

      <AdminSearchPill
        value={search}
        onChange={setSearch}
        placeholder="Search booking, customer, partner, or explanation…"
        resultCount={filtered.length}
      />

      <GlassFilterPills
        layoutId="admin-noshow-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'pending_review', label: 'Needs review', count: counts.pendingReview },
          { id: 'appeals', label: 'Appeals', count: counts.appeals },
          { id: 'confirmed', label: 'Confirmed', count: counts.confirmed },
          { id: 'exceptions', label: 'Exceptions', count: counts.exceptions },
          { id: 'all', label: 'All', count: counts.all },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState
          icon={<CheckCircle size={30} weight="duotone" />}
          subtitle="No partner attendance reviews, no-shows, or penalty appeals in this view."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((item) => {
            const { booking: b, penalty, refund, payment, hasActiveSos, eligibility } = item;
            const pDisp = getPaymentStatusDisplay(b);
            const gpsStatus = b.partnerCheckedInAt
              ? b.partnerCheckInVerified
                ? `Checked in (GPS verified${typeof b.partnerCheckInDistanceMeters === 'number' ? ` · ${b.partnerCheckInDistanceMeters}m` : ''})`
                : b.partnerCheckInLocationDenied
                  ? 'Checked in (GPS permission denied — not auto-penalized)'
                  : 'Checked in (outside spot radius or coords missing)'
              : 'No partner check-in recorded';

            return (
              <div key={b.id} className="liquid-glass-lite admin-rim rounded-[28px] p-4 flex flex-col gap-3 text-xs">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <p className="font-extrabold text-sm text-slate-900 dark:text-white">
                      {b.partnerName} <span className="font-normal opacity-70">→</span> {b.customerName}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-white/70 mt-0.5">
                      {b.date} at {b.startTime} ({b.durationHours} hr) · {b.meetingPlace}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-white/55 mt-0.5">
                      Booking: {b.id}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <StatusChip
                      label={(b.noShowStatus || 'review').replace(/_/g, ' ')}
                      tone={mapStatusToTone(
                        b.noShowStatus === 'exception_approved'
                          ? 'approved'
                          : b.noShowStatus === 'confirmed_no_show'
                            ? 'rejected'
                            : 'pending'
                      )}
                    />
                    <StatusChip label={pDisp.shortBadge} tone={pDisp.tone} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-[18px] bg-white/30 dark:bg-white/6 border border-white/25 dark:border-white/10 p-3 flex flex-col gap-1">
                    <p className="font-bold text-[11px] text-slate-900 dark:text-white">Attendance &amp; GPS Audit</p>
                    <p className="text-[11px] text-slate-700 dark:text-white/80">{gpsStatus}</p>
                    {b.noShowDetectedAt && (
                      <p className="text-[10px] text-slate-500 dark:text-white/55">
                        Detected: {new Date(b.noShowDetectedAt).toLocaleString('en-IN')}
                      </p>
                    )}
                    {b.noShowResolvedAt && (
                      <p className="text-[10px] text-slate-500 dark:text-white/55">
                        Resolved: {new Date(b.noShowResolvedAt).toLocaleString('en-IN')}
                      </p>
                    )}
                    {hasActiveSos && (
                      <span className="text-[10px] font-bold text-rose-500 dark:text-rose-300">
                        Active SOS emergency on account — exempt from no-show penalty
                      </span>
                    )}
                  </div>

                  <div className="rounded-[18px] bg-white/30 dark:bg-white/6 border border-white/25 dark:border-white/10 p-3 flex flex-col gap-1">
                    <p className="font-bold text-[11px] text-slate-900 dark:text-white">100% Refund &amp; Wallet Penalty</p>
                    <p className="text-[11px] text-slate-700 dark:text-white/80 tabular-nums">
                      Booking paid: <strong>{formatINR(b.amount)}</strong> · UPI UTR: {payment?.utrNumber || 'Manual UPI'}
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-white/80 tabular-nums">
                      Refund status: <strong>{refund ? `${refund.status.replace(/_/g, ' ')} (${formatINR(refund.refundAmount)})` : 'Not initiated yet'}</strong>
                      {refund?.refundTxnRef ? ` · Ref: ${refund.refundTxnRef}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-700 dark:text-white/80 tabular-nums">
                      Penalty: <strong>{penalty ? `${formatINR(penalty.amount)} (${penalty.status})` : `${formatINR(calculatePartnerPenaltyAmount(b, settings))} (on confirmation)`}</strong>
                    </p>
                  </div>
                </div>

                {b.partnerExplanation && (
                  <div className="rounded-[18px] bg-indigo-500/12 border border-indigo-400/30 p-3">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-800 dark:text-cyan-200">
                      Partner explanation
                    </p>
                    <p className="text-slate-800 dark:text-white/90 mt-0.5">{b.partnerExplanation}</p>
                  </div>
                )}

                {penalty?.appealReason && (
                  <div className="rounded-[18px] bg-amber-500/15 border border-amber-400/35 p-3">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                      Penalty appeal reason ({penalty.status})
                    </p>
                    <p className="text-slate-900 dark:text-white/90 mt-0.5">{penalty.appealReason}</p>
                  </div>
                )}

                {!eligibility.eligible && b.noShowStatus === 'no_show_pending' && (
                  <p className="text-[11px] text-slate-600 dark:text-white/70">Note: {eligibility.reason}</p>
                )}

                <div className="flex flex-wrap gap-2">
                  {b.noShowStatus !== 'confirmed_no_show' && b.noShowStatus !== 'exception_approved' && (
                    <GlassButton
                      size="sm"
                      variant="danger"
                      disabled={busyId === b.id}
                      asyncState={busyId === b.id ? 'loading' : 'idle'}
                      onClick={() => handleConfirmNoShow(item)}
                    >
                      <XCircle size={15} weight="duotone" /> Confirm No-Show &amp; Refund 100%
                    </GlassButton>
                  )}

                  {refund && refund.status === 'refund_processing' && (
                    <GlassButton
                      size="sm"
                      variant="success"
                      disabled={busyId === b.id}
                      onClick={() => {
                        setManualRefundUtr('');
                        setManualRefundTarget({ booking: b, refund });
                      }}
                    >
                      <CheckCircle size={15} weight="duotone" /> Complete Manual Refund (UTR)
                    </GlassButton>
                  )}

                  {(b.noShowStatus !== 'exception_approved' || (penalty && penalty.status !== 'waived')) && (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      disabled={busyId === b.id}
                      onClick={() => {
                        setWaiveNote('');
                        setWaiveTarget({ booking: b, penalty });
                      }}
                    >
                      <ShieldCheck size={15} weight="duotone" /> {penalty ? 'Waive Penalty & Approve Exception' : 'Approve Exception'}
                    </GlassButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(manualRefundTarget)}
        onClose={() => setManualRefundTarget(null)}
        title="Complete Manual 100% Refund"
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-700 dark:text-white/80">
            After sending <strong>{manualRefundTarget ? formatINR(manualRefundTarget.booking.amount) : ''}</strong> back to{' '}
            <strong>{manualRefundTarget?.booking.customerName}</strong>, enter the bank or UPI Refund UTR to issue their official REFUNDED PDF receipt.
          </p>
          <input
            type="text"
            value={manualRefundUtr}
            onChange={(e) => setManualRefundUtr(e.target.value)}
            placeholder="Refund UTR / Bank Reference (min 6 chars)"
            className="h-12 rounded-2xl liquid-glass-lite px-4 text-sm font-mono text-slate-900 dark:text-white outline-none glass-focus"
          />
          <GlassButton
            fullWidth
            variant="success"
            disabled={busyId === manualRefundTarget?.booking.id}
            onClick={handleCompleteManualRefund}
          >
            Mark Refunded &amp; Notify Customer
          </GlassButton>
        </div>
      </BottomSheet>

      <BottomSheet
        open={Boolean(waiveTarget)}
        onClose={() => setWaiveTarget(null)}
        title={waiveTarget?.penalty ? 'Waive Partner Penalty' : 'Approve Attendance Exception'}
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-700 dark:text-white/80">
            {waiveTarget?.penalty
              ? `Approving waives the ${formatINR(waiveTarget.penalty.amount)} wallet penalty and restores deducted wallet/due balance.`
              : 'Approving clears the no-show flag without penalizing the partner.'}
          </p>
          <textarea
            rows={3}
            value={waiveNote}
            onChange={(e) => setWaiveNote(e.target.value)}
            placeholder="Reason / verified exception note…"
            className="w-full rounded-[22px] liquid-glass-lite p-3.5 text-sm text-slate-900 dark:text-white outline-none glass-focus resize-none"
          />
          <GlassButton
            fullWidth
            gradient="indigo-cyan"
            disabled={busyId === waiveTarget?.booking.id}
            onClick={handleApproveExceptionOrWaive}
          >
            Confirm Exception / Waive
          </GlassButton>
        </div>
      </BottomSheet>
    </div>
  );
};

export const AdminSimpleListPage: React.FC<{
  kind: 'users' | 'sos_reports' | 'active_meets' | 'health' | 'errors';
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ kind, showToast }) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [trips, setTrips] = useState<LiveTrip[]>([]);
  const [logs, setLogs] = useState<ErrorLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [inspectUser, setInspectUser] = useState<UserProfile | null>(null);
  const [userActivityLogs, setUserActivityLogs] = useState<AdminProfileActivityEvent[]>([]);
  const [reapprovalReason, setReapprovalReason] = useState('');
  const [reapprovalBusy, setReapprovalBusy] = useState(false);
  const [sosReplyDrafts, setSosReplyDrafts] = useState<Record<string, string>>({});
  const [sosBusyId, setSosBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!inspectUser) {
      setUserActivityLogs([]);
      return;
    }
    return onSnapshot(
      query(collection(db, 'admin_profile_activity'), limit(100)),
      (snap) => {
        const logsForUser = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AdminProfileActivityEvent, 'id'>) }))
          .filter((ev) => ev.userId === inspectUser.uid)
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setUserActivityLogs(logsForUser.slice(0, 12));
      },
      () => setUserActivityLogs([])
    );
  }, [inspectUser?.uid]);

  useEffect(() => {
    setLoading(true);
    setSearch('');
    setFilter('all');
    if (kind === 'users') {
      return onSnapshot(query(collection(db, 'users'), limit(40)), (s) => {
        setUsers(s.docs.map((d) => d.data() as UserProfile));
        setLoading(false);
      }, () => setLoading(false));
    }
    if (kind === 'sos_reports' || kind === 'health') {
      const u1 = onSnapshot(query(collection(db, 'sos_alerts'), limit(40)), (s) => {
        setSosAlerts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SosAlert, 'id'>) })));
        setLoading(false);
      }, () => setLoading(false));
      const u2 = onSnapshot(query(collection(db, 'reports'), limit(40)), (s) => {
        setReports(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SafetyReport, 'id'>) })));
      }, () => {});
      return () => { u1(); u2(); };
    }
    if (kind === 'active_meets') {
      return onSnapshot(query(collection(db, 'live_trips'), limit(30)), (s) => {
        setTrips(s.docs.map((d) => d.data() as LiveTrip));
        setLoading(false);
      }, () => setLoading(false));
    }
    if (kind === 'errors') {
      return onSnapshot(query(collection(db, 'error_logs'), limit(40)), (s) => {
        setLogs(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ErrorLog, 'id'>) })));
        setLoading(false);
      }, () => setLoading(false));
    }
  }, [kind]);

  if (kind === 'users') {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (filter === 'blocked' && !u.blocked) return false;
      if (filter === 'partners' && u.partnerStatus !== 'approved') return false;
      if (filter === 'pending' && u.partnerStatus !== 'pending') return false;
      if (!q) return true;
      return `${u.displayName} ${u.city || ''} ${u.district || ''} ${u.phone || ''}`.toLowerCase().includes(q);
    });

    const handleRequirePartnerReapproval = async (target: UserProfile) => {
      if (reapprovalBusy) return;
      const cleanReason =
        reapprovalReason.trim().slice(0, 300) ||
        'Admin requested profile and identity reapproval following recent account or listing updates.';
      setReapprovalBusy(true);
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', target.uid), {
          partnerStatus: 'pending',
          updatedAt: serverTimestamp(),
        });
        batch.set(
          doc(db, 'partners', target.uid),
          {
            approved: false,
            available: false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          doc(db, 'partner_verifications', target.uid),
          {
            status: 'pending',
            rejectionReason: cleanReason,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(doc(collection(db, 'notifications')), {
          userId: target.uid,
          title: 'Partner reapproval required',
          body: cleanReason,
          type: 'approval',
          targetScreen: 'partner_verification',
          targetId: target.uid,
          read: false,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setInspectUser((prev) => (prev && prev.uid === target.uid ? { ...prev, partnerStatus: 'pending' } : prev));
        setReapprovalReason('');
        showToast(`${target.displayName} moved to pending reapproval.`, 'info');
      } catch (err) {
        showToast(sanitizeErrorMessage(err), 'error');
      } finally {
        setReapprovalBusy(false);
      }
    };

    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar title="Users & Monitoring" subtitle="Inspect profiles, activity logs, safety blocks & partner reapproval" icon={<Users size={22} weight="duotone" />} badge={users.length} />
        <AdminSearchPill value={search} onChange={setSearch} placeholder="Search name, city, district, or phone…" resultCount={list.length} />
        <GlassFilterPills
          layoutId="admin-users-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All', count: users.length },
            { id: 'partners', label: 'Partners', count: users.filter((u) => u.partnerStatus === 'approved').length },
            { id: 'pending', label: 'Pending KYC', count: users.filter((u) => u.partnerStatus === 'pending').length },
            { id: 'blocked', label: 'Blocked', count: users.filter((u) => u.blocked).length },
          ]}
        />
        {loading ? (
          <AdminSkeletonList />
        ) : list.length === 0 ? (
          <AdminEmptyState icon={<Users size={30} weight="duotone" />} subtitle="Registered members will appear here." />
        ) : (
          <div className="flex flex-col gap-3">
            {list.map((u) => (
              <div key={u.uid} className="admin-glass-surface admin-rim rounded-[28px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{u.displayName}</p>
                    <StatusChip label={u.blocked ? 'blocked' : u.partnerStatus} tone={u.blocked ? 'rejected' : mapStatusToTone(u.partnerStatus)} />
                  </div>
                  <p className="text-slate-600 dark:text-white/70 mt-0.5 truncate">
                    {[u.city, u.district].filter(Boolean).join(', ') || 'Location unset'} · Partner: {u.partnerStatus}
                    {typeof u.ratingCount === 'number' && u.ratingCount > 0 ? ` · ${Number(u.ratingAvg || 0).toFixed(1)}★ (${u.ratingCount})` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setReapprovalReason('');
                      setInspectUser(u);
                    }}
                  >
                    <Eye size={14} weight="duotone" />
                    Inspect
                  </GlassButton>
                  {u.blocked ? (
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await updateDoc(doc(db, 'users', u.uid), { blocked: false });
                          showToast('Unblocked user.', 'info');
                        } catch (err) {
                          showToast(sanitizeErrorMessage(err), 'error');
                        }
                      }}
                    >
                      Unblock
                    </GlassButton>
                  ) : (
                    <div className="w-full sm:w-44 shrink-0">
                      <HoldToConfirm
                        label="Hold to block"
                        plainAltLabel="Block user"
                        onConfirm={async () => {
                          try {
                            await updateDoc(doc(db, 'users', u.uid), { blocked: true });
                            showToast('Blocked user.', 'info');
                          } catch (err) {
                            showToast(sanitizeErrorMessage(err), 'error');
                          }
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <BottomSheet
          open={Boolean(inspectUser)}
          onClose={() => setInspectUser(null)}
          title={inspectUser ? `Inspect: ${inspectUser.displayName}` : 'Member Inspection'}
        >
          {inspectUser && (
            <div className="flex flex-col gap-3.5 text-xs pb-2">
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                    {inspectUser.verifiedName || inspectUser.displayName}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600 dark:text-white/65 truncate">{inspectUser.uid}</p>
                </div>
                <StatusChip
                  label={inspectUser.blocked ? 'blocked' : inspectUser.partnerStatus}
                  tone={inspectUser.blocked ? 'rejected' : mapStatusToTone(inspectUser.partnerStatus)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-2xl liquid-glass p-3">
                  <p className="text-[11px] font-bold text-slate-600 dark:text-white/65">Location &amp; Contact</p>
                  <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                    {[inspectUser.city, inspectUser.district].filter(Boolean).join(', ') || 'Not set'}
                  </p>
                  <p className="text-slate-600 dark:text-white/75 mt-0.5 tabular-nums">
                    Phone: {inspectUser.phone || 'Not provided'}
                  </p>
                </div>
                <div className="rounded-2xl liquid-glass p-3">
                  <p className="text-[11px] font-bold text-slate-600 dark:text-white/65">Emergency Contact (Admin)</p>
                  {inspectUser.emergencyContact?.phone ? (
                    <>
                      <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                        {inspectUser.emergencyContact.name} ({inspectUser.emergencyContact.relation || 'Contact'})
                      </p>
                      <p className="font-mono text-slate-700 dark:text-white/80 tabular-nums">
                        {inspectUser.emergencyContact.phone}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-500 dark:text-white/55 mt-0.5">Not configured</p>
                  )}
                </div>
              </div>

              {inspectUser.partnerStatus === 'approved' && (
                <div className="rounded-2xl bg-amber-500/12 border border-amber-400/40 p-3.5 flex flex-col gap-2.5">
                  <p className="font-extrabold text-amber-900 dark:text-amber-200">
                    Partner Listing Controls · Require Reapproval
                  </p>
                  <p className="text-[11px] text-slate-700 dark:text-white/80">
                    Pauses this partner&apos;s public listing and routes them back to Admin KYC review before going live again.
                  </p>
                  <input
                    type="text"
                    value={reapprovalReason}
                    onChange={(e) => setReapprovalReason(e.target.value)}
                    placeholder="Reason for reapproval (optional)…"
                    className="h-11 min-h-[44px] rounded-2xl bg-white/60 dark:bg-white/10 border border-white/40 dark:border-white/15 px-3.5 text-xs text-slate-900 dark:text-white outline-none glass-focus"
                  />
                  <GlassButton
                    size="sm"
                    variant="danger"
                    asyncState={reapprovalBusy ? 'loading' : 'idle'}
                    onClick={() => handleRequirePartnerReapproval(inspectUser)}
                  >
                    Require Partner Reapproval
                  </GlassButton>
                </div>
              )}

              <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2">
                <p className="font-extrabold text-slate-900 dark:text-white">
                  Recent Activity &amp; Profile Changes ({userActivityLogs.length})
                </p>
                {userActivityLogs.length === 0 ? (
                  <p className="text-slate-500 dark:text-white/60">No logged activity events for this member yet.</p>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto pr-1">
                    {userActivityLogs.map((ev) => (
                      <div key={ev.id} className="rounded-xl bg-white/35 dark:bg-white/6 border border-white/25 dark:border-white/10 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{ev.title}</span>
                          <span className="text-[10px] text-slate-500 dark:text-white/60 shrink-0 tabular-nums">
                            {formatActivityDateTime(ev.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700 dark:text-white/75 mt-0.5">{ev.summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </BottomSheet>
      </div>
    );
  }

  if (kind === 'sos_reports') {
    const q = search.trim().toLowerCase();
    const showSos = filter === 'all' || filter === 'sos';
    const showReports = filter === 'all' || filter === 'reports';
    const filteredSos = sosAlerts.filter(
      (a) =>
        !q ||
        `${a.name} ${a.role} ${a.status} ${a.bookingId || ''} ${a.emergencyNote || ''}`.toLowerCase().includes(q)
    );
    const filteredReports = reports.filter((r) => !q || `${r.reporterName} ${r.reason}`.toLowerCase().includes(q));

    const handleRespondSos = async (alert: SosAlert, resolveAlert: boolean) => {
      const replyText = (sosReplyDrafts[alert.id] || '').trim() || (resolveAlert ? 'Marked safe & resolved by Admin.' : 'Admin safety desk received your alert and is checking in.');
      setSosBusyId(alert.id);
      try {
        const nextStatus = resolveAlert ? 'resolved' : 'seen';
        await updateDoc(doc(db, 'sos_alerts', alert.id), {
          status: nextStatus,
          adminResponse: replyText.slice(0, 400),
          adminRespondedAt: Date.now(),
          ...(resolveAlert ? { resolvedNote: replyText.slice(0, 300) } : {}),
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          userId: alert.userId,
          title: resolveAlert ? 'Safety alert resolved by Admin' : 'Admin safety desk responded',
          body: replyText.slice(0, 280),
          type: 'sos',
          targetScreen: 'emergency',
          targetId: alert.id,
          read: false,
          createdAt: serverTimestamp(),
        });
        setSosReplyDrafts((prev) => ({ ...prev, [alert.id]: '' }));
        showToast(resolveAlert ? 'SOS resolved & user notified.' : 'Response sent to user!', 'success');
      } catch (err) {
        showToast(sanitizeErrorMessage(err), 'error');
      } finally {
        setSosBusyId(null);
      }
    };

    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar
          title="SOS & Reports"
          subtitle="Respond to emergency requests, review locations & resolve safety alerts"
          icon={<Siren size={22} weight="duotone" />}
          badge={sosAlerts.filter((a) => a.status !== 'resolved').length}
        />
        <AdminSearchPill value={search} onChange={setSearch} placeholder="Search alerts, booking IDs, or reports…" />
        <GlassFilterPills
          layoutId="admin-sos-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All', count: sosAlerts.length + reports.length },
            { id: 'sos', label: 'SOS Alerts', count: sosAlerts.length },
            { id: 'reports', label: 'Reports', count: reports.length },
          ]}
        />
        {loading ? (
          <AdminSkeletonList />
        ) : filteredSos.length === 0 && filteredReports.length === 0 ? (
          <AdminEmptyState icon={<Siren size={30} weight="duotone" />} subtitle="No SOS alerts or incident reports right now." />
        ) : (
          <div className="flex flex-col gap-3">
            {showSos && filteredSos.length > 0 && (
              <>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-300 px-1">
                  SOS &amp; Emergency Help Requests ({filteredSos.length})
                </h3>
                {filteredSos.map((a) => {
                  const hasGps = a.lat != null && a.lng != null;
                  const mapUrl = hasGps ? `https://maps.google.com/?q=${a.lat},${a.lng}` : '';
                  return (
                    <div key={a.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex flex-col gap-2.5 text-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                            {a.name} ({a.role}) {a.phone ? `· ${a.phone}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-white/70 mt-0.5">
                            {a.bookingSummary || (a.bookingId ? `Booking #${a.bookingId}` : 'General Safety Alert')}
                          </p>
                        </div>
                        <StatusChip label={a.status} tone={a.status === 'resolved' ? 'approved' : a.status === 'seen' ? 'pending' : 'rejected'} />
                      </div>

                      {a.emergencyNote && (
                        <p className="rounded-xl bg-rose-500/10 border border-rose-400/25 p-2.5 text-slate-800 dark:text-white/90">
                          User note: {a.emergencyNote}
                        </p>
                      )}

                      {a.emergencyContact?.phone && (
                        <p className="text-[11px] text-slate-700 dark:text-white/75">
                          Emergency contact: {a.emergencyContact.name || 'Saved contact'} ({a.emergencyContact.relation || 'Contact'}) ·{' '}
                          <a href={`tel:${a.emergencyContact.phone}`} className="underline font-bold text-indigo-700 dark:text-cyan-300">
                            {a.emergencyContact.phone}
                          </a>
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {hasGps ? (
                          <a
                            href={mapUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 font-bold inline-flex items-center gap-1"
                          >
                            <ArrowSquareOut size={13} weight="bold" /> View GPS ({a.lat!.toFixed(4)}, {a.lng!.toFixed(4)})
                          </a>
                        ) : (
                          <span className="text-slate-500 dark:text-white/55">
                            {a.locationDenied ? 'GPS permission not granted' : 'Location not shared'}
                          </span>
                        )}
                      </div>

                      {a.adminResponse && (
                        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-2.5 text-emerald-900 dark:text-emerald-100">
                          <span className="font-bold">Admin response:</span> {a.adminResponse}
                        </div>
                      )}

                      {a.status !== 'resolved' && (
                        <div className="flex flex-col gap-2 pt-1">
                          <textarea
                            rows={2}
                            maxLength={400}
                            value={sosReplyDrafts[a.id] || ''}
                            onChange={(e) => setSosReplyDrafts((prev) => ({ ...prev, [a.id]: e.target.value }))}
                            placeholder="Write safety instructions or Admin response for this member…"
                            className="w-full rounded-2xl bg-white/45 dark:bg-white/10 border border-white/40 dark:border-white/20 p-2.5 text-xs text-slate-900 dark:text-white outline-none glass-focus resize-none"
                          />
                          <div className="flex flex-wrap gap-2">
                            {a.status === 'active' && (
                              <GlassButton
                                size="sm"
                                variant="secondary"
                                asyncState={sosBusyId === a.id ? 'loading' : 'idle'}
                                onClick={() => handleRespondSos(a, false)}
                              >
                                Send Response (Mark Seen)
                              </GlassButton>
                            )}
                            <GlassButton
                              size="sm"
                              variant="success"
                              asyncState={sosBusyId === a.id ? 'loading' : 'idle'}
                              onClick={() => handleRespondSos(a, true)}
                            >
                              Respond &amp; Resolve
                            </GlassButton>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
            {showReports && filteredReports.length > 0 && (
              <>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300 px-1 mt-1">
                  Safety Reports ({filteredReports.length})
                </h3>
                {filteredReports.map((r) => (
                  <div key={r.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{r.reporterName}</p>
                      <p className="text-slate-700 dark:text-white/80 mt-0.5">{r.reason}</p>
                    </div>
                    <StatusChip label={r.status} tone={mapStatusToTone(r.status)} />
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  if (kind === 'active_meets') {
    const q = search.trim().toLowerCase();
    const list = trips.filter((t) => {
      if (filter === 'live' && !t.active) return false;
      if (filter === 'ended' && t.active) return false;
      if (!q) return true;
      return `${t.meetingPlace} ${t.bookingId}`.toLowerCase().includes(q);
    });
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar title="Active Meets" subtitle="Opted-in live trip tracking sessions" icon={<NavigationArrow size={22} weight="duotone" />} badge={trips.filter((t) => t.active).length} />
        <AdminSearchPill value={search} onChange={setSearch} placeholder="Search meeting place…" resultCount={list.length} />
        <GlassFilterPills
          layoutId="admin-meets-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All', count: trips.length },
            { id: 'live', label: 'Live', count: trips.filter((t) => t.active).length },
            { id: 'ended', label: 'Ended', count: trips.filter((t) => !t.active).length },
          ]}
        />
        {loading ? (
          <AdminSkeletonList />
        ) : list.length === 0 ? (
          <AdminEmptyState icon={<NavigationArrow size={30} weight="duotone" />} subtitle="Live opted-in meets appear here." />
        ) : (
          <div className="flex flex-col gap-2.5">
            {list.map((t) => (
              <div key={t.bookingId} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{t.meetingPlace}</p>
                  <p className="text-slate-600 dark:text-white/65 truncate mt-0.5">{t.bookingId}</p>
                </div>
                <StatusChip label={t.active ? 'Live' : 'Ended'} tone={t.active ? 'approved' : 'neutral'} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (kind === 'health') {
    const activeSos = sosAlerts.filter((a) => a.status !== 'resolved').length;
    const openReports = reports.filter((r) => r.status === 'open').length;
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar title="Health" subtitle="Platform safety & Spark storage posture" icon={<Heartbeat size={22} weight="duotone" />} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="liquid-glass admin-rim rounded-[28px] p-5 bg-gradient-to-br from-rose-500/20 to-transparent">
            <p className="text-xs font-bold text-slate-700 dark:text-white/75">Active SOS</p>
            <p className="text-4xl font-extrabold font-dot text-rose-600 dark:text-rose-300 mt-1">
              <RollingNumber value={activeSos} />
            </p>
          </div>
          <div className="liquid-glass admin-rim rounded-[28px] p-5 bg-gradient-to-br from-amber-500/20 to-transparent">
            <p className="text-xs font-bold text-slate-700 dark:text-white/75">Open reports</p>
            <p className="text-4xl font-extrabold font-dot text-amber-700 dark:text-amber-300 mt-1">
              <RollingNumber value={openReports} />
            </p>
          </div>
          <div className="liquid-glass admin-rim rounded-[28px] p-5 bg-gradient-to-br from-emerald-500/20 to-cyan-500/10">
            <p className="text-xs font-bold text-slate-700 dark:text-white/75">Storage mode</p>
            <p className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 mt-2">
              Spark fallback ready
            </p>
          </div>
        </div>
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const filteredLogs = logs.filter((l) => !q || `${l.source} ${l.message}`.toLowerCase().includes(q));
  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar title="Error Logs" subtitle="Anonymous client errors & diagnostics" icon={<Bug size={22} weight="duotone" />} badge={logs.length} />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search error source or message…" resultCount={filteredLogs.length} />
      {loading ? (
        <AdminSkeletonList />
      ) : filteredLogs.length === 0 ? (
        <AdminEmptyState icon={<Bug size={30} weight="duotone" />} subtitle="Anonymous client errors will appear here." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredLogs.map((l, i) => (
            <div key={l.id || i} className="liquid-glass-lite admin-rim rounded-[26px] p-4 text-xs flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-extrabold text-rose-600 dark:text-rose-300">{l.source}</p>
                <StatusChip label="error" tone="rejected" />
              </div>
              <p className="text-slate-800 dark:text-white/85 break-words">{l.message}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface SelfCheckResult {
  group: string;
  label: string;
  ok: boolean;
  note: string;
  fixHint?: string;
}

export const AdminSelfCheckPage: React.FC<{
  settings: AppSettings;
  adminUid?: string;
  adminEmail?: string;
  alarmModeOn?: boolean;
  wakeLockActive?: boolean;
  onEnableAlerts?: () => void | Promise<void>;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, adminUid, adminEmail, alarmModeOn = false, wakeLockActive = false, onEnableAlerts, showToast }) => {
  const [checks, setChecks] = useState<SelfCheckResult[]>([]);
  const [running, setRunning] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pass' | 'fix'>('all');
  const [search, setSearch] = useState('');
  const [emailTesting, setEmailTesting] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pushTesting, setPushTesting] = useState(false);
  const [sosPushTesting, setSosPushTesting] = useState(false);
  const [sampleQr, setSampleQr] = useState('');

  const runChecks = async () => {
    if (running) return;
    setRunning(true);
    const results: SelfCheckResult[] = [];
    const debug = getFirebaseRuntimeDebug();

    // 1. Every env key (strictly present/missing — NEVER raw values)
    for (const item of getEnvAuditList()) {
      results.push({
        group: 'Environment keys',
        label: item.key,
        ok: item.status === 'present',
        note: `${item.status} (${item.required ? 'required' : 'optional'})`,
        fixHint: item.status === 'missing' ? item.fixHint : undefined,
      });
    }

    // 2. Firebase connection
    const connOk = await testConnection();
    results.push({
      group: 'Firebase & Rules',
      label: 'Firebase server connection',
      ok: connOk,
      note: connOk ? `Connected (${debug.projectId})` : 'Offline or unreachable',
      fixHint: connOk ? undefined : 'Verify firebase-applet-config.json / network access and retry.',
    });

    // 3. Google provider & authorized domain
    const hasGoogle = Boolean(auth.currentUser?.providerData.some((p) => p.providerId === 'google.com'));
    results.push({
      group: 'Firebase & Rules',
      label: 'Google Auth provider & authorized domain',
      ok: debug.domainAuthorized && hasGoogle,
      note: `Domain ${debug.domainAuthorized ? 'authorized' : 'not in default list'} · Signed in via ${hasGoogle ? 'Google' : 'non-Google provider'}`,
      fixHint:
        debug.domainAuthorized && hasGoogle
          ? undefined
          : `Add "${debug.currentDomain}" in Firebase Console → Authentication → Settings → Authorized domains, and enable Google Sign-In.`,
    });

    // 3b. Strict admin identity check (never exposes admin email)
    const adminRecognized = isAdmin(auth.currentUser);
    results.push({
      group: 'Admin & Security Rules',
      label: 'Admin account recognized',
      ok: adminRecognized,
      note: adminRecognized
        ? 'Verified Google account matches configured Admin'
        : 'Current session is not recognized as Admin',
      fixHint: adminRecognized
        ? undefined
        : 'Use Google sign-in with the verified Admin account matching VITE_ADMIN_EMAIL.',
    });

    // 4. Temp Firestore write/read probe
    const uid = adminUid || auth.currentUser?.uid || '';
    const email = adminEmail || auth.currentUser?.email || '';
    if (uid && email) {
      try {
        const ref = doc(db, 'users', uid, 'private', 'selfcheck');
        const token = `ok_${Date.now()}`;
        await withTimeout(
          setDoc(ref, { uid, email, probe: token, updatedAt: serverTimestamp() }, { merge: true }),
          7000,
          'Self-check write'
        );
        const snap = await withTimeout(getDoc(ref), 7000, 'Self-check read');
        const readOk = snap.exists() && snap.data().probe === token;
        results.push({
          group: 'Firebase & Rules',
          label: 'Firestore temp write & read',
          ok: readOk,
          note: readOk ? 'Write/read succeeded' : 'Read returned stale/missing doc',
          fixHint: readOk ? undefined : 'Check Firestore rules and quota in Firebase Console.',
        });
      } catch (err) {
        results.push({
          group: 'Firebase & Rules',
          label: 'Firestore temp write & read',
          ok: false,
          note: sanitizeErrorMessage(err),
          fixHint: 'Ensure Firestore rules are deployed and your Admin email matches VITE_ADMIN_EMAIL.',
        });
      }
    } else {
      results.push({
        group: 'Firebase & Rules',
        label: 'Firestore temp write & read',
        ok: false,
        note: 'No signed-in Admin session',
        fixHint: 'Sign in with the configured Admin Google account.',
      });
    }

    // 5. Non-admin security rule refusal probes
    const probes = await runNonAdminSecurityProbes();
    results.push({
      group: 'Admin & Security Rules',
      label: 'A non-admin read of payments is blocked',
      ok: probes.paymentsReadBlocked,
      note: probes.paymentsReadNote,
      fixHint: probes.paymentsReadBlocked
        ? undefined
        : 'Publish the hardened firestore.rules with isAdmin() guarding /payments.',
    });
    results.push({
      group: 'Admin & Security Rules',
      label: 'A non-admin write to the approval status is blocked',
      ok: probes.approvalWriteBlocked,
      note: probes.approvalWriteNote,
      fixHint: probes.approvalWriteBlocked
        ? undefined
        : 'Publish the hardened firestore.rules so only isAdmin() can write approval status.',
    });

    // 5b. Global default-deny check
    try {
      await withTimeout(getDoc(doc(db, 'forbidden_probe', 'denied')), 7000, 'Forbidden probe');
      results.push({
        group: 'Firebase & Rules',
        label: 'Firestore rules deny unauthorized read',
        ok: false,
        note: 'Forbidden read unexpectedly succeeded!',
        fixHint: 'Deploy firestore.rules immediately so the default deny catch-all is active.',
      });
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err).toLowerCase();
      const denied = msg.includes('permission') || msg.includes('insufficient');
      results.push({
        group: 'Firebase & Rules',
        label: 'Firestore rules deny unauthorized read',
        ok: denied,
        note: denied ? 'Blocked by security rules (expected)' : sanitizeErrorMessage(err),
        fixHint: denied ? undefined : 'Check network connectivity and confirm firestore.rules are deployed.',
      });
    }

    // 6. Partner rate sanity check
    try {
      const snap = await withTimeout(getDocs(query(collection(db, 'partners'), limit(50))), 7000, 'Partner rate audit');
      const outOfBounds = snap.docs.some((d) => {
        const p = d.data() as PartnerListing;
        return p.hourlyRate < settings.minRate || p.hourlyRate > settings.maxRate;
      });
      results.push({
        group: 'Business sanity',
        label: 'Partner rates inside min/max bounds',
        ok: !outOfBounds,
        note: outOfBounds ? 'Found out-of-range listing rate' : `${snap.size} listing(s) verified`,
        fixHint: outOfBounds ? 'Review out-of-range listings or update Admin min/max bounds.' : undefined,
      });
    } catch {
      results.push({
        group: 'Business sanity',
        label: 'Partner rates inside min/max bounds',
        ok: false,
        note: 'Could not read partners collection',
        fixHint: 'Check Firestore connectivity and rules.',
      });
    }

    // 7. Storage + Spark fallback readiness
    results.push({
      group: 'Services',
      label: 'Storage & Spark Firestore fallback',
      ok: true,
      note: debug.storageBucketConfigured
        ? 'Storage bucket present (Firestore fallback ready)'
        : 'Spark mode: Firestore inline/chunk fallback active',
    });

    // 8. App Check & reCAPTCHA
    results.push({
      group: 'Services',
      label: 'App Check / reCAPTCHA v3 loaded',
      ok: appCheckInitialized && isRecaptchaConfigured(),
      note: `App Check: ${appCheckInitialized ? 'active' : 'inactive'} · reCAPTCHA: ${isRecaptchaConfigured() ? 'present' : 'missing'}`,
      fixHint:
        appCheckInitialized && isRecaptchaConfigured()
          ? undefined
          : 'Configure VITE_APP_CHECK_KEY and VITE_RECAPTCHA_SITE_KEY. Keep App Check unenforced until verified.',
    });

    // 9. EmailJS readiness
    results.push({
      group: 'Services',
      label: 'EmailJS SOS backup configured',
      ok: isEmailJsConfigured(),
      note: isEmailJsConfigured() ? 'All 3 EmailJS keys present' : 'Missing one or more EmailJS keys',
      fixHint: isEmailJsConfigured()
        ? undefined
        : 'Set VITE_EMAILJS_SERVICE_ID, VITE_EMAILJS_TEMPLATE_ID, and VITE_EMAILJS_PUBLIC_KEY in .env.',
    });

    // 10. UPI 2-decimal link & QR generation
    const upiRes = await generateUpiQrDataUrl({
      upiId: settings.upiId,
      payeeName: settings.payeeName || 'VeloPal',
      merchantCode: settings.merchantCode,
      paymentProvider: settings.paymentProvider || 'manual_upi',
      receiverVpaStatus: settings.receiverVpaStatus,
      vpaLastError: settings.vpaLastError,
      amount: 1,
      note: 'VeloPal self-check',
    });
    const hasTwoDecimals = Boolean(upiRes.link?.includes('am=1.00'));
    setSampleQr(upiRes.ok ? upiRes.qrDataUrl || '' : '');
    results.push({
      group: 'Services',
      label: 'UPI deep link (2-decimal) & QR generation',
      ok: upiRes.ok && hasTwoDecimals,
      note: upiRes.ok && hasTwoDecimals ? 'Valid link (am=1.00) & QR rendered' : upiRes.error || 'Receiver UPI configuration incomplete',
      fixHint: upiRes.ok ? undefined : 'Set and verify your receiver UPI ID in Admin → Settings.',
    });

    // 11. OpenStreetMap tile reachability probe
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      await fetch('https://tile.openstreetmap.org/12/2960/1899.png', {
        mode: 'no-cors',
        signal: ctrl.signal,
      });
      clearTimeout(t);
      results.push({
        group: 'Services',
        label: 'OpenStreetMap map tiles reachable',
        ok: true,
        note: 'Tile host responded',
      });
    } catch {
      results.push({
        group: 'Services',
        label: 'OpenStreetMap map tiles reachable',
        ok: false,
        note: 'Tile probe failed or blocked offline',
        fixHint: 'Check internet access / CSP img-src allows https://*.tile.openstreetmap.org.',
      });
    }

    // 12. Device permission states
    const permNames: Array<{ key: 'camera' | 'microphone' | 'geolocation' | 'notifications'; label: string }> = [
      { key: 'camera', label: 'Camera permission' },
      { key: 'microphone', label: 'Microphone permission' },
      { key: 'geolocation', label: 'Location permission' },
      { key: 'notifications', label: 'Notifications permission' },
    ];
    for (const p of permNames) {
      const state = await queryPermissionStatus(p.key);
      results.push({
        group: 'Device permissions',
        label: p.label,
        ok: state === 'granted',
        note: state,
        fixHint:
          state === 'granted'
            ? undefined
            : `Allow ${p.label.replace(' permission', '')} in your browser site settings if testing KYC/SOS/live tracking.`,
      });
    }

    // 13. Push notifications, SW, FCM token, VAPID key & audio unlock
    const swStatus = await getRegisteredSwStatus();
    results.push({
      group: 'Push & Audio',
      label: 'Service worker registered',
      ok: swStatus.registered,
      note: swStatus.registered ? `Active (${swStatus.scope || '/'})` : 'Not registered yet',
      fixHint: swStatus.registered ? undefined : 'Reload the page on HTTPS or localhost so /sw.js can register.',
    });

    const vapidPresent = ENV_STATUS_MAP.VITE_FIREBASE_VAPID_KEY === 'present';
    results.push({
      group: 'Push & Audio',
      label: 'VITE_FIREBASE_VAPID_KEY present',
      ok: vapidPresent,
      note: vapidPresent ? 'present (optional for in-app alerts)' : 'missing (required for background FCM push)',
      fixHint: vapidPresent
        ? undefined
        : 'Firebase Console → Project settings → Cloud Messaging → Web Push certificates → Generate key pair.',
    });

    const fcmSaved = uid ? await hasSavedDeviceToken(uid) : false;
    results.push({
      group: 'Push & Audio',
      label: 'FCM token saved for Admin device',
      ok: fcmSaved,
      note: fcmSaved ? 'Token saved in users/{uid}/devices' : 'No token saved yet',
      fixHint: fcmSaved
        ? undefined
        : 'Set VITE_FIREBASE_VAPID_KEY, allow Notifications in Permissions Center, then refresh.',
    });

    const audioReady = isAudioUnlocked();
    results.push({
      group: 'Push & Audio',
      label: 'Notification audio unlocked',
      ok: audioReady,
      note: audioReady ? 'Web Audio API ready for cute sounds & SOS siren' : 'Waiting for first tap/gesture',
      fixHint: audioReady ? undefined : 'Tap "Send test SOS push to me" or anywhere on the page to unlock audio.',
    });

    const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    results.push({
      group: 'Push & Audio',
      label: 'Wake Lock active / ready',
      ok: Boolean(wakeLockActive) || (alarmModeOn && wakeLockSupported),
      note: wakeLockActive
        ? 'Wake Lock active — screen stays awake while tab is open'
        : wakeLockSupported
        ? 'Ready (turn on "Alarm mode on" on Admin Panel to keep screen awake)'
        : 'Browser lacks Screen Wake Lock API',
      fixHint: wakeLockActive ? undefined : 'Enable "Alarm mode on" on Admin Panel while monitoring live emergencies.',
    });

    // 14. Floating SOS strict contextual visibility audit
    const sosEl =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-testid="floating-sos-button"]') as HTMLElement | null)
        : null;
    const homeOk = shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind: 'none' });
    const activeOk = shouldShowFloatingSos({ activeTab: 'bookings', subPage: 'live_tracking', modalKind: 'none' });
    const suppressedOk =
      !shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind: 'partner_profile' }) &&
      !shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind: 'booking_form' }) &&
      !shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind: 'payment' }) &&
      !shouldShowFloatingSos({ activeTab: 'home', subPage: null, modalKind: 'confirmation' }) &&
      !shouldShowFloatingSos({ activeTab: 'search', subPage: null, modalKind: 'none' }) &&
      !sosEl;
    const sosAudit = auditFloatingSosCoverage(
      [...(homeOk ? ['Home'] : []), ...(activeOk ? ['ActiveBooking'] : [])],
      !suppressedOk
    );
    results.push({
      group: 'Safety & SOS',
      label: 'Floating SOS visible only on Home & Active Booking (hidden on Search, Profile & booking popups)',
      ok: sosAudit.ok,
      note: sosAudit.ok
        ? `Strict visibility active (${sosAudit.covered.join(' + ')}); hidden on Admin, Search & modals`
        : !suppressedOk
        ? 'Floating SOS appeared unexpectedly on a suppressed screen or popup'
        : `Missing floating SOS on: ${sosAudit.missing.join(', ')}`,
      fixHint: sosAudit.ok
        ? undefined
        : 'Route Floating SOS visibility strictly through shouldShowFloatingSos in App.tsx.',
    });

    setChecks(results);
    setRunning(false);
  };

  useEffect(() => {
    void runChecks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendTestEmail = async () => {
    if (emailTesting) return;
    setEmailTesting(true);
    const res = await sendTestEmail();
    setEmailTestResult(res);
    setEmailTesting(false);
    showToast(res.message, res.ok ? 'success' : 'error');
  };

  const passCount = checks.filter((c) => c.ok).length;
  const failCount = checks.length - passCount;
  const q = search.trim().toLowerCase();
  const visible = checks.filter((c) => {
    if (filter === 'pass' && !c.ok) return false;
    if (filter === 'fix' && c.ok) return false;
    if (!q) return true;
    return `${c.group} ${c.label} ${c.note}`.toLowerCase().includes(q);
  });

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="System Self-check"
        subtitle="Audit env keys, rules, UPI, maps & device permissions"
        icon={<CheckSquare size={22} weight="duotone" />}
        action={
          <div className="flex flex-wrap gap-2">
            <GlassButton size="sm" gradient="indigo-cyan" asyncState={running ? 'loading' : 'idle'} onClick={runChecks}>
              Run all checks
            </GlassButton>
            <GlassButton size="sm" variant="secondary" asyncState={emailTesting ? 'loading' : 'idle'} onClick={handleSendTestEmail}>
              Send test email
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              asyncState={pushTesting ? 'loading' : 'idle'}
              onClick={async () => {
                if (!adminUid) return;
                setPushTesting(true);
                try {
                  await unlockAudio();
                  const copy = buildLocalizedPushCopy('test_push', 'en');
                  playNotificationSound(undefined, undefined, false);
                  await showSystemNotification(copy.title, copy.body, {
                    tag: 'vp-admin-test',
                    targetScreen: 'admin_self_check',
                  });
                  await createAppNotification({ userId: adminUid, event: 'test_push' });
                  showToast('Test push & cute sound triggered!', 'success');
                  void runChecks();
                } finally {
                  setPushTesting(false);
                }
              }}
            >
              Send test push to me
            </GlassButton>
            <GlassButton
              size="sm"
              variant="danger"
              data-testid="test-sos-push-btn"
              asyncState={sosPushTesting ? 'loading' : 'idle'}
              onClick={async () => {
                if (!adminUid) return;
                setSosPushTesting(true);
                try {
                  await unlockAudio();
                  await onEnableAlerts?.();
                  playSosSiren(2000, false);
                  await showSystemNotification(
                    'SOS EMERGENCY',
                    'Self-check test SOS push — tap to open SOS overlay.',
                    {
                      tag: 'vp-sos-selfcheck',
                      isSos: true,
                      targetScreen: 'admin_sos_reports',
                      targetId: 'selfcheck',
                    }
                  );
                  await createAppNotification({
                    userId: adminUid,
                    event: 'sos_alert',
                    targetId: 'selfcheck',
                    customTitle: 'SOS EMERGENCY',
                    customBody: 'Self-check test SOS push — high-priority alert verified.',
                  });
                  showToast('Test SOS push & emergency siren triggered!', 'success');
                  void runChecks();
                } finally {
                  setSosPushTesting(false);
                }
              }}
            >
              Send test SOS push to me
            </GlassButton>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3">
        <div className="liquid-glass-lite admin-rim rounded-[26px] p-4 bg-gradient-to-br from-emerald-500/20 to-transparent">
          <p className="text-xs font-bold text-slate-700 dark:text-white/75">Passing</p>
          <p className="text-3xl font-extrabold font-dot text-emerald-700 dark:text-emerald-300 mt-0.5">
            <RollingNumber value={passCount} />
          </p>
        </div>
        <div className="liquid-glass-lite admin-rim rounded-[26px] p-4 bg-gradient-to-br from-rose-500/20 to-transparent">
          <p className="text-xs font-bold text-slate-700 dark:text-white/75">Need attention</p>
          <p className="text-3xl font-extrabold font-dot text-rose-600 dark:text-rose-300 mt-0.5">
            <RollingNumber value={failCount} />
          </p>
        </div>
      </div>

      <div
        data-testid="honest-browser-alarm-notice"
        className="liquid-glass-lite admin-rim rounded-[26px] p-4 border border-amber-400/45 bg-amber-400/12 text-xs flex flex-col gap-1.5"
      >
        <p className="font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
          <WarningCircle size={17} weight="duotone" className="shrink-0" />
          Honest Browser &amp; Device Alarm Notice
        </p>
        <p className="text-slate-700 dark:text-white/85 leading-relaxed font-semibold">
          {HONEST_BROWSER_ALARM_NOTICE}
        </p>
        {detectIsIOS() && (
          <p className="text-slate-700 dark:text-white/80 leading-relaxed">
            {IOS_PUSH_SOUND_NOTICE}
          </p>
        )}
      </div>

      {emailTestResult && (
        <div className="liquid-glass-lite admin-rim rounded-[24px] p-3.5 text-xs flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-800 dark:text-white/90">{emailTestResult.message}</span>
          <StatusChip label={emailTestResult.ok ? 'SENT' : 'FAILED'} tone={emailTestResult.ok ? 'approved' : 'rejected'} />
        </div>
      )}

      {sampleQr && (
        <div className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-center gap-3 text-xs">
          <img src={sampleQr} alt="Sample ₹1.00 UPI check QR" className="w-16 h-16 rounded-2xl bg-white p-1 shrink-0 shadow" />
          <div>
            <p className="font-extrabold text-sm text-slate-900 dark:text-white">UPI ₹1.00 QR Preview</p>
            <p className="text-slate-600 dark:text-white/70">Generated via validated 2-decimal helper (am=1.00).</p>
          </div>
        </div>
      )}

      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search checks…" resultCount={visible.length} />
      <GlassFilterPills
        layoutId="admin-selfcheck-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: 'All', count: checks.length },
          { id: 'pass', label: 'Pass', count: passCount },
          { id: 'fix', label: 'Fix', count: failCount },
        ]}
      />

      {running && checks.length === 0 ? (
        <AdminSkeletonList count={4} />
      ) : visible.length === 0 ? (
        <AdminEmptyState icon={<ShieldCheck size={30} weight="duotone" />} subtitle="No checks match your current filter." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {visible.map((c) => (
            <div key={`${c.group}-${c.label}`} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex flex-col gap-2 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-cyan-300">
                    {c.group}
                  </p>
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white break-words">{c.label}</p>
                  <p className="text-slate-600 dark:text-white/70 mt-0.5">{c.note}</p>
                </div>
                <StatusChip label={c.ok ? 'Pass' : 'Fix'} tone={c.ok ? 'approved' : 'rejected'} />
              </div>
              {!c.ok && c.fixHint && (
                <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 bg-amber-400/18 border border-amber-400/35 rounded-2xl px-3 py-2 flex items-start gap-1.5">
                  <WarningCircle size={15} weight="duotone" className="shrink-0 mt-0.5" />
                  <span>Fix: {c.fixHint}</span>
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminReceiptsPage: React.FC<{
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ showToast }) => {
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'PAID' | 'REFUNDED'>('all');

  useEffect(() => {
    return onSnapshot(query(collection(db, 'receipts'), limit(80)), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReceiptRecord, 'id'>) }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setReceipts(list);
      setLoading(false);
    }, () => {
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receipts.filter((r) => {
      if (filter !== 'all' && r.paymentStatus !== filter) return false;
      if (!q) return true;
      return `${r.id} ${r.bookingId} ${r.customerName} ${r.partnerName} ${r.transactionRef}`.toLowerCase().includes(q);
    });
  }, [receipts, filter, search]);

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Payment Receipts"
        subtitle="Official PDF receipts generated automatically upon verified payment"
        icon={<Receipt size={22} weight="duotone" />}
        badge={receipts.length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search receipt ID, member, or UTR…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-receipts-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: 'All', count: receipts.length },
          { id: 'PAID', label: 'Paid', count: receipts.filter((r) => r.paymentStatus === 'PAID').length },
          { id: 'REFUNDED', label: 'Refunded', count: receipts.filter((r) => r.paymentStatus === 'REFUNDED').length },
        ]}
      />
      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<Receipt size={30} weight="duotone" />} subtitle="Verified payment receipts will appear here." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((r) => (
            <div key={r.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                  {r.customerName} → {r.partnerName}
                </p>
                <p className="text-slate-600 dark:text-white/70 truncate mt-0.5 tabular-nums">
                  <span className="font-mono font-bold">{r.id}</span> · {formatINR(r.amount)} · {r.outingDate}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <GlassButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    downloadReceiptPdf({
                      receiptId: r.id,
                      bookingId: r.bookingId,
                      customerName: r.customerName,
                      partnerName: r.partnerName,
                      activity: String(r.activity),
                      outingDate: r.outingDate,
                      outingStartTime: r.outingStartTime,
                      durationHours: r.durationHours,
                      meetingPlace: r.meetingPlace,
                      city: r.city,
                      district: r.district,
                      amount: r.amount,
                      platformFee: r.platformFee,
                      partnerEarning: r.partnerEarning,
                      paymentStatus: r.paymentStatus,
                      transactionRef: r.transactionRef,
                      verificationMethod: r.verificationMethod,
                      upiIdUsed: r.upiIdUsed,
                      issuedAtIso: r.issuedAtIso,
                    });
                    showToast(`Downloaded ${r.id}.pdf`, 'success');
                  }}
                >
                  <DownloadSimple size={14} weight="bold" />
                  PDF
                </GlassButton>
                <StatusChip label={r.paymentStatus} tone={r.paymentStatus === 'PAID' ? 'approved' : 'pending'} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminNotificationsPage: React.FC<{
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ showToast }) => {
  const [notifs, setNotifs] = useState<AppNotification[]>([]);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'payment' | 'booking' | 'partner' | 'call' | 'fun' | 'refund'>('all');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annCategory, setAnnCategory] = useState<PlatformAnnouncement['category']>('announcement');
  const [annDistrict, setAnnDistrict] = useState('');
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'notifications'), limit(100)), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setNotifs(list);
      setLoading(false);
    }, () => {
      setLoading(false);
    });
    const u2 = onSnapshot(query(collection(db, 'announcements'), limit(20)), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformAnnouncement, 'id'>) }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setAnnouncements(list);
    }, () => {});
    return () => {
      u1();
      u2();
    };
  }, []);

  const handlePublishAnnouncement = async () => {
    const cleanTitle = annTitle.trim();
    const cleanBody = annBody.trim();
    if (cleanTitle.length < 3 || cleanBody.length < 6) {
      showToast('Enter an announcement title and message body.', 'error');
      return;
    }
    setPublishing(true);
    try {
      const targetDistrictClean = annDistrict.trim();
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(80)));
      const matchingUsers = usersSnap.docs.filter((d) => {
        const u = d.data() as UserProfile;
        if (u.blocked) return false;
        if (u.notificationPrefs?.funUpdates === false) return false;
        if (
          targetDistrictClean &&
          (u.district || '').trim().toLowerCase() !== targetDistrictClean.toLowerCase()
        ) {
          return false;
        }
        return true;
      });

      const annRef = await addDoc(collection(db, 'announcements'), {
        title: cleanTitle.slice(0, 120),
        body: cleanBody.slice(0, 300),
        category: annCategory,
        targetDistrict: targetDistrictClean || '',
        sentCount: matchingUsers.length,
        createdBy: auth.currentUser?.uid || 'admin',
        createdAt: serverTimestamp(),
      });

      if (matchingUsers.length > 0) {
        const batch = writeBatch(db);
        matchingUsers.slice(0, 80).forEach((uDoc) => {
          batch.set(doc(collection(db, 'notifications')), {
            userId: uDoc.id,
            title: cleanTitle.slice(0, 120),
            body: cleanBody.slice(0, 300),
            type: 'fun',
            targetScreen: 'home',
            targetId: annRef.id,
            read: false,
            createdAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }

      setAnnTitle('');
      setAnnBody('');
      setAnnDistrict('');
      showToast(
        `Broadcast published & delivered to ${matchingUsers.length} user${matchingUsers.length === 1 ? '' : 's'}!`,
        'success'
      );
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setPublishing(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifs.filter((n) => {
      if (filter === 'unread' && n.read) return false;
      if (filter !== 'all' && filter !== 'unread' && n.type !== filter) return false;
      if (!q) return true;
      return `${n.title} ${n.body} ${n.type} ${n.userId}`.toLowerCase().includes(q);
    });
  }, [notifs, filter, search]);

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Platform Notifications"
        subtitle="Publish VeloPal updates & audit live payment, booking, smart & call alerts"
        icon={<BellRinging size={22} weight="duotone" />}
        badge={notifs.filter((n) => !n.read).length}
      />

      <div className="liquid-glass admin-rim rounded-[28px] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkle size={18} weight="duotone" className="text-indigo-600 dark:text-cyan-300" />
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
              Broadcast VeloPal Update / Announcement
            </h3>
          </div>
          <span className="text-[11px] text-slate-600 dark:text-white/65">Respects user notification opt-ins &amp; quiet hours</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            maxLength={120}
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="Title (e.g. Weekend Coffee Hangouts Live!)"
            className="h-11 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-3.5 text-xs font-semibold text-slate-900 dark:text-white outline-none glass-focus"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={annCategory}
              onChange={(e) => setAnnCategory(e.target.value as PlatformAnnouncement['category'])}
              className="h-11 rounded-2xl bg-white/45 dark:bg-slate-900/70 border border-white/45 dark:border-white/20 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none"
            >
              <option value="announcement">Announcement</option>
              <option value="feature">New Feature</option>
              <option value="event">City Event</option>
              <option value="partner_update">Partner Update</option>
            </select>
            <select
              value={annDistrict}
              onChange={(e) => setAnnDistrict(e.target.value)}
              className="h-11 rounded-2xl bg-white/45 dark:bg-slate-900/70 border border-white/45 dark:border-white/20 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none"
            >
              <option value="">All Tamil Nadu</option>
              {TAMIL_NADU_DISTRICTS.map((d) => (
                <option key={d.district} value={d.district}>{d.district}</option>
              ))}
            </select>
          </div>
        </div>

        <textarea
          rows={2}
          maxLength={300}
          value={annBody}
          onChange={(e) => setAnnBody(e.target.value)}
          placeholder="Message body sent to users…"
          className="w-full rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 p-3 text-xs text-slate-900 dark:text-white outline-none glass-focus resize-none"
        />

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] text-slate-600 dark:text-white/65">
            {announcements.length} recent broadcast{announcements.length === 1 ? '' : 's'}
          </span>
          <GlassButton
            size="sm"
            gradient="indigo-cyan"
            asyncState={publishing ? 'loading' : 'idle'}
            onClick={handlePublishAnnouncement}
          >
            Publish announcement
          </GlassButton>
        </div>

        {announcements.length > 0 && (
          <div className="pt-2 border-t border-white/20 flex flex-col gap-1.5">
            {announcements.slice(0, 3).map((a) => (
              <div key={a.id} className="text-[11px] flex items-center justify-between gap-2 text-slate-700 dark:text-white/80">
                <span className="truncate">
                  <strong>{a.title}</strong> — {a.body}
                </span>
                <span className="shrink-0 opacity-70">
                  {a.targetDistrict || 'All TN'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search title, body, or UID…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-notifs-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: 'All', count: notifs.length },
          { id: 'unread', label: 'Unread', count: notifs.filter((n) => !n.read).length },
          { id: 'payment', label: 'Payments', count: notifs.filter((n) => n.type === 'payment').length },
          { id: 'booking', label: 'Bookings', count: notifs.filter((n) => n.type === 'booking').length },
          { id: 'refund', label: 'Refunds', count: notifs.filter((n) => n.type === 'refund').length },
          { id: 'partner', label: 'Nearby', count: notifs.filter((n) => n.type === 'partner').length },
          { id: 'fun', label: 'Fun', count: notifs.filter((n) => n.type === 'fun').length },
          { id: 'call', label: 'Calls', count: notifs.filter((n) => n.type === 'call').length },
        ]}
      />
      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<BellRinging size={30} weight="duotone" />} subtitle="Dispatched user notifications appear here." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((n) => (
            <div key={n.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-start justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {!n.read && <span className="w-2 h-2 rounded-full bg-cyan-400 shrink-0" />}
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white">{n.title}</p>
                  <StatusChip label={n.type} tone={mapStatusToTone(n.type === 'payment' ? 'approved' : 'pending')} />
                </div>
                <p className="text-slate-700 dark:text-white/80 mt-1">{n.body}</p>
                <p className="font-mono text-[10px] text-slate-500 dark:text-white/55 mt-1 truncate">
                  User: {n.userId} · {formatActivityDateTime(n.createdAt)}
                </p>
              </div>
              {!n.read && (
                <GlassButton
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await updateDoc(doc(db, 'notifications', n.id), { read: true });
                      showToast('Marked notification read.', 'info');
                    } catch (err) {
                      showToast(sanitizeErrorMessage(err), 'error');
                    }
                  }}
                >
                  Read
                </GlassButton>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminSettingsPage: React.FC<{
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, showToast }) => {
  const [upiId, setUpiId] = useState(settings.upiId || '');
  const [payeeName, setPayeeName] = useState(settings.payeeName || 'VeloPal');
  const [merchantCode, setMerchantCode] = useState(settings.merchantCode || '');
  const [paymentProvider, setPaymentProvider] = useState<PaymentProviderId>(settings.paymentProvider || 'manual_upi');
  const [vpaStatus, setVpaStatus] = useState<ReceiverVpaStatus>(settings.receiverVpaStatus || 'unconfigured');
  const [vpaLastError, setVpaLastError] = useState(settings.vpaLastError || '');
  const [verifyingVpa, setVerifyingVpa] = useState(false);
  const [minRate, setMinRate] = useState(settings.minRate);
  const [maxRate, setMaxRate] = useState(settings.maxRate);
  const [noShowGraceMinutes, setNoShowGraceMinutes] = useState(settings.noShowGraceMinutes ?? 15);
  const [noShowPenaltyAmount, setNoShowPenaltyAmount] = useState(settings.noShowPenaltyAmount ?? 200);
  const [platformFeeEnabled, setPlatformFeeEnabled] = useState(settings.platformFeeEnabled !== false);
  const [commissionPercent, setCommissionPercent] = useState(settings.commissionPercent ?? 15);
  const [fixedPlatformFee, setFixedPlatformFee] = useState(settings.fixedPlatformFee ?? 0);
  const [savingFees, setSavingFees] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<GlassButtonAsyncState>('idle');

  // Keep form synced when live Firestore settings arrive (without clobbering active edits)
  useEffect(() => {
    if (dirty) return;
    setUpiId(settings.upiId || '');
    setPayeeName(settings.payeeName || 'VeloPal');
    setMerchantCode(settings.merchantCode || '');
    setPaymentProvider(settings.paymentProvider || 'manual_upi');
    setVpaStatus(settings.receiverVpaStatus || (settings.upiId ? 'format_valid_unverified' : 'unconfigured'));
    setVpaLastError(settings.vpaLastError || '');
    setMinRate(settings.minRate);
    setMaxRate(settings.maxRate);
    setNoShowGraceMinutes(settings.noShowGraceMinutes ?? 15);
    setNoShowPenaltyAmount(settings.noShowPenaltyAmount ?? 200);
    setPlatformFeeEnabled(settings.platformFeeEnabled !== false);
    setCommissionPercent(settings.commissionPercent ?? 15);
    setFixedPlatformFee(settings.fixedPlatformFee ?? 0);
  }, [
    settings.upiId,
    settings.payeeName,
    settings.merchantCode,
    settings.paymentProvider,
    settings.receiverVpaStatus,
    settings.vpaLastError,
    settings.minRate,
    settings.maxRate,
    settings.noShowGraceMinutes,
    settings.noShowPenaltyAmount,
    settings.platformFeeEnabled,
    settings.commissionPercent,
    settings.fixedPlatformFee,
    dirty,
  ]);

  const providerConfig = getPaymentProviderConfig(paymentProvider);

  const upiValidation = useMemo(() => {
    const clean = upiId.trim();
    if (!clean) {
      return {
        ok: false as const,
        error: providerConfig.requiresMerchantUpi
          ? 'Enter your official merchant UPI ID (expected name@bank).'
          : 'Enter your Admin-configured UPI ID (expected name@bank).',
      };
    }
    if (isMissingOrPlaceholder(clean)) {
      return { ok: false as const, error: 'Placeholder UPI IDs cannot be saved. Enter your real UPI ID.' };
    }
    return validateReceiverVpaDetailed(clean, { merchantCode, paymentProvider });
  }, [upiId, merchantCode, paymentProvider, providerConfig.requiresMerchantUpi]);

  const mccValidation = useMemo(() => validateMerchantCode(merchantCode), [merchantCode]);

  const handleVerifyVpa = async () => {
    const clean = upiId.trim();
    if (!clean || isMissingOrPlaceholder(clean)) {
      showToast('Enter a valid non-placeholder receiver UPI VPA first.', 'error');
      return;
    }
    if (!mccValidation.ok) {
      showToast(mccValidation.error || 'Merchant Category Code must be 4 digits.', 'error');
      return;
    }
    if (providerConfig.requiresMerchantCode && !mccValidation.normalized) {
      showToast('Strict Merchant UPI Gateway requires a 4-digit Merchant Category Code (mc).', 'error');
      return;
    }
    setVerifyingVpa(true);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : undefined;
      const result = await validateReceiverVpaViaApi(clean, mccValidation.normalized, token, paymentProvider);
      setVpaStatus(result.status);
      setVpaLastError(result.ok ? '' : result.message || '');
      if (result.ok) {
        showToast(
          result.status === 'verified_merchant'
            ? `Receiver VPA verified: ${result.vpa}`
            : `VPA checked (${result.vpa}): ${result.message}`,
          result.status === 'verified_merchant' || paymentProvider === 'manual_upi' ? 'success' : 'info'
        );
      } else {
        showToast(result.message || 'Receiver VPA is unsupported for this payment provider.', 'error');
      }
    } finally {
      setVerifyingVpa(false);
    }
  };

  const handleClearUpi = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'settings', 'platform'),
        {
          upiId: '',
          merchantCode: '',
          receiverVpaStatus: 'unconfigured',
          vpaLastError: 'Receiver UPI ID cleared by Admin. Configure a valid UPI ID before accepting UPI payments.',
          vpaVerifiedAt: '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setUpiId('');
      setMerchantCode('');
      setVpaStatus('unconfigured');
      setVpaLastError('');
      setDirty(false);
      setConfirmed(false);
      showToast('Old receiver UPI ID cleared. Payments paused until a new UPI ID is saved.', 'info');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    if (!auth.currentUser) {
      showToast('Please sign in with the Admin account to save settings.', 'error');
      return;
    }
    const cleanUpi = upiId.trim();
    const cleanPayee = (payeeName || '').trim().slice(0, 60) || 'VeloPal';
    if (isMissingOrPlaceholder(cleanUpi)) {
      showToast('Enter a real, non-placeholder UPI ID (expected name@bank).', 'error');
      return;
    }
    if (!mccValidation.ok) {
      showToast(mccValidation.error || 'Merchant Category Code must be 4 digits.', 'error');
      return;
    }
    const check = validateReceiverVpaDetailed(cleanUpi, {
      merchantCode: mccValidation.normalized,
      paymentProvider,
    });
    if (!check.ok) {
      showToast(check.error || 'Receiver VPA format is invalid.', 'error');
      return;
    }
    const token = await auth.currentUser.getIdToken();
    const serverCheck = await validateReceiverVpaViaApi(
      check.normalized,
      mccValidation.normalized,
      token,
      paymentProvider
    );
    if (!serverCheck.ok) {
      setVpaStatus('unsupported');
      setVpaLastError(serverCheck.message || 'Receiver VPA not supported.');
      showToast(serverCheck.message || 'Receiver VPA is unsupported.', 'error');
      return;
    }
    const safeMin = Math.max(100, Math.round(Number(minRate) || 100));
    const safeMax = Math.round(Number(maxRate) || safeMin + 100);
    if (safeMax <= safeMin || safeMax > 50000) {
      showToast('Max hourly rate must be higher than min rate (up to ₹50,000).', 'error');
      return;
    }
    const safeGrace = Math.max(5, Math.min(120, Math.round(Number(noShowGraceMinutes) || 15)));
    const safePenalty = Math.max(50, Math.min(5000, Math.round(Number(noShowPenaltyAmount) || 200)));
    const normalizedFees = normalizePlatformFeeConfig({
      platformFeeEnabled,
      commissionPercent,
      fixedPlatformFee,
    });
    if (!confirmed) {
      showToast('Tick confirmation before updating UPI settings.', 'info');
      return;
    }
    setSaving(true);
    setSaveState('loading');
    try {
      const verifiedAtIso = new Date().toISOString();
      const log = [
        {
          upiId: check.normalized,
          payeeName: cleanPayee,
          merchantCode: mccValidation.normalized,
          changedAt: verifiedAtIso,
        },
        ...(settings.upiChangeLog || []),
      ].slice(0, 10);
      await setDoc(doc(db, 'settings', 'platform'), {
        upiId: check.normalized,
        payeeName: cleanPayee,
        merchantCode: mccValidation.normalized,
        paymentProvider,
        receiverVpaStatus: serverCheck.status,
        vpaVerifiedAt: verifiedAtIso,
        vpaLastError: check.advisory || '',
        minRate: safeMin,
        maxRate: safeMax,
        noShowGraceMinutes: safeGrace,
        noShowPenaltyAmount: safePenalty,
        platformFeeEnabled: normalizedFees.platformFeeEnabled,
        commissionPercent: normalizedFees.commissionPercent,
        fixedPlatformFee: normalizedFees.fixedPlatformFee,
        upiChangeLog: log,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setUpiId(check.normalized);
      setPayeeName(cleanPayee);
      setMerchantCode(mccValidation.normalized);
      setVpaStatus(serverCheck.status);
      setVpaLastError(check.advisory || '');
      setMinRate(safeMin);
      setMaxRate(safeMax);
      setNoShowGraceMinutes(safeGrace);
      setNoShowPenaltyAmount(safePenalty);
      setPlatformFeeEnabled(normalizedFees.platformFeeEnabled);
      setCommissionPercent(normalizedFees.commissionPercent);
      setFixedPlatformFee(normalizedFees.fixedPlatformFee);
      setDirty(false);
      setConfirmed(false);
      setSaveState('success');
      showToast('UPI payment workflow & platform fee settings saved!', 'success');
      setTimeout(() => setSaveState('idle'), 1500);
    } catch (err) {
      setSaveState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setSaveState('idle'), 1500);
    } finally {
      setSaving(false);
    }
  };

  const sampleBreakdown = computeBookingBreakdown(1000, 1, {
    platformFeeEnabled,
    commissionPercent,
    fixedPlatformFee,
  });

  const handleSavePlatformFeesOnly = async () => {
    if (savingFees) return;
    if (!auth.currentUser) {
      showToast('Please sign in with the Admin account to save fee rules.', 'error');
      return;
    }
    const normalizedFees = normalizePlatformFeeConfig({
      platformFeeEnabled,
      commissionPercent,
      fixedPlatformFee,
    });
    setSavingFees(true);
    try {
      await setDoc(
        doc(db, 'settings', 'platform'),
        {
          platformFeeEnabled: normalizedFees.platformFeeEnabled,
          commissionPercent: normalizedFees.commissionPercent,
          fixedPlatformFee: normalizedFees.fixedPlatformFee,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setPlatformFeeEnabled(normalizedFees.platformFeeEnabled);
      setCommissionPercent(normalizedFees.commissionPercent);
      setFixedPlatformFee(normalizedFees.fixedPlatformFee);
      setDirty(false);
      showToast(
        normalizedFees.platformFeeEnabled
          ? `Platform fee updated: ${normalizedFees.commissionPercent}% + ₹${normalizedFees.fixedPlatformFee}`
          : 'Platform fees disabled for new bookings.',
        'success'
      );
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setSavingFees(false);
    }
  };

  const setupSteps = [
    {
      num: '01',
      title: 'Verified Merchant Receiver VPA',
      body: 'Use a business/merchant UPI VPA (for example from Google Pay Business, PhonePe Business, Paytm Business, or BHIM Merchant) with your 4-digit Merchant Category Code (MCC) so UPI apps accept incoming intent payments.',
    },
    {
      num: '02',
      title: 'Manual UPI Verification & Receipts',
      body: 'Customers pay via Google Pay, PhonePe, Paytm, or another UPI app and submit their 12-digit UTR and screenshot. Approve or reject submissions in Admin → Payments to confirm bookings and issue PDF receipts.',
    },
    {
      num: '03',
      title: 'Firebase Rules & Cloud Functions',
      body: 'Deploy firestore.rules and Cloud Functions so manual approvals, downloadable receipts, push notifications, and WebRTC signaling stay synchronized.',
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Platform Fees & Admin Settings"
        subtitle="Configure commission rules, receiver VPA verification & hourly bounds"
        icon={<GearSix size={22} weight="duotone" />}
      />

      {/* Platform Fee Settings Card */}
      <div className="admin-glass-surface admin-rim rounded-[32px] p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-emerald-500/25 to-cyan-400/25 border border-emerald-300/40 flex items-center justify-center text-emerald-700 dark:text-cyan-200 shrink-0">
              <Sliders size={20} weight="duotone" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">Platform Fee Settings</h3>
              <p className="text-[11px] text-slate-600 dark:text-white/70">
                Applied automatically at booking creation &amp; partner payout calculation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPlatformFeeEnabled((v) => !v);
              setDirty(true);
            }}
            className={`min-h-[44px] px-3.5 rounded-full text-xs font-extrabold inline-flex items-center gap-2 border cursor-pointer glass-focus transition-colors ${
              platformFeeEnabled
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-900 dark:text-emerald-200'
                : 'bg-slate-500/15 border-slate-400/40 text-slate-800 dark:text-white/80'
            }`}
          >
            {platformFeeEnabled ? <ToggleRight size={20} weight="fill" /> : <ToggleLeft size={20} weight="duotone" />}
            <span>{platformFeeEnabled ? 'Fees Enabled' : 'Fees Disabled'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Commission Percentage (% · 0–50)
            <input
              type="number"
              min={0}
              max={50}
              disabled={!platformFeeEnabled}
              value={commissionPercent}
              onChange={(e) => {
                setCommissionPercent(Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))));
                setDirty(true);
              }}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus disabled:opacity-50"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Fixed Platform Fee (₹ · 0–1000)
            <input
              type="number"
              min={0}
              max={1000}
              disabled={!platformFeeEnabled}
              value={fixedPlatformFee}
              onChange={(e) => {
                setFixedPlatformFee(Math.max(0, Math.min(1000, Math.round(Number(e.target.value) || 0))));
                setDirty(true);
              }}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus disabled:opacity-50"
            />
          </label>
        </div>

        <div className="rounded-[22px] bg-white/40 dark:bg-white/6 border border-white/35 dark:border-white/12 p-3.5 grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-white/65">Sample Outing</p>
            <p className="font-dot font-extrabold text-sm text-slate-900 dark:text-white tabular-nums mt-0.5">₹1,000</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-white/65">Platform Fee</p>
            <p className="font-dot font-extrabold text-sm text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
              {formatINR(sampleBreakdown.platformFee)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold text-slate-600 dark:text-white/65">Partner Net</p>
            <p className="font-dot font-extrabold text-sm text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
              {formatINR(sampleBreakdown.partnerEarning)}
            </p>
          </div>
        </div>

        <GlassButton
          fullWidth
          gradient="indigo-cyan"
          asyncState={savingFees ? 'loading' : 'idle'}
          onClick={handleSavePlatformFeesOnly}
        >
          Save Platform Fee Settings
        </GlassButton>
      </div>

      <div className="liquid-glass admin-rim rounded-[32px] p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkle size={18} weight="duotone" className="text-indigo-600 dark:text-cyan-300" />
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">Payment provider, UPI &amp; rate settings</h3>
          </div>
          <StatusChip
            label={vpaStatus.replace(/_/g, ' ')}
            tone={vpaStatus === 'verified_merchant' ? 'approved' : vpaStatus === 'unsupported' ? 'rejected' : 'pending'}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold text-slate-700 dark:text-white/80">UPI Payment Provider Mode</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(['manual_upi', 'merchant_upi_gateway'] as const).map((pid) => {
              const cfg = PAYMENT_PROVIDERS[pid];
              const active = paymentProvider === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => {
                    setPaymentProvider(pid);
                    setDirty(true);
                  }}
                  className={`rounded-2xl p-3 text-left border transition-all cursor-pointer glass-focus ${
                    active
                      ? 'bg-indigo-500/20 border-cyan-400/70 text-slate-900 dark:text-white shadow-sm'
                      : 'bg-white/35 dark:bg-white/6 border-white/35 dark:border-white/15 text-slate-700 dark:text-white/80'
                  }`}
                >
                  <p className="font-extrabold text-xs">{cfg.label}</p>
                  <p className="text-[11px] opacity-80 mt-0.5 leading-snug">{cfg.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
          {providerConfig.requiresMerchantUpi
            ? 'Official Merchant Receiver UPI ID (VPA)'
            : 'Admin-Configured Receiver UPI ID (VPA)'}
          <input
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={upiId}
            onChange={(e) => {
              setUpiId(e.target.value);
              setDirty(true);
              setConfirmed(false);
            }}
            placeholder={providerConfig.requiresMerchantUpi ? 'merchant@okicici' : 'yourname@okaxis'}
            className={`h-12 rounded-2xl bg-white/45 dark:bg-white/10 border px-4 text-sm font-semibold text-slate-900 dark:text-white outline-none glass-focus ${
              upiId.trim() && !upiValidation.ok
                ? 'border-rose-400/70 dark:border-rose-400/70'
                : 'border-white/45 dark:border-white/20'
            }`}
          />
          {upiId.trim() && !upiValidation.ok && (
            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-300 mt-0.5">
              {upiValidation.error}
            </span>
          )}
          {upiValidation.ok && (
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
              Valid UPI ID ({upiValidation.normalized}). Booking IDs are attached separately as an alphanumeric transaction reference (`tr`).
            </span>
          )}
          {upiValidation.ok && upiValidation.advisory && (
            <span
              className={`text-[11px] font-semibold rounded-2xl px-3 py-2 mt-1 border ${
                providerConfig.supportsManualUpi
                  ? 'text-cyan-900 dark:text-cyan-100 bg-cyan-400/15 border-cyan-400/35'
                  : 'text-amber-800 dark:text-amber-200 bg-amber-400/15 border-amber-400/35'
              }`}
            >
              {upiValidation.advisory}
            </span>
          )}
          {vpaLastError && vpaStatus === 'unsupported' && (
            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-300 bg-rose-500/15 border border-rose-400/35 rounded-2xl px-3 py-2 mt-1">
              {vpaLastError}
            </span>
          )}
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Display Payee Name (`pn`)
            <input
              type="text"
              maxLength={60}
              value={payeeName}
              onChange={(e) => {
                setPayeeName(e.target.value);
                setDirty(true);
              }}
              placeholder="VeloPal"
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-semibold text-slate-900 dark:text-white outline-none glass-focus"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            {providerConfig.requiresMerchantCode
              ? 'Merchant Category Code (mc, required 4 digits)'
              : 'Merchant Category Code (mc, optional 4 digits)'}
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={merchantCode}
              onChange={(e) => {
                setMerchantCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 4));
                setDirty(true);
              }}
              placeholder="e.g. 5999 or 7299"
              className={`h-12 rounded-2xl bg-white/45 dark:bg-white/10 border px-4 text-sm font-semibold text-slate-900 dark:text-white outline-none glass-focus ${
                !mccValidation.ok || (providerConfig.requiresMerchantCode && !mccValidation.normalized)
                  ? 'border-rose-400/70'
                  : 'border-white/45 dark:border-white/20'
              }`}
            />
            {!mccValidation.ok && (
              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">{mccValidation.error}</span>
            )}
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <GlassButton
            size="sm"
            variant="secondary"
            asyncState={verifyingVpa ? 'loading' : 'idle'}
            onClick={handleVerifyVpa}
          >
            <ShieldCheck size={16} weight="duotone" />
            Verify Receiver VPA
          </GlassButton>
          {settings.upiId && (
            <GlassButton size="sm" variant="danger" onClick={handleClearUpi}>
              <Trash size={15} weight="duotone" />
              Clear outdated UPI
            </GlassButton>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Min ₹/hr
            <input
              type="number"
              value={minRate}
              onChange={(e) => {
                setMinRate(Number(e.target.value));
                setDirty(true);
              }}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Max ₹/hr
            <input
              type="number"
              value={maxRate}
              onChange={(e) => {
                setMaxRate(Number(e.target.value));
                setDirty(true);
              }}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            No-Show Grace (mins)
            <input
              type="number"
              min={5}
              max={120}
              value={noShowGraceMinutes}
              onChange={(e) => {
                setNoShowGraceMinutes(Number(e.target.value));
                setDirty(true);
              }}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Wallet Penalty (₹)
            <input
              type="number"
              min={50}
              max={5000}
              value={noShowPenaltyAmount}
              onChange={(e) => {
                setNoShowPenaltyAmount(Number(e.target.value));
                setDirty(true);
              }}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus"
            />
          </label>
        </div>

        <AnimatedCheckbox
          checked={confirmed}
          onChange={setConfirmed}
          label="Confirm I verified this official receiver UPI VPA accepts incoming merchant payments"
        />
        <GlassButton
          fullWidth
          gradient="indigo-cyan"
          asyncState={saveState}
          successLabel="Settings saved!"
          onClick={handleSave}
        >
          Save receiver UPI &amp; settings
        </GlassButton>
        {settings.upiChangeLog && settings.upiChangeLog.length > 0 && (
          <div className="pt-2 border-t border-white/20 flex flex-col gap-1">
            <p className="text-[11px] font-bold text-slate-600 dark:text-white/65">Recent UPI updates</p>
            {settings.upiChangeLog.slice(0, 3).map((entry, idx) => (
              <p key={`${entry.changedAt}-${idx}`} className="text-[11px] text-slate-700 dark:text-white/75 flex items-center justify-between gap-2">
                <span className="font-mono font-semibold truncate">
                  {entry.upiId}{entry.merchantCode ? ` · MCC ${entry.merchantCode}` : ''}
                </span>
                <span className="opacity-70 shrink-0">{new Date(entry.changedAt).toLocaleDateString('en-IN')}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      {/* Restyled Admin Setup Guide */}
      <div className="liquid-glass-lite admin-rim rounded-[32px] p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-[14px] bg-gradient-to-br from-indigo-500/25 to-cyan-400/25 border border-cyan-300/40 flex items-center justify-center text-indigo-800 dark:text-cyan-200 shrink-0">
            <BookOpenText size={20} weight="duotone" />
          </div>
          <div>
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">Admin Setup Guide</h3>
            <p className="text-[11px] text-slate-600 dark:text-white/65">Visible only to the verified Admin</p>
          </div>
        </div>
        <div className="flex flex-col gap-2.5">
          {setupSteps.map((step) => (
            <div
              key={step.num}
              className="rounded-[22px] bg-white/35 dark:bg-white/6 border border-white/35 dark:border-white/12 p-3.5 flex items-start gap-3 text-xs"
            >
              <span className="font-dot text-sm font-extrabold text-indigo-700 dark:text-cyan-300 shrink-0">
                {step.num}
              </span>
              <div className="min-w-0">
                <p className="font-extrabold text-slate-900 dark:text-white">{step.title}</p>
                <p className="text-slate-700 dark:text-white/75 mt-0.5 leading-relaxed">{step.body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const AdminAnalyticsPage: React.FC<{
  settings?: AppSettings;
  onOpenSubPage?: (page: SubPage) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, onOpenSubPage, showToast }) => {
  const [usersCount, setUsersCount] = useState(0);
  const [partnersCount, setPartnersCount] = useState(0);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ignore = () => setLoading(false);
    const u1 = onSnapshot(query(collection(db, 'users'), limit(200)), (s) => setUsersCount(s.size), ignore);
    const u2 = onSnapshot(
      query(collection(db, 'partners'), limit(150)),
      (s) => setPartnersCount(s.docs.filter((d) => d.data().approved === true).length),
      ignore
    );
    const u3 = onSnapshot(
      query(collection(db, 'bookings'), limit(200)),
      (s) => {
        setBookings(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) })));
        setLoading(false);
      },
      ignore
    );
    const u4 = onSnapshot(
      query(collection(db, 'payments'), limit(200)),
      (s) => setPayments(s.docs.map((d) => d.data() as PaymentRecord)),
      ignore
    );
    const u5 = onSnapshot(
      query(collection(db, 'refunds'), limit(200)),
      (s) => setRefunds(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RefundRecord, 'id'>) }))),
      ignore
    );
    return () => {
      u1(); u2(); u3(); u4(); u5();
    };
  }, []);

  const summary = useMemo(
    () =>
      computeAdminAnalytics({
        usersCount,
        partnersCount,
        bookings,
        payments,
        refunds,
      }),
    [usersCount, partnersCount, bookings, payments, refunds]
  );

  const feeLedger = useMemo(() => computePlatformFeeLedger(bookings), [bookings]);
  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return feeLedger.bookingLedger;
    return feeLedger.bookingLedger.filter((row) =>
      `${row.bookingId} ${row.customerName} ${row.partnerName} ${row.date} ${row.feeLabel}`.toLowerCase().includes(q)
    );
  }, [feeLedger.bookingLedger, ledgerSearch]);

  const exportCsv = () => {
    const headers = [
      'Month',
      'Total Bookings',
      'Completed Bookings',
      'Cancelled Bookings',
      'Gross Revenue (INR)',
      'Platform Commission (INR)',
      'Partner Share (INR)',
    ];
    const lines = [
      headers.join(','),
      ...summary.monthlyReports.map((m) =>
        [
          `"${m.label}"`,
          m.totalBookings,
          m.completedBookings,
          m.cancelledBookings,
          m.grossRevenue,
          m.platformCommission,
          m.partnerShare,
        ].join(',')
      ),
      '',
      'Booking ID,Date,Customer,Partner,Gross (INR),Platform Fee (INR),Partner Net (INR),Rule,Status',
      ...feeLedger.bookingLedger.map((r) =>
        [
          `"${r.bookingId}"`,
          `"${r.date}"`,
          `"${r.customerName.replace(/"/g, '""')}"`,
          `"${r.partnerName.replace(/"/g, '""')}"`,
          r.amount,
          r.platformFee,
          r.partnerEarning,
          `"${r.feeLabel}"`,
          `"${r.status}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `velopal-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Analytics & fee ledger CSV downloaded!', 'success');
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Platform Analytics & Fees"
        subtitle="Real-time earnings, booking-wise commission ledger & partner breakdowns"
        icon={<ChartBar size={22} weight="duotone" />}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSubPage && (
              <GlassButton size="sm" variant="secondary" onClick={() => onOpenSubPage('admin_settings')}>
                <Sliders size={15} weight="duotone" />
                Fee Settings
              </GlassButton>
            )}
            <GlassButton size="sm" variant="secondary" onClick={exportCsv}>
              <DownloadSimple size={15} weight="bold" />
              Export CSV
            </GlassButton>
          </div>
        }
      />

      <div className="admin-glass-surface admin-rim rounded-[24px] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders size={17} weight="duotone" className="text-indigo-600 dark:text-cyan-300 shrink-0" />
          <span className="font-extrabold text-slate-900 dark:text-white truncate">
            Active Rule: {formatPlatformFeeLabel(settings)}
          </span>
        </div>
        <span className="text-[11px] font-semibold text-slate-600 dark:text-white/70 tabular-nums">
          {feeLedger.paidBookingsCount} paid outing{feeLedger.paidBookingsCount === 1 ? '' : 's'} tracked
        </span>
      </div>

      {loading ? (
        <AdminSkeletonList />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="admin-glass-surface admin-rim rounded-[24px] p-4">
              <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Gross Revenue</p>
              <p className="font-dot text-xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {formatINR(summary.grossRevenue)}
              </p>
            </div>
            <div className="admin-glass-surface admin-rim rounded-[24px] p-4">
              <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Total Platform Earnings</p>
              <p className="font-dot text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                {formatINR(summary.platformCommission)}
              </p>
            </div>
            <div className="admin-glass-surface admin-rim rounded-[24px] p-4">
              <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Partner Earnings (Post-Fee)</p>
              <p className="font-dot text-xl font-extrabold text-cyan-700 dark:text-cyan-300 mt-1 tabular-nums">
                {formatINR(summary.partnerEarningsTotal)}
              </p>
            </div>
            <div className="admin-glass-surface admin-rim rounded-[24px] p-4">
              <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Refunded Total</p>
              <p className="font-dot text-xl font-extrabold text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
                {formatINR(summary.refundedTotal)}
              </p>
            </div>
            <div className="admin-glass-surface admin-rim rounded-[24px] p-4">
              <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Net After Refunds</p>
              <p className="font-dot text-xl font-extrabold text-indigo-700 dark:text-indigo-200 mt-1 tabular-nums">
                {formatINR(summary.netRevenueAfterRefunds)}
              </p>
            </div>
            <div className="admin-glass-surface admin-rim rounded-[24px] p-4">
              <p className="text-[11px] font-bold text-slate-600 dark:text-white/70">Pending Payments</p>
              <p className="font-dot text-xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                {summary.pendingPaymentsCount} ({formatINR(summary.pendingPaymentsAmount)})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-[22px] liquid-glass-lite p-3.5">
              <p className="text-slate-600 dark:text-white/65">Members</p>
              <p className="font-extrabold text-lg text-slate-900 dark:text-white tabular-nums">{summary.totalUsers}</p>
            </div>
            <div className="rounded-[22px] liquid-glass-lite p-3.5">
              <p className="text-slate-600 dark:text-white/65">Approved Partners</p>
              <p className="font-extrabold text-lg text-slate-900 dark:text-white tabular-nums">{summary.totalPartners}</p>
            </div>
            <div className="rounded-[22px] liquid-glass-lite p-3.5">
              <p className="text-slate-600 dark:text-white/65">Completed Meets</p>
              <p className="font-extrabold text-lg text-emerald-700 dark:text-emerald-300 tabular-nums">{summary.completedBookings}</p>
            </div>
            <div className="rounded-[22px] liquid-glass-lite p-3.5">
              <p className="text-slate-600 dark:text-white/65">Cancelled / Declined</p>
              <p className="font-extrabold text-lg text-rose-700 dark:text-rose-300 tabular-nums">{summary.cancelledBookings}</p>
            </div>
          </div>

          {/* Partner-wise Commission Breakdown */}
          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                Partner-wise Commission Breakdown ({feeLedger.partnerCommissions.length})
              </h3>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-white/65">Paid outings</span>
            </div>
            {feeLedger.partnerCommissions.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-white/65">No partner fee transactions recorded yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {feeLedger.partnerCommissions.map((p) => (
                  <div
                    key={p.partnerId}
                    className="rounded-2xl bg-white/40 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold text-slate-900 dark:text-white truncate">{p.partnerName}</p>
                      <p className="text-slate-600 dark:text-white/70 tabular-nums">
                        {p.bookingsCount} outing{p.bookingsCount === 1 ? '' : 's'} · Gross {formatINR(p.grossTotal)}
                      </p>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <p className="font-extrabold text-emerald-700 dark:text-emerald-300">
                        +{formatINR(p.commissionTotal)} platform fee
                      </p>
                      <p className="text-[11px] text-cyan-700 dark:text-cyan-300">
                        {formatINR(p.netEarningsTotal)} partner net
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Booking-wise Fee Transaction History */}
          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                Fee Transaction History ({filteredLedger.length})
              </h3>
            </div>
            <AdminSearchPill
              value={ledgerSearch}
              onChange={setLedgerSearch}
              placeholder="Search booking ID, customer, partner, or fee rule…"
              resultCount={filteredLedger.length}
            />
            {filteredLedger.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-white/65">No fee transactions match your filter.</p>
            ) : (
              <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
                {filteredLedger.map((entry) => (
                  <div
                    key={entry.bookingId}
                    className="rounded-2xl bg-white/40 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold text-slate-900 dark:text-white truncate">
                        {entry.customerName} → {entry.partnerName}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-white/70 truncate mt-0.5 tabular-nums">
                        {entry.date} {entry.startTime} · #{entry.bookingId.slice(0, 12)} · {entry.feeLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right tabular-nums">
                        <p className="font-extrabold text-slate-900 dark:text-white">{formatINR(entry.amount)}</p>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                          Fee {formatINR(entry.platformFee)} · Net {formatINR(entry.partnerEarning)}
                        </p>
                      </div>
                      <StatusChip label={entry.status} tone={mapStatusToTone(entry.status)} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="admin-glass-surface admin-rim rounded-[28px] p-4 flex flex-col gap-3">
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">Monthly Breakdown</h3>
            {summary.monthlyReports.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-white/65">No booking activity recorded yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {summary.monthlyReports.map((m) => (
                  <div
                    key={m.monthKey}
                    className="rounded-2xl bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-extrabold text-slate-900 dark:text-white">{m.label}</p>
                      <p className="text-slate-600 dark:text-white/70 tabular-nums">
                        {m.totalBookings} bookings · {m.completedBookings} completed · {m.cancelledBookings} cancelled
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-extrabold text-slate-900 dark:text-white">{formatINR(m.grossRevenue)} gross</p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        +{formatINR(m.platformCommission)} fee · {formatINR(m.partnerShare)} partners
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export const AdminReviewsPage: React.FC<{
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ showToast }) => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState<'all' | 'low' | 'high'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    return onSnapshot(query(collection(db, 'reviews'), limit(120)), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Review, 'id'>) }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setReviews(list);
      setLoading(false);
    }, () => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reviews.filter((r) => {
      if (ratingFilter === 'low' && r.rating > 3) return false;
      if (ratingFilter === 'high' && r.rating < 4) return false;
      if (!q) return true;
      return `${r.fromName} ${r.partnerName || ''} ${r.comment} ${r.bookingId}`.toLowerCase().includes(q);
    });
  }, [reviews, ratingFilter, search]);

  const handleDeleteReview = async (rev: Review) => {
    setDeletingId(rev.id);
    try {
      await deleteDoc(doc(db, 'reviews', rev.id));
      const remainingForTarget = reviews.filter((r) => r.id !== rev.id && r.toUid === rev.toUid);
      const stats = computeReviewStats(remainingForTarget);
      await Promise.all([
        updateDoc(doc(db, 'users', rev.toUid), {
          ratingAvg: stats.avg,
          ratingCount: stats.count,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined),
        updateDoc(doc(db, 'partners', rev.toUid), {
          ratingAvg: stats.avg,
          ratingCount: stats.count,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined),
      ]);
      showToast('Review removed & ratings recalculated.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Reviews Moderation"
        subtitle="Audit partner & member reviews and recalculate verified averages"
        icon={<Star size={22} weight="duotone" />}
        badge={reviews.length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search reviewer, companion, or comment…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-reviews-filter"
        value={ratingFilter}
        onChange={setRatingFilter}
        options={[
          { id: 'all', label: 'All', count: reviews.length },
          { id: 'high', label: '4–5★', count: reviews.filter((r) => r.rating >= 4).length },
          { id: 'low', label: '1–3★', count: reviews.filter((r) => r.rating <= 3).length },
        ]}
      />
      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<Star size={30} weight="duotone" />} subtitle="No reviews match this filter yet." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((r) => (
            <div key={r.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex flex-col gap-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {r.fromName} → {r.partnerName || r.toUid}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-white/65">
                    {r.role === 'customer_to_partner' ? 'Customer to Partner' : 'Partner to Customer'} · Booking #{r.bookingId}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-800 dark:text-amber-200 font-extrabold">
                  {r.rating} ★
                </span>
              </div>
              <p className="text-slate-700 dark:text-white/85 rounded-2xl bg-white/30 dark:bg-white/6 p-3">
                {r.comment || 'No written comment'}
              </p>
              <div className="flex justify-end">
                <GlassButton
                  size="sm"
                  variant="danger"
                  asyncState={deletingId === r.id ? 'loading' : 'idle'}
                  onClick={() => handleDeleteReview(r)}
                >
                  <Trash size={14} weight="bold" />
                  Delete Review
                </GlassButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AdminQrHistoryPage: React.FC<{
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = () => {
  const [records, setRecords] = useState<QrVerificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    return onSnapshot(query(collection(db, 'qr_verifications'), limit(100)), (snap) => {
      const list = snap.docs.map((d) => d.data() as QrVerificationRecord);
      list.sort((a, b) => (b.verifiedAtMs || 0) - (a.verifiedAtMs || 0));
      setRecords(list);
      setLoading(false);
    }, () => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      `${r.customerName} ${r.partnerName} ${r.bookingId} ${r.meetingPlace} ${r.qrToken}`.toLowerCase().includes(q)
    );
  }, [records, search]);

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="QR Check-In Audit"
        subtitle="Single-use QR handshakes verified when outings start"
        icon={<QrCode size={22} weight="duotone" />}
        badge={records.length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search member, partner, place, or token…" resultCount={filtered.length} />
      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<QrCode size={30} weight="duotone" />} subtitle="Verified QR check-ins will appear here." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((r) => (
            <div key={r.bookingId} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                  {r.customerName} ↔ {r.partnerName}
                </p>
                <p className="text-slate-600 dark:text-white/70 truncate mt-0.5">
                  {r.meetingPlace} · {r.date} {r.startTime}
                </p>
                <p className="font-mono text-[10px] text-slate-500 dark:text-white/55 mt-0.5">
                  Token: {r.qrToken} · Method: {r.method} · {new Date(r.verifiedAtMs).toLocaleString('en-IN')}
                </p>
              </div>
              <StatusChip label="VERIFIED" tone="approved" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
