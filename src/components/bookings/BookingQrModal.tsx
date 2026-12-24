import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  QrCode,
  Camera,
  CheckCircle,
  UploadSimple,
  Key,
  ShieldCheck,
  MapPin,
  Clock,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  addDoc,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { emitAdminEvent } from '../../lib/profileActivity';
import type { Booking, QrVerificationRecord, UserProfile } from '../../types';
import {
  buildBookingQrPayload,
  buildBookingQrToken,
  parseBookingQrPayload,
  sanitizeErrorMessage,
} from '../../utils/logic';
import { stopMediaStream, friendlyPermissionError } from '../../utils/media';
import { BottomSheet, GlassPanel, StatusLabel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { LiquidCopy } from '../glass/SpecialButtons';

export const CustomerQrPassSheet: React.FC<{
  booking: Booking | null;
  onClose: () => void;
}> = ({ booking, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (!booking) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    const payload = buildBookingQrPayload(booking);
    QRCode.toDataURL(payload, {
      width: 280,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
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
  }, [booking]);

  if (!booking) return null;

  const token =
    (booking.qrToken || '').trim() ||
    buildBookingQrToken(booking.id, booking.customerId, booking.partnerId);

  return (
    <BottomSheet open={Boolean(booking)} onClose={onClose} title="Booking Check-In QR Pass">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="w-full rounded-2xl bg-white/40 dark:bg-white/6 border border-white/30 dark:border-white/15 p-3.5 text-left flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              Outing with {booking.partnerName}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-white/70 capitalize truncate">
              {booking.activity} · {booking.date} at {booking.startTime} ({booking.durationHours} hr)
            </p>
            <p className="text-[11px] text-slate-600 dark:text-white/70 truncate flex items-center gap-1 mt-0.5">
              <MapPin size={12} weight="duotone" />
              {booking.meetingPlace}
            </p>
          </div>
          {booking.qrVerifiedAt ? (
            <StatusLabel status="QR Verified" tone="success" />
          ) : (
            <StatusLabel status="Single-use" tone="warning" />
          )}
        </div>

        {booking.qrVerifiedAt ? (
          <GlassPanel strong className="w-full p-5 flex flex-col items-center gap-2">
            <CheckCircle size={40} weight="duotone" className="text-emerald-500" />
            <p className="text-sm font-extrabold text-slate-900 dark:text-white">
              Check-In Verified!
            </p>
            <p className="text-xs text-slate-600 dark:text-white/75">
              Verified on {new Date(booking.qrVerifiedAt).toLocaleString('en-IN')}. Single-use QR token locked.
            </p>
          </GlassPanel>
        ) : (
          <>
            <div className="p-3.5 rounded-[28px] bg-white shadow-xl border border-slate-200">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR pass for booking ${booking.id}`}
                  className="w-56 h-56 object-contain"
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-500">
                  Generating QR…
                </div>
              )}
            </div>

            <div className="w-full rounded-2xl liquid-glass px-4 py-3 flex items-center justify-between gap-2">
              <div className="text-left min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-white/65">
                  Manual Verification Code
                </p>
                <p className="font-dot text-base font-extrabold text-slate-900 dark:text-white tracking-wider">
                  {token}
                </p>
              </div>
              <LiquidCopy value={token} label="Copy code" />
            </div>

            <p className="text-[11px] text-slate-600 dark:text-white/70 leading-relaxed">
              Show this QR code to {booking.partnerName} when you meet at {booking.meetingPlace}. It can be verified once to start the outing tracker.
            </p>
          </>
        )}
      </div>
    </BottomSheet>
  );
};

export const PartnerQrScannerSheet: React.FC<{
  booking: Booking | null;
  partnerProfile: UserProfile;
  onClose: () => void;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ booking, partnerProfile, onClose, showToast }) => {
  const [scanning, setScanning] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [scanError, setScanError] = useState('');
  const [verifiedRecord, setVerifiedRecord] = useState<QrVerificationRecord | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    setScanning(false);
  };

  useEffect(() => {
    if (!booking) {
      stopCamera();
      setManualInput('');
      setScanError('');
      setVerifiedRecord(null);
      return;
    }
    const onVis = () => {
      if (document.hidden) stopCamera();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopCamera();
    };
  }, [booking]);

  if (!booking) return null;

  const verifyPayload = async (rawCode: string, method: 'camera' | 'image' | 'manual') => {
    if (verifying) return;
    const parsed = parseBookingQrPayload(rawCode);
    if (!parsed.ok) {
      setScanError(parsed.error);
      showToast(parsed.error, 'error');
      return;
    }
    if (parsed.bookingId && parsed.bookingId !== booking.id) {
      const msg = 'This QR belongs to a different booking.';
      setScanError(msg);
      showToast(msg, 'error');
      return;
    }
    const expectedToken =
      (booking.qrToken || '').trim().toUpperCase() ||
      buildBookingQrToken(booking.id, booking.customerId, booking.partnerId);
    if (parsed.qrToken !== expectedToken) {
      const msg = 'Invalid check-in code for this booking.';
      setScanError(msg);
      showToast(msg, 'error');
      return;
    }

    stopCamera();
    setScanError('');
    setVerifying(true);
    try {
      const nowMs = Date.now();
      let resultRec: QrVerificationRecord | null = null;

      await runTransaction(db, async (tx) => {
        const bookRef = doc(db, 'bookings', booking.id);
        const qrRef = doc(db, 'qr_verifications', booking.id);
        const [bookSnap, qrSnap] = await Promise.all([tx.get(bookRef), tx.get(qrRef)]);

        if (!bookSnap.exists()) {
          throw new Error('Booking not found.');
        }
        const liveB = bookSnap.data() as Booking;
        if (liveB.status !== 'confirmed') {
          throw new Error('Only confirmed bookings can be verified by QR.');
        }
        if (qrSnap.exists() || liveB.qrVerifiedAt) {
          const prevTs = qrSnap.exists()
            ? Number(qrSnap.data()?.verifiedAtMs || liveB.qrVerifiedAt || nowMs)
            : Number(liveB.qrVerifiedAt || nowMs);
          throw new Error(
            `This booking QR was already verified at ${new Date(prevTs).toLocaleTimeString('en-IN')}.`
          );
        }

        resultRec = {
          bookingId: booking.id,
          customerId: booking.customerId,
          customerName: booking.customerName,
          partnerId: booking.partnerId,
          partnerName: booking.partnerName,
          activity: booking.activity,
          date: booking.date,
          startTime: booking.startTime,
          durationHours: booking.durationHours,
          meetingPlace: booking.meetingPlace,
          qrToken: expectedToken,
          verifiedBy: partnerProfile.uid,
          verifiedAtMs: nowMs,
          method,
        };

        tx.set(qrRef, {
          ...resultRec,
          createdAt: serverTimestamp(),
        });
        tx.update(bookRef, {
          arrivedPartner: true,
          partnerCheckedInAt: liveB.partnerCheckedInAt || nowMs,
          qrVerifiedAt: nowMs,
          qrVerifiedBy: partnerProfile.uid,
          trackerStage: 'service_started',
          serviceStartedAt: liveB.serviceStartedAt || nowMs,
          updatedAt: serverTimestamp(),
        });
      });

      await addDoc(collection(db, 'notifications'), {
        userId: booking.customerId,
        title: 'Service Started · QR Verified',
        body: `${booking.partnerName} scanned your check-in QR at ${booking.meetingPlace}. Enjoy your outing!`,
        type: 'booking',
        targetScreen: 'bookings',
        targetId: booking.id,
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => undefined);

      if (resultRec) {
        setVerifiedRecord(resultRec);
      }
      void emitAdminEvent({
        userId: partnerProfile.uid,
        displayName: booking.partnerName,
        photoURL: partnerProfile.photoURL,
        photoThumb: partnerProfile.photoThumb,
        eventType: 'booking_status',
        title: 'Booking status updated.',
        summary: `QR check-in verified by ${partnerProfile.displayName}; outing started with ${booking.customerName}.`,
        changedFields: [booking.id, 'service_started'],
        district: booking.district,
        city: booking.city,
        dedupRef: `${booking.id}_qr_started`,
      });
      showToast('Booking QR verified! Outing started.', 'success');
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      setScanError(msg);
      showToast(msg, 'error');
    } finally {
      setVerifying(false);
    }
  };

  const startCameraScan = async () => {
    setScanError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 640 } },
      });
      streamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(async () => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);

        const tick = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || !streamRef.current) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) {
                void verifyPayload(code.data, 'camera');
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      });
    } catch (err) {
      setScanError(friendlyPermissionError(err));
      stopCamera();
    }
  };

  const handleImageFileScan = (file: File) => {
    setScanError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setScanError('Could not read uploaded QR image.');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (!code?.data) {
          setScanError('No valid QR code found in image. Try camera scan or enter the code manually.');
          return;
        }
        void verifyPayload(code.data, 'image');
      };
      img.onerror = () => setScanError('Unsupported image file.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  return (
    <BottomSheet open={Boolean(booking)} onClose={onClose} title="Verify Customer Booking QR">
      {verifiedRecord ? (
        <div className="flex flex-col gap-4">
          <GlassPanel strong className="p-5 flex flex-col items-center text-center gap-2">
            <ShieldCheck size={44} weight="duotone" className="text-emerald-500" />
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Check-In Verified!
            </h3>
            <p className="text-xs text-slate-600 dark:text-white/75">
              Verified at {new Date(verifiedRecord.verifiedAtMs).toLocaleString('en-IN')} · Single-use lock recorded
            </p>
          </GlassPanel>

          <GlassPanel className="p-4 flex flex-col gap-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-white/65">Customer</span>
              <span className="font-extrabold text-slate-900 dark:text-white">{verifiedRecord.customerName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-white/65">Activity</span>
              <span className="font-bold capitalize text-slate-900 dark:text-white">{verifiedRecord.activity}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-white/65">Schedule</span>
              <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
                <Clock size={13} /> {verifiedRecord.date} · {verifiedRecord.startTime} ({verifiedRecord.durationHours}h)
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 dark:text-white/65 shrink-0">Meeting place</span>
              <span className="font-bold text-slate-900 dark:text-white truncate">{verifiedRecord.meetingPlace}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-white/65">Token</span>
              <span className="font-dot font-bold text-emerald-600 dark:text-emerald-300">{verifiedRecord.qrToken}</span>
            </div>
          </GlassPanel>

          <GlassButton fullWidth onClick={onClose}>
            Done
          </GlassButton>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl bg-white/35 dark:bg-white/6 border border-white/30 dark:border-white/12 p-3 text-xs">
            <p className="font-extrabold text-slate-900 dark:text-white">
              {booking.customerName} · {booking.activity}
            </p>
            <p className="text-slate-600 dark:text-white/70">
              {booking.date} at {booking.startTime} · {booking.meetingPlace}
            </p>
          </div>

          {scanning ? (
            <div className="flex flex-col gap-2">
              <div className="relative rounded-[24px] overflow-hidden bg-slate-950 aspect-square max-h-72 w-full">
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-8 border-2 border-cyan-400/80 rounded-3xl pointer-events-none" />
              </div>
              <GlassButton variant="secondary" fullWidth onClick={stopCamera}>
                Stop camera scanner
              </GlassButton>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <GlassButton fullWidth onClick={startCameraScan} disabled={verifying}>
                <Camera size={18} weight="duotone" />
                Scan customer QR
              </GlassButton>
              <label className="h-12 px-4 rounded-full liquid-glass liquid-rim flex items-center justify-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer">
                <UploadSimple size={16} weight="duotone" />
                Scan QR photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageFileScan(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-2 border-t border-white/15">
            <p className="text-xs font-bold text-slate-700 dark:text-white/80 flex items-center gap-1.5">
              <Key size={14} weight="duotone" /> Or enter the customer&apos;s manual check-in code
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value.toUpperCase())}
                placeholder="e.g. VP1A2B3C4D"
                className="flex-1 h-12 rounded-2xl liquid-glass px-4 text-sm font-dot uppercase text-slate-900 dark:text-white outline-none"
              />
              <GlassButton
                asyncState={verifying ? 'loading' : 'idle'}
                onClick={() => verifyPayload(manualInput, 'manual')}
              >
                <QrCode size={16} weight="duotone" />
                Verify
              </GlassButton>
            </div>
          </div>

          {scanError && (
            <div className="rounded-2xl bg-rose-500/15 border border-rose-400/45 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-start gap-2">
              <WarningCircle size={16} weight="duotone" className="shrink-0 mt-0.5" />
              <span>{scanError}</span>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
};
