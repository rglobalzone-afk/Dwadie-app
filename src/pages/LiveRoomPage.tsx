import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  Flag,
  HelpCircle,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pin,
  Radio,
  Send,
  Shield,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Truck,
  Users,
  X,
  AlertCircle,
  StopCircle,
  Handshake,
} from 'lucide-react';
import { ActivationGateModal } from '../components/ActivationGateModal.tsx';
import { CloudflareStreamPlayer } from '../components/CloudflareStreamPlayer.tsx';
import { LiveKitStage } from '../components/LiveKitStage.tsx';
import { TraderVoiceControlPanel } from '../components/TraderVoiceControlPanel.tsx';
import { VoiceGuestBridge } from '../components/VoiceGuestBridge.tsx';
import { detectRestrictedContactInfo, LIVE_SAFETY_RULES } from '../lib/contactGuard.ts';
import { apiFetch, auth, getSessionToken } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type {
  HybridStreamingStatus,
  LiveSessionRecord,
  ProductRecord,
  TraderRecord,
  TraderVoiceEntitlement,
  VoiceRequestRecord,
  VoiceSessionRecord,
} from '../types.ts';

interface LiveMessage {
  id: string;
  senderName: string;
  senderRole: string;
  senderMarketId?: string | null;
  kind: string;
  body: string;
  isPrivateToHost?: boolean;
  createdAt: string;
}

interface LiveParticipant {
  userId: string;
  displayName: string;
  role: string;
  marketId?: string | null;
  handRaised?: boolean;
  speakRequested?: boolean;
  videoRequested?: boolean;
  canSpeak?: boolean;
  canVideo?: boolean;
  isMuted?: boolean;
}

interface RecentPurchase {
  id: string;
  customerMarketId: string;
  productSummary: string;
  status: string;
  createdAt: string;
}

interface SessionPayload {
  session: LiveSessionRecord;
  trader: TraderRecord;
  products: ProductRecord[];
  activeProduct: ProductRecord | null;
  participants: LiveParticipant[];
  messages: LiveMessage[];
  recentPurchases: RecentPurchase[];
  voiceRequests: VoiceRequestRecord[];
  activeVoiceSessions: VoiceSessionRecord[];
  myVoiceRequest: VoiceRequestRecord | null;
  myVoiceSession: VoiceSessionRecord | null;
  entitlement: TraderVoiceEntitlement | null;
  traderVoiceUsage: { totalMinutes?: string } | null;
  streamingStatus: HybridStreamingStatus;
  cloudflarePlayback: { hlsUrl: string | null; whepUrl: string | null; signed: boolean };
  cloudflareHostIngest: { whipUrl: string } | null;
  canJoinLive: boolean;
  canParticipate: boolean;
  activationRequired: boolean;
  activationFee: string;
  streamingUsage?: {
    dailyStreamingHours: number;
    dailyLimitMinutes: number;
    streamingMinutesUsedToday: number;
    streamingMinutesRemainingToday: number;
    streamingLimitReached: boolean;
    resetsAtUtc: string;
  } | null;
  providerStatus: { provider: string; configured: boolean; note: string };
  politeReminderText?: string;
}

type ChatTab = 'ALL' | 'QUESTIONS' | 'OFFERS' | 'PRODUCTS';

