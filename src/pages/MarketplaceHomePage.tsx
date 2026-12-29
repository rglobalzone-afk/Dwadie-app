import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ExternalLink,
  Globe,
  Headphones,
  MapPin,
  Package,
  Radio,
  Search,
  SlidersHorizontal,
  Star,
  Store,
  Users,
  X,
} from 'lucide-react';
import { CustomerHeader } from '../components/CustomerHeader.tsx';
import { DwadieTrustFooter } from '../components/DwadieGhanaBrand.tsx';
import { LocationSelectorModal } from '../components/LocationSelectorModal.tsx';
import { ProductDetailModal } from '../components/ProductDetailModal.tsx';
import { VerifiedTag } from '../components/VerificationTag.tsx';
import { getCategoryIcon, getCategoryTileClass } from '../lib/categoryIcons.tsx';
import { resolveCategoryImageUrl } from '../lib/categoryImages.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type {
  CategoryRecord,
  LiveSessionRecord,
  PlatformSettings,
  ProductRecord,
  ShopLocation,
  SponsorAdRecord,
  TraderRecord,
} from '../types.ts';

const LOCATION_STORAGE_KEY = 'dwadie_shop_location';
const DEFAULT_LOCATION: ShopLocation = {
  regionId: null,
  regionName: null,
  cityId: null,
  cityName: null,
  scope: 'all',
};

function loadSavedLocation(): ShopLocation {
  try {
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCATION;
    const parsed = JSON.parse(raw) as Partial<ShopLocation>;
    return {
      regionId: typeof parsed.regionId === 'string' ? parsed.regionId : null,
      regionName: typeof parsed.regionName === 'string' ? parsed.regionName : null,
      cityId: typeof parsed.cityId === 'string' ? parsed.cityId : null,
      cityName: typeof parsed.cityName === 'string' ? parsed.cityName : null,
      scope: parsed.scope === 'location' && (parsed.regionId || parsed.cityId) ? 'location' : 'all',
    };
  } catch {
    return DEFAULT_LOCATION;
  }
}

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
  allLiveSessionsCount?: number;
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

function shouldStartInMarket(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'market') return true;
  if (window.location.hash && window.location.hash.length > 1) return true;
  try {
    return window.sessionStorage.getItem('dwadie_entered_market') === '1';
  } catch {
    return false;
  }
}

