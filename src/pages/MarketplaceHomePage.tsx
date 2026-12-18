import { useEffect, useState } from 'react';
import {
  Search,
  Video,
  Sprout,
  Shirt,
  Home,
  Smartphone,
  Sparkles,
  Fish,
  Package,
  Star,
  ArrowRight,
  MapPin,
  Store,
  ShieldCheck,
  Radio,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import { CustomerHeader, MarketplaceFooter } from '../components/CustomerHeader.tsx';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { CategoryRecord, LiveSessionRecord, PlatformSettings, ProductRecord, SponsorAdRecord, TraderRecord } from '../types.ts';

function isSafeLink(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

interface HomePayload {
  settings: PlatformSettings;
  categories: CategoryRecord[];
  traders: TraderRecord[];
  products: ProductRecord[];
  liveSessions: LiveSessionRecord[];
  sponsorAds?: SponsorAdRecord[];
  onlineCustomersCount?: number;
  recentActivity?: Array<{
    id: string;
    customerMarketId: string;
    traderId: string;
    traderBusinessName: string;
    productSummary: string;
    status: string;
    createdAt: string;
  }>;
}

function CategoryIcon({ iconKey }: { iconKey: string }) {
  const cls = 'h-4 w-4 text-violet-800';
  switch (iconKey) {
    case 'sprout': return <Sprout className={cls} />;
    case 'shirt': return <Shirt className={cls} />;
    case 'home': return <Home className={cls} />;
    case 'smartphone': return <Smartphone className={cls} />;
    case 'sparkles': return <Sparkles className={cls} />;
    case 'fish': return <Fish className={cls} />;
    default: return <Package className={cls} />;
  }
}

function TraderMonogram({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'S';
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-900 to-indigo-700 font-display font-bold text-white ${
        size === 'sm' ? 'h-10 w-10 text-xs' : 'h-14 w-14 text-base'
      }`}
    >
      {initials}
    </div>
  );
}

export function MarketplaceHomePage() {
  const { user } = useAuth();
  const [data, setData] = useState<HomePayload | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  useEffect(() => {
    fetch('/api/marketplace/home')
      .then((r) => r.json())
      .then((payload: HomePayload) => setData(payload))
      .catch(() => {});
  }, []);

  const primaryLive = data?.liveSessions?.[0] ?? null;
  const filteredProducts = (data?.products ?? []).filter((p) => {
    const matchesCat = selectedCategory === 'ALL' || p.categoryId === selectedCategory;
    const q = search.trim().toLowerCase();
    const matchesQ = !q || p.name.toLowerCase().includes(q) || (p.traderName ?? '').toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  const filteredTraders = (data?.traders ?? []).filter((t) => {
    const q = search.trim().toLowerCase();
    return !q || t.businessName.toLowerCase().includes(q) || (t.areaName ?? '').toLowerCase().includes(q);
  });

  const sym = data?.settings?.currencySymbol || 'GH₵';
  const activationFee = data?.settings?.customerActivationFee || '5.00';

  return (
    <div className="min-h-screen bg-[#f6f5fa] text-slate-900">
      <CustomerHeader />

      <main className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        {/* Hero Split */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-8 relative flex flex-col justify-between overflow-hidden rounded-3xl bg-[#1a0b38] text-white min-h-[360px]">
            <img
              src="/images/hero_live_market.jpg"
              alt="Live marketplace experience"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-45"
            />
            <div className="absolute inset-0 bg-gradient-to-tr from-[#13072b]/95 via-[#1f0c47]/80 to-[#2e1065]/30" />

            <div className="relative z-10 flex h-full flex-col justify-between p-8 sm:p-11">
              <div>
                <p className="text-xs font-medium tracking-wide text-violet-200/90">
                  Verified live commerce · Ghana-first delivery network
                </p>
                <h1 className="mt-3 max-w-xl font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl [text-wrap:balance]">
                  Shop live from verified shops, delivered with certainty.
                </h1>
                <p className="mt-4 max-w-lg text-sm leading-relaxed text-violet-100/85 sm:text-base">
                  Inspect goods in real time, bargain directly with approved traders, and collect securely using your 4-digit Pickup PIN.
                </p>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  onClick={() => {
                    if (primaryLive) navigate(`/live/${primaryLive.id}`);
                    else navigate(user ? '/account' : '/login');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-violet-950 hover:bg-violet-50 transition-colors whitespace-nowrap"
                >
                  <Video className="h-4 w-4 text-rose-600" />
                  {primaryLive ? 'Join Live Market' : user ? 'View Your Market ID' : 'Create Free Account'}
                </button>
                <button
                  onClick={() => navigate('/login')}
                  className="rounded-lg border border-white/25 bg-white/10 px-5 py-3 text-sm font-medium text-white backdrop-blur-sm hover:bg-white/20 transition-colors whitespace-nowrap"
                >
                  Apply to Sell
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col justify-between rounded-3xl border border-slate-200/90 bg-white p-6 sm:p-7">
            <div>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-slate-900">Browse catalog</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {data?.liveSessions.length ?? 0} live
                </span>
              </div>

              <div className="relative mt-4">
                <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search products, shops, or areas..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-700 focus:bg-white focus:outline-none transition-colors"
                />
              </div>

              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => setSelectedCategory('ALL')}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    selectedCategory === 'ALL'
                      ? 'border-violet-700 bg-violet-50 text-violet-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Package className="h-4 w-4 shrink-0 text-violet-800" />
                  <span className="truncate text-xs font-semibold">All Items</span>
                </button>
                {(data?.categories ?? []).slice(0, 5).map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selectedCategory === cat.id
                        ? 'border-violet-700 bg-violet-50 text-violet-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <CategoryIcon iconKey={cat.iconKey} />
                    <span className="truncate text-xs font-semibold">{cat.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 border-t border-slate-100 pt-5">
              {primaryLive ? (
                <button
                  onClick={() => navigate(`/live/${primaryLive.id}`)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-left hover:bg-violet-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {primaryLive.trader?.logoUrl ? (
                      <img
                        src={primaryLive.trader.logoUrl}
                        alt={primaryLive.trader.businessName}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <TraderMonogram name={primaryLive.trader?.businessName || 'Live Shop'} size="sm" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{primaryLive.title}</p>
                      <p className="text-xs text-slate-500">
                        {primaryLive.trader?.businessName} · {primaryLive.viewerCount} watching
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-violet-800" />
                </button>
              ) : (
                <div className="flex items-start gap-3 text-xs text-slate-600">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-violet-700 mt-0.5" />
                  <p className="leading-relaxed">
                    One-time customer activation ({sym} {activationFee}) unlocks live chat and direct conversations with every verified shop.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Key Value Strip */}
        <section className="mt-8 grid grid-cols-1 gap-6 border-y border-slate-200/80 py-6 sm:grid-cols-3 text-sm">
          <div>
            <p className="font-semibold text-slate-900">Permanent Market ID</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Every customer and trader keeps one verified identity across orders and relocations.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">One-Time Live Access</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Pay the {sym} {activationFee} activation fee once to join live shopping rooms and message traders directly.
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">Protected Collection &amp; PIN Pickup</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Orders pass weight inspection before dispatch and release only with your private 4-digit Pickup PIN.
            </p>
          </div>
        </section>

        {/* Live Sponsor Ad Spotlight (Real Head-Admin Managed Campaigns Only) */}
        <section className="mt-8">
          {(data?.sponsorAds ?? []).length > 0 ? (
            <div className="space-y-4">
              {(data?.sponsorAds ?? []).slice(0, 2).map((ad) => {
                const safeTarget = isSafeLink(ad.targetUrl);
                const safeImage = isSafeLink(ad.imageUrl);
                return (
                  <div
                    key={ad.id}
                    className="relative overflow-hidden rounded-3xl border border-violet-200/80 bg-gradient-to-r from-[#190a38] via-[#2c1260] to-[#4c1d95] text-white"
                  >
                    {safeImage && (
                      <img
                        src={safeImage}
                        alt={ad.sponsorName}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 h-full w-full object-cover opacity-30"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-[#14072d]/95 via-[#250f52]/80 to-transparent" />
                    <div className="relative z-10 flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                      <div className="max-w-2xl">
                        <div className="inline-flex items-center gap-2 rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-violet-100 backdrop-blur-sm">
                          {ad.isLive && <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />}
                          <span>{ad.badgeLabel || 'Live Sponsor'}</span>
                          <span className="opacity-60">·</span>
                          <span>{ad.sponsorName}</span>
                        </div>
                        <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                          {ad.title}
                        </h2>
                        {ad.subtitle && (
                          <p className="mt-1.5 text-sm leading-relaxed text-violet-100/90">
                            {ad.subtitle}
                          </p>
                        )}
                      </div>
                      {safeTarget && (
                        safeTarget.startsWith('/') ? (
                          <button
                            onClick={() => navigate(safeTarget)}
                            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-violet-950 hover:bg-violet-50 transition-colors"
                          >
                            {ad.ctaLabel || 'Explore Sponsor'}
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        ) : (
                          <a
                            href={safeTarget}
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-violet-950 hover:bg-violet-50 transition-colors"
                          >
                            {ad.ctaLabel || 'Explore Sponsor'}
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-violet-300 bg-white px-6 py-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-800">
                  <Radio className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Live Sponsor Placement Open</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    No active sponsor campaign is running yet. The Head Admin can publish a live sponsor banner from the admin portal.
                  </p>
                </div>
              </div>
              <button
                onClick={() => navigate('/admin/login')}
                className="rounded-lg border border-violet-200 bg-violet-50 px-4 py-2 text-xs font-semibold text-violet-900 hover:bg-violet-100 whitespace-nowrap"
              >
                Manage Sponsor Slot
              </button>
            </div>
          )}
        </section>

        {/* Live Market Pulse (Real DB Activity Only — Read-Only Preview for Unactivated Customers) */}
        <section className="mt-10 rounded-2xl border border-slate-200/80 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Live Market Activity</h2>
              <p className="text-xs text-slate-500">
                Browse products and preview live rooms freely. Activate once ({sym} {Number(activationFee).toFixed(2)}) to join and order.
              </p>
            </div>
            <div className="flex items-center gap-6 text-xs">
              <div>
                <span className="font-mono text-base font-bold text-rose-600 tabular-nums">{data?.liveSessions.length ?? 0}</span>
                <span className="ml-1.5 text-slate-500">live rooms</span>
              </div>
              <div>
                <span className="font-mono text-base font-bold text-violet-950 tabular-nums">{data?.onlineCustomersCount ?? 0}</span>
                <span className="ml-1.5 text-slate-500">customers online</span>
              </div>
              <div>
                <span className="font-mono text-base font-bold text-emerald-700 tabular-nums">{data?.recentActivity?.length ?? 0}</span>
                <span className="ml-1.5 text-slate-500">recent orders</span>
              </div>
            </div>
          </div>

          {(data?.recentActivity ?? []).length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              Live customer purchases and trader room activity appear here automatically as verified shoppers place orders.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {(data?.recentActivity ?? []).slice(0, 6).map((act) => (
                <button
                  key={act.id}
                  onClick={() => navigate(`/trader/${act.traderId}`)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 py-2.5 text-left text-xs hover:bg-slate-50/80 transition-colors"
                >
                  <div>
                    <span className="font-mono font-semibold text-violet-900">{act.customerMarketId}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="text-slate-800">{act.productSummary}</span>
                    <span className="mx-1.5 text-slate-300">at</span>
                    <span className="font-medium text-slate-900">{act.traderBusinessName}</span>
                  </div>
                  <span className="text-emerald-700 font-medium">{act.status.replace(/_/g, ' ')}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Featured Products */}
        <section className="mt-14">
          <div className="flex items-end justify-between border-b border-slate-200/80 pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">Available Products</h2>
              <p className="mt-1 text-sm text-slate-500">Real inventory listed by approved shops</p>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{filteredProducts.length} items</span>
          </div>

          {!data ? (
            <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-80 rounded-2xl bg-slate-200/60" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center">
              <Store className="h-8 w-8 text-violet-700/70" />
              <h3 className="mt-4 font-display text-lg font-bold text-slate-900">No products listed yet</h3>
              <p className="mt-1.5 max-w-md text-sm text-slate-500">
                Approved traders publish live inventory here once verified by the Head Admin. Own a shop? Submit your trader application today.
              </p>
              <button
                onClick={() => navigate('/login')}
                className="mt-6 rounded-lg bg-violet-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-800 transition-colors"
              >
                Register as a Trader
              </button>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-7 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => navigate(`/trader/${p.traderId}`)}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-sm"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                    {p.images?.[0] ? (
                      <img
                        src={p.images[0]}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-violet-50">
                        <Package className="h-10 w-10 text-violet-300" />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <p className="text-xs text-slate-500">
                        {p.traderName} · {p.weightKg} kg
                      </p>
                      <h3 className="mt-1.5 text-base font-semibold text-slate-900 line-clamp-1">{p.name}</h3>
                      {p.traderRestricted && (
                        <p className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          Seller Limited Availability
                        </p>
                      )}
                    </div>
                    <div className="mt-4 flex items-baseline justify-between border-t border-slate-100 pt-3">
                      <span className="font-mono text-base font-semibold text-violet-900 tabular-nums">
                        {sym} {Number(p.price).toFixed(2)}
                      </span>
                      <span className="text-xs text-slate-500">per {p.unit}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Verified Traders */}
        <section className="mt-16">
          <div className="flex items-end justify-between border-b border-slate-200/80 pb-4">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">Verified Traders</h2>
              <p className="mt-1 text-sm text-slate-500">Every shop is approved before listing or hosting live market rooms</p>
            </div>
            <button onClick={() => navigate('/login')} className="text-xs font-semibold text-violet-900 hover:underline whitespace-nowrap">
              Apply to sell
            </button>
          </div>

          {filteredTraders.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center text-sm text-slate-500">
              No verified traders have opened their storefront yet. Once the Head Admin approves a trader application, their real shop will appear here.
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
              {filteredTraders.map((t) => (
                <button
                  key={t.id}
                  onClick={() => navigate(`/trader/${t.id}`)}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 text-left hover:border-violet-300 transition-colors"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    {t.logoUrl ? (
                      <img
                        src={t.logoUrl}
                        alt={t.businessName}
                        referrerPolicy="no-referrer"
                        className="h-14 w-14 rounded-full object-cover shrink-0 border border-slate-100"
                      />
                    ) : (
                      <TraderMonogram name={t.businessName} />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        <span className="font-mono">{t.marketId}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className={t.subscriptionState?.isRestricted ? 'text-amber-700 font-semibold' : ''}>
                          {t.subscriptionState?.isRestricted
                            ? 'Limited Availability'
                            : t.isLive
                              ? 'Live now'
                              : t.isOnline
                                ? 'Online'
                                : 'Verified'}
                        </span>
                      </p>
                      <h3 className="mt-0.5 truncate text-base font-bold text-slate-900">{t.businessName}</h3>
                      {t.subscriptionState?.isRestricted && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          {t.subscriptionState.customerFacingLabel || 'Subscription renewal pending'}
                        </p>
                      )}
                      <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {Number(t.ratingAvg).toFixed(1)} ({t.completedSalesCount} sales)
                        </span>
                        {t.areaName && (
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3" />
                            {t.areaName}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      <MarketplaceFooter />
    </div>
  );
}
