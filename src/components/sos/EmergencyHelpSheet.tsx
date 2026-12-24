import React, { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Phone,
  ShieldWarning,
  Siren,
  UserCheck,
  CheckCircle,
  LockSimple,
} from '@phosphor-icons/react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, sendSosEmail } from '../../lib/firebase';
import { emitAdminEvent } from '../../lib/profileActivity';
import type { Booking, SosAlert, UserMode, UserProfile } from '../../types';
import { buildEmergencyConfirmationSummary, sanitizeErrorMessage } from '../../utils/logic';
import { BottomSheet, GlassPanel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';

export const EmergencyHelpSheet: React.FC<{
  open: boolean;
  booking: Booking | null;
  userProfile: UserProfile;
  mode: UserMode;
  onClose: () => void;
  onConfigureEmergencyContact?: () => void;
  onAlertSubmitted?: (alert: SosAlert) => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({
  open,
  booking,
  userProfile,
  mode,
  onClose,
  onConfigureEmergencyContact,
  onAlertSubmitted,
  showToast,
}) => {
  const [shareLocation, setShareLocation] = useState(true);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedAlertId, setSubmittedAlertId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNote('');
      setSubmittedAlertId(null);
      setShareLocation(true);
    }
  }, [open, booking?.id]);

  const otherPartyName = booking
    ? mode === 'partner'
      ? booking.customerName
      : booking.partnerName
    : undefined;

  const summary = useMemo(
    () =>
      buildEmergencyConfirmationSummary({
        bookingId: booking?.id,
        meetingPlace: booking?.meetingPlace,
        otherPartyName,
        emergencyContact: userProfile.emergencyContact,
      }),
    [booking?.id, booking?.meetingPlace, otherPartyName, userProfile.emergencyContact]
  );

  const handleConfirmSend = async () => {
    if (submitting) return;
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userProfile.uid) {
      showToast('Please sign in again before sending an emergency alert.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      let lat: number | null = null;
      let lng: number | null = null;
      let locationDenied = !shareLocation;

      if (shareLocation && typeof navigator !== 'undefined' && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              lat = pos.coords.latitude;
              lng = pos.coords.longitude;
              resolve();
            },
            () => {
              locationDenied = true;
              resolve();
            },
            { enableHighAccuracy: true, timeout: 6000, maximumAge: 10000 }
          );
        });
      }

      const nowMs = Date.now();
      const cleanNote = note.trim().slice(0, 300);
      const bookingSummaryText = booking
        ? `${booking.activity} with ${otherPartyName || 'companion'} at ${booking.meetingPlace} (${booking.date} ${booking.startTime})`
        : '';

      const alertPayload: Omit<SosAlert, 'id'> = {
        userId: userProfile.uid,
        name: (userProfile.displayName || 'VeloPal Member').slice(0, 100),
        verifiedName: userProfile.verifiedName || '',
        role: mode,
        phone: userProfile.phone || '',
        photoURL: userProfile.photoURL || '',
        verified: userProfile.partnerStatus === 'approved',
        city: booking?.city || userProfile.city || '',
        district: booking?.district || userProfile.district || '',
        ...(booking ? { bookingId: booking.id, bookingSummary: bookingSummaryText.slice(0, 240) } : {}),
        ...(cleanNote ? { emergencyNote: cleanNote } : {}),
        locationShared: Boolean(shareLocation && !locationDenied && lat !== null && lng !== null),
        ...(userProfile.emergencyContact?.phone
          ? { emergencyContact: userProfile.emergencyContact }
          : {}),
        lat,
        lng,
        trail: lat !== null && lng !== null ? [{ lat, lng, ts: nowMs }] : [],
        locationDenied,
        lastLocationAt: nowMs,
        createdAtMs: nowMs,
        status: 'active',
      };

      const ref = await addDoc(collection(db, 'sos_alerts'), {
        ...alertPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      void sendSosEmail({
        alertId: ref.id,
        userName: userProfile.displayName,
        role: mode,
        mapLink: `${window.location.origin}/?notif=admin_sos_reports&alertId=${encodeURIComponent(ref.id)}`,
        bookingSummary: bookingSummaryText || undefined,
      });

      if (booking) {
        await updateDoc(doc(db, 'bookings', booking.id), {
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      void emitAdminEvent({
        userId: userProfile.uid,
        displayName: userProfile.displayName,
        photoURL: userProfile.photoURL,
        photoThumb: userProfile.photoThumb,
        eventType: 'sos_submitted',
        title: 'Emergency Help Alert Triggered',
        summary: `${userProfile.displayName} sent an emergency help request${booking ? ` for booking #${booking.id.slice(0, 10)}` : ''}.`,
        changedFields: ['emergency_help', ref.id],
        district: booking?.district || userProfile.district,
        city: booking?.city || userProfile.city,
        approxLat: lat,
        approxLng: lng,
        locationPermitted: Boolean(shareLocation && !locationDenied && lat !== null && lng !== null),
        dedupRef: `sos_${ref.id}`,
      });

      setSubmittedAlertId(ref.id);
      onAlertSubmitted?.({
        id: ref.id,
        ...alertPayload,
      });
      showToast('Emergency alert sent to VeloPal Admin Desk.', 'error');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={submittedAlertId ? 'Emergency Alert Sent' : 'Confirm Emergency Help'}
    >
      {submittedAlertId ? (
        <div className="flex flex-col gap-4">
          <GlassPanel strong className="p-5 border border-rose-400/50 bg-rose-500/12 flex flex-col items-center text-center gap-2.5">
            <CheckCircle size={42} weight="duotone" className="text-rose-500" />
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              VeloPal Admin Desk Notified
            </h3>
            <p className="text-xs text-slate-700 dark:text-white/80 leading-relaxed">
              Your alert (<span className="font-mono font-bold">#{submittedAlertId.slice(0, 8)}</span>) is now live on the Admin safety dashboard. Local police or ambulance services are NOT contacted automatically — tap below to call directly if you need immediate help.
            </p>
          </GlassPanel>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {summary.helplines.map((h) => (
              <a
                key={h.number}
                href={`tel:${h.number}`}
                className="h-12 rounded-full bg-rose-600 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-lg"
              >
                <Phone size={15} weight="bold" />
                {h.label} ({h.number})
              </a>
            ))}
          </div>

          {summary.hasEmergencyContact && userProfile.emergencyContact?.phone && (
            <a
              href={`tel:${userProfile.emergencyContact.phone}`}
              className="h-12 rounded-full liquid-glass liquid-rim font-extrabold text-xs text-slate-900 dark:text-white flex items-center justify-center gap-2"
            >
              <Phone size={16} weight="duotone" />
              Call {userProfile.emergencyContact.name}
            </a>
          )}

          <GlassButton variant="secondary" fullWidth onClick={onClose}>
            Close
          </GlassButton>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl bg-rose-500/12 border border-rose-400/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <Siren size={20} weight="duotone" className="shrink-0 mt-0.5 text-rose-500" />
            <div className="flex flex-col gap-1">
              <p className="font-extrabold">Before submitting your emergency alert</p>
              <p className="leading-relaxed">{summary.honestyNotice}</p>
            </div>
          </div>

          <GlassPanel className="p-3.5 flex flex-col gap-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-600 dark:text-white/65 font-semibold shrink-0">Booking</span>
              <span className="font-extrabold text-slate-900 dark:text-white text-right">
                {summary.bookingRefLabel}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-600 dark:text-white/65 font-semibold shrink-0 flex items-center gap-1">
                <UserCheck size={13} weight="duotone" /> Contact
              </span>
              <div className="text-right">
                <p className="font-bold text-slate-900 dark:text-white">
                  {summary.emergencyContactLabel}
                </p>
                {onConfigureEmergencyContact && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onConfigureEmergencyContact();
                    }}
                    className="text-[11px] font-extrabold text-pink-600 dark:text-cyan-300 underline cursor-pointer mt-0.5"
                  >
                    {summary.hasEmergencyContact ? 'Update emergency contact' : 'Set emergency contact now'}
                  </button>
                )}
              </div>
            </div>
          </GlassPanel>

          <button
            type="button"
            onClick={() => setShareLocation((v) => !v)}
            className={`rounded-2xl p-3.5 border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
              shareLocation
                ? 'bg-emerald-500/12 border-emerald-400/45'
                : 'liquid-glass border-white/20'
            }`}
          >
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MapPin size={15} weight="duotone" className="text-emerald-500 shrink-0" />
                Include permitted GPS location
              </p>
              <p className="text-[11px] text-slate-600 dark:text-white/70 mt-0.5">
                {shareLocation
                  ? 'Requests one-time GPS if browser allows it. Never fails if denied.'
                  : 'Will submit without requesting GPS coordinates.'}
              </p>
            </div>
            <span
              className={`h-7 px-3 rounded-full text-[11px] font-extrabold flex items-center shrink-0 ${
                shareLocation ? 'bg-emerald-400 text-slate-950' : 'liquid-glass text-slate-700 dark:text-white/75'
              }`}
            >
              {shareLocation ? 'On' : 'Off'}
            </span>
          </button>

          <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 dark:text-white/80">
            <span>Safety note for Admin (optional)</span>
            <textarea
              rows={2}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Uncomfortable situation at meeting spot, please call me…"
              className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
          </label>

          <p className="text-[11px] text-slate-600 dark:text-white/65 flex items-start gap-1.5">
            <LockSimple size={14} weight="duotone" className="shrink-0 mt-0.5 text-cyan-500" />
            <span>{summary.privacyNotice}</span>
          </p>

          <div className="grid grid-cols-3 gap-2">
            {summary.helplines.map((h) => (
              <a
                key={h.number}
                href={`tel:${h.number}`}
                className="h-11 rounded-full liquid-glass liquid-rim text-[11px] font-extrabold text-rose-600 dark:text-rose-300 flex items-center justify-center gap-1"
              >
                <Phone size={13} weight="bold" />
                {h.number}
              </a>
            ))}
          </div>

          <div className="flex gap-2">
            <GlassButton variant="secondary" disabled={submitting} onClick={onClose}>
              Cancel
            </GlassButton>
            <div className="flex-1">
              <GlassButton
                fullWidth
                variant="danger"
                asyncState={submitting ? 'loading' : 'idle'}
                onClick={handleConfirmSend}
              >
                <ShieldWarning size={17} weight="duotone" />
                Confirm &amp; Alert Admin
              </GlassButton>
            </div>
          </div>
        </div>
      )}
    </BottomSheet>
  );
};
