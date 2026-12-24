import { deleteApp, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  sendEmailVerification,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  linkWithCredential,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  getDoc,
  setDoc,
  addDoc,
  collection,
  serverTimestamp,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import emailjs from '@emailjs/browser';
import {
  FIREBASE_CONFIG,
  ENV_CONFIG,
  isAppCheckConfigured,
  isEmailJsConfigured,
  isMissingOrPlaceholder,
} from '../constants/env';
import { sanitizeErrorMessage } from '../utils/logic';

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export const app = initializeApp(FIREBASE_CONFIG);
// Pass firestoreDatabaseId explicitly for Enterprise Firestore provisioned in AI Studio
export const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

// Optional Firebase App Check (only initialized when key is configured and non-placeholder)
export let appCheckInitialized = false;
if (typeof window !== 'undefined' && isAppCheckConfigured()) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(ENV_CONFIG.APP_CHECK_KEY),
      isTokenAutoRefreshEnabled: true,
    });
    appCheckInitialized = true;
  } catch {
    appCheckInitialized = false;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: sanitizeErrorMessage(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  const hasCoreConfig =
    !isMissingOrPlaceholder(FIREBASE_CONFIG.apiKey) &&
    !isMissingOrPlaceholder(FIREBASE_CONFIG.projectId) &&
    Boolean(FIREBASE_CONFIG.firestoreDatabaseId);
  if (!hasCoreConfig) {
    console.error('Please check your Firebase configuration.');
    return false;
  }
  try {
    await withTimeout(getDocFromServer(doc(db, 'test', 'connection')), 12000, 'Firestore connection');
    return true;
  } catch (error) {
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('client is offline')) {
        console.warn('Firestore client is temporarily offline. Will retry automatically.');
        return false;
      }
      if (msg.includes('timed out')) {
        console.warn('Firestore connection check timed out. Network may be slow.');
        return false;
      }
    }
    // Permission denied on test/connection still confirms live server connectivity
    return true;
  }
}

function normalizeEmail(val: string | null | undefined): string {
  return (val || '').trim().toLowerCase();
}

