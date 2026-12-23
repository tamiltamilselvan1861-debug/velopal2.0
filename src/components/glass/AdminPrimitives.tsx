import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform } from 'framer-motion';
import {
  CaretDown,
  Check,
  MagnifyingGlass,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  Sparkle,
  X,
  ArrowUp,
  ArrowDown,
} from '@phosphor-icons/react';
import { triggerHaptic } from '../../utils/logic';

export function useReducedEffects(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const check = () => {
      const domFlag = document.documentElement.classList.contains('reduce-effects');
      const mediaFlag = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      setReduced(domFlag || mediaFlag);
    };
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    mq?.addEventListener?.('change', check);
    return () => {
      mo.disconnect();
      mq?.removeEventListener?.('change', check);
    };
  }, []);
  return reduced;
}

/* 1. Rolling-digit number display (transform + opacity only) */
export const RollingNumber: React.FC<{
  value: string | number;
  className?: string;
}> = ({ value, className = '' }) => {
  const reduced = useReducedEffects();
  const str = String(value);
  return (
    <span className={`inline-flex overflow-hidden align-bottom tabular-nums ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={str}
          initial={reduced ? { opacity: 0 } : { y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { y: -12, opacity: 0 }}
          transition={reduced ? { duration: 0.14 } : { type: 'spring', stiffness: 420, damping: 28 }}
          className="inline-block"
        >
          {str}
        </motion.span>
      </AnimatePresence>
    </span>
  );
};

/* 2. Soft glass status chips */
export type ChipTone = 'pending' | 'approved' | 'rejected' | 'info' | 'neutral';

export const StatusChip: React.FC<{
  label: string;
  tone?: ChipTone;
}> = ({ label, tone = 'neutral' }) => {
  const styles: Record<ChipTone, string> = {
    pending:
      'bg-amber-400/20 text-amber-900 dark:text-amber-200 border border-amber-400/50',
    approved:
      'bg-emerald-400/20 text-emerald-900 dark:text-emerald-200 border border-emerald-400/50',
    rejected:
      'bg-rose-500/20 text-rose-900 dark:text-rose-200 border border-rose-400/50',
    info:
      'bg-cyan-400/20 text-cyan-900 dark:text-cyan-200 border border-cyan-400/50',
    neutral:
      'bg-slate-500/15 text-slate-800 dark:text-white/85 border border-slate-400/35 dark:border-white/20',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 capitalize ${styles[tone]}`}
    >
      {label.replace(/_/g, ' ')}
    </span>
  );
};

export function mapStatusToTone(status: string): ChipTone {
  const s = (status || '').toLowerCase();
  if (['approved', 'paid', 'refunded', 'confirmed', 'completed', 'resolved', 'live', 'pass', 'sent', 'active_ok'].includes(s)) {
    return 'approved';
  }
  if (['rejected', 'payment_failed', 'cancelled', 'disputed', 'active', 'fix', 'failed', 'error'].includes(s)) {
    return 'rejected';
  }
  if (['pending', 'pending_verification', 'requested', 'open', 'investigating', 'seen'].includes(s)) {
    return 'pending';
  }
  if (['partner_declined', 'ended'].includes(s)) return 'neutral';
  return 'info';
}

