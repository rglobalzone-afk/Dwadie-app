import React, { useEffect, useRef, useState } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Maximize2,
  Radio,
  AlertCircle,
  BadgeCheck,
  MapPin,
  RefreshCw,
  Minimize2,
  SwitchCamera,
} from 'lucide-react';

interface CloudflareStreamPlayerProps {
  sessionId: string;
  title: string;
  traderName: string;
  traderLocation?: string;
  verified?: boolean;
  isHost: boolean;
  isLive: boolean;
  streamTier?: string;
  audioMixStatus?: string;
  whipUrl?: string | null;
  hlsUrl?: string | null;
  whepUrl?: string | null;
  /** Live public-mode guest MediaStreamTracks passed from VoiceGuestBridge to mix into the Cloudflare broadcast */
  publicGuestAudioTracks?: MediaStreamTrack[];
  onBroadcastStateChange?: (broadcasting: boolean) => void;
  fullStage?: boolean;
  viewerMode?: boolean;
}

export const CloudflareStreamPlayer: React.FC<CloudflareStreamPlayerProps> = ({
  title,
  traderName,
  traderLocation,
  verified = true,
  isHost,
  isLive,
  streamTier = 'STANDARD',
  audioMixStatus = 'IDLE',
  whipUrl,
  hlsUrl,
  whepUrl,
  publicGuestAudioTracks = [],
  onBroadcastStateChange,
  fullStage = false,
  viewerMode = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const hostMicGainRef = useRef<GainNode | null>(null);
  const guestNodesRef = useRef<Map<string, { source: MediaStreamAudioSourceNode; stream: MediaStream }>>(new Map());

  const [camEnabled, setCamEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [switchingCam, setSwitchingCam] = useState(false);
  const [muted, setMuted] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>('cover');

  // Host WebAudio Mixer: keeps PUBLIC guest audio tracks synchronized into the WHIP outbound track.
  // PRIVATE guest tracks are NEVER passed into publicGuestAudioTracks, preventing leakage by construction.
  useEffect(() => {
    if (!isHost || !audioCtxRef.current || !mixDestRef.current) return;
    const ctx = audioCtxRef.current;
    const dest = mixDestRef.current;
    const activeIds = new Set(publicGuestAudioTracks.map((t) => t.id));

    for (const [id, entry] of guestNodesRef.current.entries()) {
      if (!activeIds.has(id)) {
        try {
          entry.source.disconnect();
        } catch {
          // ignore disconnect cleanup
        }
        guestNodesRef.current.delete(id);
      }
    }

    for (const track of publicGuestAudioTracks) {
      if (guestNodesRef.current.has(track.id) || track.readyState !== 'live') continue;
      try {
        const ms = new MediaStream([track]);
        const source = ctx.createMediaStreamSource(ms);
        source.connect(dest);
        guestNodesRef.current.set(track.id, { source, stream: ms });
      } catch {
        // Ignore browser audio graph restriction errors cleanly
      }
    }
  }, [isHost, publicGuestAudioTracks]);

  // Host WHIP broadcaster lifecycle
  useEffect(() => {
    if (!isHost || !isLive || !whipUrl) return;
    let cancelled = false;

    const startWhip = async () => {
      setConnecting(true);
      setError(null);
      try {
        const rawStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          rawStream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = rawStream;

        if (videoRef.current) {
          videoRef.current.srcObject = rawStream;
          videoRef.current.muted = true;
          await videoRef.current.play().catch(() => {});
        }

        // Create WebAudio mixer so host mic + PUBLIC guest voices share a single outbound audio track
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const dest = ctx.createMediaStreamDestination();
        const hostGain = ctx.createGain();
        hostGain.gain.value = micEnabled ? 1 : 0;

        const micTracks = rawStream.getAudioTracks();
        if (micTracks.length > 0) {
          const micSource = ctx.createMediaStreamSource(new MediaStream([micTracks[0]]));
          micSource.connect(hostGain);
          hostGain.connect(dest);
        }
        audioCtxRef.current = ctx;
        mixDestRef.current = dest;
        hostMicGainRef.current = hostGain;

        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
        });
        pcRef.current = pc;

        rawStream.getVideoTracks().forEach((track) => pc.addTrack(track, rawStream));
        const mixedAudioTrack = dest.stream.getAudioTracks()[0] ?? rawStream.getAudioTracks()[0];
        if (mixedAudioTrack) {
          pc.addTrack(mixedAudioTrack, dest.stream);
        }

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setBroadcasting(true);
            onBroadcastStateChange?.(true);
          } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setBroadcasting(false);
            onBroadcastStateChange?.(false);
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await new Promise<void>((resolve) => {
          if (pc.iceGatheringState === 'complete') {
            resolve();
            return;
          }
          const timer = setTimeout(resolve, 2500);
          pc.addEventListener('icegatheringstatechange', () => {
            if (pc.iceGatheringState === 'complete') {
              clearTimeout(timer);
              resolve();
            }
          });
        });

        const resp = await fetch(whipUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp' },
          body: pc.localDescription?.sdp || '',
        });
        if (!resp.ok) {
          throw new Error(`Live broadcast ingest returned HTTP ${resp.status}.`);
        }
        const answerSdp = await resp.text();
        await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
        if (!cancelled) {
          setBroadcasting(true);
          onBroadcastStateChange?.(true);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to start camera/microphone broadcast.');
          setBroadcasting(false);
          onBroadcastStateChange?.(false);
        }
      } finally {
        if (!cancelled) setConnecting(false);
      }
    };

    void startWhip();

    return () => {
      cancelled = true;
      guestNodesRef.current.forEach((n) => {
        try {
          n.source.disconnect();
        } catch {
          // ignore
        }
      });
      guestNodesRef.current.clear();
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      mixDestRef.current = null;
      hostMicGainRef.current = null;
    };
  }, [isHost, isLive, whipUrl, retryTick]);

  // Customer low-latency WHEP viewer with HLS fallback (ZERO LiveKit viewer cost!)
  useEffect(() => {
    if (isHost || !isLive) return;
    let cancelled = false;
    let whepPc: RTCPeerConnection | null = null;

    const startViewer = async () => {
      setConnecting(true);
      setError(null);

      // Prefer WHEP for sub-second interactive live shopping playback
      if (whepUrl) {
        try {
          const pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
          });
          whepPc = pc;
          pc.addTransceiver('video', { direction: 'recvonly' });
          pc.addTransceiver('audio', { direction: 'recvonly' });
          const remoteStream = new MediaStream();
          pc.ontrack = (event) => {
            remoteStream.addTrack(event.track);
            if (videoRef.current) {
              videoRef.current.srcObject = remoteStream;
              videoRef.current.play().then(() => setPlaying(true)).catch(() => {});
            }
          };
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          const res = await fetch(whepUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/sdp' },
            body: offer.sdp || '',
          });
          if (!res.ok) throw new Error('WHEP playback unavailable');
          const answerSdp = await res.text();
          await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
          if (!cancelled) {
            setPlaying(true);
            setConnecting(false);
            return;
          }
        } catch {
          if (whepPc) {
            whepPc.close();
            whepPc = null;
          }
        }
      }

      // Native HLS fallback (Safari/iOS & compatible browsers)
      if (hlsUrl && videoRef.current) {
        videoRef.current.src = hlsUrl;
        videoRef.current
          .play()
          .then(() => {
            if (!cancelled) setPlaying(true);
          })
          .catch(() => {
            if (!cancelled) setError('Tap play or unmute to start watching the live stream.');
          });
      }
      if (!cancelled) setConnecting(false);
    };

    void startViewer();
    return () => {
      cancelled = true;
      if (whepPc) whepPc.close();
    };
  }, [isHost, isLive, whepUrl, hlsUrl, retryTick]);

  const toggleCam = () => {
    const next = !camEnabled;
    setCamEnabled(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
  };

  const toggleMic = () => {
    const next = !micEnabled;
    setMicEnabled(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    if (hostMicGainRef.current && audioCtxRef.current) {
      hostMicGainRef.current.gain.setValueAtTime(next ? 1 : 0, audioCtxRef.current.currentTime);
    }
  };

  const flipCamera = async () => {
    if (!isHost || switchingCam) return;
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    const currentStream = localStreamRef.current;

    if (!currentStream) {
      setFacingMode(nextFacing);
      return;
    }

    setSwitchingCam(true);
    setError(null);
    const oldVideoTrack = currentStream.getVideoTracks()[0] || null;
    const oldDeviceId = oldVideoTrack?.getSettings?.().deviceId;

    const acquireNewVideoStream = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: { exact: nextFacing } },
          audio: false,
        });
      } catch {
        // Fallback: enumerate physical cameras and pick a different deviceId
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          if (videoInputs.length > 1) {
            const labelMatch = videoInputs.find((d) =>
              nextFacing === 'environment'
                ? /back|rear|environment/i.test(d.label)
                : /front|user|selfie/i.test(d.label),
            );
            const fallbackOther = videoInputs.find((d) => d.deviceId && d.deviceId !== oldDeviceId);
            const chosen = labelMatch && labelMatch.deviceId !== oldDeviceId ? labelMatch : fallbackOther;
            if (chosen?.deviceId) {
              return await navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 1280 }, height: { ideal: 720 }, deviceId: { exact: chosen.deviceId } },
                audio: false,
              });
            }
          }
        } catch {
          // fall through to soft facingMode constraint
        }
        return await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: nextFacing },
          audio: false,
        });
      }
    };

    try {
      const nextStream = await acquireNewVideoStream();
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        nextStream.getTracks().forEach((t) => t.stop());
        throw new Error('No camera stream available.');
      }
      newVideoTrack.enabled = camEnabled;

      // Replace outbound WebRTC track cleanly without dropping the live broadcast
      const pc = pcRef.current;
      if (pc) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        }
      }

      if (oldVideoTrack) {
        currentStream.removeTrack(oldVideoTrack);
        oldVideoTrack.stop();
      }
      currentStream.addTrack(newVideoTrack);

      if (videoRef.current) {
        videoRef.current.srcObject = currentStream;
        await videoRef.current.play().catch(() => {});
      }

      setFacingMode(nextFacing);
    } catch (err) {
      setError(err instanceof Error ? `Could not switch camera: ${err.message}` : 'Could not switch camera.');
    } finally {
      setSwitchingCam(false);
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      containerRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div
      ref={containerRef}
      className={
        fullStage
          ? 'relative h-full w-full overflow-hidden bg-[#02140c]'
          : 'relative aspect-video w-full overflow-hidden rounded-2xl border border-[#1a6e43]/60 bg-[#02190f] shadow-2xl'
      }
    >
      <video
        ref={videoRef}
        playsInline
        autoPlay
        muted={isHost || muted}
        className={`h-full w-full ${fitMode === 'contain' ? 'object-contain bg-black' : 'object-cover'} ${
          isHost && facingMode === 'user' ? 'scale-x-[-1]' : ''
        }`}
      />

      {/* Top status badges (hidden in viewerMode where the overlay header shows host & live status) */}
      {!viewerMode && (
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
          {isLive && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ef4444] px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-white shadow">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
              Live
            </span>
          )}
          {streamTier === 'PREMIUM' && (
            <span className="rounded-full bg-[#facc15] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#052917] shadow">
              Premium Live
            </span>
          )}
          {isHost && audioMixStatus === 'MIXING_PUBLIC' && (
            <span className="rounded-full bg-emerald-500/90 px-2.5 py-1 text-[11px] font-bold text-white shadow">
              Public Voice On-Air
            </span>
          )}
        </div>
      )}

      {/* Top-right speaker indicator */}
      <button
        type="button"
        onClick={() => {
          if (isHost) toggleMic();
          else setMuted((m) => !m);
        }}
        className={`absolute z-20 flex items-center justify-center rounded-full text-white shadow-lg transition ${
          viewerMode
            ? 'right-3 top-16 h-10 w-10 border border-white/20 bg-black/45 backdrop-blur-sm hover:bg-black/65'
            : 'right-3 top-3 h-10 w-10 rounded-xl bg-[#16a34a] hover:bg-[#15803d]'
        }`}
        title={isHost ? (micEnabled ? 'Mute Host Microphone' : 'Unmute Host Microphone') : muted ? 'Unmute Stream' : 'Mute Stream'}
      >
        {(isHost ? !micEnabled : muted) ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>

      {/* Connecting / Error overlay */}
      {(connecting || error || (!playing && !broadcasting && !isHost && isLive)) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#02190f]/75 px-4 text-center backdrop-blur-[2px]">
          {connecting ? (
            <>
              <Radio className="mb-2 h-8 w-8 animate-pulse text-[#facc15]" />
              <p className="text-sm font-semibold text-white">Connecting to Dwadie Live Stream…</p>
            </>
          ) : error ? (
            <>
              <AlertCircle className="mb-2 h-8 w-8 text-amber-400" />
              <p className="max-w-sm text-sm font-medium text-white">{error}</p>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="pointer-events-auto mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#16a34a] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#15803d]"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry Stream
              </button>
            </>
          ) : (
            <>
              <Radio className="mb-2 h-8 w-8 text-emerald-400" />
              <p className="text-sm font-semibold text-white">Waiting for trader broadcast signal…</p>
              <p className="mt-1 text-xs text-emerald-200/80">{title}</p>
            </>
          )}
        </div>
      )}

      {/* Bottom identity + media control bar (hidden in viewerMode where viewer overlay takes over) */}
      {viewerMode ? (
        <div className="absolute right-3 top-[7.25rem] z-20 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/65"
            title={fitMode === 'cover' ? 'Fit full video frame' : 'Fill screen'}
            aria-label={fitMode === 'cover' ? 'Fit full video frame' : 'Fill screen'}
          >
            {fitMode === 'cover' ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/65"
            title="Fullscreen"
            aria-label="Fullscreen"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div
          className={`absolute inset-x-0 z-20 flex items-end justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 pt-10 sm:px-4 ${
            fullStage ? 'bottom-0 pb-3' : 'bottom-0 pb-3'
          }`}
        >
          <div className="min-w-0 pr-2">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-extrabold text-white drop-shadow sm:text-sm">{traderName}</span>
              {verified && <BadgeCheck className="h-4 w-4 shrink-0 text-[#facc15]" />}
            </div>
            {traderLocation && (
              <p className="flex items-center gap-1 text-[11px] text-emerald-100/90">
                <MapPin className="h-3 w-3 shrink-0 text-[#10b981]" />
                <span className="truncate">{traderLocation}</span>
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {isHost && (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg text-white backdrop-blur-sm transition ${
                    micEnabled ? 'bg-black/50 border border-white/20 hover:bg-white/25' : 'bg-[#ef4444] hover:bg-red-600'
                  }`}
                  title={micEnabled ? 'Mute Microphone' : 'Unmute Microphone'}
                >
                  {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={toggleCam}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg text-white backdrop-blur-sm transition ${
                    camEnabled ? 'bg-black/50 border border-white/20 hover:bg-white/25' : 'bg-[#ef4444] hover:bg-red-600'
                  }`}
                  title={camEnabled ? 'Turn Camera Off' : 'Turn Camera On'}
                >
                  {camEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  disabled={switchingCam}
                  onClick={() => void flipCamera()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/25 bg-black/60 px-2.5 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/25 disabled:opacity-50"
                  title={facingMode === 'user' ? 'Switch to back camera' : 'Switch to front camera'}
                  aria-label={facingMode === 'user' ? 'Switch to back camera' : 'Switch to front camera'}
                >
                  <SwitchCamera className="h-4 w-4" />
                  <span>{facingMode === 'user' ? 'Back' : 'Front'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-black/50 text-white backdrop-blur-sm transition hover:bg-white/25"
              title={fitMode === 'cover' ? 'Fit full video frame' : 'Fill screen'}
            >
              {fitMode === 'cover' ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 bg-black/50 text-white backdrop-blur-sm transition hover:bg-white/25"
              title="Fullscreen"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
