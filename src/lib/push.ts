import {
  doc,
  setDoc,
  deleteDoc,
  addDoc,
  collection,
  serverTimestamp,
  getDocs,
  limit,
  query,
} from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { app, db } from './firebase';
import { ENV_CONFIG, isMissingOrPlaceholder } from '../constants/env';
import type { AppNotification, PreferredLanguage } from '../types';
import { detectIsIOS } from '../hooks/usePWAInstall';

const LOCAL_TOKEN_KEY = 'vp_fcm_token_id';

export type PushEventKey =
  | 'booking_request'
  | 'payment_submitted'
  | 'payment_approved'
  | 'payment_rejected'
  | 'booking_confirmed'
  | 'partner_approved'
  | 'partner_rejected'
  | 'partner_revoked'
  | 'payout_paid'
  | 'refund_update'
  | 'chat_message'
  | 'meet_reminder_1h'
  | 'meet_reminder_15m'
  | 'live_tracking_open'
  | 'nearby_partner'
  | 'location_partner'
  | 'fun_vibe'
  | 'comeback_reminder'
  | 'sos_alert'
  | 'support_reply'
  | 'emergency_response'
  | 'test_push';

/**
 * Generates localized English / Tamil push copy with ZERO sensitive data
 * (never includes UPI IDs, ID proof details, phone numbers, or exact addresses).
 */