export function MarketplaceHomePage() {
  const { user, settings } = useAuth();
  const [enteredMarket, setEnteredMarket] = useState<boolean>(() => shouldStartInMarket());
  const [data, setData] = useState<HomePayload | null>(null);
  const [shopLocation, setShopLocation] = useState<ShopLocation>(() => loadSavedLocation());
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(null);
  const [brokenCatImages, setBrokenCatImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const syncMarketFlag = () => {
      setEnteredMarket(shouldStartInMarket());
    };
    window.addEventListener('popstate', syncMarketFlag);
    return () => window.removeEventListener('popstate', syncMarketFlag);
  }, []);

  const enterMarketplace = (targetId?: string) => {
    try {
      window.sessionStorage.setItem('dwadie_entered_market', '1');
    } catch {
      // ignore storage errors
    }
    setEnteredMarket(true);
    if (window.location.search !== '?view=market') {
      window.history.replaceState({}, '', '/?view=market');
    }
    if (targetId) {
      window.setTimeout(() => scrollToId(targetId), 80);
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('');
  const [listingType, setListingType] = useState<'ALL' | 'RETAIL' | 'WHOLESALE'>('ALL');
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc' | 'live' | 'featured'>('newest');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [liveOnly, setLiveOnly] = useState(false);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [fallbackCategories, setFallbackCategories] = useState<CategoryRecord[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);

  // Debounce global search input
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 260);
    return () => clearTimeout(t);
  }, [searchInput]);

  const updateLocation = (loc: ShopLocation) => {
    setShopLocation(loc);
    try {
      localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let retryTimer: number | undefined;

    setLoadError(null);
    setLoading(true);
    const params = new URLSearchParams();
    params.set('scope', shopLocation.scope);
    if (shopLocation.scope === 'location') {
      if (shopLocation.regionId) params.set('regionId', shopLocation.regionId);
      if (shopLocation.cityId) params.set('cityId', shopLocation.cityId);
    }
    if (selectedCategory !== 'ALL') params.set('categoryId', selectedCategory);
    if (selectedSubcategory) params.set('subcategory', selectedSubcategory);
    if (search) params.set('q', search);
    if (listingType !== 'ALL') params.set('listingType', listingType);
    if (sort) params.set('sort', sort);
    if (availableOnly) params.set('availableOnly', 'true');
    if (liveOnly) params.set('liveOnly', 'true');

    const loadHome = async (attempt: number) => {
      try {
        const r = await fetch(`/api/marketplace/home?${params.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const payload = (await r.json().catch(() => null)) as (HomePayload & { error?: string }) | null;
        if (!r.ok || !payload || !Array.isArray(payload.products)) {
          throw new Error(payload?.error || 'Could not load marketplace listings right now. Please try again.');
        }
        if (!active) return;
        setData({
          ...payload,
          categories: Array.isArray(payload.categories) ? payload.categories : [],
          traders: Array.isArray(payload.traders) ? payload.traders : [],
          products: Array.isArray(payload.products) ? payload.products : [],
          liveSessions: Array.isArray(payload.liveSessions) ? payload.liveSessions : [],
          sponsorAds: Array.isArray(payload.sponsorAds) ? payload.sponsorAds : [],
          recentActivity: Array.isArray(payload.recentActivity) ? payload.recentActivity : [],
        });
        if (Array.isArray(payload.categories) && payload.categories.length > 0) {
          setFallbackCategories(payload.categories);
          setCategoriesLoading(false);
        }
        setLoadError(null);
        setLoading(false);
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (attempt < 2) {
          retryTimer = window.setTimeout(() => {
            if (active && !controller.signal.aborted) void loadHome(attempt + 1);
          }, attempt === 0 ? 500 : 1200);
          return;
        }
        const msg =
          err instanceof Error && err.message && !/failed to fetch/i.test(err.message)
            ? err.message
            : 'Could not load marketplace listings right now. Please try again.';
        setLoadError(msg);
        setLoading(false);
        // Only fall back to /api/categories if /api/marketplace/home failed and we have no categories yet
        setCategoriesLoading(true);
        const catParams = new URLSearchParams();
        catParams.set('scope', shopLocation.scope);
        if (shopLocation.scope === 'location') {
          if (shopLocation.regionId) catParams.set('regionId', shopLocation.regionId);
          if (shopLocation.cityId) catParams.set('cityId', shopLocation.cityId);
        }
        fetch(`/api/categories?${catParams.toString()}`, { signal: controller.signal, cache: 'no-store' })
          .then(async (res) => (res.ok ? ((await res.json().catch(() => null)) as { categories?: CategoryRecord[] } | null) : null))
          .then((catPayload) => {
            if (active && Array.isArray(catPayload?.categories)) {
              setFallbackCategories(catPayload.categories);
            }
          })
          .catch(() => {})
          .finally(() => {
            if (active) setCategoriesLoading(false);
          });
      }
    };

    void loadHome(0);
    return () => {
      active = false;
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [shopLocation, selectedCategory, selectedSubcategory, search, listingType, sort, availableOnly, liveOnly, reloadKey]);

  // Silently refresh live status & category live tags every 15s while tab is visible
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set('scope', shopLocation.scope);
    if (shopLocation.scope === 'location') {
      if (shopLocation.regionId) params.set('regionId', shopLocation.regionId);
      if (shopLocation.cityId) params.set('cityId', shopLocation.cityId);
    }
    if (selectedCategory !== 'ALL') params.set('categoryId', selectedCategory);
    if (selectedSubcategory) params.set('subcategory', selectedSubcategory);
    if (search) params.set('q', search);
    if (listingType !== 'ALL') params.set('listingType', listingType);
    if (sort) params.set('sort', sort);
    if (availableOnly) params.set('availableOnly', 'true');
    if (liveOnly) params.set('liveOnly', 'true');

    const poll = () => {
      if (!active || document.visibilityState !== 'visible') return;
      fetch(`/api/marketplace/home?${params.toString()}`, { cache: 'no-store' })
        .then(async (r) => (r.ok ? ((await r.json().catch(() => null)) as HomePayload | null) : null))
        .then((payload) => {
          if (!active || !payload || !Array.isArray(payload.products)) return;
          setData({
            ...payload,
            categories: Array.isArray(payload.categories) ? payload.categories : [],
            traders: Array.isArray(payload.traders) ? payload.traders : [],
            products: Array.isArray(payload.products) ? payload.products : [],
            liveSessions: Array.isArray(payload.liveSessions) ? payload.liveSessions : [],
            sponsorAds: Array.isArray(payload.sponsorAds) ? payload.sponsorAds : [],
            recentActivity: Array.isArray(payload.recentActivity) ? payload.recentActivity : [],
          });
          if (Array.isArray(payload.categories) && payload.categories.length > 0) {
            setFallbackCategories(payload.categories);
          }
        })
        .catch(() => {});
    };

    const timer = window.setInterval(poll, 15_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [shopLocation, selectedCategory, selectedSubcategory, search, listingType, sort, availableOnly, liveOnly]);

  const displayedCategories = useMemo(() => {
    const raw = data?.categories && data.categories.length > 0 ? data.categories : fallbackCategories;
    return raw
      .map((cat, index) => ({ cat, index }))
      .sort((a, b) => {
        const aLocalLive = a.cat.liveTraderCount ?? 0;
        const bLocalLive = b.cat.liveTraderCount ?? 0;
        if (aLocalLive > 0 !== bLocalLive > 0) return bLocalLive - aLocalLive;
        if (aLocalLive !== bLocalLive) return bLocalLive - aLocalLive;
        const aOtherLive = a.cat.otherRegionsLiveTraderCount ?? 0;
        const bOtherLive = b.cat.otherRegionsLiveTraderCount ?? 0;
        if (aOtherLive > 0 !== bOtherLive > 0) return bOtherLive - aOtherLive;
        return a.index - b.index;
      })
      .map((entry) => entry.cat);
  }, [data?.categories, fallbackCategories]);

  const activeCategoryObj = useMemo(
    () => (selectedCategory === 'ALL' ? null : displayedCategories.find((c) => c.id === selectedCategory) ?? null),
    [displayedCategories, selectedCategory],
  );

  const locationDisplayLabel =
    shopLocation.scope === 'all'
      ? 'All Ghana (16 Regions)'
      : [shopLocation.cityName, shopLocation.regionName].filter(Boolean).join(', ') || 'Selected Location';

  const sym = data?.settings?.currencySymbol || 'GH₵';
  const activationFee = data?.settings?.customerActivationFee || '5.00';

  const getDashboardPath = () => {
    if (!user) return '/login';
    if (user.role === 'TRADER') return '/trader';
    if (user.role === 'MAIN_HEAD_ADMIN') return '/admin';
    if (user.role === 'REGIONAL_MANAGER') return '/regional';
    if (user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN') return '/ops';
    return '/account';
  };

  const handleContinueCustomer = () => {
    if (user) navigate(getDashboardPath());
    else navigate('/login?mode=register-customer');
  };

  const handleContinueTrader = () => {
    if (user?.role === 'TRADER') navigate('/trader');
    else navigate('/login?mode=register-trader');
  };

  const handleSelectCategory = (catId: string) => {
    if (catId === selectedCategory) {
      setSelectedCategory('ALL');
      setSelectedSubcategory('');
    } else {
      setSelectedCategory(catId);
      setSelectedSubcategory('');
      window.setTimeout(() => {
        if (document.getElementById('category-detail')) {
          scrollToId('category-detail');
        } else {
          scrollToId('products');
        }
      }, 100);
    }
  };

  const showWelcomePoster = !user && !enteredMarket;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#eef3fb] text-[#07193f]">
      {!showWelcomePoster && <CustomerHeader />}

      {/* ================================================================= */}
      {/* FULL-PAGE EXACT DWADIE GHANA WELCOME SCREEN (Visitors only)       */}
      {/* ================================================================= */}
      {showWelcomePoster && (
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
            onClick={() => enterMarketplace('products')}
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
            onClick={() => enterMarketplace('activity')}
            aria-label="Chat and Video Call"
            className="absolute left-[50%] top-[61%] h-[10%] w-[23%] rounded-xl cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#f5c418] focus:outline-none transition-colors"
          />
          <button
            type="button"
            onClick={() => enterMarketplace('activity')}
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
            onClick={() => (user ? navigate(getDashboardPath()) : navigate('/login?mode=register-customer'))}
            aria-label="Create Account"
            className="absolute left-[20%] top-[89.2%] h-[5.2%] w-[29%] rounded-lg cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sky-300 focus:outline-none transition-colors"
          />
          <button
            type="button"
            onClick={() => (user ? navigate(getDashboardPath()) : navigate('/login?mode=login'))}
            aria-label="Login"
            className="absolute left-[54%] top-[89.2%] h-[5.2%] w-[24%] rounded-lg cursor-pointer hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sky-300 focus:outline-none transition-colors"
          />
        </div>

        {/* Customer Care quick access on welcome screen */}
        <button
          type="button"
          onClick={() => navigate('/support')}
          className="absolute bottom-3 left-3 sm:bottom-5 sm:left-6 mb-safe z-20 inline-flex max-w-[calc(50%-0.75rem)] items-center gap-1.5 rounded-full bg-white/95 border border-slate-200 px-3 py-2 sm:px-3.5 sm:py-2.5 text-[11px] sm:text-xs font-bold text-[#07193f] hover:bg-white transition-colors shadow-lg whitespace-nowrap"
        >
          <Headphones className="h-3.5 w-3.5 shrink-0 text-[#066e5e]" />
          <span className="truncate">Customer Care</span>
        </button>

        {/* Enter Marketplace button leaves the welcome poster behind cleanly */}
        <button
          type="button"
          onClick={() => enterMarketplace()}
          className="absolute bottom-3 right-3 sm:bottom-5 sm:right-6 mb-safe z-20 inline-flex max-w-[calc(50%-0.75rem)] items-center gap-1.5 rounded-full bg-[#07193f]/90 border border-white/25 px-3 py-2 sm:px-4 sm:py-2.5 text-[11px] sm:text-xs font-bold text-white hover:bg-[#07193f] transition-colors shadow-lg whitespace-nowrap"
        >
          <span className="truncate">Explore Market</span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#f5c418]" />
        </button>
      </section>
      )}

      {/* ================================================================= */}
      {/* MARKETPLACE, SPONSORS, PRODUCTS & TRADERS                         */}
      {/* ================================================================= */}
      <main className="mx-auto w-full max-w-7xl px-3.5 py-6 sm:px-6 sm:py-8 lg:px-8 space-y-10 sm:space-y-12">
        {/* =============================================================== */}
        {/* GHANA LOCATION SELECTOR & GLOBAL MARKETPLACE SEARCH             */}
        {/* =============================================================== */}
        <section
          id="discover"
          className="scroll-mt-4 rounded-3xl bg-[#07193f] p-4 text-white shadow-md sm:p-7"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#f5c418]">
                Ghana Location-Based Marketplace
              </p>
              <h2 className="font-display text-2xl font-black tracking-tight sm:text-3xl">
                Where are you shopping from?
              </h2>
              <p className="text-xs text-white/75 sm:text-sm">
                Showing verified traders and products in{' '}
                <strong className="font-bold text-[#f5c418]">{locationDisplayLabel}</strong>. Change anytime to browse any region.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setLocationModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#f5c418] px-4 py-3 text-xs font-extrabold text-[#07193f] transition hover:bg-amber-300"
              >
                <MapPin className="h-4 w-4" />
                {shopLocation.scope === 'all' ? 'Choose Region / Town' : 'Change Location'}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateLocation(
                    shopLocation.scope === 'all'
                      ? { ...shopLocation, scope: 'all' }
                      : { regionId: null, regionName: null, cityId: null, cityName: null, scope: 'all' },
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-3 text-xs font-bold transition ${
                  shopLocation.scope === 'all'
                    ? 'border-[#f5c418]/70 bg-white/15 text-white'
                    : 'border-white/25 bg-white/5 text-white/85 hover:bg-white/15'
                }`}
              >
                <Globe className="h-4 w-4 text-[#f5c418]" />
                {shopLocation.scope === 'all' ? 'Browsing All Ghana' : 'Browse All Ghana'}
              </button>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#07193f]/45" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={`Search products, brands, or traders in ${locationDisplayLabel}...`}
                className="w-full rounded-xl bg-white py-3 pl-11 pr-10 text-sm text-[#07193f] placeholder:text-[#07193f]/45 focus:outline-none focus:ring-2 focus:ring-[#f5c418]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#07193f]/50 hover:text-[#07193f]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => scrollToId('categories')}
              className="rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/20 whitespace-nowrap"
            >
              Browse {displayedCategories.length || 19} Categories
            </button>
          </div>
        </section>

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
                    Verified sponsor campaigns and live market promotions will appear here.
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Live Market Activity (Real DB Counts & Events Only) */}
        <section id="activity" className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#07193f]">Live Market Activity</h2>
              <p className="text-xs text-slate-500">
                {data?.settings?.customerActivationFeeEnabled
                  ? `Browse freely. One-time customer activation (${sym} ${Number(activationFee).toFixed(2)}) unlocks live chat and direct ordering.`
                  : 'Browse freely, join live market rooms, chat with verified traders, and order directly.'}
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

        {/* =============================================================== */}
        {/* DEDICATED LIVE NOW SECTION (Strictly Active Live Sessions Only) */}
        {/* =============================================================== */}
        <section id="live-now" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 pb-3">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#07193f]">
                Live Now
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Real-time trader broadcasts in {locationDisplayLabel} — join, ask questions, and order live
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              <strong className="font-mono text-[#dc2626] tabular-nums">{data?.liveSessions?.length ?? 0}</strong> active in view
              {typeof data?.allLiveSessionsCount === 'number' && data.allLiveSessionsCount > (data?.liveSessions?.length ?? 0) && (
                <>
                  <span className="mx-1.5">·</span>
                  <button
                    type="button"
                    onClick={() => updateLocation({ regionId: null, regionName: null, cityId: null, cityName: null, scope: 'all' })}
                    className="font-bold text-[#07193f] underline"
                  >
                    {data.allLiveSessionsCount} across Ghana
                  </button>
                </>
              )}
            </span>
          </div>

          {(data?.liveSessions ?? []).length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white px-5 py-5 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#07193f]">
                  <Radio className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#07193f]">No traders are broadcasting live right now</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    When verified traders start a live market session, visitors can watch and hear the live market right away — even before registering.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleContinueTrader}
                className="rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] transition-colors"
              >
                Go Live as a Trader
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {(data?.liveSessions ?? []).map((sess) => {
                const traderLoc = [sess.trader?.cityName, sess.trader?.regionName].filter(Boolean).join(', ') || sess.trader?.areaName || 'Ghana';
                return (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => navigate(`/live/${sess.id}`)}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[#dc2626]/25 bg-white text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#07193f]">
                      <img
                        src={sess.trader?.bannerUrl || sess.trader?.logoUrl || '/images/hero_live_market.jpg'}
                        alt={sess.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = '/images/hero_live_market.jpg';
                        }}
                        className="h-full w-full object-cover opacity-90 transition duration-300 group-hover:scale-[1.03]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#07193f]/80 via-transparent to-transparent" />
                      <div className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-white">
                        <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                        Live
                      </div>
                      <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[11px] font-semibold text-white">
                        <Users className="h-3 w-3" />
                        {sess.viewerCount}
                      </div>
                      <div className="absolute bottom-3 left-3 right-3 text-white">
                        <p className="truncate text-sm font-extrabold">{sess.title}</p>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-white/85">
                          <span className="truncate">{sess.trader?.businessName} · {traderLoc}</span>
                          <span className="shrink-0 font-bold text-[#f5c418]">Watch Free →</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* =============================================================== */}
        {/* IMAGE-BASED CATEGORY MARKETPLACE (All 19 DB Categories)         */}
        {/* =============================================================== */}
        <section id="categories" className="scroll-mt-20 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200/80 pb-4">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#07193f]">
                Shop by Category
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {displayedCategories.length} marketplace categories · Live product and trader counts for {locationDisplayLabel}
              </p>
            </div>
            {selectedCategory !== 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('ALL');
                  setSelectedSubcategory('');
                }}
                className="text-xs font-bold text-[#066e5e] hover:underline"
              >
                Show All Categories
              </button>
            )}
          </div>

          {displayedCategories.length === 0 ? (
            categoriesLoading || loading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {Array.from({ length: 10 }).map((_, idx) => (
                  <div key={idx} className="h-44 animate-pulse rounded-2xl bg-slate-200/70" />
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600 shadow-xs">
                <span>Could not load marketplace categories right now.</span>
                <button
                  type="button"
                  onClick={() => setReloadKey((k) => k + 1)}
                  className="rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63]"
                >
                  Retry Loading Categories
                </button>
              </div>
            )
          ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {displayedCategories.map((cat) => {
              const Icon = getCategoryIcon(cat.iconKey);
              const isSelected = selectedCategory === cat.id;
              const liveCount = cat.liveTraderCount ?? 0;
              const otherLiveCount = cat.otherRegionsLiveTraderCount ?? 0;
              const liveTraders = Array.isArray(cat.liveTraders) ? cat.liveTraders : [];
              const traderCount = cat.traderCount ?? 0;
              return (
                <div
                  key={cat.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectCategory(cat.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectCategory(cat.id);
                    }
                  }}
                  className={`group flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-white text-left transition duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f5c418] ${
                    isSelected
                      ? 'border-[#07193f] ring-2 ring-[#f5c418]'
                      : liveCount > 0
                        ? 'border-[#dc2626] ring-2 ring-[#dc2626]/20 hover:border-[#b91c1c]'
                        : 'border-slate-200/80 hover:border-[#07193f]/30'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden">
                    {(() => {
                      const catImgUrl = resolveCategoryImageUrl(cat.slug, cat.imageUrl);
                      if (catImgUrl && !brokenCatImages[cat.id]) {
                        return (
                          <img
                            src={catImgUrl}
                            alt={cat.name}
                            referrerPolicy="no-referrer"
                            onError={() => {
                              setBrokenCatImages((prev) => (prev[cat.id] ? prev : { ...prev, [cat.id]: true }));
                            }}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
                          />
                        );
                      }
                      return (
                        <div className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br ${getCategoryTileClass(cat.iconKey)}`}>
                          <Icon className="h-9 w-9 transition duration-300 group-hover:scale-110" strokeWidth={1.75} />
                        </div>
                      );
                    })()}
                    {liveCount > 0 ? (
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-[#dc2626] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white shadow">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                        {liveCount} Live
                      </span>
                    ) : otherLiveCount > 0 ? (
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-[#07193f]/90 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white shadow">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#ef4444] animate-pulse" />
                        {otherLiveCount} Live · Ghana
                      </span>
                    ) : null}
                    {isSelected && (
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#f5c418] text-[#07193f] shadow">
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      <h3 className="text-xs font-extrabold leading-snug text-[#07193f] line-clamp-2 sm:text-[13px]">
                        {cat.name}
                      </h3>
                      {liveTraders.length > 0 && (
                        <div className="mt-2 flex flex-col gap-1">
                          {liveTraders.slice(0, 2).map((lt) => (
                            <button
                              key={lt.liveSessionId}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/live/${lt.liveSessionId}`);
                              }}
                              className="flex w-full items-center gap-1.5 rounded-lg border border-[#dc2626]/30 bg-rose-50 px-2 py-1 text-left text-[10px] font-bold text-[#991b1b] transition hover:bg-[#dc2626] hover:text-white"
                              title={`Watch ${lt.businessName} live`}
                            >
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#dc2626] animate-pulse" />
                              <span className="shrink-0 font-black uppercase tracking-wider">Live</span>
                              <span className="truncate">{lt.businessName}</span>
                            </button>
                          ))}
                          {liveTraders.length > 2 && (
                            <span className="px-1 text-[10px] font-bold text-[#dc2626]">
                              +{liveTraders.length - 2} more live
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[11px] font-medium tabular-nums">
                      <p className="text-slate-600">
                        <strong className="font-bold text-[#07193f]">{traderCount}</strong> {traderCount === 1 ? 'trader' : 'traders'}
                        {liveCount > 0 && (
                          <span className="ml-1.5 font-extrabold text-[#dc2626]">
                            · {liveCount} live now
                          </span>
                        )}
                      </p>
                      <p className="text-slate-400">
                        {cat.productCount ?? 0} {(cat.productCount ?? 0) === 1 ? 'item' : 'items'} listed
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          )}

          {/* Selected Category: Traders & Live Streams Breakdown */}
          {activeCategoryObj && (
            <div
              id="category-detail"
              className="scroll-mt-20 rounded-2xl border border-[#07193f]/15 bg-white p-5 shadow-sm sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-xl font-extrabold text-[#07193f]">
                      {activeCategoryObj.name}
                    </h3>
                    {(data?.traders ?? []).some((t) => t.isLive) && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#dc2626] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                        {(data?.traders ?? []).filter((t) => t.isLive).length} Live Streaming
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 tabular-nums sm:text-sm">
                    <strong className="font-bold text-[#07193f]">{(data?.traders ?? []).length}</strong>{' '}
                    {(data?.traders ?? []).length === 1 ? 'trader' : 'traders'} in {locationDisplayLabel}
                    {' · '}
                    <strong className="font-bold text-[#dc2626]">
                      {(data?.traders ?? []).filter((t) => t.isLive).length}
                    </strong>{' '}
                    live streaming now
                    {' · '}
                    <strong className="font-bold text-[#07193f]">{(data?.products ?? []).length}</strong>{' '}
                    {(data?.products ?? []).length === 1 ? 'product' : 'products'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('ALL');
                    setSelectedSubcategory('');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear Category
                </button>
              </div>

              {(data?.traders ?? []).length === 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#eef3fb]/70 px-4 py-4 text-xs text-slate-600">
                  <span>No verified traders found under {activeCategoryObj.name} in {locationDisplayLabel} yet.</span>
                  {shopLocation.scope !== 'all' && (
                    <button
                      type="button"
                      onClick={() => updateLocation({ regionId: null, regionName: null, cityId: null, cityName: null, scope: 'all' })}
                      className="rounded-lg bg-[#07193f] px-3 py-1.5 font-bold text-white hover:bg-[#102a63]"
                    >
                      Check All Ghana
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {(data?.traders ?? []).map((t) => {
                    const locText = [t.cityName, t.regionName].filter(Boolean).join(', ') || t.areaName || '';
                    return (
                      <div
                        key={t.id}
                        className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition ${
                          t.isLive
                            ? 'border-[#dc2626]/50 bg-rose-50/40 shadow-xs'
                            : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="relative shrink-0">
                            {t.logoUrl ? (
                              <img
                                src={t.logoUrl}
                                alt={t.businessName}
                                referrerPolicy="no-referrer"
                                className={`h-12 w-12 rounded-full border-2 object-cover shadow-xs ${
                                  t.isLive ? 'border-[#dc2626]' : 'border-white'
                                }`}
                              />
                            ) : (
                              <TraderMonogram name={t.businessName} size="sm" />
                            )}
                            {t.isLive && (
                              <span
                                aria-label="Live streaming now"
                                className="absolute -bottom-1 left-1/2 -translate-x-1/2 inline-flex items-center gap-0.5 rounded bg-[#dc2626] px-1 py-0.5 text-[8px] font-black uppercase leading-none tracking-wider text-white shadow"
                              >
                                <span className="h-1 w-1 rounded-full bg-white animate-pulse" />
                                Live
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="truncate text-sm font-extrabold text-[#07193f]">
                                {t.businessName}
                              </h4>
                              {t.isLive && (
                                <span className="inline-flex items-center gap-1 rounded bg-[#dc2626] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-white">
                                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                                  Live
                                </span>
                              )}
                            </div>
                            {t.isLive && t.liveSessionTitle && (
                              <p className="mt-0.5 truncate text-xs font-semibold text-[#dc2626]">
                                {t.liveSessionTitle}
                                {typeof t.liveViewerCount === 'number' ? ` · ${t.liveViewerCount} watching` : ''}
                              </p>
                            )}
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-0.5 tabular-nums">
                                <Star className="h-3 w-3 fill-[#f5c418] text-[#f5c418]" />
                                {Number(t.ratingAvg).toFixed(1)}
                              </span>
                              {locText && (
                                <span className="inline-flex items-center gap-0.5 truncate">
                                  <MapPin className="h-3 w-3" />
                                  {locText}
                                </span>
                              )}
                              <span>{t.productCount ?? 0} items</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {t.isLive && t.liveSessionId && (
                            <button
                              type="button"
                              onClick={() => navigate(`/live/${t.liveSessionId}`)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#dc2626] px-3 py-2 text-xs font-extrabold text-white hover:bg-red-700 transition-colors"
                            >
                              <Radio className="h-3.5 w-3.5" />
                              Watch Live
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => navigate(`/trader/${t.id}`)}
                            className={`inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                              t.isLive && t.liveSessionId
                                ? 'border border-slate-300 bg-white text-[#07193f] hover:bg-slate-50'
                                : 'flex-1 bg-[#07193f] text-white hover:bg-[#102a63]'
                            }`}
                          >
                            Visit Shop
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* =============================================================== */}
        {/* PRODUCT DISCOVERY WITH SORTING & FILTERING                      */}
        {/* =============================================================== */}
        <section id="products" className="scroll-mt-20 space-y-5">
          <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#07193f]">
                {activeCategoryObj ? activeCategoryObj.name : 'Available Products'}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {(data?.products ?? []).length} {(data?.products ?? []).length === 1 ? 'listing' : 'listings'} in {locationDisplayLabel}
                {selectedSubcategory ? ` · ${selectedSubcategory}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#07193f]/60" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as typeof sort)}
                  aria-label="Sort products"
                  className="bg-transparent font-bold text-[#07193f] focus:outline-none"
                >
                  <option value="newest">Newest listings</option>
                  <option value="price_asc">Lowest price</option>
                  <option value="price_desc">Highest price</option>
                  <option value="live">Live traders first</option>
                  <option value="featured">Featured</option>
                </select>
              </div>
              <select
                value={listingType}
                onChange={(e) => setListingType(e.target.value as typeof listingType)}
                aria-label="Listing type filter"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#07193f] focus:outline-none"
              >
                <option value="ALL">Retail & Wholesale</option>
                <option value="RETAIL">Retail only</option>
                <option value="WHOLESALE">Wholesale only</option>
              </select>
              <button
                type="button"
                onClick={() => setAvailableOnly((v) => !v)}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  availableOnly
                    ? 'border-[#066e5e] bg-[#066e5e] text-white'
                    : 'border-slate-200 bg-white text-[#07193f] hover:bg-slate-50'
                }`}
              >
                Available now
              </button>
              <button
                type="button"
                onClick={() => setLiveOnly((v) => !v)}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  liveOnly
                    ? 'border-[#dc2626] bg-[#dc2626] text-white'
                    : 'border-slate-200 bg-white text-[#07193f] hover:bg-slate-50'
                }`}
              >
                Live traders
              </button>
            </div>
          </div>

          {/* Subcategory filter bar when a category is active */}
          {activeCategoryObj && (activeCategoryObj.subcategories ?? []).length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedSubcategory('')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  !selectedSubcategory
                    ? 'border-[#07193f] bg-[#07193f] text-white'
                    : 'border-slate-200 bg-white text-[#07193f] hover:bg-slate-50'
                }`}
              >
                All {activeCategoryObj.name}
              </button>
              {activeCategoryObj.subcategories.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setSelectedSubcategory(sub)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    selectedSubcategory === sub
                      ? 'border-[#07193f] bg-[#07193f] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>
          )}

          {loadError && data && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="rounded-lg bg-[#07193f] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#102a63]"
              >
                Retry
              </button>
            </div>
          )}

          {loading && !data ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-80 animate-pulse rounded-2xl bg-slate-200/70" />
              ))}
            </div>
          ) : !data && loadError ? (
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
          ) : (data?.products ?? []).length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-14 text-center shadow-xs">
              <Store className="h-8 w-8 text-[#07193f]/70" />
              <h3 className="mt-4 font-display text-lg font-extrabold text-[#07193f]">
                No matching products in {locationDisplayLabel}
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-slate-500">
                Try switching to All Ghana, clearing a filter, or register as a trader to list the first item in this location.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                {shopLocation.scope !== 'all' && (
                  <button
                    type="button"
                    onClick={() => updateLocation({ regionId: null, regionName: null, cityId: null, cityName: null, scope: 'all' })}
                    className="rounded-xl border border-[#07193f]/20 bg-white px-4 py-2.5 text-xs font-bold text-[#07193f] hover:bg-[#eef3fb]"
                  >
                    Search All Ghana
                  </button>
                )}
                {(selectedCategory !== 'ALL' || searchInput || listingType !== 'ALL' || availableOnly || liveOnly) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('ALL');
                      setSelectedSubcategory('');
                      setSearchInput('');
                      setListingType('ALL');
                      setAvailableOnly(false);
                      setLiveOnly(false);
                    }}
                    className="rounded-xl border border-[#07193f]/20 bg-white px-4 py-2.5 text-xs font-bold text-[#07193f] hover:bg-[#eef3fb]"
                  >
                    Clear Filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleContinueTrader}
                  className="rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#102a63] transition-colors"
                >
                  Register as a Trader
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {(data?.products ?? []).map((p) => {
                const isLive = Boolean(p.traderIsLive || p.traderLive);
                const locLabel = [p.cityName, p.regionName].filter(Boolean).join(', ') || p.areaName || '';
                const typeText = p.listingType === 'WHOLESALE' ? 'Wholesale' : p.listingType === 'BOTH' ? 'Retail & Wholesale' : 'Retail';
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProduct(p)}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                      {p.images?.[0] ? (
                        <img
                          src={p.images[0]}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = '/images/hero_live_market.jpg';
                          }}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#eef3fb]">
                          <Package className="h-10 w-10 text-[#07193f]/25" />
                        </div>
                      )}
                      {isLive && (
                        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white shadow">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                          Live
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <p className="text-[11px] font-semibold text-[#066e5e]">
                          {typeText}
                          {locLabel ? ` · ${locLabel}` : ''}
                        </p>
                        <h3 className="mt-1 text-base font-bold text-[#07193f] line-clamp-1">{p.name}</h3>
                        <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">
                          {p.traderName || 'Verified shop'}
                          {p.weightKg ? ` · ${p.weightKg} kg` : ''}
                        </p>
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
                );
              })}
            </div>
          )}
        </section>

        {/* Verified Traders */}
        <section id="traders" className="scroll-mt-20">
          <div className="flex items-end justify-between border-b border-slate-200/80 pb-4">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#07193f]">Verified Traders</h2>
              <p className="mt-1 text-sm text-slate-500">
                Approved shops in {locationDisplayLabel}
              </p>
            </div>
            <button onClick={handleContinueTrader} className="text-xs font-bold text-[#07193f] hover:underline whitespace-nowrap">
              Apply to sell
            </button>
          </div>

          {(data?.traders ?? []).length === 0 ? (
            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center text-sm text-slate-500 shadow-xs">
              No verified traders registered in {locationDisplayLabel} match your filters yet.
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
              {(data?.traders ?? []).map((t) => {
                const locText = [t.cityName, t.regionName].filter(Boolean).join(', ') || t.areaName || '';
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-4 rounded-2xl border bg-white p-5 text-left transition-colors shadow-xs ${
                      t.isLive
                        ? 'border-[#dc2626]/45 ring-1 ring-[#dc2626]/15'
                        : 'border-slate-200/80 hover:border-[#07193f]/30'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/trader/${t.id}`)}
                      className="flex min-w-0 flex-1 items-center gap-4 text-left"
                    >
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
                          <span className={t.isLive ? 'font-bold text-[#dc2626]' : t.subscriptionState?.isRestricted ? 'text-amber-700 font-semibold' : ''}>
                            {t.subscriptionState?.isRestricted
                              ? 'Limited Availability'
                              : t.isLive
                                ? 'Live now'
                                : t.isOnline
                                  ? 'Online'
                                  : 'Verified'}
                          </span>
                          {t.categoryName && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span>{t.categoryName}</span>
                            </>
                          )}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-base font-bold text-[#07193f]">{t.businessName}</h3>
                          {t.verificationStatus === 'APPROVED' && <VerifiedTag compact />}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Star className="h-3.5 w-3.5 fill-[#f5c418] text-[#f5c418]" />
                            {Number(t.ratingAvg).toFixed(1)} ({t.completedSalesCount} sales)
                          </span>
                          {locText && (
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="h-3 w-3" />
                              {locText}
                            </span>
                          )}
                          {typeof t.productCount === 'number' && (
                            <span>{t.productCount} items</span>
                          )}
                        </div>
                      </div>
                    </button>
                    {t.isLive && t.liveSessionId ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/live/${t.liveSessionId}`)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#dc2626] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-red-700 transition-colors"
                      >
                        <Radio className="h-3.5 w-3.5" />
                        Watch Live
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate(`/trader/${t.id}`)}
                        aria-label={`Visit ${t.businessName}`}
                        className="shrink-0 p-1 text-slate-400 hover:text-[#07193f]"
                      >
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

      </main>

      <DwadieTrustFooter />

      <LocationSelectorModal
        open={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        value={shopLocation}
        onSelect={(loc) => {
          updateLocation(loc);
          setTimeout(() => scrollToId('categories'), 100);
        }}
      />

      <ProductDetailModal
        product={selectedProduct}
        currencySymbol={sym}
        onClose={() => setSelectedProduct(null)}
        isAuthenticated={Boolean(user)}
      />
    </div>
  );
}
