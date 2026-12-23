import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkle,
  ShieldCheck,
  Lightning,
  GoogleLogo,
  ArrowRight,
  EnvelopeSimple,
  WarningCircle,
  SignOut,
  ArrowsClockwise,
} from '@phosphor-icons/react';
import {
  AGENCY_LINE,
  BRAND_NAME,
  ENABLE_PHONE_LOGIN,
  LOGO_URL,
  TAGLINE,
} from '../../constants/config';
import { GlassPanel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { ThemeToggle } from '../glass/SpecialButtons';
import { sanitizeErrorMessage } from '../../utils/logic';

export const SplashScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  useEffect(() => {
    const t = setTimeout(onDone, 1900);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.04 }}
      transition={{ duration: 0.45 }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between p-8 text-center"
    >
      <div />
      <div className="flex flex-col items-center gap-5">
        <motion.div
          initial={{ scale: 0.65, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 280, damping: 20 }}
          className="w-28 h-28 rounded-[30px] bg-white p-2 shadow-[0_20px_50px_-10px_rgba(236,72,153,0.55)] ring-1 ring-white/80 flex items-center justify-center overflow-hidden"
        >
          <img
            src={LOGO_URL}
            alt={`${BRAND_NAME} logo`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain rounded-[22px]"
          />
        </motion.div>
        <motion.div
          initial={{ y: 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.25 }}
          className="flex flex-col items-center gap-1.5"
        >
          <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {BRAND_NAME}
          </h1>
          <p className="text-sm font-semibold text-pink-600 dark:text-pink-300">{TAGLINE}</p>
        </motion.div>
      </div>
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.78 }}
        transition={{ delay: 0.4 }}
        className="text-xs font-semibold tracking-wide text-slate-700 dark:text-white/70"
      >
        {AGENCY_LINE}
      </motion.p>
    </motion.div>
  );
};

const SLIDES = [
  {
    icon: <Sparkle size={40} weight="duotone" className="text-pink-500 dark:text-pink-300" />,
    title: 'Find your vibe',
    body: 'Coffee chats, city walks, movies, event plus-ones, language practice, and travel buddies across Tamil Nadu.',
    note: '18+ only · Strictly platonic companionship',
  },
  {
    icon: <ShieldCheck size={40} weight="duotone" className="text-emerald-500 dark:text-emerald-300" />,
    title: 'Safe by design',
    body: 'Verified IDs, live liveness video checks, public places only, opt-in trip tracking, and a hold-to-send SOS button.',
    note: 'No dating, romantic, or sexual services allowed',
  },
  {
    icon: <Lightning size={40} weight="duotone" className="text-amber-500 dark:text-amber-300" />,
    title: 'Book in seconds',
    body: 'Transparent hourly rates in 30-minute steps, simple UPI payments verified by Admin, and instant chat after approval.',
    note: 'Zero hidden fees · 100% transparent splits',
  },
];

