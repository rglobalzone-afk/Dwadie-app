import React, { useEffect, useRef, useState } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  type RemoteAudioTrack,
  type RemoteParticipant,
} from 'livekit-client';
import { Mic, MicOff, Shield, Radio, PhoneOff, CheckCircle2 } from 'lucide-react';
import type { VoiceSessionRecord } from '../types';

interface VoiceGuestBridgeProps {
  sessionId: string;
  isHost: boolean;
  /** Active voice sessions relevant to this user (for host: all active guests; for customer: only their own) */
  activeVoiceSessions: VoiceSessionRecord[];
  myVoiceSession: VoiceSessionRecord | null;
  onSendHeartbeat?: (voiceSessionId: string) => void;
  /** Passes live MediaStreamTracks strictly for PUBLIC guests to host Cloudflare WebAudio mixer */
  onPublicAudioTracksChange?: (tracks: MediaStreamTrack[]) => void;
  onConsentPublic?: (voiceSessionId: string) => Promise<void>;
  onLeaveVoice?: (voiceSessionId: string) => Promise<void>;
}

/**
 * Lightweight, strictly ON-DEMAND, AUDIO-ONLY LiveKit bridge.
 * - Does NOT mount or connect watch-only viewers (0 LiveKit minutes for viewers!).
 * - Never enables customer cameras.
 * - Routes PUBLIC guest audio tracks out to the host WebAudio mixer; PRIVATE tracks play ONLY locally to the host.
 */
