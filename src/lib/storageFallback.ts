import { ref, uploadBytes, getDownloadURL, uploadString } from 'firebase/storage';
import {
  doc,
  setDoc,
  getDocs,
  collection,
  serverTimestamp,
  orderBy,
  query,
  limit,
} from 'firebase/firestore';
import { db, storage, handleFirestoreError, OperationType } from './firebase';
import { blobToBase64, chunkBase64, compressImage, reassembleChunks } from '../utils/media';

export interface StoredFileResult {
  storageType: 'storage' | 'firestore_inline' | 'firestore_chunks';
  url?: string;
  chunkCount?: number;
  mimeType?: string;
}

/**
 * Uploads an image via Firebase Storage first; on any storage error
 * (e.g. Spark plan without Storage enabled), silently falls back to
 * compressed base64 stored in Firestore.
 */
export async function uploadImageWithFallback(params: {
  storagePath: string;
  file: File | Blob;
  maxDim: number;
  maxBytes: number;
  squareCrop?: boolean;
}): Promise<StoredFileResult> {
  const compressed = await compressImage(params.file, {
    maxDim: params.maxDim,
    maxBytes: params.maxBytes,
    squareCrop: params.squareCrop,
  });

  try {
    const fileRef = ref(storage, params.storagePath);
    await uploadString(fileRef, compressed.dataUrl, 'data_url');
    const url = await getDownloadURL(fileRef);
    return { storageType: 'storage', url, mimeType: 'image/jpeg' };
  } catch {
    // Silent fallback to Firestore inline base64 (free Spark plan)
    return {
      storageType: 'firestore_inline',
      url: compressed.dataUrl,
      mimeType: 'image/jpeg',
    };
  }
}

export const PROOF_ACCEPT_ATTR = 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf';
export const MAX_PROOF_STORAGE_BYTES = 8 * 1024 * 1024; // 8 MB for Firebase Storage
export const MAX_PROOF_INLINE_PDF_BYTES = 600 * 1024; // ~800 KB base64 (< 1 MB Firestore doc limit)

const ALLOWED_PROOF_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);

export function isPdfFile(file: { type?: string; name?: string }): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'application/pdf') return true;
  return (file.name || '').toLowerCase().endsWith('.pdf');
}

export function isPdfProofUrl(url?: string, mimeType?: string): boolean {
  if ((mimeType || '').toLowerCase() === 'application/pdf') return true;
  if (!url) return false;
  if (url.startsWith('data:application/pdf')) return true;
  return /\.pdf(\?|$|#)/i.test(url);
}

export function isSafeProofUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://')) return true;
  if (trimmed.startsWith('data:image/')) return true;
  if (trimmed.startsWith('data:application/pdf;base64,')) return true;
  return false;
}

export function validateProofFile(file: { type?: string; name?: string; size: number }): {
  ok: boolean;
  isPdf: boolean;
  error?: string;
} {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name || '').toLowerCase().split('.').pop() || '';
  const allowedExt = new Set(['jpg', 'jpeg', 'png', 'webp', 'pdf']);
  const isPdf = isPdfFile(file);

  if (!ALLOWED_PROOF_MIMES.has(mime) && !allowedExt.has(ext)) {
    return {
      ok: false,
      isPdf: false,
      error: 'Only JPG, PNG, or PDF files are allowed.',
    };
  }
  if (file.size <= 0) {
    return { ok: false, isPdf, error: 'Selected file is empty.' };
  }
  if (file.size > MAX_PROOF_STORAGE_BYTES) {
    return {
      ok: false,
      isPdf,
      error: 'File is too large. Keep proofs under 8 MB.',
    };
  }
  return { ok: true, isPdf };
}

/**
 * Uploads a verification or payment proof supporting JPG, PNG, and PDF.
 * Images are compressed; PDFs are uploaded raw to Storage with a Spark-plan
 * inline base64 fallback when Storage is unavailable and size fits inside Firestore.
 */