/* 3. Delta chip (arrow + percent) */
export const DeltaChip: React.FC<{
  value: string;
  positive?: boolean;
}> = ({ value, positive = true }) => (
  <span
    className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums whitespace-nowrap ${
      positive
        ? 'bg-emerald-400/20 text-emerald-900 dark:text-emerald-200 border border-emerald-400/40'
        : 'bg-rose-500/20 text-rose-900 dark:text-rose-200 border border-rose-400/40'
    }`}
  >
    {positive ? <ArrowUp size={10} weight="bold" /> : <ArrowDown size={10} weight="bold" />}
    {value}
  </span>
);

/* 4. Slide-down Filter Pills with sliding white selected pill + haptic feedback */
export interface FilterOption<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export function GlassFilterPills<T extends string>({
  options,
  value,
  onChange,
  layoutId = 'vp-filter-pill',
  ariaLabel = 'Filter options',
  className = '',
}: {
  options: FilterOption<T>[];
  value: T;
  onChange: (next: T) => void;
  layoutId?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const reduced = useReducedEffects();
  return (
    <motion.div
      role="tablist"
      aria-label={ariaLabel}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0.14 } : { type: 'spring', stiffness: 380, damping: 28 }}
      className={`flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-1 -mx-1 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <motion.button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            whileTap={{ scale: reduced ? 0.98 : 0.93 }}
            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
            onClick={() => {
              if (opt.id !== value) {
                triggerHaptic(10);
                onChange(opt.id);
              } else {
                triggerHaptic(6);
              }
            }}
            className={`relative h-11 min-h-[44px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer glass-focus select-none transition-colors ${
              active
                ? 'text-slate-950'
                : 'liquid-glass-lite text-slate-800 dark:text-white/85 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={reduced ? { duration: 0.12 } : { type: 'spring', stiffness: 460, damping: 30 }}
                className="absolute inset-0 rounded-full bg-white shadow-[0_8px_22px_-8px_rgba(255,255,255,0.7)] border border-white/95 -z-0"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              <span>{opt.label}</span>
              {typeof opt.count === 'number' && (
                <span
                  className={`min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums ${
                    active
                      ? 'bg-indigo-600/15 text-indigo-800'
                      : 'bg-indigo-500/20 text-indigo-900 dark:text-cyan-200'
                  }`}
                >
                  {opt.count}
                </span>
              )}
            </span>
          </motion.button>
        );
      })}
    </motion.div>
  );
}

/* 5. Custom Glass Dropdown with smooth slide-down animation & haptic-like feedback */
export interface DropdownOption {
  value: string;
  label: string;
}

export const GlassDropdown: React.FC<{
  label?: string;
  value: string;
  options: DropdownOption[];
  placeholder?: string;
  onChange: (value: string) => void;
  className?: string;
}> = ({ label, value, options, placeholder = 'Select…', onChange, className = '' }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedEffects();

  const selectedLabel = options.find((o) => o.value === value)?.label || placeholder;

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative flex flex-col gap-1 ${className}`}>
      {label && (
        <span className="text-xs font-bold text-slate-700 dark:text-white/80">{label}</span>
      )}
      <motion.button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        whileTap={{ scale: reduced ? 0.99 : 0.97 }}
        onClick={() => {
          triggerHaptic(8);
          setOpen((v) => !v);
        }}
        className="h-12 min-h-[44px] w-full rounded-2xl liquid-glass-lite px-4 flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-white glass-focus cursor-pointer"
      >
        <span className="truncate">{selectedLabel}</span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduced ? { duration: 0.1 } : { type: 'spring', stiffness: 420, damping: 28 }}
          className="shrink-0 text-slate-600 dark:text-white/70"
        >
          <CaretDown size={16} weight="bold" />
        </motion.span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scaleY: 0.92 }}
            animate={{ opacity: 1, y: 0, scaleY: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scaleY: 0.94 }}
            transition={reduced ? { duration: 0.12 } : { type: 'spring', stiffness: 460, damping: 32 }}
            style={{ transformOrigin: 'top center' }}
            className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-60 overflow-y-auto rounded-[24px] p-1.5 bg-white/92 dark:bg-slate-900/95 border border-white/80 dark:border-indigo-300/30 shadow-[0_22px_48px_-14px_rgba(15,23,42,0.5)]"
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <li key={opt.value} role="option" aria-selected={active}>
                  <motion.button
                    type="button"
                    whileTap={{ scale: reduced ? 0.99 : 0.97 }}
                    onClick={() => {
                      triggerHaptic(10);
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl text-left text-sm font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-indigo-500/20 to-cyan-500/20 text-indigo-950 dark:text-cyan-200'
                        : 'text-slate-800 dark:text-white/90 hover:bg-slate-900/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {active && <Check size={16} weight="bold" className="text-indigo-600 dark:text-cyan-300 shrink-0" />}
                  </motion.button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
};

/* 6. Clear-glass search pill (slide-down entrance) */
export const AdminSearchPill: React.FC<{
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  resultCount?: number;
}> = ({ value, onChange, placeholder = 'Search…', resultCount }) => {
  const reduced = useReducedEffects();
  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0.14 } : { type: 'spring', stiffness: 400, damping: 30 }}
      className="liquid-glass-lite admin-rim rounded-full h-12 min-h-[44px] px-4 flex items-center gap-2.5"
    >
      <MagnifyingGlass size={18} weight="duotone" className="text-indigo-600 dark:text-cyan-300 shrink-0" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full bg-transparent outline-none text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/50"
      />
      {typeof resultCount === 'number' && value.trim().length > 0 && (
        <span className="text-[11px] font-bold text-indigo-700 dark:text-cyan-300 whitespace-nowrap tabular-nums">
          {resultCount}
        </span>
      )}
      {value && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            onChange('');
          }}
          aria-label="Clear search"
          className="w-8 h-8 rounded-full flex items-center justify-center text-slate-600 dark:text-white/70 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <X size={15} weight="bold" />
        </button>
      )}
    </motion.div>
  );
};