export const VoiceGuestBridge: React.FC<VoiceGuestBridgeProps> = ({
  sessionId,
  isHost,
  activeVoiceSessions,
  myVoiceSession,
  onSendHeartbeat,
  onPublicAudioTracksChange,
  onConsentPublic,
  onLeaveVoice,
}) => {
  const roomRef = useRef<Room | null>(null);
  const audioContainerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR'>('IDLE');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [consentPending, setConsentPending] = useState(false);

  const shouldConnect = isHost ? activeVoiceSessions.length > 0 : Boolean(myVoiceSession);

  // Sync outbound mic publish state strictly from backend-authoritative isMuted flag
  useEffect(() => {
    const room = roomRef.current;
    if (!room || isHost || !myVoiceSession) return;
    const enableMic = !myVoiceSession.isMuted;
    room.localParticipant.setMicrophoneEnabled(enableMic).catch(() => {
      // Browser may require a user gesture to grant mic permission
    });
  }, [isHost, myVoiceSession?.isMuted, myVoiceSession?.id]);

  // Keep a map of remote public tracks for the host's Cloudflare WebAudio mixer
  useEffect(() => {
    if (!isHost || !onPublicAudioTracksChange || !roomRef.current) return;
    const room = roomRef.current;
    const publicUserIds = new Set(
      activeVoiceSessions.filter((vs) => vs.mode === 'PUBLIC').map((vs) => vs.customerUserId),
    );
    const tracks: MediaStreamTrack[] = [];
    room.remoteParticipants.forEach((participant: RemoteParticipant) => {
      if (!publicUserIds.has(participant.identity)) return;
      participant.audioTrackPublications.forEach((pub) => {
        if (pub.track && pub.track.kind === Track.Kind.Audio && pub.track.mediaStreamTrack) {
          tracks.push(pub.track.mediaStreamTrack);
        }
      });
    });
    onPublicAudioTracksChange(tracks);
  }, [isHost, activeVoiceSessions, onPublicAudioTracksChange]);

  // Heartbeat every 20s for idle-grace reconnection safety
  useEffect(() => {
    if (!myVoiceSession || !onSendHeartbeat) return;
    onSendHeartbeat(myVoiceSession.id);
    const id = setInterval(() => onSendHeartbeat(myVoiceSession.id), 20_000);
    return () => clearInterval(id);
  }, [myVoiceSession?.id, onSendHeartbeat]);

  // Connect strictly on demand when shouldConnect === true
  useEffect(() => {
    if (!shouldConnect) {
      if (roomRef.current) {
        roomRef.current.disconnect().catch(() => {});
        roomRef.current = null;
      }
      onPublicAudioTracksChange?.([]);
      setStatus('IDLE');
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    const connect = async () => {
      setStatus('CONNECTING');
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/live/sessions/${sessionId}/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ purpose: 'VOICE_BRIDGE' }),
        });
        const data = (await res.json()) as {
          configured?: boolean;
          url?: string;
          token?: string;
          error?: string;
          note?: string;
        };
        if (cancelled) return;
        if (!res.ok || !data.configured || !data.url || !data.token) {
          setStatus('ERROR');
          setErrorMsg(data.error || data.note || 'Voice bridge is not configured right now.');
          return;
        }

        const room = new Room({
          adaptiveStream: false,
          dynacast: false,
          audioCaptureDefaults: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        roomRef.current = room;

        const syncPublicTracks = () => {
          if (!isHost || !onPublicAudioTracksChange) return;
          const publicUserIds = new Set(
            activeVoiceSessions.filter((vs) => vs.mode === 'PUBLIC').map((vs) => vs.customerUserId),
          );
          const tracks: MediaStreamTrack[] = [];
          room.remoteParticipants.forEach((p) => {
            if (!publicUserIds.has(p.identity)) return;
            p.audioTrackPublications.forEach((pub) => {
              if (pub.track && pub.track.kind === Track.Kind.Audio && pub.track.mediaStreamTrack) {
                tracks.push(pub.track.mediaStreamTrack);
              }
            });
          });
          onPublicAudioTracksChange(tracks);
        };

        room.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Audio) {
            const el = (track as RemoteAudioTrack).attach();
            el.autoplay = true;
            audioContainerRef.current?.appendChild(el);
            syncPublicTracks();
          }
        });

        room.on(RoomEvent.TrackUnsubscribed, (track) => {
          if (track.kind === Track.Kind.Audio) {
            track.detach().forEach((el) => el.remove());
            syncPublicTracks();
          }
        });

        room.on(RoomEvent.Reconnecting, () => setStatus('RECONNECTING'));
        room.on(RoomEvent.Reconnected, () => setStatus('CONNECTED'));
        room.on(RoomEvent.Disconnected, () => {
          if (!cancelled) {
            setStatus('IDLE');
            onPublicAudioTracksChange?.([]);
          }
        });

        await room.connect(data.url, data.token);
        if (cancelled) {
          await room.disconnect();
          return;
        }

        // Host enables audio only for talking privately/publicly with guests (video stays on Cloudflare)
        if (isHost) {
          await room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
        } else if (myVoiceSession && !myVoiceSession.isMuted) {
          await room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
        }
        setStatus('CONNECTED');
      } catch (err) {
        if (!cancelled) {
          setStatus('ERROR');
          setErrorMsg(err instanceof Error ? err.message : 'Unable to connect voice channel.');
        }
      }
    };

    void connect();
    return () => {
      cancelled = true;
      if (roomRef.current) {
        roomRef.current.disconnect().catch(() => {});
        roomRef.current = null;
      }
      if (audioContainerRef.current) {
        audioContainerRef.current.innerHTML = '';
      }
      onPublicAudioTracksChange?.([]);
    };
  }, [shouldConnect, sessionId, isHost]);

  if (!shouldConnect) return null;

  // Customer active voice banner (compact, clear privacy & mic state, camera strictly OFF)
  if (!isHost && myVoiceSession) {
    const isPublic = myVoiceSession.mode === 'PUBLIC';
    const isMuted = myVoiceSession.isMuted;
    return (
      <div
        className={`rounded-xl border px-3.5 py-2.5 text-white shadow-lg ${
          isPublic
            ? 'border-[#facc15]/60 bg-[#3a2f05]/90'
            : 'border-emerald-400/50 bg-[#073d24]/95'
        }`}
      >
        <div ref={audioContainerRef} className="hidden" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-full ${
                isMuted ? 'bg-white/15 text-emerald-200' : isPublic ? 'bg-[#facc15] text-[#052917]' : 'bg-emerald-500 text-white'
              }`}
            >
              {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4 animate-pulse" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide">
                {isPublic ? (
                  <span className="inline-flex items-center gap-1 text-[#facc15]">
                    <Radio className="h-3.5 w-3.5" /> Public Voice (All Viewers Hear You)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Shield className="h-3.5 w-3.5" /> Private Voice (Only Trader Hears You)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-emerald-100/90">
                {status === 'CONNECTING'
                  ? 'Connecting audio-only voice bridge…'
                  : status === 'RECONNECTING'
                    ? 'Signal dipped — reconnecting automatically…'
                    : isMuted
                      ? 'Your microphone is muted by the trader. Camera stays disabled.'
                      : 'You are live on audio (camera disabled). Speak clearly.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isPublic && onConsentPublic && (
              <button
                type="button"
                disabled={consentPending}
                onClick={async () => {
                  setConsentPending(true);
                  try {
                    await onConsentPublic(myVoiceSession.id);
                  } finally {
                    setConsentPending(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#facc15] px-2.5 py-1.5 text-[11px] font-bold text-[#052917] hover:bg-yellow-300 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledge
              </button>
            )}
            {onLeaveVoice && (
              <button
                type="button"
                onClick={() => onLeaveVoice(myVoiceSession.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#ef4444] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-600"
              >
                <PhoneOff className="h-3.5 w-3.5" /> Leave Voice
              </button>
            )}
          </div>
        </div>
        {errorMsg && <p className="mt-1.5 text-[11px] font-medium text-amber-300">{errorMsg}</p>}
      </div>
    );
  }

  // Host hidden audio elements container + compact status indicator
  return (
    <div className="flex items-center justify-between rounded-xl border border-[#1a6e43]/50 bg-[#05331e] px-3 py-1.5 text-[11px] text-emerald-100">
      <div ref={audioContainerRef} className="hidden" />
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <span
          className={`h-2 w-2 rounded-full ${
            status === 'CONNECTED'
              ? 'bg-emerald-400'
              : status === 'CONNECTING' || status === 'RECONNECTING'
                ? 'animate-pulse bg-amber-400'
                : 'bg-red-400'
          }`}
        />
        LiveKit Voice Bridge: {status === 'CONNECTED' ? `${activeVoiceSessions.length} active guest(s)` : status}
      </span>
      {errorMsg && <span className="text-amber-300">{errorMsg}</span>}
    </div>
  );
};