export async function uploadProofFileWithFallback(params: {
  storagePathBase: string; // e.g. "payments/bookingId/proof" (extension added automatically)
  file: File;
  maxDim: number;
  maxImageBytes: number;
}): Promise<StoredFileResult> {
  const check = validateProofFile(params.file);
  if (!check.ok) {
    throw new Error(check.error || 'Unsupported proof file.');
  }

  if (check.isPdf) {
    const pdfPath = `${params.storagePathBase}.pdf`;
    try {
      const fileRef = ref(storage, pdfPath);
      await uploadBytes(fileRef, params.file, { contentType: 'application/pdf' });
      const url = await getDownloadURL(fileRef);
      return { storageType: 'storage', url, mimeType: 'application/pdf' };
    } catch {
      if (params.file.size > MAX_PROOF_INLINE_PDF_BYTES) {
        throw new Error(
          'PDF upload needs Storage enabled for files over 600 KB. Upload a smaller PDF or a JPG/PNG screenshot.'
        );
      }
      const dataUrl = await blobToBase64(params.file);
      return {
        storageType: 'firestore_inline',
        url: dataUrl,
        mimeType: 'application/pdf',
      };
    }
  }

  return uploadImageWithFallback({
    storagePath: `${params.storagePathBase}.jpg`,
    file: params.file,
    maxDim: params.maxDim,
    maxBytes: params.maxImageBytes,
  });
}

/**
 * Saves a verification selfie video: tries Storage first; falls back to
 * Firestore chunks (700 KB each) when > 900 KB or Storage unavailable.
 */
export async function uploadVerificationVideoWithFallback(params: {
  uid: string;
  blob: Blob;
}): Promise<StoredFileResult> {
  const mimeType = params.blob.type || 'video/webm';
  try {
    const fileRef = ref(storage, `verifications/${params.uid}/liveness.webm`);
    await uploadBytes(fileRef, params.blob, { contentType: mimeType });
    const url = await getDownloadURL(fileRef);
    return { storageType: 'storage', url, mimeType };
  } catch {
    // Silent fallback to Firestore chunked base64
    const dataUrl = await blobToBase64(params.blob);
    if (dataUrl.length <= 880_000) {
      return {
        storageType: 'firestore_inline',
        url: dataUrl,
        chunkCount: 1,
        mimeType,
      };
    }
    const chunks = chunkBase64(dataUrl, 700_000);
    for (let i = 0; i < chunks.length; i++) {
      const path = `partner_verifications/${params.uid}/video_chunks`;
      try {
        await setDoc(doc(db, path, String(i).padStart(3, '0')), {
          index: i,
          data: chunks[i],
          uid: params.uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    }
    return {
      storageType: 'firestore_chunks',
      chunkCount: chunks.length,
      mimeType,
    };
  }
}

/**
 * Reassembles a chunked verification video for Admin review.
 */
export async function loadVerificationVideoChunks(uid: string): Promise<string | null> {
  const path = `partner_verifications/${uid}/video_chunks`;
  try {
    const q = query(collection(db, path), orderBy('index', 'asc'), limit(30));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const parts = snap.docs.map((d) => String(d.data().data || ''));
    return reassembleChunks(parts);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Saves partner listing 600x600 photo in dedicated partner_photos/{uid} doc
 * so main listings stay lightweight without base64 bloat.
 */
export async function savePartnerFacePhoto(uid: string, file: File | Blob): Promise<{
  thumbDataUrl: string;
  photoUrl: string;
}> {
  const full = await compressImage(file, {
    maxDim: 600,
    maxBytes: 150_000,
    squareCrop: true,
  });
  const thumb = await compressImage(file, {
    maxDim: 120,
    maxBytes: 8_000,
    squareCrop: true,
  });

  let photoUrl = full.dataUrl;
  let storageType: 'storage' | 'firestore_inline' = 'firestore_inline';
  try {
    const fileRef = ref(storage, `partners/${uid}/avatar.jpg`);
    await uploadString(fileRef, full.dataUrl, 'data_url');
    photoUrl = await getDownloadURL(fileRef);
    storageType = 'storage';
  } catch {
    storageType = 'firestore_inline';
  }

  const path = 'partner_photos';
  try {
    await setDoc(doc(db, path, uid), {
      uid,
      dataUrl: photoUrl,
      storageType,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${path}/${uid}`);
  }

  return {
    thumbDataUrl: thumb.dataUrl,
    photoUrl: storageType === 'storage' ? photoUrl : thumb.dataUrl,
  };
}