const AVATAR_PALETTE = [
  'bg-blue-600',
  'bg-purple-600',
  'bg-emerald-600',
  'bg-amber-600',
  'bg-rose-600',
  'bg-cyan-600',
  'bg-indigo-600',
  'bg-teal-600',
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function initials(name: string): string {
  return (name || 'D')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

function formatClock(startedAt?: string | null, tick?: number): string {
  void tick;
  if (!startedAt) return '00:00:00';
  const total = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LiveRoomPage({ sessionId }: { sessionId: string }) {
  const { user, settings } = useAuth();
  const [data, setData] = useState<SessionPayload | null>(null);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);
  const [recentPurchases, setRecentPurchases] = useState<RecentPurchase[]>([]);
  const [voiceRequests, setVoiceRequests] = useState<VoiceRequestRecord[]>([]);
  const [activeVoiceSessions, setActiveVoiceSessions] = useState<VoiceSessionRecord[]>([]);
  const [myVoiceRequest, setMyVoiceRequest] = useState<VoiceRequestRecord | null>(null);
  const [myVoiceSession, setMyVoiceSession] = useState<VoiceSessionRecord | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [registeredViewerCount, setRegisteredViewerCount] = useState(0);
  const [guestViewerCount, setGuestViewerCount] = useState(0);
  const [activeProduct, setActiveProduct] = useState<ProductRecord | null>(null);
  const [pinnedAnnouncement, setPinnedAnnouncement] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [chatTab, setChatTab] = useState<ChatTab>('ALL');
  const [chatText, setChatText] = useState('');
  const [bargainMode, setBargainMode] = useState(false);
  const [incomingRequest, setIncomingRequest] = useState<{ requestRef: string; productName: string; quantity: number; agreedUnitPrice: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [safetyAlert, setSafetyAlert] = useState('');
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [requestTopic, setRequestTopic] = useState('');
  const [requestPrefMode, setRequestPrefMode] = useState<'PRIVATE' | 'PUBLIC'>('PRIVATE');
  const [publicGuestTracks, setPublicGuestTracks] = useState<MediaStreamTrack[]>([]);
  const [showSafetyGuide, setShowSafetyGuide] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [clockTick, setClockTick] = useState(0);
  const [reportTarget, setReportTarget] = useState<{
    messageId?: string;
    reportedDisplayName?: string;
    messageSnippet?: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<'OFF_APP_CONTACT' | 'SPAM' | 'HARASSMENT' | 'SCAM_FRAUD' | 'COUNTERFEIT' | 'INAPPROPRIATE' | 'OTHER'>('OFF_APP_CONTACT');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const isCustomer = user?.role === 'CUSTOMER';
  const isActivatedCustomer = Boolean(isCustomer && user?.customerProfile?.isActivated);
  const canConverse = Boolean(user && (user.role === 'TRADER' || user.role === 'MAIN_HEAD_ADMIN' || isActivatedCustomer));

  const loadSession = useCallback(async (attempt = 0) => {
    try {
      const r = await apiFetch(`/api/live/sessions/${sessionId}`);
      if (!r.ok) {
        if (r.status === 404) {
          setLoadError('This live market session was not found or has been removed.');
          return;
        }
        throw new Error(`HTTP ${r.status}`);
      }
      const payload = (await r.json()) as SessionPayload;
      setLoadError(null);
      setData(payload);
      setMessages(payload.messages || []);
      setParticipants(payload.participants || []);
      setRecentPurchases(payload.recentPurchases || []);
      setVoiceRequests(payload.voiceRequests || []);
      setActiveVoiceSessions(payload.activeVoiceSessions || []);
      setMyVoiceRequest(payload.myVoiceRequest || null);
      setMyVoiceSession(payload.myVoiceSession || null);
      setViewerCount(payload.session.viewerCount);
      setRegisteredViewerCount(payload.session.registeredViewerCount || 0);
      setGuestViewerCount(payload.session.guestViewerCount || 0);
      setActiveProduct(payload.activeProduct);
      setPinnedAnnouncement(payload.session.pinnedAnnouncement || payload.session.announcement || '');
      setPinDraft(payload.session.pinnedAnnouncement || payload.session.announcement || '');
    } catch {
      if (attempt < 1) {
        window.setTimeout(() => void loadSession(attempt + 1), 650);
        return;
      }
      setLoadError((prev) => prev || 'Could not load this live market session right now. Please try again.');
    }
  }, [sessionId]);

  useEffect(() => {
    void loadSession();
  }, [loadSession, user?.userId, isActivatedCustomer]);

  useEffect(() => {
    if (data?.session.status !== 'LIVE') return;
    const id = setInterval(() => setClockTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [data?.session.status]);

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, chatTab]);

  // WebSocket signaling & live market chat (independent of Cloudflare & LiveKit!)
  useEffect(() => {
    let closed = false;

    if (user && canConverse) {
      void apiFetch(`/api/live/sessions/${sessionId}/join`, { method: 'POST' }).then(async (r) => {
        if (!r.ok && !closed) {
          const json = (await r.json().catch(() => ({}))) as { error?: string };
          if (json.error) setNotice(json.error);
        }
      });
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    wsRef.current = ws;

    ws.onopen = async () => {
      if (user && canConverse) {
        let authToken = getSessionToken();
        if (!authToken && auth.currentUser) {
          try {
            authToken = await auth.currentUser.getIdToken();
          } catch {
            // Fall back to HttpOnly cookie when available
          }
        }
        if (closed || ws.readyState !== WebSocket.OPEN) return;
        ws.send(
          JSON.stringify({
            type: 'room:join',
            sessionId,
            authToken: authToken || undefined,
          }),
        );
      } else {
        ws.send(JSON.stringify({ type: 'room:observe', sessionId }));
      }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { event: string; payload: unknown };
        if (msg.event === 'room:error') {
          const errPayload = msg.payload as { code?: string; message?: string };
          if (errPayload.code === 'ACTIVATION_REQUIRED') {
            if (!user) redirectToRegisterCustomer();
            else setGateOpen(true);
          } else if (errPayload.code === 'CONTACT_BLOCKED') {
            setSafetyAlert(
              errPayload.message ||
                'Blocked: phone numbers, emails, addresses, and off-app contact details cannot be shared in live rooms.',
            );
          } else if (errPayload.message) {
            setNotice(errPayload.message);
          }
        } else if (msg.event === 'presence:updated') {
          const p = msg.payload as {
            viewerCount: number;
            registeredViewerCount?: number;
            guestViewerCount?: number;
            participants: LiveParticipant[];
          };
          setViewerCount(p.viewerCount);
          if (typeof p.registeredViewerCount === 'number') setRegisteredViewerCount(p.registeredViewerCount);
          if (typeof p.guestViewerCount === 'number') setGuestViewerCount(p.guestViewerCount);
          if (p.participants) setParticipants(p.participants);
        } else if (msg.event === 'message:created') {
          const m = msg.payload as LiveMessage;
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        } else if (msg.event === 'product:featured') {
          const p = msg.payload as { product: ProductRecord };
          if (p.product) setActiveProduct(p.product);
        } else if (msg.event === 'announcement:pinned') {
          const p = msg.payload as { text: string };
          setPinnedAnnouncement(p.text || '');
        } else if (msg.event === 'purchase_request:created') {
          setIncomingRequest(msg.payload as { requestRef: string; productName: string; quantity: number; agreedUnitPrice: string });
        } else if (msg.event === 'participant:updated') {
          const u = msg.payload as Partial<LiveParticipant> & { userId: string };
          setParticipants((prev) => prev.map((x) => (x.userId === u.userId ? { ...x, ...u } : x)));
        } else if (msg.event === 'session:status') {
          const s = msg.payload as { status: string };
          setData((prev) => (prev ? { ...prev, session: { ...prev.session, status: s.status } } : prev));
          if (s.status === 'ENDED') {
            setActiveVoiceSessions([]);
            setMyVoiceSession(null);
            setNotice('This live market session has ended.');
          }
        } else if (msg.event === 'voice:queue_updated') {
          const q = (msg.payload as { queue: VoiceRequestRecord[] }).queue || [];
          setVoiceRequests(q);
          if (user) {
            setMyVoiceRequest(q.find((r) => r.userId === user.userId) ?? null);
          }
        } else if (msg.event === 'voice:request_created') {
          void loadSession();
        } else if (msg.event === 'voice:approved') {
          const payload = msg.payload as { voiceSession: VoiceSessionRecord; mode: 'PRIVATE' | 'PUBLIC' };
          setMyVoiceSession(payload.voiceSession);
          setMyVoiceRequest(null);
          setNotice(
            payload.mode === 'PUBLIC'
              ? 'Your request was approved in PUBLIC voice mode. Everyone watching can hear you once the trader unmutes your mic.'
              : 'Your request was approved in PRIVATE voice mode. Only you and the trader can hear each other.',
          );
        } else if (msg.event === 'voice:declined') {
          const p = msg.payload as { reason?: string };
          setMyVoiceRequest(null);
          setNotice(p.reason || 'Your request to speak was declined by the trader.');
        } else if (msg.event === 'voice:session_started') {
          const vs = (msg.payload as { voiceSession: VoiceSessionRecord }).voiceSession;
          if (vs) {
            setActiveVoiceSessions((prev) => (prev.some((x) => x.id === vs.id) ? prev : [...prev, vs]));
            if (user && vs.customerUserId === user.userId) setMyVoiceSession(vs);
          }
        } else if (msg.event === 'voice:mode_changed') {
          const p = msg.payload as { voiceSessionId: string; customerUserId: string; mode: 'PRIVATE' | 'PUBLIC'; notice?: string };
          setActiveVoiceSessions((prev) => prev.map((x) => (x.id === p.voiceSessionId ? { ...x, mode: p.mode } : x)));
          setMyVoiceSession((prev) => (prev && prev.id === p.voiceSessionId ? { ...prev, mode: p.mode } : prev));
          if (p.notice && user?.userId === p.customerUserId) setNotice(p.notice);
        } else if (msg.event === 'voice:mic_updated') {
          const p = msg.payload as { voiceSessionId: string; isMuted: boolean; status: VoiceSessionRecord['status'] };
          setActiveVoiceSessions((prev) => prev.map((x) => (x.id === p.voiceSessionId ? { ...x, isMuted: p.isMuted, status: p.status } : x)));
          setMyVoiceSession((prev) => (prev && prev.id === p.voiceSessionId ? { ...prev, isMuted: p.isMuted, status: p.status } : prev));
        } else if (msg.event === 'voice:reminder_sent') {
          const p = msg.payload as { message: string };
          setNotice(`Trader reminder: ${p.message}`);
        } else if (msg.event === 'voice:session_ended') {
          const p = msg.payload as { voiceSessionId: string; customerUserId: string; politeMessage?: string };
          setActiveVoiceSessions((prev) => prev.filter((x) => x.id !== p.voiceSessionId));
          if (user && p.customerUserId === user.userId) {
            setMyVoiceSession(null);
            setNotice(p.politeMessage || 'Your voice conversation has ended. Thank you for speaking!');
          }
        } else if (msg.event === 'voice:capacity_updated') {
          const p = msg.payload as { voiceMaxParticipants: number };
          setData((prev) => (prev ? { ...prev, session: { ...prev.session, voiceMaxParticipants: p.voiceMaxParticipants } } : prev));
        }
      } catch {
        // ignore malformed frame
      }
    };

    return () => {
      closed = true;
      ws.close();
      wsRef.current = null;
    };
  }, [sessionId, user?.userId, canConverse, loadSession]);

  const sendHeartbeat = useCallback((voiceSessionId: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:voice_heartbeat', sessionId, voiceSessionId }));
    }
  }, [sessionId]);

  const redirectToRegisterCustomer = () => {
    navigate(`/login?mode=register-customer&reason=join-live&returnTo=${encodeURIComponent(`/live/${sessionId}`)}`);
  };

  const redirectToRegisterTrader = () => {
    navigate(`/login?mode=register-trader&returnTo=${encodeURIComponent(`/live/${sessionId}`)}`);
  };

  const requireActivationOrRun = (fn: () => void) => {
    if (!user) {
      redirectToRegisterCustomer();
      return;
    }
    if (!canConverse) {
      setGateOpen(true);
      return;
    }
    fn();
  };

  const sendAction = (type: string, body?: string, kind?: string) => {
    requireActivationOrRun(() => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setNotice('Connecting to live market chat...');
        return;
      }
      wsRef.current.send(JSON.stringify({ type, body, kind }));
    });
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      redirectToRegisterCustomer();
      return;
    }
    if (!canConverse) {
      setGateOpen(true);
      return;
    }
    const trimmed = chatText.trim();
    if (!trimmed) return;
    const guard = detectRestrictedContactInfo(trimmed);
    if (guard.blocked) {
      setSafetyAlert(guard.reason || 'Blocked: phone numbers, WhatsApp, emails, and addresses cannot be shared in live rooms.');
      return;
    }
    setSafetyAlert('');
    const kind =
      chatTab === 'QUESTIONS'
        ? 'QUESTION'
        : bargainMode || chatTab === 'OFFERS'
          ? 'BARGAIN_OFFER'
          : 'CHAT';
    sendAction('room:chat', trimmed, kind);
    setChatText('');
    setBargainMode(false);
  };

  const handleVoiceRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      redirectToRegisterCustomer();
      return;
    }
    if (!canConverse) {
      setGateOpen(true);
      return;
    }
    setVoiceBusy(true);
    setNotice('');
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-request`, {
        method: 'POST',
        body: JSON.stringify({ requestedMode: requestPrefMode, topic: requestTopic.trim() || undefined }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; request?: VoiceRequestRecord };
      if (!res.ok) {
        setNotice(json.error || 'Could not submit voice request.');
        return;
      }
      if (json.request) setMyVoiceRequest(json.request);
      setShowVoiceModal(false);
      setRequestTopic('');
      setNotice(`Voice request sent! Queue position #${json.request?.queuePosition || 1}. Waiting for trader approval.`);
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleCancelVoiceRequest = async () => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-request`, { method: 'DELETE' });
      if (res.ok) {
        setMyVoiceRequest(null);
        setNotice('Your voice request was cancelled.');
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleDecideRequest = async (
    requestId: string,
    action: 'APPROVE_PRIVATE' | 'APPROVE_PUBLIC' | 'DECLINE' | 'KEEP_WAITING',
  ) => {
    setVoiceBusy(true);
    setNotice('');
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-requests/${requestId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice(json.error || 'Could not process voice request.');
        return;
      }
      await loadSession();
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleToggleMic = async (voiceSessionId: string, nextMuted: boolean) => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/${voiceSessionId}/mic`, {
        method: 'POST',
        body: JSON.stringify({ muted: nextMuted }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setNotice(json.error || 'Could not toggle speaker mic.');
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleSwitchMode = async (
    voiceSessionId: string,
    nextMode: 'PRIVATE' | 'PUBLIC',
    traderConfirmedPublic = false,
  ) => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/${voiceSessionId}/mode`, {
        method: 'POST',
        body: JSON.stringify({ mode: nextMode, traderConfirmedPublic }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice(json.error || 'Could not switch voice mode.');
        return;
      }
      setNotice(
        nextMode === 'PRIVATE'
          ? 'Switched to PRIVATE VOICE. Customer audio removed from public stream.'
          : 'Switched to PUBLIC VOICE. All viewers can now hear the customer.',
      );
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleSendReminder = async (voiceSessionId: string) => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/${voiceSessionId}/reminder`, {
        method: 'POST',
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        setNotice('Polite reminder sent without interrupting the conversation.');
        await loadSession();
      } else {
        setNotice(json.error || 'Could not send reminder.');
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleEndVoiceSession = async (voiceSessionId: string) => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/${voiceSessionId}/end`, {
        method: 'POST',
      });
      if (res.ok) {
        await loadSession();
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleEndAllVoice = async () => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/end-all`, {
        method: 'POST',
      });
      if (res.ok) {
        setNotice('All active guest voice sessions ended.');
        await loadSession();
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleNextCustomer = async (endVoiceSessionId?: string, mode: 'PRIVATE' | 'PUBLIC' = 'PRIVATE') => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/next`, {
        method: 'POST',
        body: JSON.stringify({ endVoiceSessionId, mode }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) setNotice(json.error || 'Could not move to next customer.');
      else if (json.message) setNotice(json.message);
      await loadSession();
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleUpdateCapacity = async (nextMax: number) => {
    const res = await apiFetch(`/api/live/sessions/${sessionId}/capacity`, {
      method: 'POST',
      body: JSON.stringify({ voiceMaxParticipants: nextMax }),
    });
    if (res.ok) {
      setNotice(`Voice guest limit updated to ${nextMax}.`);
      await loadSession();
    }
  };

  const handlePinAnnouncement = async () => {
    const res = await apiFetch(`/api/live/sessions/${sessionId}/pin-announcement`, {
      method: 'POST',
      body: JSON.stringify({ text: pinDraft }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setSafetyAlert(json.error || 'Could not pin announcement.');
      return;
    }
    setPinnedAnnouncement(pinDraft.trim());
    setNotice('Pinned announcement updated.');
  };

  const handleFeatureProduct = async (productId: string) => {
    const res = await apiFetch(`/api/live/sessions/${sessionId}/active-product`, {
      method: 'POST',
      body: JSON.stringify({ productId }),
    });
    if (res.ok) {
      setNotice('Featured product updated live for all viewers.');
    }
  };

  const handleEndBroadcast = async () => {
    setVoiceBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: 'ENDED' }),
      });
      if (res.ok) {
        setNotice('Live broadcast ended. All guest voice sessions have been released.');
        await loadSession();
      }
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleConsentPublic = async (voiceSessionId: string) => {
    const res = await apiFetch(`/api/live/sessions/${sessionId}/voice-sessions/${voiceSessionId}/consent-public`, {
      method: 'POST',
    });
    if (res.ok) {
      setNotice('Public audio participation acknowledged.');
    }
  };

  const openReportModal = (target?: { messageId?: string; reportedDisplayName?: string; messageSnippet?: string }) => {
    if (!user) {
      redirectToRegisterCustomer();
      return;
    }
    setReportReason('OFF_APP_CONTACT');
    setReportDetails('');
    setReportTarget(target || { reportedDisplayName: data?.trader?.businessName || 'Live Room' });
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setReportBusy(true);
    try {
      const res = await apiFetch(`/api/live/sessions/${sessionId}/report`, {
        method: 'POST',
        body: JSON.stringify({
          reason: reportReason,
          details: reportDetails.trim() || undefined,
          messageId: reportTarget.messageId,
          reportedDisplayName: reportTarget.reportedDisplayName,
          messageSnippet: reportTarget.messageSnippet,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; reportRef?: string };
      if (!res.ok) {
        setNotice(json.error || 'Could not submit report.');
        return;
      }
      setNotice(`Report ${json.reportRef || ''} sent to Dwadie Head Admin.`);
      setReportTarget(null);
      setReportDetails('');
    } finally {
      setReportBusy(false);
    }
  };

  const filteredMessages = useMemo(() => {
    if (chatTab === 'QUESTIONS') return messages.filter((m) => m.kind === 'QUESTION');
    if (chatTab === 'OFFERS') return messages.filter((m) => m.kind === 'BARGAIN_OFFER' || m.kind === 'ANNOUNCEMENT');
    return messages;
  }, [messages, chatTab]);

  const sym = settings?.currencySymbol || 'GH₵';
  const activationFee = data?.activationFee || settings?.customerActivationFee || '5.00';
  const isHostTrader = Boolean(user?.role === 'TRADER' && data && user.traderProfile?.id === data.trader?.id);
  const isTraderRestricted = Boolean(data?.trader?.subscriptionState?.isRestricted);
  const isHybridCloudflare = Boolean(
    data?.session.provider === 'HYBRID_CLOUDFLARE' && (data.cloudflarePlayback?.hlsUrl || data.cloudflarePlayback?.whepUrl || data.cloudflareHostIngest?.whipUrl),
  );
  const myPart = user ? participants.find((p) => p.userId === user.userId) : undefined;
  const permissionKey = `${user?.userId || 'guest'}-${isHostTrader ? 'host' : canConverse ? 'act' : 'obs'}-${myPart?.canSpeak ? 's1' : 's0'}-${myPart?.isMuted ? 'm1' : 'm0'}-${isTraderRestricted ? 'r1' : 'r0'}`;

  const qCount = messages.filter((m) => m.kind === 'QUESTION').length;
  const oCount = messages.filter((m) => m.kind === 'BARGAIN_OFFER' || m.kind === 'ANNOUNCEMENT').length;

  // Real online audience tiles (NO mock portraits or fake names!)
  const realAudienceTiles = useMemo(() => {
    const activeByUser = new Map(activeVoiceSessions.map((vs) => [vs.customerUserId, vs]));
    const waitingByUser = new Map(voiceRequests.map((vr) => [vr.userId, vr]));
    return participants.slice(0, 20).map((p) => ({
      ...p,
      voiceSession: activeByUser.get(p.userId) || null,
      voiceRequest: waitingByUser.get(p.userId) || null,
    }));
  }, [participants, activeVoiceSessions, voiceRequests]);

  if (!data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#032818] px-4 text-center text-emerald-100">
        {loadError ? (
          <div className="max-w-md rounded-2xl border border-emerald-700/60 bg-[#043620] p-6 shadow-xl">
            <p className="text-sm font-semibold text-white">{loadError}</p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setLoadError(null);
                  void loadSession(0);
                }}
                className="rounded-xl bg-[#f5c418] px-4 py-2 text-xs font-extrabold text-[#07193f] hover:bg-amber-300"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => navigate('/?view=market')}
                className="rounded-xl border border-emerald-500/50 px-4 py-2 text-xs font-bold text-emerald-100 hover:bg-white/10"
              >
                Back to Market
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm font-semibold">Loading Dwadie live market…</p>
        )}
      </div>
    );
  }

  const traderLocationLabel = [data.trader?.marketLocation, data.trader?.marketCorner].filter(Boolean).join(' · ') || 'Ghana';
  const monthlyVoiceUsed = Number(data.traderVoiceUsage?.totalMinutes || 0);

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-[#032818] via-[#04301c] to-[#021c11] text-white">
      {/* ── Top Dwadie Broadcast Header ─────────────────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-[#145935] bg-[#042d1a]/95 px-3 py-2.5 backdrop-blur sm:px-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          {/* Left: Back + Dwadie logo + Live + Title */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/?view=market')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-emerald-100 transition hover:bg-white/20"
              aria-label="Back to marketplace"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="hidden items-center gap-2 sm:flex">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#facc15] text-[#052917] shadow">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div className="leading-none">
                <span className="font-display text-lg font-black tracking-tight text-white">Dwadie</span>
                <span className="block text-[9px] font-semibold uppercase tracking-widest text-[#facc15]">
                  Shop • Chat • Buy
                </span>
              </div>
            </div>

            <div className="flex min-w-0 items-center gap-2 rounded-full border border-[#1a6e43] bg-[#063b22] px-3 py-1.5">
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase text-white ${
                  data.session.status === 'LIVE' ? 'bg-[#ef4444]' : 'bg-slate-600'
                }`}
              >
                {data.session.status === 'LIVE' && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}
                {data.session.status}
              </span>
              <span className="truncate text-xs font-bold text-white sm:text-sm">
                {data.session.title}
              </span>
              {data.session.streamTier === 'PREMIUM' && (
                <span className="hidden items-center gap-1 rounded-full bg-[#facc15] px-2 py-0.5 text-[10px] font-extrabold text-[#052917] md:inline-flex">
                  <Crown className="h-3 w-3" /> Premium
                </span>
              )}
            </div>
          </div>

          {/* Right: Viewers + Timer + End Live / Register */}
          <div className="flex shrink-0 items-center gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-full border border-[#1a6e43] bg-[#063b22] px-3 py-1.5">
              <span className="inline-flex items-center gap-1.5 font-bold text-white tabular-nums">
                <Eye className="h-3.5 w-3.5 text-[#10b981]" />
                {viewerCount} <span className="hidden sm:inline text-emerald-200/80">Viewers</span>
              </span>
              {isHostTrader && (
                <span className="hidden border-l border-[#1f7547] pl-2 text-[10px] text-emerald-200/80 lg:inline">
                  {registeredViewerCount} reg · {guestViewerCount} guest
                </span>
              )}
              <span className="flex items-center gap-1 border-l border-[#1f7547] pl-2 font-mono text-white tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#facc15]" />
                {formatClock(data.session.startedAt, clockTick)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => openReportModal({ reportedDisplayName: data.trader?.businessName || 'Live Room' })}
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 text-[11px] font-semibold text-emerald-100 hover:bg-white/15"
              title="Report safety concern"
            >
              <Flag className="h-3.5 w-3.5 text-rose-300" />
              <span className="hidden md:inline">Report</span>
            </button>

            {isHostTrader && data.session.status === 'LIVE' ? (
              <button
                type="button"
                disabled={voiceBusy}
                onClick={handleEndBroadcast}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#ef4444] px-3.5 text-xs font-extrabold text-white shadow hover:bg-red-600 disabled:opacity-60"
              >
                <StopCircle className="h-4 w-4" />
                End Live
              </button>
            ) : !canConverse ? (
              <button
                type="button"
                onClick={() => (!user ? redirectToRegisterCustomer() : setGateOpen(true))}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#facc15] px-3.5 text-xs font-extrabold text-[#052917] shadow hover:bg-yellow-300"
              >
                <Lock className="h-3.5 w-3.5" />
                {!user ? 'Register to Join' : `Activate (${sym}${Number(activationFee).toFixed(0)})`}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Unregistered Visitor Public Preview Banner */}
      {!user && (
        <div className="border-b border-[#1d6e43] bg-[#063c23] px-4 py-2.5">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 text-xs">
            <p className="font-medium text-emerald-50">
              You are watching a live Dwadie market session. Register as a customer to join the conversation, ask questions, speak with traders, and place orders. Are you a seller? Register as a trader to go live and reach customers.
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={redirectToRegisterCustomer}
                className="rounded-lg bg-[#facc15] px-3 py-1.5 text-[11px] font-extrabold text-[#052917] hover:bg-yellow-300"
              >
                Register as a Customer
              </button>
              <button
                type="button"
                onClick={redirectToRegisterTrader}
                className="rounded-lg border border-emerald-400/60 bg-emerald-700/60 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-600"
              >
                Register as a Trader
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alerts / Daily Pass / Purchase Request Banners */}
      {data.trader?.subscriptionState?.isRestricted && (
        <div className="border-b border-amber-500/40 bg-amber-950/90 px-4 py-2 text-xs text-amber-100">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              <strong>{data.trader.subscriptionState.customerFacingLabel || 'Limited Availability'}</strong> — Daily pass renewal required before responding to customers.
            </span>
            {isHostTrader && (
              <button onClick={() => navigate('/trader')} className="rounded-lg bg-amber-500 px-3 py-1 font-bold text-slate-950">
                Activate Daily Pass
              </button>
            )}
          </div>
        </div>
      )}

      {incomingRequest && (
        <div className="border-b border-emerald-500/40 bg-emerald-950/90 px-4 py-2 text-xs text-white">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <span>
              New Purchase Request <strong>{incomingRequest.requestRef}</strong>: {incomingRequest.quantity}× {incomingRequest.productName} at {sym} {Number(incomingRequest.agreedUnitPrice).toFixed(2)}
            </span>
            <button onClick={() => navigate('/orders')} className="rounded-lg bg-[#facc15] px-3 py-1 font-bold text-[#052917]">
              Review &amp; Approve
            </button>
          </div>
        </div>
      )}

      {/* ── Main Two-Column Live Marketplace Layout ─────────────────────────── */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-3 sm:p-4 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols): Video Stage + Voice Bridge + Tabbed Market Chat */}
        <section className="flex flex-col gap-3 lg:col-span-7">
          {isHybridCloudflare ? (
            <CloudflareStreamPlayer
              sessionId={sessionId}
              title={data.session.title}
              traderName={data.trader?.businessName || 'Dwadie Trader'}
              traderLocation={traderLocationLabel}
              verified={data.trader?.verificationStatus === 'APPROVED'}
              isHost={isHostTrader}
              isLive={data.session.status === 'LIVE'}
              streamTier={data.session.streamTier}
              audioMixStatus={data.session.audioMixStatus}
              whipUrl={data.cloudflareHostIngest?.whipUrl}
              hlsUrl={data.cloudflarePlayback?.hlsUrl}
              whepUrl={data.cloudflarePlayback?.whepUrl}
              publicGuestAudioTracks={publicGuestTracks}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#1a6e43]/60 shadow-2xl">
              <LiveKitStage
                sessionId={sessionId}
                traderName={data.trader?.businessName || 'Dwadie Trader'}
                bannerUrl={data.trader?.bannerUrl}
                isHost={isHostTrader}
                isRestricted={isTraderRestricted}
                isObserver={!canConverse}
                permissionKey={permissionKey}
                onNotice={setNotice}
              />
            </div>
          )}

          {/* On-Demand Audio-Only LiveKit Voice Bridge (ZERO connection for watching-only viewers!) */}
          <VoiceGuestBridge
            sessionId={sessionId}
            isHost={isHostTrader}
            activeVoiceSessions={activeVoiceSessions}
            myVoiceSession={myVoiceSession}
            onSendHeartbeat={sendHeartbeat}
            onPublicAudioTracksChange={setPublicGuestTracks}
            onConsentPublic={handleConsentPublic}
            onLeaveVoice={handleEndVoiceSession}
          />

          {/* Compact Pinned Announcement + Safety Alert + Notices */}
          {pinnedAnnouncement && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1f7547] bg-[#063c23] px-3.5 py-2 text-xs text-emerald-50">
              <span className="flex min-w-0 items-center gap-2">
                <Pin className="h-3.5 w-3.5 shrink-0 text-[#facc15]" />
                <span className="truncate font-medium">{pinnedAnnouncement}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowSafetyGuide((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-white/20"
              >
                <Shield className="h-3 w-3 text-[#10b981]" />
                Safety Guide
              </button>
            </div>
          )}

          {showSafetyGuide && (
            <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/80 px-4 py-3 text-xs text-emerald-50">
              <div className="flex items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 font-bold text-emerald-200">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  Dwadie Security Safe Guide
                </p>
                <button type="button" onClick={() => setShowSafetyGuide(false)} className="text-emerald-300 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[11px] text-emerald-100/90">
                {LIVE_SAFETY_RULES.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
          )}

          {safetyAlert && (
            <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-400/60 bg-rose-950/85 px-3.5 py-2.5 text-xs text-rose-100">
              <span className="inline-flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span><strong>Security Filter:</strong> {safetyAlert}</span>
              </span>
              <button type="button" onClick={() => setSafetyAlert('')} className="text-rose-200 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {notice && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#facc15]/40 bg-[#1a2e16] px-3.5 py-2 text-xs text-[#fef08a]">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice('')} className="text-yellow-200/80 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* ── Tabbed Live Market Chat (Matches Reference Screenshot) ─────── */}
          <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-[#1a6e43]/60 bg-[#0d1512] shadow-xl">
            <div className="flex items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#0a120f] px-2 py-2">
              {(
                [
                  { id: 'ALL', label: `Market Chat (${messages.length})`, icon: MessageSquare },
                  { id: 'QUESTIONS', label: `Questions (${qCount})`, icon: HelpCircle },
                  { id: 'OFFERS', label: `Offers (${oCount})`, icon: Tag },
                  { id: 'PRODUCTS', label: `Buy Now (${data.products.length})`, icon: ShoppingCart },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setChatTab(id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    chatTab === id
                      ? 'border border-[#10b981] bg-[#0b472b] text-white'
                      : 'text-emerald-100/75 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 text-[#10b981]" />
                  {label}
                </button>
              ))}
            </div>

            {chatTab === 'PRODUCTS' ? (
              <div className="max-h-[290px] space-y-2 overflow-y-auto p-3">
                {data.products.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#121f19] p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <img
                        src={p.images?.[0] || '/images/product_tomatoes.jpg'}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-white">{p.name}</p>
                        <p className="font-mono text-xs font-extrabold text-[#facc15]">
                          {sym} {Number(p.price).toFixed(2)} <span className="text-[10px] font-normal text-emerald-200/70">/ {p.unit}</span>
                        </p>
                      </div>
                    </div>
                    {isHostTrader ? (
                      <button
                        type="button"
                        onClick={() => handleFeatureProduct(p.id)}
                        className="shrink-0 rounded-lg bg-[#16a34a] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#15803d]"
                      >
                        Feature
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          requireActivationOrRun(() => {
                            sendAction(
                              'room:chat',
                              `I want to buy ${p.name} (${sym} ${Number(p.price).toFixed(2)}) — Market ID: ${user?.customerProfile?.marketId || 'N/A'}`,
                              'QUESTION',
                            );
                            setNotice(`Order interest sent for ${p.name}! Check your Orders screen for trader approval.`);
                          })
                        }
                        className="shrink-0 rounded-lg bg-[#facc15] px-3 py-1.5 text-[11px] font-extrabold text-[#052917] hover:bg-yellow-300"
                      >
                        Buy Now
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div ref={chatScrollRef} className="max-h-[260px] min-h-[190px] flex-1 space-y-2.5 overflow-y-auto p-3">
                {filteredMessages.length === 0 ? (
                  <p className="py-6 text-center text-xs text-emerald-200/60">
                    {canConverse ? 'Be the first to ask a question about the products.' : 'Public market messages will appear here live.'}
                  </p>
                ) : (
                  filteredMessages.map((m) => (
                    <div key={m.id} className="flex items-start gap-2.5 text-xs">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${
                          m.senderRole === 'TRADER' ? 'bg-[#16a34a] ring-2 ring-[#facc15]' : avatarColor(m.senderName)
                        }`}
                      >
                        {initials(m.senderName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`font-bold ${m.senderRole === 'TRADER' ? 'text-[#facc15]' : 'text-white'}`}>
                            {m.senderName}
                          </span>
                          {m.senderRole === 'TRADER' && (
                            <span className="rounded bg-[#16a34a] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                              Trader
                            </span>
                          )}
                          {m.kind === 'QUESTION' && (
                            <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-300">
                              Q
                            </span>
                          )}
                          {m.kind === 'BARGAIN_OFFER' && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-[#facc15]">
                              Offer
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400">
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openReportModal({
                                messageId: m.id,
                                reportedDisplayName: m.senderName,
                                messageSnippet: m.body.slice(0, 180),
                              })
                            }
                            className="ml-auto text-slate-500 hover:text-rose-300"
                            title="Report message"
                          >
                            <Flag className="h-3 w-3" />
                          </button>
                        </div>
                        <p className="mt-0.5 leading-snug text-slate-100">{m.body}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Chat Input + Green Send Button + Customer Voice Request Button */}
            <form onSubmit={handleChatSubmit} className="flex items-center gap-2 border-t border-white/10 bg-[#0a120f] p-2.5">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                onFocus={() => {
                  if (!user) redirectToRegisterCustomer();
                  else if (!canConverse) setGateOpen(true);
                }}
                readOnly={!canConverse}
                placeholder={
                  canConverse
                    ? chatTab === 'QUESTIONS'
                      ? 'Ask a product question…'
                      : chatTab === 'OFFERS'
                        ? 'Send a price offer…'
                        : 'Type your message…'
                    : !user
                      ? 'Register as a customer to join the chat…'
                      : `Activate (${sym}${Number(activationFee).toFixed(0)}) to chat…`
                }
                className="flex-1 rounded-xl border border-white/15 bg-[#121d19] px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:border-[#10b981] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#16a34a] text-white transition hover:bg-[#15803d]"
              >
                {canConverse ? <Send className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              </button>
              {!isHostTrader && (
                myVoiceSession ? (
                  <span
                    className={`flex h-10 shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11px] font-extrabold ${
                      myVoiceSession.isMuted ? 'bg-white/10 text-emerald-200' : 'bg-[#facc15] text-[#052917]'
                    }`}
                    title={myVoiceSession.isMuted ? 'Approved — muted by trader' : 'Live on audio'}
                  >
                    {myVoiceSession.isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4 animate-pulse" />}
                  </span>
                ) : myVoiceRequest ? (
                  <button
                    type="button"
                    disabled={voiceBusy}
                    onClick={handleCancelVoiceRequest}
                    className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#facc15]/60 bg-[#3a2f05] px-2.5 text-[11px] font-bold text-[#facc15] hover:bg-[#4e4008]"
                    title="Cancel pending voice request"
                  >
                    <Clock className="h-3.5 w-3.5" /> #{myVoiceRequest.queuePosition}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => requireActivationOrRun(() => setShowVoiceModal(true))}
                    className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#1a6e43] bg-[#0b472b] px-2.5 text-[11px] font-bold text-white hover:bg-[#11633c]"
                    title="Request permission to speak"
                  >
                    <Mic className="h-4 w-4 text-[#facc15]" />
                    <span className="hidden sm:inline">Speak</span>
                  </button>
                )
              )}
            </form>
          </div>
        </section>

        {/* RIGHT COLUMN (5 cols): Real Audience Grid + Trader Controls + Featured Product Buy Now */}
        <aside className="flex flex-col gap-3 lg:col-span-5">
          {/* Real Live Audience & Voice Queue Grid (NO fake portraits!) */}
          <div className="rounded-2xl border border-[#1a6e43]/60 bg-[#052e1b] p-3 shadow-xl">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-100">
                <Users className="h-4 w-4 text-[#10b981]" />
                Live Participants ({participants.length})
              </h2>
              <span className="text-[10px] font-semibold text-emerald-300/80">
                {activeVoiceSessions.length} speaking · {voiceRequests.length} queued
              </span>
            </div>

            {realAudienceTiles.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#1e6a42] bg-[#042415] px-4 py-6 text-center text-xs text-emerald-200/75">
                No registered participants have joined this stage yet. Real shoppers appear here as they join live.
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
                {realAudienceTiles.map((p) => {
                  const isSpeaking = Boolean(p.voiceSession);
                  const isQueued = Boolean(p.voiceRequest);
                  return (
                    <div
                      key={p.userId}
                      className={`relative flex flex-col items-center justify-center rounded-xl border p-2 text-center transition ${
                        p.role === 'HOST'
                          ? 'border-[#facc15] bg-[#0a4a2b]'
                          : isSpeaking
                            ? p.voiceSession?.mode === 'PUBLIC'
                              ? 'border-[#facc15] bg-[#2f2806]'
                              : 'border-emerald-400 bg-[#084528]'
                            : 'border-[#185d38] bg-[#06351f]'
                      }`}
                    >
                      <span
                        className={`absolute left-1.5 top-1.5 h-2 w-2 rounded-full ${
                          isSpeaking && !p.voiceSession?.isMuted
                            ? 'animate-pulse bg-[#facc15]'
                            : 'bg-[#22c55e]'
                        }`}
                      />
                      {isSpeaking && (
                        <span className="absolute right-1.5 top-1">
                          {p.voiceSession?.mode === 'PUBLIC' ? (
                            <Radio className="h-3 w-3 text-[#facc15]" />
                          ) : (
                            <Shield className="h-3 w-3 text-emerald-300" />
                          )}
                        </span>
                      )}
                      <div
                        className={`mb-1 flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold text-white shadow ${
                          p.role === 'HOST' ? 'bg-[#16a34a] ring-2 ring-[#facc15]' : avatarColor(p.displayName)
                        }`}
                      >
                        {initials(p.displayName)}
                      </div>
                      <span className="w-full truncate text-[10px] font-bold text-white">
                        {p.displayName.split(' ')[0]}
                      </span>
                      <span className="text-[9px] text-emerald-200/75">
                        {p.role === 'HOST'
                          ? 'Host'
                          : isSpeaking
                            ? p.voiceSession?.isMuted
                              ? 'Muted'
                              : 'On Mic'
                            : isQueued
                              ? `Queue #${p.voiceRequest?.queuePosition}`
                              : 'Watching'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Host Trader Voice Control Panel + Pin Announcement */}
          {isHostTrader && (
            <>
              <TraderVoiceControlPanel
                streamTier={data.session.streamTier || 'STANDARD'}
                voiceMaxParticipants={data.session.voiceMaxParticipants || 1}
                entitlement={data.entitlement}
                voiceRequests={voiceRequests}
                activeVoiceSessions={activeVoiceSessions}
                monthlyVoiceMinutesUsed={monthlyVoiceUsed}
                politeReminderText={data.politeReminderText}
                busy={voiceBusy}
                onDecideRequest={handleDecideRequest}
                onToggleMic={handleToggleMic}
                onSwitchMode={handleSwitchMode}
                onSendReminder={handleSendReminder}
                onEndSession={handleEndVoiceSession}
                onEndAllSessions={handleEndAllVoice}
                onNextCustomer={handleNextCustomer}
                onUpdateCapacity={handleUpdateCapacity}
              />

              <div className="rounded-2xl border border-[#1a6e43]/60 bg-[#052e1b] p-3">
                <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-200">
                  <Pin className="h-3.5 w-3.5 text-[#facc15]" /> Pin Live Announcement
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={240}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value)}
                    placeholder="Today's promo or delivery update…"
                    className="flex-1 rounded-lg border border-[#1a6e43] bg-[#042314] px-2.5 py-1.5 text-xs text-white placeholder-emerald-200/40 focus:border-[#facc15] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handlePinAnnouncement}
                    className="rounded-lg bg-[#16a34a] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#15803d]"
                  >
                    Pin
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Customer Recent Purchases (visible to everyone for live marketplace energy) */}
          {!isHostTrader && recentPurchases.length > 0 && (
            <div className="rounded-2xl border border-[#1a6e43]/60 bg-[#052e1b] p-3">
              <h3 className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-200">
                <ShoppingBag className="h-3.5 w-3.5 text-[#facc15]" /> Recent Orders
              </h3>
              <div className="space-y-1.5">
                {recentPurchases.slice(0, 3).map((rp) => (
                  <div key={rp.id} className="flex items-center justify-between rounded-lg bg-[#042415] px-2.5 py-1.5 text-[11px]">
                    <span className="truncate text-emerald-50">
                      <strong className="font-mono text-[#facc15]">{rp.customerMarketId}</strong> · {rp.productSummary}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] text-emerald-300/80">{rp.status.replace(/_/g, ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bottom-Right Featured Product + Yellow Buy Now CTA (Matches Reference!) */}
          <div className="mt-auto overflow-hidden rounded-2xl border-2 border-[#16a34a] bg-gradient-to-br from-[#063c23] to-[#032616] p-4 shadow-2xl">
            {activeProduct ? (
              <div className="flex items-center gap-3.5">
                <img
                  src={activeProduct.images?.[0] || '/images/product_tomatoes.jpg'}
                  alt={activeProduct.name}
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 shrink-0 rounded-xl border border-white/15 object-cover shadow"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black text-white">{activeProduct.name}</p>
                  <p className="text-[11px] text-emerald-200/85">
                    {activeProduct.condition || 'Verified Quality'} · {activeProduct.weightKg} kg
                  </p>
                  <p className="mt-1 font-mono text-xl font-black text-[#facc15]">
                    {sym} {Number(activeProduct.price).toFixed(2)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    requireActivationOrRun(() => {
                      sendAction(
                        'room:chat',
                        `I want to order ${activeProduct.name} (${sym} ${Number(activeProduct.price).toFixed(2)}) — Market ID: ${user?.customerProfile?.marketId || 'N/A'}`,
                        'QUESTION',
                      );
                      setNotice(`Purchase interest sent for ${activeProduct.name}. Complete checkout when the trader approves.`);
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#facc15] px-4 py-3 text-xs font-black text-[#052917] shadow-lg transition hover:bg-yellow-300"
                >
                  <ShoppingCart className="h-4 w-4" />
                  Buy Now
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#facc15] text-[#052917]">
                    <ShoppingBag className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-sm font-black text-white">Dwadie Live Market</p>
                    <p className="text-[11px] text-emerald-200">Shop Smart, Live Better</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChatTab('PRODUCTS')}
                  className="rounded-xl bg-[#facc15] px-4 py-2.5 text-xs font-black text-[#052917] hover:bg-yellow-300"
                >
                  Browse Items
                </button>
              </div>
            )}

            {/* Trust Badges */}
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#1c6b42] pt-2.5 text-center text-[10px] font-semibold text-emerald-100">
              <span className="inline-flex items-center justify-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#facc15]" /> Secure Payment
              </span>
              <span className="inline-flex items-center justify-center gap-1 border-x border-[#1c6b42]">
                <Truck className="h-3.5 w-3.5 text-[#facc15]" /> Fast Delivery
              </span>
              <span className="inline-flex items-center justify-center gap-1">
                <BadgeCheck className="h-3.5 w-3.5 text-[#facc15]" /> Trusted Trader
              </span>
            </div>
          </div>

          {/* Ghana Market Footer Strip */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1a6e43] bg-[#063c23] px-3.5 py-2 text-[11px] font-semibold text-emerald-50">
            <span className="inline-flex items-center gap-2">
              <Handshake className="h-4 w-4 shrink-0 text-[#facc15]" />
              Join the Dwadie market, ask questions and make your order!
            </span>
            <span
              className="inline-flex h-4 w-6 shrink-0 flex-col overflow-hidden rounded-[2px] border border-black/30"
              aria-label="Ghana flag"
            >
              <span className="h-1/3 bg-[#ce1126]" />
              <span className="flex h-1/3 items-center justify-center bg-[#fcd116] text-[7px] leading-none text-black">
                ★
              </span>
              <span className="h-1/3 bg-[#006b3f]" />
            </span>
          </div>
        </aside>
      </main>

      {/* Customer Request to Speak Modal */}
      {showVoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#1f7547] bg-[#052e1b] p-5 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-base font-extrabold text-white">
                <Mic className="h-4 w-4 text-[#facc15]" /> Request Permission to Speak
              </h2>
              <button type="button" onClick={() => setShowVoiceModal(false)} className="text-emerald-200 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-emerald-100/80">
              Your camera stays off. Only the trader can approve and unmute your microphone.
            </p>
            <form onSubmit={handleVoiceRequestSubmit} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRequestPrefMode('PRIVATE')}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    requestPrefMode === 'PRIVATE'
                      ? 'border-[#10b981] bg-[#0a4a2b] text-white'
                      : 'border-white/10 bg-black/20 text-emerald-200/80'
                  }`}
                >
                  <Shield className="mb-1 h-4 w-4 text-[#10b981]" />
                  <p className="font-bold">Private Voice</p>
                  <p className="text-[10px] opacity-80">Only trader hears you</p>
                </button>
                <button
                  type="button"
                  onClick={() => setRequestPrefMode('PUBLIC')}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    requestPrefMode === 'PUBLIC'
                      ? 'border-[#facc15] bg-[#3a2f05] text-white'
                      : 'border-white/10 bg-black/20 text-emerald-200/80'
                  }`}
                >
                  <Radio className="mb-1 h-4 w-4 text-[#facc15]" />
                  <p className="font-bold">Public Voice</p>
                  <p className="text-[10px] opacity-80">All viewers hear you</p>
                </button>
              </div>
              <input
                type="text"
                maxLength={180}
                value={requestTopic}
                onChange={(e) => setRequestTopic(e.target.value)}
                placeholder="Brief question or product name (optional)…"
                className="w-full rounded-xl border border-[#1a6e43] bg-[#042314] px-3 py-2 text-xs text-white placeholder-emerald-200/45 focus:border-[#facc15] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowVoiceModal(false)}
                  className="rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={voiceBusy}
                  className="rounded-xl bg-[#facc15] px-4 py-2 text-xs font-extrabold text-[#052917] hover:bg-yellow-300 disabled:opacity-60"
                >
                  {voiceBusy ? 'Sending…' : 'Join Voice Queue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ActivationGateModal
        open={gateOpen}
        onClose={() => setGateOpen(false)}
        contextLabel={data.trader?.businessName}
        activationFee={activationFee}
        previewButtonLabel="Continue Watching Live Preview"
      />

      {reportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#1f7547] bg-[#052e1b] p-5 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Flag className="h-4 w-4 text-rose-400" /> Report Safety Concern
                </h2>
                <p className="mt-0.5 text-xs text-emerald-200/80">
                  Target: <strong>{reportTarget.reportedDisplayName || 'Live Room'}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setReportTarget(null)} className="text-emerald-200 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            {reportTarget.messageSnippet && (
              <p className="mt-3 rounded-xl border border-white/10 bg-black/30 p-2.5 text-xs text-slate-200">
                &ldquo;{reportTarget.messageSnippet}&rdquo;
              </p>
            )}
            <form onSubmit={submitReport} className="mt-4 space-y-3">
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                className="w-full rounded-xl border border-[#1a6e43] bg-[#042314] px-3 py-2 text-xs text-white focus:border-[#facc15] focus:outline-none"
              >
                <option value="OFF_APP_CONTACT">Trying to share/ask for phone, WhatsApp, address, or off-app payment</option>
                <option value="SCAM_FRAUD">Scam, fake payment, or off-platform fraud</option>
                <option value="INAPPROPRIATE">Inappropriate or abusive behavior</option>
                <option value="HARASSMENT">Harassment or threats</option>
                <option value="COUNTERFEIT">Counterfeit or misleading product</option>
                <option value="SPAM">Spam or unwanted links</option>
                <option value="OTHER">Other safety concern</option>
              </select>
              <textarea
                rows={3}
                maxLength={500}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Share what happened so the Head Admin team can act quickly…"
                className="w-full rounded-xl border border-[#1a6e43] bg-[#042314] px-3 py-2 text-xs text-white placeholder-emerald-200/45 focus:border-[#facc15] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReportTarget(null)} className="rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white">
                  Cancel
                </button>
                <button type="submit" disabled={reportBusy} className="rounded-xl bg-[#ef4444] px-4 py-2 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-60">
                  {reportBusy ? 'Sending…' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
