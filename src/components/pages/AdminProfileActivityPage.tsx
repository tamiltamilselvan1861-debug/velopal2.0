import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRinging,
  Camera,
  Check,
  Checks,
  Clock,
  MapPin,
  PhoneCall,
  ShieldCheck,
  Sparkle,
  Translate,
  UserCircle,
  UserPlus,
  PencilSimpleLine,
  IdentificationCard,
  CalendarCheck,
  CurrencyInr,
  Lifebuoy,
  Siren,
  Wallet,
  ArrowCounterClockwise,
  ArrowRight,
} from '@phosphor-icons/react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { formatActivityDateTime, normalizeStringArray, resolveAdminActivitySubPage } from '../../lib/profileActivity';
import { computeProfileCompleteness, sanitizeErrorMessage } from '../../utils/logic';
import type {
  AdminProfileActivityEvent,
  PartnerListing,
  ProfileActivityEventType,
  SubPage,
  UserProfile,
} from '../../types';
import { BottomSheet } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { LiquidCopy } from '../glass/SpecialButtons';
import {
  AdminEmptyState,
  AdminSearchPill,
  AdminSkeletonList,
  GlassFilterPills,
  RollingNumber,
  StatusChip,
} from '../glass/AdminPrimitives';

type ActivityFilter = 'all' | 'unread' | 'created' | 'updates' | 'bookings' | 'payments' | 'support' | 'photo' | 'safety';

const EVENT_ICON: Record<ProfileActivityEventType, React.ReactNode> = {
  profile_created: <UserPlus size={18} weight="duotone" />,
  profile_completed: <Sparkle size={18} weight="duotone" />,
  profile_updated: <PencilSimpleLine size={18} weight="duotone" />,
  photo_changed: <Camera size={18} weight="duotone" />,
  languages_updated: <Translate size={18} weight="duotone" />,
  interests_updated: <Sparkle size={18} weight="duotone" />,
  emergency_updated: <PhoneCall size={18} weight="duotone" />,
  partner_application: <IdentificationCard size={18} weight="duotone" />,
  partner_profile_edited: <IdentificationCard size={18} weight="duotone" />,
  booking_created: <CalendarCheck size={18} weight="duotone" />,
  booking_status: <CalendarCheck size={18} weight="duotone" />,
  booking_cancelled: <CalendarCheck size={18} weight="duotone" />,
  payment_submitted: <CurrencyInr size={18} weight="duotone" />,
  payment_verified: <CurrencyInr size={18} weight="duotone" />,
  payout_requested: <Wallet size={18} weight="duotone" />,
  refund_requested: <ArrowCounterClockwise size={18} weight="duotone" />,
  support_created: <Lifebuoy size={18} weight="duotone" />,
  sos_submitted: <Siren size={18} weight="duotone" />,
};

const EVENT_TONE: Record<ProfileActivityEventType, 'approved' | 'pending' | 'rejected' | 'neutral'> = {
  profile_created: 'approved',
  profile_completed: 'approved',
  profile_updated: 'pending',
  photo_changed: 'neutral',
  languages_updated: 'neutral',
  interests_updated: 'neutral',
  emergency_updated: 'rejected',
  partner_application: 'pending',
  partner_profile_edited: 'pending',
  booking_created: 'approved',
  booking_status: 'pending',
  booking_cancelled: 'rejected',
  payment_submitted: 'pending',
  payment_verified: 'approved',
  payout_requested: 'pending',
  refund_requested: 'rejected',
  support_created: 'pending',
  sos_submitted: 'rejected',
};

const EVENT_SHORT_LABEL: Record<ProfileActivityEventType, string> = {
  profile_created: 'New User',
  profile_completed: 'Completed',
  profile_updated: 'Updated',
  photo_changed: 'Photo',
  languages_updated: 'Languages',
  interests_updated: 'Interests',
  emergency_updated: 'Emergency',
  partner_application: 'KYC Proof',
  partner_profile_edited: 'Partner Edit',
  booking_created: 'Booking',
  booking_status: 'Status',
  booking_cancelled: 'Cancelled',
  payment_submitted: 'Payment',
  payment_verified: 'Verified',
  payout_requested: 'Payout',
  refund_requested: 'Refund',
  support_created: 'Support',
  sos_submitted: 'SOS',
};

