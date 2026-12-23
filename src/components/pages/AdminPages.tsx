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
} from '@phosphor-icons/react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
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
import { loadVerificationVideoChunks } from '../../lib/storageFallback';
import { buildValidatedUpiLink, generateUpiQrDataUrl } from '../../lib/upi';
import { queryPermissionStatus } from '../../lib/permissions';
import {
  buildLocalizedPushCopy,
  createAppNotification,
  getRegisteredSwStatus,
  hasSavedDeviceToken,
  showSystemNotification,
} from '../../lib/push';
import { isAudioUnlocked, playNotificationSound, unlockAudio } from '../../lib/sound';
import {
  ENV_STATUS_MAP,
  getEnvAuditList,
  isEmailJsConfigured,
  isMissingOrPlaceholder,
  isRecaptchaConfigured,
} from '../../constants/env';
import type {
  AppSettings,
  Booking,
  ErrorLog,
  LiveTrip,
  PartnerListing,
  PartnerVerificationRecord,
  PaymentRecord,
  PayoutRequest,
  RefundRecord,
  SafetyReport,
  SosAlert,
  SubPage,
  UserProfile,
} from '../../types';
import { formatINR, isValidUpiId, matchNames, sanitizeErrorMessage } from '../../utils/logic';
import { BottomSheet } from '../glass/GlassUI';
import { GlassButton, type GlassButtonAsyncState } from '../glass/GlassButton';
import { HoldToConfirm, LiquidCopy, SlideToConfirm } from '../glass/SpecialButtons';
import {
  AdminEmptyState,
  AdminRevenueChart,
  AdminSearchPill,
  AdminSkeletonList,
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
}

