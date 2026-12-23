import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Camera,
  Image as ImageIcon,
  LockSimple,
  WarningCircle,
  CheckCircle,
  Translate,
  PhoneCall,
} from '@phosphor-icons/react';
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { uploadImageWithFallback } from '../../lib/storageFallback';
import { buildProfileSnapshotFromUser, emitAdminProfileActivity } from '../../lib/profileActivity';
import { compressImage, stopMediaStream } from '../../utils/media';
import {
  computeProfileCompleteness,
  hashPhoneKey,
  isAtLeast18,
  isValidIndianPhone,
  normalizePhoneNumber,
  sanitizeErrorMessage,
  sanitizeProfileUpdatePayload,
} from '../../utils/logic';
import { ACTIVITIES, LANGUAGES } from '../../constants/config';
import { TAMIL_NADU_DISTRICTS } from '../../constants/tamilNadu';
import type { PreferredLanguage, UserProfile } from '../../types';
import { BottomSheet, GlassPanel } from '../glass/GlassUI';
import { GlassButton } from '../glass/GlassButton';
import { GlassDropdown } from '../glass/AdminPrimitives';

const GENDER_OPTIONS = ['', 'Woman', 'Man', 'Non-binary', 'Prefer not to say'];

export const EditProfilePage: React.FC<{
  userProfile: UserProfile;
  showToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onBack: () => void;
  onOpenSettings: () => void;
}> = ({ userProfile, showToast, onBack, onOpenSettings }) => {
  const isApprovedPartner = userProfile.partnerStatus === 'approved';
  const [displayName, setDisplayName] = useState(userProfile.displayName || '');
  const [phone, setPhone] = useState(userProfile.phone || '');
  const [dob, setDob] = useState(userProfile.dob || '');
  const [gender, setGender] = useState(userProfile.gender || '');
  const [district, setDistrict] = useState(userProfile.district || 'Chennai');
  const [city, setCity] = useState(userProfile.city || '');
  const [bio, setBio] = useState(userProfile.bio || '');
  const [languages, setLanguages] = useState<string[]>(userProfile.languages || ['Tamil', 'English']);
  const [interests, setInterests] = useState<string[]>(userProfile.interests || []);
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    userProfile.preferredLanguage || 'en'
  );
  const [ecName, setEcName] = useState(userProfile.emergencyContact?.name || '');
  const [ecPhone, setEcPhone] = useState(userProfile.emergencyContact?.phone || '');
  const [ecRelation, setEcRelation] = useState(userProfile.emergencyContact?.relation || 'Family');
  const [photoPreview, setPhotoPreview] = useState(userProfile.photoThumb || userProfile.photoURL || '');
  const [pendingPhotoBlob, setPendingPhotoBlob] = useState<Blob | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'loading' | 'success'>('idle');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [cameraOpen, setCameraOpen] = useState(false);
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastSyncedUidRef = useRef<string>(userProfile.uid);

  const cityList = useMemo(() => {
    const found = TAMIL_NADU_DISTRICTS.find((d) => d.district === district);
    return found ? found.cities : [];
  }, [district]);

  const initialSnapshot = useMemo(
    () =>
      JSON.stringify({
        displayName: userProfile.displayName || '',
        phone: userProfile.phone || '',
        dob: userProfile.dob || '',
        gender: userProfile.gender || '',
        district: userProfile.district || 'Chennai',
        city: userProfile.city || '',
        bio: userProfile.bio || '',
        languages: userProfile.languages || ['Tamil', 'English'],
        interests: userProfile.interests || [],
        preferredLanguage: userProfile.preferredLanguage || 'en',
        ecName: userProfile.emergencyContact?.name || '',
        ecPhone: userProfile.emergencyContact?.phone || '',
        ecRelation: userProfile.emergencyContact?.relation || 'Family',
      }),
    [userProfile]
  );

  // Sync form state cleanly when switching accounts or reopening after save
  useEffect(() => {
    if (lastSyncedUidRef.current !== userProfile.uid) {
      lastSyncedUidRef.current = userProfile.uid;
      setDisplayName(userProfile.displayName || '');
      setPhone(userProfile.phone || '');
      setDob(userProfile.dob || '');
      setGender(userProfile.gender || '');
      setDistrict(userProfile.district || 'Chennai');
      setCity(userProfile.city || '');
      setBio(userProfile.bio || '');
      setLanguages(userProfile.languages || ['Tamil', 'English']);
      setInterests(userProfile.interests || []);
      setPreferredLanguage(userProfile.preferredLanguage || 'en');
      setEcName(userProfile.emergencyContact?.name || '');
      setEcPhone(userProfile.emergencyContact?.phone || '');
      setEcRelation(userProfile.emergencyContact?.relation || 'Family');
      setPhotoPreview(userProfile.photoThumb || userProfile.photoURL || '');
      setPendingPhotoBlob(null);
    } else if (!pendingPhotoBlob) {
      const nextImg = userProfile.photoThumb || userProfile.photoURL || '';
      if (nextImg && !photoPreview) setPhotoPreview(nextImg);
    }
  }, [userProfile, pendingPhotoBlob, photoPreview]);

  const isDirty =
    Boolean(pendingPhotoBlob) ||
    JSON.stringify({
      displayName,
      phone,
      dob,
      gender,
      district,
      city,
      bio,
      languages,
      interests,
      preferredLanguage,
      ecName,
      ecPhone,
      ecRelation,
    }) !== initialSnapshot;

  const completeness = computeProfileCompleteness({
    displayName,
    photoURL: photoPreview,
    photoThumb: photoPreview,
    phone,
    dob,
    district,
    city,
    bio,
    languages,
    interests,
    emergencyContact: { name: ecName, phone: ecPhone },
  });

  const handleToggleLanguage = (lang: string) => {
    setLanguages((prev) =>
      prev.includes(lang) ? (prev.length > 1 ? prev.filter((l) => l !== lang) : prev) : [...prev, lang]
    );
  };

  const handleToggleInterest = (interestId: string) => {
    setInterests((prev) =>
      prev.includes(interestId) ? prev.filter((i) => i !== interestId) : [...prev, interestId].slice(0, 20)
    );
  };

  const stopCamera = () => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
  };

  const openSelfieCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Camera is unavailable here. Pick a gallery photo instead.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      stopCamera();
      showToast('Camera blocked. Allow Camera in Permissions or pick from gallery.', 'error');
    }
  };

  const captureSelfie = () => {
    const v = videoRef.current;
    if (!v) return;
    const size = Math.min(v.videoWidth || 480, v.videoHeight || 480);
    const sx = Math.max(0, ((v.videoWidth || size) - size) / 2);
    const sy = Math.max(0, ((v.videoHeight || size) - size) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(v, sx, sy, size, size, 0, 0, 400, 400);
      canvas.toBlob(
        (blob) => {
          if (blob) {
            setPendingPhotoBlob(blob);
            setPhotoPreview(canvas.toDataURL('image/jpeg', 0.85));
          }
          stopCamera();
          setCameraOpen(false);
        },
        'image/jpeg',
        0.86
      );
    } else {
      stopCamera();
      setCameraOpen(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const cropped = await compressImage(file, { maxDim: 400, maxBytes: 120_000, squareCrop: true });
      setPhotoPreview(cropped.dataUrl);
      setPendingPhotoBlob(file);
    } catch {
      showToast('Could not read that image. Try a JPEG or PNG.', 'error');
    }
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!isApprovedPartner && displayName.trim().length < 2) {
      next.displayName = 'Enter at least 2 characters.';
    }
    if (phone.trim() && !isValidIndianPhone(phone)) {
      next.phone = 'Enter a valid 10-digit Indian mobile number.';
    }
    if (dob.trim()) {
      const ageCheck = isAtLeast18(dob);
      if (!ageCheck.ok) {
        next.dob = ageCheck.age > 0 && ageCheck.age < 18 ? 'You must be 18 or older to use VeloPal.' : 'Enter a valid date of birth.';
      }
    }
    if (!district) next.district = 'Select a Tamil Nadu district.';
    if (!city) next.city = 'Select a city in your district.';
    if (bio.trim().length > 260) next.bio = 'Keep bio under 260 characters.';
    if (ecPhone.trim() && !isValidIndianPhone(ecPhone)) {
      next.ecPhone = 'Enter a valid 10-digit emergency number.';
    }
    if (ecName.trim() && !ecPhone.trim()) {
      next.ecPhone = 'Add a phone number for your emergency contact.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) {
      showToast('Please fix the highlighted fields.', 'error');
      return;
    }
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userProfile.uid) {
      showToast('Please sign in again to save your profile.', 'error');
      return;
    }

    setSaveState('loading');
    try {
      const cleanPhone = phone.trim() ? normalizePhoneNumber(phone) : '';
      const newPhoneHash = cleanPhone ? hashPhoneKey(cleanPhone) : '';
      const oldPhoneHash = userProfile.phoneHash || '';

      // Enforce unique phone number across users using privacy-safe phone_index collection
      let phoneIndexWritable = true;
      if (newPhoneHash && newPhoneHash !== oldPhoneHash) {
        try {
          const idxSnap = await getDoc(doc(db, 'phone_index', newPhoneHash));
          if (idxSnap.exists() && idxSnap.data()?.uid !== userProfile.uid) {
            setErrors((prev) => ({ ...prev, phone: 'This phone number is already used by another account.' }));
            setSaveState('idle');
            showToast('Phone number already in use.', 'error');
            return;
          }
        } catch {
          // Do not block profile save if phone_index lookup is transiently unavailable or restricted
          phoneIndexWritable = false;
        }
      }

      // Photo upload (Storage first, Firestore inline thumb fallback on Spark plan)
      let nextPhotoUrl = userProfile.photoURL || '';
      let nextPhotoThumb = userProfile.photoThumb || '';
      if (pendingPhotoBlob) {
        try {
          const uploaded = await uploadImageWithFallback({
            storagePath: `users/${userProfile.uid}/avatar.jpg`,
            file: pendingPhotoBlob,
            maxDim: 360,
            maxBytes: 90_000,
            squareCrop: true,
          });
          if (uploaded.storageType === 'storage' && uploaded.url && uploaded.url.length <= 500) {
            nextPhotoUrl = uploaded.url;
          }
        } catch {
          // Ignore Storage upload failures; inline thumbnail fallback saves inside Firestore
        }

        let thumb = await compressImage(pendingPhotoBlob, {
          maxDim: 120,
          maxBytes: 12_000,
          squareCrop: true,
        });
        if (thumb.dataUrl.length > 24_500) {
          thumb = await compressImage(pendingPhotoBlob, {
            maxDim: 96,
            maxBytes: 8_000,
            squareCrop: true,
          });
        }
        nextPhotoThumb = thumb.dataUrl.length <= 25_000 ? thumb.dataUrl : '';
      }

      const finalName = isApprovedPartner
        ? userProfile.verifiedName || userProfile.displayName
        : displayName.trim();

      const sanitized = sanitizeProfileUpdatePayload({
        displayName: finalName,
        photoURL: nextPhotoUrl,
        photoThumb: nextPhotoThumb,
        phone: cleanPhone,
        phoneHash: newPhoneHash,
        dob: dob.trim(),
        gender,
        district,
        city,
        bio: bio.trim(),
        languages,
        interests,
        preferredLanguage,
        emergencyContact:
          ecName.trim() || ecPhone.trim()
            ? { name: ecName.trim(), phone: ecPhone.trim(), relation: ecRelation.trim() || 'Family' }
            : null,
      });

      const userRef = doc(db, 'users', userProfile.uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        await updateDoc(userRef, {
          ...sanitized,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(userRef, {
          uid: userProfile.uid,
          is18Confirmed: true,
          partnerStatus: 'not_submitted',
          verifiedName: '',
          blocked: false,
          ratingAvg: 0,
          ratingCount: 0,
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Safely sync phone_index outside the profile write so a missing/stale index doc never blocks saving
      if (phoneIndexWritable && newPhoneHash && newPhoneHash !== oldPhoneHash) {
        await setDoc(doc(db, 'phone_index', newPhoneHash), {
          uid: userProfile.uid,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      if (oldPhoneHash && oldPhoneHash !== newPhoneHash) {
        try {
          const oldSnap = await getDoc(doc(db, 'phone_index', oldPhoneHash));
          if (oldSnap.exists() && oldSnap.data()?.uid === userProfile.uid) {
            await deleteDoc(doc(db, 'phone_index', oldPhoneHash));
          }
        } catch {
          // Non-fatal cleanup
        }
      }

      // Emit real-time admin profile activity notification (deduplicated against backend trigger)
      void emitAdminProfileActivity(
        buildProfileSnapshotFromUser(userProfile),
        buildProfileSnapshotFromUser(userProfile, {
          displayName: sanitized.displayName,
          photoURL: sanitized.photoURL,
          photoThumb: sanitized.photoThumb,
          phone: sanitized.phone,
          dob: sanitized.dob,
          gender: sanitized.gender,
          district: sanitized.district,
          city: sanitized.city,
          bio: sanitized.bio,
          languages: sanitized.languages,
          interests: sanitized.interests,
          preferredLanguage: sanitized.preferredLanguage,
          emergencyContact: sanitized.emergencyContact,
        })
      );

      // Mirror private phone copy (include email required by private doc rules if creating fresh)
      if (activeUser.email || userSnap.exists()) {
        await setDoc(
          doc(db, 'users', userProfile.uid, 'private', 'info'),
          {
            uid: userProfile.uid,
            email: (activeUser.email || '').slice(0, 160),
            phone: sanitized.phone,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      }

      // Sync approved partner listing city/photo/interests if applicable
      if (isApprovedPartner) {
        await updateDoc(doc(db, 'partners', userProfile.uid), {
          district: sanitized.district,
          city: sanitized.city,
          languages: sanitized.languages,
          interests: sanitized.interests,
          ...(sanitized.photoThumb ? { thumbDataUrl: sanitized.photoThumb } : {}),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      setPendingPhotoBlob(null);
      setPhotoPreview(sanitized.photoThumb || sanitized.photoURL || '');
      setSaveState('success');
      showToast('Profile saved!', 'success');
      setTimeout(() => setSaveState('idle'), 1600);
    } catch (err) {
      setSaveState('idle');
      showToast(sanitizeErrorMessage(err), 'error');
    }
  };

  const handleAttemptBack = () => {
    if (isDirty) {
      setLeavePromptOpen(true);
    } else {
      onBack();
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Completeness bar */}
      <GlassPanel strong glint className="p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white">Profile completeness</p>
            <p className="text-[11px] text-slate-600 dark:text-white/70">
              {completeness.percent === 100
                ? 'All set! Your profile looks great.'
                : `Add: ${completeness.missing.slice(0, 3).join(', ')}`}
            </p>
          </div>
          <span className="text-lg font-extrabold font-['Silkscreen'] text-pink-500 dark:text-cyan-300 tabular-nums">
            {completeness.percent}%
          </span>
        </div>
        <div className="h-2.5 rounded-full bg-white/25 dark:bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-pink-500 via-violet-500 to-cyan-400 transition-all duration-300"
            style={{ width: `${completeness.percent}%` }}
          />
        </div>
      </GlassPanel>

      {/* Photo picker */}
      <GlassPanel className="p-5 flex flex-col sm:flex-row items-center gap-4">
        <div className="relative w-24 h-24 rounded-full overflow-hidden border-2 border-white/50 bg-gradient-to-br from-pink-500 to-violet-600 flex items-center justify-center text-white text-3xl font-extrabold shrink-0">
          {photoPreview ? (
            <img src={photoPreview} alt="Profile preview" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          ) : (
            (displayName || 'V').slice(0, 1)
          )}
        </div>
        <div className="flex flex-col gap-2 items-center sm:items-start text-center sm:text-left">
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">Profile photo</p>
          <p className="text-xs text-slate-600 dark:text-white/70">
            Square-cropped and compressed automatically for fast loading.
          </p>
          <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
            <GlassButton size="sm" variant="secondary" onClick={openSelfieCamera}>
              <Camera size={15} weight="duotone" /> Selfie
            </GlassButton>
            <GlassButton size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
              <ImageIcon size={15} weight="duotone" /> Gallery
            </GlassButton>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFilePick} />
          </div>
        </div>
      </GlassPanel>

      {/* Core details */}
      <GlassPanel className="p-5 flex flex-col gap-4">
        <div>
          <label className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-white mb-1.5">
            Full name
            {isApprovedPartner && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                <LockSimple size={12} weight="bold" /> Locked to verified ID
              </span>
            )}
          </label>
          <input
            type="text"
            value={isApprovedPartner ? userProfile.verifiedName || displayName : displayName}
            disabled={isApprovedPartner}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your full name"
            className="w-full h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none disabled:opacity-65"
          />
          {errors.displayName && <FieldError text={errors.displayName} />}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-1.5 block">
              Phone number (unique)
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile number"
              className="w-full h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
            />
            {errors.phone && <FieldError text={errors.phone} />}
          </div>
          <div>
            <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-1.5 block">
              Date of birth (18+)
            </label>
            <input
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="w-full h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
            />
            {errors.dob && <FieldError text={errors.dob} />}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-1.5 block">
              District (Tamil Nadu)
            </label>
            <GlassDropdown
              value={district}
              onChange={(val) => {
                setDistrict(val);
                setCity('');
              }}
              placeholder="Select district"
              options={TAMIL_NADU_DISTRICTS.map((d) => ({ value: d.district, label: d.district }))}
            />
            {errors.district && <FieldError text={errors.district} />}
          </div>
          <div>
            <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-1.5 block">City</label>
            <GlassDropdown
              value={city}
              onChange={setCity}
              placeholder="Select city"
              options={cityList.map((c) => ({ value: c, label: c }))}
            />
            {errors.city && <FieldError text={errors.city} />}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-1.5 block">
              Gender (optional)
            </label>
            <GlassDropdown
              value={gender}
              onChange={setGender}
              placeholder="Prefer not to say"
              options={GENDER_OPTIONS.map((g) => ({ value: g, label: g || 'Not specified' }))}
            />
          </div>
          <div>
            <label className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-white mb-1.5">
              <Translate size={14} weight="duotone" /> Notification language
            </label>
            <div className="grid grid-cols-2 p-1 rounded-full liquid-glass">
              {([
                { id: 'en', label: 'English' },
                { id: 'ta', label: 'தமிழ்' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreferredLanguage(opt.id)}
                  className={`h-9 rounded-full text-xs font-extrabold cursor-pointer transition-all ${
                    preferredLanguage === opt.id
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-700 dark:text-white/75'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-1.5 block">
            Short bio ({bio.length}/260)
          </label>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={3}
            maxLength={260}
            placeholder="Share a quick intro, favorite spots, or platonic hangout vibes…"
            className="w-full rounded-2xl liquid-glass p-4 text-sm text-slate-900 dark:text-white outline-none resize-none"
          />
          {errors.bio && <FieldError text={errors.bio} />}
        </div>

        <div>
          <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-2 block">Languages</label>
          <div className="flex flex-wrap gap-2">
            {LANGUAGES.map((lang) => {
              const active = languages.includes(lang);
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => handleToggleLanguage(lang)}
                  className={`h-10 px-4 rounded-full text-xs font-extrabold transition-all cursor-pointer border ${
                    active
                      ? 'bg-white text-slate-950 border-white shadow-sm'
                      : 'liquid-glass text-slate-800 dark:text-white/80 border-white/20'
                  }`}
                >
                  {active && <CheckCircle size={13} weight="fill" className="inline mr-1 text-emerald-500" />}
                  {lang}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="text-xs font-extrabold text-slate-800 dark:text-white mb-2 block">Interests</label>
          <div className="flex flex-wrap gap-2">
            {ACTIVITIES.map((act) => {
              const active = interests.includes(act.label) || interests.includes(act.id);
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => handleToggleInterest(act.label)}
                  className={`h-10 px-4 rounded-full text-xs font-extrabold transition-all cursor-pointer border ${
                    active
                      ? 'bg-white text-slate-950 border-white shadow-sm'
                      : 'liquid-glass text-slate-800 dark:text-white/80 border-white/20'
                  }`}
                >
                  {active && <CheckCircle size={13} weight="fill" className="inline mr-1 text-emerald-500" />}
                  {act.label}
                </button>
              );
            })}
          </div>
        </div>
      </GlassPanel>

      {/* Emergency Contact */}
      <GlassPanel className="p-5 flex flex-col gap-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <PhoneCall size={18} weight="duotone" className="text-rose-500" /> Emergency contact
        </h3>
        <div className="grid sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={ecName}
            onChange={(e) => setEcName(e.target.value)}
            placeholder="Contact name"
            className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />
          <div>
            <input
              type="tel"
              value={ecPhone}
              onChange={(e) => setEcPhone(e.target.value)}
              placeholder="Phone number"
              className="w-full h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
            />
            {errors.ecPhone && <FieldError text={errors.ecPhone} />}
          </div>
          <input
            type="text"
            value={ecRelation}
            onChange={(e) => setEcRelation(e.target.value)}
            placeholder="Relation"
            className="h-12 rounded-2xl liquid-glass px-4 text-sm text-slate-900 dark:text-white outline-none"
          />
        </div>
      </GlassPanel>

      <div className="flex flex-col sm:flex-row gap-2.5">
        <GlassButton fullWidth asyncState={saveState} successLabel="Saved!" onClick={handleSave}>
          Save profile
        </GlassButton>
        <GlassButton variant="secondary" onClick={onOpenSettings}>
          Notification prefs
        </GlassButton>
        <GlassButton variant="secondary" onClick={handleAttemptBack}>
          Back
        </GlassButton>
      </div>

      {/* Selfie crop modal */}
      <BottomSheet
        open={cameraOpen}
        onClose={() => {
          stopCamera();
          setCameraOpen(false);
        }}
        title="Take a square selfie"
      >
        <div className="flex flex-col gap-4 items-center">
          <div className="w-64 h-64 rounded-full overflow-hidden border-4 border-white/40 bg-black">
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
          </div>
          <div className="flex gap-3 w-full">
            <GlassButton fullWidth onClick={captureSelfie}>
              <Camera size={16} weight="duotone" /> Capture
            </GlassButton>
            <GlassButton
              variant="secondary"
              onClick={() => {
                stopCamera();
                setCameraOpen(false);
              }}
            >
              Cancel
            </GlassButton>
          </div>
        </div>
      </BottomSheet>

      {/* Unsaved changes confirmation */}
      <BottomSheet open={leavePromptOpen} onClose={() => setLeavePromptOpen(false)} title="Unsaved changes">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-700 dark:text-white/80">
            You have unsaved edits on your profile. Discard them and leave?
          </p>
          <div className="flex gap-3">
            <GlassButton variant="secondary" fullWidth onClick={() => setLeavePromptOpen(false)}>
              Keep editing
            </GlassButton>
            <GlassButton
              variant="danger"
              fullWidth
              onClick={() => {
                setLeavePromptOpen(false);
                onBack();
              }}
            >
              Discard
            </GlassButton>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};

const FieldError: React.FC<{ text: string }> = ({ text }) => (
  <p className="text-[11px] font-bold text-rose-500 mt-1 flex items-center gap-1">
    <WarningCircle size={13} weight="fill" /> {text}
  </p>
);