export function buildLocalizedPushCopy(
  event: PushEventKey,
  lang: PreferredLanguage = 'en'
): { title: string; body: string; type: AppNotification['type']; targetScreen: string } {
  const ta = lang === 'ta';
  switch (event) {
    case 'booking_request':
      return {
        title: ta ? 'புதிய புக்கிங் கோரிக்கை' : 'New booking request',
        body: ta ? 'ஒருவர் உங்களுடன் புக்கிங் செய்ய விரும்புகிறார். பயன்பாட்டை திறந்து பார்க்கவும்.' : 'Someone sent you a booking request. Open VeloPal to review.',
        type: 'booking',
        targetScreen: 'bookings',
      };
    case 'payment_submitted':
      return {
        title: ta ? 'கட்டணம் சரிபார்ப்பில் உள்ளது' : 'Payment submitted',
        body: ta ? 'புக்கிங் கட்டணம் சரிபார்ப்பிற்கு அனுப்பப்பட்டது.' : 'Payment proof was submitted for verification.',
        type: 'payment',
        targetScreen: 'admin_payments',
      };
    case 'payment_approved':
      return {
        title: ta ? 'கட்டணம் உறுதி செய்யப்பட்டது' : 'Payment approved',
        body: ta ? 'உங்கள் புக்கிங் கட்டணம் வெற்றிகரமாக சரிபார்க்கப்பட்டது.' : 'Your booking payment has been verified.',
        type: 'payment',
        targetScreen: 'bookings',
      };
    case 'payment_rejected':
      return {
        title: ta ? 'கட்டணம் நிராகரிக்கப்பட்டது' : 'Payment needs retry',
        body: ta ? 'புக்கிங் விவரங்களை திறந்து மீண்டும் கட்டண ஆதாரத்தை அனுப்பவும்.' : 'Open your booking to check the note and resubmit.',
        type: 'payment',
        targetScreen: 'bookings',
      };
    case 'booking_confirmed':
      return {
        title: ta ? 'புக்கிங் உறுதியானது!' : 'Booking confirmed!',
        body: ta ? 'உங்கள் சந்திப்பு உறுதியானது. சாட் இப்போது திறந்துள்ளது.' : 'Your meet is confirmed. Chat is now open in VeloPal.',
        type: 'booking',
        targetScreen: 'bookings',
      };
    case 'partner_approved':
      return {
        title: ta ? 'பார்ட்னர் கணக்கு அங்கீகரிக்கப்பட்டது' : 'Partner approved!',
        body: ta ? 'வாழ்த்துகள்! இப்போது உங்கள் லிஸ்டிங்கை வெளியிடலாம்.' : 'You are verified! Publish your listing to start receiving bookings.',
        type: 'partner',
        targetScreen: 'partner_dashboard',
      };
    case 'partner_rejected':
      return {
        title: ta ? 'பார்ட்னர் சரிபார்ப்பு புதுப்பிப்பு' : 'Verification needs update',
        body: ta ? 'உங்கள் சரிபார்ப்பு நிலையை திறந்து விவரங்களை சரிபார்க்கவும்.' : 'Open ID Verification to view the feedback and resubmit.',
        type: 'partner',
        targetScreen: 'partner_verification',
      };
    case 'partner_revoked':
      return {
        title: ta ? 'பார்ட்னர் அணுகல் நிறுத்தப்பட்டது' : 'Partner access paused',
        body: ta ? 'உங்கள் லிஸ்டிங் தற்காலிகமாக மறைக்கப்பட்டுள்ளது.' : 'Your partner listing has been paused by Admin.',
        type: 'partner',
        targetScreen: 'partner_verification',
      };
    case 'payout_paid':
      return {
        title: ta ? 'பணம் செலுத்தப்பட்டது' : 'Payout sent',
        body: ta ? 'உங்கள் வாலட் பணம் அனுப்பப்பட்டுவிட்டது.' : 'Your requested payout has been marked paid.',
        type: 'payment',
        targetScreen: 'partner_wallet',
      };
    case 'refund_update':
      return {
        title: ta ? 'ரீஃபண்ட் புதுப்பிப்பு' : 'Refund update',
        body: ta ? 'உங்கள் ரீஃபண்ட் கோரிக்கை புதுப்பிக்கப்பட்டது.' : 'Your refund request status has been updated.',
        type: 'refund',
        targetScreen: 'bookings',
      };
    case 'chat_message':
      return {
        title: ta ? 'புதிய செய்தி' : 'New message',
        body: ta ? 'உங்களுக்கு புதிய சாட் செய்தி வந்துள்ளது.' : 'You have a new message in VeloPal chat.',
        type: 'chat',
        targetScreen: 'chat',
      };
    case 'meet_reminder_1h':
      return {
        title: ta ? '1 மணி நேரத்தில் சந்திப்பு' : 'Meet in 1 hour',
        body: ta ? 'பாதுகாப்பாக பொது இடத்தில் சந்திக்க தயாராகுங்கள்.' : 'Get ready to meet at your planned public spot.',
        type: 'booking',
        targetScreen: 'bookings',
      };
    case 'meet_reminder_15m':
      return {
        title: ta ? '15 நிமிடத்தில் சந்திப்பு' : 'Meet in 15 minutes',
        body: ta ? 'லைவ் டிராக்கிங் இப்போது திறக்கப்பட்டுள்ளது.' : 'Live trip tracking is ready inside your booking.',
        type: 'booking',
        targetScreen: 'bookings',
      };
    case 'live_tracking_open':
      return {
        title: ta ? 'லைவ் டிராக்கிங் தயார்' : 'Live tracking open',
        body: ta ? 'நண்பர்களுடன் பாதுகாப்பாக பகிர டிராக்கிங்கை தொடங்கலாம்.' : 'You can now share live trip status for your meet.',
        type: 'system',
        targetScreen: 'bookings',
      };
    case 'nearby_partner':
      return {
        title: ta ? 'உங்கள் அருகில் புதிய பார்ட்னர்!' : 'Hey! A new partner just joined near you!',
        body: ta ? 'இப்போது இணைந்து பேச புதிய தோழர் தயாராக உள்ளார்.' : 'Someone new is waiting to connect!',
        type: 'partner',
        targetScreen: 'home',
      };
    case 'location_partner':
      return {
        title: ta ? 'உங்கள் பகுதியில் புதிய பார்ட்னர்கள்!' : 'New partners are joining around your location!',
        body: ta ? 'உங்கள் அடுத்த சுவாரஸ்யமான சந்திப்பு அருகில் இருக்கலாம்.' : 'Your next fun connection might be nearby!',
        type: 'partner',
        targetScreen: 'home',
      };
    case 'fun_vibe':
      return {
        title: ta ? 'இன்று புதிய இணைப்புக்கு தயாரா?' : 'Your next fun connection might be nearby!',
        body: ta ? 'உங்கள் நகரத்தில் இப்போது யார் இருக்கிறார்கள் என பாருங்கள்!' : 'Someone new is waiting to connect!',
        type: 'system',
        targetScreen: 'home',
      };
    case 'comeback_reminder':
      return {
        title: ta ? 'VeloPal உங்களை மிஸ் செய்கிறது!' : "Hey! VeloPal misses your visits. Come check what's new!",
        body: ta ? 'உங்கள் பகுதியில் புதிய பார்ட்னர்களும் நிகழ்வுகளும் வந்துள்ளன.' : 'New partners and activities are waiting in your city.',
        type: 'system',
        targetScreen: 'home',
      };
    case 'sos_alert':
      return {
        title: ta ? 'அவசர SOS எச்சரிக்கை' : 'EMERGENCY SOS',
        body: ta ? 'உடனே நிர்வாக பேனலை திறக்கவும்.' : 'Immediate safety alert triggered. Open Admin Panel now.',
        type: 'sos',
        targetScreen: 'admin_sos_reports',
      };
    case 'support_reply':
      return {
        title: ta ? 'சப்போர்ட் குழு பதில்' : 'Support update',
        body: ta ? 'உங்கள் உதவி டிக்கெட்டிற்கு புதிய பதில் வந்துள்ளது.' : 'VeloPal Support replied to your ticket.',
        type: 'support',
        targetScreen: 'support',
      };
    case 'emergency_response':
      return {
        title: ta ? 'அவசர உதவி பதில்' : 'Emergency Desk response',
        body: ta ? 'உங்கள் பாதுகாப்பு கோரிக்கைக்கு நிர்வாகம் பதிலளித்துள்ளது.' : 'VeloPal Admin responded to your emergency help request.',
        type: 'sos',
        targetScreen: 'emergency',
      };
    case 'test_push':
    default:
      return {
        title: ta ? 'VeloPal சோதனை அறிவிப்பு' : 'VeloPal test alert',
        body: ta ? 'வணக்கம்! அறிவிப்புகளும் ஒலியும் நன்றாக இயங்குகின்றன.' : 'Pop-pop-ding! Your notifications & cute sound are working.',
        type: 'system',
        targetScreen: 'notifications',
      };
  }
}

