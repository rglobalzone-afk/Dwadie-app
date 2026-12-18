import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, Phone, ShoppingBag, Store, User } from 'lucide-react';
import { saveSessionToken, signInWithGoogle } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DynamicLocationSelect } from '../components/DynamicLocationSelect.tsx';
import type { CategoryRecord } from '../types.ts';

type Mode = 'LOGIN' | 'REGISTER_CUSTOMER' | 'REGISTER_TRADER';

export function MarketplaceLoginPage() {
  const { settings, refreshAuth } = useAuth();
  const [mode, setMode] = useState<Mode>('LOGIN');
  const [categories, setCategories] = useState<CategoryRecord[]>([]);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [areaId, setAreaId] = useState('');
  const [areaCovered, setAreaCovered] = useState(true);
  const [assignedDpPreview, setAssignedDpPreview] = useState<string>('');
  const [streetAddress, setStreetAddress] = useState('');
  const [referralCode, setReferralCode] = useState('');

  // Trader fields
  const [businessName, setBusinessName] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [idDocRef, setIdDocRef] = useState('');
  const [businessRegRef, setBusinessRegRef] = useState('');

  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    fetch('/api/categories')
      .then((r) => r.json())
      .then((data: { categories: CategoryRecord[] }) => {
        setCategories(data.categories || []);
        if (data.categories?.[0]) setCategoryId(data.categories[0].id);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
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
          body: JSON.stringify({ fullName, email, phone, password, areaId, streetAddress, referralCode }),
        });
      } else {
        if (!areaId) {
          setError('Please select your business operating location.');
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
            businessAddress,
            categoryId: categoryId || undefined,
            areaId,
            idDocumentRef: idDocRef,
            businessRegRef,
            referralCode,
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
          setError(`${data.error || 'An account with this email already exists.'} Switch to Sign In to access your account.`);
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
        navigate('/account', true);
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
    <div className="min-h-screen bg-[#f4f2fa] text-slate-900 flex flex-col justify-between px-4 py-8">
      <div className="mx-auto w-full max-w-5xl flex items-center justify-between">
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-violet-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Marketplace
        </button>
        <div className="flex items-center gap-4 text-xs text-slate-500">
          <button onClick={() => navigate('/ops/login')} className="hover:text-violet-700">
            Facility Ops Login
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-xl my-auto py-8">
        <div className="rounded-2xl border border-violet-100 bg-white p-8 shadow-sm">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-700 text-white mb-3">
              {mode === 'REGISTER_TRADER' ? <Store className="h-7 w-7" /> : <ShoppingBag className="h-7 w-7" />}
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              {settings?.brandName || 'Dwadie'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {mode === 'LOGIN'
                ? 'Sign in to shop live markets or manage your store'
                : mode === 'REGISTER_CUSTOMER'
                  ? 'Create a customer account and receive a permanent Market ID'
                  : 'Apply as a verified trader (reviewed before selling privileges unlock)'}
            </p>
          </div>

          <div className="mb-6 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => { setMode('LOGIN'); setError(''); }}
              className={`rounded-md py-2 text-xs font-medium transition-colors ${mode === 'LOGIN' ? 'bg-white text-violet-800 shadow-sm' : 'text-slate-600'}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('REGISTER_CUSTOMER'); setError(''); }}
              className={`rounded-md py-2 text-xs font-medium transition-colors ${mode === 'REGISTER_CUSTOMER' ? 'bg-white text-violet-800 shadow-sm' : 'text-slate-600'}`}
            >
              New Customer
            </button>
            <button
              type="button"
              onClick={() => { setMode('REGISTER_TRADER'); setError(''); }}
              className={`rounded-md py-2 text-xs font-medium transition-colors ${mode === 'REGISTER_TRADER' ? 'bg-white text-violet-800 shadow-sm' : 'text-slate-600'}`}
            >
              Sell as Trader
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'LOGIN' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Phone Number or Email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +233..."
                    className="w-full rounded-lg border border-slate-200 pl-10 pr-3 py-2.5 text-sm focus:border-violet-600 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <>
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
                    <label className="mb-1 block text-xs font-medium text-slate-700">Phone Number</label>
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
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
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
                        <label className="mb-1 block text-xs font-medium text-slate-700">Ghana Card / ID Reference</label>
                        <input
                          type="text"
                          value={idDocRef}
                          onChange={(e) => setIdDocRef(e.target.value)}
                          placeholder="GHA-XXXXXXXXX-X"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Business Reg. Ref (optional)</label>
                        <input
                          type="text"
                          value={businessRegRef}
                          onChange={(e) => setBusinessRegRef(e.target.value)}
                          placeholder="BN-XXXXXXX"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-semibold text-slate-800">
                    {mode === 'REGISTER_TRADER' ? 'Operating Location' : 'Registered Location (Dynamic Database)'}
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
                    <p className={`mt-2 text-xs ${areaCovered ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {areaCovered
                        ? `Auto-assigned default delivery point: ${assignedDpPreview}`
                        : 'This area is not yet covered by an active delivery point.'}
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
              className="w-full rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60 transition-colors"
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
