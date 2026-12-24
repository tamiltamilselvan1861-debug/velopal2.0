import React, { useState, useEffect } from 'react';
import {
  CalendarCheck,
  FileText,
  PhoneCall,
  Handshake,
  ChartLineUp,
  Wallet,
  PencilSimpleLine,
  IdentificationCard,
  ShieldCheck,
  GearSix,
  SignOut,
  Check,
  Trash,
  LockSimple,
  CaretRight,
  Bell,
  Receipt,
  Lifebuoy,
  EnvelopeOpen,
  EnvelopeSimple,
  Siren,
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
  deleteDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, getFirebaseRuntimeDebug, signOutUser } from '../../lib/firebase';
import { buildProfileSnapshotFromUser, emitAdminProfileActivity } from '../../lib/profileActivity';
import {
  AGENCY_LINE,
  APP_VERSION,
  PRIVACY_NOTICE_SECTIONS,
  TERMS_SECTIONS,
} from '../../constants/config';
import { getEnvAuditList } from '../../constants/env';
import type { AppNotification, ReceiptRecord, SosAlert, SubPage, UserMode, UserProfile } from '../../types';
import { EmptyState, GlassPanel, StatusLabel, VerifiedTick } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { HoldToConfirm, ThemeToggle } from '../glass/SpecialButtons';
import { downloadReceiptPdf } from '../../lib/receiptPdf';

import {
  BellRinging,
  SpeakerHigh,
  DownloadSimple,
  MoonStars,
  Play,
  SlidersHorizontal,
  UserCircleGear,
} from '@phosphor-icons/react';
import {
  DEFAULT_NOTIFICATION_PREFS,
  SOUND_TUNES,
  normalizeSoundPrefs,
  playNotificationSound,
  previewTune,
  unlockAudio,
} from '../../lib/sound';
import {
  readCachedSoundPrefs,
  saveUserNotificationPrefs,
  saveUserSoundPrefs,
} from '../../lib/soundPrefsStore';
import { formatActivityDateTime } from '../../lib/profileActivity';
import {
  buildLocalizedPushCopy,
  createAppNotification,
  deleteFcmTokenOnSignOut,
  requestAndSaveFcmToken,
  showSystemNotification,
} from '../../lib/push';
import { requestNotificationPermission } from '../../lib/permissions';
import {
  DAILY_SMART_LIMIT_OPTIONS,
  NEARBY_RADIUS_OPTIONS_KM,
  classifyNotificationCategory,
  syncPermittedApproxLocation,
  type NotificationCategory,
} from '../../lib/smartNotifications';
import {
  computeProfileCompleteness,
  formatINR,
  isValidIndianPhone,
  normalizePhoneNumber,
  sanitizeErrorMessage,
} from '../../utils/logic';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { GlassFilterPills } from '../glass/AdminPrimitives';
import type { NotificationPrefs, SoundPrefs, SoundTuneId } from '../../types';

