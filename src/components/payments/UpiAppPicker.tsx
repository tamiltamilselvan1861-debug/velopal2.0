import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArrowSquareOut,
  DeviceMobile,
  Info,
  WarningCircle,
  CheckCircle,
  XCircle,
} from '@phosphor-icons/react';
import {
  UPI_APPS,
  buildUpiAppLaunchUrl,
  clearPendingUpiSession,
  detectUpiEnvironment,
  observeUpiAppLaunch,
  type UpiAppId,
  type UpiLaunchOutcome,
} from '../../lib/upi';
import { formatINR } from '../../utils/logic';

interface UpiAppPickerProps {
  upiLink: string;
  bookingId: string;
  amount: number;
  disabled?: boolean;
  disabledReason?: string;
  outcome: UpiLaunchOutcome;
  selectedAppLabel: string;
  onOutcomeChange: (outcome: UpiLaunchOutcome, appLabel?: string) => void;
  onFocusProof: () => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

/**
 * Compact multi-app UPI launcher using native anchor clicks so Android Intents
 * (Google Pay, PhonePe, Paytm, BHIM, system chooser) and iOS schemes trigger reliably
 * inside real user gestures. Never displays fake payment success.
 */
export const UpiAppPicker: React.FC<UpiAppPickerProps> = ({
  upiLink,
  bookingId,
  amount,
  disabled = false,
  disabledReason,
  outcome,
  selectedAppLabel,
  onOutcomeChange,
  onFocusProof,
  showToast,
}) => {
  const env = useMemo(() => detectUpiEnvironment(), []);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const handleSelectApp = (
    e: React.MouseEvent<HTMLAnchorElement>,
    appId: UpiAppId,
    appLabel: string
  ) => {
    if (disabled || !upiLink) {
      e.preventDefault();
      if (disabledReason) showToast(disabledReason, 'error');
      return;
    }

    cleanupRef.current?.();
    cleanupRef.current = null;

    if (!env.supportsAppLaunch) {
      e.preventDefault();
      onOutcomeChange('unsupported_device', appLabel);
      showToast('Scan the QR code with your phone UPI app or open VeloPal on Android/iOS.', 'info');
      return;
    }

    if (env.inIframe) {
      // Allow browser to attempt launch, while warning honestly about iframe restrictions
      onOutcomeChange('iframe_hint', appLabel);
    } else {
      onOutcomeChange('launching', appLabel);
    }

    cleanupRef.current = observeUpiAppLaunch({
      bookingId,
      amount,
      appId,
      onOutcome: (nextOutcome) => {
        onOutcomeChange(nextOutcome, appLabel);
        if (nextOutcome === 'returned') {
          showToast('Returned to VeloPal. Submit your UTR or screenshot so Admin can verify.', 'info');
        } else if (nextOutcome === 'not_installed') {
          showToast(
            `${appLabel} did not open. Try another UPI app, scan the QR, or copy the UPI ID.`,
            'info'
          );
        }
      },
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-slate-700 dark:text-white/80">
          Or choose a UPI app directly
        </p>
        <span className="text-[10px] font-semibold text-slate-500 dark:text-white/55 inline-flex items-center gap-1">
          <DeviceMobile size={12} weight="duotone" />
          {env.platform === 'android'
            ? 'Android UPI'
            : env.platform === 'ios'
            ? 'iOS UPI'
            : 'QR recommended'}
        </span>
      </div>

      {disabled && disabledReason && (
        <div className="rounded-2xl bg-rose-500/14 border border-rose-400/45 px-3 py-2.5 text-[11px] font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <WarningCircle size={15} weight="duotone" className="shrink-0 mt-0.5" />
          <span>{disabledReason}</span>
        </div>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
        {UPI_APPS.map((app) => {
          const href = upiLink ? buildUpiAppLaunchUrl(upiLink, app.id, env.platform) : '#';
          const isDisabled = disabled || !upiLink || href === '#';
          return (
            <a
              key={app.id}
              href={isDisabled ? undefined : href}
              aria-disabled={isDisabled}
              onClick={(e) => handleSelectApp(e, app.id, app.label)}
              className={`h-11 px-2 rounded-2xl border flex items-center justify-center gap-1 text-[11px] font-extrabold transition select-none ${
                isDisabled
                  ? 'opacity-45 pointer-events-none bg-white/10 border-white/15 text-slate-500 dark:text-white/40'
                  : 'liquid-glass border-white/40 dark:border-white/15 text-slate-900 dark:text-white hover:bg-white/35 dark:hover:bg-white/15 active:scale-95'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full bg-gradient-to-br ${app.accentClass} shrink-0`}
              />
              <span className="truncate">{app.shortLabel}</span>
            </a>
          );
        })}
      </div>

      {/* Honest launch / return / failure / cancellation feedback (NEVER fakes payment success) */}
      {outcome === 'launching' && (
        <div className="rounded-2xl bg-sky-500/12 border border-sky-400/40 px-3 py-2.5 text-[11px] font-semibold text-sky-900 dark:text-sky-200 flex items-start gap-2">
          <ArrowSquareOut size={15} weight="duotone" className="shrink-0 mt-0.5" />
          <span>
            Opening <strong>{selectedAppLabel || 'UPI app'}</strong> for {formatINR(amount)}. Complete payment there, then return here to submit your UTR.
          </span>
        </div>
      )}

      {outcome === 'returned' && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/50 px-3 py-3 text-[11px] text-amber-900 dark:text-amber-100 flex flex-col gap-2">
          <div className="flex items-start gap-2 font-bold">
            <Info size={16} weight="duotone" className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
            <span>
              Welcome back from {selectedAppLabel || 'your UPI app'}. Status is still{' '}
              <strong>pending verification</strong> — never confirmed until verified.
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onFocusProof()}
              className="px-2.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-800 dark:text-emerald-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle size={13} weight="duotone" />
              I paid — submit UTR
            </button>
            <button
              type="button"
              onClick={() => {
                clearPendingUpiSession();
                onOutcomeChange('failed', selectedAppLabel);
              }}
              className="px-2.5 py-1.5 rounded-full bg-rose-500/15 border border-rose-400/40 text-rose-700 dark:text-rose-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <XCircle size={13} weight="duotone" />
              Payment failed
            </button>
            <button
              type="button"
              onClick={() => {
                clearPendingUpiSession();
                onOutcomeChange('cancelled', selectedAppLabel);
              }}
              className="px-2.5 py-1.5 rounded-full bg-slate-500/15 border border-slate-400/40 text-slate-700 dark:text-white/80 font-bold text-[11px] cursor-pointer"
            >
              Cancelled
            </button>
          </div>
        </div>
      )}

      {outcome === 'not_installed' && (
        <div className="rounded-2xl bg-rose-500/14 border border-rose-400/45 px-3 py-2.5 text-[11px] font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <WarningCircle size={16} weight="duotone" className="shrink-0 mt-0.5" />
          <span>
            <strong>{selectedAppLabel || 'The UPI app'}</strong> did not open — it may not be installed or this browser blocked the app link. Tap <strong>All apps</strong>, try another app, scan the QR code, or copy the UPI ID above.
          </span>
        </div>
      )}

      {outcome === 'unsupported_device' && (
        <div className="rounded-2xl bg-indigo-500/12 border border-indigo-400/40 px-3 py-2.5 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
          <DeviceMobile size={16} weight="duotone" className="shrink-0 mt-0.5" />
          <span>
            Desktop browsers cannot open UPI apps directly. Scan the QR code above with Google Pay, PhonePe, Paytm, or open VeloPal on your Android/iOS phone, then submit your 12-digit UTR below.
          </span>
        </div>
      )}

      {outcome === 'iframe_hint' && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/45 px-3 py-2.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <WarningCircle size={16} weight="duotone" className="shrink-0 mt-0.5" />
          <span>
            Opening <strong>{selectedAppLabel || 'UPI app'}</strong>. Embedded preview windows often block app launches — if nothing opened, open VeloPal directly in your phone browser or scan the QR code.
          </span>
        </div>
      )}

      {outcome === 'failed' && (
        <div className="rounded-2xl bg-rose-500/14 border border-rose-400/45 px-3 py-2.5 text-[11px] font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <XCircle size={16} weight="duotone" className="shrink-0 mt-0.5" />
          <span>
            Payment was not completed. Your booking stays <strong>awaiting payment</strong> — retry with any UPI app above or scan the QR code. (If money was debited, submit your 12-digit UTR below.)
          </span>
        </div>
      )}

      {outcome === 'cancelled' && (
        <div className="rounded-2xl bg-slate-500/12 border border-slate-400/35 px-3 py-2.5 text-[11px] font-semibold text-slate-700 dark:text-white/80 flex items-start gap-2">
          <Info size={16} weight="duotone" className="shrink-0 mt-0.5" />
          <span>
            Payment cancelled. No charge was recorded by VeloPal — you can pay anytime from <strong>My bookings</strong> before your outing.
          </span>
        </div>
      )}
    </div>
  );
};
