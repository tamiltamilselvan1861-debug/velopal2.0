import firebaseAppletConfig from '../../firebase-applet-config.json';

const metaEnv: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

function readClean(key: string): string {
  const raw = (metaEnv[key] || '').trim();
  return raw;
}

export function isMissingOrPlaceholder(val: string): boolean {
  if (!val) return true;
  const upper = val.trim().toUpperCase();
  return (
    upper.includes('PLACEHOLDER') ||
    upper.startsWith('MY_') ||
    upper.includes('_MY_') ||
    upper === 'MY_UPI_ID' ||
    upper === 'ADMIN@EXAMPLE.COM' ||
    upper === 'YOURUPI@OKAXIS' ||
    upper === 'YOUR_UPI@OKAXIS' ||
    upper === 'YOUR_UPI_ID' ||
    upper === 'NAME@BANK' ||
    upper === 'MERCHANT@UPI' ||
    upper === 'DEMO@UPI' ||
    upper === 'EXAMPLE@UPI' ||
    upper === 'TEST@UPI'
  );
}

export function isValidRecaptchaSiteKey(val: string): boolean {
  if (isMissingOrPlaceholder(val)) return false;
  // Standard Google reCAPTCHA v3 / Enterprise site keys are URL-safe base64-like tokens with no whitespace or code punctuation
  return /^[A-Za-z0-9_-]{20,80}$/.test(val.trim());
}

const envFirebaseApiKey = readClean('VITE_FIREBASE_API_KEY');
const envFirebaseAuthDomain = readClean('VITE_FIREBASE_AUTH_DOMAIN');
const envFirebaseProjectId = readClean('VITE_FIREBASE_PROJECT_ID');
const envFirebaseStorageBucket = readClean('VITE_FIREBASE_STORAGE_BUCKET');
const envFirebaseMessagingSenderId = readClean('VITE_FIREBASE_MESSAGING_SENDER_ID');
const envFirebaseAppId = readClean('VITE_FIREBASE_APP_ID');

// Single source of truth for Firebase config: prefers explicit VITE_* overrides,
// falls back seamlessly to provisioned firebase-applet-config.json.
export const FIREBASE_CONFIG = {
  apiKey: !isMissingOrPlaceholder(envFirebaseApiKey) ? envFirebaseApiKey : firebaseAppletConfig.apiKey,
  authDomain: !isMissingOrPlaceholder(envFirebaseAuthDomain) ? envFirebaseAuthDomain : firebaseAppletConfig.authDomain,
  projectId: !isMissingOrPlaceholder(envFirebaseProjectId) ? envFirebaseProjectId : firebaseAppletConfig.projectId,
  storageBucket: !isMissingOrPlaceholder(envFirebaseStorageBucket) ? envFirebaseStorageBucket : firebaseAppletConfig.storageBucket,
  messagingSenderId: !isMissingOrPlaceholder(envFirebaseMessagingSenderId) ? envFirebaseMessagingSenderId : firebaseAppletConfig.messagingSenderId,
  appId: !isMissingOrPlaceholder(envFirebaseAppId) ? envFirebaseAppId : firebaseAppletConfig.appId,
  firestoreDatabaseId: firebaseAppletConfig.firestoreDatabaseId,
};

const envJarvisApiKey = readClean('VITE_JARVIS_API_KEY');
const envJarvisAuthDomain = readClean('VITE_JARVIS_AUTH_DOMAIN');
const envJarvisProjectId = readClean('VITE_JARVIS_PROJECT_ID');
const envJarvisStorageBucket = readClean('VITE_JARVIS_STORAGE_BUCKET');
const envJarvisSenderId = readClean('VITE_JARVIS_MESSAGING_SENDER_ID');
const envJarvisAppId = readClean('VITE_JARVIS_APP_ID');

export const JARVIS_FIREBASE_CONFIG = {
  apiKey: !isMissingOrPlaceholder(envJarvisApiKey) ? envJarvisApiKey : '',
  authDomain: !isMissingOrPlaceholder(envJarvisAuthDomain) ? envJarvisAuthDomain : 'jarvis-63964.firebaseapp.com',
  projectId: !isMissingOrPlaceholder(envJarvisProjectId) ? envJarvisProjectId : 'jarvis-63964',
  storageBucket: !isMissingOrPlaceholder(envJarvisStorageBucket) ? envJarvisStorageBucket : 'jarvis-63964.firebasestorage.app',
  messagingSenderId: !isMissingOrPlaceholder(envJarvisSenderId) ? envJarvisSenderId : '',
  appId: !isMissingOrPlaceholder(envJarvisAppId) ? envJarvisAppId : '',
};