function signedInWithGoogle(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

/**
 * Single shared admin check used across the entire app.
 * Never trusts any role field stored in Firestore.
 * Requires: exact VITE_ADMIN_EMAIL match + Google provider (google.com) + emailVerified == true.
 */
export function isAdmin(user: User | null): boolean {
  if (!user) return false;
  if (isMissingOrPlaceholder(ENV_CONFIG.ADMIN_EMAIL)) return false;
  const email = normalizeEmail(user.email);
  const configuredAdmin = normalizeEmail(ENV_CONFIG.ADMIN_EMAIL);
  return (
    Boolean(email) &&
    email === configuredAdmin &&
    signedInWithGoogle(user) &&
    user.emailVerified === true
  );
}

/**
 * Alias kept for backward compatibility with existing callers.
 */
export function isAdminUser(user: User | null): boolean {
  return isAdmin(user);
}

/**
 * True when the user signed in with the admin email using a non-Google provider
 * (e.g., email link or password). Treated strictly as a normal user.
 */
export function isAdminEmailWrongProvider(user: User | null): boolean {
  if (!user) return false;
  if (isMissingOrPlaceholder(ENV_CONFIG.ADMIN_EMAIL)) return false;
  const email = normalizeEmail(user.email);
  const configuredAdmin = normalizeEmail(ENV_CONFIG.ADMIN_EMAIL);
  return Boolean(email) && email === configuredAdmin && !signedInWithGoogle(user);
}

export interface AuthStatusResult {
  state: 'loading' | 'signed_out' | 'unverified' | 'session_expired' | 'ready';
  user: User | null;
  provider: string;
  emailVerified: boolean;
  isAdmin: boolean;
  wrongProviderForAdmin: boolean;
  reason?: string;
}

export function getAuthStatus(user: User | null, authReady: boolean): AuthStatusResult {
  if (!authReady) {
    return {
      state: 'loading',
      user: null,
      provider: 'none',
      emailVerified: false,
      isAdmin: false,
      wrongProviderForAdmin: false,
    };
  }
  if (!user) {
    return {
      state: 'signed_out',
      user: null,
      provider: 'none',
      emailVerified: false,
      isAdmin: false,
      wrongProviderForAdmin: false,
      reason: 'You are not signed in',
    };
  }
  const provider = user.providerData[0]?.providerId || 'unknown';
  const isGoogle = signedInWithGoogle(user);
  const emailVerified = isGoogle || user.emailVerified;
  if (!emailVerified) {
    return {
      state: 'unverified',
      user,
      provider,
      emailVerified: false,
      isAdmin: false,
      wrongProviderForAdmin: isAdminEmailWrongProvider(user),
      reason: 'Your email is not verified yet',
    };
  }
  return {
    state: 'ready',
    user,
    provider,
    emailVerified: user.emailVerified,
    isAdmin: isAdmin(user),
    wrongProviderForAdmin: isAdminEmailWrongProvider(user),
  };
}

/**
 * Safely tests deployed Firestore rules from an isolated unauthenticated app instance
 * so we prove a non-admin cannot read payments or write partner approval status.
 */
export async function runNonAdminSecurityProbes(): Promise<{
  paymentsReadBlocked: boolean;
  paymentsReadNote: string;
  approvalWriteBlocked: boolean;
  approvalWriteNote: string;
}> {
  const probeAppName = `vp_nonadmin_probe_${Date.now()}`;
  const probeApp = initializeApp(FIREBASE_CONFIG, probeAppName);
  const probeDb = getFirestore(probeApp, FIREBASE_CONFIG.firestoreDatabaseId);
  let paymentsReadBlocked = false;
  let paymentsReadNote = '';
  let approvalWriteBlocked = false;
  let approvalWriteNote = '';

  try {
    try {
      await withTimeout(
        getDoc(doc(probeDb, 'payments', 'selfcheck_nonadmin_probe')),
        7000,
        'Non-admin payments read probe'
      );
      paymentsReadBlocked = false;
      paymentsReadNote = 'Non-admin read succeeded unexpectedly!';
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err).toLowerCase();
      paymentsReadBlocked = msg.includes('permission') || msg.includes('insufficient');
      paymentsReadNote = paymentsReadBlocked
        ? 'Blocked by Firestore rules (expected)'
        : sanitizeErrorMessage(err);
    }

    try {
      await withTimeout(
        setDoc(doc(probeDb, 'partner_verifications', 'selfcheck_nonadmin_probe'), {
          uid: 'selfcheck_nonadmin_probe',
          status: 'approved',
          livenessCode: '123456',
          district: 'Chennai',
          city: 'Anna Nagar',
          pincode: '600040',
        }),
        7000,
        'Non-admin approval write probe'
      );
      approvalWriteBlocked = false;
      approvalWriteNote = 'Non-admin approval write succeeded unexpectedly!';
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err).toLowerCase();
      approvalWriteBlocked = msg.includes('permission') || msg.includes('insufficient');
      approvalWriteNote = approvalWriteBlocked
        ? 'Blocked by Firestore rules (expected)'
        : sanitizeErrorMessage(err);
    }
  } finally {
    await deleteApp(probeApp).catch(() => {});
  }

  return {
    paymentsReadBlocked,
    paymentsReadNote,
    approvalWriteBlocked,
    approvalWriteNote,
  };
}

