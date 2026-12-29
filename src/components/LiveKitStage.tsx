import { useEffect, useRef, useState } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type LocalVideoTrack,
  type Participant,
} from 'livekit-client';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Volume2,
  Eye,
  AlertCircle,
  ShieldAlert,
  Maximize2,
  Minimize2,
  SwitchCamera,
  Loader2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';

interface TokenResponse {
  configured: boolean;
  provider: 'LIVEKIT' | 'SIGNALING_ONLY';
  url?: string;
  roomName?: string;
  token?: string;
  identity?: string;
  role?: 'HOST' | 'SPEAKER' | 'VIEWER' | 'OBSERVER';
  canPublishAudio?: boolean;
  canPublishVideo?: boolean;
  isHost?: boolean;
  isObserver?: boolean;
  traderRestricted?: boolean;
  note?: string;
  error?: string;
}

interface ParticipantMeta {
  role?: string;
  marketId?: string | null;
}

function parseMeta(raw: string | undefined): ParticipantMeta {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ParticipantMeta;
  } catch {
    return {};
  }
}

function AttachedVideo({
  track,
  muted,
  mirror,
  className,
}: {
  track: RemoteTrack | LocalVideoTrack;
  muted?: boolean;
  mirror?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${className || 'h-full w-full object-cover'} ${mirror ? 'scale-x-[-1]' : ''}`}
    />
  );
}

interface TileItem {
  identity: string;
  displayName: string;
  role: string;
  isLocal: boolean;
  videoTrack: RemoteTrack | LocalVideoTrack | null;
  hasAudio: boolean;
}

interface LiveKitStageProps {
  sessionId: string;
  traderName: string;
  bannerUrl?: string | null;
  isHost: boolean;
  isRestricted: boolean;
  isObserver: boolean;
  permissionKey: string;
  onNotice?: (msg: string) => void;
  fullStage?: boolean;
  viewerMode?: boolean;
}

export function LiveKitStage({
  sessionId,
  traderName,
  bannerUrl,
  isHost,
  isRestricted,
  isObserver,
  permissionKey,
  onNotice,
  fullStage = false,
  viewerMode = false,
}: LiveKitStageProps) {
  const roomRef = useRef<Room | null>(null);
  const audioContainerRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'UNCONFIGURED' | 'ERROR'>('IDLE');
  const [statusNote, setStatusNote] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);

  const [canPublishAudio, setCanPublishAudio] = useState(false);
  const [canPublishVideo, setCanPublishVideo] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const [mediaBusy, setMediaBusy] = useState(false);
  const [switchingCam, setSwitchingCam] = useState(false);

  const [tiles, setTiles] = useState<TileItem[]>([]);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>('cover');

  const rebuildTiles = (room: Room) => {
    const items: TileItem[] = [];

    const addParticipant = (p: Participant, isLocal: boolean) => {
      const meta = parseMeta(p.metadata);
      let videoTrack: RemoteTrack | LocalVideoTrack | null = null;
      let hasAudio = false;

      p.videoTrackPublications.forEach((pub) => {
        if (pub.track && pub.source === Track.Source.Camera && !pub.isMuted) {
          videoTrack = pub.track as RemoteTrack | LocalVideoTrack;
        }
      });
      p.audioTrackPublications.forEach((pub) => {
        if (pub.track && pub.source === Track.Source.Microphone && !pub.isMuted) {
          hasAudio = true;
        }
      });

      const role = meta.role || (isLocal && isHost ? 'HOST' : 'VIEWER');
      // Only include host or participants actively publishing media
      if (role === 'HOST' || videoTrack || hasAudio) {
        items.push({
          identity: p.identity,
          displayName: p.name || (role === 'HOST' ? traderName : 'Participant'),
          role,
          isLocal,
          videoTrack,
          hasAudio,
        });
      }
    };

    addParticipant(room.localParticipant, true);
    room.remoteParticipants.forEach((rp: RemoteParticipant) => {
      addParticipant(rp, false);
    });

    setTiles(items);
  };

  useEffect(() => {
    let cancelled = false;
    let activeRoom: Room | null = null;

    const connect = async () => {
      setStatus('CONNECTING');
      setStatusNote('');

      try {
        const res = await apiFetch(`/api/live/sessions/${sessionId}/token`, {
          method: 'POST',
        });
        const json = (await res.json()) as TokenResponse;
        if (cancelled) return;

        if (!res.ok) {
          setStatus('ERROR');
          setStatusNote(json.error || 'Could not authorize live video room.');
          return;
        }

        if (!json.configured || !json.url || !json.token) {
          setStatus('UNCONFIGURED');
          setStatusNote(
            json.note || 'Real-time chat active. Live video & audio server is not configured yet.',
          );
          return;
        }

        setCanPublishAudio(Boolean(json.canPublishAudio));
        setCanPublishVideo(Boolean(json.canPublishVideo));

        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
        });
        activeRoom = room;
        roomRef.current = room;

        const sync = () => {
          if (!cancelled) rebuildTiles(room);
        };

        room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (track.kind === Track.Kind.Audio && audioContainerRef.current) {
            const el = track.attach();
            el.dataset.lkTrackSid = track.sid || '';
            audioContainerRef.current.appendChild(el);
          }
          sync();
        });

        room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach().forEach((el) => el.remove());
          sync();
        });

        room.on(RoomEvent.TrackMuted, sync);
        room.on(RoomEvent.TrackUnmuted, sync);
        room.on(RoomEvent.LocalTrackPublished, sync);
        room.on(RoomEvent.LocalTrackUnpublished, sync);
        room.on(RoomEvent.ParticipantConnected, sync);
        room.on(RoomEvent.ParticipantDisconnected, sync);
        room.on(RoomEvent.ParticipantPermissionsChanged, (prev, p) => {
          if (p.identity === room.localParticipant.identity) {
            const sources = p.permissions?.canPublishSources || [];
            // LiveKit protobuf TrackSource: CAMERA = 1, MICROPHONE = 2
            const allowVideo = Boolean(p.permissions?.canPublish && (sources.length === 0 || sources.includes(1)));
            const allowAudio = Boolean(p.permissions?.canPublish && (sources.length === 0 || sources.includes(2)));
            setCanPublishAudio(allowAudio);
            setCanPublishVideo(allowVideo);
            if (!allowAudio && prev?.canPublish) {
              setMicOn(false);
              onNotice?.('Your microphone was muted by the host.');
            }
            if (!allowVideo && prev?.canPublish) {
              setCamOn(false);
            }
          }
          sync();
        });

        room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
          setAudioBlocked(!room.canPlaybackAudio);
        });

        room.on(RoomEvent.Reconnecting, () => setStatus('RECONNECTING'));
        room.on(RoomEvent.Reconnected, () => {
          setStatus('CONNECTED');
          sync();
        });
        room.on(RoomEvent.Disconnected, () => {
          if (!cancelled) {
            setMicOn(false);
            setCamOn(false);
            setTiles([]);
          }
        });

        await room.connect(json.url, json.token);
        if (cancelled) {
          await room.disconnect();
          return;
        }

        setStatus('CONNECTED');
        setAudioBlocked(!room.canPlaybackAudio);
        sync();
      } catch (err) {
        if (!cancelled) {
          setStatus('ERROR');
          setStatusNote(err instanceof Error ? err.message : 'Unable to connect to the live video server.');
        }
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (activeRoom) {
        void activeRoom.disconnect();
      }
      roomRef.current = null;
      if (audioContainerRef.current) {
        audioContainerRef.current.replaceChildren();
      }
    };
  }, [sessionId, permissionKey, reconnectTick]);

  const toggleMic = async () => {
    const room = roomRef.current;
    if (!room || !canPublishAudio || isRestricted) return;
    setMediaBusy(true);
    try {
      const next = !micOn;
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
      rebuildTiles(room);
      if (next) {
        onNotice?.('Your microphone is live. Safety reminder: do not share phone numbers, WhatsApp, MoMo, or personal addresses on audio.');
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? `Microphone error: ${err.message}` : 'Allow microphone access in your browser.');
    } finally {
      setMediaBusy(false);
    }
  };

  const detectFacingFromTrack = (
    track: MediaStreamTrack | null | undefined,
    fallback: 'user' | 'environment',
  ): 'user' | 'environment' => {
    const rawFacing = track?.getSettings?.().facingMode;
    if (rawFacing === 'user' || rawFacing === 'environment') return rawFacing;
    const label = track?.label || '';
    if (/back|rear|environment|world/i.test(label)) return 'environment';
    if (/front|user|selfie|facetime/i.test(label)) return 'user';
    return fallback;
  };

  const toggleCamera = async () => {
    const room = roomRef.current;
    if (!room || !canPublishVideo || isRestricted) return;
    setMediaBusy(true);
    try {
      const next = !camOn;
      await room.localParticipant.setCameraEnabled(next, next ? { facingMode: facingModeRef.current } : undefined);
      setCamOn(next);
      if (next) {
        const camTrack = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
        const detected = detectFacingFromTrack(camTrack?.mediaStreamTrack, facingModeRef.current);
        facingModeRef.current = detected;
        setFacingMode(detected);
        onNotice?.('Your camera is live. Safety reminder: do not show phone numbers, WhatsApp, bank/MoMo details, or addresses on camera.');
      }
      rebuildTiles(room);
    } catch (err) {
      onNotice?.(err instanceof Error ? `Camera error: ${err.message}` : 'Allow camera access in your browser.');
    } finally {
      setMediaBusy(false);
    }
  };

  const flipCamera = async () => {
    const room = roomRef.current;
    const camPub = room?.localParticipant.getTrackPublication(Track.Source.Camera);
    const localVideo = camPub?.track as LocalVideoTrack | undefined;
    const oldTrack = localVideo?.mediaStreamTrack;
    const currentFacing = detectFacingFromTrack(oldTrack, facingModeRef.current);
    const nextFacing: 'user' | 'environment' = currentFacing === 'user' ? 'environment' : 'user';

    if (!room || !camOn) {
      facingModeRef.current = nextFacing;
      setFacingMode(nextFacing);
      onNotice?.(
        nextFacing === 'environment'
          ? 'Back camera selected. Turn on your camera to broadcast with the rear lens.'
          : 'Front camera selected. Turn on your camera to broadcast with the selfie lens.',
      );
      return;
    }

    setMediaBusy(true);
    setSwitchingCam(true);
    const oldDeviceId = oldTrack?.getSettings?.().deviceId;

    // Enumerate devices BEFORE turning off camera so browser keeps human-readable labels
    let videoInputs: MediaDeviceInfo[] = [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      videoInputs = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
    } catch {
      videoInputs = [];
    }

    const isTargetLabel = (label: string) =>
      nextFacing === 'environment'
        ? /back|rear|environment|world/i.test(label)
        : /front|user|selfie|facetime/i.test(label);
    const isCurrentLabel = (label: string) =>
      currentFacing === 'environment'
        ? /back|rear|environment|world/i.test(label)
        : /front|user|selfie|facetime/i.test(label);

    const exactLabelDevice = videoInputs.find((d) => d.deviceId !== oldDeviceId && isTargetLabel(d.label));
    const nonSameFacingOther = videoInputs.find(
      (d) => d.deviceId !== oldDeviceId && (!d.label || !isCurrentLabel(d.label)),
    );
    const anyOtherDevice = videoInputs.find((d) => d.deviceId !== oldDeviceId);

    // Release active hardware track cleanly first — avoids Android/iOS NotReadableError & stale rear lens lock
    try {
      await room.localParticipant.setCameraEnabled(false);
    } catch {
      // continue to attempt re-enabling
    }
    await new Promise((r) => setTimeout(r, 150));

    const tryEnable = async (opts: { facingMode?: 'user' | 'environment' | { exact: 'user' | 'environment' }; deviceId?: string | { exact: string } }) => {
      try {
        await room.localParticipant.setCameraEnabled(true, opts as Parameters<typeof room.localParticipant.setCameraEnabled>[1]);
        return true;
      } catch {
        return false;
      }
    };

    try {
      let switched = false;

      // 1. Exact facingMode (cleanest on phones with multiple rear lenses)
      switched = await tryEnable({ facingMode: { exact: nextFacing } });

      // 2. Label-matched opposite camera deviceId
      if (!switched && exactLabelDevice) {
        switched = await tryEnable({ deviceId: { exact: exactLabelDevice.deviceId } });
      }

      // 3. Another camera not labeled with the old facing direction
      if (!switched && nonSameFacingOther) {
        switched = await tryEnable({ deviceId: { exact: nonSameFacingOther.deviceId } });
      }

      // 4. Soft facingMode
      if (!switched) {
        switched = await tryEnable({ facingMode: nextFacing });
      }

      // 5. Any other distinct camera (e.g. dual USB webcams on desktop)
      if (!switched && anyOtherDevice) {
        switched = await tryEnable({ deviceId: { exact: anyOtherDevice.deviceId } });
      }

      if (!switched) {
        // Restore previous camera so the live room doesn't go black
        const restored =
          (oldDeviceId ? await tryEnable({ deviceId: { exact: oldDeviceId } }) : false) ||
          (await tryEnable({ facingMode: currentFacing })) ||
          (await tryEnable({}));
        setCamOn(restored);
        onNotice?.(
          videoInputs.length <= 1
            ? 'Only one camera was detected on this device.'
            : 'Could not switch camera. Kept your active camera on.',
        );
        rebuildTiles(room);
        return;
      }

      const newTrack = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
      const detected = detectFacingFromTrack(newTrack?.mediaStreamTrack, nextFacing);
      facingModeRef.current = detected;
      setFacingMode(detected);
      setCamOn(true);
      rebuildTiles(room);
      onNotice?.(detected === 'environment' ? 'Switched to back camera.' : 'Switched to front camera.');
    } catch (err) {
      onNotice?.(err instanceof Error ? `Could not switch camera: ${err.message}` : 'Camera switch failed.');
    } finally {
      setMediaBusy(false);
      setSwitchingCam(false);
    }
  };

  const enableAudio = async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      setAudioBlocked(!room.canPlaybackAudio);
    } catch {
      // browser kept autoplay blocked
    }
  };

  const hostTile = tiles.find((t) => t.role === 'HOST') || tiles.find((t) => t.videoTrack) || null;
  const sideTiles = tiles.filter((t) => t !== hostTile && (t.videoTrack || t.hasAudio));

  return (
    <div className={fullStage ? 'relative h-full w-full' : 'space-y-3'}>
      {/* Hidden container for LiveKit remote audio playback */}
      <div ref={audioContainerRef} className="hidden" aria-hidden="true" />

      {/* Main Live Broadcast Stage */}
      <div
        className={
          fullStage
            ? 'relative h-full w-full overflow-hidden bg-[#05080f]'
            : 'relative overflow-hidden rounded-2xl border border-violet-500/25 bg-[#090616] aspect-[16/10] sm:aspect-[16/9]'
        }
      >
        {hostTile?.videoTrack ? (
          <AttachedVideo
            track={hostTile.videoTrack}
            muted={hostTile.isLocal}
            mirror={hostTile.isLocal && facingMode === 'user'}
            className={`h-full w-full ${fitMode === 'contain' ? 'object-contain bg-black' : 'object-cover'}`}
          />
        ) : (
          <img
            src={bannerUrl || '/images/hero_live_market.jpg'}
            alt={traderName}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-65"
          />
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/40" />

        {/* Top Status Badges */}
        <div className={`absolute left-3 right-3 flex flex-wrap items-center justify-between gap-2 ${viewerMode ? 'top-16 z-20' : 'top-3'}`}>
          {!viewerMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
                <Radio
                  className={`h-3.5 w-3.5 ${
                    status === 'CONNECTED'
                      ? 'text-emerald-400'
                      : status === 'CONNECTING' || status === 'RECONNECTING'
                        ? 'text-amber-400 animate-pulse'
                        : 'text-slate-400'
                  }`}
                />
                {status === 'CONNECTED'
                  ? 'Live Video Connected'
                  : status === 'CONNECTING'
                    ? 'Connecting video...'
                    : status === 'RECONNECTING'
                      ? 'Reconnecting...'
                      : status === 'UNCONFIGURED'
                        ? 'Signaling Only'
                        : 'Video Offline'}
              </span>
              {isObserver && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/25 border border-amber-400/40 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100 backdrop-blur-sm">
                  <Eye className="h-3.5 w-3.5" />
                  Watching Live · Read Only
                </span>
              )}
            </div>
          ) : (
            <div />
          )}

          {audioBlocked && status === 'CONNECTED' && (
            <button
              onClick={() => void enableAudio()}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg hover:bg-emerald-400 motion-safe:animate-pulse"
            >
              <Volume2 className="h-4 w-4" />
              Tap to Hear Live Audio
            </button>
          )}
        </div>

        {/* Center Info When Host Camera Is Off */}
        {!hostTile?.videoTrack && status === 'CONNECTED' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <p className="rounded-xl bg-black/65 px-4 py-2 text-xs text-violet-100 backdrop-blur-sm">
              {isHost
                ? isRestricted
                  ? 'Publishing paused until your monthly subscription is settled.'
                  : 'Connected to live stream — tap "Turn Camera On" below to start broadcasting.'
                : `Waiting for ${traderName} to turn on their camera...`}
            </p>
          </div>
        )}

        {/* Error / Unconfigured Notice */}
        {(status === 'ERROR' || status === 'UNCONFIGURED') && statusNote && (
          <div className="absolute bottom-16 left-3 right-3 sm:left-auto sm:max-w-sm rounded-lg border border-amber-400/35 bg-black/80 px-3 py-2 text-[11px] text-amber-200 backdrop-blur-sm flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <p>{statusNote}</p>
              {status === 'ERROR' && (
                <button
                  onClick={() => setReconnectTick((n) => n + 1)}
                  className="inline-flex items-center gap-1 font-semibold text-white underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry connection
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom Host / Approved Speaker Media Controls */}
        {viewerMode ? (
          <div className="absolute right-3 top-16 z-20 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/65"
              title={fitMode === 'cover' ? 'Fit full frame' : 'Fill screen'}
              aria-label={fitMode === 'cover' ? 'Fit full frame' : 'Fill screen'}
            >
              {fitMode === 'cover' ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            {status === 'CONNECTED' && canPublishAudio && !isRestricted && (
              <button
                disabled={mediaBusy}
                onClick={() => void toggleMic()}
                className={`flex h-10 w-10 items-center justify-center rounded-full text-white shadow transition disabled:opacity-50 ${
                  micOn
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'border border-white/25 bg-black/55 hover:bg-black/75'
                }`}
                title={micOn ? 'Mute mic' : 'Unmute mic'}
                aria-label={micOn ? 'Mute mic' : 'Unmute mic'}
              >
                {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
              </button>
            )}
          </div>
        ) : (
          <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-white drop-shadow">
              {hostTile ? `${hostTile.displayName} ${hostTile.role === 'HOST' ? '(Host)' : ''}` : traderName}
            </div>

            {status === 'CONNECTED' && (canPublishVideo || canPublishAudio) && !isRestricted && (
              <div className="flex flex-wrap items-center gap-2">
                {canPublishAudio && (
                  <button
                    disabled={mediaBusy}
                    onClick={() => void toggleMic()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      micOn
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-black/70 border border-white/25 text-white hover:bg-white/20'
                    }`}
                  >
                    {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                    {micOn ? 'Mic Live' : 'Unmute Mic'}
                  </button>
                )}

                {canPublishVideo && (
                  <button
                    disabled={mediaBusy}
                    onClick={() => void toggleCamera()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      camOn
                        ? 'bg-rose-600 text-white hover:bg-rose-500'
                        : 'bg-violet-600 text-white hover:bg-violet-500'
                    }`}
                  >
                    {camOn ? <Camera className="h-3.5 w-3.5" /> : <CameraOff className="h-3.5 w-3.5" />}
                    {camOn ? 'Camera On' : 'Turn Camera On'}
                  </button>
                )}

                {canPublishVideo && (
                  <button
                    type="button"
                    disabled={mediaBusy || switchingCam}
                    onClick={() => void flipCamera()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-black/70 px-2.5 py-2 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-60"
                    title={facingMode === 'user' ? 'Switch to back camera' : 'Switch to front camera'}
                    aria-label={facingMode === 'user' ? 'Switch to back camera' : 'Switch to front camera'}
                  >
                    {switchingCam ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <SwitchCamera className="h-3.5 w-3.5" />
                    )}
                    {switchingCam ? 'Switching…' : facingMode === 'user' ? 'Back' : 'Front'}
                  </button>
                )}

                {fullStage && (
                  <button
                    type="button"
                    onClick={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}
                    className="inline-flex items-center justify-center rounded-lg border border-white/25 bg-black/60 p-2 text-white hover:bg-white/20"
                    title={fitMode === 'cover' ? 'Fit full frame' : 'Fill screen'}
                  >
                    {fitMode === 'cover' ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
            )}

            {fullStage && !(status === 'CONNECTED' && (canPublishVideo || canPublishAudio) && !isRestricted) && (
              <button
                type="button"
                onClick={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}
                className="inline-flex items-center justify-center rounded-lg border border-white/25 bg-black/60 p-2 text-white hover:bg-white/20"
                title={fitMode === 'cover' ? 'Fit full frame' : 'Fill screen'}
              >
                {fitMode === 'cover' ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Co-Speakers / Approved Customer Video Strip */}
      {sideTiles.length > 0 && (
        <div
          className={
            fullStage
              ? 'pointer-events-none absolute right-3 top-14 z-10 flex flex-col gap-2 w-28 sm:w-36'
              : 'grid grid-cols-2 gap-3 sm:grid-cols-4'
          }
        >
          {sideTiles.map((tile) => (
            <div
              key={tile.identity}
              className="pointer-events-auto relative overflow-hidden rounded-xl border border-white/20 bg-[#15102c] aspect-video shadow-lg"
            >
              {tile.videoTrack ? (
                <AttachedVideo
                  track={tile.videoTrack}
                  muted={tile.isLocal}
                  mirror={tile.isLocal && facingMode === 'user'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-violet-900/60 to-indigo-900/60">
                  <Mic className="h-5 w-5 text-emerald-400" />
                </div>
              )}
              <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] text-white backdrop-blur-sm">
                <span className="truncate">{tile.displayName}</span>
                {tile.hasAudio && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0 ml-1" />}
              </div>
            </div>
          ))}
        </div>
      )}
      {/* Always-visible Audio & Video Safe Stream Bar (only in non-fullStage mode; in fullStage it lives inside the Controls/Safety tab) */}
      {!fullStage && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-950/45 px-3.5 py-2 text-[11px] text-amber-100">
          <span className="inline-flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>
              <strong className="text-amber-200">Safe Stream Guard:</strong> Never say or show phone numbers, WhatsApp, MoMo, bank details, or home/shop addresses on live audio, video, or chat.
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
