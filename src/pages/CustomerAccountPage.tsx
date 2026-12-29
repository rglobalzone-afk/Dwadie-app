import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Crown,
  Gift,
  HelpCircle,
  Home,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Package,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import {
  DwadieGhanaHeroBanner,
  DwadieGhanaLogo,
  DwadieTrustFooter,
  GhanaFlagWave,
} from '../components/DwadieGhanaBrand.tsx';
import { DynamicLocationSelect } from '../components/DynamicLocationSelect.tsx';
import { DeleteAccountSection } from '../components/DeleteAccountSection.tsx';
import { WhatsAppVerificationCard } from '../components/WhatsAppVerificationCard.tsx';
import { AvatarUploadField } from '../components/AvatarUploadField.tsx';
import { CustomerActivationSection } from '../components/CustomerActivationSection.tsx';
import { ActivatedTag } from '../components/VerificationTag.tsx';
import { DwadieCompanyShareCard } from '../components/DwadieCompanyShareCard.tsx';
import { FundMyWalletSection } from '../components/FundMyWalletSection.tsx';
import { NotificationBoxButton } from '../components/NotificationBoxButton.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface CustomerOrderSummary {
  id: string;
  orderRef: string;
  status: string;
  paymentStatus: string;
  totalPayableAmount: string;
  snapshotDeliveryName?: string | null;
  snapshotDeliveryCode?: string | null;
  createdAt: string;
  subOrders?: Array<{
    id: string;
    items?: Array<{ productName: string; quantity: number; unitPrice?: string }>;
  }>;
  statusEvents?: Array<{ id: string; toStatus: string; createdAt: string; note?: string | null }>;
}

interface LiveSessionBrief {
  id: string;
  title: string;
  viewerCount: number;
  trader?: { businessName: string } | null;
}

type CustNav = 'DASHBOARD' | 'FUND_WALLET' | 'ACTIVATE' | 'SETTINGS';

function shouldOpenActivateView(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.pathname.replace(/\/+$/, '') === '/activate') return true;
  return new URLSearchParams(window.location.search).get('activate') === '1';
}

