import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle,
  ClockCountdown,
  LockKeyOpen,
  QrCode,
  ShieldCheck,
  Sparkle,
  WarningCircle,
} from '@phosphor-icons/react';
import type { AppSettings, UserProfile } from '../../types';
import { formatINR, isValidUtr, validateMerchantUpiId } from '../../utils/logic';
import { isMissingOrPlaceholder } from '../../constants/env';
import { verifyUtrWithJarvisPayments } from '../../lib/jarvisFirebase';
import { GlassPanel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { LiquidCopy } from '../glass/SpecialButtons';

const DEFAULT_QR_PLACEHOLDER_VPA = 'velopal.pay@okaxis';
const AMOUNT_PRESETS = [299, 499, 999] as const;

type VerifyStatus = 'idle' | 'loading' | 'verified' | 'not_found' | 'error';

export const UpiAutoVerifyPage: React.FC<{
  userProfile: UserProfile;
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, settings, showToast }) => {
  const configuredVpaCheck = validateMerchantUpiId(settings.upiId || '');
  const hasRealConfiguredVpa =
    configuredVpaCheck.ok && !isMissingOrPlaceholder(settings.upiId || '');
  const displayUpiId = hasRealConfiguredVpa
    ? configuredVpaCheck.normalized
    : DEFAULT_QR_PLACEHOLDER_VPA;
  const payeeName = (settings.payeeName || 'VeloPal').trim();

  const [amount, setAmount] = useState<number>(499);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [utr, setUtr] = useState<string>('');
  const [status, setStatus] = useState<VerifyStatus>('idle');
  const [feedbackMsg, setFeedbackMsg] = useState<string>('');
  const [verifiedInfo, setVerifiedInfo] = useState<{
    utr: string;
    docId: string;
    verifiedAt: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const upiUri = `upi://pay?pa=${encodeURIComponent(displayUpiId)}&pn=${encodeURIComponent(
      payeeName
    )}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('VeloPal Instant Verify')}`;

    QRCode.toDataURL(upiUri, {
      width: 260,
      margin: 1,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [displayUpiId, payeeName, amount]);

  const handleVerify = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUtr = utr.trim();
    if (!isValidUtr(cleanUtr)) {
      setStatus('error');
      setFeedbackMsg('Please enter a valid 12-digit UTR (Transaction ID) number.');
      showToast('Enter a valid 12-digit UTR number.', 'error');
      return;
    }

    setStatus('loading');
    setFeedbackMsg('');

    const res = await verifyUtrWithJarvisPayments(cleanUtr);
    if (!res.ok) {
      setStatus('error');
      setFeedbackMsg(res.error);
      showToast(res.error, 'error');
      return;
    }

    if (res.matched) {
      setStatus('verified');
      setVerifiedInfo({
        utr: res.utr,
        docId: res.matchedDocId,
        verifiedAt: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      });
      setFeedbackMsg('Payment Verified! Access Granted');
      showToast('Payment Verified! Access Granted', 'success');
    } else {
      setStatus('not_found');
      setFeedbackMsg(res.message);
      showToast(res.message, 'info');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <GlassPanel strong glint className="p-5 sm:p-6 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <QrCode size={24} weight="duotone" className="text-pink-500 dark:text-pink-300 shrink-0" />
              UPI Payment &amp; Auto-Verification
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-white/75 mt-1 leading-relaxed">
              Scan the UPI QR code with Google Pay, PhonePe, Paytm, or BHIM, then enter your 12-digit UTR number for instant verification.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-600 dark:text-emerald-300">
            <ShieldCheck size={16} weight="duotone" /> Instant UTR Check
          </span>
        </div>
      </GlassPanel>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Card: UPI QR Code & Merchant VPA */}
        <GlassPanel strong className="lg:col-span-5 p-5 sm:p-6 flex flex-col items-center text-center gap-3.5 sm:gap-4">
          <div className="w-full flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-white/70">
              Scan &amp; Pay
            </span>
            <div className="flex items-center gap-1.5">
              {AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset)}
                  className={`min-h-[36px] px-3 rounded-full text-xs font-bold tabular-nums transition cursor-pointer ${
                    amount === preset
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950 shadow-sm'
                      : 'liquid-glass text-slate-700 dark:text-white/80'
                  }`}
                >
                  {formatINR(preset)}
                </button>
              ))}
            </div>
          </div>

          <p className="text-3xl font-extrabold font-dot text-slate-900 dark:text-white tabular-nums">
            {formatINR(amount)}
          </p>

          <div className="p-2.5 sm:p-3 rounded-3xl bg-white shadow-[0_18px_40px_-14px_rgba(15,23,42,0.35)] border border-slate-200/80">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ${displayUpiId}`}
                className="w-40 h-40 sm:w-48 sm:h-48 rounded-2xl block"
              />
            ) : (
              <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-2xl bg-slate-100 flex flex-col items-center justify-center gap-2 text-slate-500">
                <QrCode size={48} weight="duotone" />
                <span className="text-xs font-semibold">QR preview unavailable</span>
              </div>
            )}
          </div>

          <div className="w-full rounded-2xl liquid-glass px-4 py-3 flex items-center justify-between gap-2">
            <div className="text-left min-w-0">
              <p className="text-[11px] font-bold text-slate-500 dark:text-white/60">
                {hasRealConfiguredVpa ? 'Merchant UPI ID' : 'UPI ID (Placeholder)'}
              </p>
              <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {displayUpiId}
              </p>
            </div>
            <LiquidCopy value={displayUpiId} label="Copy ID" />
          </div>

          <ol className="w-full text-left text-xs text-slate-600 dark:text-white/75 space-y-1.5 pt-1">
            <li>1. Open any UPI app and scan the QR code or pay the UPI ID above.</li>
            <li>2. Copy the <strong>12-digit UTR / Transaction ID</strong> from your payment receipt.</li>
            <li>3. Enter the 12 digits on the right and click <strong>Verify Payment</strong>.</li>
          </ol>
        </GlassPanel>

        {/* Right Card: 12-Digit UTR Verification & Unlocked Content */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          {status !== 'verified' ? (
            <GlassPanel strong className="p-6 flex flex-col gap-4">
              <form onSubmit={handleVerify} className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="utr-auto-verify-input"
                    className="text-sm font-extrabold text-slate-900 dark:text-white"
                  >
                    Enter 12-digit UTR (Transaction ID)
                  </label>
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      utr.length === 12
                        ? 'text-emerald-600 dark:text-emerald-300'
                        : 'text-slate-500 dark:text-white/60'
                    }`}
                  >
                    {utr.length}/12 digits
                  </span>
                </div>

                <input
                  id="utr-auto-verify-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={12}
                  value={utr}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
                    setUtr(digits);
                    if (status !== 'idle') {
                      setStatus('idle');
                      setFeedbackMsg('');
                    }
                  }}
                  placeholder="e.g. 412345678901"
                  className="h-14 rounded-2xl liquid-glass px-4 text-lg font-extrabold tracking-widest tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-pink-400/60"
                />

                <GlassButton
                  type="submit"
                  fullWidth
                  size="lg"
                  asyncState={status === 'loading' ? 'loading' : 'idle'}
                >
                  Verify Payment
                </GlassButton>
              </form>

              {status === 'not_found' && (
                <div
                  role="status"
                  className="rounded-2xl bg-amber-500/15 border border-amber-400/50 p-4 flex items-start gap-3 text-amber-800 dark:text-amber-200"
                >
                  <ClockCountdown size={22} weight="duotone" className="shrink-0 mt-0.5" />
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-extrabold">
                      {feedbackMsg || 'Payment not found yet, please wait a few seconds and try again.'}
                    </p>
                    <p className="text-xs opacity-85">
                      SMS confirmations can take 5–15 seconds to arrive after your UPI transfer completes.
                    </p>
                  </div>
                </div>
              )}

              {status === 'error' && (
                <div
                  role="alert"
                  className="rounded-2xl bg-rose-500/15 border border-rose-400/50 p-4 flex items-start gap-3 text-rose-800 dark:text-rose-200"
                >
                  <WarningCircle size={22} weight="duotone" className="shrink-0 mt-0.5" />
                  <p className="text-xs sm:text-sm font-bold">{feedbackMsg}</p>
                </div>
              )}
            </GlassPanel>
          ) : (
            <GlassPanel
              strong
              className="p-6 border-2 border-emerald-400/60 bg-emerald-500/12 flex flex-col gap-5"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-lg">
                  <CheckCircle size={28} weight="fill" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
                    Payment Verified! Access Granted
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-white/85 mt-1">
                    Transaction UTR <span className="font-mono font-bold tabular-nums">{verifiedInfo?.utr}</span> matched an incoming payment SMS{verifiedInfo?.verifiedAt ? ` at ${verifiedInfo.verifiedAt}` : ''}.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl liquid-glass p-5 flex flex-col gap-3">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-300 text-sm font-extrabold">
                  <LockKeyOpen size={20} weight="duotone" />
                  Unlocked Member Content
                </div>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-white/80 leading-relaxed">
                  Welcome, <strong>{userProfile.displayName}</strong>. Your verified UPI payment has unlocked instant priority access for VeloPal outings.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="rounded-2xl bg-white/35 dark:bg-white/8 p-3.5">
                    <p className="text-[11px] font-bold text-slate-500 dark:text-white/60">Verified Pass ID</p>
                    <p className="text-sm font-extrabold font-mono text-slate-900 dark:text-white mt-0.5">
                      VP-{verifiedInfo?.utr.slice(-6)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/35 dark:bg-white/8 p-3.5">
                    <p className="text-[11px] font-bold text-slate-500 dark:text-white/60">Status</p>
                    <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-300 mt-0.5 flex items-center gap-1">
                      <Sparkle size={14} weight="fill" /> Active &amp; Unlocked
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <GlassButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setStatus('idle');
                    setUtr('');
                    setVerifiedInfo(null);
                    setFeedbackMsg('');
                  }}
                >
                  Verify another UTR
                </GlassButton>
              </div>
            </GlassPanel>
          )}
        </div>
      </div>
    </div>
  );
};
