import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import type { Booking, CallSession, CallStatus, CallType, UserProfile } from '../types';
import { canUsersInitiateCall, sanitizeErrorMessage } from '../utils/logic';
import { postCallLogMessage } from './autoMessages';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 6,
};

export interface ActiveCallHandle {
  callId: string;
  localStream: MediaStream;
  toggleMute: () => boolean;
  toggleVideo: () => boolean;
  endCall: (answeredAtMs: number | null) => Promise<void>;
  dispose: () => void;
}

export async function getCallMediaStream(type: CallType): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Your browser does not support voice/video calling.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video:
        type === 'video'
          ? {
              facingMode: 'user',
              width: { ideal: 720 },
              height: { ideal: 1280 },
            }
          : false,
    });
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).toLowerCase();
    if (msg.includes('denied') || msg.includes('permission') || msg.includes('notallowed')) {
      throw new Error(
        type === 'video'
          ? 'Camera & microphone permission is required for video calls.'
          : 'Microphone permission is required for voice calls.'
      );
    }
    throw new Error(sanitizeErrorMessage(err));
  }
}

function stopStreamTracks(stream: MediaStream | null | undefined) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
}

function createPeer(params: {
  localStream: MediaStream;
  onRemoteStream: (stream: MediaStream) => void;
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onDisconnect: () => void;
}) {
  const pc = new RTCPeerConnection(ICE_SERVERS);
  const remoteStream = new MediaStream();

  params.localStream.getTracks().forEach((track) => {
    pc.addTrack(track, params.localStream);
  });

  pc.ontrack = (event) => {
    event.streams.forEach((s) => {
      s.getTracks().forEach((t) => remoteStream.addTrack(t));
    });
    if (event.track && !remoteStream.getTracks().some((t) => t.id === event.track.id)) {
      remoteStream.addTrack(event.track);
    }
    params.onRemoteStream(remoteStream);
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      params.onIceCandidate(event.candidate.toJSON());
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      params.onDisconnect();
    }
  };

  return { pc, remoteStream };
}