export const OnboardingCarousel: React.FC<{ onFinish: () => void }> = ({ onFinish }) => {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index];

  return (
    <div className="relative z-10 min-h-screen flex flex-col items-center justify-between p-6 max-w-lg mx-auto">
      <div className="w-full flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-[12px] bg-white p-1 shadow-[0_6px_18px_-4px_rgba(236,72,153,0.45)] overflow-hidden shrink-0">
            <img src={LOGO_URL} alt={`${BRAND_NAME} logo`} className="w-full h-full object-contain" />
          </div>
          <span className="font-extrabold text-lg text-slate-900 dark:text-white">{BRAND_NAME}</span>
        </div>
        <GlassButton variant="secondary" size="sm" onClick={onFinish}>
          Skip
        </GlassButton>
      </div>

      <div className="w-full my-auto py-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={index}
            initial={{ opacity: 0, x: 36, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -36, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          >
            <GlassPanel strong glint className="p-8 flex flex-col items-center text-center gap-5">
              <div className="w-20 h-20 rounded-[28px] liquid-glass flex items-center justify-center">
                {slide.icon}
              </div>
              <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {slide.title}
              </h2>
              <p className="text-sm leading-relaxed text-slate-700 dark:text-white/80">{slide.body}</p>
              <p className="text-xs font-bold text-pink-600 dark:text-pink-300">{slide.note}</p>
            </GlassPanel>
          </motion.div>
        </AnimatePresence>

        <div className="flex items-center justify-center gap-2 mt-6">
          {SLIDES.map((s, i) => (
            <button
              key={s.title}
              type="button"
              aria-label={`Slide ${i + 1}: ${s.title}`}
              onClick={() => setIndex(i)}
              className={`h-2.5 rounded-full transition-all cursor-pointer ${
                index === i ? 'w-8 bg-pink-500' : 'w-2.5 bg-slate-400/50 dark:bg-white/30'
              }`}
            />
          ))}
        </div>
      </div>

      <div className="w-full flex flex-col gap-3 pb-4">
        <GlassButton
          fullWidth
          onClick={() => {
            if (index < SLIDES.length - 1) setIndex((i) => i + 1);
            else onFinish();
          }}
        >
          <span>{index < SLIDES.length - 1 ? 'Next' : 'Let’s go'}</span>
          <ArrowRight size={18} weight="bold" />
        </GlassButton>
        <p className="text-center text-[11px] font-medium text-slate-600 dark:text-white/60">
          {AGENCY_LINE}
        </p>
      </div>
    </div>
  );
};

export const LoginScreen: React.FC<{
  onGoogleLogin: () => Promise<void>;
  onSendEmailLink: (email: string) => Promise<void>;
  dark: boolean;
  onToggleTheme: () => void;
  authReason?: string;
}> = ({ onGoogleLogin, onSendEmailLink, dark, onToggleTheme, authReason }) => {
  const [asyncState, setAsyncState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [showEmailLink, setShowEmailLink] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [linkState, setLinkState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleLogin = async () => {
    if (cooldown > 0) return;
    setAsyncState('loading');
    setErrorMsg('');
    try {
      await onGoogleLogin();
      setAsyncState('success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const raw = String((err as Error)?.message || '');
      if (code === 'auth/too-many-requests' || raw.includes('429')) {
        setCooldown(45);
        setErrorMsg('Rate limit hit. Wait for the countdown and continue with Google sign-in.');
      } else {
        setErrorMsg(sanitizeErrorMessage(err));
      }
      setAsyncState('error');
      setTimeout(() => setAsyncState('idle'), 2200);
    }
  };

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = emailInput.trim();
    if (!clean || !clean.includes('@')) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (cooldown > 0) return;
    setLinkState('loading');
    setErrorMsg('');
    try {
      await onSendEmailLink(clean);
      setLinkSent(true);
      setLinkState('success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const raw = String((err as Error)?.message || '');
      if (code === 'auth/too-many-requests' || raw.includes('429')) {
        setCooldown(45);
        setErrorMsg('Too many email requests. Use Google sign-in or wait for the countdown.');
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg('Enable Email link (passwordless) in Firebase Console → Authentication.');
      } else {
        setErrorMsg(sanitizeErrorMessage(err));
      }
      setLinkState('error');
      setTimeout(() => setLinkState('idle'), 2200);
    }
  };

  return (
    <div className="relative z-10 min-h-screen flex flex-col items-center justify-between p-6 max-w-md mx-auto">
      <div className="w-full flex items-center justify-between">
        <span className="text-xs font-bold tracking-wide text-slate-700 dark:text-white/75">
          Tamil Nadu only
        </span>
        <ThemeToggle dark={dark} onToggle={onToggleTheme} />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 24 }}
        className="w-full"
      >
        <GlassPanel strong glint className="p-8 flex flex-col items-center text-center gap-5">
          <div className="w-24 h-24 rounded-[26px] bg-white p-2 shadow-[0_16px_40px_-8px_rgba(236,72,153,0.48)] ring-1 ring-white/80 flex items-center justify-center overflow-hidden">
            <img
              src={LOGO_URL}
              alt={`${BRAND_NAME} logo`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain rounded-[18px]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {BRAND_NAME}
            </h1>
            <p className="text-sm font-semibold text-pink-600 dark:text-pink-300">{TAGLINE}</p>
          </div>

          <div className="text-xs font-bold text-slate-800 dark:text-white/85 px-3 py-1.5 rounded-full liquid-glass">
            18+ · Strictly platonic
          </div>

          {authReason && (
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{authReason}</p>
          )}

          {errorMsg && (
            <div className="w-full rounded-2xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2 text-left">
              <WarningCircle size={18} weight="duotone" className="shrink-0" />
              <span>
                {errorMsg} {cooldown > 0 ? `(${cooldown}s)` : ''}
              </span>
            </div>
          )}

          <GlassButton
            fullWidth
            gradient="white"
            asyncState={asyncState}
            successLabel="Signed in!"
            disabled={cooldown > 0}
            disabledReason={cooldown > 0 ? `Retry in ${cooldown}s` : undefined}
            onClick={handleLogin}
          >
            <GoogleLogo size={20} weight="bold" />
            <span>Continue with Google</span>
          </GlassButton>

          {/* Passwordless Email Link sign-in */}
          {!showEmailLink ? (
            <GlassButton
              fullWidth
              variant="secondary"
              onClick={() => setShowEmailLink(true)}
            >
              <EnvelopeSimple size={18} weight="duotone" />
              <span>Sign in with email link</span>
            </GlassButton>
          ) : linkSent ? (
            <div className="w-full rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 text-xs text-emerald-800 dark:text-emerald-200 text-left flex flex-col gap-1">
              <p className="font-extrabold">Sign-in link sent!</p>
              <p>Open the link we sent to <strong>{emailInput}</strong> on this device to sign in.</p>
              <button
                type="button"
                onClick={() => { setLinkSent(false); setLinkState('idle'); }}
                className="self-start underline font-bold mt-1 cursor-pointer"
              >
                Use a different email
              </button>
            </div>
          ) : (
            <form onSubmit={handleSendLink} className="w-full flex flex-col gap-2.5">
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
                aria-label="Email address for sign-in link"
                className="h-12 rounded-full liquid-glass px-4 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/45 outline-none glass-focus"
              />
              <div className="flex gap-2">
                <GlassButton variant="secondary" onClick={() => setShowEmailLink(false)}>
                  Cancel
                </GlassButton>
                <GlassButton
                  type="submit"
                  fullWidth
                  asyncState={linkState}
                  successLabel="Link sent!"
                  disabled={cooldown > 0}
                >
                  <EnvelopeSimple size={18} weight="duotone" />
                  <span>Send link</span>
                </GlassButton>
              </div>
            </form>
          )}

          {ENABLE_PHONE_LOGIN && (
            <GlassButton fullWidth variant="secondary" disabled>
              Continue with Phone (Disabled)
            </GlassButton>
          )}

          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-white/65">
            By signing in you confirm you are 18+ and agree to strictly platonic, public-place meets only. No dating, romantic, or sexual services.
          </p>
        </GlassPanel>
      </motion.div>

      <p className="text-[11px] font-semibold text-slate-600 dark:text-white/60 pb-2">
        {AGENCY_LINE}
      </p>
    </div>
  );
};

export const VerifyEmailScreen: React.FC<{
  onResend: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<void>;
}> = ({ onResend, onRefresh, onSignOut }) => {
  const [msg, setMsg] = useState('');
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <GlassPanel strong className="max-w-md w-full p-8 text-center flex flex-col items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/20 flex items-center justify-center text-amber-500">
          <EnvelopeSimple size={34} weight="duotone" />
        </div>
        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          Verify your email
        </h2>
        <p className="text-sm text-slate-600 dark:text-white/75">
          Your email is not verified yet. Open the verification link in your inbox, then tap refresh below.
        </p>
        {msg && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-300">{msg}</p>}
        <div className="w-full flex flex-col gap-2.5">
          <GlassButton
            fullWidth
            onClick={async () => {
              await onRefresh();
            }}
          >
            <ArrowsClockwise size={18} weight="bold" />
            I&apos;ve verified, refresh
          </GlassButton>
          <GlassButton
            fullWidth
            variant="secondary"
            onClick={async () => {
              await onResend();
              setMsg('Verification email sent!');
            }}
          >
            Resend email
          </GlassButton>
          <GlassButton fullWidth variant="secondary" onClick={onSignOut}>
            <SignOut size={16} weight="duotone" />
            Sign out
          </GlassButton>
        </div>
      </GlassPanel>
    </div>
  );
};