export const ENV_CONFIG = {
  ADMIN_EMAIL: readClean('VITE_ADMIN_EMAIL').toLowerCase(),
  UPI_ID: readClean('VITE_UPI_ID'),
  RECAPTCHA_SITE_KEY: readClean('VITE_RECAPTCHA_SITE_KEY'),
  APP_CHECK_KEY: readClean('VITE_APP_CHECK_KEY'),
  EMAILJS_SERVICE_ID: readClean('VITE_EMAILJS_SERVICE_ID'),
  EMAILJS_TEMPLATE_ID: readClean('VITE_EMAILJS_TEMPLATE_ID'),
  EMAILJS_PUBLIC_KEY: readClean('VITE_EMAILJS_PUBLIC_KEY'),
  FIREBASE_VAPID_KEY: readClean('VITE_FIREBASE_VAPID_KEY'),
} as const;

export type EnvPresence = 'present' | 'missing';

export interface EnvKeyMeta {
  key: string;
  label: string;
  required: boolean;
  status: EnvPresence;
  fixHint: string;
}

export const ENV_STATUS_MAP: Record<string, EnvPresence> = {
  VITE_FIREBASE_API_KEY: !isMissingOrPlaceholder(FIREBASE_CONFIG.apiKey) ? 'present' : 'missing',
  VITE_FIREBASE_AUTH_DOMAIN: !isMissingOrPlaceholder(FIREBASE_CONFIG.authDomain) ? 'present' : 'missing',
  VITE_FIREBASE_PROJECT_ID: !isMissingOrPlaceholder(FIREBASE_CONFIG.projectId) ? 'present' : 'missing',
  VITE_FIREBASE_STORAGE_BUCKET: !isMissingOrPlaceholder(FIREBASE_CONFIG.storageBucket) ? 'present' : 'missing',
  VITE_FIREBASE_MESSAGING_SENDER_ID: !isMissingOrPlaceholder(FIREBASE_CONFIG.messagingSenderId) ? 'present' : 'missing',
  VITE_FIREBASE_APP_ID: !isMissingOrPlaceholder(FIREBASE_CONFIG.appId) ? 'present' : 'missing',
  VITE_ADMIN_EMAIL: !isMissingOrPlaceholder(ENV_CONFIG.ADMIN_EMAIL) ? 'present' : 'missing',
  VITE_UPI_ID: !isMissingOrPlaceholder(ENV_CONFIG.UPI_ID) ? 'present' : 'missing',
  VITE_RECAPTCHA_SITE_KEY: isValidRecaptchaSiteKey(ENV_CONFIG.RECAPTCHA_SITE_KEY) ? 'present' : 'missing',
  VITE_APP_CHECK_KEY: isValidRecaptchaSiteKey(ENV_CONFIG.APP_CHECK_KEY) ? 'present' : 'missing',
  VITE_EMAILJS_SERVICE_ID: !isMissingOrPlaceholder(ENV_CONFIG.EMAILJS_SERVICE_ID) ? 'present' : 'missing',
  VITE_EMAILJS_TEMPLATE_ID: !isMissingOrPlaceholder(ENV_CONFIG.EMAILJS_TEMPLATE_ID) ? 'present' : 'missing',
  VITE_EMAILJS_PUBLIC_KEY: !isMissingOrPlaceholder(ENV_CONFIG.EMAILJS_PUBLIC_KEY) ? 'present' : 'missing',
  VITE_FIREBASE_VAPID_KEY: !isMissingOrPlaceholder(ENV_CONFIG.FIREBASE_VAPID_KEY) ? 'present' : 'missing',
};

/**
 * Returns non-secret metadata only (never returns raw key values).
 */
