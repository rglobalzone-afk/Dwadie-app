import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, HelpCircle, KeyRound, Lock, Mail, Phone, ShoppingBag, Store, Truck, User } from 'lucide-react';
import { saveSessionToken, signInWithGoogle } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DynamicLocationSelect } from '../components/DynamicLocationSelect.tsx';
import { CustomerCareContactCard } from '../components/CustomerCareContactCard.tsx';
import { DwadieGhanaLogo } from '../components/DwadieGhanaBrand.tsx';
import { AvatarUploadField } from '../components/AvatarUploadField.tsx';
import type { AuthUser, CategoryRecord } from '../types.ts';

type Mode = 'LOGIN' | 'REGISTER_CUSTOMER' | 'REGISTER_TRADER' | 'FORGOT_PASSWORD';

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
  const { user, settings, setAuthUser, refreshAuth, logout } = useAuth();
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
  const [authSuccess, setAuthSuccess] = useState('');

  // Forgot password state
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetContactNote, setResetContactNote] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [otpConfigured, setOtpConfigured] = useState<boolean | null>(null);
  const [helpSent, setHelpSent] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [requestingHelp, setRequestingHelp] = useState(false);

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

  const readJsonSafe = async <T,>(res: Response): Promise<T | null> => {
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    try {
      return (await res.json()) as T;
    } catch {
      return null;
    }
  };

  const openForgotPassword = () => {
    setMode('FORGOT_PASSWORD');
    setError('');
    setResetMessage('');
    setResetCode('');
    setNewPassword('');
    setConfirmNewPassword('');
    setResetContactNote('');
    setOtpConfigured(null);
    setHelpSent(false);
    setResetDone(false);
  };

  const handleSendResetCode = async () => {
    const id = identifier.trim();
    if (id.length < 3) {
      setError('Enter your registered email address, phone number, or Market ID first.');
      return;
    }
    setError('');
    setResetMessage('');
    setSendingReset(true);
    try {
      const res = await fetch('/api/auth/forgot-password/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier: id }),
      });
      const data = await readJsonSafe<{ error?: string; message?: string; otpConfigured?: boolean }>(res);
      if (!res.ok) {
        setError(data?.error || `Could not send reset code (HTTP ${res.status}).`);
        return;
      }
      setOtpConfigured(typeof data?.otpConfigured === 'boolean' ? data.otpConfigured : null);
      setResetMessage(
        data?.message ||
          'If your account matches, a 6-digit reset code has been sent via SMS to your phone number.',
      );
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleRequestResetHelp = async () => {
    const id = identifier.trim();
    if (id.length < 3) {
      setError('Enter your registered email address, phone number, or Market ID first.');
      return;
    }
    setError('');
    setResetMessage('');
    setRequestingHelp(true);
    try {
      const res = await fetch('/api/auth/forgot-password/request-help', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          identifier: id,
          contactNote: resetContactNote.trim() || undefined,
        }),
      });
      const data = await readJsonSafe<{ error?: string; message?: string }>(res);
      if (!res.ok) {
        setError(data?.error || `Could not submit reset request (HTTP ${res.status}).`);
        return;
      }
      setHelpSent(true);
      setResetMessage(
        data?.message ||
          'If your account exists, Dwadie Head Admin has been notified to issue you a 6-digit reset code.',
      );
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setRequestingHelp(false);
    }
  };

  const handleVerifyPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = identifier.trim();
    const code = resetCode.trim();
    if (id.length < 3) {
      setError('Enter your registered email address, phone number, or Market ID.');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit reset code.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setError('');
    setResetMessage('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier: id, code, newPassword }),
      });
      const data = await readJsonSafe<{ error?: string; message?: string }>(res);
      if (!res.ok) {
        setError(data?.error || `Could not reset password (HTTP ${res.status}).`);
        return;
      }
      setResetDone(true);
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setResetMessage(data?.message || 'Your password has been updated. You can sign in now.');
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'FORGOT_PASSWORD') return;
    setError('');
    setBusy(true);
    try {
      let res: Response;
      if (mode === 'LOGIN') {
        res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ identifier: identifier.trim(), password }),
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
            fullName: fullName.trim(),
            email: email.trim(),
            phone: phone.trim(),
            password,
            areaId,
            streetAddress: streetAddress.trim(),
            referralCode: referralCode.trim(),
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
            fullName: fullName.trim(),
            email: email.trim(),
            phone: phone.trim(),
            password,
            businessName: businessName.trim(),
            marketLocation: marketLocation.trim(),
            marketCorner: marketCorner.trim(),
            businessAddress: stallLandmark.trim()
              ? `${businessAddress.trim()} (Landmark: ${stallLandmark.trim()})`
              : businessAddress.trim(),
            description: shopDescription.trim() || undefined,
            categoryId: categoryId || undefined,
            areaId,
            referralCode: referralCode.trim(),
            avatarUrl: avatarDataUrl || undefined,
          }),
        });
      }

      const data = await readJsonSafe<{
        error?: string;
        sessionToken?: string;
        user?: AuthUser;
      }>(res);
      if (!res.ok) {
        if (!data) {
          setError(`Server returned an unexpected response (HTTP ${res.status}). Please refresh and try again.`);
        } else if (res.status === 409 && mode !== 'LOGIN') {
          setError(`${data.error || 'An account with these details already exists.'} Switch to Sign In to access your account.`);
        } else {
          setError(data.error || `Request failed (HTTP ${res.status}).`);
        }
        return;
      }
      if (!data) {
        setError('Server returned an unexpected empty response. Please try again.');
        return;
      }
      if (data.sessionToken) {
        saveSessionToken(data.sessionToken);
      }
      const signedInUser = data.user ?? (await refreshAuth());
      if (data.user) {
        setAuthUser(data.user);
      }
      try {
        window.sessionStorage.setItem('dwadie_entered_market', '1');
      } catch {
        // ignore storage errors
      }
      const role = signedInUser?.role;
      const target =
        mode === 'REGISTER_TRADER' || role === 'TRADER'
          ? '/trader'
          : mode === 'REGISTER_CUSTOMER'
            ? '/account?activate=1'
            : role === 'MAIN_HEAD_ADMIN'
              ? '/admin'
              : role === 'REGIONAL_MANAGER'
                ? '/regional'
                : role === 'COLLECTION_POINT_ADMIN' || role === 'DELIVERY_POINT_ADMIN'
                  ? '/ops'
                  : '/account';
      const label =
        target === '/trader'
          ? 'Trader Studio'
          : target === '/account?activate=1'
            ? 'Account Activation'
            : 'your account';
      setAuthSuccess(`Welcome${signedInUser?.fullName ? `, ${signedInUser.fullName.split(' ')[0]}` : ''}! Opening ${label}...`);
      navigate(target, true);
    } catch (err) {
      setError(
        err instanceof Error && err.message && !/failed to fetch/i.test(err.message)
          ? err.message
          : 'Network error. Please check your connection and try again.',
      );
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
      const data = await readJsonSafe<{ error?: string; sessionToken?: string; user?: AuthUser }>(res);
      if (!res.ok) {
        setError(data?.error || `Google sign-in failed (HTTP ${res.status}).`);
        return;
      }
      if (!data) {
        setError('Google sign-in received an unexpected response. Please try again.');
        return;
      }
      if (data.sessionToken) {
        saveSessionToken(data.sessionToken);
      }
      const signedInUser = data.user ?? (await refreshAuth());
      if (data.user) {
        setAuthUser(data.user);
      }
      try {
        window.sessionStorage.setItem('dwadie_entered_market', '1');
      } catch {
        // ignore storage errors
      }
      const role = signedInUser?.role;
      const target =
        role === 'TRADER'
          ? '/trader'
          : role === 'MAIN_HEAD_ADMIN'
            ? '/admin'
            : role === 'REGIONAL_MANAGER'
              ? '/regional'
              : role === 'COLLECTION_POINT_ADMIN' || role === 'DELIVERY_POINT_ADMIN'
                ? '/ops'
                : '/account';
      setAuthSuccess(`Welcome${signedInUser?.fullName ? `, ${signedInUser.fullName.split(' ')[0]}` : ''}! Opening your account...`);
      navigate(target, true);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        setError('Google sign-in popup was blocked by your browser. Allow popups or sign in with your email/phone number and password.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Google sign-in window was closed before completing.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('This domain is not yet authorized for Google Sign-In. Please sign in with your email or phone number and password.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (user && !authSuccess) {
    const dashboardPath =
      user.role === 'TRADER'
        ? '/trader'
        : user.role === 'MAIN_HEAD_ADMIN'
          ? '/admin'
          : user.role === 'REGIONAL_MANAGER'
            ? '/regional'
            : user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN'
              ? '/ops'
              : '/account';
    const dashboardLabel =
      user.role === 'TRADER'
        ? 'Open Trader Studio'
        : user.role === 'MAIN_HEAD_ADMIN'
          ? 'Open Head Admin Console'
          : user.role === 'REGIONAL_MANAGER'
            ? 'Open Regional Manager Portal'
            : user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN'
              ? 'Open Operations Portal'
              : 'Open My Customer Account';
    return (
      <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col justify-between px-4 py-8">
        <div className="mx-auto w-full max-w-5xl flex items-center justify-between">
          <button
            onClick={() => navigate('/?view=market')}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#07193f]"
          >
            <ArrowLeft className="h-4 w-4" />
            Explore Marketplace
          </button>
        </div>

        <div className="mx-auto w-full max-w-md my-auto py-8">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm text-center">
            <div className="flex justify-center">
              <DwadieGhanaLogo dark={false} />
            </div>
            <div className="mx-auto mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h1 className="mt-3 font-display text-2xl font-extrabold text-[#07193f]">
              You&apos;re Signed In
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Signed in as <strong>{user.fullName}</strong>
              {(user.customerProfile?.marketId || user.traderProfile?.marketId) && (
                <>
                  {' '}
                  (<span className="font-mono font-semibold text-[#07193f]">
                    {user.customerProfile?.marketId || user.traderProfile?.marketId}
                  </span>)
                </>
              )}
            </p>
            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => navigate(dashboardPath, true)}
                className="w-full rounded-xl bg-[#f5c418] px-4 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 transition-colors"
              >
                {dashboardLabel}
              </button>
              <button
                type="button"
                onClick={() => navigate('/?view=market', true)}
                className="w-full rounded-xl bg-[#07193f] px-4 py-3 text-sm font-semibold text-white hover:bg-[#102a63] transition-colors"
              >
                Explore Marketplace
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  setError('');
                  setAuthSuccess('');
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
              >
                Sign Out &amp; Switch Account
              </button>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-slate-500">
          {settings?.brandName || 'Dwadie'} · {settings?.tagline || 'Trade. Connect. Discover.'}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col justify-between px-4 py-8">
      <div className="mx-auto w-full max-w-5xl flex items-center justify-between">
        <button
          onClick={() => navigate('/?view=market')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#07193f]"
        >
          <ArrowLeft className="h-4 w-4" />
          Explore Marketplace
        </button>
      </div>

      <div className="mx-auto w-full max-w-xl my-auto py-8">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm">
          {authSuccess && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{authSuccess}</span>
            </div>
          )}
          <div className="flex flex-col items-center text-center mb-6">
            <DwadieGhanaLogo dark={false} />
            <div className="mt-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#07193f] text-[#f5c418]">
              {mode === 'REGISTER_TRADER' ? (
                <Store className="h-6 w-6" />
              ) : mode === 'FORGOT_PASSWORD' ? (
                <KeyRound className="h-6 w-6" />
              ) : (
                <ShoppingBag className="h-6 w-6" />
              )}
            </div>
            <h1 className="mt-3 font-display text-2xl font-extrabold text-[#07193f]">
              {mode === 'LOGIN'
                ? 'Welcome Back'
                : mode === 'FORGOT_PASSWORD'
                  ? 'Reset Your Password'
                  : mode === 'REGISTER_CUSTOMER'
                    ? 'Join as a Customer'
                    : 'Apply as a Trader'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {mode === 'LOGIN'
                ? 'Sign in to shop live markets or manage your store'
                : mode === 'FORGOT_PASSWORD'
                  ? 'Reset your customer or trader password with a 6-digit code'
                  : mode === 'REGISTER_CUSTOMER'
                    ? 'Create a customer account and receive a permanent Market ID'
                    : 'Apply as a verified trader (reviewed before selling privileges unlock)'}
            </p>
          </div>

          {mode !== 'FORGOT_PASSWORD' && (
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
          )}

          {reason === 'join-live' && mode !== 'FORGOT_PASSWORD' && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
              <strong className="font-bold">2 quick steps to join the live conversation:</strong>{' '}
              (1) Register below as a <strong>Customer</strong> or choose <strong>Sell as Trader</strong>, then (2) complete{' '}
              <strong>Account Activation</strong> by confirming your delivery location and verifying your phone number via SMS.
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          {mode === 'FORGOT_PASSWORD' ? (
            <div className="space-y-5">
              {resetMessage && (
                <div className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed flex items-start gap-2 ${
                  resetDone
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : otpConfigured === false
                      ? 'border-amber-200 bg-amber-50 text-amber-950'
                      : 'border-sky-200 bg-sky-50 text-sky-900'
                }`}>
                  {resetDone && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}
                  <span>{resetMessage}</span>
                </div>
              )}

              {resetDone ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('LOGIN');
                    setError('');
                    setResetMessage('');
                    setResetDone(false);
                  }}
                  className="w-full rounded-xl bg-[#f5c418] px-4 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 transition-colors"
                >
                  Back to Sign In
                </button>
              ) : (
                <>
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Email, Phone Number, or Market ID
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <input
                          type="text"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="you@example.com, +233 24 000 0000, or Market ID"
                          className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3 py-2.5 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSendResetCode}
                      disabled={sendingReset || busy}
                      className="w-full rounded-lg bg-[#07193f] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0e2a66] disabled:opacity-60 transition-colors"
                    >
                      {sendingReset ? 'Sending code...' : 'Send Reset Code via SMS'}
                    </button>

                    <div className="border-t border-slate-200 pt-3">
                      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                        <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
                        {otpConfigured === false
                          ? 'SMS reset is unavailable — ask Dwadie Head Admin for a reset code:'
                          : 'No SMS access? Ask Dwadie Head Admin for a reset code:'}
                      </p>
                      <input
                        type="text"
                        value={resetContactNote}
                        onChange={(e) => setResetContactNote(e.target.value)}
                        placeholder="Optional callback phone or note for Head Admin"
                        className="mb-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-violet-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleRequestResetHelp}
                        disabled={requestingHelp || busy}
                        className={`w-full rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          otpConfigured === false
                            ? 'border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {requestingHelp
                          ? 'Sending request...'
                          : helpSent
                            ? 'Request Sent Again to Head Admin'
                            : 'Request Head Admin Reset Help'}
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleVerifyPasswordReset} className="space-y-3 border-t border-slate-200 pt-4">
                    <p className="text-xs font-semibold text-[#07193f]">
                      Already have a 6-digit reset code?
                    </p>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">6-Digit Reset Code</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-center font-mono text-base font-bold tracking-[0.3em] text-[#07193f] focus:border-violet-600 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">New Password</label>
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                          <input
                            type={showPw ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Min 6 characters"
                            className="w-full rounded-lg border border-slate-200 pl-9 pr-9 py-2 text-sm focus:border-violet-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPw(!showPw)}
                            className="absolute right-2.5 top-2.5 text-slate-400"
                            aria-label="Toggle password visibility"
                          >
                            {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Confirm Password</label>
                        <input
                          type={showPw ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-600 focus:outline-none"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-xl bg-[#f5c418] px-4 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors"
                    >
                      {busy ? 'Updating password...' : 'Reset Password'}
                    </button>
                  </form>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('LOGIN');
                      setError('');
                      setResetMessage('');
                    }}
                    className="w-full text-center text-xs font-semibold text-slate-500 hover:text-[#07193f]"
                  >
                    Back to Sign In
                  </button>
                </>
              )}
            </div>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'LOGIN' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email / Phone Number</label>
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
                <p className="mt-1 text-[11px] text-slate-500">Enter your email address or phone number with your password below.</p>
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
                    <label className="mb-1 block text-xs font-medium text-slate-700">Phone Number (SMS)</label>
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
                    Email Address <span className="font-normal text-slate-400">(optional — leave blank to use phone only)</span>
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
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">Password</label>
                {mode === 'LOGIN' && (
                  <button
                    type="button"
                    onClick={openForgotPassword}
                    className="text-xs font-semibold text-violet-700 hover:text-violet-900"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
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
          )}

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

      <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <CustomerCareContactCard variant="compact" showInstallApp />
      </div>

      <p className="text-center text-xs text-slate-500">
        {settings?.brandName || 'Dwadie'} · {settings?.tagline || 'Trade. Connect. Discover.'}
      </p>
    </div>
  );
}