function isSafeImageSrc(url?: string): boolean {
  if (!url) return false;
  return url.startsWith('https://') || url.startsWith('data:image/');
}

export const AdminProfileActivityPage: React.FC<{
  isAuthorizedAdmin: boolean;
  onOpenSubPage?: (page: SubPage) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ isAuthorizedAdmin, onOpenSubPage, showToast }) => {
  const [events, setEvents] = useState<AdminProfileActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [markingAll, setMarkingAll] = useState(false);

  const [selectedEvent, setSelectedEvent] = useState<AdminProfileActivityEvent | null>(null);
  const [liveUser, setLiveUser] = useState<UserProfile | null>(null);
  const [livePartner, setLivePartner] = useState<PartnerListing | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    const unsub = onSnapshot(
      query(collection(db, 'admin_profile_activity'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminProfileActivityEvent, 'id'>),
        }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setEvents(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        showToast(sanitizeErrorMessage(err), 'error');
      }
    );
    return unsub;
  }, [isAuthorizedAdmin, showToast]);

  const unreadCount = useMemo(() => events.filter((e) => !e.read).length, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (filter === 'unread' && e.read) return false;
      if (filter === 'created' && e.eventType !== 'profile_created') return false;
      if (
        filter === 'updates' &&
        !['profile_updated', 'profile_completed', 'languages_updated', 'interests_updated', 'partner_profile_edited'].includes(e.eventType)
      ) {
        return false;
      }
      if (filter === 'bookings' && !['booking_created', 'booking_status', 'booking_cancelled'].includes(e.eventType)) return false;
      if (
        filter === 'payments' &&
        !['payment_submitted', 'payment_verified', 'payout_requested', 'refund_requested', 'partner_application'].includes(e.eventType)
      ) {
        return false;
      }
      if (filter === 'support' && e.eventType !== 'support_created') return false;
      if (filter === 'photo' && e.eventType !== 'photo_changed') return false;
      if (filter === 'safety' && !['emergency_updated', 'sos_submitted'].includes(e.eventType)) return false;
      if (!q) return true;
      return `${e.displayName} ${e.userId} ${e.city || ''} ${e.district || ''} ${e.title} ${e.summary}`
        .toLowerCase()
        .includes(q);
    });
  }, [events, filter, search]);

  if (!isAuthorizedAdmin) return null;

  const handleOpenNotification = async (item: AdminProfileActivityEvent) => {
    setSelectedEvent(item);
    setLiveUser(null);
    setLivePartner(null);
    setLoadingProfile(true);

    if (!item.read) {
      updateDoc(doc(db, 'admin_profile_activity', item.id), { read: true }).catch(() => {});
    }

    try {
      const [uSnap, pSnap] = await Promise.all([
        getDoc(doc(db, 'users', item.userId)),
        getDoc(doc(db, 'partners', item.userId)),
      ]);
      if (uSnap.exists()) {
        setLiveUser(uSnap.data() as UserProfile);
      }
      if (pSnap.exists()) {
        setLivePartner(pSnap.data() as PartnerListing);
      }
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = events.filter((e) => !e.read);
    if (unread.length === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      const batch = writeBatch(db);
      unread.slice(0, 450).forEach((item) => {
        batch.update(doc(db, 'admin_profile_activity', item.id), { read: true });
      });
      await batch.commit();
      showToast('All notifications marked read.', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setMarkingAll(false);
    }
  };

  // Resolved profile snapshot for the detail modal (prefer live Firestore doc, fall back to event snapshot)
  const resolvedAvatar =
    (isSafeImageSrc(liveUser?.photoThumb) && liveUser?.photoThumb) ||
    (isSafeImageSrc(liveUser?.photoURL) && liveUser?.photoURL) ||
    (isSafeImageSrc(selectedEvent?.photoThumb) && selectedEvent?.photoThumb) ||
    (isSafeImageSrc(selectedEvent?.photoURL) && selectedEvent?.photoURL) ||
    '';

  const resolvedName = liveUser?.displayName || selectedEvent?.displayName || 'VeloPal Member';
  const resolvedUid = liveUser?.uid || selectedEvent?.userId || '';
  const resolvedDistrict = liveUser?.district || selectedEvent?.district || '';
  const resolvedCity = liveUser?.city || selectedEvent?.city || '';
  const resolvedHasCoords =
    (typeof liveUser?.approxLat === 'number' && typeof liveUser?.approxLng === 'number') ||
    (Boolean(selectedEvent?.locationPermitted) &&
      typeof selectedEvent?.approxLat === 'number' &&
      typeof selectedEvent?.approxLng === 'number');
  const resolvedLat =
    typeof liveUser?.approxLat === 'number' ? liveUser.approxLat : selectedEvent?.approxLat ?? null;
  const resolvedLng =
    typeof liveUser?.approxLng === 'number' ? liveUser.approxLng : selectedEvent?.approxLng ?? null;

  const resolvedLanguages = normalizeStringArray([
    ...(liveUser?.languages || selectedEvent?.languages || []),
    ...(livePartner?.languages || []),
  ]);
  const resolvedInterests = normalizeStringArray([
    ...(liveUser?.interests || selectedEvent?.interests || []),
    ...(livePartner?.interests || []),
    ...(livePartner?.activities || []),
  ]);
  const resolvedEmergency =
    liveUser?.emergencyContact !== undefined
      ? liveUser.emergencyContact
      : selectedEvent?.emergencyContact || null;

  const resolvedCompleteness = liveUser
    ? computeProfileCompleteness({
        displayName: liveUser.displayName,
        photoURL: liveUser.photoURL,
        photoThumb: liveUser.photoThumb,
        phone: liveUser.phone,
        dob: liveUser.dob,
        district: liveUser.district,
        city: liveUser.city,
        bio: liveUser.bio,
        languages: liveUser.languages,
        emergencyContact: liveUser.emergencyContact,
      })
    : {
        percent: selectedEvent?.completionPercent ?? 0,
        missing: selectedEvent?.completionMissing ?? [],
      };

  return (
    <div className="flex flex-col gap-4 pb-6">
      <div className="liquid-glass admin-rim rounded-[28px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-[16px] bg-gradient-to-br from-indigo-500/30 to-cyan-400/25 border border-cyan-300/40 flex items-center justify-center text-indigo-800 dark:text-cyan-200 shrink-0">
            <BellRinging size={22} weight="duotone" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                Profile Activity
              </h2>
              {unreadCount > 0 && (
                <span className="min-w-[24px] h-5 px-2 rounded-full bg-cyan-300 text-slate-950 text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                  <RollingNumber value={unreadCount} />
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-white/70 truncate">
              Real-time sign-ups, profile updates & safety details
            </p>
          </div>
        </div>
        {unreadCount > 0 && (
          <GlassButton size="sm" variant="secondary" disabled={markingAll} onClick={handleMarkAllRead}>
            <Checks size={15} weight="bold" /> Mark all read
          </GlassButton>
        )}
      </div>

      <AdminSearchPill
        value={search}
        onChange={setSearch}
        placeholder="Search name, user ID, city, or event…"
        resultCount={filtered.length}
      />

      <GlassFilterPills
        layoutId="admin-profile-activity-filter"
        value={filter}
        onChange={(v) => setFilter(v as ActivityFilter)}
        options={[
          { id: 'all', label: 'All', count: events.length },
          { id: 'unread', label: 'Unread', count: unreadCount },
          { id: 'created', label: 'New', count: events.filter((e) => e.eventType === 'profile_created').length },
          {
            id: 'updates',
            label: 'Updates',
            count: events.filter((e) =>
              ['profile_updated', 'profile_completed', 'languages_updated', 'interests_updated', 'partner_profile_edited'].includes(e.eventType)
            ).length,
          },
          {
            id: 'bookings',
            label: 'Bookings',
            count: events.filter((e) => ['booking_created', 'booking_status', 'booking_cancelled'].includes(e.eventType)).length,
          },
          {
            id: 'payments',
            label: 'Money & KYC',
            count: events.filter((e) =>
              ['payment_submitted', 'payment_verified', 'payout_requested', 'refund_requested', 'partner_application'].includes(e.eventType)
            ).length,
          },
          { id: 'support', label: 'Support', count: events.filter((e) => e.eventType === 'support_created').length },
          { id: 'photo', label: 'Photo', count: events.filter((e) => e.eventType === 'photo_changed').length },
          {
            id: 'safety',
            label: 'Safety & SOS',
            count: events.filter((e) => ['emergency_updated', 'sos_submitted'].includes(e.eventType)).length,
          },
        ]}
      />

      {loading ? (
        <AdminSkeletonList />
      ) : filtered.length === 0 ? (
        <AdminEmptyState
          icon={<BellRinging size={30} weight="duotone" />}
          subtitle="User profile creations and updates will appear here in real time."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((item) => {
            const avatarSrc =
              (isSafeImageSrc(item.photoThumb) && item.photoThumb) ||
              (isSafeImageSrc(item.photoURL) && item.photoURL) ||
              '';
            const placeLabel = [item.city, item.district].filter(Boolean).join(', ');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleOpenNotification(item)}
                className={`w-full text-left liquid-glass-lite admin-rim rounded-[28px] p-4 flex items-start gap-3.5 cursor-pointer transition-transform active:scale-[0.99] glass-focus ${
                  !item.read ? 'ring-1 ring-cyan-300/60 bg-indigo-500/10' : ''
                }`}
              >
                <div className="relative shrink-0">
                  <div className="w-12 h-12 rounded-full overflow-hidden border border-white/40 bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-extrabold text-sm">
                    {avatarSrc ? (
                      <img src={avatarSrc} alt={item.displayName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      (item.displayName || 'V').slice(0, 1)
                    )}
                  </div>
                  {!item.read && (
                    <span
                      aria-label="Unread"
                      className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-cyan-300 ring-2 ring-slate-950"
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                      {item.title}
                    </p>
                    <StatusChip label={EVENT_SHORT_LABEL[item.eventType]} tone={EVENT_TONE[item.eventType]} />
                  </div>

                  <p className="text-xs text-slate-700 dark:text-white/80 leading-relaxed">{item.summary}</p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-600 dark:text-white/65">
                    <span className="inline-flex items-center gap-1 text-slate-800 dark:text-white/90">
                      {EVENT_ICON[item.eventType]} {item.displayName}
                    </span>
                    <span className="font-mono text-[10px] opacity-80 truncate max-w-[140px]">
                      ID: {item.userId.slice(0, 12)}…
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Check size={12} weight="bold" className="text-emerald-500" />
                      {item.completionPercent}% complete
                    </span>
                    {placeLabel && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={12} weight="duotone" className="text-cyan-500" />
                        {placeLabel}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock size={12} weight="duotone" />
                      {formatActivityDateTime(item.createdAt)}
                    </span>
                  </div>

                  {(item.changedFields?.length > 0 || item.emergencyContact) && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {item.changedFields.slice(0, 5).map((f) => (
                        <span
                          key={f}
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/35 dark:bg-white/10 text-slate-800 dark:text-white/80 border border-white/25"
                        >
                          {f === 'emergencyContact' ? 'Emergency contact' : f}
                        </span>
                      ))}
                      {item.locationPermitted && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-400/20 text-cyan-800 dark:text-cyan-200 border border-cyan-300/35">
                          GPS permitted
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Authorized Admin User Profile Detail Sheet */}
      <BottomSheet
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title="Member profile (Admin view)"
      >
        {selectedEvent && (
          <div className="flex flex-col gap-4 pb-2">
            {/* Header identity */}
            <div className="flex items-center gap-3.5">
              <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-cyan-300/60 bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white text-2xl font-extrabold shrink-0">
                {resolvedAvatar ? (
                  <img src={resolvedAvatar} alt={resolvedName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  (resolvedName || 'V').slice(0, 1)
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                    {resolvedName}
                  </h3>
                  <StatusChip
                    label={liveUser?.blocked ? 'blocked' : liveUser?.partnerStatus || 'member'}
                    tone={liveUser?.blocked ? 'rejected' : liveUser?.partnerStatus === 'approved' ? 'approved' : 'neutral'}
                  />
                </div>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-[11px] font-mono text-slate-600 dark:text-white/70 truncate max-w-[190px]">
                    {resolvedUid}
                  </span>
                  {resolvedUid && <LiquidCopy value={resolvedUid} label="Copy ID" />}
                </div>
              </div>
            </div>

            {loadingProfile && (
              <p className="text-xs text-slate-600 dark:text-white/70">Loading latest profile details…</p>
            )}

            {/* Latest event summary */}
            <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {selectedEvent.title}
                </span>
                <StatusChip label={EVENT_SHORT_LABEL[selectedEvent.eventType]} tone={EVENT_TONE[selectedEvent.eventType]} />
              </div>
              <p className="text-xs text-slate-700 dark:text-white/80">{selectedEvent.summary}</p>
              <p className="text-[11px] text-slate-600 dark:text-white/60 tabular-nums">
                Activity time: {formatActivityDateTime(selectedEvent.createdAt)}
              </p>
            </div>

            {/* Profile completion */}
            <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span className="text-slate-800 dark:text-white">Profile completion</span>
                <span className="font-dot text-cyan-600 dark:text-cyan-300 tabular-nums">
                  {resolvedCompleteness.percent}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/25 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400"
                  style={{ width: `${resolvedCompleteness.percent}%` }}
                />
              </div>
              {resolvedCompleteness.missing.length > 0 && (
                <p className="text-[11px] text-slate-600 dark:text-white/65">
                  Missing: {resolvedCompleteness.missing.join(', ')}
                </p>
              )}
            </div>

            {/* Dates & Location */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-white/60">Account created</span>
                <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatActivityDateTime(liveUser?.createdAt || selectedEvent.accountCreatedAt)}
                </span>
              </div>
              <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-1">
                <span className="text-[11px] font-bold text-slate-600 dark:text-white/60">Latest profile update</span>
                <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatActivityDateTime(liveUser?.updatedAt || selectedEvent.profileUpdatedAt || selectedEvent.createdAt)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-1.5 text-xs">
              <div className="flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-white">
                <MapPin size={15} weight="duotone" className="text-cyan-500" /> Location
              </div>
              <p className="text-slate-700 dark:text-white/80">
                {[resolvedCity, resolvedDistrict].filter(Boolean).join(', ') || 'Not selected yet'}
              </p>
              {resolvedHasCoords && resolvedLat !== null && resolvedLng !== null ? (
                <p className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300 tabular-nums">
                  Permitted approx. location: {resolvedLat.toFixed(2)}, {resolvedLng.toFixed(2)}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-white/55">
                  Device location not permitted by user.
                </p>
              )}
            </div>

            {/* Languages & Interests */}
            <div className="rounded-2xl liquid-glass p-3.5 flex flex-col gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-white">
                <Translate size={15} weight="duotone" className="text-indigo-500" /> Languages & interests
              </div>
              <div className="flex flex-wrap gap-1.5">
                {resolvedLanguages.length > 0 ? (
                  resolvedLanguages.map((l) => (
                    <span key={`l-${l}`} className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-800 dark:text-indigo-200 border border-indigo-400/30">
                      {l}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-500 dark:text-white/55">No languages set</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {resolvedInterests.length > 0 ? (
                  resolvedInterests.map((it) => (
                    <span key={`i-${it}`} className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-800 dark:text-cyan-200 border border-cyan-400/30">
                      {it}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-500 dark:text-white/55">No interests added yet</span>
                )}
              </div>
            </div>

            {/* Emergency Contact — strictly restricted to authorized admins */}
            <div className="rounded-2xl liquid-glass p-3.5 border border-rose-400/35 bg-rose-500/10 flex flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-rose-700 dark:text-rose-200">
                  <PhoneCall size={15} weight="duotone" /> Emergency contact
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 dark:text-white/70">
                  <ShieldCheck size={12} weight="duotone" /> Admin only
                </span>
              </div>
              {resolvedEmergency && (resolvedEmergency.name || resolvedEmergency.phone) ? (
                <div className="flex flex-col gap-0.5 text-slate-800 dark:text-white/90">
                  <p className="font-bold">
                    {resolvedEmergency.name || 'Unnamed'} ({resolvedEmergency.relation || 'Family'})
                  </p>
                  {resolvedEmergency.phone && (
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums">{resolvedEmergency.phone}</span>
                      <LiquidCopy value={resolvedEmergency.phone} label="Copy" />
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-slate-600 dark:text-white/65">No emergency contact added yet.</p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              {onOpenSubPage && (
                <GlassButton
                  fullWidth
                  gradient="indigo-cyan"
                  onClick={() => {
                    const target = resolveAdminActivitySubPage(selectedEvent.eventType);
                    setSelectedEvent(null);
                    onOpenSubPage(target);
                  }}
                >
                  Open queue screen <ArrowRight size={15} weight="bold" />
                </GlassButton>
              )}
              <GlassButton fullWidth variant="secondary" onClick={() => setSelectedEvent(null)}>
                <UserCircle size={16} weight="duotone" /> Close profile
              </GlassButton>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