export async function signInWithGoogle(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const res = await signInWithPopup(auth, provider);
    return res.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

const EMAIL_LINK_STORAGE_KEY = 'emailForSignIn';

export async function sendEmailSignInLink(email: string): Promise<void> {
  const cleanEmail = email.trim();
  const actionCodeSettings = {
    url: `${window.location.origin}/?emailSignIn=1`,
    handleCodeInApp: true,
  };
  await withTimeout(sendSignInLinkToEmail(auth, cleanEmail, actionCodeSettings), 10000, 'Email sign-in link');
  try {
    window.localStorage.setItem(EMAIL_LINK_STORAGE_KEY, cleanEmail);
  } catch {
    // ignore storage errors
  }
}

export function isEmailLinkCallback(): boolean {
  if (typeof window === 'undefined') return false;
  return isSignInWithEmailLink(auth, window.location.href);
}

export function getSavedEmailForSignIn(): string {
  try {
    return window.localStorage.getItem(EMAIL_LINK_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export async function completeEmailSignInLink(email: string): Promise<User> {
  const cleanEmail = email.trim();
  const result = await signInWithEmailLink(auth, cleanEmail, window.location.href);
  try {
    window.localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
    // Clean URL params so refresh does not re-attempt expired link
    window.history.replaceState({}, document.title, window.location.pathname);
  } catch {
    // ignore
  }
  return result.user;
}

export async function linkEmailWithCurrentLink(email: string): Promise<void> {
  if (!auth.currentUser) throw new Error('No signed-in user to link.');
  const credential = EmailAuthProvider.credentialWithLink(email.trim(), window.location.href);
  await linkWithCredential(auth.currentUser, credential);
  try {
    window.localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
    window.history.replaceState({}, document.title, window.location.pathname);
  } catch {
    // ignore
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Exponential backoff helper strictly for safe reads (max 3 tries).
 * Never used for writes.
 */
export async function withReadBackoff<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = String((err as Error)?.message || '').toLowerCase();
      if (msg.includes('permission') || msg.includes('denied') || msg.includes('not-found')) {
        throw err;
      }
      if (i < tries - 1) {
        await new Promise((r) => setTimeout(r, 300 * 2 ** i));
      }
    }
  }
  throw lastErr;
}

/**
 * Anonymous sanitized error log writer for Admin Error Logs view.
 */
export async function logAppError(message: string, source: string, screen?: string): Promise<void> {
  try {
    if (!auth.currentUser) return;
    await addDoc(collection(db, 'error_logs'), {
      message: sanitizeErrorMessage(message),
      source: source.slice(0, 80),
      screen: (screen || 'unknown').slice(0, 60),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Silent fail so logging never loops
  }
}

const sentSosEmailIds = new Set<string>();

/**
 * Sends EmailJS backup SOS email if configured.
 * Strictly deduplicated: at most ONE email per alertId per session, non-blocking.
 */
export async function sendSosEmail(params: {
  alertId: string;
  userName: string;
  role: string;
  mapLink: string;
  bookingSummary?: string;
}): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  if (!isEmailJsConfigured()) {
    return { sent: false, skipped: true, error: 'EmailJS keys not configured.' };
  }
  if (params.alertId && sentSosEmailIds.has(params.alertId)) {
    return { sent: false, skipped: true };
  }
  if (params.alertId) sentSosEmailIds.add(params.alertId);
  try {
    await withTimeout(
      emailjs.send(
        ENV_CONFIG.EMAILJS_SERVICE_ID,
        ENV_CONFIG.EMAILJS_TEMPLATE_ID,
        {
          alert_type: 'SOS EMERGENCY',
          user_name: params.userName,
          user_role: params.role,
          map_link: params.mapLink,
          booking_info: params.bookingSummary || 'No active booking attached',
          timestamp: new Date().toISOString(),
        },
        { publicKey: ENV_CONFIG.EMAILJS_PUBLIC_KEY }
      ),
      8000,
      'EmailJS SOS backup'
    );
    return { sent: true };
  } catch (err) {
    if (params.alertId) sentSosEmailIds.delete(params.alertId);
    return { sent: false, error: sanitizeErrorMessage(err) };
  }
}

const sentSosEscalationEmailIds = new Set<string>();

/**
 * Sends a second EmailJS escalation alert when an SOS stays unacknowledged past 60s.
 */
export async function sendSosEscalationEmail(params: {
  alertId: string;
  userName: string;
  role: string;
  mapLink: string;
  bookingSummary?: string;
  elapsedSeconds: number;
}): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  if (!isEmailJsConfigured()) {
    return { sent: false, skipped: true, error: 'EmailJS keys not configured.' };
  }
  if (!params.alertId || sentSosEscalationEmailIds.has(params.alertId)) {
    return { sent: false, skipped: true };
  }
  sentSosEscalationEmailIds.add(params.alertId);
  try {
    await withTimeout(
      emailjs.send(
        ENV_CONFIG.EMAILJS_SERVICE_ID,
        ENV_CONFIG.EMAILJS_TEMPLATE_ID,
        {
          alert_type: `SOS ESCALATION (${params.elapsedSeconds}s UNACKNOWLEDGED)`,
          user_name: params.userName,
          user_role: params.role,
          map_link: params.mapLink,
          booking_info:
            params.bookingSummary ||
            `Unacknowledged for ${params.elapsedSeconds}s — Immediate Admin response required.`,
          timestamp: new Date().toISOString(),
        },
        { publicKey: ENV_CONFIG.EMAILJS_PUBLIC_KEY }
      ),
      8000,
      'EmailJS SOS escalation'
    );
    return { sent: true };
  } catch (err) {
    sentSosEscalationEmailIds.delete(params.alertId);
    return { sent: false, error: sanitizeErrorMessage(err) };
  }
}

export async function sendSosBackupEmail(params: {
  alertId?: string;
  userName: string;
  role: string;
  mapLink: string;
  bookingSummary?: string;
}): Promise<boolean> {
  const res = await sendSosEmail({
    alertId: params.alertId || params.mapLink,
    userName: params.userName,
    role: params.role,
    mapLink: params.mapLink,
    bookingSummary: params.bookingSummary,
  });
  return res.sent;
}

export async function sendTestEmail(): Promise<{ ok: boolean; message: string }> {
  if (!isEmailJsConfigured()) {
    return {
      ok: false,
      message: 'Set VITE_EMAILJS_SERVICE_ID, VITE_EMAILJS_TEMPLATE_ID, and VITE_EMAILJS_PUBLIC_KEY first.',
    };
  }
  try {
    await withTimeout(
      emailjs.send(
        ENV_CONFIG.EMAILJS_SERVICE_ID,
        ENV_CONFIG.EMAILJS_TEMPLATE_ID,
        {
          alert_type: 'SELF-CHECK TEST (Not an emergency)',
          user_name: 'Admin Self-check',
          user_role: 'admin',
          map_link: typeof window !== 'undefined' ? window.location.origin : 'https://velopal.app',
          booking_info: 'Automated EmailJS connectivity verification from VeloPal Self-check.',
          timestamp: new Date().toISOString(),
        },
        { publicKey: ENV_CONFIG.EMAILJS_PUBLIC_KEY }
      ),
      8000,
      'EmailJS test email'
    );
    return { ok: true, message: 'Test email dispatched via EmailJS.' };
  } catch (err) {
    return { ok: false, message: sanitizeErrorMessage(err) };
  }
}

export function getFirebaseRuntimeDebug() {
  return {
    projectId: FIREBASE_CONFIG.projectId,
    databaseId: FIREBASE_CONFIG.firestoreDatabaseId,
    authDomain: FIREBASE_CONFIG.authDomain,
    storageBucketConfigured: !isMissingOrPlaceholder(FIREBASE_CONFIG.storageBucket),
    currentDomain: typeof window !== 'undefined' ? window.location.hostname : '',
    domainAuthorized:
      typeof window !== 'undefined'
        ? window.location.hostname === 'localhost' ||
          window.location.hostname.endsWith('.run.app') ||
          window.location.hostname.endsWith('.firebaseapp.com') ||
          window.location.hostname.endsWith('.web.app')
        : false,
    appCheckActive: appCheckInitialized,
  };
}