export async function registerServiceWorkers(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch {
    return null;
  }
}

export async function getRegisteredSwStatus(): Promise<{ registered: boolean; scope?: string }> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { registered: false };
  }
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const active = regs.find((r) => r.active || r.waiting || r.installing);
    return active ? { registered: true, scope: active.scope } : { registered: false };
  } catch {
    return { registered: false };
  }
}

function getCurrentPlatform(): 'android' | 'ios' | 'desktop' | 'web' {
  if (detectIsIOS()) return 'ios';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Android/i.test(ua)) return 'android';
  if (/Win|Mac|Linux/i.test(ua)) return 'desktop';
  return 'web';
}

function tokenToDocId(token: string): string {
  // Deterministic safe Firestore ID derived from FCM token suffix/hash
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `dev_${(hash >>> 0).toString(36)}_${token.slice(-12).replace(/[^a-zA-Z0-9]/g, 'x')}`;
}

export async function requestAndSaveFcmToken(uid: string): Promise<{ ok: boolean; tokenId?: string; reason?: string }> {
  if (typeof Notification === 'undefined') {
    return { ok: false, reason: 'Notifications are not supported in this browser.' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'Notification permission is not granted yet.' };
  }
  if (isMissingOrPlaceholder(ENV_CONFIG.FIREBASE_VAPID_KEY)) {
    return { ok: false, reason: 'VAPID key not configured yet (in-app alerts remain active).' };
  }
  try {
    const supported = await isSupported();
    if (!supported) return { ok: false, reason: 'FCM push is unavailable in this browser.' };
    const reg = (await registerServiceWorkers()) || (await navigator.serviceWorker.ready);
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: ENV_CONFIG.FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: reg,
    });
    if (!token) return { ok: false, reason: 'Could not obtain a push token.' };

    const tokenId = tokenToDocId(token);
    await setDoc(
      doc(db, 'users', uid, 'devices', tokenId),
      {
        token,
        platform: getCurrentPlatform(),
        createdAt: serverTimestamp(),
        lastSeen: serverTimestamp(),
      },
      { merge: true }
    );
    try {
      localStorage.setItem(LOCAL_TOKEN_KEY, tokenId);
    } catch {
      // ignore
    }
    return { ok: true, tokenId };
  } catch {
    return { ok: false, reason: 'Could not register push token right now.' };
  }
}

