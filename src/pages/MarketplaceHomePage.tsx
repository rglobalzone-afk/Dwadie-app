import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  Fish,
  Home,
  MapPin,
  Package,
  Radio,
  Search,
  Shirt,
  Smartphone,
  Sparkles,
  Sprout,
  Star,
  Store,
} from 'lucide-react';
import { DwadieTrustFooter } from '../components/DwadieGhanaBrand.tsx';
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
  const cls = 'h-4 w-4 text-[#07193f]';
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
      className={`flex shrink-0 items-center justify-center rounded-full bg-[#07193f] font-display font-bold text-[#f5c418] ${
        size === 'sm' ? 'h-10 w-10 text-xs' : 'h-14 w-14 text-base'
      }`}
    >
      {initials}
    </div>
  );
}

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function MarketplaceHomePage() {
  const { user } = useAuth();
  const [data, setData] = useState<HomePayload | null>(null);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    fetch('/api/marketplace/home')
      .then(async (r) => {
        const payload = await r.json().catch(() => null);
        if (!r.ok || !payload || !Array.isArray(payload.products)) {
          throw new Error('Could not load marketplace listings right now.');
        }
        return payload as HomePayload;
      })
      .then((payload) => {
        if (active) {
          setData({
            ...payload,
            categories: Array.isArray(payload.categories) ? payload.categories : [],
            traders: Array.isArray(payload.traders) ? payload.traders : [],
            products: Array.isArray(payload.products) ? payload.products : [],
            liveSessions: Array.isArray(payload.liveSessions) ? payload.liveSessions : [],
            sponsorAds: Array.isArray(payload.sponsorAds) ? payload.sponsorAds : [],
            recentActivity: Array.isArray(payload.recentActivity) ? payload.recentActivity : [],
          });
        }
      })
      .catch(() => {
        if (active) setLoadError('Could not load marketplace listings right now. Please try again.');
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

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

  const handleContinueCustomer = () => {
    if (user?.role === 'CUSTOMER') navigate('/account');
    else navigate('/login?mode=register-customer');
  };

  const handleContinueTrader = () => {
    if (user?.role === 'TRADER') navigate('/trader');
    else navigate('/login?mode=register-trader');
  };

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#07193f]">
      {/* ================================================================= */}
      {/* FULL-PAGE EXACT DWADIE GHANA WELCOME SCREEN (No blur, clean sky)  */}
      {/* ================================================================= */}
      <section className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-[linear-gradient(180deg,#0877e1_0%,#5bb2f6_32%,#cce7fe_55%,#0a2c6b_62%,#06183f_84%,#030e27_100%)]">
        <div className="relative w-full max-w-full sm:w-auto sm:h-[100dvh] aspect-[2/3]">
          <img
            src="/images/dwadie_exact_clean.jpg"
            alt="DWADIE Ghana — Ghana's Trusted Marketplace welcoming Customers and Traders"
            referrerPolicy="no-referrer"
            className="block h-full w-full object-fill select-none"
          />

          {/* Interactive hit targets locked 1:1 over the 4 feature icons */}
          <button
            type="button"
            onClick={() => scrollToId('products')}
            aria-label="Shop Smart"
            className="absolute left-[4%] top-[61%] h-[10%] w-[23%] rounded-xl cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#f5c418] focus:outline-none transition-colors"
          />
          <button
            type="button"
            onClick={handleContinueTrader}
            aria-label="Sell Easily"
            className="absolute left-[27%] top-[61%] h-[10%] w-[23%] rounded-xl cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#f5c418] focus:outline-none transition-colors"
          />
          <button
            type="button"
            onClick={() => scrollToId('activity')}
            aria-label="Chat and Video Call"
            className="absolute left-[50%] top-[61%] h-[10%] w-[23%] rounded-xl cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#f5c418] focus:outline-none transition-colors"
          />
          <button
            type="button"
            onClick={() => scrollToId('activity')}
            aria-label="Fast Delivery"
            className="absolute left-[73%] top-[61%] h-[10%] w-[23%] rounded-xl cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#f5c418] focus:outline-none transition-colors"
          />

          {/* Real clickable button overlays aligned precisely to the image buttons */}
          <button
            type="button"
            onClick={handleContinueCustomer}
            aria-label="Continue as Customer"
            className="absolute left-[14%] top-[72.7%] h-[6.4%] w-[72%] rounded-full cursor-pointer hover:ring-2 hover:ring-white/85 focus-visible:ring-2 focus-visible:ring-white focus:outline-none transition-all"
          />
          <button
            type="button"
            onClick={handleContinueTrader}
            aria-label="Continue as Trader"
            className="absolute left-[14%] top-[79.8%] h-[6.4%] w-[72%] rounded-full cursor-pointer hover:ring-2 hover:ring-[#f5c418] focus-visible:ring-2 focus-visible:ring-[#f5c418] focus:outline-none transition-all"
          />
          <button
            type="button"
            onClick={() => navigate('/login?mode=register-customer')}
            aria-label="Create Account"
            className="absolute left-[20%] top-[89.2%] h-[5.2%] w-[29%] rounded-lg cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sky-300 focus:outline-none transition-colors"
          />
          <button
            type="button"
            onClick={() => navigate('/login?mode=login')}
            aria-label="Login"
            className="absolute left-[54%] top-[89.2%] h-[5.2%] w-[24%] rounded-lg cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sky-300 focus:outline-none transition-colors"
          />
        </div>

        {/* Quiet scroll-down cue to reach Sponsor Ads, Live Market, Products & Traders */}
        <button
          type="button"
          onClick={() => scrollToId('sponsors')}
          className="absolute bottom-3 right-3 sm:bottom-5 sm:right-6 mb-safe z-20 inline-flex items-center gap-1.5 rounded-full bg-[#07193f]/85 border border-white/25 px-3.5 py-2 text-xs font-bold text-white hover:bg-[#07193f] transition-colors"
        >
          {user ? 'Explore Marketplace' : 'Browse Market'}
          <ArrowRight className="h-3.5 w-3.5 rotate-90 text-[#f5c418]" />
        </button>
      </section>

      {/* ================================================================= */}
      {/* BELOW THE FOLD: REAL MARKETPLACE, SPONSORS, PRODUCTS & TRADERS    */}
      {/* ================================================================= */}
      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 space-y-12">
        {/* Live Sponsor Ad Spotlight (Real Head-Admin Managed Campaigns Only) */}
        <section id="sponsors" className="scroll-mt-20">
          {(data?.sponsorAds ?? []).length > 0 ? (
            <div className="space-y-4">
              {(data?.sponsorAds ?? []).slice(0, 2).map((ad) => {
                const safeTarget = isSafeLink(ad.targetUrl);
                const safeImage = isSafeLink(ad.imageUrl);
                return (
                  <div
                    key={ad.id}
                    className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#07193f] via-[#0e2d6e] to-[#07193f] text-white shadow-sm"
                  >
                    {safeImage && (
                      <img
                        src={safeImage}
                        alt={ad.sponsorName}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 h-full w-full object-cover opacity-30"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-[#07193f]/95 via-[#07193f]/75 to-transparent" />
                    <div className="relative z-10 flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                      <div className="max-w-2xl">
                        <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wide text-[#f5c418]">
                          <span>{ad.badgeLabel || 'Live Sponsor'}</span>
                          <span className="opacity-60">·</span>
                          <span>{ad.sponsorName}</span>
                        </div>
                        <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                          {ad.title}
                        </h2>
                        {ad.subtitle && (
                          <p className="mt-1.5 text-sm leading-relaxed text-blue-100/90">
                            {ad.subtitle}
                          </p>
                        )}
                      </div>
                      {safeTarget && (
                        safeTarget.startsWith('/') ? (
                          <button
                            onClick={() => navigate(safeTarget)}
                            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#f5c418] px-5 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 transition-colors"
                          >
                            {ad.ctaLabel || 'Explore Sponsor'}
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        ) : (
                          <a
                            href={safeTarget}
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#f5c418] px-5 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 transition-colors"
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
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-[#07193f]/25 bg-white px-6 py-5 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef3fb] text-[#07193f]">
                  <Radio className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#07193f]">Live Sponsor Placement Open</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    No active sponsor campaign is running yet. The Head Admin can publish a live sponsor banner from the admin portal.
                  </p>
                </div>
              </div>
              <button
                onClick={() => navigate('/admin/login')}
                className="rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] whitespace-nowrap"
              >
                Manage Sponsor Slot
              </button>
            </div>
          )}
        </section>

        {/* Live Market Activity (Real DB Counts & Events Only) */}
        <section id="activity" className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#07193f]">Live Market Activity</h2>
              <p className="text-xs text-slate-500">
                Browse freely. One-time customer activation ({sym} {Number(activationFee).toFixed(2)}) unlocks live chat and direct ordering.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-xs">
              <div>
                <span className="font-mono text-base font-extrabold text-rose-600 tabular-nums">
                  {data?.liveSessions?.length ?? 0}
                </span>
                <span className="ml-1.5 text-slate-500">live rooms</span>
              </div>
              <div>
                <span className="font-mono text-base font-extrabold text-[#07193f] tabular-nums">
                  {data?.onlineCustomersCount ?? 0}
                </span>
                <span className="ml-1.5 text-slate-500">customers online</span>
              </div>
              <div>
                <span className="font-mono text-base font-extrabold text-emerald-700 tabular-nums">
                  {data?.recentActivity?.length ?? 0}
                </span>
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
                  className="flex w-full flex-wrap items-center justify-between gap-3 py-2.5 text-left text-xs hover:bg-[#eef3fb]/60 transition-colors rounded-lg px-2"
                >
                  <div>
                    <span className="font-mono font-bold text-[#07193f]">{act.customerMarketId}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="text-slate-800">{act.productSummary}</span>
                    <span className="mx-1.5 text-slate-300">at</span>
                    <span className="font-semibold text-[#07193f]">{act.traderBusinessName}</span>
                  </div>
                  <span className="text-emerald-700 font-semibold">{act.status.replace(/_/g, ' ')}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Browse & Available Products */}
        <section id="products" className="scroll-mt-20 space-y-6">
          <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#07193f]">Available Products</h2>
              <p className="mt-1 text-sm text-slate-500">Real inventory listed by approved shops across Ghana</p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products or shops..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 py-2 text-sm text-[#07193f] placeholder:text-slate-400 focus:border-[#07193f] focus:outline-none"
              />
            </div>
          </div>

          {/* Interactive Category Filter Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSelectedCategory('ALL')}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                selectedCategory === 'ALL'
                  ? 'border-[#07193f] bg-[#07193f] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Package className={`h-3.5 w-3.5 ${selectedCategory === 'ALL' ? 'text-[#f5c418]' : 'text-[#07193f]'}`} />
              All Items
            </button>
            {(data?.categories ?? []).map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                  selectedCategory === cat.id
                    ? 'border-[#07193f] bg-[#07193f] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <CategoryIcon iconKey={cat.iconKey} />
                {cat.name}
              </button>
            ))}
          </div>

          {!data && loadError ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center shadow-xs">
              <AlertCircle className="h-7 w-7 text-amber-600" />
              <p className="mt-3 text-sm font-semibold text-[#07193f]">{loadError}</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="mt-4 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] transition-colors"
              >
                Retry
              </button>
            </div>
          ) : !data ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-80 rounded-2xl bg-slate-200/70" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-xs">
              <Store className="h-8 w-8 text-[#07193f]/70" />
              <h3 className="mt-4 font-display text-lg font-extrabold text-[#07193f]">No products listed yet</h3>
              <p className="mt-1.5 max-w-md text-sm text-slate-500">
                Approved traders publish live inventory here once verified by the Head Admin. Own a shop? Submit your trader application today.
              </p>
              <button
                onClick={handleContinueTrader}
                className="mt-6 rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#102a63] transition-colors"
              >
                Register as a Trader
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  onClick={() => navigate(`/trader/${p.traderId}`)}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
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
                      <div className="flex h-full w-full items-center justify-center bg-[#eef3fb]">
                        <Package className="h-10 w-10 text-[#07193f]/25" />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <p className="text-xs text-slate-500">
                        {p.traderName} · {p.weightKg} kg
                      </p>
                      <h3 className="mt-1.5 text-base font-bold text-[#07193f] line-clamp-1">{p.name}</h3>
                      {p.traderRestricted && (
                        <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          Seller Limited Availability
                        </p>
                      )}
                    </div>
                    <div className="mt-4 flex items-baseline justify-between border-t border-slate-100 pt-3">
                      <span className="font-mono text-base font-extrabold text-[#07193f] tabular-nums">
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
        <section id="traders" className="scroll-mt-20">
          <div className="flex items-end justify-between border-b border-slate-200/80 pb-4">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#07193f]">Verified Traders</h2>
              <p className="mt-1 text-sm text-slate-500">Every shop is approved before listing or hosting live market rooms</p>
            </div>
            <button onClick={handleContinueTrader} className="text-xs font-bold text-[#07193f] hover:underline whitespace-nowrap">
              Apply to sell
            </button>
          </div>

          {filteredTraders.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center text-sm text-slate-500 shadow-xs">
              No verified traders have opened their storefront yet. Once the Head Admin approves a trader application, their real shop will appear here.
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
              {filteredTraders.map((t) => (
                <button
                  key={t.id}
                  onClick={() => navigate(`/trader/${t.id}`)}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 text-left hover:border-[#07193f]/30 transition-colors shadow-xs"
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
                      <h3 className="mt-0.5 truncate text-base font-bold text-[#07193f]">{t.businessName}</h3>
                      {t.subscriptionState?.isRestricted && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          {t.subscriptionState.customerFacingLabel || 'Subscription renewal pending'}
                        </p>
                      )}
                      <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Star className="h-3.5 w-3.5 fill-[#f5c418] text-[#f5c418]" />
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

        {/* Quiet Separated Portal Links */}
        <section className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/80 pt-6 text-xs text-slate-500">
          <p className="font-semibold text-[#07193f]">Access Portals</p>
          <div className="flex flex-wrap items-center gap-6">
            <button onClick={() => navigate('/login')} className="hover:text-[#07193f] transition-colors whitespace-nowrap">
              Customer &amp; Trader Portal
            </button>
            <button onClick={() => navigate('/ops/login')} className="hover:text-[#07193f] transition-colors whitespace-nowrap">
              Collection &amp; Delivery Ops
            </button>
            <button onClick={() => navigate('/admin/login')} className="hover:text-[#07193f] transition-colors whitespace-nowrap">
              Head Admin
            </button>
          </div>
        </section>
      </main>

      <DwadieTrustFooter />
    </div>
  );
}
