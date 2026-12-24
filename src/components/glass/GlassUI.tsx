import React, { useEffect } from 'react';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import {
  SealCheck,
  X,
  ArrowLeft,
  CheckCircle,
  WarningCircle,
  Info,
  Sparkle,
  Camera,
  Microphone,
  MapPin,
  Bell,
  ArrowSquareOut,
} from '@phosphor-icons/react';
import { TICKER_ITEMS } from '../../constants/config';
import { isInsideIframe } from '../../utils/media';
import { computeVisualViewportFrame } from '../../utils/logic';
import {
  blockedPermissionHint,
  requestGeoPermission,
  requestMediaPermission,
  requestNotificationPermission,
} from '../../lib/permissions';
import { GlassButton } from './GlassButton';

export const GlassPanel: React.FC<{
  children: React.ReactNode;
  className?: string;
  strong?: boolean;
  glint?: boolean;
}> = ({ children, className = '', strong = false, glint = false }) => {
  return (
    <div
      className={`${strong ? 'liquid-glass-strong' : 'liquid-glass'} liquid-rim ${
        glint ? 'liquid-glint' : ''
      } rounded-[28px] ${className}`}
    >
      {children}
    </div>
  );
};

export const VerifiedTick: React.FC<{ size?: number; label?: string }> = ({
  size = 18,
  label = 'ID verified by VeloPal',
}) => (
  <span title={label} aria-label={label} className="inline-flex items-center text-emerald-500 dark:text-emerald-400 shrink-0">
    <SealCheck size={size} weight="duotone" />
  </span>
);

export const StatusLabel: React.FC<{
  status: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}> = ({ status, tone = 'neutral' }) => {
  const toneClasses: Record<string, string> = {
    neutral: 'text-slate-700 dark:text-white/80',
    success: 'text-emerald-700 dark:text-emerald-300',
    warning: 'text-amber-700 dark:text-amber-300',
    danger: 'text-rose-700 dark:text-rose-300',
    info: 'text-sky-700 dark:text-sky-300',
  };
  return (
    <span className={`text-xs font-bold tracking-tight whitespace-nowrap max-w-full truncate ${toneClasses[tone]}`}>
      {status}
    </span>
  );
};

export const TickerStrip: React.FC = () => {
  const loop = [...TICKER_ITEMS, ...TICKER_ITEMS];
  return (
    <div className="w-full overflow-hidden py-2 liquid-glass rounded-full" aria-label="Safety highlights">
      <div className="ticker-track flex items-center gap-8 whitespace-nowrap w-max">
        {loop.map((item, idx) => (
          <span
            key={`${item}-${idx}`}
            className="text-[11px] font-bold tracking-[0.14em] text-slate-800 dark:text-white/85 flex items-center gap-2"
          >
            <Sparkle size={12} weight="duotone" className="text-pink-500 dark:text-pink-300" />
            {item}
          </span>
        ))}
      </div>
    </div>
  );
};

export const GlassSkeleton: React.FC<{ className?: string }> = ({ className = 'h-24 w-full' }) => (
  <div
    aria-hidden="true"
    className={`relative overflow-hidden rounded-[24px] bg-white/30 dark:bg-white/10 skeleton-shimmer ${className}`}
  />
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}> = ({ icon, title, subtitle, action }) => (
  <GlassPanel className="p-8 text-center flex flex-col items-center gap-3">
    <div className="w-16 h-16 rounded-[22px] liquid-glass-strong flex items-center justify-center text-pink-500 dark:text-pink-300">
      {icon}
    </div>
    <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">{title}</h3>
    <p className="text-sm text-slate-600 dark:text-white/70 max-w-sm leading-relaxed">{subtitle}</p>
    {action && <div className="mt-2">{action}</div>}
  </GlassPanel>
);

function useIsDesktopSheet(): boolean {
  const [desktop, setDesktop] = React.useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : false
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(min-width: 640px)');
    if (!mq) return;
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  return desktop;
}