export async function refreshFcmToken(uid: string): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (isMissingOrPlaceholder(ENV_CONFIG.FIREBASE_VAPID_KEY)) return;
  try {
    await requestAndSaveFcmToken(uid);
  } catch {
    // non-fatal
  }
}

export async function deleteFcmTokenOnSignOut(uid: string | undefined): Promise<void> {
  if (!uid) return;
  try {
    const tokenId = localStorage.getItem(LOCAL_TOKEN_KEY);
    if (tokenId) {
      await deleteDoc(doc(db, 'users', uid, 'devices', tokenId));
      localStorage.removeItem(LOCAL_TOKEN_KEY);
    }
  } catch {
    // ignore cleanup errors during sign-out
  }
}

export async function hasSavedDeviceToken(uid: string): Promise<boolean> {
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'devices'), limit(1)));
    return !snap.empty;
  } catch {
    return false;
  }
}

export async function setupForegroundMessageListener(
  onMessageReceived: (payload: { title: string; body: string; type?: string; targetScreen?: string }) => void
): Promise<() => void> {
  try {
    const supported = await isSupported();
    if (!supported) return () => {};
    const messaging = getMessaging(app);
    return onMessage(messaging, (payload) => {
      onMessageReceived({
        title: payload.notification?.title || String(payload.data?.title || 'VeloPal'),
        body: payload.notification?.body || String(payload.data?.body || ''),
        type: String(payload.data?.type || 'system'),
        targetScreen: String(payload.data?.targetScreen || 'notifications'),
      });
    });
  } catch {
    return () => {};
  }
}

export async function showSystemNotification(
  title: string,
  body: string,
  options?: { tag?: string; isSos?: boolean; targetScreen?: string; targetId?: string }
): Promise<boolean> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const tag = options?.tag || (options?.isSos ? 'vp-sos' : 'vp-general');
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/badge-96.png',
          tag,
          requireInteraction: Boolean(options?.isSos),
          data: {
            targetScreen: options?.targetScreen || 'notifications',
            targetId: options?.targetId || '',
            type: options?.isSos ? 'sos' : 'system',
          },
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/icons/icon-192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}

export async function createAppNotification(params: {
  userId: string;
  event: PushEventKey;
  lang?: PreferredLanguage;
  targetId?: string;
  customTitle?: string;
  customBody?: string;
}): Promise<void> {
  const copy = buildLocalizedPushCopy(params.event, params.lang || 'en');
  try {
    await addDoc(collection(db, 'notifications'), {
      userId: params.userId,
      title: params.customTitle || copy.title,
      body: params.customBody || copy.body,
      type: copy.type,
      targetScreen: copy.targetScreen,
      targetId: params.targetId || '',
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: never block user flows if notification doc creation fails
  }
}
