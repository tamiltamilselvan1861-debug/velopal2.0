import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence, useMotionValue, useTransform } from 'framer-motion';
import {
  Check,
  Copy,
  Sun,
  Moon,
  Minus,
  Plus,
  MagnifyingGlass,
  ShareNetwork,
  WhatsappLogo,
  ChatText,
  Link as LinkIcon,
  DotsThree,
  ArrowRight,
  Siren,
} from '@phosphor-icons/react';
import { triggerHaptic } from '../../utils/logic';

function shouldReduceMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.classList.contains('reduce-effects')) return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/* 1. LiquidCopy */
export const LiquidCopy: React.FC<{
  value: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
}> = ({ value, label = 'Copy', ariaLabel, className = '' }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    triggerHaptic(10);
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="relative inline-flex items-center">
      <AnimatePresence>
        {copied && (
          <motion.span
            initial={{ opacity: 0, y: 6, scale: 0.85 }}
            animate={{ opacity: 1, y: -34, scale: 1 }}
            exit={{ opacity: 0, y: -44, scale: 0.8 }}
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-400 text-slate-950 shadow-lg whitespace-nowrap"
          >
            Copied
          </motion.span>
        )}
      </AnimatePresence>
      <motion.button
        type="button"
        onClick={handleCopy}
        whileTap={{ scale: 0.94 }}
        aria-label={ariaLabel || `Copy ${label}`}
        className={`h-11 px-4 rounded-full inline-flex items-center gap-2 text-xs font-bold glass-focus transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          copied
            ? 'bg-emerald-400 text-slate-950 shadow-[0_10px_24px_-8px_rgba(52,211,153,0.75)]'
            : 'liquid-glass liquid-rim text-slate-900 dark:text-white hover:bg-white/25 dark:hover:bg-white/15'
        } ${className}`}
      >
        {copied ? <Check size={15} weight="bold" /> : <Copy size={15} weight="duotone" />}
        <span>{copied ? 'Copied' : label}</span>
      </motion.button>
    </div>
  );
};