function usePrefersReducedEffects(): boolean {
  const [reduced, setReduced] = React.useState(false);
  useEffect(() => {
    const sync = () => {
      const dom = document.documentElement.classList.contains('reduce-effects');
      const media = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      setReduced(dom || media);
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    mq?.addEventListener?.('change', sync);
    return () => {
      mo.disconnect();
      mq?.removeEventListener?.('change', sync);
    };
  }, []);
  return reduced;
}

export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  footer?: React.ReactNode;
  bodyRef?: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}> = ({ open, onClose, title, footer, bodyRef, children }) => {
  const isDesktop = useIsDesktopSheet();
  const reduced = usePrefersReducedEffects();
  const dragControls = useDragControls();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const springTransition = reduced
    ? { duration: 0.14 }
    : { type: 'spring' as const, stiffness: 320, damping: 32, mass: 0.9 };

  const sheetInitial = reduced
    ? { opacity: 0 }
    : isDesktop
    ? { opacity: 0, scale: 0.96, y: 28 }
    : { y: '100%', opacity: 0 };

  const sheetAnimate = reduced
    ? { opacity: 1 }
    : { y: 0, scale: 1, opacity: 1 };

  const sheetExit = reduced
    ? { opacity: 0 }
    : isDesktop
    ? { opacity: 0, scale: 0.96, y: 22 }
    : { y: '100%', opacity: 0 };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center pt-[max(12px,env(safe-area-inset-top,12px))] px-0 pb-0 sm:items-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0.12 : 0.26, ease: [0.22, 1, 0.36, 1] }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            data-testid="bottom-sheet-dialog"
            initial={sheetInitial}
            animate={sheetAnimate}
            exit={sheetExit}
            transition={springTransition}
            drag={isDesktop || reduced ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 200 }}
            dragElastic={0.14}
            onDragEnd={(_e, info) => {
              if (info.offset.y > 110 || info.velocity.y > 500) onClose();
            }}
            className="relative z-10 w-full max-w-xl max-h-[calc(92dvh-env(safe-area-inset-top,0px))] sm:max-h-[86dvh] flex flex-col liquid-glass-strong liquid-rim rounded-t-[30px] sm:rounded-[34px] overflow-hidden shadow-[0_28px_72px_-16px_rgba(15,23,42,0.55)]"
          >
            <div
              onPointerDown={(e) => {
                if (!isDesktop && !reduced) dragControls.start(e);
              }}
              className="pt-3 pb-2.5 flex flex-col items-center shrink-0 touch-none select-none border-b border-white/15"
            >
              <div className="w-11 h-1.5 rounded-full bg-slate-400/60 dark:bg-white/30 mb-2 sm:hidden" />
              <div className="w-full px-4 sm:px-5 flex items-center justify-between gap-2">
                <h2 className="min-w-0 flex-1 text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  {title}
                </h2>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onClose}
                  aria-label="Close sheet"
                  className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 rounded-full liquid-glass flex items-center justify-center text-slate-800 dark:text-white glass-focus cursor-pointer active:scale-95 transition-transform"
                >
                  <X size={18} weight="bold" />
                </button>
              </div>
            </div>
            <div
              ref={bodyRef}
              className={`px-4 sm:px-5 pt-3 overflow-y-auto overscroll-contain flex-1 min-h-0 ${
                footer ? 'pb-4' : 'pb-[calc(24px+env(safe-area-inset-bottom,0px))]'
              }`}
            >
              {children}
            </div>
            {footer && (
              <div
                data-sos-avoid="bottom-bar"
                className="shrink-0 px-4 sm:px-5 pt-3 pb-[calc(14px+env(safe-area-inset-bottom,0px))] border-t border-white/25 dark:border-white/15 bg-white/75 dark:bg-slate-950/75 backdrop-blur-xl z-20"
              >
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export const FullScreenPage: React.FC<{
  open: boolean;
  onClose: () => void;
  onBack?: () => void;
  backLabel?: string;
  closeLabel?: string;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  bodyRef?: React.RefObject<HTMLDivElement | null>;
  testId?: string;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  onBack,
  backLabel = 'Go back',
  closeLabel = 'Close page',
  title,
  subtitle,
  footer,
  bodyRef,
  testId = 'fullscreen-page',
  children,
}) => {
  const reduced = usePrefersReducedEffects();
  const [viewportFrame, setViewportFrame] = React.useState(() =>
    computeVisualViewportFrame({
      windowHeight: typeof window !== 'undefined' ? window.innerHeight : 844,
      visualHeight: typeof window !== 'undefined' ? window.visualViewport?.height : null,
      visualOffsetTop: typeof window !== 'undefined' ? window.visualViewport?.offsetTop : 0,
    })
  );

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const syncViewport = () => {
      setViewportFrame(
        computeVisualViewportFrame({
          windowHeight: window.innerHeight,
          visualHeight: window.visualViewport?.height ?? null,
          visualOffsetTop: window.visualViewport?.offsetTop ?? 0,
        })
      );
    };
    syncViewport();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', syncViewport);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
    };
  }, [open, onClose]);

  const handleFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      window.setTimeout(() => {
        try {
          target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        } catch {
          // ignore
        }
      }, 240);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-testid={testId}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 32 }}
          transition={{ duration: reduced ? 0.14 : 0.32, ease: [0.22, 1, 0.36, 1] }}
          style={
            viewportFrame.heightPx
              ? {
                  height: `${viewportFrame.heightPx}px`,
                  maxHeight: `${viewportFrame.heightPx}px`,
                  top: `${viewportFrame.topPx}px`,
                }
              : undefined
          }
          className="fixed inset-x-0 top-0 z-[65] w-full h-[100dvh] max-h-[100dvh] min-h-0 flex flex-col overflow-hidden"
        >
          {/* Full-screen VeloPal adaptive Liquid Glass background covering tabs & discovery underneath */}
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-br from-sky-100 via-violet-50 to-orange-50 dark:from-[#040717] dark:via-[#0b0e2e] dark:to-[#130829]"
          />
          <div
            aria-hidden="true"
            className="absolute -top-24 -left-24 w-80 h-80 rounded-full blur-[90px] opacity-65 dark:opacity-45 bg-gradient-to-br from-sky-300 via-indigo-200 to-transparent dark:from-blue-700 dark:via-indigo-600 dark:to-transparent pointer-events-none -z-10"
          />
          <div
            aria-hidden="true"
            className="absolute bottom-0 -right-24 w-80 h-80 rounded-full blur-[96px] opacity-55 dark:opacity-35 bg-gradient-to-tl from-fuchsia-200 via-pink-200 to-transparent dark:from-fuchsia-700 dark:via-purple-700 dark:to-transparent pointer-events-none -z-10"
          />

          {/* Compact sticky full-screen header */}
          <header className="shrink-0 z-20 pt-[max(10px,env(safe-area-inset-top,10px))] pb-2 px-3 sm:px-6">
            <div className="max-w-5xl mx-auto w-full min-h-[48px] px-2 py-1 rounded-full liquid-glass-strong liquid-rim flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onBack || onClose}
                aria-label={backLabel}
                data-testid={`${testId}-back`}
                className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-white/45 dark:bg-white/10 border border-white/55 dark:border-white/20 flex items-center justify-center text-slate-900 dark:text-white glass-focus cursor-pointer active:scale-95 transition-transform"
              >
                <ArrowLeft size={19} weight="bold" />
              </button>

              <div className="min-w-0 flex-1 px-1 text-left">
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate leading-tight">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-white/70 truncate leading-tight">
                    {subtitle}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                data-testid={`${testId}-close`}
                className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 rounded-full liquid-glass flex items-center justify-center text-slate-800 dark:text-white glass-focus cursor-pointer active:scale-95 transition-transform"
              >
                <X size={18} weight="bold" />
              </button>
            </div>
          </header>

          {/* Smooth vertical scrollable main area */}
          <div
            ref={bodyRef}
            onFocusCapture={handleFocusCapture}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain"
          >
            <div
              className={`max-w-5xl mx-auto w-full px-4 sm:px-6 pt-2 ${
                footer ? 'pb-6' : 'pb-[calc(28px+env(safe-area-inset-bottom,0px))]'
              }`}
            >
              {children}
            </div>
          </div>

          {/* Sticky bottom action bar (remains visible above mobile nav & soft keyboards) */}
          {footer && (
            <div
              data-sos-avoid="bottom-bar"
              className="shrink-0 z-20 px-4 sm:px-6 pt-2.5 pb-[calc(12px+env(safe-area-inset-bottom,0px))] border-t border-white/30 dark:border-white/15 bg-white/72 dark:bg-slate-950/78 backdrop-blur-xl"
            >
              <div className="max-w-5xl mx-auto w-full">{footer}</div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export const ToastBanner: React.FC<{
  toast: ToastItem | null;
  onDismiss: () => void;
}> = ({ toast, onDismiss }) => (
  <AnimatePresence>
    {toast && (
      <motion.div
        key={toast.id}
        role="status"
        aria-live="polite"
        initial={{ opacity: 0, y: -28, scale: 0.92 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -22, scale: 0.94 }}
        transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.8 }}
        className="fixed top-[72px] left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-32px)] max-w-md"
      >
        <div className="liquid-glass-strong liquid-rim rounded-[24px] sm:rounded-full px-4 py-2.5 flex items-center justify-between gap-3 shadow-2xl">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {toast.tone === 'success' && <CheckCircle size={20} weight="duotone" className="text-emerald-500 shrink-0" />}
            {toast.tone === 'error' && <WarningCircle size={20} weight="duotone" className="text-rose-500 shrink-0" />}
            {toast.tone === 'info' && <Info size={20} weight="duotone" className="text-sky-500 shrink-0" />}
            <span className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2 sm:truncate">{toast.message}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={toast.onAction}
                className="text-xs font-extrabold text-pink-600 dark:text-pink-300 underline px-2 py-1 glass-focus rounded cursor-pointer"
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-white/70 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X size={14} weight="bold" />
            </button>
          </div>
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);

export const GlassLineChart: React.FC<{
  points: Array<{ label: string; value: number }>;
  selectedIndex: number;
  onSelect: (idx: number) => void;
}> = ({ points, selectedIndex, onSelect }) => {
  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const w = 320;
  const h = 110;
  const pad = 12;

  const coords = points.map((p, i) => ({
    x: pad + (points.length <= 1 ? w / 2 : (i * (w - pad * 2)) / (points.length - 1)),
    y: h - pad - (p.value / maxVal) * (h - pad * 2),
  }));

  const pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const active = coords[selectedIndex] || coords[0];

  return (
    <div className="w-full flex flex-col gap-3">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-32 overflow-visible" role="img" aria-label="Earnings chart">
        <defs>
          <linearGradient id="vp-chart-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="50%" stopColor="#e879f9" />
            <stop offset="100%" stopColor="#f472b6" />
          </linearGradient>
        </defs>
        <path d={pathD} fill="none" stroke="url(#vp-chart-line)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        {active && (
          <circle cx={active.x} cy={active.y} r="6" fill="#ffffff" stroke="#e879f9" strokeWidth="3" />
        )}
      </svg>
      <div className="flex items-center justify-between gap-1">
        {points.map((p, i) => (
          <button
            key={`${p.label}-${i}`}
            type="button"
            onClick={() => onSelect(i)}
            className={`w-9 h-9 rounded-full text-[11px] font-bold transition-all glass-focus cursor-pointer ${
              selectedIndex === i
                ? 'bg-white text-slate-950 shadow-md scale-105'
                : 'liquid-glass text-slate-700 dark:text-white/75'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
};

export const PermissionPreCheck: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: string;
  needCamera?: boolean;
  needMic?: boolean;
  needLocation?: boolean;
  needNotifications?: boolean;
  onComplete?: (results: { camera?: string; location?: string; notifications?: string }) => void;
}> = ({
  open,
  onClose,
  title = 'Allow device permissions',
  needCamera = true,
  needMic = true,
  needLocation = true,
  needNotifications = false,
  onComplete,
}) => {
  const [camStatus, setCamStatus] = React.useState<'idle' | 'granted' | 'error'>('idle');
  const [locStatus, setLocStatus] = React.useState<'idle' | 'granted' | 'error'>('idle');
  const [notifStatus, setNotifStatus] = React.useState<'idle' | 'granted' | 'error'>('idle');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState('');

  const handleAllow = async () => {
    if (busy) return;
    setBusy(true);
    setMsg('');
    const results: { camera?: string; location?: string; notifications?: string } = {};

    if (needCamera || needMic) {
      const res = await requestMediaPermission({ video: needCamera, audio: needMic });
      if (res.ok) {
        setCamStatus('granted');
        results.camera = 'granted';
      } else {
        setCamStatus('error');
        setMsg(res.error || blockedPermissionHint('Camera and Microphone'));
      }
    }

    if (needLocation) {
      const res = await requestGeoPermission();
      if (res.ok) {
        setLocStatus('granted');
        results.location = 'granted';
      } else {
        setLocStatus('error');
        setMsg((prev) => prev || res.error || blockedPermissionHint('Location'));
      }
    }

    if (needNotifications) {
      const res = await requestNotificationPermission();
      if (res.ok) {
        setNotifStatus('granted');
        results.notifications = 'granted';
      } else {
        setNotifStatus('error');
        results.notifications = res.state;
        setMsg((prev) => prev || blockedPermissionHint('Notifications'));
      }
    }

    setBusy(false);
    onComplete?.(results);
  };

  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-600 dark:text-white/75 leading-relaxed">
          VeloPal only asks for access when needed for identity verification and emergency safety.
        </p>
        <div className="flex flex-col gap-2.5">
          {needCamera && (
            <div className="liquid-glass rounded-2xl p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Camera size={22} weight="duotone" className="text-pink-500" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Camera</p>
                  <p className="text-xs text-slate-600 dark:text-white/65">For live liveness video & selfie check</p>
                </div>
              </div>
              <StatusLabel
                status={camStatus === 'granted' ? 'Ready' : camStatus === 'error' ? 'Blocked' : 'Needed'}
                tone={camStatus === 'granted' ? 'success' : camStatus === 'error' ? 'danger' : 'warning'}
              />
            </div>
          )}
          {needMic && (
            <div className="liquid-glass rounded-2xl p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Microphone size={22} weight="duotone" className="text-violet-500" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Microphone</p>
                  <p className="text-xs text-slate-600 dark:text-white/65">So you can read your 6-digit code aloud</p>
                </div>
              </div>
              <StatusLabel
                status={camStatus === 'granted' ? 'Ready' : camStatus === 'error' ? 'Blocked' : 'Needed'}
                tone={camStatus === 'granted' ? 'success' : camStatus === 'error' ? 'danger' : 'warning'}
              />
            </div>
          )}
          {needLocation && (
            <div className="liquid-glass rounded-2xl p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <MapPin size={22} weight="duotone" className="text-cyan-500" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Location</p>
                  <p className="text-xs text-slate-600 dark:text-white/65">For live trip safety & instant SOS alerts</p>
                </div>
              </div>
              <StatusLabel
                status={locStatus === 'granted' ? 'Ready' : locStatus === 'error' ? 'Blocked' : 'Needed'}
                tone={locStatus === 'granted' ? 'success' : locStatus === 'error' ? 'danger' : 'warning'}
              />
            </div>
          )}
          {needNotifications && (
            <div className="liquid-glass rounded-2xl p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Bell size={22} weight="duotone" className="text-amber-500" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Notifications</p>
                  <p className="text-xs text-slate-600 dark:text-white/65">For booking updates &amp; safety alerts</p>
                </div>
              </div>
              <StatusLabel
                status={notifStatus === 'granted' ? 'Ready' : notifStatus === 'error' ? 'Blocked' : 'Needed'}
                tone={notifStatus === 'granted' ? 'success' : notifStatus === 'error' ? 'danger' : 'warning'}
              />
            </div>
          )}
        </div>

        {msg && (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-300">{msg}</p>
        )}

        <div className="flex flex-col gap-2 mt-1">
          <GlassButton fullWidth asyncState={busy ? 'loading' : 'idle'} onClick={handleAllow}>
            Allow access
          </GlassButton>
          {isInsideIframe() && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noreferrer"
              className="h-11 rounded-full liquid-glass liquid-rim flex items-center justify-center gap-2 text-xs font-bold text-slate-900 dark:text-white"
            >
              <ArrowSquareOut size={16} weight="duotone" />
              Open in a new tab
            </a>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
