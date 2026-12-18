import React, { useEffect, useState } from 'react';
import {
  LogOut,
  Video,
  Package,
  ShoppingBag,
  TrendingUp,
  Plus,
  Send,
  Truck,
  ShieldAlert,
  Trash2,
  CreditCard,
  Users,
  Lock,
  CheckCircle2,
  AlertCircle,
  Clock,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackChannel,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import type { LiveSessionRecord, PlatformSettings, ProductRecord, TraderRecord, TraderSubscriptionState } from '../types.ts';

interface TraderDashboardData {
  profile: TraderRecord;
  subscriptionState?: TraderSubscriptionState;
  subscriptionPayments?: Array<{
    id: string;
    paymentRef: string;
    provider: string;
    amount: string;
    status: string;
    rawStatusNote: string | null;
    createdAt: string;
  }>;
  waitingCustomers?: Array<{
    id: string;
    sessionId: string;
    displayName: string;
    marketId: string | null;
    handRaised: boolean;
    speakRequested: boolean;
    videoRequested: boolean;
    bargainRequested: boolean;
    joinedAt: string;
  }>;
  collectionCentres?: Array<{
    id: string;
    collectionCode: string;
    name: string;
    streetAddress: string;
    operatingHours: string;
  }>;
  products: ProductRecord[];
  subOrders: Array<{
    id: string;
    subOrderRef: string;
    customerMarketId: string;
    snapshotCollectionCode: string | null;
    snapshotCollectionName: string | null;
    grossAmount: string;
    platformOrderFee: string;
    netTraderEarnings: string;
    earningsStatus: string;
    status: string;
    needsAdminIntervention: boolean;
  }>;
  sessions: LiveSessionRecord[];
  purchaseRequests: Array<{ id: string; requestRef: string; customerMarketId: string; productName: string; quantity: number; agreedUnitPrice: string; status: string }>;
  earningsSummary: { totalSales: number; pendingVerification: number; verifiedEarnings: number; paidAmount: number; platformFees: number };
  proration: { daysInMonth: number; remainingDays: number; monthlyPrice: number; proratedAmount: number; nextBillingDate: string };
  settings: PlatformSettings;
  videoProvider: { configured: boolean; provider: string; note: string };
}

export function TraderDashboardPage() {
  const { user, logout } = useAuth();
  const [data, setData] = useState<TraderDashboardData | null>(null);
  const [tab, setTab] = useState<'LIVE' | 'PRODUCTS' | 'ORDERS' | 'EARNINGS' | 'SUBSCRIPTION'>('LIVE');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Subscription Paystack checkout state
  const [payChannel, setPayChannel] = useState<PaystackChannel>('mobile_money');
  const [subBusy, setSubBusy] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [fallbackPayUrl, setFallbackPayUrl] = useState<string | null>(null);
  const [fallbackPayRef, setFallbackPayRef] = useState<string | null>(null);

  // Live session form
  const [liveTitle, setLiveTitle] = useState('');
  const [liveAnnouncement, setLiveAnnouncement] = useState('Fresh stock available — bargain live!');

  // Purchase request form
  const [prCustomerId, setPrCustomerId] = useState('');
  const [prProductId, setPrProductId] = useState('');
  const [prQty, setPrQty] = useState(1);
  const [prPrice, setPrPrice] = useState('');

  // New product form with encounter fee pass-through toggle
  const [newProdName, setNewProdName] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [passEncounterFee, setPassEncounterFee] = useState(true);
  const [newProdUnit, setNewProdUnit] = useState('basket');
  const [newProdWeight, setNewProdWeight] = useState('2.0');
  const [newProdStock, setNewProdStock] = useState('20');

  const load = async () => {
    const res = await apiFetch('/api/trader/dashboard');
    if (res.ok) {
      const json = (await res.json()) as TraderDashboardData;
      setData(json);
      if (json.products[0] && !prProductId) {
        setPrProductId(json.products[0].id);
        setPrPrice(json.products[0].price);
      }
    }
  };

  useEffect(() => {
    if (user?.role === 'TRADER') void load();
  }, [user]);

  if (!user || user.role !== 'TRADER') {
    return (
      <div className="min-h-screen bg-[#0f0b20] text-white flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-slate-300">Please sign in with an approved Trader account.</p>
        <button onClick={() => navigate('/login')} className="mt-4 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white">
          Go to Trader Sign In
        </button>
      </div>
    );
  }

  const startLive = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await apiFetch('/api/live/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: liveTitle || `${data?.profile.businessName} Live Market`,
        announcement: liveAnnouncement,
        activeProductId: prProductId || undefined,
      }),
    });
    const json = (await res.json()) as { error?: string; session?: LiveSessionRecord };
    if (!res.ok) {
      setError(json.error || 'Could not start live session.');
      return;
    }
    setNotice('Live shopping room started.');
    await load();
  };

  const sendPurchaseRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const activeSession = data?.sessions.find((s) => s.status === 'LIVE');
    const res = await apiFetch('/api/purchase-requests', {
      method: 'POST',
      body: JSON.stringify({
        customerMarketId: prCustomerId,
        productId: prProductId,
        quantity: Number(prQty),
        agreedUnitPrice: Number(prPrice),
        sessionId: activeSession?.id,
      }),
    });
    const json = (await res.json()) as { error?: string; purchaseRequest?: { requestRef: string } };
    if (!res.ok) {
      setError(json.error || 'Failed to send purchase request.');
      return;
    }
    setNotice(`Purchase request ${json.purchaseRequest?.requestRef} sent to customer for approval.`);
    setPrCustomerId('');
    await load();
  };

  const createProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await apiFetch('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: newProdName,
        basePrice: Number(newProdPrice),
        passEncounterFee,
        unit: newProdUnit,
        weightKg: Number(newProdWeight),
        stockQty: Number(newProdStock),
      }),
    });
    const json = (await res.json()) as { error?: string; pricingBreakdown?: { customerPrice: string; traderNetAfterPaidOrder: string } };
    if (!res.ok) {
      setError(json.error || 'Could not add product.');
      return;
    }
    setNotice(
      json.pricingBreakdown
        ? `Product published at ${sym} ${json.pricingBreakdown.customerPrice} (you keep ${sym} ${json.pricingBreakdown.traderNetAfterPaidOrder} after payment).`
        : 'Product added to your storefront.',
    );
    setNewProdName('');
    setNewProdPrice('');
    await load();
  };

  const deleteProduct = async (productId: string) => {
    setError('');
    const res = await apiFetch(`/api/products/${productId}`, { method: 'DELETE' });
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setError(json.error || 'Could not remove product.');
      return;
    }
    setNotice('Product removed from storefront.');
    await load();
  };

  const dispatchSubOrder = async (subId: string) => {
    const res = await apiFetch(`/api/trader/sub-orders/${subId}/dispatch-to-collection`, { method: 'POST' });
    if (res.ok) {
      setNotice('Order marked en route to assigned Collection Centre.');
      await load();
    }
  };

  const verifySubscriptionRef = async (paymentRef: string) => {
    setError('');
    setVerifyingRef(paymentRef);
    try {
      const { ok, data: ver } = await verifyPaystackReference(paymentRef);
      if (!ok || !ver.verified) {
        setError(ver.message || 'Payment not confirmed yet. Complete Mobile Money/Card prompt and verify again.');
        return;
      }
      setNotice(`Subscription payment ${paymentRef} confirmed! Your trader account is active and unlocked.`);
      setFallbackPayUrl(null);
      setFallbackPayRef(null);
      await load();
    } finally {
      setVerifyingRef(null);
    }
  };

  const paySubscriptionPaystack = async () => {
    setError('');
    setNotice('');
    setFallbackPayUrl(null);
    setFallbackPayRef(null);
    setSubBusy(true);
    try {
      const res = await apiFetch('/api/trader/subscription/pay-paystack', {
        method: 'POST',
        body: JSON.stringify({ channels: [payChannel] }),
      });
      const json = (await res.json()) as {
        error?: string;
        payment?: { paymentRef: string };
        paymentInit?: PaystackInitInfo;
      };
      if (!res.ok || !json.payment?.paymentRef) {
        setError(json.error || 'Could not start subscription checkout.');
        return;
      }
      const ref = json.payment.paymentRef;
      const init = json.paymentInit;
      if (!init?.configured) {
        setNotice(init?.note || 'Paystack gateway is awaiting configuration. You can settle physically at any Collection Centre.');
        await load();
        return;
      }
      const opened = await openPaystackInlineCheckout({
        accessCode: init.accessCode,
        onSuccess: (txRef) => {
          void verifySubscriptionRef(txRef || ref);
        },
        onCancel: () => {
          setNotice(`Checkout closed. Payment ${ref} remains pending — you can resume or verify anytime below.`);
          void load();
        },
        onError: (msg) => {
          setError(msg);
        },
      });
      if (!opened) {
        const safeUrl = isSafePaystackUrl(init.authorizationUrl);
        if (safeUrl) {
          setFallbackPayUrl(safeUrl);
          setFallbackPayRef(ref);
          setNotice(`Checkout link ready for payment ${ref}. Complete payment and return to verify.`);
        } else {
          setError('Paystack checkout could not be opened. Try settling at a Collection Centre.');
        }
      }
      await load();
    } finally {
      setSubBusy(false);
    }
  };

  const sym = data?.settings.currencySymbol || 'GH₵';
  const encounterFee = Number(data?.settings.traderOrderFee ?? 3);
  const subState = data?.subscriptionState || data?.profile.subscriptionState;
  const isRestricted = Boolean(subState?.isRestricted);
  const monthlyFee = Number(subState?.monthlyFee ?? data?.settings.traderSubscriptionFee ?? 50);
  const parsedBase = Number(newProdPrice) || 0;
  const previewCustomerPrice = passEncounterFee ? parsedBase + encounterFee : parsedBase;
  const previewTraderNet = passEncounterFee ? parsedBase : Math.max(0, parsedBase - encounterFee);
  const activeSession = data?.sessions.find((s) => s.status === 'LIVE');

  return (
    <div className="min-h-screen bg-[#0f0b20] text-slate-100">
      <header className="border-b border-white/10 bg-[#15102c] px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold text-white truncate">
              {data?.profile.businessName || 'Trader Studio'}
            </h1>
            <p className="text-xs text-violet-300 font-mono">
              {data?.profile.marketId} · {data?.profile.verificationStatus} · Plan: {data?.profile.subscriptionStatus}
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <button onClick={() => navigate('/')} className="text-xs text-slate-300 hover:text-white whitespace-nowrap">
              Marketplace
            </button>
            <button
              onClick={async () => { await logout(); navigate('/login', true); }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {data?.profile.verificationStatus !== 'APPROVED' && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-950/45 p-4 text-sm text-amber-200">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Account Verification: {data?.profile.verificationStatus}</p>
              <p className="mt-0.5 text-xs text-amber-200/85">
                Your Trader Market ID ({data?.profile.marketId}) has been reserved. Selling and your {data?.settings.traderTrialDays ?? 7}-day free trial unlock once the Main Head Admin approves your application.
              </p>
            </div>
          </div>
        )}

        {/* Subscription Lifecycle Banner (Trial / 29th Reminder / 3-Day Grace / Restricted Block) */}
        {data?.profile.verificationStatus === 'APPROVED' && subState && subState.phase !== 'ACTIVE' && (
          <div
            className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 text-xs ${
              subState.isRestricted
                ? 'border-rose-500/50 bg-rose-950/60 text-rose-100'
                : subState.inGracePeriod
                  ? 'border-amber-500/50 bg-amber-950/55 text-amber-100'
                  : subState.showMonthlyReminder
                    ? 'border-violet-400/50 bg-violet-950/60 text-violet-100'
                    : 'border-blue-400/40 bg-blue-950/50 text-blue-100'
            }`}
          >
            <div className="flex items-start gap-3 max-w-2xl">
              {subState.isRestricted ? (
                <Lock className="h-5 w-5 shrink-0 text-rose-400 mt-0.5" />
              ) : subState.inGracePeriod ? (
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
              ) : (
                <Clock className="h-5 w-5 shrink-0 text-violet-300 mt-0.5" />
              )}
              <div>
                <p className="font-bold text-sm">
                  {subState.isRestricted
                    ? 'Account Restricted — Communication Paused'
                    : subState.inGracePeriod
                      ? `Grace Period Active (${subState.graceDaysRemaining} day${subState.graceDaysRemaining === 1 ? '' : 's'} remaining)`
                      : subState.phase === 'TRIAL'
                        ? `Free Trial Active (${subState.daysLeftInTrial} day${subState.daysLeftInTrial === 1 ? '' : 's'} left)`
                        : `Monthly Subscription Reminder (From the ${subState.billingReminderDay}th)`}
                </p>
                <p className="mt-1 opacity-90 leading-relaxed">
                  {subState.bannerMessage ||
                    `Monthly trader subscription is ${sym} ${monthlyFee.toFixed(2)}. Settle via Paystack MoMo/Card or physical cash at a Collection Point.`}
                </p>
              </div>
            </div>
            <button
              onClick={() => setTab('SUBSCRIPTION')}
              className={`rounded-lg px-4 py-2 font-semibold whitespace-nowrap ${
                subState.isRestricted
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-white text-violet-950 hover:bg-violet-100'
              }`}
            >
              {subState.isRestricted ? 'Settle Now to Unlock' : 'Manage Subscription'}
            </button>
          </div>
        )}

        {error && <div className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-2.5 text-xs text-red-200">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-200">{notice}</div>}

        <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
          {(
            [
              { id: 'LIVE', label: 'Live Control Centre', icon: Video },
              { id: 'PRODUCTS', label: 'Products & Pricing', icon: Package },
              { id: 'ORDERS', label: 'Orders & Collection', icon: ShoppingBag },
              { id: 'EARNINGS', label: 'Earnings & Fees', icon: TrendingUp },
              { id: 'SUBSCRIPTION', label: isRestricted ? 'Subscription (Action Required)' : 'Subscription', icon: CreditCard },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-violet-600 text-white'
                  : t.id === 'SUBSCRIPTION' && isRestricted
                    ? 'bg-rose-600/25 border border-rose-500/50 text-rose-200 hover:bg-rose-600/35'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'LIVE' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-5">
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-6">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-bold text-white">Live Market Broadcast</h2>
                  <span className="text-xs text-violet-300">{data?.videoProvider.provider}</span>
                </div>
                {activeSession ? (
                  <div className="mt-4 rounded-xl bg-black/30 p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs text-rose-400 font-semibold">Live Session Active</p>
                      <p className="text-base font-bold text-white">{activeSession.title}</p>
                      <p className="text-xs text-slate-400 tabular-nums">{activeSession.viewerCount} viewers connected</p>
                    </div>
                    <button
                      onClick={() => navigate(`/live/${activeSession.id}`)}
                      className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Open Live Room
                    </button>
                  </div>
                ) : (
                  <form onSubmit={startLive} className="mt-4 space-y-3">
                    <input
                      type="text"
                      value={liveTitle}
                      onChange={(e) => setLiveTitle(e.target.value)}
                      placeholder="Session title (e.g., Morning Market Showcase)"
                      className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white"
                    />
                    <input
                      type="text"
                      value={liveAnnouncement}
                      onChange={(e) => setLiveAnnouncement(e.target.value)}
                      placeholder="Pinned announcement"
                      className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={isRestricted}
                      className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                    >
                      {isRestricted ? <Lock className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                      {isRestricted ? 'Locked Until Subscription Settled' : 'Start Live Market'}
                    </button>
                  </form>
                )}
              </div>

              {/* Waiting & Requested Customers Online — ALWAYS visible even when restricted */}
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-6">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                    <Users className="h-4 w-4 text-violet-400" />
                    Awaiting &amp; Requested Customers ({data?.waitingCustomers?.length ?? 0})
                  </h3>
                  {isRestricted && (
                    <span className="rounded-md bg-rose-950/70 border border-rose-500/40 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                      Read-Only (Replies Locked)
                    </span>
                  )}
                </div>
                {(data?.waitingCustomers?.length ?? 0) === 0 ? (
                  <p className="text-xs text-slate-400">
                    Online customers waiting in your live market room will appear here automatically.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(data?.waitingCustomers ?? []).map((wc) => (
                      <div key={wc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/5 px-3.5 py-2.5 text-xs">
                        <div>
                          <span className="font-semibold text-white">{wc.displayName}</span>
                          {wc.marketId && <span className="ml-2 font-mono text-violet-300">{wc.marketId}</span>}
                          <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] text-amber-300">
                            {wc.handRaised && <span>Hand Raised</span>}
                            {wc.speakRequested && <span>Requested Mic</span>}
                            {wc.videoRequested && <span>Requested Video</span>}
                            {wc.bargainRequested && <span>Price Offer Pending</span>}
                          </div>
                        </div>
                        {isRestricted ? (
                          <button
                            onClick={() => setTab('SUBSCRIPTION')}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-600/30 border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-600/40"
                          >
                            <Lock className="h-3 w-3" />
                            Unlock to Reply
                          </button>
                        ) : (
                          <button
                            onClick={() => navigate(`/live/${wc.sessionId}`)}
                            className="rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-500"
                          >
                            Respond in Room
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#171130] p-6">
                <h3 className="font-display text-lg font-bold text-white mb-4">Live Sales Tracker</h3>
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div className="rounded-xl bg-white/5 p-4">
                    <p className="text-xs text-slate-400">Requests</p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{data?.purchaseRequests.length ?? 0}</p>
                  </div>
                  <div className="rounded-xl bg-white/5 p-4">
                    <p className="text-xs text-slate-400">Orders</p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{data?.subOrders.length ?? 0}</p>
                  </div>
                  <div className="rounded-xl bg-white/5 p-4">
                    <p className="text-xs text-slate-400">Sales Total</p>
                    <p className="mt-1 font-mono text-xl font-bold text-amber-300 tabular-nums">
                      {sym} {(data?.earningsSummary.totalSales ?? 0).toFixed(2)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#171130] p-6">
              <h2 className="font-display text-lg font-bold text-white">Send Purchase Request</h2>
              <p className="mt-1 text-xs text-violet-200/75 leading-relaxed">
                The {sym} {encounterFee.toFixed(2)} encounter fee applies only after the customer completes payment.
              </p>
              <form onSubmit={sendPurchaseRequest} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-300">Customer Market ID</label>
                  <input
                    type="text"
                    required
                    value={prCustomerId}
                    onChange={(e) => setPrCustomerId(e.target.value)}
                    placeholder="CN-001-01-XX"
                    className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">Product</label>
                  <select
                    value={prProductId}
                    onChange={(e) => {
                      setPrProductId(e.target.value);
                      const p = data?.products.find((x) => x.id === e.target.value);
                      if (p) setPrPrice(p.price);
                    }}
                    className="w-full rounded-lg border border-white/15 bg-[#100b24] px-3 py-2 text-sm text-white"
                  >
                    {(data?.products ?? []).map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({sym} {p.price} / {p.unit})</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-slate-300">Quantity</label>
                    <input
                      type="number"
                      min={1}
                      value={prQty}
                      onChange={(e) => setPrQty(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-300">Agreed Price ({sym})</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={prPrice}
                      onChange={(e) => setPrPrice(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={isRestricted}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                >
                  {isRestricted ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                  {isRestricted ? 'Settle Subscription to Send Requests' : 'Submit for Customer Approval'}
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === 'PRODUCTS' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form onSubmit={createProduct} className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#171130] p-6 space-y-4 h-fit">
              <div>
                <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Plus className="h-4 w-4" /> Add Product
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Platform encounter fee (set by Head Admin): <strong className="text-violet-200 tabular-nums">{sym} {encounterFee.toFixed(2)}</strong> per paid customer order.
                </p>
              </div>

              <input
                required
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                placeholder="Product name"
                className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white"
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Your Product Price ({sym})</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={newProdPrice}
                    onChange={(e) => setNewProdPrice(e.target.value)}
                    placeholder="50.00"
                    className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm font-mono text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Unit</label>
                  <select value={newProdUnit} onChange={(e) => setNewProdUnit(e.target.value)} className="w-full rounded-lg border border-white/15 bg-[#100b24] px-3 py-2 text-sm text-white">
                    <option value="basket">Basket</option>
                    <option value="kg">Kilogram (kg)</option>
                    <option value="bag">Bag</option>
                    <option value="crate">Crate</option>
                    <option value="bundle">Bundle</option>
                    <option value="piece">Piece</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-violet-500/30 bg-violet-950/35 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={passEncounterFee}
                  onChange={(e) => setPassEncounterFee(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-violet-500"
                />
                <span className="text-xs leading-relaxed text-violet-100">
                  <strong>Add {sym} {encounterFee.toFixed(2)} encounter fee to customer price</strong>
                  <br />
                  <span className="text-violet-200/75">
                    Keeps your product price unaffected — customers see your price plus {sym} {encounterFee.toFixed(2)}.
                  </span>
                </span>
              </label>

              {parsedBase > 0 && (
                <div className="rounded-xl bg-black/35 p-4 text-xs space-y-1.5 tabular-nums">
                  <div className="flex justify-between text-slate-300">
                    <span>Customer pays</span>
                    <span className="font-mono font-semibold text-white">{sym} {previewCustomerPrice.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Encounter fee (after payment succeeds)</span>
                    <span className="font-mono">- {sym} {encounterFee.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2 font-semibold text-emerald-300">
                    <span>You keep per paid order</span>
                    <span className="font-mono">{sym} {previewTraderNet.toFixed(2)}</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Weight (kg)</label>
                  <input type="number" step="0.1" value={newProdWeight} onChange={(e) => setNewProdWeight(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white tabular-nums" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Stock Quantity</label>
                  <input type="number" value={newProdStock} onChange={(e) => setNewProdStock(e.target.value)} className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white tabular-nums" />
                </div>
              </div>

              <button type="submit" className="w-full rounded-lg bg-violet-600 py-2.5 text-sm font-semibold text-white hover:bg-violet-500">
                Publish Product
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              {(data?.products ?? []).length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#171130] p-10 text-center text-sm text-slate-400">
                  No products published yet. Use the calculator on the left to list your first item.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(data?.products ?? []).map((p) => (
                    <div key={p.id} className="rounded-xl border border-white/10 bg-[#171130] p-4 flex gap-3 items-start justify-between">
                      <div className="flex gap-3 min-w-0">
                        <img src={p.images?.[0] || '/images/product_tomatoes.jpg'} alt={p.name} referrerPolicy="no-referrer" className="h-16 w-20 rounded-lg object-cover shrink-0" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white text-sm">{p.name}</p>
                          <p className="font-mono text-xs text-amber-300 tabular-nums">{sym} {Number(p.price).toFixed(2)} / {p.unit} · {p.weightKg} kg</p>
                          <p className="mt-1 text-xs text-slate-400 tabular-nums">Stock: {p.stockQty} · Reserved: {p.reservedQty}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => void deleteProduct(p.id)}
                        title="Remove product"
                        className="text-slate-400 hover:text-rose-400 p-1 shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'ORDERS' && (
          <div className="space-y-4">
            {(data?.subOrders ?? []).length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-10 text-center text-sm text-slate-400">
                No trader sub-orders yet.
              </div>
            ) : (
              (data?.subOrders ?? []).map((s) => (
                <div key={s.id} className="rounded-2xl border border-white/10 bg-[#171130] p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs text-violet-300">{s.subOrderRef} · Customer {s.customerMarketId}</p>
                    <p className="mt-1 text-sm font-bold text-white">
                      Status: {s.status.replace(/_/g, ' ')} · Earnings: {s.earningsStatus.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-1 text-xs text-slate-300">
                      Assigned Collection Centre:{' '}
                      <strong>{s.snapshotCollectionName ? `${s.snapshotCollectionName} (${s.snapshotCollectionCode})` : 'Pending Admin Assignment'}</strong>
                    </p>
                    <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                      Gross {sym} {s.grossAmount} · Charged encounter fee {sym} {s.platformOrderFee} · Net {sym} {s.netTraderEarnings}
                    </p>
                  </div>
                  {s.status === 'AWAITING_PAYMENT' || s.status === 'AWAITING_TRADER_DELIVERY' ? (
                    <button
                      onClick={() => void dispatchSubOrder(s.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      Send to Collection Centre
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'EARNINGS' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Total Sales</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{sym} {(data?.earningsSummary.totalSales ?? 0).toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Pending Verification</p>
                <p className="mt-1 font-mono text-2xl font-bold text-amber-300 tabular-nums">{sym} {(data?.earningsSummary.pendingVerification ?? 0).toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Verified Earnings</p>
                <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">{sym} {(data?.earningsSummary.verifiedEarnings ?? 0).toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Charged Encounter Fees ({sym}{encounterFee.toFixed(2)}/paid order)</p>
                <p className="mt-1 font-mono text-2xl font-bold text-slate-200 tabular-nums">{sym} {(data?.earningsSummary.platformFees ?? 0).toFixed(2)}</p>
              </div>
            </div>

            {data?.proration && (
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">Monthly Shop Subscription</h3>
                  <p className="mt-1 text-sm text-slate-300">
                    Monthly fee: <strong>{sym} {monthlyFee.toFixed(2)}</strong> · {data.settings.traderTrialDays ?? 7}-day free trial on approval · Reminder from the <strong>{data.settings.billingDayOfMonth ?? 29}th</strong> · <strong>{data.settings.gracePeriodDays ?? 3}-day</strong> grace period.
                  </p>
                </div>
                <button
                  onClick={() => setTab('SUBSCRIPTION')}
                  className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  Open Subscription Billing
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'SUBSCRIPTION' && (
          <div className="space-y-6">
            {/* Plan Summary Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Plan Status</p>
                <p className={`mt-1 text-lg font-bold ${isRestricted ? 'text-rose-400' : subState?.inGracePeriod ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {(subState?.phase || data?.profile.subscriptionStatus || 'PENDING').replace(/_/g, ' ')}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Monthly Fee</p>
                <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{sym} {monthlyFee.toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Due / Trial Ends</p>
                <p className="mt-1 text-sm font-semibold text-slate-100">
                  {subState?.dueAt ? new Date(subState.dueAt).toLocaleDateString() : 'Starts on approval'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#171130] p-5">
                <p className="text-xs text-slate-400">Reminder &amp; Grace Rule</p>
                <p className="mt-1 text-xs text-violet-200 leading-snug">
                  Reminder from the {subState?.billingReminderDay ?? 29}th · {subState?.gracePeriodDays ?? 3}-day grace period before messaging pauses
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Method 1: Paystack Mobile Money / Card */}
              <div className="lg:col-span-6 rounded-2xl border border-violet-500/30 bg-[#171130] p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                      <CreditCard className="h-5 w-5 text-violet-400" />
                      Option 1: Pay via Paystack (Auto-Unlock)
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      Instant confirmation via Ghana Mobile Money or Card. Lifts any account block immediately once verified.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPayChannel('mobile_money')}
                    className={`rounded-xl border px-4 py-3 text-left text-xs font-semibold transition-colors ${
                      payChannel === 'mobile_money'
                        ? 'border-violet-400 bg-violet-600/25 text-white'
                        : 'border-white/10 bg-black/20 text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    Mobile Money
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-400">MTN, Telecel, AirtelTigo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayChannel('card')}
                    className={`rounded-xl border px-4 py-3 text-left text-xs font-semibold transition-colors ${
                      payChannel === 'card'
                        ? 'border-violet-400 bg-violet-600/25 text-white'
                        : 'border-white/10 bg-black/20 text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    Debit / Credit Card
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-400">Visa, Mastercard</span>
                  </button>
                </div>

                <button
                  disabled={subBusy}
                  onClick={() => void paySubscriptionPaystack()}
                  className="w-full rounded-xl bg-violet-600 py-3 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
                >
                  {subBusy ? 'Starting Paystack Checkout...' : `Pay ${sym} ${monthlyFee.toFixed(2)} Monthly Subscription`}
                </button>

                {fallbackPayUrl && fallbackPayRef && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/35 p-3 text-xs space-y-2">
                    <p className="text-emerald-200">Checkout link generated for <strong>{fallbackPayRef}</strong>.</p>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={fallbackPayUrl}
                        rel="noopener noreferrer"
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                      >
                        Open Paystack Checkout
                      </a>
                      <button
                        onClick={() => void verifySubscriptionRef(fallbackPayRef)}
                        className="rounded-lg border border-emerald-400/50 px-3 py-1.5 font-semibold text-emerald-100"
                      >
                        Verify Payment
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Method 2: Physical Cash at Collection Point */}
              <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#171130] p-6 space-y-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                    <MapPin className="h-5 w-5 text-emerald-400" />
                    Option 2: Pay Cash at a Collection Point
                  </h2>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                    Visit any Dwadie Collection Centre with your Trader Market ID{' '}
                    <strong className="font-mono text-violet-300">{data?.profile.marketId}</strong> and pay{' '}
                    <strong className="font-mono text-white">{sym} {monthlyFee.toFixed(2)}</strong>. The Collection Manager confirms receipt, then the Head Admin approves it to lift your block automatically.
                  </p>
                </div>

                <div className="space-y-2">
                  {(data?.collectionCentres ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400">No active collection centres listed yet.</p>
                  ) : (
                    (data?.collectionCentres ?? []).map((cc) => (
                      <div key={cc.id} className="rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{cc.name}</span>
                          <span className="font-mono text-violet-300">{cc.collectionCode}</span>
                        </div>
                        <p className="mt-0.5 text-slate-400">{cc.streetAddress} · {cc.operatingHours}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Subscription Payment History */}
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#171130] p-6">
              <h3 className="font-display text-base font-bold text-white mb-3">
                Subscription Payment History ({data?.subscriptionPayments?.length ?? 0})
              </h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Reference</th>
                    <th className="py-2 pr-4">Method</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4 text-right">Amount</th>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {(data?.subscriptionPayments ?? []).map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-4 font-mono text-white">{p.paymentRef}</td>
                      <td className="py-2.5 pr-4 text-slate-300">{p.provider.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            p.status === 'CONFIRMED'
                              ? 'bg-emerald-950 text-emerald-300'
                              : p.status === 'AWAITING_HEAD_ADMIN_APPROVAL'
                                ? 'bg-amber-950 text-amber-300'
                                : p.status === 'REJECTED'
                                  ? 'bg-red-950 text-red-300'
                                  : 'bg-white/10 text-slate-200'
                          }`}
                        >
                          {p.status === 'CONFIRMED' && <CheckCircle2 className="h-3 w-3" />}
                          {p.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono font-bold text-white tabular-nums">{sym} {Number(p.amount).toFixed(2)}</td>
                      <td className="py-2.5 pr-4 text-slate-400">{new Date(p.createdAt).toLocaleString()}</td>
                      <td className="py-2.5 text-right">
                        {p.status === 'PENDING' && p.provider.includes('PAYSTACK') ? (
                          <button
                            disabled={verifyingRef === p.paymentRef}
                            onClick={() => void verifySubscriptionRef(p.paymentRef)}
                            className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                          >
                            <RefreshCw className="h-3 w-3" />
                            {verifyingRef === p.paymentRef ? 'Checking...' : 'Verify'}
                          </button>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {(data?.subscriptionPayments?.length ?? 0) === 0 && (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-400">No subscription payments made yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
