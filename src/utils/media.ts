/**
 * Browser-side image compression, crop, blur/brightness checks,
 * face detection (when supported), and video chunking utilities.
 * Supports free Spark plan without Firebase Storage via base64 / Firestore chunking.
 */

export interface CompressedImageResult {
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  warning?: string;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] || '';
  return Math.ceil((base64.length * 3) / 4);
}

function loadImageFromFile(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image.'));
    };
    img.src = url;
  });
}

export async function compressImage(
  file: File | Blob,
  options: { maxDim: number; maxBytes: number; squareCrop?: boolean }
): Promise<CompressedImageResult> {
  const img = await loadImageFromFile(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processing unavailable in this browser.');

  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (options.squareCrop) {
    const minSide = Math.min(img.width, img.height);
    sx = (img.width - minSide) / 2;
    sy = (img.height - minSide) / 2;
    sw = minSide;
    sh = minSide;
  }

  let tw = sw;
  let th = sh;
  if (tw > options.maxDim || th > options.maxDim) {
    const scale = options.maxDim / Math.max(tw, th);
    tw = Math.max(1, Math.round(tw * scale));
    th = Math.max(1, Math.round(th * scale));
  }

  canvas.width = tw;
  canvas.height = th;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);

  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (estimateDataUrlBytes(dataUrl) > options.maxBytes && quality > 0.32) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  // If still too large, downscale slightly
  if (estimateDataUrlBytes(dataUrl) > options.maxBytes) {
    canvas.width = Math.max(1, Math.round(tw * 0.72));
    canvas.height = Math.max(1, Math.round(th * 0.72));
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL('image/jpeg', 0.65);
  }

  const sizeBytes = estimateDataUrlBytes(dataUrl);
  return {
    dataUrl,
    sizeBytes,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Checks brightness, approximate sharpness (Laplacian variance proxy),
 * and one-face presence when browser FaceDetector API exists.
 */
export async function validateFacePhoto(file: File | Blob): Promise<{
  ok: boolean;
  warnings: string[];
}> {
  const warnings: string[] = [];
  const img = await loadImageFromFile(file);
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: true, warnings };

  ctx.drawImage(img, 0, 0, 160, 160);
  const data = ctx.getImageData(0, 0, 160, 160).data;

  // Brightness check
  let totalLum = 0;
  const lums: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    totalLum += lum;
    lums.push(lum);
  }
  const avgLum = totalLum / (160 * 160);
  if (avgLum < 55) warnings.push('Photo looks too dark. Try brighter lighting.');
  if (avgLum > 228) warnings.push('Photo looks overexposed. Avoid harsh backlight.');

  // Simple gradient sharpness check
  let edgeSum = 0;
  for (let y = 1; y < 159; y++) {
    for (let x = 1; x < 159; x++) {
      const idx = y * 160 + x;
      const gx = Math.abs(lums[idx + 1] - lums[idx - 1]);
      const gy = Math.abs(lums[idx + 160] - lums[idx - 160]);
      edgeSum += gx + gy;
    }
  }
  const avgEdge = edgeSum / (158 * 158);
  if (avgEdge < 12) warnings.push('Photo appears slightly blurry. Hold steady for a crisp shot.');

  // Optional FaceDetector API check
  const win = window as unknown as {
    FaceDetector?: new () => { detect: (src: ImageBitmap | HTMLImageElement) => Promise<unknown[]> };
  };
  if (typeof win.FaceDetector === 'function') {
    try {
      const detector = new win.FaceDetector();
      const faces = await detector.detect(img);
      if (faces.length === 0) warnings.push('No face detected. Face the camera clearly.');
      if (faces.length > 1) warnings.push('Multiple faces detected. Upload a solo portrait.');
    } catch {
      // FaceDetector unsupported in runtime
    }
  }

  return { ok: warnings.length === 0, warnings };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Failed to encode recording.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Splits a base64 string into chunks <= maxChars (default ~700KB for Firestore).
 */
export function chunkBase64(dataUrl: string, chunkSize = 700_000): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < dataUrl.length; i += chunkSize) {
    chunks.push(dataUrl.slice(i, i + chunkSize));
  }
  return chunks;
}

export function reassembleChunks(chunks: string[]): string {
  return chunks.join('');
}

export function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => track.stop());
  } catch {
    // Ignore stop errors
  }
}

export function friendlyPermissionError(err: unknown): string {
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Access was blocked. Allow permission in your browser settings and tap Retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera or microphone was detected on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera or mic is busy in another app. Close it and try again.';
  }
  return 'Could not access the requested device permission. Please try again.';
}

export function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