export const ProfilePage: React.FC<{
  userProfile: UserProfile;
  mode: UserMode;
  onChangeMode: (m: UserMode) => void;
  isAdmin: boolean;
  onOpenSubPage: (page: SubPage) => void;
  onGoBookings: () => void;
}> = ({
  userProfile,
  mode,
  onChangeMode,
  isAdmin,
  onOpenSubPage,
  onGoBookings,
}) => {
  const isApproved = userProfile.partnerStatus === 'approved';
  const avatarSrc = userProfile.photoThumb || userProfile.photoURL;
  const completeness = computeProfileCompleteness(userProfile);

  const customerItems: Array<{ label: string; icon: React.ReactNode; onClick: () => void; locked?: boolean }> = [
    { label: 'My Profile & Edit', icon: <UserCircleGear size={20} weight="duotone" />, onClick: () => onOpenSubPage('profile_edit') },
    { label: 'My Bookings', icon: <CalendarCheck size={20} weight="duotone" />, onClick: onGoBookings },
    { label: 'Payment Receipts', icon: <Receipt size={20} weight="duotone" />, onClick: () => onOpenSubPage('receipts') },
    { label: 'Support & Help', icon: <Lifebuoy size={20} weight="duotone" />, onClick: () => onOpenSubPage('support') },
    { label: 'Permissions', icon: <SlidersHorizontal size={20} weight="duotone" />, onClick: () => onOpenSubPage('permissions') },
    { label: 'Terms & Conditions', icon: <FileText size={20} weight="duotone" />, onClick: () => onOpenSubPage('terms') },
    { label: 'Emergency Contact & Safety', icon: <PhoneCall size={20} weight="duotone" />, onClick: () => onOpenSubPage('emergency') },
    { label: 'Become a Partner', icon: <Handshake size={20} weight="duotone" />, onClick: () => onChangeMode('partner') },
  ];

  const partnerItems: Array<{ label: string; icon: React.ReactNode; onClick: () => void; locked?: boolean }> = [
    { label: 'My Profile & Edit', icon: <UserCircleGear size={20} weight="duotone" />, onClick: () => onOpenSubPage('profile_edit') },
    {
      label: 'Partner Dashboard',
      icon: <ChartLineUp size={20} weight="duotone" />,
      onClick: () => onOpenSubPage('partner_dashboard'),
      locked: !isApproved,
    },
    {
      label: 'Wallet',
      icon: <Wallet size={20} weight="duotone" />,
      onClick: () => onOpenSubPage('partner_wallet'),
      locked: !isApproved,
    },
    {
      label: 'Edit Your Partner Listing',
      icon: <PencilSimpleLine size={20} weight="duotone" />,
      onClick: () => onOpenSubPage('partner_listing'),
      locked: !isApproved,
    },
    {
      label: 'ID Verification',
      icon: <IdentificationCard size={20} weight="duotone" />,
      onClick: () => onOpenSubPage('partner_verification'),
    },
    { label: 'Support & Help', icon: <Lifebuoy size={20} weight="duotone" />, onClick: () => onOpenSubPage('support') },
    { label: 'Permissions', icon: <SlidersHorizontal size={20} weight="duotone" />, onClick: () => onOpenSubPage('permissions') },
    { label: 'Terms & Conditions', icon: <FileText size={20} weight="duotone" />, onClick: () => onOpenSubPage('terms') },
    { label: 'Emergency Contact & Safety', icon: <PhoneCall size={20} weight="duotone" />, onClick: () => onOpenSubPage('emergency') },
  ];

  const menu = mode === 'customer' ? customerItems : partnerItems;

  return (
    <div className="flex flex-col gap-5">
      <GlassPanel strong glint className="p-5 flex flex-col gap-4">
        <div className="flex items-center gap-4">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={userProfile.displayName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full object-cover border-2 border-white/50"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center text-white text-2xl font-extrabold">
              {userProfile.displayName.slice(0, 1)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
              <span className="truncate">{userProfile.displayName}</span>
              {isApproved && <VerifiedTick size={18} />}
            </h1>
            <p className="text-xs text-slate-600 dark:text-white/70">
              {userProfile.city ? `${userProfile.city}, ${userProfile.district}` : 'Set your Tamil Nadu city'}
            </p>
            <div className="mt-1">
              <StatusLabel
                status={isAdmin ? 'Admin' : mode === 'partner' ? `Partner (${userProfile.partnerStatus.replace(/_/g, ' ')})` : 'Customer mode'}
                tone={isAdmin ? 'info' : isApproved ? 'success' : 'neutral'}
              />
            </div>
          </div>
          <GlassButton variant="icon" aria-label="Settings" onClick={() => onOpenSubPage('settings')}>
            <GearSix size={20} weight="duotone" />
          </GlassButton>
        </div>

        {/* Profile completeness mini bar */}
        <button
          type="button"
          onClick={() => onOpenSubPage('profile_edit')}
          className="w-full rounded-2xl bg-white/25 dark:bg-white/8 border border-white/25 px-3.5 py-2.5 text-left cursor-pointer hover:bg-white/35 dark:hover:bg-white/12 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
            <span className="text-slate-800 dark:text-white/90">
              Profile completeness · {completeness.percent}%
            </span>
            <span className="text-pink-600 dark:text-cyan-300 font-extrabold">
              {completeness.percent < 100 ? 'Edit' : 'View'}
            </span>
          </div>
          <div className="h-2 rounded-full bg-white/25 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-pink-500 via-violet-500 to-cyan-400 transition-all duration-300"
              style={{ width: `${completeness.percent}%` }}
            />
          </div>
        </button>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-full liquid-glass">
          {(['customer', 'partner'] as UserMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeMode(m)}
              className={`h-10 rounded-full text-xs font-extrabold capitalize transition-all cursor-pointer glass-focus ${
                mode === m
                  ? 'bg-white text-slate-950 shadow-md'
                  : 'text-slate-700 dark:text-white/75'
              }`}
            >
              {m} Mode
            </button>
          ))}
        </div>
      </GlassPanel>

      {/* Admin-only shortcut */}
      {isAdmin && (
        <GlassButton fullWidth onClick={() => onOpenSubPage('admin_dashboard')}>
          <ShieldCheck size={18} weight="duotone" />
          Admin Dashboard
        </GlassButton>
      )}

      {/* Role-scoped menu (Notifications intentionally NOT here — lives in header bell) */}
      <div className="flex flex-col gap-2.5">
        {menu.map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={item.locked}
            onClick={item.onClick}
            className={`w-full h-14 px-4 rounded-[22px] liquid-glass liquid-rim flex items-center justify-between gap-3 text-left glass-focus transition-all ${
              item.locked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-white/20 dark:hover:bg-white/12'
            }`}
          >
            <div className="flex items-center gap-3 text-slate-900 dark:text-white">
              <span className="text-pink-500 dark:text-pink-300">{item.icon}</span>
              <span className="text-sm font-bold">{item.label}</span>
            </div>
            {item.locked ? (
              <span className="text-[11px] font-bold flex items-center gap-1 text-slate-600 dark:text-white/60">
                <LockSimple size={14} weight="duotone" /> Verify ID first
              </span>
            ) : (
              <CaretRight size={18} weight="bold" className="text-slate-500 dark:text-white/50" />
            )}
          </button>
        ))}
      </div>

      <GlassButton
        variant="secondary"
        fullWidth
        onClick={async () => {
          await deleteFcmTokenOnSignOut(userProfile.uid);
          await signOutUser();
        }}
      >
        <SignOut size={18} weight="duotone" />
        Sign out
      </GlassButton>
    </div>
  );
};

