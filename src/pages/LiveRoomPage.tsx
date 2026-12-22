import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  Hand,
  Mic,
  Video,
  Send,
  ShoppingBag,
  Users,
  Shield,
  MessageSquare,
  Lock,
  CheckCircle2,
  AlertCircle,
  MicOff,
  UserX,
  Flag,
  X,
  ShieldAlert,
} from 'lucide-react';
import { ActivationGateModal } from '../components/ActivationGateModal.tsx';
import { LiveKitStage } from '../components/LiveKitStage.tsx';
import { detectRestrictedContactInfo, LIVE_SAFETY_RULES } from '../lib/contactGuard.ts';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { LiveSessionRecord, ProductRecord, TraderRecord } from '../types.ts';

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
}

export function LiveRoomPage({ sessionId }: { sessionId: string }) {
  const { user, settings } = useAuth();
  const [data, setData] = useState<SessionPayload | null>(null);
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);
  const [recentPurchases, setRecentPurchases] = useState<RecentPurchase[]>([]);
  const [viewerCount, setViewerCount] = useState(0);
  const [activeProduct, setActiveProduct] = useState<ProductRecord | null>(null);
  const [chatText, setChatText] = useState('');
  const [bargainMode, setBargainMode] = useState(false);
  const [incomingRequest, setIncomingRequest] = useState<{ requestRef: string; productName: string; quantity: number; agreedUnitPrice: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [safetyAlert, setSafetyAlert] = useState('');
  const [gateOpen, setGateOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    messageId?: string;
    reportedDisplayName?: string;
    messageSnippet?: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<'OFF_APP_CONTACT' | 'SPAM' | 'HARASSMENT' | 'SCAM_FRAUD' | 'COUNTERFEIT' | 'INAPPROPRIATE' | 'OTHER'>('OFF_APP_CONTACT');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  const isCustomer = user?.role === 'CUSTOMER';
  const isActivatedCustomer = Boolean(isCustomer && user?.customerProfile?.isActivated);
  const canConverse = Boolean(user && (user.role === 'TRADER' || user.role === 'MAIN_HEAD_ADMIN' || isActivatedCustomer));

  useEffect(() => {
    apiFetch(`/api/live/sessions/${sessionId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: SessionPayload | null) => {
        if (!payload) return;
        setData(payload);
        setMessages(payload.messages || []);
        setParticipants(payload.participants || []);
        setRecentPurchases(payload.recentPurchases || []);
        setViewerCount(payload.session.viewerCount);
        setActiveProduct(payload.activeProduct);
      })
      .catch(() => {});
  }, [sessionId, user?.userId, isActivatedCustomer]);

  // Connect WebSocket: activated users join as participants; unactivated customers & guests watch read-only via room:observe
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

    ws.onopen = () => {
      if (user && canConverse) {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            sessionId,
            userId: user.userId,
            displayName: user.fullName,
            role: user.role === 'TRADER' ? 'HOST' : 'CUSTOMER',
            marketId: user.customerProfile?.marketId || user.traderProfile?.marketId || null,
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
            if (!user) {
              redirectToRegister();
            } else {
              setGateOpen(true);
            }
          } else if (errPayload.code === 'CONTACT_BLOCKED') {
            setSafetyAlert(
              errPayload.message ||
                'Blocked: phone numbers, emails, addresses, and off-app contact details cannot be shared in live rooms.',
            );
          } else if (errPayload.code === 'TRADER_SUBSCRIPTION_REQUIRED') {
            setNotice(errPayload.message || 'Trader subscription renewal required before sending messages or responding to customers.');
          } else if (errPayload.message) {
            setNotice(errPayload.message);
          }
        } else if (msg.event === 'presence:updated') {
          const p = msg.payload as { viewerCount: number; participants: LiveParticipant[] };
          setViewerCount(p.viewerCount);
          if (p.participants) setParticipants(p.participants);
        } else if (msg.event === 'message:created') {
          const m = msg.payload as LiveMessage;
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        } else if (msg.event === 'product:featured') {
          const p = msg.payload as { product: ProductRecord };
          if (p.product) setActiveProduct(p.product);
        } else if (msg.event === 'purchase_request:created') {
          setIncomingRequest(msg.payload as { requestRef: string; productName: string; quantity: number; agreedUnitPrice: string });
        } else if (msg.event === 'participant:updated') {
          const u = msg.payload as Partial<LiveParticipant> & { userId: string };
          setParticipants((prev) => prev.map((x) => (x.userId === u.userId ? { ...x, ...u } : x)));
        }
      } catch {
        // ignore malformed WS frame
      }
    };

    return () => {
      closed = true;
      ws.close();
      wsRef.current = null;
    };
  }, [sessionId, user?.userId, canConverse]);

  const redirectToRegister = () => {
    navigate('/login?mode=register-customer&reason=join-live');
  };

  const requireActivationOrRun = (fn: () => void) => {
    if (!user) {
      redirectToRegister();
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
        setNotice('Connecting to live room signaling...');
        return;
      }
      wsRef.current.send(JSON.stringify({ type, body, kind }));
      if (type === 'room:request_speak') setNotice('Permission to speak requested from trader.');
      if (type === 'room:request_video') setNotice('Permission to appear on video requested.');
      if (type === 'room:raise_hand') setNotice('Hand raised in live queue.');
    });
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      redirectToRegister();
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
      setSafetyAlert(
        guard.reason ||
          'Blocked: contact details, phone numbers, and addresses cannot be shared in live rooms.',
      );
      return;
    }
    setSafetyAlert('');
    sendAction('room:chat', trimmed, bargainMode ? 'BARGAIN_OFFER' : 'CHAT');
    setChatText('');
    setBargainMode(false);
  };

  const moderateParticipant = async (
    targetUserId: string,
    action: 'APPROVE_SPEAK' | 'APPROVE_VIDEO' | 'MUTE' | 'REMOVE' | 'BLOCK',
  ) => {
    setNotice('');
    const res = await apiFetch(`/api/live/sessions/${sessionId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ targetUserId, action }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setNotice(json.error || 'Could not update participant permission.');
      return;
    }
    setNotice(`Moderation action applied: ${action.replace(/_/g, ' ')}.`);
  };

  const openReportModal = (target?: { messageId?: string; reportedDisplayName?: string; messageSnippet?: string }) => {
    if (!user) {
      redirectToRegister();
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
    setNotice('');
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
        setNotice(json.error || 'Could not submit safety report.');
        return;
      }
      setNotice(`Report ${json.reportRef || ''} sent to Dwadie Head Admin for review.`);
      setReportTarget(null);
      setReportDetails('');
    } finally {
      setReportBusy(false);
    }
  };

  const sym = settings?.currencySymbol || 'GH₵';
  const activationFee = data?.activationFee || settings?.customerActivationFee || '5.00';
  const isHostTrader = Boolean(user?.role === 'TRADER' && data && user.traderProfile?.id === data.trader?.id);
  const isTraderRestricted = Boolean(data?.trader?.subscriptionState?.isRestricted);
  const myPart = user ? participants.find((p) => p.userId === user.userId) : undefined;
  const permissionKey = `${user?.userId || 'guest'}-${isHostTrader ? 'host' : canConverse ? 'act' : 'obs'}-${myPart?.canSpeak ? 's1' : 's0'}-${myPart?.canVideo ? 'v1' : 'v0'}-${myPart?.isMuted ? 'm1' : 'm0'}-${isTraderRestricted ? 'r1' : 'r0'}`;

  if (!data) {
    return (
      <div className="min-h-screen bg-[#0f0b20] text-white flex items-center justify-center text-sm">
        Loading live market room...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f0b20] text-white flex flex-col">
      <header className="border-b border-white/10 bg-[#15102c] px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => navigate('/')} className="text-slate-300 hover:text-white shrink-0">
              <ArrowLeft className="h-5 w-5" />
            </button>
            {data.trader?.logoUrl ? (
              <img
                src={data.trader.logoUrl}
                alt={data.trader.businessName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover shrink-0 border border-violet-400/40"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-700 to-indigo-600 font-display text-xs font-bold text-white">
                {(data.trader?.businessName || 'S').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-bold text-white">{data.session.title}</h1>
              <p className="text-xs text-violet-200/75">
                {data.trader?.businessName} · {data.trader?.marketId} · {viewerCount} watching
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 text-xs">
            {!canConverse && (
              <button
                onClick={() => (!user ? redirectToRegister() : setGateOpen(true))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
              >
                <Lock className="h-3.5 w-3.5" />
                {!user ? 'Register to Join' : `Activate (${sym} ${Number(activationFee).toFixed(2)})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => openReportModal({ reportedDisplayName: data.trader?.businessName || 'Live Room' })}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              title="Report this live room"
            >
              <Flag className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Report</span>
            </button>
            <span className="font-semibold text-rose-400">{data.session.status}</span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-300 tabular-nums">
              <Users className="h-3.5 w-3.5" />
              {viewerCount}
            </span>
          </div>
        </div>
      </header>

      {data.trader?.subscriptionState?.isRestricted && (
        <div className="bg-amber-950/85 border-b border-amber-500/40 px-4 py-3">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-xs text-amber-100">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
              <strong>{data.trader.subscriptionState.customerFacingLabel || 'Limited Availability'}</strong>
              <span className="hidden sm:inline text-amber-200/85">
                — Host trader cannot respond to customers until their daily pay-as-you-go pass is active.
              </span>
            </span>
            {user?.role === 'TRADER' && user.traderProfile?.id === data.trader.id && (
              <button
                onClick={() => navigate('/trader')}
                className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
              >
                Activate Daily Pass
              </button>
            )}
          </div>
        </div>
      )}

      {user?.role === 'TRADER' &&
        user.traderProfile?.id === data.trader?.id &&
        data.streamingUsage &&
        (data.streamingUsage.streamingLimitReached || data.streamingUsage.streamingMinutesRemainingToday <= 30) && (
          <div className={`border-b px-4 py-2.5 text-xs ${data.streamingUsage.streamingLimitReached ? 'bg-rose-950/90 border-rose-500/40 text-rose-100' : 'bg-amber-950/80 border-amber-500/40 text-amber-100'}`}>
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <span>
                {data.streamingUsage.streamingLimitReached
                  ? `Daily streaming limit reached (${data.streamingUsage.dailyStreamingHours}h/day). Your mic and camera are paused until midnight UTC.`
                  : `Daily streaming time running low: ${data.streamingUsage.streamingMinutesRemainingToday} min left of your ${data.streamingUsage.dailyStreamingHours}h/day allowance.`}
              </span>
              <span className="font-mono text-[11px] opacity-80">
                {data.streamingUsage.streamingMinutesUsedToday}/{data.streamingUsage.dailyLimitMinutes} min used today
              </span>
            </div>
          </div>
        )}

      {incomingRequest && (
        <div className="bg-emerald-950/90 border-b border-emerald-500/40 px-4 py-3">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              New Purchase Request <strong>{incomingRequest.requestRef}</strong>: {incomingRequest.quantity}× {incomingRequest.productName} at {sym} {Number(incomingRequest.agreedUnitPrice).toFixed(2)}
            </span>
            <button
              onClick={() => navigate('/orders')}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Review &amp; Approve
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 p-4 lg:grid-cols-12 sm:p-6">
        <section className="lg:col-span-8 flex flex-col gap-5">
          {/* Live Video / Audio Stage (LiveKit SFU with clean Signaling-Only fallback) */}
          <LiveKitStage
            sessionId={sessionId}
            traderName={data.trader?.businessName || 'Trader'}
            bannerUrl={data.trader?.bannerUrl}
            isHost={isHostTrader}
            isRestricted={isTraderRestricted}
            isObserver={!canConverse}
            permissionKey={permissionKey}
            onNotice={setNotice}
          />

          {/* Session Info & Customer Queue Actions Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#15102c] px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs text-violet-200 truncate">{data.session.announcement || 'Live showcase in progress.'}</p>
              <p className="mt-0.5 text-[11px] text-slate-400 flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                Customers talk strictly with the host trader. Private customer-to-customer DMs are disabled.
              </p>
            </div>
            {!isHostTrader && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  onClick={() => sendAction('room:raise_hand')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
                >
                  <Hand className="h-3.5 w-3.5" />
                  Raise Hand
                </button>
                <button
                  onClick={() => sendAction('room:request_speak')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
                >
                  <Mic className="h-3.5 w-3.5" />
                  Request Speak
                </button>
                <button
                  onClick={() => sendAction('room:request_video')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
                >
                  <Video className="h-3.5 w-3.5" />
                  Request Video
                </button>
              </div>
            )}
          </div>

          {safetyAlert && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-400/50 bg-rose-950/75 px-4 py-3 text-xs text-rose-100">
              <span className="inline-flex items-start gap-2 leading-relaxed">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span>
                  <strong className="text-rose-200">Security Filter:</strong> {safetyAlert}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setSafetyAlert('')}
                aria-label="Dismiss security alert"
                className="text-rose-300 hover:text-white shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Always-Visible Security & Anti-Bypass Safe Guide */}
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-950/35 px-4 py-3.5 text-xs text-emerald-50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-2 font-bold text-emerald-200">
                <Shield className="h-4 w-4 shrink-0 text-emerald-400" />
                Dwadie Security Safe Guide — Keep All Contact Inside the App
              </p>
              <button
                type="button"
                onClick={() =>
                  openReportModal({ reportedDisplayName: data.trader?.businessName || 'Live Room' })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
              >
                <Flag className="h-3 w-3" />
                Report Off-App Contact
              </button>
            </div>
            <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-emerald-100/90 list-disc pl-5">
              {LIVE_SAFETY_RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-amber-200/90">
              Chat attempts to share phone numbers, WhatsApp, emails, addresses, or direct payment info are automatically blocked and logged. Report immediately if anyone asks for off-app contact on live audio or video.
            </p>
          </div>

          {notice && (
            <div className="rounded-xl border border-violet-500/35 bg-violet-950/60 px-4 py-2.5 text-xs text-violet-100">
              {notice}
            </div>
          )}

          {/* Featured Product Card */}
          {activeProduct && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#171130] p-4">
              <div className="flex items-center gap-4">
                <img
                  src={activeProduct.images?.[0] || '/images/product_tomatoes.jpg'}
                  alt={activeProduct.name}
                  referrerPolicy="no-referrer"
                  className="h-16 w-20 rounded-lg object-cover shrink-0"
                />
                <div>
                  <p className="text-xs text-violet-300">Currently Presenting</p>
                  <h2 className="text-base font-bold text-white">{activeProduct.name}</h2>
                  <p className="font-mono text-sm font-semibold text-amber-300 tabular-nums">
                    {sym} {Number(activeProduct.price).toFixed(2)} / {activeProduct.unit} · {activeProduct.weightKg} kg
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={() =>
                    requireActivationOrRun(() => {
                      setBargainMode(true);
                      setChatText(`Offer for ${activeProduct.name}: `);
                    })
                  }
                  className="flex-1 sm:flex-none rounded-lg border border-violet-400/40 px-4 py-2 text-xs font-semibold text-violet-100 hover:bg-violet-900/60"
                >
                  Private Bargain
                </button>
                <button
                  onClick={() =>
                    requireActivationOrRun(() => {
                      sendAction(
                        'room:chat',
                        `I'd like to buy ${activeProduct.name} (Market ID: ${user?.customerProfile?.marketId || 'N/A'})`,
                        'QUESTION',
                      );
                      setNotice('Purchase interest sent to trader. They will send an approval request to your Orders screen.');
                    })
                  }
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  Request Buy
                </button>
              </div>
            </div>
          )}

          {/* Active Trader & Online Activated Customers Grid (Visible to Observers too!) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#15102c] p-4">
              <h3 className="text-xs font-semibold text-violet-200 mb-3 flex items-center gap-1.5">
                <Users className="h-4 w-4 text-violet-400" />
                Active in This Room ({participants.length})
              </h3>
              {participants.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No activated customers have joined the stage yet. Be the first once activated.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {participants.slice(0, 8).map((p) => (
                    <div key={p.userId} className="rounded-xl bg-white/5 border border-white/10 p-2.5 text-xs space-y-1.5">
                      <div>
                        <p className="font-semibold text-white truncate">{p.displayName}</p>
                        <p className="text-[11px] text-violet-300 mt-0.5">
                          {p.role === 'HOST'
                            ? 'Trader (Host)'
                            : p.canVideo
                              ? 'Live Video'
                              : p.canSpeak
                                ? 'Speaking Live'
                                : p.handRaised
                                  ? 'Hand Raised'
                                  : p.marketId || 'Customer'}
                        </p>
                      </div>
                      {isHostTrader && !isTraderRestricted && p.role !== 'HOST' && p.userId !== user?.userId && (
                        <div className="flex flex-wrap gap-1 pt-1 border-t border-white/10">
                          <button
                            onClick={() => void moderateParticipant(p.userId, 'APPROVE_SPEAK')}
                            title="Allow microphone"
                            className="inline-flex items-center gap-1 rounded bg-emerald-600/30 border border-emerald-500/40 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-600/50"
                          >
                            <Mic className="h-2.5 w-2.5" />
                            Mic
                          </button>
                          <button
                            onClick={() => void moderateParticipant(p.userId, 'APPROVE_VIDEO')}
                            title="Allow camera & mic"
                            className="inline-flex items-center gap-1 rounded bg-violet-600/30 border border-violet-500/40 px-1.5 py-0.5 text-[10px] text-violet-200 hover:bg-violet-600/50"
                          >
                            <Video className="h-2.5 w-2.5" />
                            Cam
                          </button>
                          <button
                            onClick={() => void moderateParticipant(p.userId, 'MUTE')}
                            title="Mute participant"
                            className="inline-flex items-center rounded bg-amber-600/30 border border-amber-500/40 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-600/50"
                          >
                            <MicOff className="h-2.5 w-2.5" />
                          </button>
                          <button
                            onClick={() => void moderateParticipant(p.userId, 'REMOVE')}
                            title="Remove from room"
                            className="inline-flex items-center rounded bg-rose-600/30 border border-rose-500/40 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-600/50"
                          >
                            <UserX className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#15102c] p-4">
              <h3 className="text-xs font-semibold text-emerald-300 mb-3 flex items-center gap-1.5">
                <ShoppingBag className="h-4 w-4 text-emerald-400" />
                Recent Purchases in This Market ({recentPurchases.length})
              </h3>
              {recentPurchases.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Confirmed orders from activated shoppers in this market appear here live.
                </p>
              ) : (
                <div className="space-y-2">
                  {recentPurchases.slice(0, 5).map((rp) => (
                    <div key={rp.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-[11px]">
                      <span className="truncate text-slate-200">
                        <strong className="font-mono text-emerald-300">{rp.customerMarketId}</strong> · {rp.productSummary}
                      </span>
                      <span className="text-slate-400 shrink-0">{rp.status.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Live Public Conversation Rail — Read-Only Preview for Unactivated Customers */}
        <aside className="lg:col-span-4 flex flex-col rounded-2xl border border-white/10 bg-[#15102c] overflow-hidden min-h-[500px]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare className="h-4 w-4 text-violet-400" />
              {canConverse ? 'Live Conversation' : !user ? 'Live Conversation (Watch Only)' : 'Live Activity Preview'}
            </div>
            <span className="text-xs text-slate-400 tabular-nums">{messages.length} msgs</span>
          </div>

          {!canConverse && (
            <div className="border-b border-amber-400/25 bg-amber-950/40 px-4 py-3 flex items-center justify-between gap-3">
              <div className="text-[11px] leading-snug text-amber-100">
                {!user ? (
                  <>
                    <strong className="text-amber-300">Watching live free.</strong> Register to join, then activate with your location &amp; WhatsApp to chat, speak &amp; buy.
                  </>
                ) : (
                  <>
                    <strong className="text-amber-300">Account activation required.</strong> Confirm your location, WhatsApp &amp; {sym} {Number(activationFee).toFixed(2)} once to join.
                  </>
                )}
              </div>
              <button
                onClick={() => (!user ? redirectToRegister() : setGateOpen(true))}
                className="rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 whitespace-nowrap shrink-0"
              >
                {!user ? 'Join Free' : 'Activate'}
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                {canConverse ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    You are activated. Ask the trader about quality, weight, or delivery times.
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5 text-violet-300 shrink-0" />
                    Public messages from the host trader and activated customers will stream here live.
                  </>
                )}
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`rounded-xl px-3 py-2 text-xs ${m.isPrivateToHost ? 'bg-amber-950/60 border border-amber-500/30' : 'bg-white/5'}`}>
                <div className="flex items-center justify-between gap-2 text-[11px] text-violet-300">
                  <span className="font-semibold truncate">
                    {m.senderName} {m.senderRole === 'TRADER' ? '(Host)' : ''}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {m.isPrivateToHost && <span className="text-amber-300">Private Bargain</span>}
                    <button
                      type="button"
                      onClick={() =>
                        openReportModal({
                          messageId: m.id,
                          reportedDisplayName: m.senderName,
                          messageSnippet: m.body.slice(0, 200),
                        })
                      }
                      aria-label={`Report message from ${m.senderName}`}
                      title="Report message"
                      className="text-slate-400 hover:text-rose-300 transition-colors"
                    >
                      <Flag className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-slate-100 leading-relaxed">{m.body}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleChatSubmit} className="border-t border-white/10 p-3 space-y-2">
            {bargainMode && (
              <div className="flex items-center justify-between text-[11px] text-amber-300">
                <span>Private bargain message (visible only to trader)</span>
                <button type="button" onClick={() => setBargainMode(false)} className="underline">Cancel</button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                onFocus={() => {
                  if (!user) {
                    redirectToRegister();
                  } else if (!canConverse) {
                    setGateOpen(true);
                  }
                }}
                onClick={() => {
                  if (!user) redirectToRegister();
                }}
                readOnly={!canConverse}
                placeholder={
                  canConverse
                    ? bargainMode
                      ? 'Enter price offer...'
                      : 'Talk to the trader...'
                    : !user
                      ? 'Register first to join this live conversation'
                      : `Activate (${sym} ${Number(activationFee).toFixed(2)} once) to join chat`
                }
                className="flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-violet-600 px-3 py-2 text-white hover:bg-violet-500"
                aria-label="Send message"
              >
                {canConverse ? <Send className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              </button>
            </div>
          </form>
        </aside>
      </main>

      <ActivationGateModal
        open={gateOpen}
        onClose={() => setGateOpen(false)}
        contextLabel={data.trader?.businessName}
        activationFee={activationFee}
        previewButtonLabel="Continue Watching Live Preview"
      />

      {reportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 pb-safe">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#15102c] p-6 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Flag className="h-4 w-4 text-rose-400" />
                  Report Content
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  Target: <strong>{reportTarget.reportedDisplayName || 'Live Room'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                aria-label="Close report dialog"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {reportTarget.messageSnippet && (
              <p className="mt-3 rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-slate-300">
                &ldquo;{reportTarget.messageSnippet}&rdquo;
              </p>
            )}

            <form onSubmit={submitReport} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-violet-200">Reason</label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 text-xs text-white focus:border-violet-400 focus:outline-none min-h-[44px]"
                >
                  <option value="OFF_APP_CONTACT">Trying to share/ask for phone, WhatsApp, address, or off-app payment</option>
                  <option value="SCAM_FRAUD">Scam, fake payment, or off-platform fraud</option>
                  <option value="INAPPROPRIATE">Inappropriate or abusive behavior</option>
                  <option value="HARASSMENT">Harassment or threats</option>
                  <option value="COUNTERFEIT">Counterfeit or misleading product</option>
                  <option value="SPAM">Spam or unwanted links</option>
                  <option value="OTHER">Other safety concern</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-violet-200">
                  Additional Details (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Share what happened so the Head Admin team can act quickly..."
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-violet-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setReportTarget(null)}
                  className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reportBusy}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50 min-h-[44px]"
                >
                  {reportBusy ? 'Sending...' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