export function getEnvAuditList(): EnvKeyMeta[] {
  return [
    { key: 'VITE_FIREBASE_API_KEY', label: 'Firebase API key', required: true, status: ENV_STATUS_MAP.VITE_FIREBASE_API_KEY, fixHint: 'Provided by firebase-applet-config.json or Firebase Console → Project settings.' },
    { key: 'VITE_FIREBASE_AUTH_DOMAIN', label: 'Firebase Auth domain', required: true, status: ENV_STATUS_MAP.VITE_FIREBASE_AUTH_DOMAIN, fixHint: 'Copy authDomain from Firebase Console → Project settings.' },
    { key: 'VITE_FIREBASE_PROJECT_ID', label: 'Firebase Project ID', required: true, status: ENV_STATUS_MAP.VITE_FIREBASE_PROJECT_ID, fixHint: 'Copy projectId from Firebase Console → Project settings.' },
    { key: 'VITE_FIREBASE_STORAGE_BUCKET', label: 'Firebase Storage bucket', required: false, status: ENV_STATUS_MAP.VITE_FIREBASE_STORAGE_BUCKET, fixHint: 'Optional on Spark plan; Firestore base64 fallback runs automatically.' },
    { key: 'VITE_FIREBASE_MESSAGING_SENDER_ID', label: 'Firebase Sender ID', required: true, status: ENV_STATUS_MAP.VITE_FIREBASE_MESSAGING_SENDER_ID, fixHint: 'Copy messagingSenderId from Firebase Console → Project settings.' },
    { key: 'VITE_FIREBASE_APP_ID', label: 'Firebase App ID', required: true, status: ENV_STATUS_MAP.VITE_FIREBASE_APP_ID, fixHint: 'Copy appId from Firebase Console → Project settings.' },
    { key: 'VITE_ADMIN_EMAIL', label: 'Admin Google email', required: true, status: ENV_STATUS_MAP.VITE_ADMIN_EMAIL, fixHint: 'Set VITE_ADMIN_EMAIL in .env and match it in firestore.rules.' },
    { key: 'VITE_UPI_ID', label: 'Platform UPI ID', required: true, status: ENV_STATUS_MAP.VITE_UPI_ID, fixHint: 'Set a real UPI ID in VITE_UPI_ID or Admin → Settings.' },
    { key: 'VITE_RECAPTCHA_SITE_KEY', label: 'reCAPTCHA v3 site key', required: false, status: ENV_STATUS_MAP.VITE_RECAPTCHA_SITE_KEY, fixHint: 'Create a reCAPTCHA v3 key in Google Cloud / reCAPTCHA Admin.' },
    { key: 'VITE_APP_CHECK_KEY', label: 'App Check key', required: false, status: ENV_STATUS_MAP.VITE_APP_CHECK_KEY, fixHint: 'Enable App Check → Web (reCAPTCHA v3); do not enforce until tested.' },
    { key: 'VITE_EMAILJS_SERVICE_ID', label: 'EmailJS Service ID', required: false, status: ENV_STATUS_MAP.VITE_EMAILJS_SERVICE_ID, fixHint: 'Create a service in EmailJS dashboard for SOS backup alerts.' },
    { key: 'VITE_EMAILJS_TEMPLATE_ID', label: 'EmailJS Template ID', required: false, status: ENV_STATUS_MAP.VITE_EMAILJS_TEMPLATE_ID, fixHint: 'Create an email template accepting user_name, user_role, map_link, booking_info.' },
    { key: 'VITE_EMAILJS_PUBLIC_KEY', label: 'EmailJS Public Key', required: false, status: ENV_STATUS_MAP.VITE_EMAILJS_PUBLIC_KEY, fixHint: 'Copy the Public Key from EmailJS Account → API keys.' },
    { key: 'VITE_FIREBASE_VAPID_KEY', label: 'Web Push VAPID key', required: false, status: ENV_STATUS_MAP.VITE_FIREBASE_VAPID_KEY, fixHint: 'Firebase Console → Project settings → Cloud Messaging → Web Push certificates → Generate key pair.' },
  ];
}

export function isEmailJsConfigured(): boolean {
  return (
    ENV_STATUS_MAP.VITE_EMAILJS_SERVICE_ID === 'present' &&
    ENV_STATUS_MAP.VITE_EMAILJS_TEMPLATE_ID === 'present' &&
    ENV_STATUS_MAP.VITE_EMAILJS_PUBLIC_KEY === 'present'
  );
}

export function isAppCheckConfigured(): boolean {
  return ENV_STATUS_MAP.VITE_APP_CHECK_KEY === 'present';
}

export function isRecaptchaConfigured(): boolean {
  return ENV_STATUS_MAP.VITE_RECAPTCHA_SITE_KEY === 'present';
}
