import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';

interface ResetRequestItem {
  id: string;
  userId: string | null;
  fullName: string;
  role: string;
  email: string;
  phone: string | null;
  contactNote: string;
  createdAt: string;
}

interface RecoveryStatus {
  envConfigured: boolean;
  hasStoredKey: boolean;
  storedKeyActive: boolean;
  keyHint: string | null;
  lastRotatedAt: string | null;
  lastUsedAt: string | null;
  resetRequests: ResetRequestItem[];
}

export function AdminSecurityRecoveryPanel() {
  const [status, setStatus] = useState<RecoveryStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Assisted customer/trader reset code generator
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [busyCode, setBusyCode] = useState(false);
  const [issuedCode, setIssuedCode] = useState<{
    code: string;
    expiresAt: string;
    account: { fullName: string; role: string; email: string; phone: string | null };
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const r = await apiFetch('/api/admin/recovery-key/status');
      if (r.ok) {
        setStatus((await r.json()) as RecoveryStatus);
      }
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleGenerateKey = async () => {
    setError('');
    setMessage('');
    setBusyKey(true);
    try {
      const r = await apiFetch('/api/admin/recovery-key/generate', { method: 'POST' });
      const data = (await r.json().catch(() => null)) as { recoveryKey?: string; error?: string; message?: string } | null;
      if (!r.ok || !data?.recoveryKey) {
        setError(data?.error || 'Could not generate recovery key.');
        return;
      }
      setGeneratedKey(data.recoveryKey);
      setMessage(data.message || 'Recovery key generated. Save it safely now.');
      void loadStatus();
    } catch {
      setError('Network error while generating recovery key.');
    } finally {
      setBusyKey(false);
    }
  };

  const handleCopyKey = async () => {
    if (!generatedKey) return;
    try {
      await navigator.clipboard.writeText(generatedKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleIssueCode = async (identifierOverride?: string) => {
    const target = (identifierOverride ?? resetIdentifier).trim();
    if (!target) return;
    setError('');
    setMessage('');
    setIssuedCode(null);
    setBusyCode(true);
    try {
      const r = await apiFetch('/api/admin/users/issue-reset-code', {
        method: 'POST',
        body: JSON.stringify({ identifier: target }),
      });
      const data = (await r.json().catch(() => null)) as {
        code?: string;
        expiresAt?: string;
        account?: { fullName: string; role: string; email: string; phone: string | null };
        error?: string;
      } | null;
      if (!r.ok || !data?.code || !data.account || !data.expiresAt) {
        setError(data?.error || 'Could not generate reset code.');
        return;
      }
      setIssuedCode({ code: data.code, expiresAt: data.expiresAt, account: data.account });
      setResetIdentifier(target);
      setMessage(`One-time 24-hour reset code created for ${data.account.fullName}. Share it privately.`);
    } catch {
      setError('Network error while issuing reset code.');
    } finally {
      setBusyCode(false);
    }
  };

  const handleCopyCode = async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-5">
      {/* Head Admin Recovery Key Card */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <KeyRound className="h-4 w-4 text-amber-400" />
              Head Admin Recovery Key
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Use this secret key on <span className="font-mono text-slate-200">/admin/login</span> to reset your Head Admin password if you ever lose access.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleGenerateKey()}
            disabled={busyKey}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyKey ? 'animate-spin' : ''}`} />
            {status?.storedKeyActive ? 'Rotate Recovery Key' : 'Generate Recovery Key'}
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-slate-400">One-Time Dashboard Key</p>
            <p className="mt-1 font-semibold text-white">
              {loading
                ? 'Checking...'
                : status?.storedKeyActive
                  ? `Active (ends in ••••-${status.keyHint || '****'})`
                  : status?.hasStoredKey
                    ? 'Used — generate a new key'
                    : 'Not generated yet'}
            </p>
            {status?.lastRotatedAt && (
              <p className="mt-1 text-[11px] text-slate-500">
                Last generated: {new Date(status.lastRotatedAt).toLocaleString()}
              </p>
            )}
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
              Server Secret (HEAD_ADMIN_RECOVERY_KEY)
            </p>
            <p className="mt-1 font-semibold text-white">
              {loading
                ? 'Checking...'
                : status?.envConfigured
                  ? 'Configured in server environment'
                  : 'Optional — not set'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Storing a hashed key here works immediately; setting <span className="font-mono">HEAD_ADMIN_RECOVERY_KEY</span> adds a permanent backup secret.
            </p>
          </div>
        </div>

        {generatedKey && (
          <div className="rounded-xl border border-amber-400/50 bg-amber-950/30 p-4 space-y-2">
            <p className="text-xs font-bold text-amber-200">
              Copy and save your Recovery Key right now — it will NOT be shown again:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-950 px-3 py-2 font-mono text-sm font-bold tracking-wider text-amber-300 select-all">
                {generatedKey}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyKey()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
              >
                {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey ? 'Copied' : 'Copy Key'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Customer & Trader Assisted Password Reset Code */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4">
        <div>
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-white">
            <UserCheck className="h-4 w-4 text-teal-400" />
            Customer &amp; Trader Password Reset Codes
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Generate a one-time 6-digit reset code (valid 24 hours) for any customer or trader who forgot their password.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleIssueCode();
          }}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <input
            type="text"
            required
            value={resetIdentifier}
            onChange={(e) => setResetIdentifier(e.target.value)}
            placeholder="Customer/Trader Email, WhatsApp number, or Market ID"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-teal-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busyCode}
            className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-60"
          >
            {busyCode ? 'Generating...' : 'Generate Reset Code'}
          </button>
        </form>

        {issuedCode && (
          <div className="rounded-xl border border-teal-500/40 bg-teal-950/30 p-4 space-y-2 text-xs">
            <p className="text-teal-200">
              Send this one-time code privately to <strong>{issuedCode.account.fullName}</strong> ({issuedCode.account.role}):
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-slate-950 px-4 py-2 font-mono text-lg font-extrabold tracking-widest text-teal-300 select-all">
                {issuedCode.code}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCode ? 'Copied' : 'Copy Code'}
              </button>
              <span className="text-[11px] text-slate-400">
                Expires {new Date(issuedCode.expiresAt).toLocaleString()}
              </span>
            </div>
          </div>
        )}

        {(status?.resetRequests?.length ?? 0) > 0 && (
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <p className="text-xs font-semibold text-slate-300">Recent Password Reset Requests</p>
            <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/50">
              {status!.resetRequests.map((req) => (
                <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-white">
                      {req.fullName}{' '}
                      <span className="ml-1 text-[10px] font-bold uppercase text-violet-300">{req.role}</span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {[req.email, req.phone].filter(Boolean).join(' · ')}
                      {req.contactNote ? ` · "${req.contactNote}"` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleIssueCode(req.email || req.phone || '')}
                    className="rounded-lg border border-teal-500/40 bg-teal-950/40 px-2.5 py-1.5 text-[11px] font-bold text-teal-200 hover:bg-teal-900/50"
                  >
                    Issue Code
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
