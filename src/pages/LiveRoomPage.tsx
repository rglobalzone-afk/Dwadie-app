import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  EyeOff,
  Flag,
  Heart,
  HelpCircle,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pin,
  Radio,
  Send,
  Share2,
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
  SlidersHorizontal,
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
  clientMessageId?: string;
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

type ChatTab = 'ALL' | 'QUESTIONS' | 'OFFERS';
type StageTab = 'CHAT' | 'SHOP' | 'PEOPLE' | 'CONTROLS' | null;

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
  const [stageTab, setStageTab] = useState<StageTab>(null);
  const [unreadCustomerMessages, setUnreadCustomerMessages] = useState(0);
  const [latestCustomerToast, setLatestCustomerToast] = useState<LiveMessage | null>(null);
  const [viewerSheet, setViewerSheet] = useState<'SHOP' | 'PEOPLE' | 'SAFETY' | null>(null);
  const [chatOverlayOpen, setChatOverlayOpen] = useState(true);
  const [likeCount, setLikeCount] = useState(0);
  const [floatingHearts, setFloatingHearts] = useState<Array<{ id: number; color: string; dx: number; dxEnd: number }>>([]);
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
  const viewerChatScrollRef = useRef<HTMLDivElement>(null);
  const heartIdRef = useRef(0);
  const stageTabRef = useRef<StageTab>(null);
  const isHostTraderRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const feeEnabled = Boolean(settings?.customerActivationFeeEnabled);
  const isCustomer = user?.role === 'CUSTOMER';
  const isActivatedCustomer = Boolean(isCustomer && user?.customerProfile?.isActivated);
  const canConverse = Boolean(
    user &&
      (user.role === 'TRADER' ||
        user.role === 'MAIN_HEAD_ADMIN' ||
        isActivatedCustomer ||
        (isCustomer && !feeEnabled)),
  );

  const loadSession = useCallback(async (attempt = 0) => {
    try {
      const r = await apiFetch(`/api/live/sessions/${sessionId}`);
      if (!r.ok) {
        const errJson = (await r.json().catch(() => ({}))) as { error?: string };
        if (r.status === 404) {
          setLoadError(errJson.error || 'This live market session was not found or has been removed.');
          return;
        }
        throw new Error(errJson.error || `HTTP ${r.status}`);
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
    } catch (err) {
      if (attempt < 1) {
        window.setTimeout(() => void loadSession(attempt + 1), 650);
        return;
      }
      const msg = err instanceof Error && err.message ? err.message : 'Could not load this live market session right now. Please try again.';
      setLoadError((prev) => prev || msg);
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
    stageTabRef.current = stageTab;
    if (stageTab === 'CHAT') {
      setUnreadCustomerMessages(0);
      setLatestCustomerToast(null);
    }
  }, [stageTab]);

  useEffect(() => {
    isHostTraderRef.current = Boolean(user?.role === 'TRADER' && data && user.traderProfile?.id === data.trader?.id);
  }, [user?.role, user?.traderProfile?.id, data]);

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
    viewerChatScrollRef.current?.scrollTo({ top: viewerChatScrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, chatTab, stageTab, chatOverlayOpen]);

  const handleSendLike = useCallback(() => {
    setLikeCount((c) => c + 1);
    const palette = ['#fb7185', '#facc15', '#34d399', '#f43f5e', '#fde047'];
    const id = ++heartIdRef.current;
    const dx = Math.round((Math.random() - 0.5) * 26);
    const dxEnd = Math.round((Math.random() - 0.5) * 48);
    const color = palette[id % palette.length];
    setFloatingHearts((prev) => [...prev.slice(-14), { id, color, dx, dxEnd }]);
    window.setTimeout(() => {
      setFloatingHearts((prev) => prev.filter((h) => h.id !== id));
    }, 1850);
  }, []);

  const handleShareLive = useCallback(async () => {
    const shareUrl = window.location.href;
    const shareTitle = data?.session.title || 'Dwadie Live Market';
    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle, url: shareUrl });
        return;
      }
      await navigator.clipboard?.writeText(shareUrl);
      setNotice('Live link copied! Share it with friends.');
    } catch {
      // User cancelled share or clipboard blocked
      try {
        await navigator.clipboard?.writeText(shareUrl);
        setNotice('Live link copied! Share it with friends.');
      } catch {
        setNotice('Copy the page address from your browser to share this live market.');
      }
    }
  }, [data?.session.title]);

  // WebSocket signaling & live market chat with instant auto-reconnect & keepalive
  useEffect(() => {
    let closed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let activeWs: WebSocket | null = null;

    if (user && canConverse) {
      void apiFetch(`/api/live/sessions/${sessionId}/join`, { method: 'POST' }).then(async (r) => {
        if (!r.ok && !closed) {
          const json = (await r.json().catch(() => ({}))) as { error?: string };
          if (json.error) setNotice(json.error);
        }
      });
    }

    const connectWs = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
      activeWs = ws;
      wsRef.current = ws;

      ws.onopen = async () => {
        reconnectAttempt = 0;
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);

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

      ws.onclose = () => {
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (closed) return;
        const delay = Math.min(5000, 700 * Math.pow(1.6, reconnectAttempt));
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        // onclose handles fast reconnect
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { event: string; payload: unknown };
          if (msg.event === 'pong') return;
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
            setMessages((prev) => {
              // Replace optimistic echo with authoritative server message without duplicating
              if (m.clientMessageId) {
                const optIdx = prev.findIndex((x) => x.id === m.clientMessageId || x.clientMessageId === m.clientMessageId);
                if (optIdx >= 0) {
                  const next = [...prev];
                  next[optIdx] = m;
                  return next;
                }
              }
              return prev.some((x) => x.id === m.id) ? prev : [...prev, m];
            });
            // Show red unread indicator & instant floating preview when a customer messages the host trader
            if (isHostTraderRef.current && m.senderRole !== 'TRADER' && stageTabRef.current !== 'CHAT') {
              setUnreadCustomerMessages((c) => c + 1);
              setLatestCustomerToast(m);
              if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
              toastTimerRef.current = window.setTimeout(() => setLatestCustomerToast(null), 7000);
            }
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
    };

    connectWs();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      activeWs?.close();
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
        setNotice('Reconnecting to live market chat… please tap send again in a second.');
        return;
      }
      if (type === 'room:chat' && body && body.trim() && user) {
        const cleanBody = body.trim();
        const clientMessageId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        // Show message immediately to sender while server broadcasts in parallel
        setMessages((prev) => [
          ...prev,
          {
            id: clientMessageId,
            clientMessageId,
            senderName: user.fullName,
            senderRole: user.role === 'TRADER' ? 'TRADER' : 'CUSTOMER',
            senderMarketId: user.customerProfile?.marketId || null,
            kind: kind || 'CHAT',
            body: cleanBody,
            isPrivateToHost: kind === 'BARGAIN_OFFER',
            createdAt: new Date().toISOString(),
          },
        ]);
        wsRef.current.send(JSON.stringify({ type, body: cleanBody, kind, clientMessageId }));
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
    } else {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(json.error || 'Could not update voice guest limit.');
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
    } else {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(json.error || 'Could not update featured product.');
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
      } else {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(json.error || 'Could not end the live broadcast right now.');
      }
    } catch {
      setNotice('Network error while ending live broadcast. Please try again.');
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

  const toggleStageTab = (next: Exclude<StageTab, null>) => {
    setStageTab((prev) => (prev === next ? null : next));
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#02140c] text-white">
      {!isHostTrader ? (
        /* ── TIKTOK LIVE–STYLE CUSTOMER / VIEWER EXPERIENCE ───────────────────── */
        <main className="relative h-full w-full flex-1 overflow-hidden bg-[#02140c]">
          {/* Full-bleed uninterrupted live video */}
          <div className="absolute inset-0">
            {isHybridCloudflare ? (
              <CloudflareStreamPlayer
                fullStage
                viewerMode
                sessionId={sessionId}
                title={data.session.title}
                traderName={data.trader?.businessName || 'Dwadie Trader'}
                traderLocation={traderLocationLabel}
                verified={data.trader?.verificationStatus === 'APPROVED'}
                isHost={false}
                isLive={data.session.status === 'LIVE'}
                streamTier={data.session.streamTier}
                audioMixStatus={data.session.audioMixStatus}
                hlsUrl={data.cloudflarePlayback?.hlsUrl}
                whepUrl={data.cloudflarePlayback?.whepUrl}
                publicGuestAudioTracks={publicGuestTracks}
              />
            ) : (
              <LiveKitStage
                fullStage
                viewerMode
                sessionId={sessionId}
                traderName={data.trader?.businessName || 'Dwadie Trader'}
                bannerUrl={data.trader?.bannerUrl}
                isHost={false}
                isRestricted={isTraderRestricted}
                isObserver={!canConverse}
                permissionKey={permissionKey}
                onNotice={setNotice}
              />
            )}
          </div>

          {/* Subtle top & bottom gradient scrims for crisp legibility over any video frame */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-56 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

          {/* Floating Top Overlay Bar (Host Profile Pill · Viewers · Close) */}
          <header className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 pt-2.5 sm:px-4 sm:pt-3">
            <button
              type="button"
              onClick={() => (data.trader?.id ? navigate(`/trader/${data.trader.id}`) : setViewerSheet('SHOP'))}
              className="flex min-w-0 max-w-[68%] items-center gap-2 rounded-full bg-black/45 py-1 pl-1 pr-3 text-left backdrop-blur-md transition hover:bg-black/60"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#16a34a] text-xs font-extrabold text-white ring-2 ring-[#facc15]">
                {initials(data.trader?.businessName || 'DW')}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <span className="truncate text-xs font-extrabold text-white sm:text-sm">
                    {data.trader?.businessName || 'Dwadie Trader'}
                  </span>
                  {data.trader?.verificationStatus === 'APPROVED' && (
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#facc15]" />
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-medium text-white/80">
                  {data.session.status === 'LIVE' ? (
                    <span className="font-extrabold uppercase tracking-wide text-[#ff5a5f]">Live</span>
                  ) : (
                    <span className="uppercase">{data.session.status}</span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{traderLocationLabel}</span>
                </div>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewerSheet('PEOPLE')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-black/45 px-3 text-xs font-bold text-white backdrop-blur-md transition hover:bg-black/65 tabular-nums"
                aria-label="View people watching"
              >
                <Eye className="h-3.5 w-3.5 text-emerald-300" />
                {viewerCount}
              </button>
              <button
                type="button"
                onClick={() => navigate('/?view=market')}
                className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md transition hover:bg-black/65"
                aria-label="Leave live stream"
                title="Leave live"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Compact Floating Transient Notices, Voice Bridge & Pinned Promo */}
          <div className="pointer-events-none absolute left-3 right-16 top-16 z-20 flex flex-col gap-1.5 sm:max-w-sm">
            <div className="pointer-events-auto">
              <VoiceGuestBridge
                sessionId={sessionId}
                isHost={false}
                activeVoiceSessions={activeVoiceSessions}
                myVoiceSession={myVoiceSession}
                onSendHeartbeat={sendHeartbeat}
                onPublicAudioTracksChange={setPublicGuestTracks}
                onConsentPublic={handleConsentPublic}
                onLeaveVoice={handleEndVoiceSession}
              />
            </div>

            {incomingRequest && (
              <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/50 bg-emerald-950/90 px-3 py-2 text-[11px] text-white backdrop-blur-md">
                <span className="truncate">
                  Order <strong>{incomingRequest.requestRef}</strong>: {incomingRequest.quantity}× {incomingRequest.productName}
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/orders')}
                  className="shrink-0 rounded-full bg-[#facc15] px-2.5 py-1 text-[10px] font-extrabold text-[#052917]"
                >
                  Approve
                </button>
              </div>
            )}

            {safetyAlert && (
              <div className="pointer-events-auto flex items-start justify-between gap-2 rounded-2xl border border-rose-400/60 bg-rose-950/90 px-3 py-2 text-[11px] text-rose-100 backdrop-blur-md">
                <span className="inline-flex items-start gap-1.5">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                  <span>{safetyAlert}</span>
                </span>
                <button type="button" onClick={() => setSafetyAlert('')} className="text-rose-200 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {notice && (
              <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl border border-[#facc15]/40 bg-black/75 px-3 py-1.5 text-[11px] text-[#fef08a] backdrop-blur-md">
                <span className="leading-snug">{notice}</span>
                <button type="button" onClick={() => setNotice('')} className="shrink-0 text-yellow-200/80 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {!viewerSheet && pinnedAnnouncement && (
              <div className="pointer-events-auto inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-[11px] text-white/95 backdrop-blur-sm">
                <Pin className="h-3 w-3 shrink-0 text-[#facc15]" />
                <span className="truncate">{pinnedAnnouncement}</span>
              </div>
            )}

            {!viewerSheet && data.trader?.subscriptionState?.isRestricted && (
              <div className="pointer-events-auto inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-950/85 px-3 py-1 text-[10px] font-semibold text-amber-100 backdrop-blur-sm">
                <AlertCircle className="h-3 w-3 shrink-0 text-amber-300" />
                <span className="truncate">{data.trader.subscriptionState.customerFacingLabel || 'Limited Availability'}</span>
              </div>
            )}
          </div>

          {/* Floating Heart Burst Layer (above right-rail heart icon) */}
          <div className="pointer-events-none absolute bottom-48 right-5 z-20 h-44 w-12 overflow-visible" aria-hidden="true">
            {floatingHearts.map((h) => (
              <span
                key={h.id}
                className="viewer-heart-float absolute bottom-0 right-1"
                style={{ '--heart-dx': `${h.dx}px`, '--heart-dx-end': `${h.dxEnd}px` } as React.CSSProperties}
              >
                <Heart className="h-6 w-6 fill-current drop-shadow" style={{ color: h.color }} />
              </span>
            ))}
          </div>

          {/* Right-Side TikTok Live Vertical Action Rail */}
          <aside
            className="absolute bottom-[4.75rem] right-2.5 z-20 flex flex-col items-center gap-3 sm:bottom-20 sm:right-4"
            aria-label="Viewer actions"
          >
            <button
              type="button"
              onClick={() => setViewerSheet('SHOP')}
              className="group flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              aria-label="Open shop products"
            >
              <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md transition group-hover:bg-black/65 group-active:scale-95">
                <ShoppingBag className="h-5 w-5 text-[#facc15]" />
                {data.products.length > 0 && (
                  <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-[#facc15] px-1 text-center text-[9px] font-black leading-[18px] text-[#052917] tabular-nums">
                    {data.products.length > 99 ? '99+' : data.products.length}
                  </span>
                )}
              </span>
              <span className="drop-shadow">Shop</span>
            </button>

            <button
              type="button"
              disabled={voiceBusy && Boolean(myVoiceRequest)}
              onClick={() => {
                if (myVoiceSession) {
                  void handleEndVoiceSession(myVoiceSession.id);
                } else if (myVoiceRequest) {
                  void handleCancelVoiceRequest();
                } else {
                  requireActivationOrRun(() => setShowVoiceModal(true));
                }
              }}
              className="group flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              aria-label={myVoiceSession ? 'Leave live voice' : myVoiceRequest ? 'Cancel voice request' : 'Request to speak'}
            >
              <span
                className={`relative flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-md transition group-active:scale-95 ${
                  myVoiceSession
                    ? 'bg-[#ef4444] text-white'
                    : myVoiceRequest
                      ? 'bg-[#facc15] text-[#052917]'
                      : 'bg-black/45 text-white group-hover:bg-black/65'
                }`}
              >
                {myVoiceSession ? (
                  myVoiceSession.isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />
                ) : myVoiceRequest ? (
                  <Clock className="h-5 w-5" />
                ) : (
                  <Mic className="h-5 w-5" />
                )}
              </span>
              <span className="drop-shadow">
                {myVoiceSession ? 'Leave' : myVoiceRequest ? `#${myVoiceRequest.queuePosition}` : 'Speak'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSendLike}
              className="group flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              aria-label="Send a like"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md transition group-hover:bg-black/65 group-active:scale-90">
                <Heart className={`h-5 w-5 transition ${likeCount > 0 ? 'fill-rose-500 text-rose-500' : 'text-white'}`} />
              </span>
              <span className="drop-shadow tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShareLive()}
              className="group flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              aria-label="Share live stream"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md transition group-hover:bg-black/65 group-active:scale-95">
                <Share2 className="h-5 w-5 text-white" />
              </span>
              <span className="drop-shadow">Share</span>
            </button>

            <button
              type="button"
              onClick={() => setChatOverlayOpen((v) => !v)}
              className="group flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              aria-label={chatOverlayOpen ? 'Hide live comments' : 'Show live comments'}
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md transition group-hover:bg-black/65 group-active:scale-95">
                {chatOverlayOpen ? <MessageSquare className="h-5 w-5 text-emerald-300" /> : <EyeOff className="h-5 w-5 text-white/80" />}
              </span>
              <span className="drop-shadow">{chatOverlayOpen ? 'Chat' : 'Show'}</span>
            </button>

            <button
              type="button"
              onClick={() => setViewerSheet('SAFETY')}
              className="group flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              aria-label="Safety and report options"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md transition group-hover:bg-black/65 group-active:scale-95">
                <Shield className="h-5 w-5 text-white/90" />
              </span>
              <span className="drop-shadow">Safety</span>
            </button>
          </aside>

          {/* Bottom-Left Floating Chat Stream + Pinned Product Card */}
          <div className="pointer-events-none absolute bottom-[4.75rem] left-3 right-[4.75rem] z-20 flex flex-col gap-2 sm:bottom-20 sm:left-4 sm:max-w-sm">
            {chatOverlayOpen && !viewerSheet && (
              <div
                ref={viewerChatScrollRef}
                className="viewer-chat-fade pointer-events-auto flex max-h-[30vh] flex-col gap-1.5 overflow-y-auto pr-1"
              >
                {messages.length === 0 ? (
                  <p className="inline-block w-fit rounded-xl bg-black/35 px-2.5 py-1 text-[11px] text-white/85 backdrop-blur-xs">
                    Welcome to {data.trader?.businessName || 'this live market'}! Say hello below.
                  </p>
                ) : (
                  messages.slice(-40).map((m) => (
                    <div
                      key={m.id}
                      className="group flex items-start gap-1.5 rounded-2xl bg-black/35 px-2.5 py-1 text-[12px] leading-snug text-white backdrop-blur-xs"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <span
                          className={`mr-1.5 font-extrabold ${
                            m.senderRole === 'TRADER' ? 'text-[#facc15]' : 'text-emerald-200'
                          }`}
                        >
                          {m.senderName}
                        </span>
                        {m.senderRole === 'TRADER' && (
                          <span className="mr-1.5 rounded bg-[#16a34a] px-1 py-0.5 align-middle text-[9px] font-extrabold uppercase text-white">
                            Host
                          </span>
                        )}
                        <span className="text-white/95">{m.body}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openReportModal({
                            messageId: m.id,
                            reportedDisplayName: m.senderName,
                            messageSnippet: m.body.slice(0, 180),
                          })
                        }
                        className="mt-0.5 shrink-0 text-white/40 opacity-70 transition hover:text-rose-300 group-hover:opacity-100"
                        title="Report comment"
                        aria-label="Report comment"
                      >
                        <Flag className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Pinned Featured Product Card (TikTok Shop–style) */}
            {!viewerSheet && activeProduct && (
              <div className="pointer-events-auto flex max-w-[300px] items-center gap-2 rounded-2xl bg-black/65 p-1.5 pr-2 text-white shadow-xl backdrop-blur-md">
                <img
                  src={activeProduct.images?.[0] || '/images/product_tomatoes.jpg'}
                  alt={activeProduct.name}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 shrink-0 rounded-xl object-cover"
                />
                <button
                  type="button"
                  onClick={() => setViewerSheet('SHOP')}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-[11px] font-bold leading-tight text-white">{activeProduct.name}</p>
                  <p className="font-mono text-xs font-black leading-tight text-[#facc15] tabular-nums">
                    {sym} {Number(activeProduct.price).toFixed(2)}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    requireActivationOrRun(() => {
                      sendAction(
                        'room:chat',
                        `I want to order ${activeProduct.name} (${sym} ${Number(activeProduct.price).toFixed(2)}) — Market ID: ${user?.customerProfile?.marketId || 'N/A'}`,
                        'QUESTION',
                      );
                      setNotice(`Order interest sent for ${activeProduct.name}. Complete checkout when the trader approves.`);
                    })
                  }
                  className="shrink-0 rounded-full bg-[#facc15] px-3 py-2 text-[11px] font-black text-[#052917] transition hover:bg-yellow-300"
                >
                  Buy
                </button>
              </div>
            )}
          </div>

          {/* Bottom Single-Row Comment Composer Bar */}
          <form
            onSubmit={handleChatSubmit}
            className="pb-safe absolute inset-x-0 bottom-0 z-30 flex items-center gap-2 px-3 pb-3 pt-2 sm:px-4 sm:max-w-md"
          >
            <div className="flex min-h-[44px] flex-1 items-center gap-1 rounded-full bg-black/50 pl-4 pr-1.5 backdrop-blur-md">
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
                    ? 'Say something…'
                    : !user
                      ? 'Register to chat…'
                      : `Activate (${sym}${Number(activationFee).toFixed(0)}) to chat…`
                }
                className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder-white/65 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send comment"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#16a34a] text-white transition hover:bg-[#15803d]"
              >
                {canConverse ? <Send className="h-4 w-4" /> : <Lock className="h-3.5 w-3.5" />}
              </button>
            </div>
            {!canConverse && (
              <button
                type="button"
                onClick={() => (!user ? redirectToRegisterCustomer() : setGateOpen(true))}
                className="min-h-[44px] shrink-0 whitespace-nowrap rounded-full bg-[#facc15] px-4 text-xs font-extrabold text-[#052917] shadow transition hover:bg-yellow-300"
              >
                {!user ? 'Join' : 'Activate'}
              </button>
            )}
          </form>

          {/* Viewer Slide-Up Sheets (Shop · People · Safety — NO host controls) */}
          {viewerSheet && (
            <>
              <button
                type="button"
                aria-label="Close sheet"
                onClick={() => setViewerSheet(null)}
                className="absolute inset-0 z-30 bg-black/35"
              />
              <section className="absolute inset-x-0 bottom-0 z-40 flex max-h-[68%] flex-col overflow-hidden rounded-t-3xl border-t border-white/15 bg-[#061c12]/95 shadow-2xl backdrop-blur-xl sm:inset-x-auto sm:bottom-3 sm:right-3 sm:max-h-[calc(100%-1.5rem)] sm:w-[380px] sm:rounded-3xl sm:border">
                <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" />
                <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
                  <h2 className="inline-flex items-center gap-2 text-sm font-extrabold text-white">
                    {viewerSheet === 'SHOP' && (
                      <>
                        <ShoppingBag className="h-4 w-4 text-[#facc15]" /> Shop ({data.products.length})
                      </>
                    )}
                    {viewerSheet === 'PEOPLE' && (
                      <>
                        <Users className="h-4 w-4 text-[#facc15]" /> Watching ({viewerCount})
                      </>
                    )}
                    {viewerSheet === 'SAFETY' && (
                      <>
                        <Shield className="h-4 w-4 text-[#facc15]" /> Room Info &amp; Safety
                      </>
                    )}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setViewerSheet(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {viewerSheet === 'SHOP' && (
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                    {activeProduct && (
                      <div className="rounded-2xl border border-[#16a34a]/70 bg-[#083821] p-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={activeProduct.images?.[0] || '/images/product_tomatoes.jpg'}
                            alt={activeProduct.name}
                            referrerPolicy="no-referrer"
                            className="h-16 w-16 shrink-0 rounded-xl object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-300">Featured Now</p>
                            <p className="truncate text-sm font-extrabold text-white">{activeProduct.name}</p>
                            <p className="font-mono text-base font-black text-[#facc15] tabular-nums">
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
                                setNotice(`Order interest sent for ${activeProduct.name}. Complete checkout when the trader approves.`);
                                setViewerSheet(null);
                              })
                            }
                            className="shrink-0 rounded-full bg-[#facc15] px-4 py-2 text-xs font-black text-[#052917] hover:bg-yellow-300"
                          >
                            Buy
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      {data.products.length === 0 ? (
                        <p className="py-6 text-center text-xs text-white/65">No approved products listed in this shop yet.</p>
                      ) : (
                        data.products.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 p-2.5"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <img
                                src={p.images?.[0] || '/images/product_tomatoes.jpg'}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="h-12 w-12 shrink-0 rounded-xl object-cover"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold text-white">{p.name}</p>
                                <p className="font-mono text-xs font-extrabold text-[#facc15] tabular-nums">
                                  {sym} {Number(p.price).toFixed(2)}{' '}
                                  <span className="text-[10px] font-normal text-white/65">/ {p.unit}</span>
                                </p>
                              </div>
                            </div>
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
                                  setViewerSheet(null);
                                })
                              }
                              className="shrink-0 rounded-full bg-[#facc15] px-3.5 py-2 text-[11px] font-extrabold text-[#052917] hover:bg-yellow-300"
                            >
                              Buy Now
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    {recentPurchases.length > 0 && (
                      <div className="border-t border-white/10 pt-3">
                        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-emerald-300">Recent Orders</h3>
                        <div className="space-y-1.5">
                          {recentPurchases.slice(0, 4).map((rp) => (
                            <div key={rp.id} className="flex items-center justify-between rounded-xl bg-white/5 px-2.5 py-1.5 text-[11px]">
                              <span className="truncate text-white/90">
                                <strong className="font-mono text-[#facc15]">{rp.customerMarketId}</strong> · {rp.productSummary}
                              </span>
                              <span className="ml-2 shrink-0 text-emerald-300/80">{rp.status.replace(/_/g, ' ')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {viewerSheet === 'PEOPLE' && (
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                    <div className="flex items-center justify-between text-xs text-white/80">
                      <span>{registeredViewerCount} registered · {guestViewerCount} guest{guestViewerCount === 1 ? '' : 's'}</span>
                      <span>{activeVoiceSessions.length} speaking · {voiceRequests.length} queued</span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/10 p-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white">
                          {myVoiceSession
                            ? myVoiceSession.mode === 'PUBLIC'
                              ? 'You are on Public Voice'
                              : 'You are on Private Voice'
                            : myVoiceRequest
                              ? `Voice Queue Position #${myVoiceRequest.queuePosition}`
                              : 'Ask the trader live by voice'}
                        </p>
                        <p className="text-[10px] text-white/70">Audio only — camera stays off.</p>
                      </div>
                      {myVoiceSession ? (
                        <button
                          type="button"
                          onClick={() => void handleEndVoiceSession(myVoiceSession.id)}
                          className="shrink-0 rounded-full bg-[#ef4444] px-3.5 py-2 text-[11px] font-bold text-white"
                        >
                          Leave
                        </button>
                      ) : myVoiceRequest ? (
                        <button
                          type="button"
                          disabled={voiceBusy}
                          onClick={handleCancelVoiceRequest}
                          className="shrink-0 rounded-full bg-amber-500/25 px-3.5 py-2 text-[11px] font-bold text-[#facc15]"
                        >
                          Cancel
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setViewerSheet(null);
                            requireActivationOrRun(() => setShowVoiceModal(true));
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#facc15] px-3.5 py-2 text-[11px] font-extrabold text-[#052917]"
                        >
                          <Mic className="h-3.5 w-3.5" /> Speak
                        </button>
                      )}
                    </div>

                    {realAudienceTiles.length === 0 ? (
                      <p className="py-6 text-center text-xs text-white/65">
                        Shoppers who join with an account appear here live.
                      </p>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {realAudienceTiles.map((p) => {
                          const isSpeaking = Boolean(p.voiceSession);
                          const isQueued = Boolean(p.voiceRequest);
                          return (
                            <div
                              key={p.userId}
                              className={`flex flex-col items-center justify-center rounded-2xl p-2.5 text-center ${
                                p.role === 'HOST'
                                  ? 'bg-[#0a4a2b] ring-1 ring-[#facc15]'
                                  : isSpeaking
                                    ? 'bg-emerald-900/80 ring-1 ring-emerald-400'
                                    : 'bg-white/5'
                              }`}
                            >
                              <div
                                className={`mb-1 flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold text-white ${
                                  p.role === 'HOST' ? 'bg-[#16a34a] ring-2 ring-[#facc15]' : avatarColor(p.displayName)
                                }`}
                              >
                                {initials(p.displayName)}
                              </div>
                              <span className="w-full truncate text-[11px] font-bold text-white">
                                {p.displayName.split(' ')[0]}
                              </span>
                              <span className="text-[10px] text-white/65">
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
                )}

                {viewerSheet === 'SAFETY' && (
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                    {pinnedAnnouncement && (
                      <div className="flex items-start gap-2 rounded-2xl bg-white/5 p-3 text-white">
                        <Pin className="mt-0.5 h-4 w-4 shrink-0 text-[#facc15]" />
                        <span>{pinnedAnnouncement}</span>
                      </div>
                    )}

                    {!user && (
                      <div className="rounded-2xl bg-[#083821] p-3">
                        <p className="text-white/90">Register to chat, request to speak, and place orders during this live market.</p>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={redirectToRegisterCustomer}
                            className="rounded-full bg-[#facc15] px-4 py-2 text-[11px] font-extrabold text-[#052917]"
                          >
                            Register as Customer
                          </button>
                          <button
                            type="button"
                            onClick={redirectToRegisterTrader}
                            className="rounded-full bg-white/15 px-4 py-2 text-[11px] font-bold text-white"
                          >
                            Register as Trader
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="rounded-2xl border border-amber-400/30 bg-amber-950/45 p-3 text-amber-100">
                      <p className="flex items-center gap-1.5 font-bold text-amber-200">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300" /> Safe Stream Guard
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-amber-100/90">
                        Never share phone numbers, WhatsApp, MoMo, bank details, or home/shop addresses on live audio, video, or chat.
                      </p>
                      <ul className="mt-2 list-disc space-y-1 border-t border-amber-400/20 pt-2 pl-4 text-[11px] text-white/85">
                        {LIVE_SAFETY_RULES.map((rule) => (
                          <li key={rule}>{rule}</li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setViewerSheet(null);
                        openReportModal({ reportedDisplayName: data.trader?.businessName || 'Live Room' });
                      }}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-rose-600/90 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-600"
                    >
                      <Flag className="h-4 w-4" /> Report Safety Concern
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      ) : (
        <>
      {/* ── Ultra-Slim Single-Row Broadcast Header (~48px) — HOST TRADER ONLY ── */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#145935]/70 bg-[#042415]/95 px-2.5 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/?view=market')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-emerald-100 transition hover:bg-white/20"
            aria-label="Back to marketplace"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase text-white ${
              data.session.status === 'LIVE' ? 'bg-[#ef4444]' : 'bg-slate-600'
            }`}
          >
            {data.session.status === 'LIVE' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />}
            {data.session.status}
          </span>
          <span className="truncate text-xs font-bold text-white sm:text-sm">
            {data.session.title}
          </span>
          {data.session.streamTier === 'PREMIUM' && (
            <span className="hidden shrink-0 items-center gap-0.5 rounded-full bg-[#facc15] px-1.5 py-0.5 text-[9px] font-extrabold text-[#052917] sm:inline-flex">
              <Crown className="h-2.5 w-2.5" /> PRO
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full border border-[#1a6e43]/80 bg-[#06351f] px-2 py-1 font-bold text-white tabular-nums">
            <Eye className="h-3 w-3 text-[#10b981]" />
            {viewerCount}
          </span>
          <span className="hidden items-center gap-1 rounded-full border border-[#1a6e43]/80 bg-[#06351f] px-2 py-1 font-mono text-white tabular-nums sm:inline-flex">
            <Clock className="h-3 w-3 text-[#facc15]" />
            {formatClock(data.session.startedAt, clockTick)}
          </span>
          <button
            type="button"
            onClick={() => openReportModal({ reportedDisplayName: data.trader?.businessName || 'Live Room' })}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-rose-300 hover:bg-white/15"
            title="Report safety concern"
            aria-label="Report safety concern"
          >
            <Flag className="h-3.5 w-3.5" />
          </button>
          {isHostTrader && data.session.status === 'LIVE' ? (
            <button
              type="button"
              disabled={voiceBusy}
              onClick={handleEndBroadcast}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#ef4444] px-2.5 text-[11px] font-extrabold text-white shadow hover:bg-red-600 disabled:opacity-60"
            >
              <StopCircle className="h-3.5 w-3.5" />
              <span>End</span>
            </button>
          ) : !canConverse ? (
            <button
              type="button"
              onClick={() => (!user ? redirectToRegisterCustomer() : setGateOpen(true))}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#facc15] px-2.5 text-[11px] font-extrabold text-[#052917] shadow hover:bg-yellow-300"
            >
              <Lock className="h-3 w-3" />
              <span>{!user ? 'Join' : `Activate`}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* ── FULL-SCREEN LIVE VIDEO STAGE (~90% of Viewport!) ─────────────────── */}
      <main className="relative min-h-0 flex-1 w-full overflow-hidden bg-[#02140c]">
        <div className="h-full w-full">
          {isHybridCloudflare ? (
            <CloudflareStreamPlayer
              fullStage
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
            <LiveKitStage
              fullStage
              sessionId={sessionId}
              traderName={data.trader?.businessName || 'Dwadie Trader'}
              bannerUrl={data.trader?.bannerUrl}
              isHost={isHostTrader}
              isRestricted={isTraderRestricted}
              isObserver={!canConverse}
              permissionKey={permissionKey}
              onNotice={setNotice}
            />
          )}
        </div>

        {/* Minimal Floating Transient Notices & Voice Bridge (never blocks video unless active) */}
        <div className="pointer-events-none absolute left-2.5 right-2.5 top-2.5 z-20 flex flex-col gap-1.5 sm:left-3 sm:right-auto sm:max-w-md">
          <div className="pointer-events-auto">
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
          </div>

          {incomingRequest && (
            <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-emerald-400/50 bg-emerald-950/90 px-3 py-1.5 text-[11px] text-white backdrop-blur-md">
              <span className="truncate">
                Order <strong>{incomingRequest.requestRef}</strong>: {incomingRequest.quantity}× {incomingRequest.productName}
              </span>
              <button
                type="button"
                onClick={() => navigate('/orders')}
                className="shrink-0 rounded-md bg-[#facc15] px-2 py-1 text-[10px] font-extrabold text-[#052917]"
              >
                Approve
              </button>
            </div>
          )}

          {safetyAlert && (
            <div className="pointer-events-auto flex items-start justify-between gap-2 rounded-xl border border-rose-400/60 bg-rose-950/90 px-3 py-1.5 text-[11px] text-rose-100 backdrop-blur-md">
              <span className="inline-flex items-start gap-1.5">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                <span>{safetyAlert}</span>
              </span>
              <button type="button" onClick={() => setSafetyAlert('')} className="text-rose-200 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {notice && (
            <div className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-[#facc15]/40 bg-[#0d2415]/90 px-3 py-1.5 text-[11px] text-[#fef08a] backdrop-blur-md">
              <span className="leading-snug">{notice}</span>
              <button type="button" onClick={() => setNotice('')} className="shrink-0 text-yellow-200/80 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Instant Red-Indicator Toast when a Customer sends a message while Chat drawer is closed */}
          {isHostTrader && stageTab !== 'CHAT' && latestCustomerToast && (
            <button
              type="button"
              onClick={() => {
                setStageTab('CHAT');
                setUnreadCustomerMessages(0);
                setLatestCustomerToast(null);
              }}
              className="pointer-events-auto flex w-full items-center justify-between gap-2.5 rounded-xl border border-rose-400/70 bg-rose-950/92 px-3 py-2 text-left text-xs text-white shadow-xl backdrop-blur-md transition hover:bg-rose-900"
            >
              <div className="flex min-w-0 items-start gap-2">
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[#ef4444] motion-safe:animate-pulse" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[#ef4444] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
                      Customer
                    </span>
                    <span className="truncate font-bold text-white">{latestCustomerToast.senderName}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-rose-100">{latestCustomerToast.body}</p>
                </div>
              </div>
              <span className="shrink-0 rounded-lg bg-[#facc15] px-2.5 py-1 text-[10px] font-black text-[#052917]">
                Reply
              </span>
            </button>
          )}
        </div>

        {/* Compact Floating Featured Product Mini-Chip when no tab drawer is open */}
        {stageTab === null && activeProduct && (
          <div className="absolute bottom-14 left-2.5 z-10 flex max-w-[calc(100%-5rem)] items-center gap-2 rounded-xl border border-[#1a6e43]/80 bg-black/70 p-1.5 pr-2 text-white shadow-xl backdrop-blur-md sm:bottom-16 sm:left-3">
            <img
              src={activeProduct.images?.[0] || '/images/product_tomatoes.jpg'}
              alt={activeProduct.name}
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-lg object-cover"
            />
            <button
              type="button"
              onClick={() => setStageTab('SHOP')}
              className="min-w-0 text-left"
            >
              <p className="truncate text-[11px] font-bold text-white leading-tight">{activeProduct.name}</p>
              <p className="font-mono text-[11px] font-black text-[#facc15] leading-tight">
                {sym} {Number(activeProduct.price).toFixed(2)}
              </p>
            </button>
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
              className="shrink-0 rounded-lg bg-[#facc15] px-2.5 py-1.5 text-[10px] font-black text-[#052917] hover:bg-yellow-300"
            >
              Buy Now
            </button>
          </div>
        )}

        {/* Quick pinned announcement floating chip when no drawer is open (host can still see it in Controls) */}
        {stageTab === null && data.trader?.subscriptionState?.isRestricted && (
          <div className="pointer-events-auto absolute bottom-14 right-2.5 z-10 flex items-center gap-1.5 rounded-xl border border-amber-400/60 bg-amber-950/90 px-2.5 py-1.5 text-[10px] font-bold text-amber-100 backdrop-blur-md sm:bottom-16 sm:right-3">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>Daily Pass Needed</span>
            {isHostTrader && (
              <button
                type="button"
                onClick={() => navigate('/trader')}
                className="rounded bg-amber-400 px-1.5 py-0.5 text-[#07193f]"
              >
                Renew
              </button>
            )}
          </div>
        )}

        {/* ── Collapsible Option Drawer (Opens ONLY when a tab is tapped!) ──── */}
        {stageTab !== null && (
          <div className="absolute inset-x-0 bottom-0 z-30 flex max-h-[56%] flex-col overflow-hidden rounded-t-2xl border-t border-[#1f7547] bg-[#041f12]/95 shadow-2xl backdrop-blur-md sm:inset-x-auto sm:bottom-3 sm:right-3 sm:max-h-[calc(100%-1.5rem)] sm:w-[400px] sm:rounded-2xl sm:border">
            {/* Drawer Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#052b19] px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-100">
                {stageTab === 'CHAT' && (
                  <>
                    <MessageSquare className="h-4 w-4 text-[#facc15]" /> Live Chat ({messages.length})
                  </>
                )}
                {stageTab === 'SHOP' && (
                  <>
                    <ShoppingBag className="h-4 w-4 text-[#facc15]" /> Shop Products ({data.products.length})
                  </>
                )}
                {stageTab === 'PEOPLE' && (
                  <>
                    <Users className="h-4 w-4 text-[#facc15]" /> People ({participants.length})
                  </>
                )}
                {stageTab === 'CONTROLS' && (
                  <>
                    <SlidersHorizontal className="h-4 w-4 text-[#facc15]" /> {isHostTrader ? 'Host Controls & Safety' : 'Options & Safety'}
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setStageTab(null)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-emerald-100 hover:bg-white/20"
                aria-label="Hide panel to view full stream"
              >
                <X className="h-3.5 w-3.5" /> Hide
              </button>
            </div>

            {/* ── TAB 1: CHAT ────────────────────────────────────────────── */}
            {stageTab === 'CHAT' && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#041d11] px-2.5 py-1.5">
                  {(
                    [
                      { id: 'ALL', label: `All (${messages.length})`, icon: MessageSquare },
                      { id: 'QUESTIONS', label: `Questions (${qCount})`, icon: HelpCircle },
                      { id: 'OFFERS', label: `Offers (${oCount})`, icon: Tag },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setChatTab(id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        chatTab === id
                          ? 'border border-[#10b981] bg-[#0b472b] text-white'
                          : 'text-emerald-100/75 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3 w-3 text-[#10b981]" />
                      {label}
                    </button>
                  ))}
                </div>

                <div ref={chatScrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
                  {filteredMessages.length === 0 ? (
                    <p className="py-6 text-center text-xs text-emerald-200/60">
                      {canConverse ? 'Be the first to ask a question about the products.' : 'Public market messages will appear here live.'}
                    </p>
                  ) : (
                    filteredMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex items-start gap-2 rounded-xl px-2 py-1.5 text-xs ${
                          m.senderRole !== 'TRADER' ? 'bg-rose-500/10 ring-1 ring-rose-500/25' : ''
                        }`}
                      >
                        <div
                          className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white ${
                            m.senderRole === 'TRADER' ? 'bg-[#16a34a] ring-2 ring-[#facc15]' : avatarColor(m.senderName)
                          }`}
                        >
                          {initials(m.senderName)}
                          {m.senderRole !== 'TRADER' && (
                            <span
                              className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#ef4444] ring-2 ring-[#041f12]"
                              aria-label="Customer message"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className={`font-bold ${m.senderRole === 'TRADER' ? 'text-[#facc15]' : 'text-white'}`}>
                              {m.senderName}
                            </span>
                            {m.senderRole === 'TRADER' ? (
                              <span className="rounded bg-[#16a34a] px-1 py-0.5 text-[9px] font-extrabold uppercase text-white">
                                Trader
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-[#ef4444] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                                Customer
                              </span>
                            )}
                            {m.kind === 'QUESTION' && (
                              <span className="rounded bg-blue-500/20 px-1 py-0.5 text-[9px] font-bold text-blue-300">
                                Q
                              </span>
                            )}
                            {m.kind === 'BARGAIN_OFFER' && (
                              <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-[#facc15]">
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

                <form onSubmit={handleChatSubmit} className="flex shrink-0 items-center gap-1.5 border-t border-white/10 bg-[#052516] p-2">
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
                          ? 'Register to join chat…'
                          : `Activate (${sym}${Number(activationFee).toFixed(0)}) to chat…`
                    }
                    className="flex-1 rounded-xl border border-white/15 bg-[#0c1d15] px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-[#10b981] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#16a34a] text-white hover:bg-[#15803d]"
                  >
                    {canConverse ? <Send className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  </button>
                  {!isHostTrader && (
                    myVoiceSession ? (
                      <span
                        className={`flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 text-[11px] font-extrabold ${
                          myVoiceSession.isMuted ? 'bg-white/10 text-emerald-200' : 'bg-[#facc15] text-[#052917]'
                        }`}
                      >
                        {myVoiceSession.isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4 animate-pulse" />}
                      </span>
                    ) : myVoiceRequest ? (
                      <button
                        type="button"
                        disabled={voiceBusy}
                        onClick={handleCancelVoiceRequest}
                        className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-[#facc15]/60 bg-[#3a2f05] px-2 text-[11px] font-bold text-[#facc15]"
                        title="Cancel pending voice request"
                      >
                        <Clock className="h-3.5 w-3.5" /> #{myVoiceRequest.queuePosition}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requireActivationOrRun(() => setShowVoiceModal(true))}
                        className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-[#1a6e43] bg-[#0b472b] px-2.5 text-[11px] font-bold text-white hover:bg-[#11633c]"
                        title="Request permission to speak"
                      >
                        <Mic className="h-3.5 w-3.5 text-[#facc15]" />
                        <span>Speak</span>
                      </button>
                    )
                  )}
                </form>
              </div>
            )}

            {/* ── TAB 2: SHOP ────────────────────────────────────────────── */}
            {stageTab === 'SHOP' && (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                {/* Featured Product Hero */}
                <div className="overflow-hidden rounded-xl border border-[#16a34a] bg-gradient-to-br from-[#063c23] to-[#032616] p-3">
                  {activeProduct ? (
                    <div className="flex items-center gap-3">
                      <img
                        src={activeProduct.images?.[0] || '/images/product_tomatoes.jpg'}
                        alt={activeProduct.name}
                        referrerPolicy="no-referrer"
                        className="h-16 w-16 shrink-0 rounded-lg border border-white/15 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Featured Now</span>
                        <p className="truncate text-xs font-black text-white">{activeProduct.name}</p>
                        <p className="text-[10px] text-emerald-200/80">
                          {activeProduct.condition || 'Verified Quality'} · {activeProduct.weightKg} kg
                        </p>
                        <p className="font-mono text-base font-black text-[#facc15]">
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
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#facc15] px-3 py-2 text-[11px] font-black text-[#052917] hover:bg-yellow-300"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" />
                        Buy Now
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-emerald-100">No featured product pinned yet.</p>
                  )}

                  <div className="mt-2.5 grid grid-cols-3 gap-1 border-t border-[#1c6b42] pt-2 text-center text-[9px] font-semibold text-emerald-100">
                    <span className="inline-flex items-center justify-center gap-1">
                      <CheckCircle2 className="h-3 w-3 text-[#facc15]" /> Secure Pay
                    </span>
                    <span className="inline-flex items-center justify-center gap-1 border-x border-[#1c6b42]">
                      <Truck className="h-3 w-3 text-[#facc15]" /> Fast Delivery
                    </span>
                    <span className="inline-flex items-center justify-center gap-1">
                      <BadgeCheck className="h-3 w-3 text-[#facc15]" /> Trusted
                    </span>
                  </div>
                </div>

                {/* All Store Products */}
                <div className="space-y-2">
                  {data.products.length === 0 ? (
                    <p className="py-4 text-center text-xs text-emerald-200/70">No approved products listed in this shop yet.</p>
                  ) : (
                    data.products.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-[#0c1f16] p-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <img
                            src={p.images?.[0] || '/images/product_tomatoes.jpg'}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-white">{p.name}</p>
                            <p className="font-mono text-xs font-extrabold text-[#facc15]">
                              {sym} {Number(p.price).toFixed(2)}{' '}
                              <span className="text-[10px] font-normal text-emerald-200/70">/ {p.unit}</span>
                            </p>
                          </div>
                        </div>
                        {isHostTrader ? (
                          <button
                            type="button"
                            onClick={() => handleFeatureProduct(p.id)}
                            className="shrink-0 rounded-lg bg-[#16a34a] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#15803d]"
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
                            className="shrink-0 rounded-lg bg-[#facc15] px-2.5 py-1.5 text-[11px] font-extrabold text-[#052917] hover:bg-yellow-300"
                          >
                            Buy Now
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* Recent Orders */}
                {!isHostTrader && recentPurchases.length > 0 && (
                  <div className="rounded-xl border border-[#1a6e43]/60 bg-[#052e1b] p-2.5">
                    <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200">
                      <ShoppingBag className="h-3 w-3 text-[#facc15]" /> Recent Orders
                    </h3>
                    <div className="space-y-1">
                      {recentPurchases.slice(0, 4).map((rp) => (
                        <div key={rp.id} className="flex items-center justify-between rounded-lg bg-[#042415] px-2 py-1 text-[10px]">
                          <span className="truncate text-emerald-50">
                            <strong className="font-mono text-[#facc15]">{rp.customerMarketId}</strong> · {rp.productSummary}
                          </span>
                          <span className="ml-2 shrink-0 text-emerald-300/80">{rp.status.replace(/_/g, ' ')}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── TAB 3: PEOPLE ──────────────────────────────────────────── */}
            {stageTab === 'PEOPLE' && (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                <div className="flex items-center justify-between text-[11px] text-emerald-200/85">
                  <span className="font-bold">
                    {registeredViewerCount} registered · {guestViewerCount} guest{guestViewerCount === 1 ? '' : 's'}
                  </span>
                  <span>
                    {activeVoiceSessions.length} speaking · {voiceRequests.length} queued
                  </span>
                </div>

                {!isHostTrader && (
                  <div className="rounded-xl border border-[#1a6e43] bg-[#06351f] p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">
                        {myVoiceSession
                          ? myVoiceSession.mode === 'PUBLIC'
                            ? 'You are on Public Voice'
                            : 'You are on Private Voice'
                          : myVoiceRequest
                            ? `Voice Queue Position #${myVoiceRequest.queuePosition}`
                            : 'Ask the trader live by voice'}
                      </p>
                      <p className="text-[10px] text-emerald-200/80">Audio only — camera stays off.</p>
                    </div>
                    {myVoiceSession ? (
                      <button
                        type="button"
                        onClick={() => void handleEndVoiceSession(myVoiceSession.id)}
                        className="shrink-0 rounded-lg bg-[#ef4444] px-2.5 py-1.5 text-[11px] font-bold text-white"
                      >
                        Leave
                      </button>
                    ) : myVoiceRequest ? (
                      <button
                        type="button"
                        disabled={voiceBusy}
                        onClick={handleCancelVoiceRequest}
                        className="shrink-0 rounded-lg bg-amber-500/25 px-2.5 py-1.5 text-[11px] font-bold text-[#facc15]"
                      >
                        Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requireActivationOrRun(() => setShowVoiceModal(true))}
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#facc15] px-2.5 py-1.5 text-[11px] font-extrabold text-[#052917]"
                      >
                        <Mic className="h-3.5 w-3.5" /> Speak
                      </button>
                    )}
                  </div>
                )}

                {realAudienceTiles.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#1e6a42] bg-[#042415] px-4 py-6 text-center text-xs text-emerald-200/75">
                    No registered participants have joined this stage yet. Real shoppers appear here as they join live.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {realAudienceTiles.map((p) => {
                      const isSpeaking = Boolean(p.voiceSession);
                      const isQueued = Boolean(p.voiceRequest);
                      return (
                        <div
                          key={p.userId}
                          className={`relative flex flex-col items-center justify-center rounded-xl border p-2 text-center ${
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
                            className={`mb-1 flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${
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
            )}

            {/* ── TAB 4: CONTROLS & SAFETY ──────────────────────────────── */}
            {stageTab === 'CONTROLS' && (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                {/* Pinned Announcement Display */}
                {pinnedAnnouncement && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#1f7547] bg-[#063c23] px-3 py-2 text-xs text-emerald-50">
                    <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#facc15]" />
                    <span>{pinnedAnnouncement}</span>
                  </div>
                )}

                {/* Guest Registration Call-to-Action */}
                {!user && (
                  <div className="rounded-xl border border-[#1d6e43] bg-[#063c23] p-3 text-xs">
                    <p className="font-medium text-emerald-50">
                      Watching live preview. Register to chat, speak with the trader, and buy products.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={redirectToRegisterCustomer}
                        className="rounded-lg bg-[#facc15] px-3 py-1.5 text-[11px] font-extrabold text-[#052917] hover:bg-yellow-300"
                      >
                        Register as Customer
                      </button>
                      <button
                        type="button"
                        onClick={redirectToRegisterTrader}
                        className="rounded-lg border border-emerald-400/60 bg-emerald-700/60 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-600"
                      >
                        Register as Trader
                      </button>
                    </div>
                  </div>
                )}

                {/* Trader Daily Pass Alert */}
                {data.trader?.subscriptionState?.isRestricted && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/85 p-3 text-xs text-amber-100">
                    <span>
                      <strong>{data.trader.subscriptionState.customerFacingLabel || 'Limited Availability'}</strong> — Daily pass renewal required before responding to customers.
                    </span>
                    {isHostTrader && (
                      <button
                        type="button"
                        onClick={() => navigate('/trader')}
                        className="rounded-lg bg-amber-500 px-3 py-1 font-bold text-slate-950"
                      >
                        Activate Daily Pass
                      </button>
                    )}
                  </div>
                )}

                {/* Host Voice Control Panel & Pin Announcement */}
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

                    <div className="rounded-xl border border-[#1a6e43]/60 bg-[#052e1b] p-3">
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

                {/* Safe Stream Guard + Safety Rules */}
                <div className="rounded-xl border border-amber-400/35 bg-amber-950/50 p-3 text-[11px] text-amber-100">
                  <button
                    type="button"
                    onClick={() => setShowSafetyGuide((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 text-left font-bold text-amber-200"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300" />
                      Safe Stream Guard &amp; Rules
                    </span>
                    <span className="text-[10px] underline">{showSafetyGuide ? 'Hide' : 'Read'}</span>
                  </button>
                  <p className="mt-1 text-amber-100/90">
                    Never say or show phone numbers, WhatsApp, MoMo, bank details, or home/shop addresses on live audio, video, or chat.
                  </p>
                  {showSafetyGuide && (
                    <ul className="mt-2 list-disc space-y-1 border-t border-amber-400/20 pt-2 pl-4 text-[11px] text-emerald-100/90">
                      {LIVE_SAFETY_RULES.map((rule) => (
                        <li key={rule}>{rule}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openReportModal({ reportedDisplayName: data.trader?.businessName || 'Live Room' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-950/50 px-3 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-900/50"
                  >
                    <Flag className="h-3.5 w-3.5" /> Report Concern
                  </button>
                  {isHostTrader && data.session.status === 'LIVE' && (
                    <button
                      type="button"
                      disabled={voiceBusy}
                      onClick={handleEndBroadcast}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#ef4444] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-red-600 disabled:opacity-60"
                    >
                      <StopCircle className="h-3.5 w-3.5" /> End Live Broadcast
                    </button>
                  )}
                </div>

                {/* Dwadie Ghana Footer Strip */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1a6e43]/60 bg-[#063c23] px-3 py-2 text-[10px] font-semibold text-emerald-50">
                  <span className="inline-flex items-center gap-1.5">
                    <Handshake className="h-3.5 w-3.5 shrink-0 text-[#facc15]" />
                    Dwadie Ghana Live Market
                  </span>
                  <span
                    className="inline-flex h-3.5 w-5 shrink-0 flex-col overflow-hidden rounded-[2px] border border-black/30"
                    aria-label="Ghana flag"
                  >
                    <span className="h-1/3 bg-[#ce1126]" />
                    <span className="flex h-1/3 items-center justify-center bg-[#fcd116] text-[6px] leading-none text-black">
                      ★
                    </span>
                    <span className="h-1/3 bg-[#006b3f]" />
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* ── Slim Bottom 4-Tab Bar (Chat · Shop · People · Controls) ──────────── */}
      <nav
        className="z-30 grid h-14 shrink-0 grid-cols-4 border-t border-[#145935]/80 bg-[#042415]/95 backdrop-blur sm:px-6"
        aria-label="Live room options"
      >
        {(
          [
            {
              id: 'CHAT' as const,
              label: 'Chat',
              icon: MessageSquare,
              badge: unreadCustomerMessages > 0 ? unreadCustomerMessages : messages.length > 0 ? messages.length : undefined,
              highlight: unreadCustomerMessages > 0,
            },
            {
              id: 'SHOP' as const,
              label: 'Shop',
              icon: ShoppingBag,
              badge: data.products.length > 0 ? data.products.length : undefined,
              highlight: false,
            },
            {
              id: 'PEOPLE' as const,
              label: 'People',
              icon: Users,
              badge: participants.length > 0 ? participants.length : undefined,
              highlight: voiceRequests.length > 0 && !isHostTrader,
            },
            {
              id: 'CONTROLS' as const,
              label: isHostTrader ? 'Controls' : 'Safety',
              icon: isHostTrader ? SlidersHorizontal : Shield,
              badge: isHostTrader && voiceRequests.length > 0 ? voiceRequests.length : undefined,
              highlight: Boolean(isHostTrader && voiceRequests.length > 0),
            },
          ] as const
        ).map(({ id, label, icon: Icon, badge, highlight }) => {
          const active = stageTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => toggleStageTab(id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
                active
                  ? 'bg-[#0a4a2b] text-[#facc15]'
                  : highlight
                    ? 'text-[#facc15] hover:bg-white/5'
                    : 'text-emerald-100/80 hover:bg-white/5 hover:text-white'
              }`}
            >
              {active && <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-[#facc15]" />}
              <span className="relative">
                <Icon className="h-4 w-4" />
                {badge !== undefined && (
                  <span
                    className={`absolute -right-3.5 -top-1.5 min-w-[16px] rounded-full px-1 text-center text-[9px] font-extrabold leading-4 ${
                      highlight ? 'bg-[#ef4444] text-white' : active ? 'bg-[#facc15] text-[#052917]' : 'bg-white/15 text-white'
                    }`}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </span>
              <span className="leading-none">{label}</span>
            </button>
          );
        })}
      </nav>
        </>
      )}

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
