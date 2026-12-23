import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { DEFAULT_NOTIFICATION_PREFS, normalizeSoundPrefs } from './sound';
import type { NotificationPrefs, SoundPrefs, UserProfile } from '../types';

function soundCacheKey(uid: string): string {
  return `vp_sound_prefs_${uid}`;
}

/**
 * Reads the last Firestore-confirmed sound preferences for THIS specific user account.
 * Used only as an instant hydration seed while Firestore connects — never used to fake save success.
 */
export function readCachedSoundPrefs(uid?: string): SoundPrefs | null {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(soundCacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>;
    return normalizeSoundPrefs(parsed);
  } catch {
    return null;
  }
}

export function writeCachedSoundPrefs(uid: string, prefs: SoundPrefs): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(soundCacheKey(uid), JSON.stringify(normalizeSoundPrefs(prefs)));
  } catch {
    // ignore quota / private mode storage errors
  }
}

export function formatPrefsSaveError(err: unknown, label = 'sound preferences'): string {
  const code = String((err as { code?: string } | null)?.code || '');
  if (code === 'permission-denied') {
    return `Permission denied while saving ${label}. Please sign in again or contact Admin if this persists.`;
  }
  if (code === 'unauthenticated') {
    return `Your session expired. Sign in again to save ${label}.`;
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return `No internet connection. Could not save ${label}.`;
  }
  if (code === 'not-found') {
    return `Profile record not ready yet. Refresh and try saving ${label} again.`;
  }
  if (code === 'invalid-argument') {
    return `Invalid ${label} value. Please try again.`;
  }
  return `Could not save ${label}. Please check your connection and try again.`;
}

export interface PrefsSaveResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

/**
 * Permanently saves per-user notification sound preferences to Firestore (`users/{uid}.soundPrefs`).
 * - Verifies the active signed-in account matches `userProfile.uid`.
 * - Normalizes tune, volume, enabled, and vibrate fields.
 * - Uses `updateDoc` when the profile doc exists and creates a valid baseline doc via `setDoc` when missing.
 * - Updates the per-user local cache ONLY AFTER Firestore confirms the write.
 */
export async function saveUserSoundPrefs(
  userProfile: Pick<UserProfile, 'uid' | 'displayName' | 'photoURL' | 'district' | 'city'>,
  nextPrefs: Partial<SoundPrefs>
): Promise<PrefsSaveResult<SoundPrefs>> {
  const uid = (userProfile.uid || '').trim();
  const activeUser = auth.currentUser;
  if (!uid || !activeUser || activeUser.uid !== uid) {
    return {
      ok: false,
      error: 'Please sign in to save your sound preferences.',
    };
  }

  const normalized = normalizeSoundPrefs(nextPrefs);
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      await updateDoc(userRef, {
        soundPrefs: normalized,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        uid,
        displayName: (userProfile.displayName || activeUser.displayName || 'VeloPal Member').slice(0, 80),
        photoURL: (userProfile.photoURL || activeUser.photoURL || '').slice(0, 500),
        district: (userProfile.district || 'Chennai').slice(0, 60),
        city: (userProfile.city || '').slice(0, 60),
        is18Confirmed: true,
        partnerStatus: 'not_submitted',
        verifiedName: '',
        blocked: false,
        soundPrefs: normalized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    writeCachedSoundPrefs(uid, normalized);
    return { ok: true, data: normalized };
  } catch (err) {
    return {
      ok: false,
      error: formatPrefsSaveError(err, 'sound preferences'),
    };
  }
}

/**
 * Permanently saves per-user notification category preferences to Firestore (`users/{uid}.notificationPrefs`).
 */
export async function saveUserNotificationPrefs(
  userProfile: Pick<UserProfile, 'uid' | 'displayName' | 'photoURL' | 'district' | 'city'>,
  nextPrefs: Partial<NotificationPrefs>
): Promise<PrefsSaveResult<NotificationPrefs>> {
  const uid = (userProfile.uid || '').trim();
  const activeUser = auth.currentUser;
  if (!uid || !activeUser || activeUser.uid !== uid) {
    return {
      ok: false,
      error: 'Please sign in to save your notification preferences.',
    };
  }

  const normalized: NotificationPrefs = {
    ...DEFAULT_NOTIFICATION_PREFS,
    ...nextPrefs,
  };
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      await updateDoc(userRef, {
        notificationPrefs: normalized,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userRef, {
        uid,
        displayName: (userProfile.displayName || activeUser.displayName || 'VeloPal Member').slice(0, 80),
        photoURL: (userProfile.photoURL || activeUser.photoURL || '').slice(0, 500),
        district: (userProfile.district || 'Chennai').slice(0, 60),
        city: (userProfile.city || '').slice(0, 60),
        is18Confirmed: true,
        partnerStatus: 'not_submitted',
        verifiedName: '',
        blocked: false,
        notificationPrefs: normalized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return { ok: true, data: normalized };
  } catch (err) {
    return {
      ok: false,
      error: formatPrefsSaveError(err, 'notification preferences'),
    };
  }
}
