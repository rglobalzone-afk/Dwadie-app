import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Box,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Globe,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { DwadieGhanaHeroBanner, DwadieGhanaLogo, DwadieTrustFooter, GhanaFlagWave } from '../components/DwadieGhanaBrand.tsx';
import { WhatsAppVerificationCard } from '../components/WhatsAppVerificationCard.tsx';
import { AvatarUploadField } from '../components/AvatarUploadField.tsx';
import { PremiumLiveTraderCard } from '../components/PremiumLiveTraderCard.tsx';
import { VerifiedTag } from '../components/VerificationTag.tsx';
import { DwadieCompanyShareCard } from '../components/DwadieCompanyShareCard.tsx';
import { FundMyWalletSection } from '../components/FundMyWalletSection.tsx';
import { NotificationBoxButton } from '../components/NotificationBoxButton.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { isSafeEvidenceUrl } from '../lib/whatsapp.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackChannel,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import type { CategoryRecord, LiveSessionRecord, PlatformSettings, ProductRecord, TraderRecord, TraderSubscriptionState } from '../types.ts';

interface TraderDashboardData {
  profile: TraderRecord;
  subscriptionState?: TraderSubscriptionState;
  streamingUsage?: {
    dailyStreamingHours: number;
    dailyLimitMinutes: number;
    streamingMinutesUsedToday: number;
    streamingMinutesRemainingToday: number;
    streamingLimitReached: boolean;
    resetsAtUtc: string;
  };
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
    parentOrderRef?: string;
    parentPaymentStatus?: string;
    customerMarketId: string;
    snapshotCollectionCode: string | null;
    snapshotCollectionName: string | null;
    grossAmount: string;
    platformOrderFee: string;
    netTraderEarnings: string;
    earningsStatus: string;
    status: string;
    needsAdminIntervention: boolean;
    traderHandoverConfirmed?: boolean;
    traderHandoverConfirmedAt?: string | null;
    traderPaymentConfirmed?: boolean;
    traderPaymentConfirmedAt?: string | null;
    traderConfirmationNote?: string | null;
    collectionStatus?: string;
    collectionConfirmedAt?: string | null;
    collectionEvidenceUrl?: string | null;
    collectionNotes?: string | null;
    items?: Array<{ id: string; productName: string; quantity: number; unit: string; declaredWeightKg: string }>;
  }>;
  sessions: LiveSessionRecord[];
  purchaseRequests: Array<{ id: string; requestRef: string; customerMarketId: string; productName: string; quantity: number; agreedUnitPrice: string; status: string }>;
  earningsSummary: { totalSales: number; pendingVerification: number; verifiedEarnings: number; paidAmount: number; platformFees: number };
  proration: { daysInMonth: number; remainingDays: number; monthlyPrice: number; proratedAmount: number; nextBillingDate: string };
  settings: PlatformSettings;
  videoProvider: { configured: boolean; provider: string; note: string };
  paymentProvider?: { configured: boolean; mode?: string; provider?: string; note?: string };
}

type TraderTab = 'DASHBOARD' | 'PRODUCTS' | 'ORDERS' | 'EARNINGS' | 'FUND_WALLET' | 'LIVE' | 'SUBSCRIPTION';

function statusPillClasses(status: string): string {
  if (status === 'DELIVERED' || status === 'PAID' || status === 'VERIFIED_EARNINGS' || status === 'ACCEPTED') {
    return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  }
  if (status.includes('EN_ROUTE') || status.includes('TRANSIT') || status.includes('COLLECTION')) {
    return 'bg-blue-50 text-blue-700 border border-blue-200';
  }
  if (status.includes('AWAITING') || status.includes('PENDING')) {
    return 'bg-amber-50 text-amber-800 border border-amber-200';
  }
  return 'bg-slate-100 text-slate-700 border border-slate-200';
}