/* 7. Animated tactile tick box (44px tap area) */
export const AnimatedCheckbox: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => {
  const reduced = useReducedEffects();
  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={checked}
      whileTap={{ scale: reduced ? 0.99 : 0.97 }}
      onClick={() => {
        triggerHaptic(10);
        onChange(!checked);
      }}
      className={`min-h-[44px] w-full rounded-2xl px-3.5 py-2.5 flex items-center gap-3 text-left cursor-pointer glass-focus border transition-colors ${
        checked
          ? 'bg-emerald-500/18 border-emerald-400/55 text-slate-900 dark:text-white'
          : 'liquid-glass-lite border-white/25 dark:border-white/15 text-slate-800 dark:text-white/85'
      }`}
    >
      <motion.span
        animate={{ scale: checked && !reduced ? [1, 1.18, 1] : 1 }}
        transition={{ duration: 0.22 }}
        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
          checked
            ? 'bg-emerald-400 border-emerald-200 text-slate-950 shadow-[0_6px_14px_-4px_rgba(16,185,129,0.75)]'
            : 'bg-white/20 dark:bg-white/10 border-slate-400/50 dark:border-white/30'
        }`}
      >
        <AnimatePresence>
          {checked && (
            <motion.span
              initial={reduced ? { opacity: 0 } : { scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ opacity: 0, scale: 0.4 }}
              transition={{ duration: 0.16 }}
            >
              <Check size={14} weight="bold" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.span>
      <span className="text-xs font-bold leading-snug">{label}</span>
    </motion.button>
  );
};

/* 8. Full-screen zoom viewer for verification IDs & payment screenshots */
export const MediaZoomModal: React.FC<{
  src: string | null;
  alt: string;
  onClose: () => void;
}> = ({ src, alt, onClose }) => {
  const [zoom, setZoom] = useState(1);
  const reduced = useReducedEffects();

  useEffect(() => {
    setZoom(1);
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, onClose]);

  return (
    <AnimatePresence>
      {src && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`Zoom preview: ${alt}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0.12 : 0.2 }}
          className="fixed inset-0 z-[98] bg-slate-950/90 backdrop-blur-md flex flex-col p-4"
        >
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 12 }}
            transition={reduced ? { duration: 0.12 } : { type: 'spring', stiffness: 380, damping: 32, mass: 0.85 }}
            className="flex flex-col flex-1 min-h-0"
          >
            <div className="flex items-center justify-between gap-2 pb-3 shrink-0">
              <p className="text-sm font-bold text-white truncate">{alt}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
                  className="w-11 h-11 rounded-full bg-white/15 border border-white/25 text-white flex items-center justify-center cursor-pointer glass-focus"
                >
                  <MagnifyingGlassMinus size={18} weight="bold" />
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(2))))}
                  className="w-11 h-11 rounded-full bg-white/15 border border-white/25 text-white flex items-center justify-center cursor-pointer glass-focus"
                >
                  <MagnifyingGlassPlus size={18} weight="bold" />
                </button>
                <button
                  type="button"
                  aria-label="Close zoom viewer"
                  onClick={onClose}
                  className="w-11 h-11 rounded-full bg-white text-slate-950 flex items-center justify-center cursor-pointer glass-focus"
                >
                  <X size={18} weight="bold" />
                </button>
              </div>
            </div>
            <div
              onClick={onClose}
              className="flex-1 overflow-auto flex items-center justify-center rounded-[28px] bg-black/40 border border-white/15"
            >
              <motion.img
                src={src}
                alt={alt}
                referrerPolicy="no-referrer"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoom((z) => (z >= 2 ? 1 : 2));
                }}
                animate={{ scale: zoom }}
                transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                className="max-w-full max-h-full object-contain rounded-2xl cursor-zoom-in select-none"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/* 9. Admin empty state (icon in glowing glass circle) */
