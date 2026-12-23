import React, { useState, useEffect, useRef } from 'react';
import {
  VideoCamera,
  CheckCircle,
  UploadSimple,
  Wallet,
  LockSimple,
  ArrowsClockwise,
  Sparkle,
  WarningCircle,
  Star,
} from '@phosphor-icons/react';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { buildProfileSnapshotFromUser, emitAdminProfileActivity } from '../../lib/profileActivity';
import {
  savePartnerFacePhoto,
  uploadImageWithFallback,
  uploadVerificationVideoWithFallback,
} from '../../lib/storageFallback';
import {
  ACTIVITIES,
  DAYS_OF_WEEK,
  LANGUAGES,
  LIVENESS_EXPIRY_MS,
  TERMS_SECTIONS,
  TERMS_VERSION,
  type ActivityId,
} from '../../constants/config';
import { ALL_TN_DISTRICT_NAMES, getCitiesForDistrict } from '../../constants/tamilNadu';
import type {
  AppSettings,
  Booking,
  PartnerListing,
  PartnerVerificationRecord,
  PayoutRequest,
  UserPrivateInfo,
  UserProfile,
  WalletData,
} from '../../types';
import {
  formatINR,
  generateLivenessCode,
  isValidPincode,
  isValidUpiId,
  matchNames,
  sanitizeErrorMessage,
} from '../../utils/logic';
import {
  friendlyPermissionError,
  stopMediaStream,
  validateFacePhoto,
} from '../../utils/media';
import {
  BottomSheet,
  EmptyState,
  GlassLineChart,
  GlassPanel,
  PermissionPreCheck,
  StatusLabel,
  VerifiedTick,
} from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { ElasticSlider, LiquidCopy } from '../glass/SpecialButtons';

