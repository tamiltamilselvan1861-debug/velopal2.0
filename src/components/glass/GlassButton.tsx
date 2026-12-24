import React, { useState, useCallback } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { Check, LockSimple, SpinnerGap, WarningCircle } from '@phosphor-icons/react';
import { triggerHaptic } from '../../utils/logic';

export type GlassButtonVariant = 'primary' | 'secondary' | 'icon' | 'chip' | 'danger' | 'success' | 'fab';
export type GlassButtonGradient = 'pink-violet' | 'sun-orange' | 'white' | 'indigo-cyan';
export type GlassButtonAsyncState = 'idle' | 'loading' | 'success' | 'error';

export interface GlassButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: GlassButtonVariant;
  gradient?: GlassButtonGradient;
  selected?: boolean;
  asyncState?: GlassButtonAsyncState;
  successLabel?: string;
  errorLabel?: string;
  disabledReason?: string;
  sticker?: string;
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  children: React.ReactNode;
}

interface RippleItem {
  id: number;
  x: number;
  y: number;
}

export const GlassButton: React.FC<GlassButtonProps> = ({
  variant = 'primary',
  gradient = 'pink-violet',
  selected = false,
  asyncState = 'idle',
  successLabel,
  errorLabel,
  disabledReason,
  sticker,
  size = 'md',
  fullWidth = false,
  disabled = false,
  className = '',
  onClick,
  children,
  type = 'button',
  ...rest
}) => {
  const [ripples, setRipples] = useState<RippleItem[]>([]);

  const isDisabled = disabled || asyncState === 'loading';

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isDisabled) return;
      triggerHaptic(10);

      const rect = e.currentTarget.getBoundingClientRect();
      const id = Date.now() + Math.random();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      setRipples((prev) => [...prev.slice(-2), { id, x, y }]);
      setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 520);

      onClick?.(e);
    },
    [isDisabled, onClick]
  );

  const primaryGradient =
    gradient === 'white'
      ? 'bg-white text-slate-950 border border-white/90 shadow-[0_12px_32px_-8px_rgba(255,255,255,0.55),inset_0_2px_0_rgba(255,255,255,1)]'
      : gradient === 'indigo-cyan'
      ? 'bg-gradient-to-r from-indigo-500 via-blue-500 to-cyan-500 text-white border border-cyan-100/60 shadow-[0_14px_34px_-10px_rgba(99,102,241,0.68),inset_0_1px_0_rgba(255,255,255,0.75)]'
      : gradient === 'sun-orange'
      ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 text-slate-950 border border-white/55 shadow-[0_14px_34px_-10px_rgba(249,115,22,0.62),inset_0_1px_0_rgba(255,255,255,0.85)]'
      : 'bg-gradient-to-r from-pink-500 via-fuchsia-500 to-violet-600 text-white border border-white/50 shadow-[0_14px_36px_-10px_rgba(217,70,239,0.65),inset_0_1px_0_rgba(255,255,255,0.72)]';

  let variantClasses = '';
  if (variant === 'primary') {
    const heightClass = size === 'sm' ? 'min-h-[44px] py-1.5 px-4 text-sm' : size === 'lg' ? 'min-h-[56px] py-2 px-6 text-base' : 'min-h-[52px] py-2 px-5 text-[15px]';
    variantClasses = `${heightClass} rounded-full font-bold tracking-tight ${primaryGradient}`;
  } else if (variant === 'secondary') {
    const heightClass = size === 'sm' ? 'min-h-[44px] py-1.5 px-4 text-xs' : 'min-h-[48px] py-2 px-5 text-sm';
    variantClasses = `${heightClass} rounded-full font-semibold liquid-glass liquid-rim text-slate-900 dark:text-white hover:bg-white/25 dark:hover:bg-white/15`;
  } else if (variant === 'icon') {
    variantClasses =
      'w-11 h-11 min-w-[44px] min-h-[44px] rounded-full liquid-glass liquid-rim text-slate-900 dark:text-white flex items-center justify-center hover:bg-white/30 dark:hover:bg-white/16';
  } else if (variant === 'chip') {
    variantClasses = selected
      ? 'min-h-[44px] py-1.5 px-4 rounded-full text-xs font-bold text-white bg-gradient-to-r from-pink-500 via-fuchsia-500 to-violet-600 border border-white/60 shadow-[0_10px_24px_-8px_rgba(217,70,239,0.6)] -rotate-[1.5deg]'
      : 'min-h-[44px] py-1.5 px-4 rounded-full text-xs font-semibold liquid-glass liquid-rim text-slate-800 dark:text-white/90 hover:bg-white/25 dark:hover:bg-white/14';
  } else if (variant === 'success') {
    const heightClass = size === 'sm' ? 'min-h-[44px] py-1.5 px-4 text-xs' : 'min-h-[50px] py-2 px-5 text-sm';
    variantClasses = `${heightClass} rounded-full font-extrabold text-slate-950 bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-400 border border-emerald-100/80 shadow-[0_12px_30px_-8px_rgba(16,185,129,0.65),inset_0_1px_0_rgba(255,255,255,0.88)]`;
  } else if (variant === 'danger') {
    const heightClass = size === 'sm' ? 'min-h-[44px] py-1.5 px-4 text-xs' : 'min-h-[52px] py-2 px-5 text-sm';
    variantClasses = `${heightClass} rounded-full font-bold text-white bg-gradient-to-r from-red-500 via-rose-600 to-red-700 border border-red-200/60 shadow-[0_12px_32px_-8px_rgba(239,68,68,0.65),inset_0_1px_0_rgba(255,255,255,0.6)]`;
  } else if (variant === 'fab') {
    variantClasses =
      'w-14 h-14 min-w-[56px] min-h-[56px] rounded-full liquid-glass-strong liquid-rim text-slate-900 dark:text-white shadow-[0_18px_40px_-10px_rgba(0,0,0,0.45)] fab-float flex items-center justify-center';
  }

  const isCircular = variant === 'icon' || variant === 'fab';

  const disabledClasses = isDisabled
    ? 'opacity-55 cursor-not-allowed grayscale-[20%]'
    : 'cursor-pointer';

  const isReduced =
    typeof window !== 'undefined' &&
    (document.documentElement.classList.contains('reduce-effects') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches));

  return (
    <div className={`relative inline-flex flex-col items-center max-w-full ${fullWidth ? 'w-full' : ''}`}>
      {/* Optional pulsing halo on danger variant */}
      {variant === 'danger' && !isDisabled && !isReduced && (
        <span
          aria-hidden="true"
          className="danger-pulse absolute inset-0 rounded-full bg-red-500/45 blur-md -z-10 pointer-events-none"
        />
      )}

      <motion.button
        type={type}
        disabled={isDisabled}
        onClick={handleClick}
        whileHover={!isDisabled && !isReduced ? { y: -1 } : undefined}
        whileTap={!isDisabled ? { scale: isReduced ? 0.98 : 0.94 } : undefined}
        animate={
          asyncState === 'error' && !isReduced
            ? { x: [0, -7, 7, -5, 5, 0] }
            : asyncState === 'loading'
            ? { scale: 0.96 }
            : asyncState === 'success' && !isReduced
            ? { scale: [1, 1.05, 1] }
            : { x: 0, scale: 1 }
        }
        transition={isReduced ? { duration: 0.12 } : { type: 'spring', stiffness: 460, damping: 22 }}
        className={`relative overflow-hidden inline-flex items-center justify-center gap-2 ${
          isCircular ? 'whitespace-nowrap shrink-0' : 'whitespace-normal text-center leading-snug max-w-full'
        } select-none glass-focus transition-colors ${variantClasses} ${disabledClasses} ${
          fullWidth ? 'w-full' : ''
        } ${className}`}
        {...rest}
      >
        {/* Top glossy gel highlight */}
        {(variant === 'primary' || variant === 'danger' || variant === 'success' || (variant === 'chip' && selected)) && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 top-[2px] h-[42%] rounded-full bg-gradient-to-b from-white/50 to-transparent"
          />
        )}

        {/* Click ripples */}
        {ripples.map((r) => (
          <motion.span
            key={r.id}
            aria-hidden="true"
            initial={{ scale: 0, opacity: 0.55 }}
            animate={{ scale: 3.4, opacity: 0 }}
            transition={{ duration: 0.52, ease: 'easeOut' }}
            className="pointer-events-none absolute w-16 h-16 -ml-8 -mt-8 rounded-full bg-white/45"
            style={{ left: r.x, top: r.y }}
          />
        ))}

        {/* Content / Async morph states */}
        <span
          className={`relative z-10 inline-flex items-center justify-center gap-2 ${
            isCircular ? '' : 'flex-wrap min-w-0 max-w-full'
          }`}
        >
          {asyncState === 'loading' && (
            <>
              <SpinnerGap size={18} weight="bold" className="animate-spin" />
              <span>Working…</span>
            </>
          )}
          {asyncState === 'success' && (
            <>
              <Check size={18} weight="bold" className="text-emerald-200 dark:text-emerald-300" />
              <span>{successLabel || 'Done!'}</span>
            </>
          )}
          {asyncState === 'error' && (
            <>
              <WarningCircle size={18} weight="bold" />
              <span>{errorLabel || 'Try again'}</span>
            </>
          )}
          {asyncState === 'idle' && (
            <>
              {disabled && disabledReason && <LockSimple size={15} weight="duotone" />}
              {children}
            </>
          )}
        </span>
      </motion.button>

      {/* Tiny tilted sticker badge */}
      {sticker && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 -right-1.5 z-20 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-300 text-slate-950 shadow-md rotate-[8deg]"
        >
          {sticker}
        </span>
      )}

      {/* Disabled short reason */}
      {disabled && disabledReason && (
        <span className="mt-1 text-[11px] font-medium text-slate-700 dark:text-white/70">
          {disabledReason}
        </span>
      )}
    </div>
  );
};
