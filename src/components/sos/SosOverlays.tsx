import React, { useEffect, useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Phone,
  Siren,
  MapPin,
  ShieldCheck,
  CheckCircle,
  Minus,
  SpeakerHigh,
  ArrowSquareOut,
  Warning,
} from '@phosphor-icons/react';
import type { SosAlert } from '../../types';
import { formatRelativeSeconds, getSosEscalationState } from '../../utils/logic';
import { GlassPanel, VerifiedTick } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { HoldToConfirm, LiquidCopy } from '../glass/SpecialButtons';
import { LiveMap } from '../maps/LiveMap';

export const ActiveSosScreen: React.FC<{
  alert: SosAlert;
  onStopSos: () => Promise<void>;
  onEscalated60s?: (elapsedSeconds: number) => void;
}> = ({ alert, onStopSos, onEscalated60s }) => {
  const [stopping, setStopping] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const escalatedNotifiedRef = useRef<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let wakeLock: { release?: () => Promise<void> } | null = null;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    };
    nav.wakeLock?.request('screen').then((wl) => {
      wakeLock = wl;
    }).catch(() => {});
    return () => {
      wakeLock?.release?.().catch(() => {});
    };
  }, []);

  const escalation = getSosEscalationState(alert, nowMs);

  useEffect(() => {
    if (escalation.isEscalated60s && escalatedNotifiedRef.current !== alert.id) {
      escalatedNotifiedRef.current = alert.id;
      onEscalated60s?.(escalation.elapsedSeconds);
    }
  }, [alert.id, escalation.elapsedSeconds, escalation.isEscalated60s, onEscalated60s]);

  const statusLabel =
    alert.status === 'resolved'
      ? 'Resolved by Admin'
      : alert.status === 'seen'
      ? 'Seen by Admin'
      : escalation.isEscalated60s
      ? `No admin has responded (${escalation.elapsedSeconds}s)`
      : 'Sent — awaiting Admin';

  return (
    <motion.div
      data-testid="user-active-sos-screen"
      initial={{ opacity: 0, scale: 0.96, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, y: 16 }}
      transition={{ type: 'spring', stiffness: 360, damping: 30, mass: 0.85 }}
      className="fixed inset-0 z-[115] bg-gradient-to-br from-red-700 via-rose-800 to-red-950 text-white p-5 overflow-y-auto flex flex-col justify-between"
    >
      <div className="max-w-lg mx-auto w-full flex flex-col gap-5 py-4">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <Siren size={32} weight="duotone" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">SOS active</h1>
            <p className="text-sm font-semibold text-red-100">{statusLabel}</p>
          </div>
        </div>

        {escalation.isEscalated60s && (
          <div
            data-testid="sos-no-admin-responded"
            className="rounded-[24px] bg-amber-400/25 border-2 border-amber-200/80 p-4 text-xs text-white flex items-start gap-2.5 shadow-xl"
          >
            <Warning size={22} weight="bold" className="text-amber-200 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-extrabold text-amber-100">No admin has responded</p>
              <p className="leading-relaxed text-amber-50">
                It has been over 60 seconds without Admin confirmation. Tap Call 112 below immediately if you need emergency police or ambulance help.
              </p>
            </div>
          </div>
        )}

        <GlassPanel strong className="p-5 text-white bg-white/10">
          <p className="text-sm font-semibold leading-relaxed">
            Your live location is being updated every 5 seconds for the Admin emergency desk.
            Keep this screen open if it is safe to do so.
          </p>
          <div className="mt-3 text-xs text-red-100 flex flex-col gap-1">
            <span>
              GPS: {alert.lat != null && alert.lng != null ? `${alert.lat.toFixed(5)}, ${alert.lng.toFixed(5)}` : 'Locating…'}
            </span>
            <span>Last updated: {formatRelativeSeconds(alert.lastLocationAt, nowMs)}</span>
            {alert.locationDenied && (
              <span className="font-bold text-amber-200">
                Location permission denied — call 112 immediately if in danger.
              </span>
            )}
          </div>
          {alert.adminResponse && (
            <div className="mt-3 rounded-2xl bg-emerald-500/25 border border-emerald-200/50 p-3 text-xs">
              <p className="font-extrabold uppercase tracking-wider text-emerald-100">Admin Safety Desk Response</p>
              <p className="mt-1 font-semibold text-white">{alert.adminResponse}</p>
            </div>
          )}
        </GlassPanel>

        <a
          href="tel:112"
          data-testid="sos-call-112-btn"
          className={`rounded-full bg-white text-red-700 font-extrabold flex items-center justify-center gap-2 shadow-2xl active:scale-95 transition-transform ${
            escalation.isEscalated60s
              ? 'h-16 text-lg ring-4 ring-amber-200/90 sos-glow-pulse'
              : 'h-14 text-base'
          }`}
        >
          <Phone size={24} weight="bold" />
          Call 112 (Emergency)
        </a>

        {alert.emergencyContact?.phone && (
          <a
            href={`tel:${alert.emergencyContact.phone}`}
            className="h-12 rounded-full bg-white/15 border border-white/40 text-white font-bold text-sm flex items-center justify-center gap-2"
          >
            <Phone size={18} weight="duotone" />
            Call {alert.emergencyContact.name || 'Emergency Contact'}
          </a>
        )}
      </div>

      <div className="max-w-lg mx-auto w-full pb-6">
        <HoldToConfirm
          label="I'm safe, stop SOS (hold 2s)"
          plainAltLabel="Tap here to stop SOS if unable to hold"
          disabled={stopping}
          onConfirm={async () => {
            setStopping(true);
            try {
              await onStopSos();
            } finally {
              setStopping(false);
            }
          }}
        />
      </div>
    </motion.div>
  );
};