export const PartnerVerificationPage: React.FC<{
  userProfile: UserProfile;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, showToast }) => {
  const [record, setRecord] = useState<PartnerVerificationRecord | null>(null);
  const [step, setStep] = useState<'terms' | 'video' | 'docs'>('terms');
  const [scrolledBottom, setScrolledBottom] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [livenessCode, setLivenessCode] = useState(() => generateLivenessCode());
  const [codeCreatedAt, setCodeCreatedAt] = useState<number>(() => Date.now());
  const [permOpen, setPermOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [camError, setCamError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [idFile, setIdFile] = useState<File | null>(null);
  const [addrFile, setAddrFile] = useState<File | null>(null);
  const [fullAddress, setFullAddress] = useState('');
  const [district, setDistrict] = useState(userProfile.district || 'Chennai');
  const [city, setCity] = useState(userProfile.city || 'Anna Nagar');
  const [pincode, setPincode] = useState('');
  const [submitState, setSubmitState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'partner_verifications', userProfile.uid), (snap) => {
      if (snap.exists()) {
        setRecord(snap.data() as PartnerVerificationRecord);
      }
    });
    return unsub;
  }, [userProfile.uid]);

  useEffect(() => {
    const cleanup = () => stopMediaStream(streamRef.current);
    const onVis = () => {
      if (document.hidden) cleanup();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      cleanup();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startRecording = async () => {
    setCamError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : undefined,
        videoBitsPerSecond: 250_000,
      });
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
        setRecordedBlob(blob);
        setPreviewUrl(URL.createObjectURL(blob));
        stopMediaStream(stream);
        streamRef.current = null;
        setRecording(false);
      };
      recorder.start();
      setRecording(true);
      // Auto stop after 9 seconds
      setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 9000);
    } catch (err) {
      setCamError(friendlyPermissionError(err));
      setPermOpen(true);
    }
  };

  const stopRecordingEarly = () => {
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleSubmit = async () => {
    if (!recordedBlob) {
      showToast('Record your 6-digit liveness selfie video first.', 'error');
      return;
    }
    if (!idFile || !addrFile) {
      showToast('Upload both ID proof (masked Aadhaar) and address proof.', 'error');
      return;
    }
    if (fullAddress.trim().length < 10 || !isValidPincode(pincode)) {
      showToast('Enter full Tamil Nadu address and valid 6xxxxx pincode.', 'error');
      return;
    }
    if (Date.now() - codeCreatedAt > LIVENESS_EXPIRY_MS) {
      showToast('Your liveness code expired (10m). Generate a new code & re-record.', 'error');
      return;
    }

    setSubmitState('loading');
    try {
      const videoRes = await uploadVerificationVideoWithFallback({
        uid: userProfile.uid,
        blob: recordedBlob,
      });
      const idRes = await uploadImageWithFallback({
        storagePath: `verifications/${userProfile.uid}/id.jpg`,
        file: idFile,
        maxDim: 1200,
        maxBytes: 250_000,
      });
      const addrRes = await uploadImageWithFallback({
        storagePath: `verifications/${userProfile.uid}/address.jpg`,
        file: addrFile,
        maxDim: 1200,
        maxBytes: 250_000,
      });

      await setDoc(doc(db, 'partner_verifications', userProfile.uid), {
        uid: userProfile.uid,
        applicantName: userProfile.displayName,
        status: 'pending',
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
        livenessCode,
        livenessCreatedAt: Timestamp.fromMillis(codeCreatedAt),
        livenessExpiresAt: Timestamp.fromMillis(codeCreatedAt + LIVENESS_EXPIRY_MS),
        livenessUsed: true,
        videoUploadedAt: serverTimestamp(),
        videoStorageType: videoRes.storageType === 'storage' ? 'storage' : 'firestore_chunks',
        videoUrl: videoRes.url || '',
        videoChunkCount: videoRes.chunkCount || 1,
        videoMimeType: videoRes.mimeType || 'video/webm',
        idProofStorageType: idRes.storageType === 'storage' ? 'storage' : 'firestore_inline',
        idProofUrl: idRes.url || '',
        addressProofStorageType: addrRes.storageType === 'storage' ? 'storage' : 'firestore_inline',
        addressProofUrl: addrRes.url || '',
        fullAddress: fullAddress.trim(),
        district,
        city,
        pincode: pincode.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSubmitState('success');
      showToast('Verification submitted! Admin will review shortly.', 'success');
    } catch (err) {
      setSubmitState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setSubmitState('idle'), 1600);
    }
  };

  if (record?.status === 'pending') {
    return (
      <GlassPanel strong className="p-6 text-center flex flex-col items-center gap-3">
        <CheckCircle size={40} weight="duotone" className="text-amber-400" />
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Verification under review</h2>
        <p className="text-sm text-slate-600 dark:text-white/75">
          Admin is checking your ID, address proof, and 6-digit liveness video. Your Partner Dashboard unlocks automatically once approved.
        </p>
        <StatusLabel status="Pending review" tone="warning" />
      </GlassPanel>
    );
  }

  if (record?.status === 'approved') {
    return (
      <GlassPanel strong className="p-6 text-center flex flex-col items-center gap-3">
        <VerifiedTick size={44} />
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">You are ID verified</h2>
        <p className="text-sm text-slate-600 dark:text-white/75">
          Verified name: <strong>{record.verifiedName || userProfile.displayName}</strong> (locked). Edit your listing and go live!
        </p>
      </GlassPanel>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {record?.status === 'rejected' && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/50 p-4 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
          <WarningCircle size={18} weight="duotone" className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Previous submission rejected</p>
            <p>{record.rejectionReason || 'Please re-verify clearly.'} You can resubmit below.</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        {(['terms', 'video', 'docs'] as const).map((s, idx) => (
          <GlassButton
            key={s}
            variant="chip"
            selected={step === s}
            onClick={() => {
              if (s !== 'terms' && !acceptedTerms) {
                showToast('Accept Terms & Conditions first.', 'info');
                return;
              }
              setStep(s);
            }}
          >
            {idx + 1}. {s === 'terms' ? 'Terms' : s === 'video' ? 'Liveness' : 'Proofs'}
          </GlassButton>
        ))}
      </div>

      {step === 'terms' && (
        <GlassPanel className="p-5 flex flex-col gap-4">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">Partner Terms &amp; Safety Rules</h2>
          <div
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
                setScrolledBottom(true);
              }
            }}
            className="max-h-72 overflow-y-auto rounded-2xl liquid-glass p-4 flex flex-col gap-3 text-xs text-slate-700 dark:text-white/80 leading-relaxed"
          >
            {TERMS_SECTIONS.map((sec) => (
              <div key={sec.title}>
                <p className="font-bold text-slate-900 dark:text-white">{sec.title}</p>
                <p>{sec.body}</p>
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-800 dark:text-white cursor-pointer">
            <input
              type="checkbox"
              disabled={!scrolledBottom}
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="w-5 h-5"
            />
            <span>
              {scrolledBottom
                ? `I am 18+ and agree to VeloPal Terms (${TERMS_VERSION})`
                : 'Scroll to bottom to unlock checkbox'}
            </span>
          </label>
          <GlassButton fullWidth disabled={!acceptedTerms} onClick={() => setStep('video')}>
            Continue to live video check
          </GlassButton>
        </GlassPanel>
      )}

      {step === 'video' && (
        <GlassPanel className="p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-600 dark:text-white/70">Say your full name and read this code:</p>
              <p className="text-3xl font-extrabold font-dot tracking-widest text-pink-600 dark:text-pink-300 mt-1">
                {livenessCode}
              </p>
            </div>
            <div className="flex flex-col gap-1.5 items-end">
              <LiquidCopy value={livenessCode} label="Copy code" />
              <button
                type="button"
                onClick={() => {
                  setLivenessCode(generateLivenessCode());
                  setCodeCreatedAt(Date.now());
                  setRecordedBlob(null);
                  setPreviewUrl('');
                }}
                className="text-[11px] font-bold underline text-slate-600 dark:text-white/70 cursor-pointer flex items-center gap-1"
              >
                <ArrowsClockwise size={13} /> New code
              </button>
            </div>
          </div>

          <div className="relative rounded-[24px] overflow-hidden bg-slate-950 aspect-[3/4] max-h-80 w-full flex items-center justify-center">
            {previewUrl ? (
              <video src={previewUrl} controls playsInline className="w-full h-full object-cover" />
            ) : (
              <video ref={videoRef} muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
            )}
            {recording && (
              <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-red-600 text-white text-xs font-extrabold">
                REC · 8–10s
              </span>
            )}
          </div>

          {camError && <p className="text-xs font-semibold text-rose-500">{camError}</p>}

          <div className="flex flex-wrap gap-2">
            {!previewUrl ? (
              <GlassButton fullWidth onClick={recording ? stopRecordingEarly : startRecording}>
                <VideoCamera size={18} weight="duotone" />
                {recording ? 'Stop recording' : 'Start 9s selfie video'}
              </GlassButton>
            ) : (
              <>
                <GlassButton
                  variant="secondary"
                  onClick={() => {
                    setRecordedBlob(null);
                    setPreviewUrl('');
                  }}
                >
                  Retake
                </GlassButton>
                <GlassButton fullWidth onClick={() => setStep('docs')}>
                  Looks good · Next
                </GlassButton>
              </>
            )}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-white/65">
            Front camera only, low bitrate (250 kbps), expires in 10 minutes, single use.
          </p>
        </GlassPanel>
      )}

      {step === 'docs' && (
        <GlassPanel className="p-5 flex flex-col gap-3.5">
          <p className="text-xs font-bold text-amber-600 dark:text-amber-300">
            Mask the first 8 digits of your Aadhaar before uploading your ID proof.
          </p>

          <label className="h-12 rounded-2xl liquid-glass px-4 flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
            <span className="flex items-center gap-2 truncate">
              <UploadSimple size={18} weight="duotone" />
              {idFile ? idFile.name : 'Upload ID proof (masked first 8 digits)'}
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setIdFile(e.target.files?.[0] || null)} />
          </label>

          <label className="h-12 rounded-2xl liquid-glass px-4 flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
            <span className="flex items-center gap-2 truncate">
              <UploadSimple size={18} weight="duotone" />
              {addrFile ? addrFile.name : 'Upload address proof'}
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setAddrFile(e.target.files?.[0] || null)} />
          </label>

          <textarea
            rows={2}
            value={fullAddress}
            onChange={(e) => setFullAddress(e.target.value)}
            placeholder="Full residential address"
            className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
          />

          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={district}
              onChange={(e) => {
                setDistrict(e.target.value);
                setCity(getCitiesForDistrict(e.target.value)[0] || '');
              }}
              className="h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white bg-white/60 dark:bg-slate-900/70 outline-none"
            >
              {ALL_TN_DISTRICT_NAMES.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white bg-white/60 dark:bg-slate-900/70 outline-none"
            >
              {getCitiesForDistrict(district).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="Tamil Nadu Pincode (starts with 6)"
            className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none tabular-nums"
          />

          <GlassButton
            fullWidth
            asyncState={submitState}
            successLabel="Submitted!"
            onClick={handleSubmit}
          >
            Submit verification
          </GlassButton>
        </GlassPanel>
      )}

      <PermissionPreCheck open={permOpen} onClose={() => setPermOpen(false)} />
    </div>
  );
};

export const PartnerListingEditorPage: React.FC<{
  userProfile: UserProfile;
  settings: AppSettings;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, settings, showToast }) => {
  const [district, setDistrict] = useState(userProfile.district || 'Chennai');
  const [city, setCity] = useState(userProfile.city || 'Anna Nagar');
  const [area, setArea] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [hourlyRate, setHourlyRate] = useState(Math.max(settings.minRate, 500));
  const [available, setAvailable] = useState(true);
  const [activities, setActivities] = useState<ActivityId[]>(['coffee', 'walks']);
  const [languages, setLanguages] = useState<string[]>(['Tamil', 'English']);
  const [days, setDays] = useState<string[]>(['Sat', 'Sun']);
  const [photoWarning, setPhotoWarning] = useState('');
  const [thumbDataUrl, setThumbDataUrl] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    getDoc(doc(db, 'partners', userProfile.uid)).then((snap) => {
      if (snap.exists()) {
        const d = snap.data() as PartnerListing;
        setDistrict(d.district || 'Chennai');
        setCity(d.city || 'Anna Nagar');
        setArea(d.area || '');
        setHeadline(d.headline || '');
        setBio(d.bio || '');
        setHourlyRate(d.hourlyRate || settings.minRate);
        setAvailable(Boolean(d.available));
        setActivities(d.activities || ['coffee']);
        setLanguages(d.languages || ['Tamil']);
        setDays(d.availabilityDays || ['Sat', 'Sun']);
        setThumbDataUrl(d.thumbDataUrl || '');
        setPhotoUrl(d.photoUrl || '');
      }
    }).catch(() => {});
  }, [userProfile.uid, settings.minRate]);

  if (userProfile.partnerStatus !== 'approved') {
    return (
      <EmptyState
        icon={<LockSimple size={30} weight="duotone" />}
        title="Locked until ID verified"
        subtitle="Complete ID verification first. Once Admin approves, you can edit your listing and go live."
      />
    );
  }

  const handlePhotoUpload = async (file: File) => {
    setPhotoWarning('');
    try {
      const check = await validateFacePhoto(file);
      if (!check.ok) setPhotoWarning(check.warnings.join(' '));
      const res = await savePartnerFacePhoto(userProfile.uid, file);
      setThumbDataUrl(res.thumbDataUrl);
      setPhotoUrl(res.photoUrl);
      showToast('Face photo updated!', 'success');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const toggleItem = <T extends string>(list: T[], val: T, setter: (next: T[]) => void) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const handleSave = async () => {
    setSaveState('loading');
    try {
      await updateDoc(doc(db, 'partners', userProfile.uid), {
        displayName: userProfile.verifiedName || userProfile.displayName,
        district,
        city,
        area: area.trim(),
        headline: headline.trim().slice(0, 120),
        bio: bio.trim().slice(0, 600),
        hourlyRate,
        available,
        activities,
        languages,
        availabilityDays: days,
        photoUrl,
        thumbDataUrl,
        updatedAt: serverTimestamp(),
      });
      void emitAdminProfileActivity(
        buildProfileSnapshotFromUser(userProfile),
        buildProfileSnapshotFromUser(userProfile, {
          district,
          city,
          languages,
          interests: activities,
          ...(photoUrl ? { photoURL: photoUrl } : {}),
          ...(thumbDataUrl ? { photoThumb: thumbDataUrl } : {}),
        })
      );
      setSaveState('success');
      showToast('Listing saved!', 'success');
      setTimeout(() => setSaveState('idle'), 1500);
    } catch (err) {
      setSaveState('error');
      showToast(sanitizeErrorMessage(err), 'error');
      setTimeout(() => setSaveState('idle'), 1600);
    }
  };

  return (
    <GlassPanel className="p-5 flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <div className="w-20 h-20 rounded-full overflow-hidden liquid-glass shrink-0">
          {thumbDataUrl || photoUrl ? (
            <img src={thumbDataUrl || photoUrl} alt="Listing face" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center text-white text-xl font-bold">
              {userProfile.displayName.slice(0, 1)}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="h-11 px-4 rounded-full liquid-glass liquid-rim flex items-center gap-2 text-xs font-bold cursor-pointer">
            <UploadSimple size={16} weight="duotone" />
            Upload square face photo
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handlePhotoUpload(e.target.files[0])}
            />
          </label>
          {photoWarning && <p className="text-[11px] text-amber-600 dark:text-amber-300">{photoWarning}</p>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <select
          value={district}
          onChange={(e) => {
            setDistrict(e.target.value);
            setCity(getCitiesForDistrict(e.target.value)[0] || '');
          }}
          className="h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white bg-white/60 dark:bg-slate-900/70 outline-none"
        >
          {ALL_TN_DISTRICT_NAMES.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="h-12 rounded-2xl liquid-glass px-3 text-sm text-slate-900 dark:text-white bg-white/60 dark:bg-slate-900/70 outline-none"
        >
          {getCitiesForDistrict(district).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <input
        type="text"
        value={area}
        onChange={(e) => setArea(e.target.value)}
        placeholder="Neighbourhood / Area"
        className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
      />
      <input
        type="text"
        value={headline}
        onChange={(e) => setHeadline(e.target.value)}
        placeholder="Short vibe headline (e.g. Filter coffee & indie cinema buff)"
        className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
      />
      <textarea
        rows={3}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        placeholder="About you (strictly platonic outings)"
        className="rounded-2xl liquid-glass p-3 text-sm text-slate-900 dark:text-white outline-none"
      />

      <ElasticSlider
        label={`Hourly rate (Admin bounds: ₹${settings.minRate}–₹${settings.maxRate})`}
        value={Math.max(settings.minRate, Math.min(settings.maxRate, hourlyRate))}
        min={settings.minRate}
        max={settings.maxRate}
        step={50}
        formatValue={(v) => `${formatINR(v)}/hr`}
        onChange={setHourlyRate}
      />

      <div>
        <p className="text-xs font-bold mb-2">Activities</p>
        <div className="flex flex-wrap gap-2">
          {ACTIVITIES.map((a) => (
            <GlassButton key={a.id} variant="chip" selected={activities.includes(a.id)} onClick={() => toggleItem(activities, a.id, setActivities)}>
              {a.shortLabel}
            </GlassButton>
          ))}
        </div>
      </div>

      <div>
        <p className="text-xs font-bold mb-2">Languages</p>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((l) => (
            <GlassButton key={l} variant="chip" selected={languages.includes(l)} onClick={() => toggleItem(languages, l, setLanguages)}>
              {l}
            </GlassButton>
          ))}
        </div>
      </div>

      <div>
        <p className="text-xs font-bold mb-2">Available days</p>
        <div className="flex flex-wrap gap-2">
          {DAYS_OF_WEEK.map((d) => (
            <GlassButton key={d} variant="chip" selected={days.includes(d)} onClick={() => toggleItem(days, d, setDays)}>
              {d}
            </GlassButton>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between pt-2">
        <span className="text-sm font-extrabold">Available to customers</span>
        <button
          type="button"
          onClick={() => setAvailable((a) => !a)}
          className={`h-10 px-5 rounded-full text-xs font-extrabold cursor-pointer ${
            available ? 'bg-emerald-400 text-slate-950' : 'liquid-glass text-slate-800 dark:text-white'
          }`}
        >
          {available ? 'Live' : 'Paused'}
        </button>
      </div>

      <GlassButton fullWidth asyncState={saveState} successLabel="Saved!" onClick={handleSave}>
        Save it
      </GlassButton>
    </GlassPanel>
  );
};

export const PartnerDashboardPage: React.FC<{ userProfile: UserProfile }> = ({ userProfile }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [selectedDay, setSelectedDay] = useState(6);

  useEffect(() => {
    if (userProfile.partnerStatus !== 'approved') return;
    const unsubB = onSnapshot(
      query(collection(db, 'bookings'), where('partnerId', '==', userProfile.uid), limit(50)),
      (snap) => setBookings(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) })))
    );
    const unsubW = onSnapshot(doc(db, 'wallets', userProfile.uid), (snap) => {
      if (snap.exists()) setWallet(snap.data() as WalletData);
    });
    return () => {
      unsubB();
      unsubW();
    };
  }, [userProfile.uid, userProfile.partnerStatus]);

  if (userProfile.partnerStatus !== 'approved') {
    return (
      <EmptyState
        icon={<LockSimple size={30} weight="duotone" />}
        title="Partner Dashboard locked"
        subtitle="Complete ID verification to unlock real-time booking & earnings analytics."
      />
    );
  }

  const completed = bookings.filter((b) => b.status === 'completed').length;
  const upcoming = bookings.filter((b) => b.status === 'confirmed').length;
  const cancelled = bookings.filter((b) => b.status === 'cancelled' || b.status === 'partner_declined').length;
  const chartPoints = DAYS_OF_WEEK.map((label, idx) => ({
    label: label.slice(0, 1),
    value: bookings.filter((b) => {
      if (!b.date) return false;
      const day = new Date(b.date).getDay();
      const mapped = day === 0 ? 6 : day - 1;
      return mapped === idx && ['confirmed', 'completed'].includes(b.status);
    }).reduce((sum, b) => sum + (b.partnerEarning || 0), 0),
  }));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <GlassPanel className="p-4"><p className="text-xs text-slate-600 dark:text-white/70">Total</p><p className="text-2xl font-extrabold tabular-nums">{bookings.length}</p></GlassPanel>
        <GlassPanel className="p-4"><p className="text-xs text-slate-600 dark:text-white/70">Completed</p><p className="text-2xl font-extrabold tabular-nums text-emerald-500">{completed}</p></GlassPanel>
        <GlassPanel className="p-4"><p className="text-xs text-slate-600 dark:text-white/70">Upcoming</p><p className="text-2xl font-extrabold tabular-nums text-sky-500">{upcoming}</p></GlassPanel>
        <GlassPanel className="p-4"><p className="text-xs text-slate-600 dark:text-white/70">Cancelled</p><p className="text-2xl font-extrabold tabular-nums text-rose-500">{cancelled}</p></GlassPanel>
      </div>

      <GlassPanel strong className="p-5 flex items-center justify-between">
        <div>
          <p className="text-xs text-slate-600 dark:text-white/70">Total earned (85%)</p>
          <p className="text-3xl font-extrabold font-dot">{formatINR(wallet?.totalEarned || 0)}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-600 dark:text-white/70 flex items-center gap-1 justify-end">
            <Star size={14} weight="fill" className="text-amber-400" /> Rating
          </p>
          <p className="text-xl font-extrabold tabular-nums">
            {userProfile.ratingCount ? userProfile.ratingAvg?.toFixed(1) : 'New'}
          </p>
        </div>
      </GlassPanel>

      <GlassPanel className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-extrabold">Weekly earnings</h3>
          <span className="text-xs font-bold text-pink-500 tabular-nums">
            {formatINR(chartPoints[selectedDay]?.value || 0)}
          </span>
        </div>
        <GlassLineChart points={chartPoints} selectedIndex={selectedDay} onSelect={setSelectedDay} />
      </GlassPanel>
    </div>
  );
};

export const PartnerWalletPage: React.FC<{
  userProfile: UserProfile;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({ userProfile, showToast }) => {
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [priv, setPriv] = useState<UserPrivateInfo | null>(null);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [upiSheetOpen, setUpiSheetOpen] = useState(false);
  const [upiId, setUpiId] = useState('');
  const [upiHolder, setUpiHolder] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);

  useEffect(() => {
    if (userProfile.partnerStatus !== 'approved') return;
    const u1 = onSnapshot(doc(db, 'wallets', userProfile.uid), (snap) => {
      if (snap.exists()) setWallet(snap.data() as WalletData);
    });
    const u2 = onSnapshot(doc(db, 'users', userProfile.uid, 'private', 'info'), (snap) => {
      if (snap.exists()) {
        const d = snap.data() as UserPrivateInfo;
        setPriv(d);
        setUpiId(d.payoutUpiId || '');
        setUpiHolder(d.payoutUpiHolderName || '');
      }
    });
    const u3 = onSnapshot(
      query(collection(db, 'payout_requests'), where('partnerId', '==', userProfile.uid), limit(20)),
      (snap) => setPayouts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayoutRequest, 'id'>) })))
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [userProfile.uid, userProfile.partnerStatus]);

  if (userProfile.partnerStatus !== 'approved') {
    return (
      <EmptyState
        icon={<LockSimple size={30} weight="duotone" />}
        title="Wallet locked"
        subtitle="Complete ID verification to activate your partner wallet and UPI payouts."
      />
    );
  }

  const hasPendingPayout = payouts.some((p) => p.status === 'pending');
  const verifiedName = userProfile.verifiedName || userProfile.displayName;
  const currentMatch = priv?.payoutUpiHolderName ? matchNames(verifiedName, priv.payoutUpiHolderName) : null;

  const handleSaveUpi = async () => {
    if (savingUpi) return;
    if (hasPendingPayout) {
      showToast('Payout UPI change is locked while a payout is pending (24h hold).', 'error');
      return;
    }
    if (!isValidUpiId(upiId)) {
      showToast('Enter a valid UPI ID (e.g. name@okaxis).', 'error');
      return;
    }
    if (upiHolder.trim().length < 2) {
      showToast('Enter the exact account holder name.', 'error');
      return;
    }
    setSavingUpi(true);
    try {
      const level = matchNames(verifiedName, upiHolder);
      const history = [
        { upiId: upiId.trim(), holderName: upiHolder.trim(), changedAt: new Date().toISOString() },
        ...(priv?.payoutUpiHistory || []),
      ].slice(0, 5);

      await setDoc(
        doc(db, 'users', userProfile.uid, 'private', 'info'),
        {
          uid: userProfile.uid,
          email: priv?.email || '',
          payoutUpiId: upiId.trim(),
          payoutUpiHolderName: upiHolder.trim(),
          payoutUpiHistory: history,
          payoutUpiUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      showToast(`Payout UPI saved! Name match: ${level}.`, 'success');
      setUpiSheetOpen(false);
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setSavingUpi(false);
    }
  };

  const handleWithdraw = async () => {
    if (requestingPayout) return;
    const raw = Number(withdrawAmount || wallet?.availableBalance || 0);
    const amt = Number.isFinite(raw) ? Math.round(raw) : 0;
    if (!priv?.payoutUpiId) {
      showToast('Add your UPI first.', 'error');
      return;
    }
    if (amt <= 0 || amt > (wallet?.availableBalance || 0)) {
      showToast('Enter an amount within your available balance.', 'error');
      return;
    }
    setRequestingPayout(true);
    try {
      await addDoc(collection(db, 'payout_requests'), {
        partnerId: userProfile.uid,
        partnerName: userProfile.displayName,
        amount: amt,
        upiId: priv.payoutUpiId,
        upiHolderName: priv.payoutUpiHolderName || '',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Withdrawal requested! Admin will verify name match & pay via UPI.', 'success');
      setWithdrawAmount('');
    } catch (err) {
      showToast(sanitizeErrorMessage(err), 'error');
    } finally {
      setRequestingPayout(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Large gradient glass credit-card style wallet */}
      <div className="relative overflow-hidden rounded-[32px] p-6 text-white bg-gradient-to-br from-violet-700 via-fuchsia-600 to-pink-600 border border-white/40 shadow-2xl">
        <div className="grain-overlay absolute inset-0 pointer-events-none" />
        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-widest text-white/80 flex items-center gap-1.5">
              <Sparkle size={14} weight="duotone" /> VeloPal Wallet (85%)
            </span>
            <Wallet size={26} weight="duotone" />
          </div>
          <div>
            <p className="text-xs text-white/75">Available to withdraw</p>
            <p className="text-4xl font-bold font-dot mt-1">{formatINR(wallet?.availableBalance || 0)}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-white/25">
            <div>
              <p className="text-white/70">Pending</p>
              <p className="text-lg font-dot font-bold">{formatINR(wallet?.pendingBalance || 0)}</p>
            </div>
            <div>
              <p className="text-white/70">Total earned</p>
              <p className="text-lg font-dot font-bold">{formatINR(wallet?.totalEarned || 0)}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="text-xs flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <p className="font-bold">{priv?.payoutUpiId || 'No payout UPI set'}</p>
                {priv?.payoutUpiId && <LiquidCopy value={priv.payoutUpiId} label="Copy UPI" />}
              </div>
              {currentMatch && (
                <p className="text-amber-200 font-semibold">Name match: {currentMatch}</p>
              )}
            </div>
            <GlassButton size="sm" variant="secondary" onClick={() => setUpiSheetOpen(true)}>
              {priv?.payoutUpiId ? 'Edit UPI' : 'Add UPI'}
            </GlassButton>
          </div>
        </div>
      </div>

      <GlassPanel className="p-4 flex flex-col gap-3">
        <input
          type="number"
          value={withdrawAmount}
          onChange={(e) => setWithdrawAmount(e.target.value)}
          placeholder={`Amount (max ${formatINR(wallet?.availableBalance || 0)})`}
          className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none tabular-nums"
        />
        <GlassButton
          fullWidth
          asyncState={requestingPayout ? 'loading' : 'idle'}
          disabled={!priv?.payoutUpiId}
          disabledReason={!priv?.payoutUpiId ? 'Add your UPI first' : undefined}
          onClick={handleWithdraw}
        >
          Let&apos;s go · Request payout
        </GlassButton>
      </GlassPanel>

      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Payout history</h3>
      {payouts.length === 0 ? (
        <p className="text-xs text-slate-600 dark:text-white/65">No payout requests yet.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {payouts.map((p) => (
            <GlassPanel key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-extrabold text-slate-900 dark:text-white tabular-nums">{formatINR(p.amount)}</p>
                <p className="text-slate-600 dark:text-white/70">{p.upiId} {p.utrNumber ? `· UTR ${p.utrNumber}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                {p.utrNumber && <LiquidCopy value={p.utrNumber} label="Copy UTR" />}
                <StatusLabel
                  status={p.status}
                  tone={p.status === 'paid' ? 'success' : p.status === 'rejected' ? 'danger' : 'warning'}
                />
              </div>
            </GlassPanel>
          ))}
        </div>
      )}

      <BottomSheet open={upiSheetOpen} onClose={() => setUpiSheetOpen(false)} title="Payout UPI">
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-600 dark:text-white/75">
            Must match your verified ID name: <strong>{verifiedName}</strong>
          </p>
          <input
            type="text"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="name@okaxis"
            className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />
          <input
            type="text"
            value={upiHolder}
            onChange={(e) => setUpiHolder(e.target.value)}
            placeholder="Account holder name"
            className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />
          <GlassButton fullWidth asyncState={savingUpi ? 'loading' : 'idle'} onClick={handleSaveUpi}>
            Save it
          </GlassButton>
        </div>
      </BottomSheet>
    </div>
  );
};