/* 2. HoldToConfirm (Red liquid fill with percentage & plain keyboard button alternative) */
export const HoldToConfirm: React.FC<{
  label: string;
  holdMs?: number;
  onConfirm: () => void;
  onShortTap?: () => void;
  disabled?: boolean;
  variant?: 'pill' | 'circle';
  enlarged?: boolean;
  plainAltLabel?: string;
  className?: string;
}> = ({
  label,
  holdMs = 2000,
  onConfirm,
  onShortTap,
  disabled = false,
  variant = 'pill',
  enlarged = false,
  plainAltLabel,
  className = '',
}) => {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const movedDuringTouchRef = useRef<boolean>(false);
  const triggeredRef = useRef<boolean>(false);

  const stopHold = useCallback(
    (completed = false, silent = false) => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setHolding(false);
      if (!completed && !silent && !movedDuringTouchRef.current && !triggeredRef.current && startRef.current > 0) {
        onShortTap?.();
      }
      startRef.current = 0;
      pointerOriginRef.current = null;
      if (!completed) setProgress(0);
    },
    [onShortTap]
  );

  const startHold = (e?: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    triggerHaptic(10);
    triggeredRef.current = false;
    movedDuringTouchRef.current = false;
    pointerOriginRef.current = e ? { x: e.clientX, y: e.clientY } : null;
    setHolding(true);
    startRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startRef.current;
      const pct = Math.min(100, (elapsed / holdMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        triggeredRef.current = true;
        triggerHaptic(35);
        stopHold(true);
        onConfirm();
        setTimeout(() => setProgress(0), 350);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!holding || !pointerOriginRef.current) return;
    const dx = e.clientX - pointerOriginRef.current.x;
    const dy = e.clientY - pointerOriginRef.current.y;
    if (Math.hypot(dx, dy) > 6) {
      movedDuringTouchRef.current = true;
      stopHold(false, true);
    }
  };

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  if (variant === 'circle') {
    const svgBox = enlarged ? 64 : 56;
    const center = svgBox / 2;
    const r = enlarged ? 27 : 24;
    const c = 2 * Math.PI * r;
    const dashOffset = c - (progress / 100) * c;
    return (
      <div className={`relative inline-flex flex-col items-center gap-1 ${className}`}>
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          onPointerDown={(e) => startHold(e)}
          onPointerMove={handlePointerMove}
          onPointerUp={() => stopHold(false)}
          onPointerLeave={() => holding && stopHold(false, true)}
          onPointerCancel={() => holding && stopHold(false, true)}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              if (!holding) startHold();
            }
          }}
          onKeyUp={() => holding && stopHold(false)}
          className={`relative rounded-full bg-gradient-to-br from-red-500 to-rose-700 text-white border border-red-200/70 shadow-[0_12px_32px_-6px_rgba(239,68,68,0.85)] flex items-center justify-center glass-focus cursor-pointer select-none touch-none transition-all ${
            enlarged ? 'w-16 h-16 min-w-[64px] min-h-[64px]' : 'w-14 h-14 min-w-[44px] min-h-[44px]'
          }`}
        >
          <span className="danger-pulse absolute inset-0 rounded-full bg-red-500/45 blur-md -z-10" />
          <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox={`0 0 ${svgBox} ${svgBox}`}>
            <circle cx={center} cy={center} r={r} fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="4" />
            <circle
              cx={center}
              cy={center}
              r={r}
              fill="none"
              stroke="#ffffff"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={dashOffset}
            />
          </svg>
          {holding ? (
            <span className="text-[11px] font-extrabold tabular-nums">{Math.round(progress)}%</span>
          ) : (
            <div className="flex flex-col items-center leading-none">
              <Siren size={enlarged ? 20 : 18} weight="duotone" />
              <span className={`${enlarged ? 'text-[11px] tracking-wider' : 'text-[9px] tracking-wide'} font-extrabold mt-0.5`}>
                SOS
              </span>
            </div>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className={`w-full flex flex-col gap-1.5 ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={label}
        onPointerDown={startHold}
        onPointerUp={() => stopHold(false)}
        onPointerLeave={() => holding && stopHold(false)}
        onPointerCancel={() => holding && stopHold(false)}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            if (!holding) startHold();
          }
        }}
        onKeyUp={() => holding && stopHold(false)}
        className="relative overflow-hidden w-full h-[52px] rounded-full bg-red-500/20 dark:bg-red-950/60 border border-red-400/60 text-red-900 dark:text-red-100 font-bold text-sm flex items-center justify-center glass-focus cursor-pointer select-none touch-none shadow-[0_12px_28px_-10px_rgba(239,68,68,0.5)]"
      >
        {/* Liquid red fill */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-500 via-rose-600 to-red-700 transition-transform duration-75"
          style={{ width: '100%', transform: `scaleX(${progress / 100})`, transformOrigin: 'left center' }}
        />
        <span className="relative z-10 inline-flex items-center gap-2">
          <Siren size={18} weight="duotone" />
          <span>{holding ? `Keep holding… ${Math.round(progress)}%` : label}</span>
        </span>
      </button>
      {plainAltLabel && (
        <button
          type="button"
          onClick={() => {
            if (!disabled) {
              triggerHaptic(20);
              onConfirm();
            }
          }}
          className="self-center text-[11px] font-medium text-slate-600 dark:text-white/60 underline hover:text-slate-900 dark:hover:text-white glass-focus rounded px-2 py-1"
        >
          {plainAltLabel}
        </button>
      )}
    </div>
  );
};

/* 3. SlideToConfirm (Green draggable puck + keyboard accessible alternative) */
export const SlideToConfirm: React.FC<{
  label: string;
  activeLabel?: string;
  onConfirm: () => void;
  disabled?: boolean;
}> = ({ label, activeLabel = 'Opening your UPI app…', onConfirm, disabled = false }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [maxDrag, setMaxDrag] = useState(220);
  const [confirmed, setConfirmed] = useState(false);
  const x = useMotionValue(0);
  const trailWidth = useTransform(x, [0, Math.max(1, maxDrag)], ['0%', '100%']);

  useEffect(() => {
    const updateWidth = () => {
      if (trackRef.current && trackRef.current.clientWidth > 0) {
        setMaxDrag(Math.max(100, trackRef.current.clientWidth - 56));
      }
    };
    updateWidth();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && trackRef.current) {
      ro = new ResizeObserver(updateWidth);
      ro.observe(trackRef.current);
    }
    window.addEventListener('resize', updateWidth);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, []);

  const handleDragEnd = () => {
    if (disabled || confirmed) return;
    if (x.get() >= maxDrag * 0.78) {
      triggerHaptic(25);
      setConfirmed(true);
      onConfirm();
      setTimeout(() => {
        setConfirmed(false);
        x.set(0);
      }, 2200);
    } else {
      x.set(0);
    }
  };

  return (
    <div className="w-full flex flex-col gap-1.5">
      <div
        ref={trackRef}
        className={`relative h-[56px] w-full rounded-full liquid-glass liquid-rim overflow-hidden flex items-center justify-center px-2 ${
          disabled ? 'opacity-50 pointer-events-none' : ''
        }`}
      >
        {/* Green fill trail */}
        <motion.div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500 to-teal-400 opacity-85"
          style={{ width: confirmed ? '100%' : trailWidth }}
        />
        <span className="relative z-10 text-xs sm:text-sm font-bold text-slate-900 dark:text-white pointer-events-none pl-8">
          {confirmed ? activeLabel : label}
        </span>

        {/* Draggable puck */}
        <motion.div
          drag="x"
          dragConstraints={{ left: 0, right: maxDrag }}
          dragElastic={0.04}
          dragMomentum={false}
          style={{ x }}
          onDragEnd={handleDragEnd}
          whileTap={{ scale: 0.94 }}
          aria-hidden="true"
          className="absolute left-1 top-1 w-12 h-12 rounded-full bg-emerald-400 text-slate-950 shadow-[0_6px_18px_rgba(16,185,129,0.6)] flex items-center justify-center cursor-grab active:cursor-grabbing z-20"
        >
          {confirmed ? <Check size={20} weight="bold" /> : <ArrowRight size={20} weight="bold" />}
        </motion.div>
      </div>

      {/* Keyboard / screen-reader plain button alternative */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          triggerHaptic(15);
          setConfirmed(true);
          onConfirm();
          setTimeout(() => setConfirmed(false), 2200);
        }}
        className="self-center text-[11px] font-medium text-slate-600 dark:text-white/65 underline hover:text-slate-900 dark:hover:text-white glass-focus rounded px-2 py-1"
      >
        Accessible option: {label}
      </button>
    </div>
  );
};

/* 4. ElasticSlider (30-min steps or partner hourly rate) */
export const ElasticSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  formatValue: (v: number) => string;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step, formatValue, onChange }) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-white/80">{label}</span>
        <motion.span
          key={value}
          initial={{ scale: 1.15 }}
          animate={{ scale: 1 }}
          className="text-sm font-extrabold tabular-nums text-pink-600 dark:text-pink-300"
        >
          {formatValue(value)}
        </motion.span>
      </div>
      <div className="relative h-11 flex items-center">
        <div className="w-full h-3 rounded-full bg-slate-900/12 dark:bg-white/15 overflow-hidden relative">
          <div
            className="h-full rounded-full bg-gradient-to-r from-pink-500 via-fuchsia-500 to-violet-500 transition-all duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          onChange={(e) => {
            triggerHaptic(6);
            onChange(Number(e.target.value));
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <motion.div
          animate={{ left: `${pct}%` }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          className="pointer-events-none absolute -ml-3.5 w-7 h-7 rounded-full bg-white border-2 border-fuchsia-500 shadow-[0_6px_18px_rgba(217,70,239,0.55)]"
        />
      </div>
    </div>
  );
};

/* 5. ShareBloom (WhatsApp, SMS, Copy Link, More) */
export const ShareBloom: React.FC<{
  shareUrl: string;
  shareText: string;
  onCopied?: () => void;
}> = ({ shareUrl, shareText, onCopied }) => {
  const [open, setOpen] = useState(false);

  const copyLink = async () => {
    triggerHaptic(10);
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // ignore
    }
    onCopied?.();
    setOpen(false);
  };

  const handleMore = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'VeloPal Live Trip', text: shareText, url: shareUrl });
      } catch {
        // cancelled
      }
    } else {
      await copyLink();
    }
    setOpen(false);
  };

  const orbs = [
    {
      label: 'WhatsApp',
      icon: <WhatsappLogo size={18} weight="duotone" />,
      href: `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`,
      angle: -65,
      color: 'from-emerald-400 to-green-600',
    },
    {
      label: 'SMS',
      icon: <ChatText size={18} weight="duotone" />,
      href: `sms:?body=${encodeURIComponent(`${shareText} ${shareUrl}`)}`,
      angle: -22,
      color: 'from-sky-400 to-blue-600',
    },
    {
      label: 'Copy link',
      icon: <LinkIcon size={18} weight="duotone" />,
      action: copyLink,
      angle: 22,
      color: 'from-violet-400 to-purple-600',
    },
    {
      label: 'More',
      icon: <DotsThree size={18} weight="bold" />,
      action: handleMore,
      angle: 65,
      color: 'from-pink-400 to-rose-600',
    },
  ];

  return (
    <div className="relative inline-flex items-center justify-center">
      <AnimatePresence>
        {open &&
          orbs.map((orb, idx) => {
            const rad = ((orb.angle - 90) * Math.PI) / 180;
            const x = Math.cos(rad) * 78;
            const y = Math.sin(rad) * 68;
            const className = `w-11 h-11 rounded-full text-white bg-gradient-to-br ${orb.color} border border-white/60 shadow-lg flex items-center justify-center glass-focus`;
            return (
              <motion.div
                key={orb.label}
                initial={{ opacity: 0, x: 0, y: 0, scale: 0.4 }}
                animate={{ opacity: 1, x, y, scale: 1 }}
                exit={{ opacity: 0, x: 0, y: 0, scale: 0.4 }}
                transition={
                  shouldReduceMotion()
                    ? { duration: 0.12 }
                    : { type: 'spring', stiffness: 420, damping: 20, delay: idx * 0.03 }
                }
                className="absolute z-30"
              >
                {orb.href ? (
                  <a
                    href={orb.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={orb.label}
                    onClick={() => setOpen(false)}
                    className={className}
                  >
                    {orb.icon}
                  </a>
                ) : (
                  <button type="button" aria-label={orb.label} onClick={orb.action} className={className}>
                    {orb.icon}
                  </button>
                )}
              </motion.div>
            );
          })}
      </AnimatePresence>

      <motion.button
        type="button"
        whileTap={{ scale: 0.94 }}
        onClick={() => {
          triggerHaptic(10);
          setOpen((o) => !o);
        }}
        className="h-11 px-5 rounded-full liquid-glass liquid-rim text-xs font-bold text-slate-900 dark:text-white inline-flex items-center gap-2 glass-focus cursor-pointer"
      >
        <ShareNetwork size={16} weight="duotone" />
        <span>Share trip</span>
      </motion.button>
    </div>
  );
};

/* 6. LiveSearchPill */
export const LiveSearchPill: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  resultCount: number;
  cityLabel: string;
  onFocus?: () => void;
}> = ({ value, onChange, placeholder = 'Where to? Search city or vibe…', resultCount, cityLabel, onFocus }) => {
  const showHint = value.trim().length > 0;
  return (
    <div className="w-full">
      <motion.div
        animate={showHint && resultCount === 0 ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
        transition={{ duration: 0.35 }}
        className="liquid-glass liquid-rim rounded-full h-[52px] px-4 flex items-center gap-3"
      >
        <MagnifyingGlass size={20} weight="duotone" className="text-slate-700 dark:text-white/80 shrink-0" />
        <input
          type="text"
          value={value}
          onFocus={onFocus}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label="Search companions or cities"
          className="w-full bg-transparent outline-none text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/50"
        />
        {showHint && (
          <motion.span
            key={resultCount}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${
              resultCount === 0 ? 'text-rose-500 dark:text-rose-300' : 'text-emerald-600 dark:text-emerald-300'
            }`}
          >
            {resultCount === 0 ? 'No pals here yet' : `${resultCount} in ${cityLabel}`}
          </motion.span>
        )}
      </motion.div>
    </div>
  );
};