export const AdminEmptyState: React.FC<{
  icon: React.ReactNode;
  title?: string;
  subtitle?: string;
}> = ({
  icon,
  title = 'Nothing pending. All clear!',
  subtitle = 'New items will glide in here automatically.',
}) => (
  <div className="liquid-glass-lite admin-rim rounded-[32px] p-8 text-center flex flex-col items-center gap-3">
    <div className="relative w-16 h-16 rounded-full bg-gradient-to-br from-indigo-500/30 to-cyan-400/25 border border-cyan-300/45 flex items-center justify-center text-indigo-700 dark:text-cyan-200 shadow-[0_0_30px_-4px_rgba(34,211,238,0.45)]">
      {icon}
    </div>
    <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">{title}</h3>
    <p className="text-xs sm:text-sm text-slate-600 dark:text-white/70 max-w-sm leading-relaxed">{subtitle}</p>
  </div>
);

/* 10. Admin loading skeleton list */
export const AdminSkeletonList: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading items">
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="relative overflow-hidden rounded-[28px] h-28 bg-white/30 dark:bg-white/8 border border-white/25 dark:border-white/12 skeleton-shimmer"
      />
    ))}
  </div>
);

/* 11. Admin Revenue Chart Panel (thin glowing line, round marker, circle day selector) */
export const AdminRevenueChart: React.FC<{
  points: Array<{ label: string; value: number; fullLabel?: string }>;
  selectedIndex: number;
  onSelect: (idx: number) => void;
  formatValue: (v: number) => string;
}> = ({ points, selectedIndex, onSelect, formatValue }) => {
  const reduced = useReducedEffects();
  const maxVal = Math.max(100, ...points.map((p) => p.value));
  const w = 320;
  const h = 112;
  const padX = 16;
  const padY = 18;

  const coords = points.map((p, i) => ({
    x: padX + (points.length <= 1 ? w / 2 : (i * (w - padX * 2)) / (points.length - 1)),
    y: h - padY - (p.value / maxVal) * (h - padY * 2),
  }));

  const pathD = coords
    .map((c, i) => {
      if (i === 0) return `M ${c.x} ${c.y}`;
      const prev = coords[i - 1];
      const cx = (prev.x + c.x) / 2;
      return `C ${cx} ${prev.y}, ${cx} ${c.y}, ${c.x} ${c.y}`;
    })
    .join(' ');

  const areaD =
    coords.length > 0
      ? `${pathD} L ${coords[coords.length - 1].x} ${h - 6} L ${coords[0].x} ${h - 6} Z`
      : '';

  const activePoint = points[selectedIndex] || points[0];
  const activeCoord = coords[selectedIndex] || coords[0];

  return (
    <div className="liquid-glass admin-rim rounded-[32px] p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-indigo-700 dark:text-cyan-300 flex items-center gap-1.5">
            <Sparkle size={13} weight="duotone" />
            Revenue pulse (7d)
          </p>
          <p className="text-2xl sm:text-3xl font-extrabold font-dot text-slate-900 dark:text-white mt-1">
            <RollingNumber value={formatValue(activePoint?.value || 0)} />
          </p>
        </div>
        <span className="text-xs font-bold text-slate-600 dark:text-white/70 bg-white/40 dark:bg-white/10 px-3 py-1.5 rounded-full border border-white/40 dark:border-white/15">
          {activePoint?.fullLabel || activePoint?.label || 'Today'}
        </span>
      </div>

      <div className="relative w-full h-32">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full overflow-visible" role="img" aria-label="7-day revenue trend">
          <defs>
            <linearGradient id="vp-admin-line" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="55%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#22d3ee" />
            </linearGradient>
            <linearGradient id="vp-admin-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <path d={areaD} fill="url(#vp-admin-area)" />
          <path
            d={pathD}
            fill="none"
            stroke="url(#vp-admin-line)"
            strokeWidth="2.8"
            strokeLinecap="round"
            style={{ filter: reduced ? undefined : 'drop-shadow(0 0 8px rgba(34,211,238,0.65))' }}
          />
          {activeCoord && (
            <g>
              <circle cx={activeCoord.x} cy={activeCoord.y} r="10" fill="#22d3ee" opacity="0.25" />
              <circle cx={activeCoord.x} cy={activeCoord.y} r="5.5" fill="#ffffff" stroke="#6366f1" strokeWidth="3" />
            </g>
          )}
        </svg>
      </div>

      <div className="flex items-center justify-between gap-1.5">
        {points.map((p, i) => {
          const active = selectedIndex === i;
          return (
            <motion.button
              key={`${p.label}-${i}`}
              type="button"
              whileTap={{ scale: reduced ? 0.96 : 0.88 }}
              onClick={() => {
                triggerHaptic(8);
                onSelect(i);
              }}
              aria-label={`View revenue for ${p.fullLabel || p.label}`}
              className={`w-11 h-11 min-w-[44px] min-h-[44px] rounded-full text-[11px] font-extrabold transition-colors glass-focus cursor-pointer flex items-center justify-center ${
                active
                  ? 'bg-gradient-to-br from-indigo-500 to-cyan-400 text-slate-950 shadow-[0_8px_20px_-6px_rgba(34,211,238,0.75)]'
                  : 'bg-white/40 dark:bg-white/10 text-slate-700 dark:text-white/75 border border-white/40 dark:border-white/15'
              }`}
            >
              {p.label}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};

/* 12. 3D tilt-on-press clear-glass tile for Admin catalog */
export const TiltGlassTile: React.FC<{
  layoutId?: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  count?: number;
  tintClass: string;
  badgeClass?: string;
  onClick: () => void;
}> = ({
  layoutId,
  icon,
  title,
  description,
  count,
  tintClass,
  badgeClass = 'bg-cyan-300 text-slate-950 shadow-[0_0_16px_rgba(34,211,238,0.75)]',
  onClick,
}) => {
  const reduced = useReducedEffects();
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [7, -7]), { stiffness: 320, damping: 24 });
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-7, 7]), { stiffness: 320, damping: 24 });

  return (
    <div className="perspective-1200">
      <motion.button
        type="button"
        layoutId={layoutId}
        style={reduced ? undefined : { rotateX: rx, rotateY: ry, transformStyle: 'preserve-3d' }}
        onPointerMove={(e) => {
          if (reduced) return;
          const rect = e.currentTarget.getBoundingClientRect();
          mx.set((e.clientX - rect.left) / rect.width - 0.5);
          my.set((e.clientY - rect.top) / rect.height - 0.5);
        }}
        onPointerLeave={() => {
          mx.set(0);
          my.set(0);
        }}
        whileTap={{ scale: reduced ? 0.98 : 0.95 }}
        onClick={() => {
          triggerHaptic(12);
          onClick();
        }}
        className={`relative w-full h-full min-h-[144px] rounded-[30px] p-4 text-left liquid-glass-lite admin-rim bg-gradient-to-br ${tintClass} flex flex-col justify-between gap-3 cursor-pointer glass-focus overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-2 w-full">
          <div className="w-11 h-11 rounded-[16px] bg-white/60 dark:bg-white/14 border border-white/60 dark:border-white/25 flex items-center justify-center text-slate-900 dark:text-white shrink-0 shadow-sm">
            {icon}
          </div>
          {typeof count === 'number' && count > 0 && (
            <span
              className={`min-w-[26px] h-6 px-2 rounded-full text-xs font-extrabold inline-flex items-center justify-center tabular-nums ${badgeClass}`}
            >
              <RollingNumber value={count} />
            </span>
          )}
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight">
            {title}
          </span>
          <span className="text-[11px] font-medium text-slate-700 dark:text-white/70 line-clamp-1">
            {description}
          </span>
        </div>
      </motion.button>
    </div>
  );
};

/* 13. Sticky bottom glass action bar for admin detail review */
export const StickyActionBar: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => (
  <div className="sticky bottom-3 z-20 mt-2">
    <div className="liquid-glass-strong admin-rim rounded-full p-2 flex items-center gap-2 shadow-[0_20px_48px_-14px_rgba(0,0,0,0.65)]">
      {children}
    </div>
  </div>
);

/* 14. Responsive iOS 26 Liquid Glass Admin section header */
export const AdminTitleBar: React.FC<{
  title: string;
  subtitle: string;
  icon?: React.ReactNode;
  badge?: number;
  action?: React.ReactNode;
}> = ({ title, subtitle, icon, badge, action }) => (
  <div className="admin-glass-surface admin-rim rounded-[28px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-11 h-11 rounded-[16px] bg-gradient-to-br from-indigo-500/30 to-cyan-400/25 border border-cyan-300/40 flex items-center justify-center text-indigo-800 dark:text-cyan-200 shrink-0 shadow-sm">
        {icon || <Sparkle size={22} weight="duotone" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            {title}
          </h2>
          {typeof badge === 'number' && badge > 0 && (
            <span className="min-w-[24px] h-5 px-2 rounded-full bg-cyan-300 text-slate-950 text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shrink-0">
              <RollingNumber value={badge} />
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-white/70 line-clamp-2 sm:truncate">{subtitle}</p>
      </div>
    </div>
    {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
  </div>
);


/* 14. Responsive iOS 26 Liquid Glass Admin section header */
export const AdminTitleBar: React.FC<{
  title: string;
  subtitle: string;
  icon?: React.ReactNode;
  badge?: number;
  action?: React.ReactNode;
}> = ({ title, subtitle, icon, badge, action }) => (
  <div className="admin-glass-surface admin-rim rounded-[28px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-11 h-11 rounded-[16px] bg-gradient-to-br from-indigo-500/30 to-cyan-400/25 border border-cyan-300/40 flex items-center justify-center text-indigo-800 dark:text-cyan-200 shrink-0 shadow-sm">
        {icon || <Sparkle size={22} weight="duotone" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            {title}
          </h2>
          {typeof badge === 'number' && badge > 0 && (
            <span className="min-w-[24px] h-5 px-2 rounded-full bg-cyan-300 text-slate-950 text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shrink-0">
              <RollingNumber value={badge} />
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-white/70 line-clamp-2 sm:truncate">{subtitle}</p>
      </div>
    </div>
    {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
  </div>
);

