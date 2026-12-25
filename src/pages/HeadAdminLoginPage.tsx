import React, { useEffect, useState } from 'react';
import { Crown, Eye, EyeOff, Lock, ShieldCheck, UserCheck, ArrowLeft, KeyRound, CheckCircle2 } from 'lucide-react';
import { saveSessionToken, signInWithGoogle } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { AuthUser } from '../types.ts';

export function HeadAdminLoginPage() {
  const { settings, setAuthUser, refreshAuth } = useAuth();
  const [bootstrapNeeded, setBootstrapNeeded] = useState<boolean | null>(null);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    fetch('/api/auth/bootstrap-status')
      .then((r) => r.json())
      .then((data: { headAdminExists: boolean }) => setBootstrapNeeded(!data.headAdminExists))
      .catch(() => setBootstrapNeeded(false));
  }, []);

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/admin/recover-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          identifier: identifier.trim(),
          recoveryKey: recoveryKey.trim(),
          newPassword,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json')
        ? ((await res.json()) as { error?: string; message?: string })
        : null;
      if (!res.ok) {
        setError(data?.error || `Recovery failed (HTTP ${res.status}).`);
        return;
      }
      setRecoveryKey('');
      setNewPassword('');
      setConfirmPassword('');
      setPassword('');
      setRecoveryMode(false);
      setSuccessMsg(
        data?.message || 'Head Admin password updated. Sign in now with your new password.',
      );
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const endpoint = bootstrapNeeded ? '/api/auth/admin/bootstrap' : '/api/auth/admin/login';
      const payload = bootstrapNeeded
        ? { fullName, email: identifier, password }
        : { identifier, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string; sessionToken?: string; user?: AuthUser };
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      if (data.sessionToken) {
        saveSessionToken(data.sessionToken);
      }
      if (data.user) {
        setAuthUser(data.user);
      } else {
        await refreshAuth();
      }
      navigate('/admin', true);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleAdmin = async () => {
    setError('');
    setBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/google-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ idToken, portal: 'ADMIN' }),
      });
      const data = (await res.json()) as { error?: string; sessionToken?: string; user?: AuthUser };
      if (!res.ok) {
        setError(data.error || 'Google sign-in denied for Head Admin portal.');
        return;
      }
      if (data.sessionToken) {
        saveSessionToken(data.sessionToken);
      }
      if (data.user) {
        setAuthUser(data.user);
      } else {
        await refreshAuth();
      }
      navigate('/admin', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col justify-between px-4 py-8">
      <div className="mx-auto w-full max-w-5xl flex items-center justify-between">
        <button
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Marketplace
        </button>
        <span className="font-mono text-xs text-slate-500">URL: /admin/login</span>
      </div>

      <div className="mx-auto w-full max-w-md my-auto py-8">
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-8 shadow-2xl">
          <div className="flex flex-col items-center text-center mb-7">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-600/15 border border-violet-500/30 text-violet-400 mb-4">
              {recoveryMode ? <KeyRound className="h-8 w-8" /> : <Crown className="h-8 w-8" />}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              {recoveryMode ? 'Recover Head Admin Access' : `${settings?.brandName || 'Dwadie'} Head Admin`}
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              {recoveryMode
                ? 'Use your Head Admin Recovery Key to set a new password'
                : bootstrapNeeded
                  ? 'Initial one-time setup for the Main Head Admin account'
                  : 'Separate secure sign-in for Global Control Centre'}
            </p>
          </div>

          {successMsg && (
            <div className="mb-5 flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{successMsg}</span>
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-lg border border-red-500/30 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {recoveryMode ? (
            <form onSubmit={handleRecoverSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Admin Email or Staff ID
                </label>
                <div className="relative">
                  <ShieldCheck className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="admin@domain.com or STF-HEAD-2026-0001"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Head Admin Recovery Key
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="password"
                    required
                    value={recoveryKey}
                    onChange={(e) => setRecoveryKey(e.target.value)}
                    placeholder="DWADIE-XXXX-XXXX-XXXX-XXXX"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-3 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Accepts either your one-time key generated in Settings or the server HEAD_ADMIN_RECOVERY_KEY secret.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  New Password (min 8 characters)
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Create a strong new password"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
                    aria-label="Toggle password visibility"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Confirm New Password
                </label>
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60 transition-colors"
              >
                {busy ? 'Recovering access...' : 'Reset Head Admin Password'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setRecoveryMode(false);
                  setError('');
                }}
                className="w-full text-center text-xs font-medium text-slate-400 hover:text-white"
              >
                Back to Head Admin Sign In
              </button>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {bootstrapNeeded && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Full Name
                </label>
                <div className="relative">
                  <UserCheck className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Marketplace Owner"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                {bootstrapNeeded ? 'Owner Admin Email' : 'Admin Email or Staff ID'}
              </label>
              <div className="relative">
                <ShieldCheck className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type={bootstrapNeeded ? 'email' : 'text'}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={bootstrapNeeded ? 'owner@yourdomain.com' : 'admin@domain.com or STF-HEAD-2026-0001'}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-300">
                  Password {bootstrapNeeded && '(min 8 characters)'}
                </label>
                {bootstrapNeeded === false && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMode(true);
                      setError('');
                      setSuccessMsg('');
                    }}
                    className="text-xs font-medium text-violet-400 hover:text-violet-300"
                  >
                    Lost password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={bootstrapNeeded ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-10 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
                  aria-label="Toggle password visibility"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || bootstrapNeeded === null}
              className="w-full rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60 transition-colors"
            >
              {busy
                ? 'Verifying...'
                : bootstrapNeeded
                  ? 'Create Main Head Admin'
                  : 'Sign In to Control Centre'}
            </button>
          </form>
          )}

          {!recoveryMode && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
                <div className="h-px flex-1 bg-slate-800" />
                <span>or</span>
                <div className="h-px flex-1 bg-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleAdmin}
                disabled={busy}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
              >
                Continue with Authorized Google Account
              </button>
            </>
          )}

          <div className="mt-6 border-t border-slate-800 pt-4 text-center text-xs text-slate-400">
            Collection or Delivery Point staff?{' '}
            <button
              type="button"
              onClick={() => navigate('/ops/login')}
              className="font-medium text-violet-400 hover:text-violet-300"
            >
              Go to /ops/login
            </button>
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-slate-600">
        Encrypted role-restricted administrative gateway · All sign-ins are audited
      </p>
    </div>
  );
}
