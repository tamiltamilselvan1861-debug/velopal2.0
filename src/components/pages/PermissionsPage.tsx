import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  Microphone,
  MapPin,
  Bell,
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  WarningCircle,
  X,
  DeviceMobile,
  ShieldCheck,
} from '@phosphor-icons/react';
import {
  queryPermissionStatus,
  requestGeoPermission,
  requestMediaPermission,
  requestNotificationPermission,
  type PermState,
} from '../../lib/permissions';
import { requestAndSaveFcmToken } from '../../lib/push';
import { unlockAudio } from '../../lib/sound';
import { detectIsInsideIframe, usePWAInstall } from '../../hooks/usePWAInstall';
import { GlassPanel, StatusLabel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import type { UserProfile } from '../../types';

type PermKey = 'camera' | 'microphone' | 'geolocation' | 'notifications';

interface PermMeta {
  key: PermKey;
  title: string;
  reason: string;
  icon: React.ReactNode;
}

const PERM_LIST: PermMeta[] = [
  {
    key: 'camera',
    title: 'Camera',
    reason: 'Take your profile selfie or record the quick liveness video for partner verification.',
    icon: <Camera size={22} weight="duotone" />,
  },
  {
    key: 'microphone',
    title: 'Microphone',
    reason: 'Record the 6-digit voice check during partner verification. Always stopped right after.',
    icon: <Microphone size={22} weight="duotone" />,
  },
  {
    key: 'geolocation',
    title: 'Location',
    reason: 'Share opt-in live trip tracking during meets and attach coordinates if you hold SOS.',
    icon: <MapPin size={22} weight="duotone" />,
  },
  {
    key: 'notifications',
    title: 'Notifications',
    reason: 'Get instant alerts for booking updates, chat messages, meet reminders, and safety alerts.',
    icon: <Bell size={22} weight="duotone" />,
  },
];

function stateLabel(state: PermState): { text: string; tone: 'success' | 'danger' | 'neutral' } {
  if (state === 'granted') return { text: 'Allowed', tone: 'success' };
  if (state === 'denied') return { text: 'Blocked', tone: 'danger' };
  if (state === 'unsupported') return { text: 'Unavailable', tone: 'neutral' };
  return { text: 'Not asked', tone: 'neutral' };
}

export const PermissionsPage: React.FC<{
  userProfile: UserProfile;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, showToast }) => {
  const [statuses, setStatuses] = useState<Record<PermKey, PermState>>({
    camera: 'prompt',
    microphone: 'prompt',
    geolocation: 'prompt',
    notifications: 'prompt',
  });
  const [busyKey, setBusyKey] = useState<PermKey | null>(null);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<Partial<Record<PermKey, string>>>({});
  const inIframe = detectIsInsideIframe();
  const { isIOSNonStandalone } = usePWAInstall();

  const refreshAll = useCallback(async () => {
    setChecking(true);
    try {
      const [camera, microphone, geolocation, notifications] = await Promise.all([
        queryPermissionStatus('camera'),
        queryPermissionStatus('microphone'),
        queryPermissionStatus('geolocation'),
        queryPermissionStatus('notifications'),
      ]);
      setStatuses({ camera, microphone, geolocation, notifications });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleAllow = async (key: PermKey) => {
    setBusyKey(key);
    setFeedback((p) => ({ ...p, [key]: undefined }));
    void unlockAudio();
    try {
      if (key === 'camera') {
        const res = await requestMediaPermission({ video: true, audio: false });
        if (res.ok) {
          showToast('Camera allowed! Track released immediately.', 'success');
        } else {
          setFeedback((p) => ({ ...p, camera: res.error }));
          showToast(res.error || 'Camera blocked.', 'error');
        }
      } else if (key === 'microphone') {
        const res = await requestMediaPermission({ video: false, audio: true });
        if (res.ok) {
          showToast('Microphone allowed! Track released immediately.', 'success');
        } else {
          setFeedback((p) => ({ ...p, microphone: res.error }));
          showToast(res.error || 'Microphone blocked.', 'error');
        }
      } else if (key === 'geolocation') {
        const res = await requestGeoPermission();
        if (res.ok) {
          showToast('Location allowed!', 'success');
        } else {
          setFeedback((p) => ({ ...p, geolocation: res.error }));
          showToast(res.error || 'Location blocked.', 'error');
        }
      } else if (key === 'notifications') {
        const res = await requestNotificationPermission();
        if (res.ok) {
          const tokenRes = await requestAndSaveFcmToken(userProfile.uid);
          showToast(
            tokenRes.ok
              ? 'Notifications & push enabled!'
              : 'Notifications allowed! In-app alerts active.',
            'success'
          );
          if (!tokenRes.ok && tokenRes.reason) {
            setFeedback((p) => ({ ...p, notifications: tokenRes.reason }));
          }
        } else {
          setFeedback((p) => ({
            ...p,
            notifications:
              res.state === 'unsupported'
                ? 'Browser notifications are unavailable here. On iPhone, add VeloPal to your Home Screen first.'
                : 'Notifications were blocked in browser settings.',
          }));
        }
      }
    } finally {
      await refreshAll();
      setBusyKey(null);
    }
  };

  const hasBlocked = Object.values(statuses).some((s) => s === 'denied');

  return (
    <div className="flex flex-col gap-4">
      <GlassPanel strong glint className="p-5 flex items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-pink-500/25 to-violet-500/25 border border-white/25 flex items-center justify-center text-pink-500 dark:text-pink-300 shrink-0">
            <ShieldCheck size={22} weight="duotone" />
          </span>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Permissions Center</h2>
            <p className="text-xs text-slate-600 dark:text-white/75 mt-0.5 leading-relaxed">
              VeloPal only asks when you tap Allow, and always stops your camera and microphone right after use.
            </p>
          </div>
        </div>
        <GlassButton
          variant="secondary"
          size="sm"
          asyncState={checking ? 'loading' : 'idle'}
          onClick={refreshAll}
          aria-label="Check again"
        >
          <ArrowsClockwise size={15} weight="bold" /> Check again
        </GlassButton>
      </GlassPanel>

      {inIframe && (
        <GlassPanel className="p-4 border border-amber-400/50 bg-amber-500/10 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-100 leading-relaxed">
            Running inside an embedded preview. Some browsers block camera, location, or push prompts here.
          </p>
          <a
            href={window.location.href}
            target="_blank"
            rel="noopener noreferrer"
            className="h-11 px-4 rounded-full bg-white text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 shadow-sm active:scale-95 transition-transform"
          >
            <ArrowSquareOut size={15} weight="bold" /> Open in a new tab
          </a>
        </GlassPanel>
      )}

      {isIOSNonStandalone && (
        <GlassPanel className="p-4 border border-cyan-400/45 bg-cyan-500/10 flex items-start gap-3">
          <DeviceMobile size={22} weight="duotone" className="text-cyan-600 dark:text-cyan-300 shrink-0 mt-0.5" />
          <p className="text-xs font-semibold text-slate-800 dark:text-white/90 leading-relaxed">
            On iPhone Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>, then open VeloPal from the Home Screen to get notifications. iOS only plays a normal notification sound for closed-app alerts.
          </p>
        </GlassPanel>
      )}

      <div className="flex flex-col gap-3">
        {PERM_LIST.map((item) => {
          const st = statuses[item.key];
          const chip = stateLabel(st);
          const msg = feedback[item.key];
          return (
            <GlassPanel key={item.key} className="p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-2xl bg-white/40 dark:bg-white/10 border border-white/30 flex items-center justify-center text-pink-500 dark:text-pink-300 shrink-0">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{item.title}</h3>
                      <StatusLabel status={chip.text} tone={chip.tone} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-white/75 mt-1 leading-relaxed">{item.reason}</p>
                  </div>
                </div>
                {st === 'granted' ? (
                  <span className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0">
                    <CheckCircle size={22} weight="duotone" />
                  </span>
                ) : (
                  <GlassButton
                    size="sm"
                    variant={st === 'denied' ? 'secondary' : 'primary'}
                    asyncState={busyKey === item.key ? 'loading' : 'idle'}
                    disabled={st === 'unsupported'}
                    onClick={() => handleAllow(item.key)}
                  >
                    {st === 'denied' ? 'Retry' : 'Allow'}
                  </GlassButton>
                )}
              </div>
              {msg && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <WarningCircle size={14} weight="duotone" className="shrink-0" />
                  <span>{msg}</span>
                </p>
              )}
            </GlassPanel>
          );
        })}
      </div>

      {hasBlocked && (
        <GlassPanel className="p-5 flex flex-col gap-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">How to unblock permissions</h3>
          <div className="grid sm:grid-cols-2 gap-3 text-xs text-slate-700 dark:text-white/80 leading-relaxed">
            <div className="rounded-2xl bg-white/30 dark:bg-white/5 border border-white/25 p-3.5">
              <p className="font-extrabold text-slate-900 dark:text-white mb-1">Android Chrome</p>
              <ol className="list-decimal list-inside space-y-1">
                <li>Tap the lock / tune icon in the address bar.</li>
                <li>Tap <strong>Permissions</strong> (or Site settings).</li>
                <li>Set Camera, Mic, Location, or Notifications to <strong>Allow</strong>.</li>
                <li>Return here and tap <strong>Check again</strong>.</li>
              </ol>
            </div>
            <div className="rounded-2xl bg-white/30 dark:bg-white/5 border border-white/25 p-3.5">
              <p className="font-extrabold text-slate-900 dark:text-white mb-1">iPhone Safari / Home Screen app</p>
              <ol className="list-decimal list-inside space-y-1">
                <li>Open iPhone <strong>Settings</strong> → <strong>Apps</strong> → <strong>Safari</strong> (or VeloPal).</li>
                <li>Switch Camera, Microphone, and Location to <strong>Allow</strong>.</li>
                <li>For push alerts, install via Share → Add to Home Screen first.</li>
                <li>Re-open VeloPal and tap <strong>Check again</strong>.</li>
              </ol>
            </div>
          </div>
          <GlassButton variant="secondary" fullWidth asyncState={checking ? 'loading' : 'idle'} onClick={refreshAll}>
            <ArrowsClockwise size={16} weight="bold" /> Check again
          </GlassButton>
        </GlassPanel>
      )}
    </div>
  );
};

export const FirstLoginPermissionsCard: React.FC<{
  uid: string;
  onOpenPermissions: () => void;
}> = ({ uid, onOpenPermissions }) => {
  const storageKey = `vp_perm_card_seen_${uid}`;
  const [visible, setVisible] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== 'true';
    } catch {
      return false;
    }
  });

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(storageKey, 'true');
    } catch {
      // ignore
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: -12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.85 }}
          className="mb-2"
        >
          <GlassPanel strong className="p-4 flex items-center justify-between gap-3 border border-pink-400/35">
            <div className="flex items-start gap-3 min-w-0">
              <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-pink-500 to-violet-600 text-white flex items-center justify-center shrink-0">
                <Bell size={19} weight="duotone" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">Set up permissions</p>
                <p className="text-[11px] text-slate-600 dark:text-white/75 leading-snug">
                  Turn on location, camera &amp; cute push alerts for smooth, safe meets.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <GlassButton
                size="sm"
                onClick={() => {
                  dismiss();
                  onOpenPermissions();
                }}
              >
                Set up
              </GlassButton>
              <button
                type="button"
                aria-label="Dismiss permissions setup card"
                onClick={dismiss}
                className="w-9 h-9 rounded-full liquid-glass flex items-center justify-center text-slate-700 dark:text-white/70 cursor-pointer"
              >
                <X size={15} weight="bold" />
              </button>
            </div>
          </GlassPanel>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const IOSInstallBanner: React.FC = () => {
  const { isIOSNonStandalone } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem('vp_ios_install_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  return (
    <AnimatePresence>
      {isIOSNonStandalone && !dismissed && (
        <motion.div
          initial={{ opacity: 0, y: -12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.85 }}
          className="rounded-2xl bg-cyan-500/15 border border-cyan-400/45 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-900 dark:text-cyan-100"
        >
          <span className="leading-snug font-semibold">
            Share, then Add to Home Screen, then open VeloPal from the Home Screen for notifications (iOS only plays a normal notification sound).
          </span>
          <button
            type="button"
            aria-label="Dismiss iPhone install hint"
            onClick={() => {
              setDismissed(true);
              try {
                localStorage.setItem('vp_ios_install_dismissed', 'true');
              } catch {
                // ignore
              }
            }}
            className="w-8 h-8 rounded-full liquid-glass flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X size={14} weight="bold" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