export const NotificationsPage: React.FC<{
  userProfile: UserProfile;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error', actionLabel?: string, onAction?: () => void) => void;
  onOpenTarget?: (notif: AppNotification) => void;
}> = ({ userProfile, showToast, onOpenTarget }) => {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [filter, setFilter] = useState<NotificationCategory>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', userProfile.uid),
      limit(60)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setItems(list);
    }, () => {
      setItems([]);
    });
    return unsub;
  }, [userProfile.uid]);

  const counts = {
    all: items.length,
    unread: items.filter((i) => !i.read).length,
    bookings: items.filter((i) => classifyNotificationCategory(i) === 'bookings').length,
    partner: items.filter((i) => classifyNotificationCategory(i) === 'partner').length,
    approvals: items.filter((i) => classifyNotificationCategory(i) === 'approvals').length,
    payments: items.filter((i) => classifyNotificationCategory(i) === 'payments').length,
    support: items.filter((i) => classifyNotificationCategory(i) === 'support').length,
    fun: items.filter((i) => classifyNotificationCategory(i) === 'fun').length,
  };

  const visible = items.filter((i) => {
    if (filter === 'all') return true;
    if (filter === 'unread') return !i.read;
    return classifyNotificationCategory(i) === filter;
  });

  const markAllRead = async () => {
    try {
      const unread = items.filter((i) => !i.read);
      await Promise.all(unread.map((u) => updateDoc(doc(db, 'notifications', u.id), { read: true })));
      showToast('All marked as read.', 'success');
    } catch {
      showToast('Could not mark notifications as read.', 'error');
    }
  };

  const toggleReadStatus = async (notif: AppNotification) => {
    try {
      await updateDoc(doc(db, 'notifications', notif.id), { read: !notif.read });
    } catch {
      showToast('Could not update notification status.', 'error');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const deleteNotification = async (notif: AppNotification) => {
    const { id, ...rest } = notif;
    try {
      await deleteDoc(doc(db, 'notifications', id));
      showToast('Notification deleted', 'info', 'Undo', async () => {
        try {
          await setDoc(doc(db, 'notifications', id), rest);
          showToast('Notification restored.', 'success');
        } catch {
          showToast('Could not restore notification.', 'error');
        }
      });
    } catch {
      showToast('Could not delete notification.', 'error');
    }
  };

  const categoryLabel: Record<Exclude<NotificationCategory, 'all' | 'unread'>, string> = {
    bookings: 'Bookings',
    partner: 'Partner',
    approvals: 'Approvals',
    payments: 'Payments',
    support: 'Support & Safety',
    fun: 'Fun',
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <GlassFilterPills
          layoutId="vp-notif-filter"
          value={filter}
          onChange={(v) => setFilter(v as NotificationCategory)}
          options={[
            { id: 'all', label: 'All', count: counts.all },
            { id: 'unread', label: 'Unread', count: counts.unread },
            { id: 'bookings', label: 'Bookings', count: counts.bookings },
            { id: 'partner', label: 'Partner', count: counts.partner },
            { id: 'approvals', label: 'Approvals', count: counts.approvals },
            { id: 'payments', label: 'Payments', count: counts.payments },
            { id: 'support', label: 'Support', count: counts.support },
            { id: 'fun', label: 'Fun', count: counts.fun },
          ]}
        />
        {items.some((i) => !i.read) && (
          <GlassButton variant="secondary" size="sm" onClick={markAllRead}>
            <Check size={15} weight="bold" /> Mark all read
          </GlassButton>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="flex items-center justify-between liquid-glass rounded-full px-4 py-2 text-xs font-bold">
          <span>{selectedIds.length} selected</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(visible.map((v) => v.id))}
              className="underline cursor-pointer"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={async () => {
                await Promise.all(
                  selectedIds.map((id) => updateDoc(doc(db, 'notifications', id), { read: true }))
                );
                setSelectedIds([]);
              }}
              className="text-emerald-500 underline cursor-pointer"
            >
              Mark read
            </button>
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={<Bell size={30} weight="duotone" />}
          title="All caught up"
          subtitle="Updates about bookings, payments, approvals, support, and safety will appear here."
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {visible.map((n) => {
            const cat = classifyNotificationCategory(n);
            return (
              <GlassPanel key={n.id} className="p-4 flex items-start justify-between gap-2.5">
                <button
                  type="button"
                  className="flex-1 min-w-0 text-left cursor-pointer glass-focus rounded-xl"
                  onClick={async () => {
                    if (!n.read) {
                      updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => {});
                    }
                    onOpenTarget?.(n);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    toggleSelect(n.id);
                  }}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    {!n.read && <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />}
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">{n.title}</p>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/30 dark:bg-white/10 text-slate-700 dark:text-white/75 border border-white/25">
                      {categoryLabel[cat]}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-white/75 mt-1">{n.body}</p>
                  <div className="flex items-center gap-2 mt-1.5 text-[10px] font-semibold text-slate-500 dark:text-white/55 tabular-nums">
                    <span>{formatActivityDateTime(n.createdAt)}</span>
                    <span className="text-pink-600 dark:text-cyan-300 font-bold">Tap to open</span>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label={n.read ? `Mark ${n.title} as unread` : `Mark ${n.title} as read`}
                    title={n.read ? 'Mark unread' : 'Mark read'}
                    onClick={() => toggleReadStatus(n)}
                    className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center text-slate-700 dark:text-white/80 cursor-pointer shrink-0"
                  >
                    {n.read ? <EnvelopeSimple size={16} weight="duotone" /> : <EnvelopeOpen size={16} weight="duotone" />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete notification ${n.title}`}
                    onClick={() => deleteNotification(n)}
                    className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center text-rose-500 cursor-pointer shrink-0"
                  >
                    <Trash size={16} weight="duotone" />
                  </button>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const SettingsPage: React.FC<{
  userProfile: UserProfile;
  dark: boolean;
  onToggleTheme: () => void;
  reduceEffects: boolean;
  onToggleReduceEffects: () => void;
  isAdmin: boolean;
  authProvider: string;
  emailVerified: boolean;
  onOpenPrivacy: () => void;
  onOpenPermissions: () => void;
  onResetSosPosition?: () => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({
  userProfile,
  dark,
  onToggleTheme,
  reduceEffects,
  onToggleReduceEffects,
  isAdmin,
  authProvider,
  emailVerified,
  onOpenPrivacy,
  onOpenPermissions,
  onResetSosPosition,
  showToast,
}) => {
  const debug = getFirebaseRuntimeDebug();
  const envMissing = isAdmin ? getEnvAuditList().filter((k) => k.status === 'missing') : [];
  const { canInstall, isInstalled, isIOSNonStandalone, promptInstall } = usePWAInstall();

  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({
    ...DEFAULT_NOTIFICATION_PREFS,
    ...(userProfile.notificationPrefs || {}),
  });
  const [soundPrefs, setSoundPrefs] = useState<SoundPrefs>(() =>
    normalizeSoundPrefs(userProfile.soundPrefs || readCachedSoundPrefs(userProfile.uid))
  );
  const [testingPush, setTestingPush] = useState(false);
  const [syncingLoc, setSyncingLoc] = useState(false);
  const [savingSound, setSavingSound] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  // Sync preferences when user switches accounts or Firestore hydrates saved values
  useEffect(() => {
    setNotifPrefs({
      ...DEFAULT_NOTIFICATION_PREFS,
      ...(userProfile.notificationPrefs || {}),
    });
  }, [userProfile.uid, userProfile.notificationPrefs]);

  useEffect(() => {
    setSoundPrefs(
      normalizeSoundPrefs(userProfile.soundPrefs || readCachedSoundPrefs(userProfile.uid))
    );
  }, [
    userProfile.uid,
    userProfile.soundPrefs?.enabled,
    userProfile.soundPrefs?.volume,
    userProfile.soundPrefs?.tune,
    userProfile.soundPrefs?.vibrate,
  ]);

  const persistNotifPrefs = async (next: NotificationPrefs) => {
    const prev = notifPrefs;
    const res = await saveUserNotificationPrefs(userProfile, next);
    if (res.ok && res.data) {
      setNotifPrefs(res.data);
      showToast('Notification preferences saved.', 'success');
    } else {
      setNotifPrefs(prev);
      showToast(res.error || 'Could not save notification preferences.', 'error');
    }
  };

  const persistSoundPrefs = async (next: SoundPrefs) => {
    const prevConfirmed = normalizeSoundPrefs(
      userProfile.soundPrefs || readCachedSoundPrefs(userProfile.uid) || soundPrefs
    );
    const normalized = normalizeSoundPrefs(next);
    setSavingSound(true);
    try {
      const res = await saveUserSoundPrefs(userProfile, normalized);
      if (res.ok && res.data) {
        setSoundPrefs(res.data);
        showToast('Sound preferences saved.', 'success');
      } else {
        setSoundPrefs(prevConfirmed);
        showToast(res.error || 'Could not save sound preferences.', 'error');
      }
    } finally {
      setSavingSound(false);
    }
  };

  const handleTestNotification = async () => {
    setTestingPush(true);
    try {
      await unlockAudio();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        const p = await requestNotificationPermission();
        if (p.ok) await requestAndSaveFcmToken(userProfile.uid);
      }
      const copy = buildLocalizedPushCopy('test_push', userProfile.preferredLanguage || 'en');
      playNotificationSound(soundPrefs, { ...notifPrefs, quietHoursEnabled: false }, false);
      const shown = await showSystemNotification(copy.title, copy.body, {
        tag: 'vp-test',
        targetScreen: 'notifications',
      });
      await createAppNotification({
        userId: userProfile.uid,
        event: 'test_push',
        lang: userProfile.preferredLanguage || 'en',
      });
      showToast(
        shown ? 'Test notification sent!' : 'In-app test alert & cute sound played!',
        'success'
      );
    } finally {
      setTestingPush(false);
    }
  };

  const TogglePill: React.FC<{ on: boolean; onClick: () => void; label: string }> = ({
    on,
    onClick,
    label,
  }) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={`h-9 px-3.5 rounded-full text-xs font-extrabold cursor-pointer transition-colors shrink-0 ${
        on ? 'bg-emerald-400 text-slate-950' : 'liquid-glass text-slate-900 dark:text-white'
      }`}
    >
      {on ? 'On' : 'Off'}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <GlassPanel className="p-5 flex items-center justify-between">
        <div>
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">Appearance</p>
          <p className="text-xs text-slate-600 dark:text-white/70">{dark ? 'Dark liquid glass' : 'Light liquid glass'}</p>
        </div>
        <ThemeToggle dark={dark} onToggle={onToggleTheme} />
      </GlassPanel>

      <GlassPanel className="p-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">Reduce effects</p>
          <p className="text-xs text-slate-600 dark:text-white/70">Lower blur &amp; static background for battery/low-end phones.</p>
        </div>
        <TogglePill on={reduceEffects} onClick={onToggleReduceEffects} label="Toggle reduce effects" />
      </GlassPanel>

      <GlassPanel className="p-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Siren size={17} weight="duotone" className="text-rose-500" />
            Floating SOS button
          </p>
          <p className="text-xs text-slate-600 dark:text-white/70">
            Default position sits directly above the Profile tab across every page.
          </p>
        </div>
        <GlassButton
          size="sm"
          variant="secondary"
          data-testid="reset-sos-position-btn"
          onClick={() => {
            if (onResetSosPosition) {
              onResetSosPosition();
              return;
            }
            try {
              localStorage.removeItem('vp_sos_y');
              localStorage.removeItem('vp_sos_y_posts');
            } catch {
              // ignore
            }
            window.dispatchEvent(new Event('vp:sos-position-reset'));
            showToast('SOS position reset above Profile tab.', 'success');
          }}
        >
          Reset SOS position
        </GlassButton>
      </GlassPanel>

      {/* Install App (PWA) */}
      {(canInstall || isIOSNonStandalone || isInstalled) && (
        <GlassPanel className="p-5 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <DownloadSimple size={17} weight="duotone" className="text-cyan-500" />
              {isInstalled ? 'App installed' : 'Install VeloPal'}
            </p>
            <p className="text-xs text-slate-600 dark:text-white/70">
              {isInstalled
                ? 'Running in standalone Home Screen mode.'
                : isIOSNonStandalone
                ? 'Tap Share → Add to Home Screen for push alerts.'
                : 'Install for quick launch and background notifications.'}
            </p>
          </div>
          {canInstall && (
            <GlassButton
              size="sm"
              onClick={async () => {
                const ok = await promptInstall();
                if (ok) showToast('VeloPal installed!', 'success');
              }}
            >
              Install
            </GlassButton>
          )}
        </GlassPanel>
      )}

      {/* Permissions shortcut */}
      <button
        type="button"
        onClick={onOpenPermissions}
        className="w-full h-14 px-5 rounded-[24px] liquid-glass liquid-rim flex items-center justify-between cursor-pointer text-sm font-bold text-slate-900 dark:text-white"
      >
        <span className="flex items-center gap-2.5">
          <SlidersHorizontal size={18} weight="duotone" className="text-pink-500 dark:text-pink-300" />
          Permissions (Camera, Mic, Location, Push)
        </span>
        <CaretRight size={18} weight="bold" />
      </button>

      {/* Notification Preferences */}
      <GlassPanel className="p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <BellRinging size={18} weight="duotone" className="text-pink-500 dark:text-pink-300" />
              Notification preferences
            </p>
            <p className="text-[11px] text-slate-600 dark:text-white/70">
              SOS safety alerts are never muted, even in quiet hours.
            </p>
          </div>
          <GlassButton size="sm" variant="secondary" asyncState={testingPush ? 'loading' : 'idle'} onClick={handleTestNotification}>
            Send test
          </GlassButton>
        </div>

        {/* Permission quick handle */}
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/15 dark:bg-white/5 border border-white/15 px-3 py-2">
          <span className="text-[11px] font-bold text-slate-800 dark:text-white/85">
            Push permission:{' '}
            <span className={notifPerm === 'granted' ? 'text-emerald-500' : notifPerm === 'denied' ? 'text-rose-500' : 'text-amber-500'}>
              {notifPerm === 'granted' ? 'Allowed' : notifPerm === 'denied' ? 'Blocked' : notifPerm === 'unsupported' ? 'Unavailable' : 'Not asked'}
            </span>
          </span>
          {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
            <button
              type="button"
              onClick={async () => {
                const res = await requestNotificationPermission();
                setNotifPerm(res.state === 'prompt' ? 'default' : res.state);
                if (res.ok) {
                  await requestAndSaveFcmToken(userProfile.uid);
                  showToast('Push notifications enabled!', 'success');
                } else {
                  showToast('Allow notifications in browser site settings.', 'error');
                }
              }}
              className="h-8 px-3 rounded-full bg-white text-slate-950 text-[11px] font-extrabold cursor-pointer shrink-0"
            >
              Allow
            </button>
          )}
        </div>

        {(
          [
            { key: 'bookings', label: 'Booking requests & confirmations' },
            { key: 'payments', label: 'Payments, payouts & refunds' },
            { key: 'partner', label: 'Partner verification updates' },
            { key: 'chat', label: 'New chat messages' },
            { key: 'nearbyPartners', label: 'Nearby partners (all TN cities & districts)' },
            { key: 'locationBased', label: 'Location-based alerts (distance match)' },
            { key: 'funUpdates', label: 'Fun & friendly vibes' },
            { key: 'reminders', label: 'Meet & comeback reminders' },
          ] as const
        ).map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-3 py-1 border-b border-white/10 last:border-b-0">
            <span className="text-xs font-semibold text-slate-800 dark:text-white/90">{row.label}</span>
            <TogglePill
              on={notifPrefs[row.key] !== false}
              label={row.label}
              onClick={async () => {
                const nextVal = !(notifPrefs[row.key] !== false);
                await persistNotifPrefs({ ...notifPrefs, [row.key]: nextVal });
                if (row.key === 'locationBased' && nextVal) {
                  setSyncingLoc(true);
                  const res = await syncPermittedApproxLocation(userProfile.uid);
                  setSyncingLoc(false);
                  showToast(res.ok ? 'Location match enabled!' : res.error || 'Enable Location permission.', res.ok ? 'success' : 'error');
                }
              }}
            />
          </div>
        ))}

        {/* Distance radius selector when location-based alerts are enabled */}
        {notifPrefs.locationBased !== false && (
          <div className="pt-2 border-t border-white/15 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-white/80">
                Match radius: {notifPrefs.nearbyRadiusKm || 25} km
              </span>
              <button
                type="button"
                disabled={syncingLoc}
                onClick={async () => {
                  setSyncingLoc(true);
                  const res = await syncPermittedApproxLocation(userProfile.uid);
                  setSyncingLoc(false);
                  showToast(res.ok ? 'Approximate location updated!' : res.error || 'Could not update location.', res.ok ? 'success' : 'error');
                }}
                className="text-[11px] font-extrabold text-pink-600 dark:text-cyan-300 underline cursor-pointer disabled:opacity-50"
              >
                {syncingLoc ? 'Updating…' : 'Update location'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {NEARBY_RADIUS_OPTIONS_KM.map((km) => {
                const active = (notifPrefs.nearbyRadiusKm || 25) === km;
                return (
                  <button
                    key={km}
                    type="button"
                    onClick={() => void persistNotifPrefs({ ...notifPrefs, nearbyRadiusKm: km })}
                    className={`h-8 px-3 rounded-full text-[11px] font-extrabold cursor-pointer transition-colors ${
                      active ? 'bg-white text-slate-950 shadow-sm' : 'liquid-glass text-slate-800 dark:text-white/80'
                    }`}
                  >
                    {km} km
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Daily frequency limit */}
        <div className="pt-2 border-t border-white/15 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-slate-700 dark:text-white/80">
            Daily smart alert limit
          </span>
          <div className="flex items-center gap-1.5">
            {DAILY_SMART_LIMIT_OPTIONS.map((cap) => {
              const active = (notifPrefs.maxDailySmart || 3) === cap;
              return (
                <button
                  key={cap}
                  type="button"
                  onClick={() => void persistNotifPrefs({ ...notifPrefs, maxDailySmart: cap })}
                  className={`h-8 min-w-[34px] px-2.5 rounded-full text-[11px] font-extrabold cursor-pointer transition-colors tabular-nums ${
                    active ? 'bg-white text-slate-950 shadow-sm' : 'liquid-glass text-slate-800 dark:text-white/80'
                  }`}
                >
                  {cap}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quiet hours */}
        <div className="pt-2 border-t border-white/15 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-slate-800 dark:text-white flex items-center gap-1.5">
              <MoonStars size={16} weight="duotone" className="text-indigo-400" /> Quiet hours (SOS always on)
            </span>
            <TogglePill
              on={notifPrefs.quietHoursEnabled}
              label="Toggle quiet hours"
              onClick={() =>
                void persistNotifPrefs({ ...notifPrefs, quietHoursEnabled: !notifPrefs.quietHoursEnabled })
              }
            />
          </div>
          {notifPrefs.quietHoursEnabled && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-bold text-slate-600 dark:text-white/70 flex flex-col gap-1">
                From
                <input
                  type="time"
                  value={notifPrefs.quietStart}
                  onChange={(e) => void persistNotifPrefs({ ...notifPrefs, quietStart: e.target.value })}
                  className="h-10 rounded-xl liquid-glass px-3 text-xs text-slate-900 dark:text-white outline-none"
                />
              </label>
              <label className="text-[11px] font-bold text-slate-600 dark:text-white/70 flex flex-col gap-1">
                To
                <input
                  type="time"
                  value={notifPrefs.quietEnd}
                  onChange={(e) => void persistNotifPrefs({ ...notifPrefs, quietEnd: e.target.value })}
                  className="h-10 rounded-xl liquid-glass px-3 text-xs text-slate-900 dark:text-white outline-none"
                />
              </label>
            </div>
          )}
        </div>
      </GlassPanel>

      {/* Cute Sound Settings */}
      <GlassPanel className="p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <SpeakerHigh size={18} weight="duotone" className="text-cyan-500" />
              Cute notification sound
            </p>
            <p className="text-[11px] text-slate-600 dark:text-white/70">
              Original VeloPal chimes. SOS uses a separate loud siren.
            </p>
          </div>
          <TogglePill
            on={soundPrefs.enabled}
            label="Toggle notification sound"
            onClick={() => void persistSoundPrefs({ ...soundPrefs, enabled: !soundPrefs.enabled })}
          />
        </div>

        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-white/80">
            <span>Volume</span>
            <span className="tabular-nums">{Math.round(soundPrefs.volume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            disabled={savingSound}
            value={soundPrefs.volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSoundPrefs((prev) => ({ ...prev, volume: v }));
            }}
            onPointerUp={(e) =>
              void persistSoundPrefs({ ...soundPrefs, volume: Number(e.currentTarget.value) })
            }
            onKeyUp={(e) =>
              void persistSoundPrefs({ ...soundPrefs, volume: Number(e.currentTarget.value) })
            }
            className="w-full accent-pink-500 cursor-pointer disabled:opacity-60"
          />
        </label>

        <div className="flex flex-col gap-2">
          {SOUND_TUNES.map((t) => {
            const selected = soundPrefs.tune === t.id;
            return (
              <div
                key={t.id}
                className={`rounded-2xl p-3 flex items-center justify-between gap-2 border transition-colors ${
                  selected
                    ? 'bg-white/25 dark:bg-white/15 border-pink-400/60'
                    : 'bg-white/10 dark:bg-white/5 border-white/15'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    void persistSoundPrefs({ ...soundPrefs, tune: t.id as SoundTuneId });
                    previewTune(t.id, soundPrefs.volume);
                  }}
                  className="text-left flex-1 cursor-pointer"
                >
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white">{t.label}</p>
                  <p className="text-[11px] text-slate-600 dark:text-white/70">{t.desc}</p>
                </button>
                <button
                  type="button"
                  aria-label={`Preview ${t.label}`}
                  onClick={() => previewTune(t.id, soundPrefs.volume)}
                  className="w-10 h-10 rounded-full liquid-glass flex items-center justify-center text-pink-500 dark:text-cyan-300 cursor-pointer shrink-0 active:scale-95 transition-transform"
                >
                  <Play size={16} weight="fill" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs font-bold text-slate-800 dark:text-white">Vibration pattern</span>
          <TogglePill
            on={soundPrefs.vibrate}
            label="Toggle vibration"
            onClick={() => void persistSoundPrefs({ ...soundPrefs, vibrate: !soundPrefs.vibrate })}
          />
        </div>
      </GlassPanel>

      <button
        type="button"
        onClick={onOpenPrivacy}
        className="w-full h-14 px-5 rounded-[24px] liquid-glass liquid-rim flex items-center justify-between cursor-pointer text-sm font-bold text-slate-900 dark:text-white"
      >
        <span>Privacy notice (ID, video, location &amp; UPI)</span>
        <CaretRight size={18} weight="bold" />
      </button>

      {isAdmin && (
        <GlassPanel className="p-5 flex flex-col gap-2 text-xs">
          <p className="font-extrabold text-slate-900 dark:text-white">Admin debug info</p>
          <p className="text-slate-700 dark:text-white/80">
            Provider: {authProvider} · Email verified: {String(emailVerified)}
          </p>
          <p className="text-slate-700 dark:text-white/80">
            Domain: {debug.currentDomain} · Authorized: {String(debug.domainAuthorized)}
          </p>
          <p className="text-slate-700 dark:text-white/80">
            App Check active: {String(debug.appCheckActive)} · Storage bucket: {debug.storageBucketConfigured ? 'present' : 'missing (fallback active)'}
          </p>
          {envMissing.length > 0 && (
            <div className="mt-2 pt-2 border-t border-white/15 flex flex-col gap-1 text-amber-600 dark:text-amber-300 font-semibold">
              {envMissing.map((item) => (
                <span key={item.key}>• {item.key}: missing ({item.required ? 'required' : 'optional'})</span>
              ))}
            </div>
          )}
        </GlassPanel>
      )}

      <p className="text-center text-xs text-slate-600 dark:text-white/60 pt-2">
        VeloPal {APP_VERSION} · {AGENCY_LINE}
      </p>
    </div>
  );
};

export const TermsPage: React.FC = () => (
  <div className="flex flex-col gap-3">
    {TERMS_SECTIONS.map((s) => (
      <GlassPanel key={s.title} className="p-5">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-1.5">{s.title}</h3>
        <p className="text-xs leading-relaxed text-slate-700 dark:text-white/80">{s.body}</p>
      </GlassPanel>
    ))}
  </div>
);

export const PrivacyPage: React.FC = () => (
  <div className="flex flex-col gap-3">
    {PRIVACY_NOTICE_SECTIONS.map((s) => (
      <GlassPanel key={s.title} className="p-5">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-1.5">{s.title}</h3>
        <p className="text-xs leading-relaxed text-slate-700 dark:text-white/80">{s.body}</p>
      </GlassPanel>
    ))}
  </div>
);

export const EmergencyContactPage: React.FC<{
  userProfile: UserProfile;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onTriggerSos: () => void;
  onShortTapSos: () => void;
}> = ({ userProfile, showToast, onTriggerSos, onShortTapSos }) => {
  const [name, setName] = useState(userProfile.emergencyContact?.name || '');
  const [phone, setPhone] = useState(userProfile.emergencyContact?.phone || '');
  const [relation, setRelation] = useState(userProfile.emergencyContact?.relation || '');
  const [state, setState] = useState<'idle' | 'loading' | 'success'>('idle');
  const [history, setHistory] = useState<SosAlert[]>([]);

  useEffect(() => {
    setName(userProfile.emergencyContact?.name || '');
    setPhone(userProfile.emergencyContact?.phone || '');
    setRelation(userProfile.emergencyContact?.relation || '');
  }, [userProfile.uid, userProfile.emergencyContact?.name, userProfile.emergencyContact?.phone, userProfile.emergencyContact?.relation]);

  useEffect(() => {
    const q = query(collection(db, 'sos_alerts'), where('userId', '==', userProfile.uid), limit(20));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SosAlert, 'id'>) }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setHistory(list);
      },
      () => setHistory([])
    );
  }, [userProfile.uid]);

  const handleSave = async () => {
    const cleanName = name.trim().slice(0, 80);
    const cleanPhone = normalizePhoneNumber(phone).slice(0, 20);
    const cleanRelation = relation.trim().slice(0, 40) || 'Family';

    if (!cleanName || !cleanPhone) {
      showToast('Enter both name and phone number.', 'error');
      return;
    }
    if (!isValidIndianPhone(cleanPhone)) {
      showToast('Enter a valid 10-digit Indian phone number.', 'error');
      return;
    }
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userProfile.uid) {
      showToast('Please sign in again to save your emergency contact.', 'error');
      return;
    }

    setState('loading');
    try {
      const nextEc = { name: cleanName, phone: cleanPhone, relation: cleanRelation };
      const userRef = doc(db, 'users', userProfile.uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        await updateDoc(userRef, {
          emergencyContact: nextEc,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(userRef, {
          uid: userProfile.uid,
          displayName: (userProfile.displayName || activeUser.displayName || 'VeloPal Member').slice(0, 80),
          photoURL:
            userProfile.photoURL && userProfile.photoURL.startsWith('https://') && userProfile.photoURL.length <= 500
              ? userProfile.photoURL
              : '',
          district: (userProfile.district || 'Chennai').slice(0, 60),
          city: (userProfile.city || '').slice(0, 60),
          is18Confirmed: true,
          partnerStatus: 'not_submitted',
          verifiedName: '',
          blocked: false,
          emergencyContact: nextEc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      void emitAdminProfileActivity(
        buildProfileSnapshotFromUser(userProfile),
        buildProfileSnapshotFromUser(userProfile, { emergencyContact: nextEc })
      );
      setState('success');
      showToast('Emergency contact saved!', 'success');
      setTimeout(() => setState('idle'), 1500);
    } catch (err) {
      setState('idle');
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <GlassPanel className="p-4 flex flex-col gap-2" data-testid="emergency-sos-row">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-300 flex items-center gap-1.5">
            <Siren size={16} weight="duotone" />
            SOS
          </span>
          <span className="text-[11px] font-semibold text-slate-600 dark:text-white/70">
            Alerts Admin &amp; your emergency contact
          </span>
        </div>
        <HoldToConfirm
          label="SOS · Hold 2 seconds to send"
          onConfirm={onTriggerSos}
          onShortTap={onShortTapSos}
        />
      </GlassPanel>

      <GlassPanel className="p-6 flex flex-col gap-4">
        <p className="text-sm text-slate-700 dark:text-white/80">
          Shown privately on the VeloPal Admin emergency desk when you trigger Emergency Help or hold SOS. Never visible to other users.
        </p>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Contact name"
          className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
        />
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Phone number"
          className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
        />
        <input
          type="text"
          value={relation}
          onChange={(e) => setRelation(e.target.value)}
          placeholder="Relation (e.g. Sister, Friend)"
          className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
        />
        <GlassButton fullWidth asyncState={state} successLabel="Saved!" onClick={handleSave}>
          Save contact
        </GlassButton>
      </GlassPanel>

      <div className="flex flex-col gap-2.5">
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 px-1">
          <Siren size={17} weight="duotone" className="text-rose-500" />
          Emergency Help History ({history.length})
        </h2>
        {history.length === 0 ? (
          <GlassPanel className="p-4 text-xs text-slate-600 dark:text-white/70">
            No emergency help requests submitted. You can trigger Emergency Help directly inside any active booking or chat.
          </GlassPanel>
        ) : (
          history.map((h) => (
            <GlassPanel key={h.id} className="p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Alert #{h.id.slice(0, 8)} {h.bookingId ? `· Booking ${h.bookingId.slice(0, 10)}` : ''}
                </p>
                <StatusLabel
                  status={h.status}
                  tone={h.status === 'resolved' ? 'success' : h.status === 'seen' ? 'info' : 'danger'}
                />
              </div>
              {h.bookingSummary && (
                <p className="text-[11px] text-slate-600 dark:text-white/70">{h.bookingSummary}</p>
              )}
              {h.emergencyNote && (
                <p className="text-xs text-slate-800 dark:text-white/85">Note: {h.emergencyNote}</p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-white/55">
                {formatActivityDateTime(h.createdAt)} ·{' '}
                {h.lat != null && h.lng != null ? 'Permitted GPS shared with Admin' : 'Location not shared'}
              </p>
              {h.adminResponse && (
                <div className="rounded-2xl bg-cyan-500/12 border border-cyan-400/40 p-3 text-xs text-cyan-900 dark:text-cyan-100">
                  <p className="font-extrabold">Admin Response</p>
                  <p className="mt-0.5">{h.adminResponse}</p>
                </div>
              )}
              {h.resolvedNote && !h.adminResponse && (
                <div className="rounded-2xl bg-emerald-500/12 border border-emerald-400/35 p-3 text-xs text-emerald-800 dark:text-emerald-200">
                  Resolution: {h.resolvedNote}
                </div>
              )}
              {h.status !== 'resolved' && (
                <GlassButton
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await updateDoc(doc(db, 'sos_alerts', h.id), {
                        status: 'resolved',
                        resolvedNote: 'User confirmed safe',
                        updatedAt: serverTimestamp(),
                      });
                      showToast('Marked safe.', 'success');
                    } catch (err) {
                      showToast(sanitizeErrorMessage(err), 'error');
                    }
                  }}
                >
                  <Check size={14} weight="bold" /> I&apos;m safe · Resolve
                </GlassButton>
              )}
            </GlassPanel>
          ))
        )}
      </div>
    </div>
  );
};

export const ReceiptsPage: React.FC<{
  userProfile: UserProfile;
  mode: UserMode;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, mode, showToast }) => {
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const field = mode === 'partner' ? 'partnerId' : 'customerId';
    const q = query(collection(db, 'receipts'), where(field, '==', userProfile.uid), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReceiptRecord, 'id'>) }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setReceipts(list);
        setLoading(false);
      },
      () => {
        setReceipts([]);
        setLoading(false);
      }
    );
  }, [userProfile.uid, mode]);

  if (loading) {
    return (
      <GlassPanel className="p-6 text-center text-xs font-semibold text-slate-700 dark:text-white/75">
        Loading receipts…
      </GlassPanel>
    );
  }

  if (receipts.length === 0) {
    return (
      <EmptyState
        icon={<Receipt size={30} weight="duotone" />}
        title="No receipts yet"
        subtitle="Official PDF receipts are automatically generated once a booking payment is verified."
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {receipts.map((r) => (
        <GlassPanel key={r.id} className="p-4 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                {mode === 'partner' ? r.customerName : r.partnerName}
              </p>
              <StatusLabel status={r.paymentStatus} tone={r.paymentStatus === 'PAID' ? 'success' : 'warning'} />
            </div>
            <p className="text-xs text-slate-600 dark:text-white/75 mt-0.5 tabular-nums truncate">
              {formatINR(r.amount)} · {r.outingDate} · <span className="font-mono">{r.id}</span>
            </p>
          </div>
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
            <DownloadSimple size={15} weight="bold" />
            PDF
          </GlassButton>
        </GlassPanel>
      ))}
    </div>
  );
};