export const AdminSosOverlay: React.FC<{
  alerts: SosAlert[];
  focusAlertId?: string | null;
  audioReady?: boolean;
  onUnlockAlerts?: () => Promise<void> | void;
  onAcknowledge: (alertId: string) => Promise<void>;
  onResolve: (alertId: string, note: string) => Promise<void>;
}> = ({
  alerts,
  focusAlertId,
  audioReady = true,
  onUnlockAlerts,
  onAcknowledge,
  onResolve,
}) => {
  const [minimized, setMinimized] = useState(false);
  const [resolveNote, setResolveNote] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());
  const prevUnackIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Automatically expand overlay whenever a new unacknowledged active alert arrives or user opens a specific alertId
  useEffect(() => {
    const activeIds = alerts.filter((a) => a.status === 'active').map((a) => a.id);
    const hasNewActive = activeIds.some((id) => !prevUnackIdsRef.current.has(id));
    prevUnackIdsRef.current = new Set(activeIds);
    if (hasNewActive || focusAlertId) {
      setMinimized(false);
    }
  }, [alerts, focusAlertId]);

  const sortedAlerts = [...alerts].sort((a, b) => {
    if (focusAlertId) {
      if (a.id === focusAlertId) return -1;
      if (b.id === focusAlertId) return 1;
    }
    if (a.status === 'active' && b.status !== 'active') return -1;
    if (a.status !== 'active' && b.status === 'active') return 1;
    return 0;
  });

  const active = sortedAlerts[0];
  const hasGps = Boolean(active && active.lat != null && active.lng != null);
  const stale = Boolean(active?.lastLocationAt && nowMs - active.lastLocationAt > 60_000);
  const escalation = getSosEscalationState(active, nowMs);
  const mapsUrl = hasGps && active ? `https://maps.google.com/?q=${active.lat},${active.lng}` : '#';

  return (
    <AnimatePresence mode="wait">
      {sortedAlerts.length > 0 && minimized && (
        <motion.div
          key="sos-minimized"
          initial={{ opacity: 0, y: -24, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -18, scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[105] w-[calc(100%-32px)] max-w-md"
        >
          <button
            type="button"
            data-testid="admin-sos-minimized-pill"
            onClick={() => setMinimized(false)}
            className="relative overflow-hidden w-full min-h-[48px] rounded-full bg-gradient-to-r from-red-600 via-rose-600 to-red-700 border border-red-200/70 text-white px-4 py-3 font-extrabold text-sm shadow-[0_14px_38px_-6px_rgba(239,68,68,0.85)] flex items-center justify-between cursor-pointer glass-focus"
          >
            <span aria-hidden="true" className="sos-glow-pulse pointer-events-none absolute inset-0 rounded-full bg-red-400/25" />
            <span className="relative z-10 flex items-center gap-2">
              <Siren size={20} weight="duotone" />
              {sortedAlerts.length} Active SOS — Tap to open
            </span>
            <span className="relative z-10 underline text-xs">Expand</span>
          </button>
        </motion.div>
      )}
      {sortedAlerts.length > 0 && active && !minimized && (
        <motion.div
          key="sos-fullscreen"
          data-testid="admin-sos-fullscreen-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-label="Emergency SOS Alert"
          initial={{ opacity: 0, scale: 0.96, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 14 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30, mass: 0.85 }}
          className="fixed inset-0 z-[110] bg-red-950/95 text-white p-4 overflow-y-auto"
        >
          <div
            aria-hidden="true"
            className="sos-glow-pulse pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(239,68,68,0.52),transparent_62%)]"
          />

          <div className="relative z-10 max-w-2xl mx-auto flex flex-col gap-4 py-2 pb-10">
            <div className="flex items-start justify-between gap-3 rounded-[30px] p-4 bg-red-900/55 border border-red-300/45 shadow-[0_16px_42px_-12px_rgba(220,38,38,0.7)]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded-[20px] bg-red-500/35 border border-red-200/60 flex items-center justify-center shrink-0">
                  <Siren size={32} weight="duotone" className="text-red-100 sos-glow-pulse" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight leading-none text-white">
                    EMERGENCY SOS
                  </h1>
                  <p className="text-xs font-bold text-red-100 mt-1.5 tabular-nums">
                    {sortedAlerts.length} active · Status: {active.status === 'seen' ? 'Acknowledged' : active.status} · Last GPS: {formatRelativeSeconds(active.lastLocationAt, nowMs)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!audioReady && onUnlockAlerts && (
                  <button
                    type="button"
                    onClick={() => void onUnlockAlerts()}
                    className="h-11 min-h-[44px] px-3.5 rounded-full bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer glass-focus shadow-lg"
                  >
                    <SpeakerHigh size={16} weight="bold" />
                    <span>Enable sound</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  aria-label="Minimize emergency overlay"
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/15 border border-white/30 flex items-center justify-center cursor-pointer glass-focus"
                >
                  <Minus size={20} weight="bold" />
                </button>
              </div>
            </div>

            {escalation.isEscalated60s && (
              <div className="rounded-[24px] bg-rose-600/45 border border-amber-200/75 p-3.5 text-xs font-extrabold text-amber-100 flex items-center gap-2">
                <Siren size={20} weight="bold" className="shrink-0 text-amber-200" />
                <span>
                  Unacknowledged for {escalation.elapsedSeconds}s — Escalated siren cadence active until acknowledged.
                </span>
              </div>
            )}

            {(stale || active.locationDenied) && (
              <div className="rounded-[24px] bg-amber-500/25 border border-amber-300/65 p-3.5 text-xs font-bold text-amber-100 flex items-center gap-2">
                <Warning size={20} weight="duotone" className="shrink-0" />
                {active.locationDenied
                  ? 'User denied location permission.'
                  : 'GPS signal is older than 1 minute.'}
              </div>
            )}

            <div className="rounded-[28px] p-4 bg-white/12 border border-red-200/35 text-white flex flex-col gap-3">
              <div className="flex items-center gap-3">
                {active.photoURL ? (
                  <img src={active.photoURL} alt={active.name} referrerPolicy="no-referrer" className="w-14 h-14 rounded-full object-cover border-2 border-red-200/60" />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-white/20 border border-white/30 flex items-center justify-center font-extrabold text-xl">
                    {active.name.slice(0, 1)}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-extrabold text-lg flex items-center gap-1.5 truncate">
                    <span className="truncate">{active.name}</span>
                    {active.verified && <VerifiedTick size={18} />}
                  </p>
                  <p className="text-xs font-semibold text-red-100">
                    Role: {active.role}
                    {active.city || active.district ? ` · ${[active.city, active.district].filter(Boolean).join(', ')}` : ''}
                    {active.phone ? ` · ${active.phone}` : ''}
                  </p>
                </div>
              </div>

              {(active.bookingSummary || active.bookingId) && (
                <p className="text-xs font-medium text-red-50 bg-black/25 rounded-2xl px-3 py-2">
                  {active.bookingSummary || `Booking #${active.bookingId}`}
                </p>
              )}
              {active.emergencyNote && (
                <p className="text-xs font-semibold text-amber-100 bg-rose-500/25 border border-rose-200/35 rounded-2xl px-3 py-2">
                  Member note: {active.emergencyNote}
                </p>
              )}

              {active.role === 'partner' && (
                <div className="text-xs rounded-2xl bg-black/30 border border-white/15 p-3 flex flex-col gap-1">
                  <span className="font-bold">Verified name: {active.verifiedName || active.name}</span>
                  <span>
                    Payout UPI: {active.payoutUpiId || 'Not set'} ({active.payoutUpiHolderName || '—'})
                  </span>
                  {active.payoutUpiMatch && (
                    <span className="font-bold text-amber-200">Name match: {active.payoutUpiMatch}</span>
                  )}
                </div>
              )}
            </div>

            {hasGps ? (
              <div className="rounded-[32px] p-2 bg-white/12 border border-red-200/40 shadow-2xl overflow-hidden">
                <LiveMap
                  center={{ lat: active.lat!, lng: active.lng! }}
                  markers={[{ lat: active.lat!, lng: active.lng!, label: active.name, color: '#ef4444' }]}
                  trail={active.trail || []}
                  heightClass="h-64 sm:h-72"
                />
              </div>
            ) : (
              <div className="rounded-[24px] p-4 bg-black/30 border border-white/20 text-xs text-red-100 flex items-center gap-2">
                <MapPin size={18} weight="duotone" className="shrink-0" />
                <span>Waiting for live GPS coordinates (updates every 5 seconds)…</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {active.phone && (
                <a
                  href={`tel:${active.phone}`}
                  className="min-h-[52px] rounded-full bg-white text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg glass-focus active:scale-95 transition-transform px-3"
                >
                  <Phone size={18} weight="bold" /> Call user
                </a>
              )}
              {active.emergencyContact?.phone && (
                <a
                  href={`tel:${active.emergencyContact.phone}`}
                  className="min-h-[52px] rounded-full bg-white/18 border border-white/45 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 glass-focus active:scale-95 transition-transform px-3 text-center"
                >
                  <Phone size={18} weight="duotone" /> Call emergency contact
                </a>
              )}
              <a
                href="tel:112"
                className="min-h-[52px] rounded-full bg-gradient-to-r from-red-500 to-rose-600 border border-red-100/70 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_12px_28px_-8px_rgba(239,68,68,0.85)] glass-focus active:scale-95 transition-transform px-3"
              >
                <Siren size={18} weight="bold" /> Call 112
              </a>
              {hasGps && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[52px] rounded-full bg-white/18 border border-white/45 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 glass-focus active:scale-95 transition-transform px-3"
                >
                  <ArrowSquareOut size={18} weight="duotone" /> Open in Google Maps
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasGps && <LiquidCopy value={mapsUrl} label="Copy map link" />}
              {active.status === 'active' && (
                <GlassButton
                  variant="secondary"
                  onClick={() => onAcknowledge(active.id)}
                >
                  <ShieldCheck size={18} weight="duotone" />
                  Acknowledge
                </GlassButton>
              )}
            </div>

            <div className="rounded-[28px] p-3 bg-black/30 border border-white/20 flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                placeholder="Resolution note (before marking resolved)…"
                className="flex-1 h-12 min-h-[44px] rounded-full bg-white/15 border border-white/30 px-4 text-sm text-white placeholder:text-white/60 outline-none glass-focus"
              />
              <GlassButton
                variant="success"
                onClick={async () => {
                  await onResolve(active.id, resolveNote.trim() || 'Resolved by Admin');
                  setResolveNote('');
                }}
              >
                <CheckCircle size={18} weight="bold" />
                Resolved
              </GlassButton>
            </div>

            <div className="flex items-center gap-2 text-xs text-red-100/85 px-1">
              <MapPin size={14} weight="duotone" />
              <span>Multiple SOS alerts stack in order of creation.</span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