const AdminTitleBar: React.FC<{
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  badge?: number;
  action?: React.ReactNode;
}> = ({ title, subtitle, icon, badge, action }) => (
  <div className="liquid-glass admin-rim rounded-[28px] p-4 flex flex-wrap items-center justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-11 h-11 rounded-[16px] bg-gradient-to-br from-indigo-500/30 to-cyan-400/25 border border-cyan-300/40 flex items-center justify-center text-indigo-800 dark:text-cyan-200 shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            {title}
          </h2>
          {typeof badge === 'number' && badge > 0 && (
            <span className="min-w-[24px] h-5 px-2 rounded-full bg-cyan-300 text-slate-950 text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
              <RollingNumber value={badge} />
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-white/70 truncate">{subtitle}</p>
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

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

export const AdminDashboardPage: React.FC<AdminProps> = ({ onOpenSubPage }) => {
  const [counts, setCounts] = useState({
    verifications: 0,
    payments: 0,
    payouts: 0,
    refunds: 0,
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
  });
  const [allBookings, setAllBookings] = useState<Booking[]>([]);
  const [selectedDayIdx, setSelectedDayIdx] = useState(6);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'partner_verifications'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, verifications: s.docs.filter((d) => d.data().status === 'pending').length }));
    });
    const u2 = onSnapshot(query(collection(db, 'payments'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, payments: s.docs.filter((d) => d.data().status === 'pending_verification').length }));
    });
    const u3 = onSnapshot(query(collection(db, 'payout_requests'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, payouts: s.docs.filter((d) => d.data().status === 'pending').length }));
    });
    const u4 = onSnapshot(query(collection(db, 'refunds'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, refunds: s.docs.filter((d) => d.data().status === 'requested').length }));
    });
    const u5 = onSnapshot(query(collection(db, 'bookings'), limit(100)), (s) => {
      let vol = 0;
      let comm = 0;
      let confirmedCount = 0;
      const list: Booking[] = [];
      s.docs.forEach((d) => {
        const b = { id: d.id, ...(d.data() as Omit<Booking, 'id'>) };
        list.push(b);
        if (['confirmed', 'completed'].includes(b.status)) {
          confirmedCount += 1;
          vol += b.amount || 0;
          comm += b.platformFee || 0;
        }
      });
      setAllBookings(list);
      setCounts((c) => ({ ...c, bookings: s.size, confirmedBookings: confirmedCount, volume: vol, commission: comm }));
    });
    const u6 = onSnapshot(query(collection(db, 'sos_alerts'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, sos: s.docs.filter((d) => d.data().status !== 'resolved').length }));
    });
    const u7 = onSnapshot(query(collection(db, 'error_logs'), limit(50)), (s) => {
      setCounts((c) => ({ ...c, errors: s.size }));
    });
    const u8 = onSnapshot(query(collection(db, 'admin_profile_activity'), limit(100)), (s) => {
      setCounts((c) => ({ ...c, profileActivity: s.docs.filter((d) => d.data().read === false).length }));
    });
    return () => {
      u1(); u2(); u3(); u4(); u5(); u6(); u7(); u8();
    };
  }, []);

  const revenuePoints = useMemo(() => buildLast7DaysRevenue(allBookings), [allBookings]);
  const pendingQueue = counts.verifications + counts.payments + counts.payouts + counts.refunds;
  const confirmRate = counts.bookings > 0 ? Math.round((counts.confirmedBookings / counts.bookings) * 100) : 0;
  const commShare = counts.volume > 0 ? Math.round((counts.commission / counts.volume) * 100) : 15;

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
      desc: 'Review KYC video & ID proofs',
      count: counts.verifications,
      icon: <IdentificationCard size={24} weight="duotone" />,
      tint: 'from-indigo-500/28 via-violet-500/18 to-cyan-500/10',
    },
    {
      id: 'admin_payments',
      label: 'Payments',
      desc: 'Verify UPI UTR & screenshots',
      count: counts.payments,
      icon: <CurrencyInr size={24} weight="duotone" />,
      tint: 'from-emerald-500/26 via-teal-500/16 to-cyan-500/10',
      badgeClass: 'bg-emerald-300 text-slate-950 shadow-[0_0_16px_rgba(52,211,153,0.75)]',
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
      id: 'admin_bookings',
      label: 'Bookings',
      desc: 'Every outing across Tamil Nadu',
      count: counts.bookings,
      icon: <CalendarCheck size={24} weight="duotone" />,
      tint: 'from-sky-500/26 via-blue-500/16 to-indigo-500/10',
    },
    {
      id: 'admin_users',
      label: 'Users',
      desc: 'Browse members & safety blocks',
      icon: <Users size={24} weight="duotone" />,
      tint: 'from-indigo-500/24 via-cyan-500/14 to-blue-500/12',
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
      desc: 'UPI ID, rates & Setup Guide',
      icon: <GearSix size={24} weight="duotone" />,
      tint: 'from-slate-500/24 via-indigo-500/18 to-cyan-500/12',
    },
  ];

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* 4 gradient glass stat capsules with big dot-matrix numerals & delta chips */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="liquid-glass admin-rim rounded-[28px] p-4 bg-gradient-to-br from-indigo-500/22 via-blue-500/10 to-transparent flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Total bookings</p>
            <DeltaChip value={`${confirmRate}%`} positive={confirmRate >= 0} />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-dot text-slate-900 dark:text-white">
            <RollingNumber value={counts.bookings} />
          </p>
        </div>

        <div className="liquid-glass admin-rim rounded-[28px] p-4 bg-gradient-to-br from-cyan-500/22 via-sky-500/10 to-transparent flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Booking volume</p>
            <DeltaChip value={`${counts.confirmedBookings} paid`} positive />
          </div>
          <p className="text-xl sm:text-2xl font-extrabold font-dot text-slate-900 dark:text-white truncate">
            <RollingNumber value={formatINR(counts.volume)} />
          </p>
        </div>

        <div className="liquid-glass admin-rim rounded-[28px] p-4 bg-gradient-to-br from-emerald-500/22 via-teal-500/10 to-transparent flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Commission</p>
            <DeltaChip value={`${commShare}%`} positive />
          </div>
          <p className="text-xl sm:text-2xl font-extrabold font-dot text-emerald-700 dark:text-emerald-300 truncate">
            <RollingNumber value={formatINR(counts.commission)} />
          </p>
        </div>

        <div className="liquid-glass admin-rim rounded-[28px] p-4 bg-gradient-to-br from-amber-500/24 via-orange-500/10 to-transparent flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-700 dark:text-white/75">Pending queue</p>
            <DeltaChip value={pendingQueue === 0 ? 'Clear' : `${pendingQueue} open`} positive={pendingQueue === 0} />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-dot text-amber-700 dark:text-amber-300">
            <RollingNumber value={pendingQueue} />
          </p>
        </div>
      </div>

      {/* 2-column grid of equal colored clear-glass tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'partner_verifications'), limit(30)), (snap) => {
      setItems(snap.docs.map((d) => d.data() as PartnerVerificationRecord));
      setLoading(false);
    });
    return unsub;
  }, []);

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
      await batch.commit();
      setActionState((s) => ({ ...s, [rec.uid]: 'success' }));
      showToast(`${rec.applicantName} approved!`, 'success');
      setTimeout(() => setActionState((s) => ({ ...s, [rec.uid]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [rec.uid]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [rec.uid]: 'idle' })), 1400);
    }
  };

  const rejectOrRevoke = async (rec: PartnerVerificationRecord, mode: 'rejected' | 'revoke', customReason?: string) => {
    setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'loading' }));
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'partner_verifications', rec.uid), {
        status: 'rejected',
        rejectionReason: (customReason ?? rejectReason).trim() || (mode === 'revoke' ? 'Approval revoked by Admin' : 'Re-submit clearly'),
        reviewedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', rec.uid), { partnerStatus: 'rejected', updatedAt: serverTimestamp() });
      batch.set(doc(db, 'partners', rec.uid), { approved: false, available: false }, { merge: true });
      await batch.commit();
      setActionState((s) => ({ ...s, [`rej-${rec.uid}`]: 'success' }));
      setRejectTarget(null);
      setRejectReason('');
      showToast(mode === 'revoke' ? 'Partner revoked.' : 'Partner rejected.', 'info');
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

            <div className="grid grid-cols-2 gap-3">
              {selected.idProofUrl && (
                <button
                  type="button"
                  onClick={() => setZoomMedia({ src: selected.idProofUrl!, alt: `${selected.applicantName} — ID Proof` })}
                  className="relative group rounded-[22px] overflow-hidden border border-white/25 cursor-zoom-in bg-black/25 aspect-[4/3]"
                >
                  <img src={selected.idProofUrl} alt="ID proof" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-slate-950/75 text-white flex items-center justify-center">
                    <MagnifyingGlassPlus size={15} weight="bold" />
                  </span>
                </button>
              )}
              {selected.addressProofUrl && (
                <button
                  type="button"
                  onClick={() => setZoomMedia({ src: selected.addressProofUrl!, alt: `${selected.applicantName} — Address Proof` })}
                  className="relative group rounded-[22px] overflow-hidden border border-white/25 cursor-zoom-in bg-black/25 aspect-[4/3]"
                >
                  <img src={selected.addressProofUrl} alt="Address proof" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-slate-950/75 text-white flex items-center justify-center">
                    <MagnifyingGlassPlus size={15} weight="bold" />
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Info grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Full address</p>
              <p className="font-bold text-slate-900 dark:text-white mt-0.5">{selected.fullAddress}</p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Location</p>
              <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                {selected.city}, {selected.district} · {selected.pincode}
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
            <HoldToConfirm
              label="Hold 2s to revoke approval"
              plainAltLabel="Revoke partner approval"
              onConfirm={() => rejectOrRevoke(selected, 'revoke')}
            />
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
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onTriggerConfetti?: () => void;
}> = ({ showToast, onTriggerConfetti }) => {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending_verification' | 'approved' | 'rejected'>('pending_verification');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PaymentRecord | null>(null);
  const [reason, setReason] = useState('');
  const [actionState, setActionState] = useState<Record<string, GlassButtonAsyncState>>({});
  const [zoomMedia, setZoomMedia] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'payments'), limit(40)), (snap) => {
      setPayments(snap.docs.map((d) => d.data() as PaymentRecord));
      setLoading(false);
    });
    return unsub;
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      return `${p.customerName} ${p.partnerName} ${p.utrNumber} ${p.bookingId}`.toLowerCase().includes(q);
    });
  }, [payments, filter, search]);

  const selected = payments.find((p) => p.bookingId === selectedId) || null;

  const approvePayment = async (p: PaymentRecord) => {
    setActionState((s) => ({ ...s, [p.bookingId]: 'loading' }));
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', p.bookingId), { status: 'approved', reviewedAt: serverTimestamp() });
      batch.update(doc(db, 'bookings', p.bookingId), { status: 'confirmed', updatedAt: serverTimestamp() });
      batch.set(
        doc(db, 'wallets', p.partnerId),
        {
          uid: p.partnerId,
          availableBalance: increment(p.partnerEarning),
          pendingBalance: increment(0),
          totalEarned: increment(p.partnerEarning),
          frozenBalance: increment(0),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(collection(db, 'notifications')), {
        userId: p.customerId,
        title: 'Payment approved — booking confirmed!',
        body: `Your outing with ${p.partnerName} is confirmed. Chat is unlocked!`,
        type: 'payment',
        read: false,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: p.partnerId,
        title: 'Booking confirmed & earning credited',
        body: `${formatINR(p.partnerEarning)} (85%) added to your wallet.`,
        type: 'payment',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      onTriggerConfetti?.();
      setActionState((s) => ({ ...s, [p.bookingId]: 'success' }));
      showToast('Payment approved & booking confirmed!', 'success');
      setTimeout(() => setActionState((s) => ({ ...s, [p.bookingId]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [p.bookingId]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [p.bookingId]: 'idle' })), 1400);
    }
  };

  const rejectPayment = async (p: PaymentRecord) => {
    setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'loading' }));
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', p.bookingId), {
        status: 'rejected',
        rejectionReason: reason.trim() || 'UTR could not be verified',
        reviewedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'bookings', p.bookingId), { status: 'payment_failed', updatedAt: serverTimestamp() });
      await batch.commit();
      setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'success' }));
      setRejectTarget(null);
      setReason('');
      showToast('Payment rejected.', 'info');
      setTimeout(() => setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'idle' })), 1400);
    } catch (err) {
      setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'error' }));
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setActionState((s) => ({ ...s, [`rej-${p.bookingId}`]: 'idle' })), 1400);
    }
  };

  if (selected) {
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar
          title={`${selected.customerName} → ${selected.partnerName}`}
          subtitle={`Booking ${selected.bookingId.slice(0, 12)}`}
          icon={<CurrencyInr size={22} weight="duotone" />}
          action={
            <GlassButton size="sm" variant="secondary" onClick={() => setSelectedId(null)}>
              All payments
            </GlassButton>
          }
        />

        <div className="liquid-glass-lite admin-rim rounded-[32px] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-3xl font-extrabold font-dot text-slate-900 dark:text-white">
              <RollingNumber value={formatINR(selected.amount)} />
            </p>
            <StatusChip label={selected.status} tone={mapStatusToTone(selected.status)} />
          </div>

          {selected.screenshotUrl && (
            <button
              type="button"
              onClick={() => setZoomMedia({ src: selected.screenshotUrl!, alt: `Payment proof — ${selected.customerName}` })}
              className="relative w-full rounded-[24px] overflow-hidden border border-white/25 bg-black/30 cursor-zoom-in"
            >
              <img src={selected.screenshotUrl} alt="Payment proof" referrerPolicy="no-referrer" className="w-full max-h-72 object-contain" />
              <span className="absolute bottom-3 right-3 px-3 py-1.5 rounded-full bg-slate-950/75 text-white text-xs font-bold inline-flex items-center gap-1">
                <MagnifyingGlassPlus size={14} weight="bold" /> Zoom
              </span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Partner share (85%)</p>
              <p className="font-extrabold font-dot text-sm text-emerald-700 dark:text-emerald-300 mt-0.5">{formatINR(selected.partnerEarning)}</p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3">
              <p className="text-slate-600 dark:text-white/60 font-semibold">Platform fee (15%)</p>
              <p className="font-extrabold font-dot text-sm text-slate-900 dark:text-white mt-0.5">{formatINR(selected.platformFee)}</p>
            </div>
            <div className="rounded-[20px] bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 col-span-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-slate-600 dark:text-white/60 font-semibold">UTR reference</p>
                <p className="font-bold text-slate-900 dark:text-white font-dot truncate mt-0.5">{selected.utrNumber || 'Screenshot only'}</p>
              </div>
              {selected.utrNumber && <LiquidCopy value={selected.utrNumber} label="Copy UTR" />}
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
                successLabel="Confirmed!"
                onClick={() => approvePayment(selected)}
              >
                <CheckCircle size={18} weight="bold" />
                Approve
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

        <BottomSheet open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject payment proof">
          <div className="flex flex-col gap-3">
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
        title="Payments"
        subtitle="Verify submitted UPI UTR references & screenshots"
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
          { id: 'approved', label: 'Approved', count: payments.filter((p) => p.status === 'approved').length },
          { id: 'rejected', label: 'Rejected', count: payments.filter((p) => p.status === 'rejected').length },
          { id: 'all', label: 'All', count: payments.length },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState icon={<CurrencyInr size={30} weight="duotone" />} subtitle="Submitted UPI proofs appear here." />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((p) => (
            <motion.button
              key={p.bookingId}
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => setSelectedId(p.bookingId)}
              className="liquid-glass-lite admin-rim rounded-[28px] p-4 text-left flex items-center justify-between gap-3 cursor-pointer glass-focus"
            >
              <div className="min-w-0">
                <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                  {p.customerName} → {p.partnerName}
                </p>
                <p className="text-xs text-slate-600 dark:text-white/70 tabular-nums truncate mt-0.5">
                  <span className="font-dot font-bold text-slate-900 dark:text-white">{formatINR(p.amount)}</span> · {p.utrNumber || 'Screenshot only'}
                </p>
              </div>
              <StatusChip label={p.status === 'pending_verification' ? 'pending' : p.status} tone={mapStatusToTone(p.status)} />
            </motion.button>
          ))}
        </div>
      )}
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
    if (!checkedMap[p.id]) {
      showToast('Confirm UPI app name matches verified name first.', 'error');
      return;
    }
    setBusyId(p.id);
    setAsyncMap((m) => ({ ...m, [p.id]: 'loading' }));
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'payout_requests', p.id), {
        status: 'paid',
        utrNumber: (utrMap[p.id] || '').trim(),
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(db, 'wallets', p.partnerId),
        { availableBalance: increment(-p.amount), updatedAt: serverTimestamp() },
        { merge: true }
      );
      await batch.commit();
      setAsyncMap((m) => ({ ...m, [p.id]: 'success' }));
      showToast('Payout marked paid!', 'success');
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
                        });
                        if (!built.ok || !built.link) {
                          showToast(built.error || 'Partner UPI ID is invalid.', 'error');
                          return;
                        }
                        showToast('Opening your UPI app…', 'info');
                        window.location.href = built.link;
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
  const [filter, setFilter] = useState<'all' | 'requested' | 'refunded' | 'rejected'>('requested');
  const [rejectTarget, setRejectTarget] = useState<RefundRecord | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [asyncMap, setAsyncMap] = useState<Record<string, GlassButtonAsyncState>>({});

  useEffect(() => {
    return onSnapshot(query(collection(db, 'refunds'), limit(40)), (s) => {
      setRefunds(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RefundRecord, 'id'>) })));
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return refunds.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      return `${r.customerName} ${r.reason} ${r.bookingId}`.toLowerCase().includes(q);
    });
  }, [refunds, filter, search]);

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Refunds"
        subtitle="Manage 100% / 50% / 0% cancellation tiers"
        icon={<ArrowCounterClockwise size={22} weight="duotone" />}
        badge={refunds.filter((r) => r.status === 'requested').length}
      />
      <AdminSearchPill value={search} onChange={setSearch} placeholder="Search customer or reason…" resultCount={filtered.length} />
      <GlassFilterPills
        layoutId="admin-refund-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'requested', label: 'Pending', count: refunds.filter((r) => r.status === 'requested').length },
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
                    {formatINR(r.refundAmount)} <span className="font-sans text-xs font-bold">({r.refundPercent}%)</span>
                  </p>
                </div>
                <StatusChip label={r.status} tone={mapStatusToTone(r.status)} />
              </div>
              <p className="text-slate-700 dark:text-white/80 rounded-[18px] bg-white/30 dark:bg-white/6 border border-white/25 dark:border-white/10 p-3">
                {r.reason}
              </p>
              {r.status !== 'refunded' && r.status !== 'rejected' && (
                <div className="flex gap-2">
                  <div className="flex-1">
                    <GlassButton
                      fullWidth
                      size="sm"
                      variant="success"
                      asyncState={asyncMap[r.id] || 'idle'}
                      successLabel="Refunded!"
                      onClick={async () => {
                        setAsyncMap((m) => ({ ...m, [r.id]: 'loading' }));
                        try {
                          await updateDoc(doc(db, 'refunds', r.id), { status: 'refunded', updatedAt: serverTimestamp() });
                          setAsyncMap((m) => ({ ...m, [r.id]: 'success' }));
                          showToast('Marked refunded.', 'success');
                          setTimeout(() => setAsyncMap((m) => ({ ...m, [r.id]: 'idle' })), 1400);
                        } catch (err) {
                          setAsyncMap((m) => ({ ...m, [r.id]: 'error' }));
                          showToast(sanitizeErrorMessage(err), 'error');
                          setTimeout(() => setAsyncMap((m) => ({ ...m, [r.id]: 'idle' })), 1400);
                        }
                      }}
                    >
                      Approve
                    </GlassButton>
                  </div>
                  <div className="flex-1">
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

      <BottomSheet open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject refund request">
        <div className="flex flex-col gap-3">
          <textarea
            rows={3}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Optional note for this rejection…"
            className="w-full rounded-[22px] liquid-glass-lite p-3.5 text-sm text-slate-900 dark:text-white outline-none glass-focus resize-none"
          />
          <GlassButton
            fullWidth
            variant="danger"
            onClick={async () => {
              if (!rejectTarget) return;
              try {
                await updateDoc(doc(db, 'refunds', rejectTarget.id), {
                  status: 'rejected',
                  adminNote: rejectNote.trim() || undefined,
                  updatedAt: serverTimestamp(),
                });
                setRejectTarget(null);
                setRejectNote('');
                showToast('Refund rejected.', 'info');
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

export const AdminSimpleListPage: React.FC<{
  kind: 'bookings' | 'users' | 'sos_reports' | 'active_meets' | 'health' | 'errors';
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ kind, showToast }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [trips, setTrips] = useState<LiveTrip[]>([]);
  const [logs, setLogs] = useState<ErrorLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>('all');

  useEffect(() => {
    setLoading(true);
    setSearch('');
    setFilter('all');
    if (kind === 'bookings') {
      return onSnapshot(query(collection(db, 'bookings'), limit(40)), (s) => {
        setBookings(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) })));
        setLoading(false);
      });
    }
    if (kind === 'users') {
      return onSnapshot(query(collection(db, 'users'), limit(40)), (s) => {
        setUsers(s.docs.map((d) => d.data() as UserProfile));
        setLoading(false);
      });
    }
    if (kind === 'sos_reports' || kind === 'health') {
      const u1 = onSnapshot(query(collection(db, 'sos_alerts'), limit(40)), (s) => {
        setSosAlerts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SosAlert, 'id'>) })));
        setLoading(false);
      });
      const u2 = onSnapshot(query(collection(db, 'reports'), limit(40)), (s) => {
        setReports(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SafetyReport, 'id'>) })));
      });
      return () => { u1(); u2(); };
    }
    if (kind === 'active_meets') {
      return onSnapshot(query(collection(db, 'live_trips'), limit(30)), (s) => {
        setTrips(s.docs.map((d) => d.data() as LiveTrip));
        setLoading(false);
      });
    }
    if (kind === 'errors') {
      return onSnapshot(query(collection(db, 'error_logs'), limit(40)), (s) => {
        setLogs(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ErrorLog, 'id'>) })));
        setLoading(false);
      });
    }
  }, [kind]);

  if (kind === 'bookings') {
    const q = search.trim().toLowerCase();
    const list = bookings.filter((b) => {
      if (filter !== 'all' && b.status !== filter) return false;
      if (!q) return true;
      return `${b.customerName} ${b.partnerName} ${b.city} ${b.date}`.toLowerCase().includes(q);
    });
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar title="Bookings" subtitle="All outing bookings across Tamil Nadu" icon={<CalendarCheck size={22} weight="duotone" />} badge={bookings.length} />
        <AdminSearchPill value={search} onChange={setSearch} placeholder="Search customer, partner, or city…" resultCount={list.length} />
        <GlassFilterPills
          layoutId="admin-bookings-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All', count: bookings.length },
            { id: 'confirmed', label: 'Confirmed', count: bookings.filter((b) => b.status === 'confirmed').length },
            { id: 'payment_pending_verification', label: 'Pending', count: bookings.filter((b) => b.status === 'payment_pending_verification').length },
            { id: 'completed', label: 'Completed', count: bookings.filter((b) => b.status === 'completed').length },
          ]}
        />
        {loading ? (
          <AdminSkeletonList />
        ) : list.length === 0 ? (
          <AdminEmptyState icon={<CalendarCheck size={30} weight="duotone" />} subtitle="Platform bookings will list here." />
        ) : (
          <div className="flex flex-col gap-2.5">
            {list.map((b) => (
              <div key={b.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{b.customerName} → {b.partnerName}</p>
                  <p className="text-slate-600 dark:text-white/70 truncate mt-0.5 tabular-nums">{b.date} · {b.city} · {formatINR(b.amount)}</p>
                </div>
                <StatusChip label={b.status} tone={mapStatusToTone(b.status)} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (kind === 'users') {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (filter === 'blocked' && !u.blocked) return false;
      if (filter === 'partners' && u.partnerStatus !== 'approved') return false;
      if (!q) return true;
      return `${u.displayName} ${u.city || ''} ${u.district || ''}`.toLowerCase().includes(q);
    });
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar title="Users" subtitle="Manage member accounts & safety blocks" icon={<Users size={22} weight="duotone" />} badge={users.length} />
        <AdminSearchPill value={search} onChange={setSearch} placeholder="Search name or city…" resultCount={list.length} />
        <GlassFilterPills
          layoutId="admin-users-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All', count: users.length },
            { id: 'partners', label: 'Partners', count: users.filter((u) => u.partnerStatus === 'approved').length },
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
              <div key={u.uid} className="liquid-glass-lite admin-rim rounded-[28px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{u.displayName}</p>
                    <StatusChip label={u.blocked ? 'blocked' : u.partnerStatus} tone={u.blocked ? 'rejected' : mapStatusToTone(u.partnerStatus)} />
                  </div>
                  <p className="text-slate-600 dark:text-white/70 mt-0.5">{u.city || 'No city'} · Partner: {u.partnerStatus}</p>
                </div>
                {u.blocked ? (
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await updateDoc(doc(db, 'users', u.uid), { blocked: false });
                      showToast('Unblocked user.', 'info');
                    }}
                  >
                    Unblock
                  </GlassButton>
                ) : (
                  <div className="w-full sm:w-52 shrink-0">
                    <HoldToConfirm
                      label="Hold to block"
                      plainAltLabel="Block user"
                      onConfirm={async () => {
                        await updateDoc(doc(db, 'users', u.uid), { blocked: true });
                        showToast('Blocked user.', 'info');
                      }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (kind === 'sos_reports') {
    const q = search.trim().toLowerCase();
    const showSos = filter === 'all' || filter === 'sos';
    const showReports = filter === 'all' || filter === 'reports';
    const filteredSos = sosAlerts.filter((a) => !q || `${a.name} ${a.role} ${a.status}`.toLowerCase().includes(q));
    const filteredReports = reports.filter((r) => !q || `${r.reporterName} ${r.reason}`.toLowerCase().includes(q));
    return (
      <div className="flex flex-col gap-4">
        <AdminTitleBar title="SOS & Reports" subtitle="Emergency alerts & member incident reports" icon={<Siren size={22} weight="duotone" />} badge={sosAlerts.filter((a) => a.status !== 'resolved').length} />
        <AdminSearchPill value={search} onChange={setSearch} placeholder="Search alerts or reports…" />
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
                  SOS Alerts ({filteredSos.length})
                </h3>
                {filteredSos.map((a) => (
                  <div key={a.id} className="liquid-glass-lite admin-rim rounded-[26px] p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{a.name} ({a.role})</p>
                      <p className="text-slate-600 dark:text-white/70 truncate mt-0.5">{a.resolvedNote || 'No resolution note yet'}</p>
                    </div>
                    <StatusChip label={a.status} tone={a.status === 'resolved' ? 'approved' : 'rejected'} />
                  </div>
                ))}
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
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, adminUid, adminEmail, showToast }) => {
  const [checks, setChecks] = useState<SelfCheckResult[]>([]);
  const [running, setRunning] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pass' | 'fix'>('all');
  const [search, setSearch] = useState('');
  const [emailTesting, setEmailTesting] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pushTesting, setPushTesting] = useState(false);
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
      payeeName: 'VeloPal',
      amount: 1,
      note: 'VeloPal self-check',
    });
    const hasTwoDecimals = Boolean(upiRes.link?.includes('am=1.00'));
    setSampleQr(upiRes.ok ? upiRes.qrDataUrl || '' : '');
    results.push({
      group: 'Services',
      label: 'UPI deep link (2-decimal) & QR generation',
      ok: upiRes.ok && hasTwoDecimals,
      note: upiRes.ok && hasTwoDecimals ? 'Valid link (am=1.00) & QR rendered' : upiRes.error || 'Failed to format amount',
      fixHint: upiRes.ok ? undefined : 'Set a live non-demo UPI ID in VITE_UPI_ID or Admin → Settings.',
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
      fixHint: audioReady ? undefined : 'Tap "Send test push to me" or anywhere on the page to unlock audio.',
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

export const AdminSettingsPage: React.FC<{
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ settings, showToast }) => {
  const [upiId, setUpiId] = useState(settings.upiId);
  const [minRate, setMinRate] = useState(settings.minRate);
  const [maxRate, setMaxRate] = useState(settings.maxRate);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<GlassButtonAsyncState>('idle');

  const handleSave = async () => {
    if (saving) return;
    if (isMissingOrPlaceholder(upiId) || !isValidUpiId(upiId)) {
      showToast('Enter a real, non-demo platform UPI ID (e.g. agency@okaxis).', 'error');
      return;
    }
    if (!confirmed) {
      showToast('Tick confirmation before updating UPI settings.', 'info');
      return;
    }
    setSaving(true);
    setSaveState('loading');
    try {
      const log = [{ upiId: upiId.trim(), changedAt: new Date().toISOString() }, ...(settings.upiChangeLog || [])].slice(0, 10);
      await setDoc(doc(db, 'settings', 'platform'), {
        upiId: upiId.trim(),
        minRate: Math.max(100, Number(minRate)),
        maxRate: Math.max(Number(minRate) + 100, Number(maxRate)),
        commissionPercent: 15,
        upiChangeLog: log,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setConfirmed(false);
      setSaveState('success');
      showToast('Platform settings updated!', 'success');
      setTimeout(() => setSaveState('idle'), 1500);
    } catch (err) {
      setSaveState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setSaveState('idle'), 1500);
    } finally {
      setSaving(false);
    }
  };

  const setupSteps = [
    {
      num: '01',
      title: 'Environment variables',
      body: 'Set VITE_ADMIN_EMAIL, VITE_UPI_ID, VITE_RECAPTCHA_SITE_KEY, VITE_APP_CHECK_KEY, and VITE_EMAILJS_* in your hosting environment.',
    },
    {
      num: '02',
      title: 'Firebase Console & Rules',
      body: 'Enable Google Auth provider, add Authorized Domains, replace the placeholder in firestore.rules & storage.rules with your Admin Gmail, and publish.',
    },
    {
      num: '03',
      title: 'App Check rollout',
      body: 'Leave App Check unenforced until login, verification, booking, UPI proof upload, and SOS have all passed on real devices.',
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <AdminTitleBar
        title="Settings & Setup Guide"
        subtitle="Platform UPI ID, hourly bounds & launch checklist"
        icon={<GearSix size={22} weight="duotone" />}
      />

      <div className="liquid-glass admin-rim rounded-[32px] p-5 flex flex-col gap-3.5">
        <div className="flex items-center gap-2">
          <Sparkle size={18} weight="duotone" className="text-indigo-600 dark:text-cyan-300" />
          <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">Payment &amp; rate settings</h3>
        </div>
        <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
          Platform UPI ID
          <input
            type="text"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="agency@okaxis"
            className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-semibold text-slate-900 dark:text-white outline-none glass-focus"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Min ₹/hr
            <input
              type="number"
              value={minRate}
              onChange={(e) => setMinRate(Number(e.target.value))}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            Max ₹/hr
            <input
              type="number"
              value={maxRate}
              onChange={(e) => setMaxRate(Number(e.target.value))}
              className="h-12 rounded-2xl bg-white/45 dark:bg-white/10 border border-white/45 dark:border-white/20 px-4 text-sm font-bold text-slate-900 dark:text-white outline-none tabular-nums glass-focus"
            />
          </label>
        </div>
        <AnimatedCheckbox
          checked={confirmed}
          onChange={setConfirmed}
          label="Confirm I double-checked this platform UPI ID"
        />
        <GlassButton
          fullWidth
          gradient="indigo-cyan"
          asyncState={saveState}
          successLabel="Settings saved!"
          onClick={handleSave}
        >
          Save settings
        </GlassButton>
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
