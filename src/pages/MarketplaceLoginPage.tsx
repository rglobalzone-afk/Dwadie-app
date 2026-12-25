import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, Phone, ShoppingBag, Store, Truck, User } from 'lucide-react';
import { saveSessionToken, signInWithGoogle } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DynamicLocationSelect } from '../components/DynamicLocationSelect.tsx';
import { DwadieGhanaLogo } from '../components/DwadieGhanaBrand.tsx';
import { AvatarUploadField } from '../components/AvatarUploadField.tsx';
import type { CategoryRecord } from '../types.ts';

type Mode = 'LOGIN' | 'REGISTER_CUSTOMER' | 'REGISTER_TRADER';

function readModeFromQuery(): Mode {
  if (typeof window === 'undefined') return 'LOGIN';
  const param = new URLSearchParams(window.location.search).get('mode');
  if (param === 'register-customer' || param === 'customer') return 'REGISTER_CUSTOMER';
  if (param === 'register-trader' || param === 'trader') return 'REGISTER_TRADER';
  return 'LOGIN';
}

function readReasonFromQuery(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('reason') || '';
}

function readRefFromQuery(): string {
  if (typeof window === 'undefined') return '';
  return (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase();
}

export function MarketplaceLoginPage() {
  const { settings, refreshAuth } = useAuth();
  const [mode, setMode] = useState<Mode>(() => readModeFromQuery());
  const [reason, setReason] = useState<string>(() => readReasonFromQuery());
  const [categories, setCategories] = useState<CategoryRecord[]>([]);

  useEffect(() => {
    const sync = () => {
      setMode(readModeFromQuery());
      setReason(readReasonFromQuery());
      const nextRef = readRefFromQuery();
      if (nextRef) setReferralCode(nextRef);
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [areaId, setAreaId] = useState('');
  const [areaCovered, setAreaCovered] = useState(true);
  const [assignedDpPreview, setAssignedDpPreview] = useState<string>('');
  const [streetAddress, setStreetAddress] = useState('');
  const [referralCode, setReferralCode] = useState(() => readRefFromQuery());

  // Trader fields
  const [businessName, setBusinessName] = useState('');
  const [marketLocation, setMarketLocation] = useState('');
  const [marketCorner, setMarketCorner] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [shopDescription, setShopDescription] = useState('');
  const [stallLandmark, setStallLandmark] = useState('');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);

  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadCategories = async (attempt = 0) => {
      try {
        const r = await fetch('/api/categories', {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const contentType = r.headers.get('content-type') || '';
        if (!r.ok || !contentType.includes('application/json')) {
          throw new Error(`HTTP ${r.status}`);
        }
        const data = (await r.json()) as { categories?: CategoryRecord[] } | null;
        if (!active) return;
        const list = Array.isArray(data?.categories) ? data.categories : [];
        setCategories(list);
        if (list[0]) setCategoryId(list[0].id);
      } catch {
        if (active && attempt < 1) {
          window.setTimeout(() => {
            if (active) void loadCategories(attempt + 1);
          }, 800);
        }
      }
    };
    void loadCategories(0);
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      let res: Response;
      if (mode === 'LOGIN') {
        res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ identifier, password }),
        });
      } else if (mode === 'REGISTER_CUSTOMER') {
        if (!areaId) {
          setError('Please select your Country, Region, City, and Area.');
          setBusy(false);
          return;
        }
        res = await fetch('/api/auth/register/customer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            fullName,
            email,
            phone,
            password,
            areaId,
            streetAddress,
            referralCode,
            avatarUrl: avatarDataUrl || undefined,
          }),
        });
      } else {
        if (!areaId) {
          setError('Please select your business operating location.');
          setBusy(false);
          return;
        }
        if (!marketLocation.trim() || !marketCorner.trim()) {
          setError('Enter both your Market Location (e.g. Mokola) and Known Area / Corner (e.g. Bookshop).');
          setBusy(false);
          return;
        }
        res = await fetch('/api/auth/register/trader', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            fullName,
            email,
            phone,
            password,
            businessName,
            marketLocation: marketLocation.trim(),
            marketCorner: marketCorner.trim(),
            businessAddress: stallLandmark.trim()
              ? `${businessAddress.trim()} (Landmark: ${stallLandmark.trim()})`
              : businessAddress.trim(),
            description: shopDescription.trim() || undefined,
            categoryId: categoryId || undefined,
            areaId,
            referralCode,
            avatarUrl: avatarDataUrl || undefined,
          }),
        });
      }

      const data = (await res.json()) as {
        error?: string;
        sessionToken?: string;
        user?: { role: string };
      };
      if (!res.ok) {
        if (res.status === 409 && mode !== 'LOGIN') {
          setError(`${data.error || 'An account with these details already exists.'} Switch to Sign In to access your account.`);
        } else {
          setError(data.error || 'Request failed.');
        }
        return;
      }
      if (data.sessionToken) {
        saveSessionToken(data.sessionToken);
      }
      await refreshAuth();
      if (mode === 'REGISTER_TRADER' || data.user?.role === 'TRADER') {
        navigate('/trader', true);
      } else if (mode === 'REGISTER_CUSTOMER') {
        navigate('/account?activate=1', true);
      } else {
        navigate('/', true);
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/google-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ idToken, portal: 'MARKETPLACE', areaId: areaId || undefined }),
      });
      const data = (await res.json()) as { error?: string; sessionToken?: string; user?: { role: string } };
      if (!res.ok) {
        setError(data.error || 'Google sign-in failed.');
        return;
      }
      if (data.sessionToken) {
        saveSessionToken(data.sessionToken);
      }
      await refreshAuth();
      navigate(data.user?.role === 'TRADER' ? '/trader' : '/', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col justify-between px-4 py-8">
      <div className="mx-auto w-full max-w-5xl flex items-center justify-between">
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#07193f]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Marketplace
        </button>
      </div>

      <div className="mx-auto w-full max-w-xl my-auto py-8">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm">
          <div className="flex flex-col items-center text-center mb-6">
            <DwadieGhanaLogo dark={false} />
            <div className="mt-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#07193f] text-[#f5c418]">
              {mode === 'REGISTER_TRADER' ? <Store className="h-6 w-6" /> : <ShoppingBag className="h-6 w-6" />}
            </div>
            <h1 className="mt-3 font-display text-2xl font-extrabold text-[#07193f]">
              {mode === 'LOGIN'
                ? 'Welcome Back'
                : mode === 'REGISTER_CUSTOMER'
                  ? 'Join as a Customer'
                  : 'Apply as a Trader'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {mode === 'LOGIN'
                ? 'Sign in to shop live markets or manage your store'
                : mode === 'REGISTER_CUSTOMER'
                  ? 'Create a customer account and receive a permanent Market ID'
                  : 'Apply as a verified trader (reviewed before selling privileges unlock)'}
            </p>
          </div>

          <div className="mb-6 grid grid-cols-3 gap-1 rounded-xl bg-[#eef3fb] p-1">
            <button
              type="button"
              onClick={() => { setMode('LOGIN'); setError(''); }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${mode === 'LOGIN' ? 'bg-[#07193f] text-white shadow-sm' : 'text-slate-600 hover:text-[#07193f]'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('REGISTER_CUSTOMER'); setError(''); }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${mode === 'REGISTER_CUSTOMER' ? 'bg-[#07193f] text-white shadow-sm' : 'text-slate-600 hover:text-[#07193f]'}`}
            >
              New Customer
            </button>
            <button
              type="button"
              onClick={() => { setMode('REGISTER_TRADER'); setError(''); }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${mode === 'REGISTER_TRADER' ? 'bg-[#07193f] text-white shadow-sm' : 'text-slate-600 hover:text-[#07193f]'}`}
            >
              Sell as Trader
            </button>
          </div>

          {reason === 'join-live' && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
              <strong className="font-bold">2 quick steps to join the live conversation:</strong>{' '}
              (1) Register below as a <strong>Customer</strong> or choose <strong>Sell as Trader</strong>, then (2) complete{' '}
              <strong>Account Activation</strong> by confirming your delivery location and WhatsApp number.
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'LOGIN' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email / WhatsApp</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +233 24 000 0000"
                    className="w-full rounded-lg border border-slate-200 pl-10 pr-3 py-2.5 text-sm focus:border-violet-600 focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">Enter your email address or WhatsApp number with your password below.</p>
              </div>
            ) : (
              <>
                <AvatarUploadField
                  variant="form"
                  value={avatarDataUrl}
                  initials={(mode === 'REGISTER_TRADER' ? businessName || fullName : fullName)
                    .split(/\s+/)
                    .filter(Boolean)
                    .map((w) => w[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()}
                  label={mode === 'REGISTER_TRADER' ? 'Profile / Shop Photo (optional)' : 'Profile Picture (optional)'}
                  helperText={
                    mode === 'REGISTER_TRADER'
                      ? 'Shown on your storefront and live room · JPG, PNG, or WebP'
                      : 'Shown on your customer profile · JPG, PNG, or WebP'
                  }
                  busy={busy}
                  onChange={(next) => setAvatarDataUrl(next)}
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Enter your full name"
                        className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">WhatsApp / Phone Number</label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+233 24 000 0000"
                        className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">Ghana (+233) &amp; international numbers accepted</p>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Email Address <span className="font-normal text-slate-400">(optional — leave blank to use WhatsApp only)</span>
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com (optional)"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                  />
                </div>

                {mode === 'REGISTER_TRADER' && (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Business / Shop Name</label>
                        <input
                          type="text"
                          required
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder="Your shop or business name"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
                        <select
                          value={categoryId}
                          onChange={(e) => setCategoryId(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Market Location</label>
                        <input
                          type="text"
                          required
                          value={marketLocation}
                          onChange={(e) => setMarketLocation(e.target.value)}
                          placeholder="e.g. Mokola, Kejetia, Madina"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Known Area / Corner</label>
                        <input
                          type="text"
                          required
                          value={marketCorner}
                          onChange={(e) => setMarketCorner(e.target.value)}
                          placeholder="e.g. Bookshop, Lane 3, Rawlings Park"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                    </div>
                    <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] leading-relaxed text-emerald-900">
                      Each trader receives a unique stall tag counted per market location with the shortened market code (for example,{' '}
                      <strong className="font-mono">AB-01-MK</strong> in Mokola, then{' '}
                      <strong className="font-mono">GK-02-MK</strong>) so the Khaya Assistant can quickly locate your stall for pickups.
                    </p>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">Shop / Stall Street Address</label>
                      <input
                        type="text"
                        required
                        value={businessAddress}
                        onChange={(e) => setBusinessAddress(e.target.value)}
                        placeholder="Stall 12, Makola Market Road"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Nearest Landmark (optional)</label>
                        <input
                          type="text"
                          value={stallLandmark}
                          onChange={(e) => setStallLandmark(e.target.value)}
                          placeholder="e.g. Opposite the blue kiosk"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">What Do You Sell? (optional)</label>
                        <input
                          type="text"
                          value={shopDescription}
                          onChange={(e) => setShopDescription(e.target.value)}
                          placeholder="e.g. Fresh tomatoes, fabrics, shoes"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-semibold text-slate-800">
                    {mode === 'REGISTER_TRADER'
                      ? 'Business Region, City & Area'
                      : 'Your Region, City & Area'}
                  </p>
                  <DynamicLocationSelect
                    valueAreaId={areaId}
                    onChangeArea={(id, covered, dpName, dpCode) => {
                      setAreaId(id);
                      setAreaCovered(covered);
                      setAssignedDpPreview(dpName && dpCode ? `${dpName} (${dpCode})` : '');
                    }}
                  />
                  {areaId && mode === 'REGISTER_CUSTOMER' && (
                    areaCovered ? (
                      <p className="mt-2 text-xs font-medium text-emerald-700">
                        Auto-assigned default delivery point: {assignedDpPreview}
                      </p>
                    ) : (
                      <div className="mt-2.5 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                        <Truck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <div>
                          <p className="font-bold">Special Delivery Notice</p>
                          <p className="mt-0.5">
                            Your selected area does not yet have a registered Delivery Point, so orders will kindly be arranged as{' '}
                            <strong>Special Delivery</strong>. You can still register now and update your location anytime later — our office is working to open a Delivery Point in your area soon!
                          </p>
                        </div>
                      </div>
                    )
                  )}
                  {areaId && mode === 'REGISTER_TRADER' && (
                    <p className={`mt-2 text-xs ${areaCovered ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {areaCovered
                        ? `Service zone covered (${assignedDpPreview}).`
                        : 'Region saved — pickup hubs in this area will unlock as Dwadie expands.'}
                    </p>
                  )}
                  {mode === 'REGISTER_CUSTOMER' && (
                    <div className="mt-3">
                      <label className="mb-1 block text-xs font-medium text-slate-700">Street / Residential Address</label>
                      <input
                        type="text"
                        value={streetAddress}
                        onChange={(e) => setStreetAddress(e.target.value)}
                        placeholder="House 8, Ring Road Lane"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Referral Code (optional)</label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder={mode === 'REGISTER_TRADER' ? 'TR-001-XXXX' : 'CR-001-XXXX'}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={mode === 'LOGIN' ? 1 : 6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-slate-200 pl-10 pr-10 py-2.5 text-sm focus:border-violet-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-2.5 text-slate-400"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#f5c418] px-4 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors"
            >
              {busy
                ? 'Please wait...'
                : mode === 'LOGIN'
                  ? 'Sign In'
                  : mode === 'REGISTER_CUSTOMER'
                    ? 'Create Customer Account'
                    : 'Submit Trader Application'}
            </button>
          </form>

          {mode === 'LOGIN' && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                <div className="h-px flex-1 bg-slate-200" />
                <span>or continue with</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={busy}
                className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Continue with Google
              </button>
            </>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-slate-500">
        {settings?.brandName || 'Dwadie'} · {settings?.tagline || 'Trade. Connect. Discover.'}
      </p>
    </div>
  );
}