/* 7. StepperButton (Booking duration stepper with rolling price digits) */
export const StepperButton: React.FC<{
  hours: number;
  hourlyRate: number;
  onChange: (nextHours: number) => void;
  min?: number;
  max?: number;
}> = ({ hours, hourlyRate, onChange, min = 0.5, max = 8 }) => {
  const [pulse, setPulse] = useState<'+' | '-' | null>(null);
  const price = Math.round(hourlyRate * hours);

  const step = (delta: number) => {
    const next = Math.max(min, Math.min(max, Math.round((hours + delta) * 2) / 2));
    if (next === hours) return;
    triggerHaptic(10);
    setPulse(delta > 0 ? '+' : '-');
    onChange(next);
    setTimeout(() => setPulse(null), 400);
  };

  return (
    <div className="relative flex items-center justify-between gap-2 rounded-full liquid-glass liquid-rim p-1.5 h-[56px]">
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        disabled={hours <= min}
        onClick={() => step(-0.5)}
        aria-label="Decrease duration by 30 minutes"
        className="w-11 h-11 rounded-full liquid-glass flex items-center justify-center text-slate-900 dark:text-white disabled:opacity-35 glass-focus cursor-pointer"
      >
        <Minus size={18} weight="bold" />
      </motion.button>

      <div className="relative flex flex-col items-center leading-tight">
        <AnimatePresence>
          {pulse && (
            <motion.span
              key={pulse + hours}
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: -22 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute -top-1 text-xs font-extrabold text-pink-500 dark:text-pink-300"
            >
              {pulse}30m
            </motion.span>
          )}
        </AnimatePresence>
        <span className="text-[11px] font-semibold text-slate-600 dark:text-white/70">
          {hours} {hours === 1 ? 'hr' : 'hrs'}
        </span>
        <motion.span
          key={price}
          initial={{ y: -6, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white"
        >
          ₹{price.toLocaleString('en-IN')}
        </motion.span>
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        disabled={hours >= max}
        onClick={() => step(0.5)}
        aria-label="Increase duration by 30 minutes"
        className="w-11 h-11 rounded-full bg-gradient-to-r from-pink-500 to-violet-600 text-white flex items-center justify-center shadow-md disabled:opacity-35 glass-focus cursor-pointer"
      >
        <Plus size={18} weight="bold" />
      </motion.button>
    </div>
  );
};

/* 8. ThemeToggle (Sun & Moon puck) */
export const ThemeToggle: React.FC<{
  dark: boolean;
  onToggle: () => void;
}> = ({ dark, onToggle }) => {
  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic(10);
        onToggle();
      }}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="relative w-20 h-11 rounded-full liquid-glass liquid-rim p-1 flex items-center justify-between glass-focus cursor-pointer"
    >
      <Sun size={16} weight="duotone" className={`ml-1.5 relative z-20 ${dark ? 'text-white/50' : 'text-slate-900'}`} />
      <Moon size={16} weight="duotone" className={`mr-1.5 relative z-20 ${dark ? 'text-white' : 'text-slate-500'}`} />
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 460, damping: 26 }}
        className={`absolute top-1 z-10 w-9 h-9 rounded-full shadow-md ${
          dark
            ? 'right-1 bg-gradient-to-br from-violet-500 to-indigo-600'
            : 'left-1 bg-gradient-to-br from-amber-300 to-orange-400'
        }`}
      />
    </button>
  );
};
