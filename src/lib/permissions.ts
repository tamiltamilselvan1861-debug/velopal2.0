import { friendlyPermissionError, stopMediaStream } from '../utils/media';

export type PermState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export async function queryPermissionStatus(
  name: 'camera' | 'microphone' | 'geolocation' | 'notifications'
): Promise<PermState> {
  try {
    if (name === 'notifications') {
      if (typeof Notification === 'undefined') return 'unsupported';
      return Notification.permission === 'default' ? 'prompt' : Notification.permission;
    }
    if (!navigator.permissions?.query) return 'prompt';
    const res = await navigator.permissions.query({ name: name as PermissionName });
    return res.state as PermState;
  } catch {
    return 'prompt';
  }
}

export async function requestMediaPermission(options: {
  video?: boolean;
  audio?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: 'Camera/microphone API is unavailable in this browser.' };
  }
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: Boolean(options.video),
      audio: Boolean(options.audio),
    });
    stopMediaStream(stream);
    return { ok: true };
  } catch (err) {
    stopMediaStream(stream);
    return { ok: false, error: friendlyPermissionError(err) };
  }
}

export function requestGeoPermission(timeoutMs = 8000): Promise<{
  ok: boolean;
  lat?: number;
  lng?: number;
  error?: string;
}> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ ok: false, error: 'Geolocation is not supported on this device.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ ok: true, lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        resolve({
          ok: false,
          error:
            err.code === err.PERMISSION_DENIED
              ? 'Location blocked. Enable Location in browser site settings and retry.'
              : err.code === err.TIMEOUT
              ? 'Location timed out. Move near a window or try again.'
              : 'Could not determine your location right now.',
        });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 5000 }
    );
  });
}

export async function requestNotificationPermission(): Promise<{ ok: boolean; state: PermState }> {
  if (typeof Notification === 'undefined') return { ok: false, state: 'unsupported' };
  try {
    const res = await Notification.requestPermission();
    return { ok: res === 'granted', state: res === 'default' ? 'prompt' : res };
  } catch {
    return { ok: false, state: 'denied' };
  }
}

export function blockedPermissionHint(name: string): string {
  return `Open your browser address bar site settings, switch ${name} to Allow, then reload this tab.`;
}