export function CustomerAccountPage() {
  const { user, settings, refreshAuth, logout } = useAuth();
  const [nav, setNav] = useState<CustNav>(() => (shouldOpenActivateView() ? 'ACTIVATE' : 'DASHBOARD'));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [search, setSearch] = useState('');

  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [requestsCount, setRequestsCount] = useState(0);
  const [liveRooms, setLiveRooms] = useState<LiveSessionBrief[]>([]);

  const [editingLocation, setEditingLocation] = useState(false);
  const [areaId, setAreaId] = useState(user?.customerProfile?.areaId || '');
  const [streetAddress, setStreetAddress] = useState(user?.customerProfile?.streetAddress || '');
  const [covered, setCovered] = useState(true);
  const [previewDp, setPreviewDp] = useState('');
  const [busy, setBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const activationFeeEnabled = Boolean(settings?.customerActivationFeeEnabled);
  const otpRequired = Boolean(settings?.otpVerificationRequired);

  useEffect(() => {
    if (typeof window === 'undefined' || !user || user.role !== 'CUSTOMER') return;
    if (shouldOpenActivateView() && !user.customerProfile?.isActivated && activationFeeEnabled) {
      setNav('ACTIVATE');
    } else if ((user.customerProfile?.isActivated || !activationFeeEnabled) && nav === 'ACTIVATE') {
      setNav('DASHBOARD');
    }
  }, [user?.userId, user?.role, user?.customerProfile?.isActivated, activationFeeEnabled, nav]);

  const handleAvatarChange = async (dataUrl: string | null) => {
    setAvatarBusy(true);
    setError('');
    setMessage('');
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
      await refreshAuth();
      setMessage(dataUrl ? 'Profile picture updated.' : 'Profile picture removed.');
    } finally {
      setAvatarBusy(false);
    }
  };

  useEffect(() => {
    if (!user || user.role !== 'CUSTOMER') return;
    apiFetch('/api/customer/orders')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { orders?: CustomerOrderSummary[]; purchaseRequests?: unknown[] } | null) => {
        if (j?.orders) setOrders(j.orders);
        if (j?.purchaseRequests) setRequestsCount(j.purchaseRequests.length);
      })
      .catch(() => {});

    fetch('/api/marketplace/home')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { liveSessions?: LiveSessionBrief[] } | null) => {
        if (j?.liveSessions) setLiveRooms(j.liveSessions);
      })
      .catch(() => {});
  }, [user?.userId, user?.role]);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#eef3fb] flex flex-col items-center justify-center p-6 text-center">
        <DwadieGhanaLogo dark={false} />
        <p className="mt-4 max-w-md text-sm text-slate-600">
          Sign in to access your Dwadie Ghana Customer Dashboard, permanent Market ID, wallet balance, and live order tracking.
        </p>
        <button
          onClick={() => navigate('/login')}
          className="mt-5 rounded-xl bg-[#07193f] px-6 py-3 text-sm font-semibold text-white hover:bg-[#102a63]"
        >
          Sign In to Dashboard
        </button>
      </div>
    );
  }

  const handleActivateRequest = () => {
    setError('');
    setMessage('');
    setNav('ACTIVATE');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleLocationSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaId) {
      setError('Select Country, Region, City, and Area.');
      return;
    }
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/customer/location', {
        method: 'POST',
        body: JSON.stringify({ areaId, streetAddress }),
      });
      const data = (await res.json()) as {
        error?: string;
        location?: { area: string; city: string; covered: boolean; deliveryPoint?: { name: string; deliveryCode: string } | null };
      };
      if (!res.ok) {
        setError(data.error || 'Could not update location.');
        return;
      }
      setMessage(
        data.location?.covered && data.location.deliveryPoint
          ? `Location updated to ${data.location.area}, ${data.location.city}. Future orders will use ${data.location.deliveryPoint.name} (${data.location.deliveryPoint.deliveryCode}).`
          : `Location updated to ${data.location?.area}, ${data.location?.city}. Orders will kindly use Special Delivery while our office works to provide a Delivery Point in your area soon.`,
      );
      setEditingLocation(false);
      await refreshAuth();
    } finally {
      setBusy(false);
    }
  };

  const sym = settings?.currencySymbol || 'GH₵';
  const fee = Number(settings?.customerActivationFee || '5').toFixed(2);
  const walletBalance = Number(user.customerProfile?.walletBalance ?? '0');
  const initials =
    user.fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'C';

  const latestActiveOrder =
    orders.find((o) => o.status !== 'DELIVERY_COMPLETED' && o.status !== 'CANCELLED') || orders[0] || null;
  const primaryLive = liveRooms[0] || null;

  const sidebarItems = [
    { id: 'DASHBOARD', label: 'Dashboard', icon: Home, active: nav === 'DASHBOARD', action: () => setNav('DASHBOARD') },
    ...(!user.customerProfile?.isActivated && user.role === 'CUSTOMER' && activationFeeEnabled
      ? [{ id: 'ACTIVATE', label: 'Activate Account', icon: Lock, active: nav === 'ACTIVATE', action: () => setNav('ACTIVATE') }]
      : []),
    { id: 'ORDERS', label: 'My Orders', icon: ClipboardList, badge: orders.length || undefined, action: () => navigate('/orders') },
    { id: 'FUND_WALLET', label: 'Fund My Wallet', icon: Wallet, active: nav === 'FUND_WALLET', action: () => setNav('FUND_WALLET') },
    { id: 'WALLET', label: 'Wallet & Online Pay', icon: Wallet, action: () => navigate('/wallet') },
    { id: 'TRACKING', label: 'Live Tracking', icon: MapPin, action: () => navigate('/orders') },
    { id: 'LIVE', label: 'Video Calls & Live', icon: Video, badge: liveRooms.length || undefined, action: () => (primaryLive ? navigate(`/live/${primaryLive.id}`) : navigate('/?view=market')) },
    { id: 'MARKET', label: 'Browse Market', icon: Store, action: () => navigate('/?view=market') },
    { id: 'SETTINGS', label: 'Location & Profile', icon: Settings, active: nav === 'SETTINGS', action: () => { setNav('SETTINGS'); setEditingLocation(true); } },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate('/?view=market');
  };

  const stepIndexForStatus = (status: string): number => {
    if (status === 'DELIVERY_COMPLETED') return 3;
    if (status === 'READY_FOR_CUSTOMER_PICKUP' || status === 'OUT_FOR_DELIVERY' || status === 'IN_TRANSIT_TO_DELIVERY_POINT') return 2;
    if (status === 'AT_COLLECTION_CENTRE' || status === 'INSPECTION_PASSED' || status === 'AWAITING_TRADER_DELIVERY') return 1;
    return 0;
  };

  const activeStep = latestActiveOrder ? stepIndexForStatus(latestActiveOrder.status) : -1;

  return (
    <div className="min-h-screen bg-[#eef3fb] text-slate-900 flex flex-col">
      <div className="flex flex-1 min-h-0">
        {/* Desktop Navy Sidebar matching Image 1 */}
        <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#07193f] text-white">
          <button
            onClick={() => navigate('/?view=market')}
            className="px-5 pt-6 pb-5 text-left hover:opacity-95 transition-opacity"
          >
            <DwadieGhanaLogo dark />
          </button>

          <nav className="flex-1 space-y-1 px-3">
            {sidebarItems.map((item) => (
              <button
                key={item.id}
                onClick={item.action}
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                  item.active
                    ? 'bg-[#f5c418] text-[#07193f] font-bold shadow-sm'
                    : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      item.active ? 'bg-[#07193f] text-white' : 'bg-[#e53935] text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}

            <button
              onClick={async () => {
                await logout();
                navigate('/', true);
              }}
              className="mt-4 flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium text-blue-200/80 hover:bg-white/10 hover:text-white transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              Sign Out
            </button>
          </nav>

          <GhanaFlagWave tagline="Shop Local" subline="Support Ghana" />
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative z-10 flex w-64 flex-col bg-[#07193f] text-white">
              <div className="flex items-center justify-between px-5 pt-5 pb-4">
                <DwadieGhanaLogo dark />
                <button onClick={() => setMobileMenuOpen(false)} className="text-white/80 hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 px-3">
                {sidebarItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      item.action();
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-4 py-2.5 text-sm font-medium ${
                      item.active ? 'bg-[#f5c418] text-[#07193f] font-bold' : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {item.badge ? (
                      <span className="rounded-full bg-[#e53935] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                ))}
                <button
                  onClick={async () => {
                    await logout();
                    navigate('/', true);
                  }}
                  className="mt-4 flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-blue-200 hover:bg-white/10"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </button>
              </nav>
              <GhanaFlagWave tagline="Shop Local" subline="Support Ghana" />
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top White Search Header */}
          <header className="border-b border-slate-200/80 bg-white px-4 py-3 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <button
                  onClick={() => setMobileMenuOpen(true)}
                  className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-700"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <form onSubmit={handleSearch} className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search products, traders or services..."
                    className="w-full rounded-full border border-slate-200 bg-[#f4f7fc] pl-10 pr-4 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#07193f] focus:bg-white focus:outline-none"
                  />
                </form>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  onClick={() => {
                    setNav('SETTINGS');
                    setEditingLocation(true);
                  }}
                  className="hidden sm:inline-flex items-center gap-1 rounded-full border border-slate-200 bg-[#f8fafc] px-3 py-1.5 text-xs font-semibold text-[#07193f] hover:bg-slate-100"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#07193f]" />
                  {user.defaultDeliveryPoint?.name || 'Set Location'}
                </button>

                <NotificationBoxButton variant="light" />

                <button
                  onClick={() => setNav(nav === 'SETTINGS' ? 'DASHBOARD' : 'SETTINGS')}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#07193f] to-[#1e40af] text-xs font-bold text-white overflow-hidden border-2 border-[#f5c418]"
                  title={user.fullName}
                >
                  {user.avatarUrl ? (
                    <img src={user.avatarUrl} alt={user.fullName} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  ) : (
                    initials
                  )}
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 space-y-5 max-w-[1280px] w-full mx-auto">
            {message && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-[#07193f]">
                {message}
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {/* DWADIE GHANA Hero Banner (hidden during focused Activation flow) */}
            {nav !== 'ACTIVATE' && <DwadieGhanaHeroBanner compact />}

            {/* Structured Inline Account Activation Page */}
            {nav === 'ACTIVATE' && !user.customerProfile?.isActivated && activationFeeEnabled && (
              <CustomerActivationSection
                activationFee={fee}
                onBackToDashboard={() => {
                  setNav('DASHBOARD');
                  if (typeof window !== 'undefined' && (window.location.search.includes('activate=1') || window.location.pathname === '/activate')) {
                    window.history.replaceState({}, '', '/account');
                  }
                }}
                onActivated={() => {
                  setNav('DASHBOARD');
                  setMessage(
                    otpRequired
                      ? 'Account activated! Your delivery location and phone number are verified via SMS — you can now join live market rooms and place orders.'
                      : 'Account activated! You can now join live market rooms and place orders.',
                  );
                  if (typeof window !== 'undefined' && (window.location.search.includes('activate=1') || window.location.pathname === '/activate')) {
                    window.history.replaceState({}, '', '/account');
                  }
                }}
              />
            )}

            {nav === 'FUND_WALLET' && (
              <FundMyWalletSection
                title="Fund My Wallet"
                onBalanceUpdated={() => {
                  void refreshAuth();
                }}
              />
            )}

            {nav === 'DASHBOARD' && (
              <>
                {!user.customerProfile?.isActivated && activationFeeEnabled && (
                  <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-xs text-amber-950 shadow-xs">
                    <div className="space-y-0.5 max-w-2xl min-w-0">
                      <p className="font-display text-sm font-extrabold text-[#07193f]">
                        Complete Your Account Activation
                      </p>
                      <p className="leading-relaxed text-amber-900">
                        {otpRequired ? (
                          <>Confirm your <strong>delivery location</strong> and <strong>phone number</strong> (SMS verification), then pay the one-time activation fee ({sym} {fee}) to join live conversations, bargain, and place orders.</>
                        ) : (
                          <>Confirm your <strong>delivery location</strong> and pay the one-time activation fee ({sym} {fee}) to join live conversations, bargain, and place orders.</>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleActivateRequest}
                      className="w-full sm:w-auto shrink-0 rounded-xl bg-[#07193f] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#12337d] transition-colors text-center"
                    >
                      Activate Account
                    </button>
                  </section>
                )}

                {/* Profile Card + Wallet Balance Card */}
                <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-7 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <AvatarUploadField
                      variant="avatar"
                      value={user.avatarUrl}
                      initials={initials}
                      label={user.fullName}
                      busy={avatarBusy}
                      onChange={handleAvatarChange}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#07193f] truncate">
                          {user.fullName}
                        </h1>
                        {user.customerProfile?.isActivated && <ActivatedTag />}
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-slate-600">
                        Customer ID: <strong className="text-[#07193f]">{user.customerProfile?.marketId || 'Pending'}</strong>
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {user.customerProfile?.isActivated ? (
                          <ActivatedTag label="Activated Live Member" />
                        ) : activationFeeEnabled ? (
                          <button
                            onClick={handleActivateRequest}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-[#fef3c7] border border-[#f5c418] px-3 py-1.5 text-left text-xs font-bold leading-snug text-[#07193f] hover:bg-[#fde68a]"
                          >
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {otpRequired
                                ? `Complete Activation (Location, SMS & ${sym} ${fee})`
                                : `Complete Activation (${sym} ${fee})`}
                            </span>
                          </button>
                        ) : null}
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-600">
                          <Gift className="h-3 w-3 text-[#07193f]" />
                          Ref: {user.customerProfile?.referralCode || '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#e8effd] text-[#10388b]">
                        <Wallet className="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-500">Wallet Balance</p>
                        <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#07193f] tabular-nums">
                          {sym} {walletBalance.toFixed(2)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Fund at any Delivery Point with your ID
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => navigate('/wallet')}
                      className="w-full sm:w-auto shrink-0 rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#12337d] transition-colors text-center"
                    >
                      Top Up +
                    </button>
                  </div>
                </section>

                {/* 4 Action Cards Row matching Image 1 */}
                <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                  <button
                    onClick={() => navigate('/orders')}
                    className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-4 py-4 text-center shadow-sm hover:border-[#07193f]/40 transition-colors"
                  >
                    <ShoppingCart className="h-6 w-6 text-[#1d4ed8]" />
                    <span className="mt-2 text-xs sm:text-sm font-bold text-[#07193f]">My Orders</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">({orders.length})</span>
                  </button>

                  <button
                    onClick={() => navigate('/wallet')}
                    className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-4 py-4 text-center shadow-sm hover:border-[#07193f]/40 transition-colors"
                  >
                    <Wallet className="h-6 w-6 text-[#e53935]" />
                    <span className="mt-2 text-xs sm:text-sm font-bold text-[#07193f]">Funding Wallet</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">{sym} {walletBalance.toFixed(0)}</span>
                  </button>

                  <button
                    onClick={() => navigate('/orders')}
                    className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-4 py-4 text-center shadow-sm hover:border-[#07193f]/40 transition-colors"
                  >
                    <MapPin className="h-6 w-6 text-[#066e5e]" />
                    <span className="mt-2 text-xs sm:text-sm font-bold text-[#07193f]">Track Delivery</span>
                    <span className="text-xs text-slate-500">Live Status</span>
                  </button>

                  <button
                    onClick={() => (primaryLive ? navigate(`/live/${primaryLive.id}`) : navigate('/?view=market'))}
                    className="relative flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-4 py-4 text-center shadow-sm hover:border-[#07193f]/40 transition-colors"
                  >
                    {(liveRooms.length > 0 || requestsCount > 0) && (
                      <span className="absolute right-2.5 top-2.5 rounded-full bg-[#e53935] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {liveRooms.length || requestsCount}
                      </span>
                    )}
                    <Video className="h-6 w-6 text-[#1d4ed8]" />
                    <span className="mt-2 text-xs sm:text-sm font-bold text-[#07193f]">Messages &amp; Video</span>
                    <span className="text-xs text-slate-500">{liveRooms.length} live now</span>
                  </button>
                </section>

                {/* Live Delivery Tracking (Dark Navy) + My Recent Orders */}
                <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Dark Navy Live Delivery Tracking Card */}
                  <div className="lg:col-span-6 rounded-2xl bg-[#081b44] p-5 text-white shadow-sm flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-[#f5c418]" />
                        Live Delivery Tracking
                      </h2>
                      {latestActiveOrder && (
                        <span className="font-mono text-[11px] text-[#f5c418]">{latestActiveOrder.orderRef}</span>
                      )}
                    </div>

                    {latestActiveOrder ? (
                      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12 items-center">
                        <div className="sm:col-span-6 space-y-3 text-xs">
                          <div className="flex items-start gap-2.5">
                            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${activeStep >= 0 ? 'bg-emerald-500 text-white' : 'bg-white/15 text-white/60'}`}>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <p className="font-semibold text-white">Order Confirmed</p>
                              <p className="text-[11px] text-blue-200">{new Date(latestActiveOrder.createdAt).toLocaleDateString()}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2.5">
                            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${activeStep >= 1 ? 'bg-emerald-500 text-white' : 'bg-white/15 text-white/60'}`}>
                              <Package className="h-3 w-3" />
                            </span>
                            <div>
                              <p className="font-semibold text-white">Collection Check</p>
                              <p className="text-[11px] text-blue-200">Weight &amp; quality inspection</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2.5">
                            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${activeStep >= 2 ? 'bg-[#f5c418] text-[#07193f]' : 'bg-white/15 text-white/60'}`}>
                              <Truck className="h-3 w-3" />
                            </span>
                            <div>
                              <p className={`font-semibold ${activeStep >= 2 ? 'text-[#f5c418]' : 'text-blue-100'}`}>
                                {latestActiveOrder.status.replace(/_/g, ' ')}
                              </p>
                              <p className="text-[11px] text-blue-200">
                                {latestActiveOrder.snapshotDeliveryName || 'Delivery Point'}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="sm:col-span-6 rounded-xl bg-white/10 border border-white/15 p-4 text-center">
                          <MapPin className="mx-auto h-7 w-7 text-[#f5c418]" />
                          <p className="mt-2 text-xs font-bold text-white">
                            {latestActiveOrder.snapshotDeliveryCode || 'Delivery Hub'}
                          </p>
                          <p className="mt-1 text-[11px] text-blue-200 leading-relaxed">
                            Live GPS markers appear automatically once a rider sends verified location pings.
                          </p>
                          <button
                            onClick={() => navigate('/orders')}
                            className="mt-3 w-full rounded-lg bg-[#f5c418] py-1.5 text-xs font-bold text-[#07193f] hover:bg-[#e5b512]"
                          >
                            View Pickup PIN
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 rounded-xl bg-white/10 border border-white/15 p-6 text-center">
                        <Truck className="mx-auto h-7 w-7 text-[#f5c418]" />
                        <p className="mt-2 text-sm font-semibold text-white">No active deliveries yet</p>
                        <p className="mt-1 text-xs text-blue-200">
                          When you order from a live trader, step-by-step inspection and delivery tracking appear here.
                        </p>
                        <button
                          onClick={() => navigate('/?view=market')}
                          className="mt-3 rounded-lg bg-[#f5c418] px-4 py-1.5 text-xs font-bold text-[#07193f]"
                        >
                          Browse Marketplace
                        </button>
                      </div>
                    )}
                  </div>

                  {/* My Recent Orders White Card */}
                  <div className="lg:col-span-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <h2 className="font-display text-base font-bold text-[#07193f] flex items-center gap-2">
                        <ShoppingBag className="h-4 w-4 text-[#f5c418]" />
                        My Recent Orders
                      </h2>
                      <button onClick={() => navigate('/orders')} className="text-xs font-bold text-[#1d4ed8] hover:underline">
                        View All →
                      </button>
                    </div>

                    {orders.length === 0 ? (
                      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#f8fafc] py-10 text-center px-4">
                        <ShoppingBag className="h-7 w-7 text-slate-300" />
                        <p className="mt-2 text-xs font-medium text-slate-600">You haven&apos;t placed an order yet.</p>
                        <button
                          onClick={() => navigate('/?view=market')}
                          className="mt-3 rounded-lg bg-[#07193f] px-4 py-1.5 text-xs font-semibold text-white"
                        >
                          Explore Live Shops
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {orders.slice(0, 3).map((ord) => {
                          const firstItem = ord.subOrders?.[0]?.items?.[0];
                          return (
                            <button
                              key={ord.id}
                              onClick={() => navigate('/orders')}
                              className="rounded-xl border border-slate-200/90 bg-[#f8fafc] p-3 text-left hover:border-[#07193f]/40 transition-colors"
                            >
                              <div className="flex h-16 items-center justify-center rounded-lg bg-white border border-slate-100">
                                <Package className="h-7 w-7 text-[#07193f]/40" />
                              </div>
                              <p className="mt-2 truncate text-xs font-semibold text-slate-800">
                                {firstItem?.productName || ord.orderRef}
                              </p>
                              <p className="mt-0.5 font-mono text-xs font-bold text-[#07193f] tabular-nums">
                                {sym} {Number(ord.totalPayableAmount).toFixed(2)}
                              </p>
                              <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#066e5e]">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                {ord.status.replace(/_/g, ' ')}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* Quick Access + Promo Card Row */}
                <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <h2 className="font-display text-sm font-bold text-[#07193f] mb-3">Quick Access</h2>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <button
                        onClick={() => navigate('/?view=market')}
                        className="flex flex-col items-center rounded-xl bg-[#eff4ff] px-3 py-3.5 text-center hover:bg-[#e1ebff] transition-colors"
                      >
                        <ShoppingBag className="h-5 w-5 text-[#1d4ed8]" />
                        <span className="mt-1.5 text-[11px] font-bold text-[#07193f]">Browse Market</span>
                      </button>
                      <button
                        onClick={() => navigate('/wallet')}
                        className="flex flex-col items-center rounded-xl bg-[#fef9e7] px-3 py-3.5 text-center hover:bg-[#fdf1c7] transition-colors"
                      >
                        <Wallet className="h-5 w-5 text-[#b45309]" />
                        <span className="mt-1.5 text-[11px] font-bold text-[#07193f]">Fund Balance</span>
                      </button>
                      <button
                        onClick={() => navigate('/orders')}
                        className="flex flex-col items-center rounded-xl bg-[#eefbf7] px-3 py-3.5 text-center hover:bg-[#d8f6ec] transition-colors"
                      >
                        <HelpCircle className="h-5 w-5 text-[#066e5e]" />
                        <span className="mt-1.5 text-[11px] font-bold text-[#07193f]">Orders &amp; PIN</span>
                      </button>
                      <button
                        onClick={() => (primaryLive ? navigate(`/live/${primaryLive.id}`) : navigate('/?view=market'))}
                        className="flex flex-col items-center rounded-xl bg-[#f3efff] px-3 py-3.5 text-center hover:bg-[#e6ddff] transition-colors"
                      >
                        <MessageSquare className="h-5 w-5 text-[#5b2fc2]" />
                        <span className="mt-1.5 text-[11px] font-bold text-[#07193f]">Join Live Room</span>
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-5 relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#006b3f] via-[#048850] to-[#f5c418] p-5 text-white shadow-sm flex flex-col justify-between">
                    <div>
                      <p className="font-display text-lg font-extrabold tracking-tight">
                        DWADIE <span className="text-[#fde047]">GHANA</span>
                      </p>
                      <p className="mt-1 text-xl font-bold leading-tight">
                        Shop Smart,<br />Live Better!
                      </p>
                    </div>
                    <button
                      onClick={() => navigate('/?view=market')}
                      className="mt-4 w-fit rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#12337d]"
                    >
                      Explore Live Shops →
                    </button>
                  </div>
                </section>

                <DwadieCompanyShareCard
                  accountType="CUSTOMER"
                  referralCode={user.customerProfile?.referralCode}
                  currencySymbol={sym}
                />
              </>
            )}

            {/* Location & Profile Settings View */}
            {nav === 'SETTINGS' && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-5">
                <AvatarUploadField
                  variant="form"
                  value={user.avatarUrl}
                  initials={initials}
                  label="Profile Picture"
                  helperText="Visible on your customer account · JPG, PNG, or WebP"
                  busy={avatarBusy}
                  onChange={handleAvatarChange}
                />
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#07193f] flex items-center gap-2">
                      <MapPin className="h-5 w-5 text-[#066e5e]" />
                      My Location &amp; Default Delivery Point
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Relocating updates your default delivery point for future orders only. Existing orders keep their frozen original snapshot.
                    </p>
                  </div>
                  <button
                    onClick={() => setEditingLocation(!editingLocation)}
                    className="rounded-xl bg-[#07193f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#12337d]"
                  >
                    {editingLocation ? 'Hide Form' : 'Change Location'}
                  </button>
                </div>

                <div className="rounded-xl bg-[#eef3fb] p-4 text-sm">
                  <p className="font-bold text-[#07193f]">
                    {user.defaultDeliveryPoint
                      ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
                      : 'Special Delivery Area — No Delivery Point Registered Yet'}
                  </p>
                  {user.defaultDeliveryPoint ? (
                    <p className="mt-1 text-xs text-slate-600">
                      {user.defaultDeliveryPoint.streetAddress} · Hours: {user.defaultDeliveryPoint.operatingHours}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs leading-relaxed text-amber-900">
                      Your orders will kindly use <strong>Special Delivery</strong> for now. Rest assured, our office will soon provide a Delivery Point in your area — and you can update your location anytime here.
                    </p>
                  )}
                </div>

                {editingLocation && (
                  <form onSubmit={handleLocationSave} className="space-y-4">
                    <DynamicLocationSelect
                      valueAreaId={areaId}
                      onChangeArea={(id, isCov, name, code) => {
                        setAreaId(id);
                        setCovered(isCov);
                        setPreviewDp(name && code ? `${name} (${code})` : '');
                      }}
                    />
                    {areaId && (
                      covered ? (
                        <p className="text-xs font-medium text-emerald-700">
                          New default delivery point: {previewDp}
                        </p>
                      ) : (
                        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                          <strong>Special Delivery Notice:</strong> This area does not yet have a registered Delivery Point. Orders will kindly use Special Delivery while our office works to open a Delivery Point soon. You can update your location again anytime.
                        </p>
                      )
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Street / Residential Address</label>
                      <input
                        type="text"
                        value={streetAddress}
                        onChange={(e) => setStreetAddress(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#07193f] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#07193f] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#12337d] disabled:opacity-60"
                    >
                      {busy ? 'Saving...' : 'Save New Location'}
                    </button>
                  </form>
                )}
              </section>
            )}

            {nav === 'SETTINGS' && <WhatsAppVerificationCard />}
            {nav === 'SETTINGS' && <DeleteAccountSection />}
          </main>

          <DwadieTrustFooter hideCustomerCareDetails={nav === 'DASHBOARD'} />
        </div>
      </div>
    </div>
  );
}
