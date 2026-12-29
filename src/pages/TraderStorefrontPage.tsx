import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  MapPin,
  MessageSquare,
  ShoppingBag,
  Star,
  Users,
  Video,
} from 'lucide-react';
import { CustomerHeader, MarketplaceFooter } from '../components/CustomerHeader.tsx';
import { ActivationGateModal } from '../components/ActivationGateModal.tsx';
import { VerifiedTag } from '../components/VerificationTag.tsx';
import { navigate } from '../lib/router.ts';
import { apiFetch } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { LiveSessionRecord, ProductRecord, TraderRecord } from '../types.ts';

interface StorefrontData {
  trader: TraderRecord;
  products: ProductRecord[];
  activeSessions: LiveSessionRecord[];
  reviews: Array<{ id: string; rating: number; comment: string; createdAt: string }>;
  recentPurchases: Array<{ id: string; customerMarketId: string; productSummary: string; status: string; createdAt: string }>;
  activeParticipants: Array<{ displayName: string; role: string; marketId: string | null; canSpeak: boolean; canVideo: boolean }>;
  recentPublicMessages: Array<{ id: string; senderName: string; senderRole: string; body: string; createdAt: string }>;
}

export function TraderStorefrontPage({ traderId }: { traderId: string }) {
  const { settings, user } = useAuth();
  const [data, setData] = useState<StorefrontData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState<'PRODUCTS' | 'LIVE' | 'ABOUT'>('PRODUCTS');
  const [following, setFollowing] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let retryTimer: number | undefined;

    setLoading(true);
    setLoadError(null);

    const loadTrader = async (attempt: number) => {
      try {
        const r = await fetch(`/api/traders/${traderId}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const payload = (await r.json().catch(() => null)) as (StorefrontData & { error?: string }) | null;
        if (!r.ok || !payload?.trader) {
          if (r.status === 404) {
            if (active) {
              setData(null);
              setLoadError('This trader shop could not be found.');
              setLoading(false);
            }
            return;
          }
          throw new Error(payload?.error || 'Could not load trader storefront right now.');
        }
        if (active) {
          setData(payload);
          setLoadError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (attempt < 1) {
          retryTimer = window.setTimeout(() => {
            if (active && !controller.signal.aborted) void loadTrader(attempt + 1);
          }, 600);
          return;
        }
        setLoadError(
          err instanceof Error && err.message && !/failed to fetch/i.test(err.message)
            ? err.message
            : 'Could not load trader storefront right now. Please try again.',
        );
        setLoading(false);
      }
    };

    void loadTrader(0);
    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [traderId, reloadKey]);

  const feeEnabled = Boolean(settings?.customerActivationFeeEnabled);
  const isPrivileged = Boolean(
    user &&
      (user.role === 'TRADER' ||
        user.role === 'MAIN_HEAD_ADMIN' ||
        user.customerProfile?.isActivated ||
        (user.role === 'CUSTOMER' && !feeEnabled)),
  );

  const handleFollow = async () => {
    if (!user || user.role !== 'CUSTOMER') {
      navigate('/login');
      return;
    }
    const res = await apiFetch(`/api/traders/${traderId}/follow`, { method: 'POST' });
    if (res.ok) {
      const json = (await res.json()) as { following: boolean };
      setFollowing(json.following);
    }
  };

  const handleJoinClick = () => {
    const live = data?.activeSessions?.[0];
    if (!live) return;
    if (isPrivileged) {
      navigate(`/live/${live.id}`);
    } else {
      // Unactivated customers & guests see the activation prompt first, with option to watch live preview
      setGateOpen(true);
    }
  };

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-[#f6f5fa]">
        <CustomerHeader />
        <div className="mx-auto max-w-5xl px-4 py-12 space-y-4">
          <div className="h-56 animate-pulse rounded-3xl bg-slate-200/80" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-52 animate-pulse rounded-2xl bg-slate-200/70" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#f6f5fa]">
        <CustomerHeader />
        <div className="mx-auto max-w-lg px-4 py-20 text-center">
          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs">
            <AlertCircle className="mx-auto h-8 w-8 text-amber-600" />
            <p className="mt-3 text-sm font-semibold text-slate-900">
              {loadError || 'Could not load trader storefront right now.'}
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63]"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => navigate('/?view=market')}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Back to Market
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { trader, products, activeSessions, recentPurchases = [], activeParticipants = [], recentPublicMessages = [] } = data;
  const primarySession = activeSessions[0] ?? null;
  const sym = settings?.currencySymbol || 'GH₵';
  const activationFee = settings?.customerActivationFee || '5.00';

  return (
    <div className="min-h-screen bg-[#f6f5fa] text-slate-900">
      <CustomerHeader />

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 space-y-6">
        <button
          onClick={() => navigate('/?view=market')}
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-violet-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Market
        </button>

        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white">
          <div className="relative h-48 sm:h-60 bg-[#1a0b38]">
            <img
              src={trader.bannerUrl || '/images/hero_live_market.jpg'}
              alt={trader.businessName}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover opacity-80"
            />
            {primarySession && (
              <div className="absolute top-4 right-4 inline-flex items-center gap-2 rounded-lg bg-rose-600/95 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                LIVE · {primarySession.viewerCount} watching
              </div>
            )}
          </div>

          <div className="px-6 pb-6 pt-4">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end -mt-12 relative z-10">
              <div className="flex items-end gap-4">
                {trader.logoUrl ? (
                  <img
                    src={trader.logoUrl}
                    alt={trader.businessName}
                    referrerPolicy="no-referrer"
                    className="h-24 w-24 rounded-full border-4 border-white object-cover shadow-sm"
                  />
                ) : (
                  <div className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-violet-900 to-indigo-700 font-display text-2xl font-bold text-white shadow-sm">
                    {trader.businessName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="pb-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-2xl font-extrabold text-slate-900">{trader.businessName}</h1>
                    {trader.verificationStatus === 'APPROVED' && (
                      <VerifiedTag label="Verified Trader" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    <span className="font-mono">{trader.marketId}</span>
                    <span className="mx-1.5">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {Number(trader.ratingAvg).toFixed(1)} ({trader.completedSalesCount} sales)
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleFollow}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    following
                      ? 'border border-violet-600 bg-violet-50 text-violet-800'
                      : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  {following ? 'Following' : 'Follow Store'}
                </button>
                {primarySession && (
                  <>
                    {!isPrivileged && (
                      <button
                        onClick={() => navigate(`/live/${primarySession.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-900 hover:bg-violet-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Watch Preview
                      </button>
                    )}
                    <button
                      onClick={handleJoinClick}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800"
                    >
                      <Video className="h-3.5 w-3.5 text-rose-400" />
                      Join {trader.businessName.split(' ')[0]} Market
                    </button>
                  </>
                )}
              </div>
            </div>

            {trader.subscriptionState?.isRestricted && (
              <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                <div>
                  <strong className="font-semibold">
                    {trader.subscriptionState.customerFacingLabel || 'Limited Availability'}
                  </strong>
                  <p className="mt-0.5 text-amber-900/85">
                    This trader is currently not fully available to reply or accept new live orders until their daily pay-as-you-go pass is active. You can still browse their storefront and products.
                  </p>
                </div>
              </div>
            )}

            {!isPrivileged && user?.role === 'CUSTOMER' && feeEnabled && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
                <span>
                  Browsing in preview mode. You can view products, online customers, and live activity. Activate once ({sym} {Number(activationFee).toFixed(2)}) to join and place orders.
                </span>
                <button
                  onClick={() => navigate('/account?activate=1')}
                  className="rounded-lg bg-[#07193f] px-3.5 py-1.5 font-bold text-white hover:bg-[#102a63] whitespace-nowrap"
                >
                  Activate Account
                </button>
              </div>
            )}

            <div className="mt-6 flex gap-6 border-b border-slate-200 text-sm font-medium">
              {(['PRODUCTS', 'LIVE', 'ABOUT'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`pb-3 transition-colors ${
                    tab === t
                      ? 'border-b-2 border-violet-900 text-violet-950 font-semibold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {t === 'PRODUCTS'
                    ? `Products (${products.length})`
                    : t === 'LIVE'
                      ? `Live Activity${primarySession ? ' · LIVE' : ''}`
                      : 'About'}
                </button>
              ))}
            </div>

            {tab === 'PRODUCTS' && (
              <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => (
                  <div key={p.id} className="overflow-hidden rounded-2xl border border-slate-200/90 flex flex-col">
                    <div className="aspect-[4/3] bg-slate-100">
                      <img
                        src={p.images?.[0] || '/images/product_tomatoes.jpg'}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="p-4 flex flex-1 flex-col justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">{p.name}</h3>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{p.description}</p>
                      </div>
                      <div>
                        <div className="mt-3 flex items-baseline justify-between">
                          <span className="font-mono text-sm font-bold text-violet-950 tabular-nums">
                            {sym} {Number(p.price).toFixed(2)}
                          </span>
                          <span className="text-xs text-slate-500 tabular-nums">
                            {p.stockQty - p.reservedQty} {p.unit} left
                          </span>
                        </div>
                        {primarySession && (
                          <button
                            onClick={handleJoinClick}
                            className="mt-3 w-full rounded-lg bg-violet-950 py-2 text-xs font-semibold text-white hover:bg-violet-800 transition-colors"
                          >
                            {isPrivileged
                              ? 'Bargain / Buy in Live Room'
                              : feeEnabled
                                ? `Join Market to Order (${sym} ${Number(activationFee).toFixed(2)} once)`
                                : 'Join Market to Order'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                {products.length === 0 && (
                  <p className="col-span-full py-10 text-center text-sm text-slate-500">
                    No available products listed by this trader yet.
                  </p>
                )}
              </div>
            )}

            {tab === 'LIVE' && (
              <div className="mt-6 space-y-5">
                {primarySession ? (
                  <div className="rounded-2xl bg-gradient-to-br from-[#160a2f] to-[#2e1065] p-6 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-rose-400">Active Live Shopping Room · {primarySession.viewerCount} watching</p>
                      <h3 className="mt-1 font-display text-xl font-bold">{primarySession.title}</h3>
                      <p className="mt-1 text-sm text-violet-200">{primarySession.announcement || 'Live showcase in progress.'}</p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      {!isPrivileged && (
                        <button
                          onClick={() => navigate(`/live/${primarySession.id}`)}
                          className="rounded-lg border border-white/25 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
                        >
                          Watch Preview
                        </button>
                      )}
                      <button
                        onClick={handleJoinClick}
                        className="rounded-lg bg-white px-5 py-2.5 text-xs font-semibold text-violet-950 hover:bg-violet-50 whitespace-nowrap"
                      >
                        Join {trader.businessName.split(' ')[0]} Market
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">This trader is not live right now. Follow the store to receive alerts when they go live.</p>
                )}

                {activeParticipants.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 p-5">
                    <h4 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-3">
                      <Users className="h-4 w-4 text-violet-700" />
                      Customers &amp; Host Currently Online ({activeParticipants.length})
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {activeParticipants.map((p, idx) => (
                        <span key={`${p.marketId || p.displayName}-${idx}`} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-800">
                          <strong>{p.displayName}</strong>{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            ({p.role === 'HOST' ? 'Host' : p.marketId || 'Customer'})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {recentPublicMessages.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 p-5">
                    <h4 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-3">
                      <MessageSquare className="h-4 w-4 text-violet-700" />
                      Live Conversation Preview (Public Messages Only)
                    </h4>
                    <div className="space-y-2">
                      {recentPublicMessages.map((m) => (
                        <div key={m.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
                          <span className="font-semibold text-violet-950">{m.senderName}</span>
                          {m.senderRole === 'TRADER' && <span className="ml-1 text-[11px] text-violet-700">(Host)</span>}
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-700">{m.body}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'ABOUT' && (
              <div className="mt-6 space-y-3 text-sm text-slate-600">
                <p>{trader.description || 'Verified marketplace trader.'}</p>
                <p className="inline-flex items-center gap-1.5 text-slate-700">
                  <MapPin className="h-4 w-4 text-violet-700" />
                  {trader.businessAddress} {trader.areaName ? `· ${trader.areaName}` : ''}
                </p>
                <p>Operating Hours: {trader.operatingHours}</p>
              </div>
            )}
          </div>
        </div>

        {/* Live Store Activity Feed (Real purchases only — non-PII Market IDs) */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-emerald-700" />
            Recent Customer Activity at {trader.businessName}
          </h2>
          {recentPurchases.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              Verified customer orders placed in this shop will appear here in real time as shoppers purchase.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {recentPurchases.map((rp) => (
                <div key={rp.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-violet-900">{rp.customerMarketId}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="text-slate-800">{rp.productSummary}</span>
                  </div>
                  <div className="flex items-center gap-3 text-slate-500">
                    <span className="font-medium text-emerald-700">{rp.status.replace(/_/g, ' ')}</span>
                    <span>{new Date(rp.createdAt).toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      <ActivationGateModal
        open={gateOpen}
        onClose={() => setGateOpen(false)}
        contextLabel={trader.businessName}
        activationFee={activationFee}
        previewButtonLabel="Watch Live Preview (Read-Only)"
        onPreviewInstead={() => {
          if (primarySession) navigate(`/live/${primarySession.id}`);
        }}
        onActivated={() => {
          if (primarySession) navigate(`/live/${primarySession.id}`);
        }}
      />

      <MarketplaceFooter />
    </div>
  );
}