export function TraderDashboardPage() {
  const { user, logout, refreshAuth } = useAuth();
  const [data, setData] = useState<TraderDashboardData | null>(null);
  const [tab, setTab] = useState<TraderTab>(() => {
    if (typeof window === 'undefined') return 'DASHBOARD';
    const raw = (new URLSearchParams(window.location.search).get('tab') || '').toUpperCase();
    const allowed: TraderTab[] = ['DASHBOARD', 'PRODUCTS', 'ORDERS', 'EARNINGS', 'LIVE', 'SUBSCRIPTION'];
    return allowed.includes(raw as TraderTab) ? (raw as TraderTab) : 'DASHBOARD';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);

  // Daily pay-as-you-go pass Paystack checkout state
  const [payChannel, setPayChannel] = useState<PaystackChannel>('mobile_money');
  const [payDays, setPayDays] = useState<number>(1);
  const [subBusy, setSubBusy] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [fallbackPayUrl, setFallbackPayUrl] = useState<string | null>(null);
  const [fallbackPayRef, setFallbackPayRef] = useState<string | null>(null);

  // Live session form
  const [liveTitle, setLiveTitle] = useState('');
  const [liveAnnouncement, setLiveAnnouncement] = useState('Fresh stock available — bargain live!');
  const [liveTier, setLiveTier] = useState<'STANDARD' | 'PREMIUM'>('STANDARD');
  const [recordingEnabled, setRecordingEnabled] = useState(false);
  const [startingLive, setStartingLive] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [dashboardError, setDashboardError] = useState('');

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
  const [newProdCategoryId, setNewProdCategoryId] = useState('');
  const [newProdSubcategory, setNewProdSubcategory] = useState('');
  const [newProdBrand, setNewProdBrand] = useState('');
  const [newProdListingType, setNewProdListingType] = useState<'RETAIL' | 'WHOLESALE' | 'BOTH'>('RETAIL');
  const [newProdDescription, setNewProdDescription] = useState('');
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const userPickedProdCatRef = useRef(false);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editingProdCatId, setEditingProdCatId] = useState('');
  const [editingProdSubcat, setEditingProdSubcat] = useState('');
  const [savingProdCat, setSavingProdCat] = useState(false);
  const [stallTagOpen, setStallTagOpen] = useState(false);
  const [tagCopied, setTagCopied] = useState(false);

  // Trader handover & payment confirmation state
  const [confirmSubId, setConfirmSubId] = useState<string | null>(null);
  const [confirmGoodsTaken, setConfirmGoodsTaken] = useState(true);
  const [confirmPaymentReceived, setConfirmPaymentReceived] = useState(true);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch('/api/trader/dashboard');
      if (res.ok) {
        setDashboardError('');
        const json = (await res.json()) as Partial<TraderDashboardData>;
        if (json && json.profile && json.settings) {
          const normalized: TraderDashboardData = {
            ...(json as TraderDashboardData),
            products: Array.isArray(json.products) ? json.products : [],
            subOrders: Array.isArray(json.subOrders) ? json.subOrders : [],
            sessions: Array.isArray(json.sessions) ? json.sessions : [],
            purchaseRequests: Array.isArray(json.purchaseRequests) ? json.purchaseRequests : [],
            earningsSummary: json.earningsSummary ?? {
              totalSales: 0,
              pendingVerification: 0,
              verifiedEarnings: 0,
              paidAmount: 0,
              platformFees: 0,
            },
            videoProvider: json.videoProvider ?? { configured: false, provider: 'Dwadie Live', note: '' },
          };
          setData(normalized);
          const shopCatId = normalized.profile.categoryId || '';
          if (shopCatId && !userPickedProdCatRef.current) {
            setNewProdCategoryId((prev) => prev || shopCatId);
          }
          if (normalized.products[0] && !prProductId) {
            setPrProductId(normalized.products[0].id);
            setPrPrice(normalized.products[0].price);
          }
        }
      } else {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        setDashboardError(errJson.error || 'Could not load your trader dashboard. Please try again.');
      }
    } catch {
      setDashboardError('Network error while loading your trader dashboard. Please tap Retry.');
    }
    fetch('/api/categories', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((catJson: { categories?: CategoryRecord[] } | null) => {
        if (catJson?.categories?.length) {
          setCategories(catJson.categories);
          // Never overwrite a category the trader explicitly picked (avoids stale-closure snap-back)
          if (!userPickedProdCatRef.current) {
            setNewProdCategoryId((prev) => prev || '');
          }
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (user?.role === 'TRADER') void load();
  }, [user]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = data?.products ?? [];
    if (!q) return list;
    return list.filter((p) => p.name.toLowerCase().includes(q) || p.unit.toLowerCase().includes(q));
  }, [data?.products, searchQuery]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = data?.subOrders ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.subOrderRef.toLowerCase().includes(q) ||
        s.customerMarketId.toLowerCase().includes(q) ||
        s.status.toLowerCase().includes(q),
    );
  }, [data?.subOrders, searchQuery]);

  if (!user || user.role !== 'TRADER') {
    return (
      <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col items-center justify-center p-6 text-center">
        <DwadieGhanaLogo dark={false} />
        <p className="mt-5 text-sm text-slate-600">Please sign in with an approved Trader account.</p>
        <button
          onClick={() => navigate('/login')}
          className="mt-4 rounded-xl bg-[#07193f] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#102a63]"
        >
          Go to Trader Sign In
        </button>
      </div>
    );
  }

  const startLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (startingLive) return;
    setError('');
    setLiveError('');
    setNotice('');

    if (!data) {
      setLiveError('Still loading your store details. Please wait a moment and tap Start Live Market again.');
      return;
    }

    const cleanTitle = (liveTitle.trim() || `${data.profile.businessName || 'Dwadie'} Live Market`).slice(0, 120);
    if (cleanTitle.length < 3) {
      setLiveError('Please enter a session title with at least 3 characters.');
      return;
    }

    const validProductId =
      prProductId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(prProductId)
        ? prProductId
        : undefined;

    setStartingLive(true);
    try {
      const res = await apiFetch('/api/live/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: cleanTitle,
          announcement: liveAnnouncement,
          activeProductId: validProductId,
          requestedTier: liveTier,
          recordingEnabled,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        session?: LiveSessionRecord;
        cloudflareWarning?: string | null;
      };
      if (!res.ok || !json.session) {
        const msg = json.error || 'Could not start live session. Please try again.';
        setLiveError(msg);
        setError(msg);
        return;
      }

      const createdSession = json.session;
      setData((prev) =>
        prev
          ? {
              ...prev,
              sessions: [createdSession, ...prev.sessions.filter((s) => s.id !== createdSession.id)],
            }
          : prev,
      );
      setNotice(
        json.cloudflareWarning
          ? `Live room started using fallback video (${json.cloudflareWarning})`
          : 'Live shopping room started! Opening your live stage…',
      );
      navigate(`/live/${createdSession.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while starting live market. Please try again.';
      setLiveError(msg);
      setError(msg);
    } finally {
      setStartingLive(false);
    }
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
    if (!newProdCategoryId) {
      setError('Please select a category for your product before publishing.');
      return;
    }
    const chosenCat = categories.find((c) => c.id === newProdCategoryId);
    const res = await apiFetch('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: newProdName,
        categoryId: newProdCategoryId,
        subcategory: newProdSubcategory || undefined,
        brand: newProdBrand || undefined,
        listingType: newProdListingType,
        description: newProdDescription || undefined,
        basePrice: Number(newProdPrice),
        passEncounterFee,
        unit: newProdUnit,
        weightKg: Number(newProdWeight),
        stockQty: Number(newProdStock),
      }),
    });
    const json = (await res.json()) as {
      error?: string;
      product?: ProductRecord;
      pricingBreakdown?: { customerPrice: string; traderNetAfterPaidOrder: string };
    };
    if (!res.ok) {
      setError(json.error || 'Could not add product.');
      return;
    }
    const savedCatLabel = json.product?.categoryName || chosenCat?.name || 'selected category';
    setNotice(
      json.pricingBreakdown
        ? `Product published under "${savedCatLabel}" at ${sym} ${json.pricingBreakdown.customerPrice} (you keep ${sym} ${json.pricingBreakdown.traderNetAfterPaidOrder} after payment).`
        : `Product published under "${savedCatLabel}".`,
    );
    setNewProdName('');
    setNewProdPrice('');
    setNewProdBrand('');
    setNewProdDescription('');
    setNewProdSubcategory('');
    await load();
  };

  const saveProductCategory = async (productId: string) => {
    if (!editingProdCatId) {
      setError('Please choose a category.');
      return;
    }
    setSavingProdCat(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/products/${productId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          categoryId: editingProdCatId,
          subcategory: editingProdSubcat || '',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; product?: ProductRecord };
      if (!res.ok) {
        setError(json.error || 'Could not update product category.');
        return;
      }
      const catLabel =
        json.product?.categoryName ||
        categories.find((c) => c.id === editingProdCatId)?.name ||
        'updated category';
      setNotice(`Product category updated to "${catLabel}".`);
      setEditingProdId(null);
      await load();
    } finally {
      setSavingProdCat(false);
    }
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

  const submitTraderConfirmation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmSubId) return;
    if (!confirmGoodsTaken && !confirmPaymentReceived) {
      setError('Check at least one confirmation box (goods taken and/or payment received).');
      return;
    }
    setError('');
    setNotice('');
    setConfirmBusy(true);
    try {
      const res = await apiFetch(`/api/trader/sub-orders/${confirmSubId}/confirm-handover`, {
        method: 'POST',
        body: JSON.stringify({
          goodsTaken: confirmGoodsTaken,
          paymentReceived: confirmPaymentReceived,
          note: confirmNote.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'Could not record your confirmation.');
        return;
      }
      setNotice('Confirmation saved! Both handover and payment status have been updated for the Collection Manager.');
      setConfirmSubId(null);
      setConfirmNote('');
      await load();
    } finally {
      setConfirmBusy(false);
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
        body: JSON.stringify({ channels: [payChannel], days: payDays }),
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
        setNotice(init?.note || 'Paystack online checkout is currently paused. Please settle in cash at any Collection Point.');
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
          setError(init.note || 'Paystack checkout could not be opened. Try settling at a Collection Centre.');
        }
      }
      await load();
    } finally {
      setSubBusy(false);
    }
  };

  const sym = data?.settings?.currencySymbol || 'GH₵';
  const encounterFee = Number(data?.settings?.traderOrderFee ?? 3);
  const subState = data?.subscriptionState || data?.profile?.subscriptionState;
  const isRestricted = Boolean(subState?.isRestricted);
  const dailyRate = Number(subState?.dailyRate ?? data?.settings?.traderDailyRate ?? 5);
  const dailyStreamingHours = Number(data?.streamingUsage?.dailyStreamingHours ?? subState?.dailyStreamingHours ?? data?.settings?.dailyStreamingHours ?? 4);
  const streamUsedMin = Number(data?.streamingUsage?.streamingMinutesUsedToday ?? subState?.streamingMinutesUsedToday ?? 0);
  const streamLimitMin = dailyStreamingHours * 60;
  const streamRemainingMin = Math.max(0, Number(data?.streamingUsage?.streamingMinutesRemainingToday ?? subState?.streamingMinutesRemainingToday ?? streamLimitMin - streamUsedMin));
  const streamLimitReached = Boolean(data?.streamingUsage?.streamingLimitReached ?? subState?.streamingLimitReached ?? streamRemainingMin <= 0);
  const streamUsedPct = Math.min(100, streamLimitMin > 0 ? Math.round((streamUsedMin / streamLimitMin) * 100) : 0);
  const fmtHrsMin = (mins: number) => `${Math.floor(mins / 60)}h ${mins % 60}m`;
  const totalPassAmount = Math.round(dailyRate * payDays * 100) / 100;
  const parsedBase = Number(newProdPrice) || 0;
  const previewCustomerPrice = passEncounterFee ? parsedBase + encounterFee : parsedBase;
  const previewTraderNet = passEncounterFee ? parsedBase : Math.max(0, parsedBase - encounterFee);
  const activeSession = data?.sessions?.find((s) => s.status === 'LIVE');
  const waitingCount = data?.waitingCustomers?.length ?? 0;
  const ratingValue = Number(data?.profile?.ratingAvg ?? 0);

  const navItems: Array<{ id: TraderTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number; alert?: boolean }> = [
    { id: 'DASHBOARD', label: 'Dashboard', icon: Store },
    { id: 'PRODUCTS', label: 'My Products', icon: Package },
    { id: 'ORDERS', label: 'Orders', icon: ShoppingBag },
    { id: 'EARNINGS', label: 'Sales Analytics', icon: BarChart3 },
    { id: 'FUND_WALLET', label: 'Fund My Wallet', icon: Wallet },
    { id: 'LIVE', label: 'Market Group', icon: Users, badge: waitingCount > 0 ? waitingCount : undefined },
    { id: 'SUBSCRIPTION', label: 'Daily Pass', icon: CreditCard, alert: isRestricted },
  ];

  const selectTab = (next: TraderTab) => {
    setTab(next);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#07193f] text-white">
      <div>
        <div className="flex items-center justify-between px-5 pt-6 pb-5">
          <button onClick={() => navigate('/?view=market')} className="text-left focus:outline-none">
            <DwadieGhanaLogo dark />
          </button>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-blue-200 hover:bg-white/10 lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mt-2 space-y-1 px-3">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => selectTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm transition-colors ${
                  active
                    ? 'bg-[#f5c418] font-bold text-[#07193f] shadow-sm'
                    : 'font-medium text-blue-100/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <item.icon className={`h-4 w-4 ${active ? 'text-[#07193f]' : 'text-blue-200'}`} />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-[#07193f] text-white' : 'bg-rose-500 text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
                {item.alert && !active && (
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" title="Action required" />
                )}
              </button>
            );
          })}

          <div className="my-3 border-t border-white/10" />

          <button
            onClick={() => navigate('/?view=market')}
            className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-blue-100/80 hover:bg-white/10 hover:text-white"
          >
            <Globe className="h-4 w-4 text-blue-200" />
            Marketplace
          </button>
          <button
            onClick={async () => {
              await logout();
              navigate('/login', true);
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-blue-100/80 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4 text-blue-200" />
            Sign Out
          </button>
        </nav>
      </div>

      <GhanaFlagWave tagline="Grow Your Business" subline="with DWADIE" />
    </div>
  );

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col">
      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block lg:w-[244px] shrink-0 sticky top-0 h-screen">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-[#07193f]/60 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative z-10 w-[264px] max-w-[82vw] h-full shadow-2xl">
              {sidebarContent}
            </div>
          </div>
        )}

        {/* Main Content Column */}
        <div className="flex flex-1 flex-col min-w-0">
          <main className="mx-auto w-full max-w-[1160px] flex-1 px-3 py-3 sm:px-6 sm:py-5 space-y-5">
            {/* White Search Header */}
            <header className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded-2xl bg-white px-3 sm:px-4 py-2.5 shadow-sm border border-slate-200/70">
              <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                <button
                  onClick={() => setMobileMenuOpen(true)}
                  className="rounded-lg p-1.5 text-[#07193f] hover:bg-slate-100 lg:hidden"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search your products or orders..."
                    className="w-full rounded-xl bg-[#eef3fb] pl-9 pr-3 py-2 text-xs text-[#07193f] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#07193f]/20"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[#07193f]">
                  <MapPin className="h-4 w-4 text-[#07193f]" />
                  <span>{data?.profile.areaName || 'Ghana'}</span>
                </div>

                <NotificationBoxButton variant="subtle" />

                <div className="flex items-center gap-2 pl-1">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#07193f] text-xs font-bold text-[#f5c418]">
                    {(data?.profile.businessName || user.fullName || 'T').slice(0, 1).toUpperCase()}
                  </div>
                  <button
                    onClick={async () => {
                      await logout();
                      navigate('/login', true);
                    }}
                    className="hidden md:inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            </header>

            {/* Dwadie Ghana Hero Banner */}
            <DwadieGhanaHeroBanner compact />

            {/* Verification Banner */}
            {data?.profile.verificationStatus !== 'APPROVED' && (
              <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 shadow-xs">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">Account Verification: {data?.profile.verificationStatus}</p>
                  <p className="mt-0.5 text-amber-800/90 leading-relaxed">
                    Your Trader Market ID (<span className="font-mono font-semibold">{data?.profile.marketId}</span>) has been reserved. Selling and your {data?.settings.traderTrialDays ?? 7}-day free trial unlock once the Main Head Admin approves your application.
                  </p>
                </div>
              </div>
            )}

            {/* Subscription Lifecycle Banner */}
            {data?.profile.verificationStatus === 'APPROVED' && subState && subState.phase !== 'ACTIVE' && (
              <div
                className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 text-xs shadow-xs ${
                  subState.isRestricted
                    ? 'border-rose-300 bg-rose-50 text-rose-900'
                    : subState.inGracePeriod
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : subState.showMonthlyReminder
                        ? 'border-blue-300 bg-blue-50 text-[#07193f]'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                }`}
              >
                <div className="flex items-start gap-3 max-w-2xl">
                  {subState.isRestricted ? (
                    <Lock className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
                  ) : subState.inGracePeriod ? (
                    <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
                  ) : (
                    <Clock className="h-5 w-5 shrink-0 text-[#07193f] mt-0.5" />
                  )}
                  <div>
                    <p className="font-bold text-sm">
                      {subState.isRestricted
                        ? 'Account Restricted — Customer Replies Paused'
                        : subState.inGracePeriod
                          ? `Grace Period Active (${subState.graceDaysRemaining} day${subState.graceDaysRemaining === 1 ? '' : 's'} remaining)`
                          : subState.phase === 'TRIAL'
                            ? `Free Trial Active (${subState.daysLeftInTrial} day${subState.daysLeftInTrial === 1 ? '' : 's'} left)`
                            : `Daily Pass Reminder (${dailyStreamingHours}h/day live limit)`}
                    </p>
                    <p className="mt-0.5 opacity-90 leading-relaxed">
                      {subState.bannerMessage ||
                        `Pay-as-you-go rate is ${sym} ${dailyRate.toFixed(2)}/day (${dailyStreamingHours}h/day live streaming limit). Settle via Paystack MoMo or cash at a Collection Point.`}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setTab('SUBSCRIPTION')}
                  className={`rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap ${
                    subState.isRestricted
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'bg-[#07193f] text-white hover:bg-[#102a63]'
                  }`}
                >
                  {subState.isRestricted ? 'Activate Daily Pass' : 'Manage Daily Pass'}
                </button>
              </div>
            )}

            {dashboardError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                <span>{dashboardError}</span>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                {notice}
              </div>
            )}

            {/* DASHBOARD OVERVIEW (Matches right side of Image 1) */}
            {tab === 'DASHBOARD' && (
              <div className="space-y-4">
                {/* Identity + Business Performance */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-7 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-wrap sm:flex-nowrap items-center gap-5">
                    <AvatarUploadField
                      variant="avatar"
                      value={data?.profile.logoUrl || user.avatarUrl}
                      initials={(data?.profile.businessName || user.fullName)
                        .split(/\s+/)
                        .filter(Boolean)
                        .map((w) => w[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()}
                      label={data?.profile.businessName || user.fullName}
                      busy={avatarBusy}
                      onChange={async (dataUrl) => {
                        setAvatarBusy(true);
                        setError('');
                        setNotice('');
                        try {
                          const res = await apiFetch('/api/account/avatar', {
                            method: 'POST',
                            body: JSON.stringify({ avatarUrl: dataUrl }),
                          });
                          const json = (await res.json()) as { error?: string };
                          if (!res.ok) {
                            setError(json.error || 'Could not update profile picture.');
                            return;
                          }
                          await Promise.all([refreshAuth(), load()]);
                          setNotice(dataUrl ? 'Profile / shop picture updated.' : 'Profile / shop picture removed.');
                        } finally {
                          setAvatarBusy(false);
                        }
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#07193f] truncate">
                          {data?.profile.businessName || user.fullName}
                        </h1>
                        {data?.profile.verificationStatus === 'APPROVED' && (
                          <BadgeCheck className="h-5 w-5 shrink-0 text-blue-600" />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs font-mono text-slate-500">
                        Trader ID: {data?.profile.marketId || '—'}
                      </p>
                      {(data?.profile.pickupTag || data?.profile.marketLocation || data?.profile.marketCorner) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <p className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border-2 border-[#8a2be1] bg-[#f5c418] px-2.5 py-1 text-[11px] font-bold text-[#8a2be1]">
                            <span className="font-extrabold">Khaya Stall Tag:</span>
                            <span className="font-mono font-black tracking-wide text-[#8a2be1]">
                              {data?.profile.pickupTag || 'Pending'}
                            </span>
                            {(data?.profile.marketLocation || data?.profile.marketCorner) && (
                              <span className="font-bold text-[#8a2be1]">
                                · {[data?.profile.marketCorner, data?.profile.marketLocation].filter(Boolean).join(', ')}
                              </span>
                            )}
                          </p>
                          {data?.profile.pickupTag && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(data.profile.pickupTag || '');
                                  setTagCopied(true);
                                  window.setTimeout(() => setTagCopied(false), 1800);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#07193f] hover:bg-slate-50"
                              >
                                {tagCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                {tagCopied ? 'Copied' : 'Copy'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setStallTagOpen(true)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#07193f] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#102a63]"
                              >
                                <Printer className="h-3 w-3" />
                                Print Stall Tag
                              </button>
                            </>
                          )}
                        </div>
                      )}
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {data?.profile.verificationStatus === 'APPROVED' ? (
                          <VerifiedTag label="Verified Trader" />
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
                            <Clock className="h-3.5 w-3.5" />
                            {data?.profile.verificationStatus || 'Pending'}
                          </span>
                        )}
                        {activeSession && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-700">
                            <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                            Live Now
                          </span>
                        )}
                      </div>
                      {data?.profile.description && (
                        <p className="mt-2 text-xs italic text-slate-500 line-clamp-1">{data.profile.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-5 relative overflow-hidden rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-col justify-between min-h-[146px]">
                    <div className="relative z-10">
                      <button
                        onClick={() => setTab('EARNINGS')}
                        className="flex w-full items-center justify-between text-left group"
                      >
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-[#07193f]">
                          <BarChart3 className="h-4 w-4 text-blue-600" />
                          Business Performance
                        </span>
                        <ArrowRight className="h-4 w-4 text-slate-400 group-hover:translate-x-0.5 group-hover:text-[#07193f] transition-transform" />
                      </button>
                      <p className="mt-2 font-display text-3xl font-extrabold text-[#07193f] tabular-nums">
                        {sym} {(data?.earningsSummary.totalSales ?? 0).toFixed(2)}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-emerald-700 tabular-nums">
                        Verified earnings: {sym} {(data?.earningsSummary.verifiedEarnings ?? 0).toFixed(2)}
                      </p>
                    </div>
                    <svg
                      viewBox="0 0 320 48"
                      className="pointer-events-none absolute bottom-0 left-0 right-0 w-full h-11"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id="dwadiePerfFill" x1="0" x2="0" y1="0" y2="1">
                          <stop offset="0%" stopColor="#16a34a" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="#16a34a" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M0 44 C50 38, 90 42, 130 28 C175 12, 225 32, 270 16 C295 8, 310 10, 320 6 L320 48 L0 48 Z"
                        fill="url(#dwadiePerfFill)"
                      />
                      <path
                        d="M0 44 C50 38, 90 42, 130 28 C175 12, 225 32, 270 16 C295 8, 310 10, 320 6"
                        fill="none"
                        stroke="#16a34a"
                        strokeWidth="2.5"
                      />
                    </svg>
                  </div>
                </div>

                {/* 4 KPI Tile Row */}
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
                  <button
                    onClick={() => setTab('PRODUCTS')}
                    className="rounded-2xl bg-white px-4 py-4 shadow-sm border border-slate-200/70 flex flex-col items-center text-center hover:border-[#07193f]/30 transition-colors"
                  >
                    <Box className="h-6 w-6 text-blue-700" />
                    <span className="mt-2 text-xs font-bold text-[#07193f]">Products</span>
                    <span className="mt-0.5 text-xs font-semibold text-slate-500 tabular-nums">
                      ({data?.products.length ?? 0})
                    </span>
                  </button>

                  <button
                    onClick={() => setTab('ORDERS')}
                    className="rounded-2xl bg-white px-4 py-4 shadow-sm border border-slate-200/70 flex flex-col items-center text-center hover:border-[#07193f]/30 transition-colors"
                  >
                    <ShoppingCart className="h-6 w-6 text-[#07193f]" />
                    <span className="mt-2 text-xs font-bold text-[#07193f]">Total Orders</span>
                    <span className="mt-0.5 text-xs font-semibold text-slate-500 tabular-nums">
                      ({data?.subOrders.length ?? 0})
                    </span>
                  </button>

                  <button
                    onClick={() => setTab('EARNINGS')}
                    className="rounded-2xl bg-white px-4 py-4 shadow-sm border border-slate-200/70 flex flex-col items-center text-center hover:border-[#07193f]/30 transition-colors"
                  >
                    <BarChart3 className="h-6 w-6 text-[#07193f]" />
                    <span className="mt-2 text-xs font-bold text-[#07193f]">Total Sales</span>
                    <span className="mt-0.5 text-xs font-bold text-[#07193f] tabular-nums">
                      {sym} {(data?.earningsSummary.totalSales ?? 0).toFixed(2)}
                    </span>
                  </button>

                  <div className="rounded-2xl bg-white px-4 py-4 shadow-sm border border-slate-200/70 flex flex-col items-center text-center">
                    <Star className="h-6 w-6 text-[#f5c418] fill-[#f5c418]" />
                    <span className="mt-2 text-xs font-bold text-[#07193f]">Rating</span>
                    <span className="mt-0.5 text-xs font-semibold text-slate-500 tabular-nums">
                      {ratingValue > 0 ? ratingValue.toFixed(1) : 'New'}
                    </span>
                  </div>
                </div>

                {/* Middle Split Row: Manage Your Products + Recent Orders */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-7 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <h2 className="font-display text-base font-extrabold text-[#07193f] flex items-center gap-2">
                          <Package className="h-4 w-4 text-blue-700" />
                          Manage Your Products
                        </h2>
                        <button
                          onClick={() => setTab('PRODUCTS')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-[#07193f]"
                        >
                          View All <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {filteredProducts.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-[#eef3fb]/60 px-4 py-8 text-center">
                          <p className="text-xs font-medium text-slate-600">
                            No products published yet. List your first item to start selling across Ghana.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          {filteredProducts.slice(0, 3).map((p) => (
                            <div
                              key={p.id}
                              onClick={() => setTab('PRODUCTS')}
                              className="cursor-pointer rounded-xl border border-slate-200/80 bg-[#f8fafd] p-2.5 text-center hover:border-[#07193f]/30 transition-colors"
                            >
                              <div className="aspect-square w-full overflow-hidden rounded-lg bg-white">
                                <img
                                  src={p.images?.[0] || '/images/product_tomatoes.jpg'}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <p className="mt-2 truncate text-xs font-semibold text-[#07193f]">{p.name}</p>
                              <p className="mt-0.5 text-xs font-extrabold text-[#07193f] tabular-nums">
                                {sym} {Number(p.price).toFixed(2)}
                              </p>
                              <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                                <span className={`h-1.5 w-1.5 rounded-full ${p.stockQty > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                                {p.stockQty > 0 ? 'Active' : 'Out of Stock'}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      onClick={() => setTab('PRODUCTS')}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#07193f] py-2.5 text-sm font-bold text-white hover:bg-[#102a63] transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                      Add Product
                    </button>
                  </div>

                  <div className="lg:col-span-5 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="font-display text-base font-extrabold text-[#07193f] flex items-center gap-2">
                        <ShoppingBag className="h-4 w-4 text-[#f5c418]" />
                        Recent Orders
                      </h2>
                      <button
                        onClick={() => setTab('ORDERS')}
                        className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-[#07193f]"
                      >
                        View All <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {filteredOrders.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-[#eef3fb]/60 px-4 py-10 text-center">
                        <p className="text-xs font-medium text-slate-600">
                          New customer orders assigned to your shop will appear here automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {filteredOrders.slice(0, 4).map((o) => (
                          <div
                            key={o.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-[#f8fafd] px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="font-mono text-xs font-bold text-[#07193f] truncate">{o.subOrderRef}</p>
                              <p className="mt-0.5 text-xs font-extrabold text-slate-700 tabular-nums">
                                {sym} {Number(o.grossAmount).toFixed(2)}
                              </p>
                            </div>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusPillClasses(o.status)}`}>
                              {o.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom Split Row: Market Group + Customer Video Calls */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-6 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                        <Users className="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-extrabold text-[#07193f]">Market Group Live</h3>
                        <p className="text-xs text-slate-500">
                          {activeSession
                            ? `Live now · ${activeSession.viewerCount} viewers connected`
                            : `${waitingCount} customer${waitingCount === 1 ? '' : 's'} waiting in room`}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => (activeSession ? navigate(`/live/${activeSession.id}`) : setTab('LIVE'))}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] whitespace-nowrap"
                    >
                      {activeSession ? 'Open Live Room' : 'Go Live'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="lg:col-span-6 rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#f5c418]/20 text-[#07193f]">
                        <Video className="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-extrabold text-[#07193f]">Customer Video Calls</h3>
                        <p className="text-xs text-slate-500">
                          {isRestricted
                            ? 'Replies paused until subscription is settled'
                            : 'Connect directly with online shoppers'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setTab(isRestricted ? 'SUBSCRIPTION' : 'LIVE')}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap ${
                        isRestricted
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'bg-[#07193f] text-white hover:bg-[#102a63]'
                      }`}
                    >
                      {isRestricted ? <Lock className="h-3.5 w-3.5" /> : null}
                      {isRestricted ? 'Unlock to Reply' : 'Start Call'}
                      {!isRestricted && <ArrowRight className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <DwadieCompanyShareCard
                  accountType="TRADER"
                  referralCode={data?.profile.referralCode || user.traderProfile?.referralCode}
                  currencySymbol={sym}
                />
              </div>
            )}

            {/* LIVE & MARKET GROUP TAB */}
            {tab === 'LIVE' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-5">
                  <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/70">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-extrabold text-[#07193f]">Live Market Broadcast</h2>
                      <span className="rounded-full bg-[#eef3fb] px-3 py-1 text-[11px] font-semibold text-[#07193f]">
                        {data?.videoProvider.provider === 'SIGNALING_ONLY'
                          ? 'Chat Only'
                          : data?.videoProvider.provider && !/livekit|cloudflare/i.test(data.videoProvider.provider)
                            ? data.videoProvider.provider
                            : 'Dwadie Live'}
                      </span>
                    </div>
                    <div className="mt-3 rounded-xl border border-slate-200 bg-[#f8fafd] px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#07193f]">Daily Live Streaming Allowance</span>
                        <span className={`font-mono font-bold tabular-nums ${streamLimitReached ? 'text-rose-600' : 'text-[#07193f]'}`}>
                          {fmtHrsMin(streamUsedMin)} / {dailyStreamingHours}h 0m used today
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${streamLimitReached ? 'bg-rose-600' : streamUsedPct >= 80 ? 'bg-amber-500' : 'bg-emerald-600'}`}
                          style={{ width: `${streamUsedPct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {streamLimitReached
                          ? 'Daily limit reached. Your allowance resets automatically at midnight UTC (no 24-hour non-stop streaming).'
                          : `${fmtHrsMin(streamRemainingMin)} remaining today · Daily allowance resets at midnight UTC.`}
                      </p>
                    </div>
                    {activeSession ? (
                      <div className="mt-4 rounded-xl bg-[#07193f] p-4 flex flex-wrap items-center justify-between gap-4 text-white">
                        <div>
                          <p className="text-xs text-[#f5c418] font-bold">Live Session Active</p>
                          <p className="text-base font-extrabold text-white">{activeSession.title}</p>
                          <p className="text-xs text-blue-200 tabular-nums">{activeSession.viewerCount} viewers connected</p>
                        </div>
                        <button
                          onClick={() => navigate(`/live/${activeSession.id}`)}
                          className="rounded-xl bg-[#f5c418] px-4 py-2 text-xs font-extrabold text-[#07193f] hover:bg-amber-300"
                        >
                          Open Live Room
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={startLive} className="mt-4 space-y-3">
                        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
                          <strong>Safe Streaming Rule:</strong> Do not put or share phone numbers, WhatsApp, emails, home/shop addresses, or direct MoMo/bank details in your stream title, announcement, chat, audio, or video. Off-app contact attempts are automatically blocked and logged for Head Admin review.
                        </div>
                        <input
                          type="text"
                          value={liveTitle}
                          onChange={(e) => setLiveTitle(e.target.value)}
                          placeholder="Session title (e.g., Morning Market Showcase)"
                          className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3.5 py-2.5 text-sm text-[#07193f] focus:border-[#07193f] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={liveAnnouncement}
                          onChange={(e) => setLiveAnnouncement(e.target.value)}
                          placeholder="Pinned announcement"
                          className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3.5 py-2.5 text-sm text-[#07193f] focus:border-[#07193f] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-[#f8fafd] px-3.5 py-2.5 text-xs text-[#07193f]">
                          <label className="inline-flex items-center gap-2 font-semibold">
                            <span>Broadcast Tier:</span>
                            <select
                              value={liveTier}
                              onChange={(e) => setLiveTier(e.target.value === 'PREMIUM' ? 'PREMIUM' : 'STANDARD')}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold"
                            >
                              <option value="STANDARD">Standard Live (1 voice guest)</option>
                              <option value="PREMIUM">Premium Live (multi-guest if eligible)</option>
                            </select>
                          </label>
                          <label className="inline-flex items-center gap-2 font-medium">
                            <input
                              type="checkbox"
                              checked={recordingEnabled}
                              onChange={(e) => setRecordingEnabled(e.target.checked)}
                              className="rounded"
                            />
                            Record broadcast (when enabled)
                          </label>
                        </div>
                        {liveError && (
                          <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                            <span>{liveError}</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <button
                            type="submit"
                            disabled={!data || startingLive || isRestricted || streamLimitReached}
                            className="relative z-10 inline-flex min-h-[44px] w-full sm:w-auto cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl bg-[#07193f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#102a63] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {startingLive ? (
                              <RefreshCw className="h-4 w-4 animate-spin text-[#f5c418]" />
                            ) : isRestricted || streamLimitReached ? (
                              <Lock className="h-4 w-4" />
                            ) : (
                              <Video className="h-4 w-4 text-[#f5c418]" />
                            )}
                            {startingLive
                              ? 'Starting Live Market…'
                              : !data
                                ? 'Loading Store…'
                                : isRestricted
                                  ? data.profile.verificationStatus !== 'APPROVED'
                                    ? 'Awaiting Admin Approval'
                                    : 'Locked — Daily Pass Required'
                                  : streamLimitReached
                                    ? `Daily Limit Reached (${dailyStreamingHours}h/day)`
                                    : 'Start Live Market'}
                          </button>
                          {data?.profile.verificationStatus === 'APPROVED' && isRestricted && (
                            <button
                              type="button"
                              onClick={() => setTab('SUBSCRIPTION')}
                              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-700"
                            >
                              <CreditCard className="h-4 w-4" />
                              Activate Daily Pass
                            </button>
                          )}
                        </div>
                      </form>
                    )}
                  </div>

                  <PremiumLiveTraderCard />

                  {/* Waiting & Requested Customers — always visible even when restricted */}
                  <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/70">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                      <h3 className="font-display text-base font-extrabold text-[#07193f] flex items-center gap-2">
                        <Users className="h-4 w-4 text-blue-700" />
                        Awaiting &amp; Requested Customers ({waitingCount})
                      </h3>
                      {isRestricted && (
                        <span className="rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                          Read-Only (Replies Locked)
                        </span>
                      )}
                    </div>
                    {waitingCount === 0 ? (
                      <p className="text-xs text-slate-500">
                        Online customers waiting in your live market room will appear here automatically.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {(data?.waitingCustomers ?? []).map((wc) => (
                          <div
                            key={wc.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f8fafd] border border-slate-200/80 px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <span className="font-bold text-[#07193f]">{wc.displayName}</span>
                              {wc.marketId && <span className="ml-2 font-mono text-blue-700">{wc.marketId}</span>}
                              <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] font-semibold text-amber-700">
                                {wc.handRaised && <span>Hand Raised</span>}
                                {wc.speakRequested && <span>Requested Mic</span>}
                                {wc.videoRequested && <span>Requested Video</span>}
                                {wc.bargainRequested && <span>Price Offer Pending</span>}
                              </div>
                            </div>
                            {isRestricted ? (
                              <button
                                onClick={() => setTab('SUBSCRIPTION')}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                              >
                                <Lock className="h-3 w-3" />
                                Unlock to Reply
                              </button>
                            ) : (
                              <button
                                onClick={() => navigate(`/live/${wc.sessionId}`)}
                                className="rounded-lg bg-[#07193f] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#102a63]"
                              >
                                Respond in Room
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-white p-6 shadow-sm border border-slate-200/70">
                    <h3 className="font-display text-base font-extrabold text-[#07193f] mb-4">Live Sales Tracker</h3>
                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="rounded-xl bg-[#eef3fb] p-4">
                        <p className="text-xs font-medium text-slate-600">Requests</p>
                        <p className="mt-1 font-mono text-2xl font-extrabold text-[#07193f] tabular-nums">
                          {data?.purchaseRequests.length ?? 0}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#eef3fb] p-4">
                        <p className="text-xs font-medium text-slate-600">Orders</p>
                        <p className="mt-1 font-mono text-2xl font-extrabold text-[#07193f] tabular-nums">
                          {data?.subOrders.length ?? 0}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#07193f] p-4 text-white">
                        <p className="text-xs text-blue-200">Sales Total</p>
                        <p className="mt-1 font-mono text-lg font-extrabold text-[#f5c418] tabular-nums">
                          {sym} {(data?.earningsSummary.totalSales ?? 0).toFixed(2)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-2xl bg-white p-6 shadow-sm border border-slate-200/70 h-fit">
                  <h2 className="font-display text-lg font-extrabold text-[#07193f]">Send Purchase Request</h2>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    The <strong className="text-[#07193f]">{sym} {encounterFee.toFixed(2)}</strong> platform fee applies only after the customer completes payment.
                  </p>
                  <form onSubmit={sendPurchaseRequest} className="mt-4 space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#07193f]">Customer Market ID</label>
                      <input
                        type="text"
                        required
                        value={prCustomerId}
                        onChange={(e) => setPrCustomerId(e.target.value)}
                        placeholder="CN-001-01-XX"
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm font-mono text-[#07193f] focus:border-[#07193f] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#07193f]">Product</label>
                      <select
                        value={prProductId}
                        onChange={(e) => {
                          setPrProductId(e.target.value);
                          const p = data?.products.find((x) => x.id === e.target.value);
                          if (p) setPrPrice(p.price);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm text-[#07193f]"
                      >
                        {(data?.products ?? []).map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({sym} {p.price} / {p.unit})</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#07193f]">Quantity</label>
                        <input
                          type="number"
                          min={1}
                          value={prQty}
                          onChange={(e) => setPrQty(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm text-[#07193f] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#07193f]">Agreed Price ({sym})</label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={prPrice}
                          onChange={(e) => setPrPrice(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm text-[#07193f] tabular-nums"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={isRestricted}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#07193f] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#102a63] disabled:opacity-45"
                    >
                      {isRestricted ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                      {isRestricted ? 'Settle Subscription to Send Requests' : 'Submit for Customer Approval'}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* PRODUCTS & PRICING TAB */}
            {tab === 'PRODUCTS' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <form onSubmit={createProduct} className="lg:col-span-5 rounded-2xl bg-white p-6 shadow-sm border border-slate-200/70 space-y-4 h-fit">
                  <div>
                    <h2 className="font-display text-lg font-extrabold text-[#07193f] flex items-center gap-2">
                      <Plus className="h-4 w-4 text-blue-700" /> Add Product
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Platform fee per paid customer order: <strong className="text-[#07193f] tabular-nums">{sym} {encounterFee.toFixed(2)}</strong>
                    </p>
                  </div>

                  <input
                    required
                    value={newProdName}
                    onChange={(e) => setNewProdName(e.target.value)}
                    placeholder="Product name"
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3.5 py-2.5 text-sm text-[#07193f]"
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Category</label>
                      <select
                        required
                        value={newProdCategoryId}
                        onChange={(e) => {
                          userPickedProdCatRef.current = true;
                          setNewProdCategoryId(e.target.value);
                          setNewProdSubcategory('');
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-xs text-[#07193f]"
                      >
                        <option value="">Select category</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Subcategory</label>
                      <select
                        value={newProdSubcategory}
                        onChange={(e) => setNewProdSubcategory(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-xs text-[#07193f]"
                      >
                        <option value="">Optional</option>
                        {(categories.find((c) => c.id === newProdCategoryId)?.subcategories ?? []).map((sub) => (
                          <option key={sub} value={sub}>{sub}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Brand (optional)</label>
                      <input
                        value={newProdBrand}
                        onChange={(e) => setNewProdBrand(e.target.value)}
                        placeholder="e.g., Samsung, Nasco"
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-xs text-[#07193f]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Listing Type</label>
                      <select
                        value={newProdListingType}
                        onChange={(e) => setNewProdListingType(e.target.value as 'RETAIL' | 'WHOLESALE' | 'BOTH')}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-xs text-[#07193f]"
                      >
                        <option value="RETAIL">Retail</option>
                        <option value="WHOLESALE">Wholesale / Bulk</option>
                        <option value="BOTH">Retail & Wholesale</option>
                      </select>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={newProdDescription}
                    onChange={(e) => setNewProdDescription(e.target.value)}
                    placeholder="Short product description, specs, or bulk pricing note..."
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3.5 py-2 text-xs text-[#07193f]"
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Your Product Price ({sym})</label>
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={newProdPrice}
                        onChange={(e) => setNewProdPrice(e.target.value)}
                        placeholder="50.00"
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm font-mono text-[#07193f] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Unit</label>
                      <select
                        value={newProdUnit}
                        onChange={(e) => setNewProdUnit(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm text-[#07193f]"
                      >
                        <option value="basket">Basket</option>
                        <option value="kg">Kilogram (kg)</option>
                        <option value="bag">Bag</option>
                        <option value="crate">Crate</option>
                        <option value="bundle">Bundle</option>
                        <option value="piece">Piece</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-start gap-3 rounded-xl border border-[#07193f]/15 bg-[#eef3fb] p-3.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={passEncounterFee}
                      onChange={(e) => setPassEncounterFee(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#07193f]"
                    />
                    <span className="text-xs leading-relaxed text-[#07193f]">
                      <strong>Add {sym} {encounterFee.toFixed(2)} platform fee to customer price</strong>
                      <br />
                      <span className="text-slate-600">
                        Keeps your product price unaffected — customers see your price plus {sym} {encounterFee.toFixed(2)}.
                      </span>
                    </span>
                  </label>

                  {parsedBase > 0 && (
                    <div className="rounded-xl bg-[#07193f] p-4 text-xs space-y-1.5 tabular-nums text-blue-100">
                      <div className="flex justify-between">
                        <span>Customer pays</span>
                        <span className="font-mono font-bold text-white">{sym} {previewCustomerPrice.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-blue-200">
                        <span>Platform fee (after payment succeeds)</span>
                        <span className="font-mono">- {sym} {encounterFee.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between border-t border-white/15 pt-2 font-bold text-[#f5c418]">
                        <span>You keep per paid order</span>
                        <span className="font-mono">{sym} {previewTraderNet.toFixed(2)}</span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Weight (kg)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={newProdWeight}
                        onChange={(e) => setNewProdWeight(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm text-[#07193f] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Stock Quantity</label>
                      <input
                        type="number"
                        value={newProdStock}
                        onChange={(e) => setNewProdStock(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-[#f8fafd] px-3 py-2 text-sm text-[#07193f] tabular-nums"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#07193f] py-2.5 text-sm font-bold text-white hover:bg-[#102a63]"
                  >
                    Publish Product
                  </button>
                </form>

                <div className="lg:col-span-7 space-y-4">
                  {filteredProducts.length === 0 ? (
                    <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500 shadow-sm border border-slate-200/70">
                      No products published yet. Use the form on the left to list your first item.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {filteredProducts.map((p) => {
                        const resolvedCatName =
                          p.categoryName ||
                          categories.find((c) => c.id === p.categoryId)?.name ||
                          'Uncategorized';
                        const isEditing = editingProdId === p.id;
                        return (
                          <div
                            key={p.id}
                            className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/70 space-y-3"
                          >
                            <div className="flex gap-3 items-start justify-between">
                              <div className="flex gap-3 min-w-0">
                                <img
                                  src={p.images?.[0] || '/images/product_tomatoes.jpg'}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="h-16 w-20 rounded-xl object-cover shrink-0 border border-slate-100"
                                />
                                <div className="min-w-0">
                                  <p className="truncate font-bold text-[#07193f] text-sm">{p.name}</p>
                                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                                    <span className="truncate rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5">
                                      {resolvedCatName}
                                      {p.subcategory ? ` · ${p.subcategory}` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isEditing) {
                                          setEditingProdId(null);
                                        } else {
                                          setEditingProdId(p.id);
                                          setEditingProdCatId(p.categoryId || '');
                                          setEditingProdSubcat(p.subcategory || '');
                                        }
                                      }}
                                      className="text-[11px] font-bold text-blue-700 hover:underline"
                                    >
                                      {isEditing ? 'Cancel' : 'Change'}
                                    </button>
                                  </p>
                                  <p className="mt-1 font-mono text-xs font-bold text-blue-700 tabular-nums">
                                    {sym} {Number(p.price).toFixed(2)} / {p.unit} · {p.weightKg} kg
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    Stock: {p.stockQty} · Reserved: {p.reservedQty}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void deleteProduct(p.id)}
                                title="Remove product"
                                className="text-slate-400 hover:text-rose-600 p-1 shrink-0"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            {isEditing && (
                              <div className="rounded-xl border border-slate-200 bg-[#f8fafd] p-3 space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <select
                                    value={editingProdCatId}
                                    onChange={(e) => {
                                      setEditingProdCatId(e.target.value);
                                      setEditingProdSubcat('');
                                    }}
                                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#07193f]"
                                  >
                                    <option value="">Select category</option>
                                    {categories.map((c) => (
                                      <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                  </select>
                                  <select
                                    value={editingProdSubcat}
                                    onChange={(e) => setEditingProdSubcat(e.target.value)}
                                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#07193f]"
                                  >
                                    <option value="">Subcategory (optional)</option>
                                    {(categories.find((c) => c.id === editingProdCatId)?.subcategories ?? []).map((sub) => (
                                      <option key={sub} value={sub}>{sub}</option>
                                    ))}
                                  </select>
                                </div>
                                <button
                                  type="button"
                                  disabled={savingProdCat}
                                  onClick={() => void saveProductCategory(p.id)}
                                  className="rounded-lg bg-[#07193f] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#102a63] disabled:opacity-50"
                                >
                                  {savingProdCat ? 'Saving…' : 'Save Category'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ORDERS TAB */}
            {tab === 'ORDERS' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-900">
                  <strong>WhatsApp Pickup Notice:</strong> When a customer pays for an order, the Collection Manager will contact you on WhatsApp to let you know the Khaya Assistant is coming to collect your products. After pickup &amp; payment at the collection point, click <strong>Confirm Goods Taken &amp; Payment Received</strong> below.
                </div>
                {filteredOrders.length === 0 ? (
                  <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500 shadow-sm border border-slate-200/70">
                    No trader sub-orders yet.
                  </div>
                ) : (
                  filteredOrders.map((s) => {
                    const safeEv = isSafeEvidenceUrl(s.collectionEvidenceUrl);
                    const bothConfirmed = Boolean(s.traderHandoverConfirmed && s.traderPaymentConfirmed);
                    return (
                    <div
                      key={s.id}
                      className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1.5">
                          <p className="font-mono text-xs text-blue-700 font-semibold">
                            {s.subOrderRef} · Customer {s.customerMarketId}
                            {s.parentPaymentStatus && (
                              <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                s.parentPaymentStatus === 'CONFIRMED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}>
                                Customer Payment: {s.parentPaymentStatus}
                              </span>
                            )}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillClasses(s.status)}`}>
                              {s.status.replace(/_/g, ' ')}
                            </span>
                            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillClasses(s.earningsStatus)}`}>
                              Earnings: {s.earningsStatus.replace(/_/g, ' ')}
                            </span>
                            {s.collectionStatus === 'COLLECTED' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                                Manager Confirmed Collected
                              </span>
                            )}
                            {s.collectionStatus === 'NOT_COLLECTED' && (
                              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                                Manager: Not Collected
                              </span>
                            )}
                          </div>
                          {s.items && s.items.length > 0 && (
                            <p className="text-xs font-medium text-slate-700">
                              Items: {s.items.map((it) => `${it.quantity}× ${it.productName} (${it.unit}, ${it.declaredWeightKg} kg)`).join(' · ')}
                            </p>
                          )}
                          <p className="text-xs text-slate-600">
                            Assigned Collection Centre:{' '}
                            <strong className="text-[#07193f]">
                              {s.snapshotCollectionName ? `${s.snapshotCollectionName} (${s.snapshotCollectionCode})` : 'Pending Admin Assignment'}
                            </strong>
                          </p>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            Gross {sym} {s.grossAmount} · Platform fee {sym} {s.platformOrderFee} · Net {sym} {s.netTraderEarnings}
                          </p>
                          {(s.collectionNotes || safeEv) && (
                            <p className="text-[11px] text-slate-600">
                              {s.collectionNotes && <span>Collection note: {s.collectionNotes} </span>}
                              {safeEv && (
                                <a href={safeEv} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-700 underline">
                                  View Evidence
                                </a>
                              )}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(s.status === 'AWAITING_PAYMENT' || s.status === 'AWAITING_TRADER_DELIVERY') && (
                            <button
                              onClick={() => void dispatchSubOrder(s.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63]"
                            >
                              <Truck className="h-3.5 w-3.5 text-[#f5c418]" />
                              Send to Collection Centre
                            </button>
                          )}
                          {bothConfirmed ? (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              Handover &amp; Payment Confirmed
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmSubId(confirmSubId === s.id ? null : s.id);
                                setConfirmGoodsTaken(!s.traderHandoverConfirmed);
                                setConfirmPaymentReceived(!s.traderPaymentConfirmed);
                                setConfirmNote(s.traderConfirmationNote || '');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Confirm Goods Taken &amp; Payment Received
                            </button>
                          )}
                        </div>
                      </div>

                      {confirmSubId === s.id && (
                        <form onSubmit={submitTraderConfirmation} className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs">
                          <p className="font-bold text-emerald-950">Confirm Handover &amp; Collection Point Payment</p>
                          <div className="flex flex-wrap gap-4">
                            <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={confirmGoodsTaken}
                                onChange={(e) => setConfirmGoodsTaken(e.target.checked)}
                                className="h-4 w-4 accent-emerald-600"
                              />
                              Goods/products successfully taken by Khaya Assistant
                            </label>
                            <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={confirmPaymentReceived}
                                onChange={(e) => setConfirmPaymentReceived(e.target.checked)}
                                className="h-4 w-4 accent-emerald-600"
                              />
                              Payment from collection point received
                            </label>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={confirmNote}
                              onChange={(e) => setConfirmNote(e.target.value)}
                              placeholder="Optional note or receipt reference..."
                              className="flex-1 min-w-0 w-full sm:w-auto rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                            />
                            <button
                              type="submit"
                              disabled={confirmBusy}
                              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              {confirmBusy ? 'Saving...' : 'Submit Confirmation'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                  })
                )}
              </div>
            )}

            {/* EARNINGS TAB */}
            {tab === 'EARNINGS' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Total Sales</p>
                    <p className="mt-1 font-mono text-2xl font-extrabold text-[#07193f] tabular-nums">
                      {sym} {(data?.earningsSummary.totalSales ?? 0).toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Pending Verification</p>
                    <p className="mt-1 font-mono text-2xl font-extrabold text-amber-600 tabular-nums">
                      {sym} {(data?.earningsSummary.pendingVerification ?? 0).toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Verified Earnings</p>
                    <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-700 tabular-nums">
                      {sym} {(data?.earningsSummary.verifiedEarnings ?? 0).toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Platform Fees ({sym}{encounterFee.toFixed(2)}/order)</p>
                    <p className="mt-1 font-mono text-2xl font-extrabold text-slate-700 tabular-nums">
                      {sym} {(data?.earningsSummary.platformFees ?? 0).toFixed(2)}
                    </p>
                  </div>
                </div>

                {data?.proration && (
                  <div className="rounded-2xl bg-[#07193f] p-6 text-white shadow-sm flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="font-display text-lg font-extrabold flex items-center gap-2">
                        <TrendingUp className="h-5 w-5 text-[#f5c418]" />
                        Daily Pay-As-You-Go Pass
                      </h3>
                      <p className="mt-1 text-sm text-blue-100">
                        Daily rate: <strong className="text-[#f5c418]">{sym} {dailyRate.toFixed(2)}/day</strong> · Live streaming limit: <strong>{dailyStreamingHours}h/day</strong> (not 24h non-stop) · {data.settings.traderTrialDays ?? 7}-day free trial on approval.
                      </p>
                    </div>
                    <button
                      onClick={() => setTab('SUBSCRIPTION')}
                      className="rounded-xl bg-[#f5c418] px-5 py-2.5 text-xs font-extrabold text-[#07193f] hover:bg-amber-300"
                    >
                      Manage Daily Pass
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* SUBSCRIPTION TAB */}
            {tab === 'FUND_WALLET' && (
              <FundMyWalletSection
                title="Fund My Wallet"
                onBalanceUpdated={() => {
                  void Promise.all([refreshAuth(), load()]);
                }}
              />
            )}

            {tab === 'SUBSCRIPTION' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Plan Status</p>
                    <p className={`mt-1 text-lg font-extrabold ${isRestricted ? 'text-rose-600' : subState?.inGracePeriod ? 'text-amber-600' : 'text-emerald-700'}`}>
                      {(subState?.phase || data?.profile.subscriptionStatus || 'PENDING').replace(/_/g, ' ')}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Daily Rate (Suggested)</p>
                    <p className="mt-1 font-mono text-2xl font-extrabold text-[#07193f] tabular-nums">{sym} {dailyRate.toFixed(2)}<span className="text-xs font-semibold text-slate-500">/day</span></p>
                  </div>
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Active Until / Trial Ends</p>
                    <p className="mt-1 text-sm font-bold text-[#07193f]">
                      {subState?.dueAt ? new Date(subState.dueAt).toLocaleString() : 'Starts on approval'}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70">
                    <p className="text-xs font-medium text-slate-500">Today&apos;s Streaming Limit</p>
                    <p className={`mt-1 text-sm font-bold tabular-nums ${streamLimitReached ? 'text-rose-600' : 'text-[#07193f]'}`}>
                      {fmtHrsMin(streamUsedMin)} / {dailyStreamingHours}h used
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {streamLimitReached ? 'Resets at midnight UTC' : `${fmtHrsMin(streamRemainingMin)} left today`}
                    </p>
                  </div>
                </div>

                {/* Days Selector for Pay-As-You-Go */}
                <div className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/70 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-sm font-extrabold text-[#07193f]">Choose Days to Activate (Pay-As-You-Go)</h3>
                    <p className="text-xs text-slate-500">
                      Pay only for the days you want to sell live. Each day includes up to <strong>{dailyStreamingHours} hours</strong> of live streaming.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[1, 3, 7].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setPayDays(d)}
                        className={`rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
                          payDays === d
                            ? 'border-[#07193f] bg-[#07193f] text-white'
                            : 'border-slate-200 bg-[#f8fafd] text-[#07193f] hover:border-[#07193f]/40'
                        }`}
                      >
                        {d} Day{d === 1 ? '' : 's'} · {sym} {(dailyRate * d).toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* Option 1: Cash at Collection Point */}
                  <div className="lg:col-span-6 rounded-2xl bg-white p-6 shadow-sm border-2 border-[#07193f]/20 space-y-4">
                    <div>
                      <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 mb-2">
                        Active Now
                      </span>
                      <h2 className="font-display text-lg font-extrabold text-[#07193f] flex items-center gap-2">
                        <MapPin className="h-5 w-5 text-emerald-600" />
                        Pay Cash at a Collection Point
                      </h2>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        Visit any Dwadie Collection Centre with your Trader Market ID{' '}
                        <strong className="font-mono text-[#07193f]">{data?.profile.marketId}</strong> and pay{' '}
                        <strong className="font-mono text-[#07193f]">{sym} {totalPassAmount.toFixed(2)}</strong> for{' '}
                        <strong>{payDays} day{payDays === 1 ? '' : 's'}</strong> ({dailyStreamingHours}h/day live streaming limit). The Collection Manager confirms receipt, then Head Admin approves it to unlock your shop.
                      </p>
                    </div>

                    <div className="space-y-2">
                      {(data?.collectionCentres ?? []).length === 0 ? (
                        <p className="text-xs text-slate-500">No active collection centres listed yet.</p>
                      ) : (
                        (data?.collectionCentres ?? []).map((cc) => (
                          <div key={cc.id} className="rounded-xl bg-[#f8fafd] border border-slate-200 px-4 py-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#07193f]">{cc.name}</span>
                              <span className="font-mono font-semibold text-blue-700">{cc.collectionCode}</span>
                            </div>
                            <p className="mt-0.5 text-slate-500">{cc.streetAddress} · {cc.operatingHours}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Option 2: Paystack */}
                  <div className="lg:col-span-6 rounded-2xl bg-white p-6 shadow-sm border border-slate-200/70 space-y-4">
                    <div>
                      {data?.paymentProvider?.configured !== false ? (
                        <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 mb-2">
                          Active Now{data?.paymentProvider?.mode ? ` · ${data.paymentProvider.mode}` : ''}
                        </span>
                      ) : (
                        <span className="inline-block rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 mb-2">
                          On Hold
                        </span>
                      )}
                      <h2 className="font-display text-lg font-extrabold text-[#07193f] flex items-center gap-2">
                        <CreditCard className="h-5 w-5 text-blue-700" />
                        Online MoMo / Card (Paystack)
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        {data?.paymentProvider?.configured !== false
                          ? 'Pay with Ghana Mobile Money (MTN, Telecel, AirtelTigo) or Card to activate your daily pass and unlock live streaming immediately after confirmation.'
                          : 'Online gateway setup is currently paused. When enabled, Ghana Mobile Money and Card payments activate your daily pass instantly.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setPayChannel('mobile_money')}
                        className={`rounded-xl border px-4 py-3 text-left text-xs font-bold transition-colors ${
                          payChannel === 'mobile_money'
                            ? 'border-[#07193f] bg-[#eef3fb] text-[#07193f]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Mobile Money
                        <span className="mt-0.5 block text-[11px] font-normal text-slate-500">MTN, Telecel, AirtelTigo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayChannel('card')}
                        className={`rounded-xl border px-4 py-3 text-left text-xs font-bold transition-colors ${
                          payChannel === 'card'
                            ? 'border-[#07193f] bg-[#eef3fb] text-[#07193f]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Debit / Credit Card
                        <span className="mt-0.5 block text-[11px] font-normal text-slate-500">Visa, Mastercard</span>
                      </button>
                    </div>

                    <button
                      disabled={subBusy}
                      onClick={() => void paySubscriptionPaystack()}
                      className="w-full rounded-xl bg-[#07193f] py-3 text-sm font-bold text-white hover:bg-[#102a63] disabled:opacity-60"
                    >
                      {subBusy ? 'Checking Gateway...' : `Pay ${sym} ${totalPassAmount.toFixed(2)} for ${payDays}-Day Pass`}
                    </button>

                    {fallbackPayUrl && fallbackPayRef && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-2">
                        <p className="text-emerald-900">Checkout link generated for <strong>{fallbackPayRef}</strong>.</p>
                        <div className="flex flex-wrap gap-2">
                          <a
                            href={fallbackPayUrl}
                            rel="noopener noreferrer"
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                          >
                            Open Checkout
                          </a>
                          <button
                            onClick={() => void verifySubscriptionRef(fallbackPayRef)}
                            className="rounded-lg border border-emerald-600 px-3 py-1.5 font-bold text-emerald-800"
                          >
                            Verify Payment
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Daily Pass Payment History */}
                <div className="overflow-x-auto rounded-2xl bg-white p-4 sm:p-6 shadow-sm border border-slate-200/70">
                  <h3 className="font-display text-base font-extrabold text-[#07193f] mb-3">
                    Daily Pass Payment History ({data?.subscriptionPayments?.length ?? 0})
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Reference</th>
                        <th className="py-2 pr-4">Method</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Date</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.subscriptionPayments ?? []).map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-4 font-mono font-semibold text-[#07193f]">{p.paymentRef}</td>
                          <td className="py-2.5 pr-4 text-slate-600">{p.provider.replace(/_/g, ' ')}</td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                p.status === 'CONFIRMED'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : p.status === 'AWAITING_HEAD_ADMIN_APPROVAL'
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : p.status === 'REJECTED'
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {p.status === 'CONFIRMED' && <CheckCircle2 className="h-3 w-3" />}
                              {p.status.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono font-bold text-[#07193f] tabular-nums">
                            {sym} {Number(p.amount).toFixed(2)}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-500">{new Date(p.createdAt).toLocaleString()}</td>
                          <td className="py-2.5 text-right">
                            {p.status === 'PENDING' && p.provider.includes('PAYSTACK') ? (
                              <button
                                disabled={verifyingRef === p.paymentRef}
                                onClick={() => void verifySubscriptionRef(p.paymentRef)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#07193f] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#102a63] disabled:opacity-50"
                              >
                                <RefreshCw className="h-3 w-3" />
                                {verifyingRef === p.paymentRef ? 'Checking...' : 'Verify'}
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {(data?.subscriptionPayments?.length ?? 0) === 0 && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-500">
                            No subscription payments made yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {tab === 'DASHBOARD' && (
              <div className="mt-6">
                <WhatsAppVerificationCard />
              </div>
            )}
          </main>

          <DwadieTrustFooter hideCustomerCareDetails={tab === 'DASHBOARD'} />
        </div>
      </div>

      {stallTagOpen && data?.profile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 pb-safe">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
            <div className="flex items-start justify-between gap-3 no-print">
              <h2 className="font-display text-lg font-extrabold text-[#07193f]">Printable Stall Tag Badge</h2>
              <button
                type="button"
                onClick={() => setStallTagOpen(false)}
                aria-label="Close stall tag dialog"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="printable-sheet printable-yellow-slip mt-4 rounded-2xl border-4 border-[#8a2be1] bg-[#f5c418] p-6 text-center space-y-3 text-[#8a2be1]">
              <p className="font-display text-xs font-black uppercase tracking-[0.22em] text-[#8a2be1]">
                Dwadie Ghana · Verified Stall Pickup Tag
              </p>
              <p className="font-mono text-3xl sm:text-4xl font-black tracking-wider text-[#8a2be1] py-2 border-y-2 border-dashed border-[#8a2be1]">
                {data.profile.pickupTag || data.profile.marketId}
              </p>
              <p className="font-display text-xl font-black text-[#8a2be1]">
                {data.profile.businessName}
              </p>
              <p className="text-sm font-extrabold text-[#8a2be1]">
                {[data.profile.marketCorner, data.profile.marketLocation].filter(Boolean).join(' · ') || data.profile.businessAddress}
              </p>
              <p className="font-mono text-xs font-extrabold text-[#8a2be1]">
                Trader ID: {data.profile.marketId}
              </p>
              <p className="pt-2 text-xs font-bold text-[#8a2be1]">
                Paste visibly at your stall so the Khaya Assistant can verify and collect paid orders quickly.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setStallTagOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#102a63] min-h-[44px]"
              >
                <Printer className="h-4 w-4" />
                Print Tag
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
