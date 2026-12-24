import type { NotificationPrefs, SoundPrefs, SoundTuneId } from '../types';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  bookings: true,
  payments: true,
  partner: true,
  chat: true,
  reminders: true,
  nearbyPartners: true,
  locationBased: true,
  nearbyRadiusKm: 25,
  funUpdates: true,
  maxDailySmart: 3,
  quietHoursEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:00',
};

export const DEFAULT_SOUND_PREFS: SoundPrefs = {
  enabled: true,
  volume: 0.7,
  tune: 'pop-pop-ding',
  vibrate: true,
};

export const ALLOWED_SOUND_TUNES: readonly SoundTuneId[] = ['pop-pop-ding', 'sparkle', 'soft-bell'] as const;

export const SOUND_TUNES: Array<{ id: SoundTuneId; label: string; desc: string; file: string }> = [
  { id: 'pop-pop-ding', label: 'Pop-Pop-Ding', desc: 'Bouncy double pop + bright ding', file: '/sounds/pop-pop-ding.wav' },
  { id: 'sparkle', label: 'Sparkle', desc: 'Soft ascending shimmer chime', file: '/sounds/sparkle.wav' },
  { id: 'soft-bell', label: 'Soft Bell', desc: 'Gentle two-tone bell chime', file: '/sounds/soft-bell.wav' },
];

export function normalizeSoundPrefs(raw?: Partial<SoundPrefs> | null): SoundPrefs {
  const src = raw || {};
  const tuneCandidate = String(src.tune || DEFAULT_SOUND_PREFS.tune) as SoundTuneId;
  const tune: SoundTuneId = ALLOWED_SOUND_TUNES.includes(tuneCandidate)
    ? tuneCandidate
    : DEFAULT_SOUND_PREFS.tune;
  const rawVol = Number(src.volume);
  const volume = Number.isFinite(rawVol)
    ? Math.round(Math.max(0.1, Math.min(1, rawVol)) * 100) / 100
    : DEFAULT_SOUND_PREFS.volume;
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SOUND_PREFS.enabled,
    volume,
    tune,
    vibrate: typeof src.vibrate === 'boolean' ? src.vibrate : DEFAULT_SOUND_PREFS.vibrate,
  };
}

let audioCtx: AudioContext | null = null;
let audioUnlocked = false;
const audioListeners = new Set<(unlocked: boolean) => void>();
let sosStopTimer: ReturnType<typeof setTimeout> | null = null;
let sosLoopTimer: ReturnType<typeof setInterval> | null = null;
let sosLoopActive = false;
let sosLoopEscalated = false;
let activeSosNodes: Array<{ stop: () => void }> = [];

function notifyAudioUnlock(val: boolean): void {
  audioListeners.forEach((fn) => {
    try {
      fn(val);
    } catch {
      // ignore
    }
  });
}

export function subscribeAudioUnlock(listener: (unlocked: boolean) => void): () => void {
  audioListeners.add(listener);
  return () => {
    audioListeners.delete(listener);
  };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function isAudioUnlocked(): boolean {
  if (!audioCtx) return audioUnlocked;
  return audioUnlocked || audioCtx.state === 'running';
}

export async function unlockAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    // Play a tiny silent tick to fully unlock on iOS Safari
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.01);
    audioUnlocked = true;
    notifyAudioUnlock(true);
    return true;
  } catch {
    return false;
  }
}

export function isInQuietHours(prefs: Pick<NotificationPrefs, 'quietHoursEnabled' | 'quietStart' | 'quietEnd'>, now = new Date()): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const toMins = (hhmm: string) => {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const current = now.getHours() * 60 + now.getMinutes();
  const start = toMins(prefs.quietStart || '22:00');
  const end = toMins(prefs.quietEnd || '07:00');
  if (start === end) return false;
  if (start < end) {
    return current >= start && current < end;
  }
  // Overnight range e.g. 22:00 -> 07:00
  return current >= start || current < end;
}

function playSynthTune(tune: SoundTuneId, volume: number): boolean {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return false;
  const now = ctx.currentTime;
  const vol = Math.max(0.05, Math.min(1, volume));

  if (tune === 'pop-pop-ding') {
    const makePop = (offset: number, f0: number, f1: number, amp: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, now + offset);
      osc.frequency.exponentialRampToValueAtTime(f1, now + offset + 0.065);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(amp * vol, now + offset + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.09);
    };
    makePop(0.0, 340, 680, 0.32);
    makePop(0.1, 460, 920, 0.36);

    const ding = ctx.createOscillator();
    const dingH = ctx.createOscillator();
    const dg = ctx.createGain();
    ding.type = 'sine';
    dingH.type = 'triangle';
    ding.frequency.setValueAtTime(1318.5, now + 0.2);
    dingH.frequency.setValueAtTime(2637, now + 0.2);
    dg.gain.setValueAtTime(0.001, now + 0.2);
    dg.gain.linearRampToValueAtTime(0.38 * vol, now + 0.21);
    dg.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    ding.connect(dg);
    dingH.connect(dg);
    dg.connect(ctx.destination);
    ding.start(now + 0.2);
    dingH.start(now + 0.2);
    ding.stop(now + 0.58);
    dingH.stop(now + 0.58);
    return true;
  }

  if (tune === 'sparkle') {
    const notes = [1046.5, 1318.5, 1568.0, 2093.0];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime((0.26 - idx * 0.025) * vol, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
    return true;
  }

  // soft-bell
  const chime = (offset: number, freq: number, amp: number) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + offset);
    g.gain.setValueAtTime(0.001, now + offset);
    g.gain.linearRampToValueAtTime(amp * vol, now + offset + 0.016);
    g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.45);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + 0.47);
  };
  chime(0.0, 880, 0.28);
  chime(0.13, 1318.5, 0.34);
  return true;
}

