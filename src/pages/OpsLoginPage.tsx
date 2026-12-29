import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, MapPin, User, Warehouse } from 'lucide-react';
import { saveSessionToken, signInWithGoogle } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { AuthUser } from '../types.ts';

type OpsTab = 'ANY' | 'REGIONAL_MANAGER' | 'COLLECTION_POINT_ADMIN' | 'DELIVERY_POINT_ADMIN';

export function OpsLoginPage() {
  const { settings, setAuthUser, refreshAuth } = useAuth();
  const [selectedRole, setSelectedRole] = useState<OpsTab>('ANY');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/ops/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          identifier,
          password,
          expectedRole: selectedRole,
        }),
      });
      const data = (await res.json()) as { error?: string; sessionToken?: string; user?: AuthUser };
      if (!res.ok) {
        setError(data.error || 'Unable to sign in to operations portal.');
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
      navigate(data.user?.role === 'REGIONAL_MANAGER' ? '/regional' : '/ops', true);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleOps = async () => {
    setError('');
    setBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/google-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ idToken, portal: 'OPS' }),
      });
      const data = (await res.json()) as { error?: string; sessionToken?: string; user?: AuthUser };
      if (!res.ok) {
        setError(data.error || 'This Google account is not assigned to an operations role.');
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
      navigate(data.user?.role === 'REGIONAL_MANAGER' ? '/regional' : '/ops', true);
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
          className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-violet-700 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Marketplace
        </button>
        <span className="font-mono text-xs text-slate-500">Shared URL: /ops/login</span>
      </div>

      <div className="mx-auto w-full max-w-md my-auto py-8">
        <div className="rounded-2xl border border-violet-100 bg-white p-8 shadow-sm">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-100 text-violet-700 mb-4">
              {selectedRole === 'DELIVERY_POINT_ADMIN' ? (
                <MapPin className="h-8 w-8" />
              ) : (
                <Warehouse className="h-8 w-8" />
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              {settings?.brandName || 'Dwadie'} Operations Portal
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Sign in for Regional Managers, Collection Point &amp; Delivery Point admins
            </p>
          </div>

          <div className="mb-5 grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'ANY', label: 'All Ops' },
                { id: 'REGIONAL_MANAGER', label: 'Regional' },
                { id: 'COLLECTION_POINT_ADMIN', label: 'Collection' },
                { id: 'DELIVERY_POINT_ADMIN', label: 'Delivery' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedRole(tab.id)}
                className={`rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedRole === tab.id
                    ? 'bg-white text-violet-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Staff ID or Email
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="STF-COL-2026-0001 or staff@domain.com"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-violet-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter staff password"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-violet-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                  aria-label="Toggle password visibility"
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
              {busy ? 'Signing in...' : 'Sign In to Assigned Facility'}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <div className="h-px flex-1 bg-slate-200" />
            <span>or</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={handleGoogleOps}
            disabled={busy}
            className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Continue with Assigned Google Account
          </button>

          <div className="mt-6 rounded-xl bg-violet-50 p-3.5 text-center text-xs text-violet-900">
            Automatic routing: Regional Managers open their assigned region dashboard (/regional), Collection staff open inspection &amp; cash confirmation tools, and Delivery staff open Pickup PIN &amp; cash confirmation tools.
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-slate-500">
        Secure · Verified · Facility-Restricted Access
      </p>
    </div>
  );
}
