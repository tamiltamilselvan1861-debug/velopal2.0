import React from 'react';
import {
  Check,
  Clock,
  CheckCircle,
  NavigationArrow,
  Sparkle,
  FlagCheckered,
  XCircle,
} from '@phosphor-icons/react';
import { BOOKING_TRACKER_STEPS } from '../../constants/config';
import type { Booking } from '../../types';
import { deriveBookingTrackerStage, getTrackerStageIndex } from '../../utils/logic';

const STEP_ICONS = [
  Clock,
  CheckCircle,
  Check,
  NavigationArrow,
  Sparkle,
  FlagCheckered,
] as const;

export const BookingTracker: React.FC<{
  booking: Pick<
    Booking,
    | 'status'
    | 'partnerDecision'
    | 'trackerStage'
    | 'arrivedPartner'
    | 'partnerCheckedInAt'
    | 'qrVerifiedAt'
  >;
}> = ({ booking }) => {
  const isTerminal =
    booking.status === 'cancelled' ||
    booking.status === 'partner_declined' ||
    booking.status === 'payment_failed';

  const currentStage = deriveBookingTrackerStage(booking);
  const activeIdx = getTrackerStageIndex(currentStage);

  if (isTerminal) {
    const label =
      booking.status === 'partner_declined'
        ? 'Partner Declined'
        : booking.status === 'payment_failed'
          ? 'Payment Verification Failed'
          : 'Booking Cancelled';
    return (
      <div className="rounded-2xl bg-rose-500/10 border border-rose-400/35 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-200">
        <XCircle size={16} weight="duotone" className="shrink-0" />
        <span>{label}</span>
      </div>
    );
  }

  return (
    <div
      className="rounded-2xl bg-white/35 dark:bg-white/5 border border-white/35 dark:border-white/12 px-3 py-2.5"
      aria-label={`Booking progress: ${BOOKING_TRACKER_STEPS[activeIdx]?.label || 'Booking Requested'}`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-white/75">
          Live Booking Tracker
        </span>
        <span className="text-[11px] font-extrabold text-pink-600 dark:text-pink-300">
          {BOOKING_TRACKER_STEPS[activeIdx]?.label}
        </span>
      </div>

      <div className="grid grid-cols-6 gap-1 items-start">
        {BOOKING_TRACKER_STEPS.map((step, idx) => {
          const Icon = STEP_ICONS[idx];
          const done = idx < activeIdx || (idx === 5 && activeIdx === 5);
          const current = idx === activeIdx && activeIdx < 5;
          return (
            <div key={step.id} className="flex flex-col items-center text-center gap-1 min-w-0">
              <div className="relative flex items-center justify-center w-full">
                {idx > 0 && (
                  <span
                    className={`absolute right-1/2 top-1/2 -translate-y-1/2 w-full h-0.5 -z-10 ${
                      idx <= activeIdx
                        ? 'bg-gradient-to-r from-emerald-400 to-cyan-400'
                        : 'bg-slate-300/60 dark:bg-white/15'
                    }`}
                  />
                )}
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center border text-[11px] transition-all ${
                    done
                      ? 'bg-emerald-400 border-emerald-200 text-slate-950 shadow-sm'
                      : current
                        ? 'bg-gradient-to-br from-pink-500 to-violet-500 border-white text-white shadow-[0_0_12px_rgba(236,72,153,0.5)]'
                        : 'bg-white/60 dark:bg-slate-900/70 border-white/50 dark:border-white/20 text-slate-500 dark:text-white/50'
                  }`}
                >
                  <Icon size={12} weight={done || current ? 'bold' : 'regular'} />
                </span>
              </div>
              <span
                className={`text-[9px] leading-tight font-bold truncate w-full px-0.5 ${
                  done
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : current
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-white/50'
                }`}
              >
                {step.shortLabel}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
