import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { collection, getDocs, getFirestore, type Firestore } from 'firebase/firestore';
import { JARVIS_FIREBASE_CONFIG } from '../constants/env';
import {
  isValidUtr,
  verifyUtrAcrossPaymentDocs,
  type JarvisPaymentDocLike,
} from '../utils/logic';

let jarvisAppInstance: FirebaseApp | null = null;
let jarvisDbInstance: Firestore | null = null;

function getJarvisFirestore(): Firestore | null {
  if (!JARVIS_FIREBASE_CONFIG.apiKey || !JARVIS_FIREBASE_CONFIG.projectId) {
    return null;
  }
  if (jarvisDbInstance) return jarvisDbInstance;
  const appName = 'jarvis-payments';
  const existing = getApps().find((a) => a.name === appName);
  jarvisAppInstance =
    existing ||
    initializeApp(
      {
        apiKey: JARVIS_FIREBASE_CONFIG.apiKey,
        authDomain: JARVIS_FIREBASE_CONFIG.authDomain,
        projectId: JARVIS_FIREBASE_CONFIG.projectId,
        storageBucket: JARVIS_FIREBASE_CONFIG.storageBucket,
        messagingSenderId: JARVIS_FIREBASE_CONFIG.messagingSenderId || undefined,
        appId: JARVIS_FIREBASE_CONFIG.appId || undefined,
      },
      appName
    );
  jarvisDbInstance = getFirestore(jarvisAppInstance);
  return jarvisDbInstance;
}

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
};

function decodeRestFields(fields: Record<string, FirestoreRestValue> | undefined): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!v || typeof v !== 'object') continue;
    if (typeof v.stringValue === 'string') out[k] = v.stringValue;
    else if (typeof v.integerValue === 'string') out[k] = Number(v.integerValue);
    else if (typeof v.doubleValue === 'number') out[k] = v.doubleValue;
    else if (typeof v.booleanValue === 'boolean') out[k] = v.booleanValue;
    else if (typeof v.timestampValue === 'string') out[k] = v.timestampValue;
    else if ('nullValue' in v) out[k] = null;
  }
  return out;
}

async function fetchJarvisPaymentsViaRest(projectId: string): Promise<JarvisPaymentDocLike[]> {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/payments?pageSize=200`;
  const url = JARVIS_FIREBASE_CONFIG.apiKey
    ? `${baseUrl}&key=${encodeURIComponent(JARVIS_FIREBASE_CONFIG.apiKey)}`
    : baseUrl;

  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: { status?: string; message?: string };
    };
    const status = errPayload?.error?.status || String(res.status);
    if (res.status === 403 || status === 'PERMISSION_DENIED') {
      throw new Error(
        `Access to project "${projectId}" payments collection was denied. Allow read access or configure VITE_JARVIS_API_KEY.`
      );
    }
    throw new Error(
      errPayload?.error?.message || `Could not query ${projectId} Firestore (HTTP ${res.status}).`
    );
  }

  const body = (await res.json()) as {
    documents?: Array<{ name?: string; fields?: Record<string, FirestoreRestValue> }>;
  };

  return (body.documents || []).map((docItem, idx) => {
    const id = (docItem.name || '').split('/').pop() || `doc_${idx}`;
    return {
      id,
      ...decodeRestFields(docItem.fields),
    };
  });
}

export async function fetchAllJarvisPaymentDocs(): Promise<JarvisPaymentDocLike[]> {
  const projectId = JARVIS_FIREBASE_CONFIG.projectId || 'jarvis-63964';
  const firestore = getJarvisFirestore();

  if (firestore) {
    try {
      const snap = await getDocs(collection(firestore, 'payments'));
      return snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Record<string, unknown>),
      }));
    } catch (sdkErr) {
      // If SDK fails due to partial config (e.g. missing appId), fall back cleanly to REST API
      const code = typeof sdkErr === 'object' && sdkErr !== null && 'code' in sdkErr
        ? String((sdkErr as { code?: unknown }).code || '')
        : '';
      if (code.includes('permission-denied')) {
        throw new Error(
          `Access to project "${projectId}" payments collection was denied. Check Firestore security rules for payments.`
        );
      }
      return fetchJarvisPaymentsViaRest(projectId);
    }
  }

  return fetchJarvisPaymentsViaRest(projectId);
}

export type JarvisUtrCheckResponse =
  | {
      ok: true;
      matched: true;
      utr: string;
      matchedDocId: string;
      matchedSmsPreview?: string;
      checkedCount: number;
    }
  | {
      ok: true;
      matched: false;
      utr: string;
      checkedCount: number;
      message: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Fetches all documents from the `payments` collection in Firebase project `jarvis-63964`
 * and verifies whether any document's `sms_text` contains the user-entered 12-digit UTR.
 */
export async function verifyUtrWithJarvisPayments(rawUtr: string): Promise<JarvisUtrCheckResponse> {
  const cleanUtr = (rawUtr || '').trim();
  if (!isValidUtr(cleanUtr)) {
    return {
      ok: false,
      error: 'Please enter a valid 12-digit UTR (Transaction ID) number.',
    };
  }

  try {
    const docs = await fetchAllJarvisPaymentDocs();
    const res = verifyUtrAcrossPaymentDocs(docs, cleanUtr);
    if (res.matched && res.matchedDoc) {
      const sms = typeof res.matchedDoc.sms_text === 'string' ? res.matchedDoc.sms_text : '';
      return {
        ok: true,
        matched: true,
        utr: cleanUtr,
        matchedDocId: res.matchedDoc.id,
        matchedSmsPreview: sms ? sms.slice(0, 140) : undefined,
        checkedCount: res.checkedCount,
      };
    }
    return {
      ok: true,
      matched: false,
      utr: cleanUtr,
      checkedCount: res.checkedCount,
      message: 'Payment not found yet, please wait a few seconds and try again.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to verify payment right now.';
    return {
      ok: false,
      error: msg,
    };
  }
}
