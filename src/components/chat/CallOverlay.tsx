import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Microphone,
  MicrophoneSlash,
  PhoneCall,
  PhoneDisconnect,
  SpeakerHigh,
  SpeakerSlash,
  VideoCamera,
  VideoCameraSlash,
} from '@phosphor-icons/react';
import type { CallSession } from '../../types';
import { formatCallDuration } from '../../utils/logic';

interface CallOverlayProps {
  call: CallSession | null;
  currentUid: string;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
  elapsedSeconds: number;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  currentUid,
  localStream,
  remoteStream,
  muted,
  videoOff,
  elapsedSeconds,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleVideo,
}) => {
  const prefersReduced = useReducedMotion();
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [speakerOn, setSpeakerOn] = useState(true);

  useEffect(() => {
    setSpeakerOn(true);
  }, [call?.id]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, call?.id, videoOff]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, call?.id]);

  const handleToggleSpeaker = async () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    const el = remoteAudioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el) return;
    el.muted = !next;
    el.volume = next ? 1 : 0;
    if (next && typeof el.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        const speakerOut = outputs.find((d) => /speaker|default|communications/i.test(d.label));
        if (speakerOut?.deviceId) {
          await el.setSinkId(speakerOut.deviceId);
        }
      } catch {
        // Browsers without sink switching still toggle element audio cleanly
      }
    }
  };

  const isCaller = call ? call.callerId === currentUid : false;
  const peerName = call ? (isCaller ? call.calleeName : call.callerName) : '';
  const peerPhoto = call ? (isCaller ? call.calleePhoto : call.callerPhoto) : '';
  const isIncomingRinging = Boolean(call && !isCaller && call.status === 'ringing');
  const isActive = Boolean(call && call.status === 'active');

  return (
    <AnimatePresence>
      {call && (
        <motion.div
          key={call.id}
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 24 }}
          transition={
            prefersReduced
              ? { duration: 0.16 }
              : { type: 'spring', stiffness: 360, damping: 30, mass: 0.85 }
          }
          className="fixed inset-0 z-[75] bg-slate-950/92 backdrop-blur-2xl flex flex-col justify-between p-5 sm:p-8 text-white"
        >
          {/* Remote audio element for reliable audio playback in both voice and video calls */}
          <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

          {/* Top status header */}
          <div className="flex items-center justify-between gap-3 z-10">
            <div className="liquid-glass rounded-full px-4 py-2 flex items-center gap-2.5 border border-white/20">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isActive ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400 animate-ping'
                }`}
              />
              <span className="text-xs font-extrabold tracking-wide uppercase">
                {call.type === 'video' ? 'Video Call' : 'Voice Call'}
              </span>
              <span className="text-xs font-semibold text-white/75 tabular-nums">
                {isActive
                  ? formatCallDuration(elapsedSeconds)
                  : isIncomingRinging
                    ? 'Incoming…'
                    : 'Calling…'}
              </span>
            </div>
          </div>

          {/* Center call stage */}
          <div className="relative flex-1 flex flex-col items-center justify-center my-4 rounded-[36px] overflow-hidden border border-white/15 bg-gradient-to-br from-indigo-950/70 via-slate-900/70 to-fuchsia-950/60">
            {call.type === 'video' && isActive && remoteStream && (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

            {(!isActive || call.type === 'audio' || !remoteStream) && (
              <div className="relative z-10 flex flex-col items-center gap-4 text-center px-6">
                <div className="relative">
                  {call.status === 'ringing' && (
                    <span className="absolute -inset-3 rounded-full border-2 border-cyan-400/50 animate-ping" />
                  )}
                  {peerPhoto ? (
                    <img
                      src={peerPhoto}
                      alt={peerName}
                      referrerPolicy="no-referrer"
                      className="w-28 h-28 rounded-full object-cover border-2 border-white/40 shadow-2xl"
                    />
                  ) : (
                    <div className="w-28 h-28 rounded-full bg-gradient-to-br from-pink-500 to-indigo-600 flex items-center justify-center text-4xl font-extrabold border-2 border-white/40 shadow-2xl">
                      {peerName.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div>
                  <h2 className="text-2xl font-extrabold">{peerName}</h2>
                  <p className="text-sm text-white/75 mt-1">
                    {isIncomingRinging
                      ? `Incoming VeloPal ${call.type === 'video' ? 'video' : 'voice'} call`
                      : isActive
                        ? `Connected · ${formatCallDuration(elapsedSeconds)}`
                        : 'Ringing…'}
                  </p>
                </div>
              </div>
            )}

            {/* Local video preview PiP */}
            {call.type === 'video' && localStream && !videoOff && (
              <div className="absolute bottom-4 right-4 z-20 w-28 sm:w-36 aspect-[3/4] rounded-[22px] overflow-hidden border border-white/30 bg-black shadow-2xl">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              </div>
            )}
          </div>

          {/* Bottom floating iOS-style call actions */}
          <div className="flex items-center justify-center gap-4 sm:gap-5 pb-2 z-10">
            {isIncomingRinging ? (
              <>
                <button
                  type="button"
                  onClick={onDecline}
                  aria-label="Decline call"
                  className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-xl cursor-pointer active:scale-95 transition-transform"
                >
                  <PhoneDisconnect size={28} weight="fill" />
                </button>
                <button
                  type="button"
                  onClick={onAccept}
                  aria-label="Accept call"
                  className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-xl cursor-pointer active:scale-95 transition-transform animate-bounce"
                >
                  <PhoneCall size={28} weight="fill" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`w-14 h-14 rounded-full flex items-center justify-center border cursor-pointer transition-colors ${
                    muted
                      ? 'bg-white text-slate-950 border-white'
                      : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                  }`}
                >
                  {muted ? <MicrophoneSlash size={24} weight="bold" /> : <Microphone size={24} weight="bold" />}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleSpeaker()}
                  aria-label={speakerOn ? 'Turn speaker off' : 'Turn speaker on'}
                  className={`w-14 h-14 rounded-full flex items-center justify-center border cursor-pointer transition-colors ${
                    speakerOn
                      ? 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                      : 'bg-white text-slate-950 border-white'
                  }`}
                >
                  {speakerOn ? <SpeakerHigh size={24} weight="bold" /> : <SpeakerSlash size={24} weight="bold" />}
                </button>

                {call.type === 'video' && (
                  <button
                    type="button"
                    onClick={onToggleVideo}
                    aria-label={videoOff ? 'Turn camera on' : 'Turn camera off'}
                    className={`w-14 h-14 rounded-full flex items-center justify-center border cursor-pointer transition-colors ${
                      videoOff
                        ? 'bg-white text-slate-950 border-white'
                        : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                    }`}
                  >
                    {videoOff ? <VideoCameraSlash size={24} weight="bold" /> : <VideoCamera size={24} weight="bold" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onEnd}
                  aria-label="End call"
                  className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-xl cursor-pointer active:scale-95 transition-transform"
                >
                  <PhoneDisconnect size={28} weight="fill" />
                </button>
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