export function previewTune(tune: SoundTuneId, volume = 0.7): void {
  const safe = normalizeSoundPrefs({ tune, volume });
  void unlockAudio().then(() => {
    const ok = playSynthTune(safe.tune, safe.volume);
    if (!ok) {
      const found = SOUND_TUNES.find((t) => t.id === safe.tune);
      if (found && typeof Audio !== 'undefined') {
        const el = new Audio(found.file);
        el.volume = safe.volume;
        void el.play().catch(() => {});
      }
    }
  });
}

function stopActiveSosBurstNodes(): void {
  if (sosStopTimer) {
    clearTimeout(sosStopTimer);
    sosStopTimer = null;
  }
  activeSosNodes.forEach((n) => {
    try {
      n.stop();
    } catch {
      // ignore
    }
  });
  activeSosNodes = [];
}

export function stopSosSiren(): void {
  const wasActive = sosLoopActive || activeSosNodes.length > 0 || sosStopTimer !== null;
  sosLoopActive = false;
  sosLoopEscalated = false;
  if (sosLoopTimer) {
    clearInterval(sosLoopTimer);
    sosLoopTimer = null;
  }
  stopActiveSosBurstNodes();
  if (!wasActive) return;
  try {
    const ua = (navigator as unknown as { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      (!ua || ua.hasBeenActive)
    ) {
      navigator.vibrate(0);
    }
  } catch {
    // ignore
  }
}

export function isSosSirenLooping(): boolean {
  return sosLoopActive;
}

function playSosBurst(durationMs = 2600, escalated = false): void {
  stopActiveSosBurstNodes();
  try {
    const ua = (navigator as unknown as { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      (!ua || ua.hasBeenActive)
    ) {
      navigator.vibrate(
        escalated
          ? [380, 90, 380, 90, 480, 90, 380]
          : [220, 100, 220, 100, 320, 100, 220]
      );
    }
  } catch {
    // ignore
  }
  const ctx = getAudioContext();
  if (!ctx) return;
  const start = () => {
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const master = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(escalated ? 960 : 880, now);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(escalated ? 4.6 : 2.6, now);
      lfoGain.gain.setValueAtTime(escalated ? 320 : 260, now);

      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      const peakGain = escalated ? 0.58 : 0.45;
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(peakGain, now + 0.04);
      master.gain.setValueAtTime(peakGain, now + Math.max(0.2, durationMs / 1000 - 0.12));
      master.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);

      osc.connect(master);
      master.connect(ctx.destination);

      osc.start(now);
      lfo.start(now);
      osc.stop(now + durationMs / 1000);
      lfo.stop(now + durationMs / 1000);

      activeSosNodes = [osc, lfo];
      sosStopTimer = setTimeout(() => {
        activeSosNodes = [];
        sosStopTimer = null;
      }, durationMs);
      audioUnlocked = true;
      notifyAudioUnlock(true);
    } catch {
      // ignore
    }
  };
  if (ctx.state === 'suspended') {
    void ctx.resume().then(start).catch(() => {});
  } else {
    start();
  }
}

/**
 * Separate loud SOS siren — ALWAYS ignores quiet hours, mute switch, and user volume.
 */
export function playSosSiren(durationMs = 2800, escalated = false): void {
  playSosBurst(durationMs, escalated);
}

/**
 * Continuous looping SOS siren + strong vibration for unacknowledged alerts on Admin.
 * Increases repeat rate and siren cadence when escalated === true (>= 60s unacknowledged).
 */
export function startSosSirenLoop(options?: { escalated?: boolean; forceRestart?: boolean }): void {
  const escalated = Boolean(options?.escalated);
  if (sosLoopActive && sosLoopEscalated === escalated && !options?.forceRestart) {
    return;
  }
  if (sosLoopTimer) {
    clearInterval(sosLoopTimer);
    sosLoopTimer = null;
  }
  sosLoopActive = true;
  sosLoopEscalated = escalated;

  const burstMs = escalated ? 1650 : 2500;
  const repeatEveryMs = escalated ? 1850 : 2900;

  playSosBurst(burstMs, escalated);
  sosLoopTimer = setInterval(() => {
    if (!sosLoopActive) return;
    playSosBurst(burstMs, sosLoopEscalated);
  }, repeatEveryMs);
}

export function playNotificationSound(
  soundPrefs?: SoundPrefs,
  notifPrefs?: NotificationPrefs,
  isSos = false
): void {
  if (isSos) {
    playSosSiren();
    return;
  }
  const s = normalizeSoundPrefs(soundPrefs);
  const n = { ...DEFAULT_NOTIFICATION_PREFS, ...(notifPrefs || {}) };

  if (isInQuietHours(n)) return;

  if (s.vibrate) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([25, 45, 25]);
      }
    } catch {
      // ignore (e.g. iOS Safari does not implement Vibration API)
    }
  }

  if (!s.enabled || s.volume <= 0) return;

  const played = playSynthTune(s.tune, s.volume);
  if (!played && typeof Audio !== 'undefined') {
    const found = SOUND_TUNES.find((t) => t.id === s.tune) || SOUND_TUNES[0];
    const audio = new Audio(found.file);
    audio.volume = s.volume;
    void audio.play().catch(() => {});
  }
}