export async function startOutgoingCall(params: {
  booking: Booking;
  caller: UserProfile;
  callType: CallType;
  onCallDocUpdate: (call: CallSession) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onClosed: (reason: CallStatus) => void;
  onError: (msg: string) => void;
}): Promise<ActiveCallHandle> {
  if (!canUsersInitiateCall(params.booking, params.caller.uid, { callerBlocked: params.caller.blockedCallers })) {
    throw new Error(
      params.caller.blockedCallers?.some((id) => id === params.booking.customerId || id === params.booking.partnerId)
        ? 'Calling is blocked for this user. Unblock them in Chat to enable calls.'
        : 'Calls unlock once this booking is confirmed.'
    );
  }
  const isCallerCustomer = params.caller.uid === params.booking.customerId;
  const calleeId = isCallerCustomer ? params.booking.partnerId : params.booking.customerId;
  const calleeName = isCallerCustomer ? params.booking.partnerName : params.booking.customerName;
  const calleePhoto = isCallerCustomer ? params.booking.partnerPhoto || '' : params.booking.customerPhoto || '';

  const localStream = await getCallMediaStream(params.callType);
  const callRef = doc(collection(db, 'calls'));
  const callId = callRef.id;

  let disposed = false;
  let remoteSet = false;
  const pendingIce: RTCIceCandidateInit[] = [];
  let currentStatus: CallStatus = 'ringing';
  let ringTimer: number | null = null;
  const unsubs: Array<() => void> = [];

  const cleanupAll = () => {
    if (disposed) return;
    disposed = true;
    if (ringTimer) window.clearTimeout(ringTimer);
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
    stopStreamTracks(localStream);
    try {
      pc.close();
    } catch {
      // ignore
    }
  };

  const { pc } = createPeer({
    localStream,
    onRemoteStream: params.onRemoteStream,
    onIceCandidate: (cand) => {
      if (disposed) return;
      void addDoc(collection(db, 'calls', callId, 'offerCandidates'), cand).catch(() => {});
    },
    onDisconnect: () => {
      if (!disposed) {
        cleanupAll();
        params.onClosed('ended');
      }
    },
  });

  const offer = await pc.createOffer({
    offerToReceiveAudio: true,
    offerToReceiveVideo: params.callType === 'video',
  });
  await pc.setLocalDescription(offer);

  const initialDoc: Omit<CallSession, 'createdAt' | 'updatedAt'> = {
    id: callId,
    bookingId: params.booking.id,
    callerId: params.caller.uid,
    callerName: params.caller.displayName,
    callerPhoto: params.caller.photoThumb || params.caller.photoURL || '',
    calleeId,
    calleeName,
    calleePhoto,
    type: params.callType,
    status: 'ringing',
    offer: { type: 'offer', sdp: offer.sdp || '' },
  };

  await setDoc(callRef, {
    ...initialDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  params.onCallDocUpdate(initialDoc as CallSession);

  ringTimer = window.setTimeout(async () => {
    if (disposed || currentStatus !== 'ringing') return;
    currentStatus = 'missed';
    try {
      await updateDoc(callRef, {
        status: 'missed',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await postCallLogMessage({
        bookingId: params.booking.id,
        senderId: params.caller.uid,
        callId,
        callType: params.callType,
        outcome: 'missed',
      });
    } catch {
      // ignore
    } finally {
      cleanupAll();
      params.onClosed('missed');
    }
  }, 35000);

  unsubs.push(
    onSnapshot(callRef, async (snap) => {
      if (disposed || !snap.exists()) return;
      const data = { id: snap.id, ...(snap.data() as Omit<CallSession, 'id'>) };
      currentStatus = data.status;
      params.onCallDocUpdate(data);

      if (data.answer && !remoteSet) {
        remoteSet = true;
        if (ringTimer) window.clearTimeout(ringTimer);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          for (const c of pendingIce.splice(0, pendingIce.length)) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        } catch (err) {
          params.onError(sanitizeErrorMessage(err));
        }
      }

      if (['ended', 'declined', 'missed', 'cancelled'].includes(data.status)) {
        cleanupAll();
        params.onClosed(data.status);
      }
    })
  );

  unsubs.push(
    onSnapshot(collection(db, 'calls', callId, 'answerCandidates'), (snap) => {
      if (disposed) return;
      snap.docChanges().forEach((chg) => {
        if (chg.type !== 'added') return;
        const cand = chg.doc.data() as RTCIceCandidateInit;
        if (remoteSet) {
          void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        } else {
          pendingIce.push(cand);
        }
      });
    })
  );

  return {
    callId,
    localStream,
    toggleMute: () => {
      const tracks = localStream.getAudioTracks();
      const nextDisabled = tracks.some((t) => t.enabled);
      tracks.forEach((t) => {
        t.enabled = !nextDisabled;
      });
      return nextDisabled;
    },
    toggleVideo: () => {
      const tracks = localStream.getVideoTracks();
      const nextDisabled = tracks.some((t) => t.enabled);
      tracks.forEach((t) => {
        t.enabled = !nextDisabled;
      });
      return nextDisabled;
    },
    endCall: async (answeredAtMs: number | null) => {
      const wasActive = Boolean(answeredAtMs) || currentStatus === 'active';
      const nextStatus: CallStatus = wasActive ? 'ended' : 'cancelled';
      const durationSeconds =
        wasActive && answeredAtMs ? Math.max(1, Math.round((Date.now() - answeredAtMs) / 1000)) : 0;
      currentStatus = nextStatus;
      try {
        await updateDoc(callRef, {
          status: nextStatus,
          endedBy: params.caller.uid,
          durationSeconds,
          endedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await postCallLogMessage({
          bookingId: params.booking.id,
          senderId: params.caller.uid,
          callId,
          callType: params.callType,
          outcome: wasActive ? 'completed' : 'cancelled',
          durationSeconds,
        });
      } finally {
        cleanupAll();
        params.onClosed(nextStatus);
      }
    },
    dispose: cleanupAll,
  };
}

export async function answerIncomingCall(params: {
  call: CallSession;
  userId: string;
  onCallDocUpdate: (call: CallSession) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onClosed: (reason: CallStatus) => void;
  onError: (msg: string) => void;
}): Promise<ActiveCallHandle> {
  if (!params.call.offer?.sdp) {
    throw new Error('Call offer is no longer available.');
  }

  const localStream = await getCallMediaStream(params.call.type);
  const callRef = doc(db, 'calls', params.call.id);

  let disposed = false;
  let remoteSet = false;
  const pendingIce: RTCIceCandidateInit[] = [];
  const unsubs: Array<() => void> = [];

  const cleanupAll = () => {
    if (disposed) return;
    disposed = true;
    unsubs.forEach((u) => {
      try {
        u();
      } catch {
        // ignore
      }
    });
    stopStreamTracks(localStream);
    try {
      pc.close();
    } catch {
      // ignore
    }
  };

  const { pc } = createPeer({
    localStream,
    onRemoteStream: params.onRemoteStream,
    onIceCandidate: (cand) => {
      if (disposed) return;
      void addDoc(collection(db, 'calls', params.call.id, 'answerCandidates'), cand).catch(() => {});
    },
    onDisconnect: () => {
      if (!disposed) {
        cleanupAll();
        params.onClosed('ended');
      }
    },
  });

  await pc.setRemoteDescription(new RTCSessionDescription(params.call.offer));
  remoteSet = true;
  for (const c of pendingIce.splice(0, pendingIce.length)) {
    await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
  }

  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  await updateDoc(callRef, {
    answer: { type: 'answer', sdp: answer.sdp || '' },
    status: 'active',
    answeredAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  unsubs.push(
    onSnapshot(callRef, (snap) => {
      if (disposed || !snap.exists()) return;
      const data = { id: snap.id, ...(snap.data() as Omit<CallSession, 'id'>) };
      params.onCallDocUpdate(data);
      if (['ended', 'declined', 'missed', 'cancelled'].includes(data.status)) {
        cleanupAll();
        params.onClosed(data.status);
      }
    })
  );

  unsubs.push(
    onSnapshot(collection(db, 'calls', params.call.id, 'offerCandidates'), (snap) => {
      if (disposed) return;
      snap.docChanges().forEach((chg) => {
        if (chg.type !== 'added') return;
        const cand = chg.doc.data() as RTCIceCandidateInit;
        if (remoteSet) {
          void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        } else {
          pendingIce.push(cand);
        }
      });
    })
  );

  return {
    callId: params.call.id,
    localStream,
    toggleMute: () => {
      const tracks = localStream.getAudioTracks();
      const nextDisabled = tracks.some((t) => t.enabled);
      tracks.forEach((t) => {
        t.enabled = !nextDisabled;
      });
      return nextDisabled;
    },
    toggleVideo: () => {
      const tracks = localStream.getVideoTracks();
      const nextDisabled = tracks.some((t) => t.enabled);
      tracks.forEach((t) => {
        t.enabled = !nextDisabled;
      });
      return nextDisabled;
    },
    endCall: async (answeredAtMs: number | null) => {
      const durationSeconds = answeredAtMs
        ? Math.max(1, Math.round((Date.now() - answeredAtMs) / 1000))
        : 0;
      try {
        await updateDoc(callRef, {
          status: 'ended',
          endedBy: params.userId,
          durationSeconds,
          endedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await postCallLogMessage({
          bookingId: params.call.bookingId,
          senderId: params.userId,
          callId: params.call.id,
          callType: params.call.type,
          outcome: 'completed',
          durationSeconds,
        });
      } finally {
        cleanupAll();
        params.onClosed('ended');
      }
    },
    dispose: cleanupAll,
  };
}

export async function declineIncomingCall(call: CallSession, userId: string): Promise<void> {
  await updateDoc(doc(db, 'calls', call.id), {
    status: 'declined',
    endedBy: userId,
    endedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await postCallLogMessage({
    bookingId: call.bookingId,
    senderId: userId,
    callId: call.id,
    callType: call.type,
    outcome: 'declined',
  });
}
