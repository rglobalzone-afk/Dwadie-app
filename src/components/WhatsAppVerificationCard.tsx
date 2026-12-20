import React, { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface WhatsAppStatusPayload {
  whatsappNumber: string | null;
  whatsappVerified: boolean;
  whatsappVerifiedAt: string | null;
  novuConfigured: boolean;
  workflowId: string;
}

export function WhatsAppVerificationCard() {
  const { user, refreshAuth } = useAuth();
  const [phone, setPhone] = useState(user?.whatsappNumber || user?.phone || '');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<WhatsAppStatusPayload | null>(null);
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/api/auth/whatsapp/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WhatsAppStatusPayload | null) => {
        if (!active || !data) return;
        setStatus(data);
        if (data.whatsappNumber) {
          setPhone((prev) => prev || data.whatsappNumber || '');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.userId]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const isVerified = Boolean(status?.whatsappVerified ?? user?.whatsappVerified);
  const verifiedNumber = status?.whatsappNumber || user?.whatsappNumber || null;

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!phone.trim()) {
      setError('Enter your WhatsApp phone number first.');
      return;
    }

    setSending(true);
    try {
      const res = await apiFetch('/api/auth/whatsapp/send-code', {
        method: 'POST',
        body: JSON.stringify({ whatsappNumber: phone.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        whatsappNumber?: string;
        retryAfterSeconds?: number;
        novuConfigured?: boolean;
      };
      if (!res.ok) {
        if (data.novuConfigured === false) {
          setStatus((prev) => (prev ? { ...prev, novuConfigured: false } : prev));
        }
        if (data.retryAfterSeconds) {
          setCooldown(data.retryAfterSeconds);
        }
        setError(data.error || 'Could not send verification code.');
        return;
      }

      setCodeSentTo(data.whatsappNumber || phone.trim());
      setShowCodeInput(true);
      setCooldown(data.retryAfterSeconds ?? 60);
      setMessage(data.message || 'Verification code sent via WhatsApp.');
    } finally {
      setSending(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Enter the 6-digit verification code sent to your WhatsApp.');
      return;
    }

    setVerifying(true);
    try {
      const res = await apiFetch('/api/auth/whatsapp/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        verified?: boolean;
        whatsappNumber?: string;
        whatsappVerifiedAt?: string;
      };
      if (!res.ok || !data.verified) {
        setError(data.error || 'Incorrect or expired verification code.');
        return;
      }

      setStatus((prev) => ({
        whatsappNumber: data.whatsappNumber || phone.trim(),
        whatsappVerified: true,
        whatsappVerifiedAt: data.whatsappVerifiedAt || new Date().toISOString(),
        novuConfigured: prev?.novuConfigured ?? true,
        workflowId: prev?.workflowId ?? 'whatsapp-otp',
      }));
      setCode('');
      setCodeSentTo(null);
      setShowCodeInput(false);
      setMessage(`WhatsApp number ${data.whatsappNumber || phone.trim()} is now verified and active.`);
      await refreshAuth();
    } finally {
      setVerifying(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#07193f] flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-[#066e5e]" />
            WhatsApp Number Activation
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Verify your WhatsApp number via Novu to receive one-time activation codes and delivery updates.
          </p>
        </div>

        {isVerified ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Verified
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 border border-amber-200">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
            Not Verified
          </span>
        )}
      </div>

      {isVerified && verifiedNumber && (
        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 px-4 py-3 text-xs text-emerald-900">
          Active WhatsApp number: <strong className="font-mono">{verifiedNumber}</strong>. You can update and re-verify it below anytime.
        </div>
      )}

      {status && !status.novuConfigured && (
        <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <strong>Novu setup pending:</strong> Add <span className="font-mono font-semibold">NOVU_API_KEY</span> (and your workflow ID in{' '}
          <span className="font-mono font-semibold">NOVU_WORKFLOW_ID</span>, default{' '}
          <span className="font-mono font-semibold">{status.workflowId}</span>) in Settings → Secrets to turn on live WhatsApp code delivery.
        </div>
      )}

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSendCode} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="whatsapp-number-input" className="mb-1 block text-xs font-semibold text-slate-700">
            WhatsApp Phone Number
          </label>
          <input
            id="whatsapp-number-input"
            type="tel"
            inputMode="tel"
            placeholder="024 123 4567 or +233241234567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono focus:border-[#07193f] focus:outline-none min-h-[44px]"
          />
        </div>
        <button
          type="submit"
          disabled={sending || cooldown > 0}
          className="rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#12337d] disabled:opacity-55 whitespace-nowrap min-h-[44px]"
        >
          {sending
            ? 'Sending...'
            : cooldown > 0
              ? `Resend in ${cooldown}s`
              : codeSentTo
                ? 'Resend Code'
                : 'Send WhatsApp Code'}
        </button>
      </form>

      {showCodeInput ? (
        <form onSubmit={handleVerifyCode} className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="whatsapp-otp-input" className="mb-1 block text-xs font-semibold text-slate-700">
              6-Digit Code {codeSentTo ? `sent to ${codeSentTo}` : ''}
            </label>
            <input
              id="whatsapp-otp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono tracking-[0.25em] tabular-nums focus:border-[#066e5e] focus:outline-none min-h-[44px]"
            />
          </div>
          <button
            type="submit"
            disabled={verifying || code.length !== 6}
            className="rounded-xl bg-[#066e5e] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#05584b] disabled:opacity-55 whitespace-nowrap min-h-[44px]"
          >
            {verifying ? 'Verifying...' : 'Verify Number'}
          </button>
        </form>
      ) : (
        !isVerified && (
          <button
            type="button"
            onClick={() => setShowCodeInput(true)}
            className="text-xs font-semibold text-[#07193f] underline-offset-2 hover:underline"
          >
            Already received a 6-digit code? Enter it here
          </button>
        )
      )}
    </section>
  );
}
