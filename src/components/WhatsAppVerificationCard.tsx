import React, { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface WhatsAppStatusPayload {
  whatsappNumber: string | null;
  whatsappVerified: boolean;
  whatsappVerifiedAt: string | null;
  smsOtpEnabled?: boolean;
  whatsappOtpEnabled?: boolean;
  otpVerificationRequired?: boolean;
  paused?: boolean;
  provider?: 'INFOBIP' | 'MESSAGE_CENTRAL_NOW' | 'MESSAGE_CENTRAL' | 'NOVU' | 'NONE';
  configured?: boolean;
  infobipConfigured?: boolean;
  smsFallbackConfigured?: boolean;
  messageCentralConfigured?: boolean;
  novuConfigured: boolean;
  senderConfigured?: boolean;
  senderRegionHint?: string | null;
  supportedRecipients?: string;
  workflowId: string;
  missingEnv?: string[];
}

const COUNTRY_OPTIONS = [
  { code: '233', label: 'GH +233', name: 'Ghana', placeholder: '24 123 4567' },
  { code: '234', label: 'NG +234', name: 'Nigeria', placeholder: '803 123 4567' },
  { code: '44', label: 'UK +44', name: 'United Kingdom', placeholder: '7700 900123' },
  { code: '1', label: 'US +1', name: 'USA / Canada', placeholder: '202 555 0123' },
  { code: '27', label: 'ZA +27', name: 'South Africa', placeholder: '82 123 4567' },
  { code: '254', label: 'KE +254', name: 'Kenya', placeholder: '712 345678' },
  { code: '225', label: 'CI +225', name: "Côte d'Ivoire", placeholder: '07 12 34 56 78' },
  { code: '228', label: 'TG +228', name: 'Togo', placeholder: '90 12 34 56' },
  { code: '971', label: 'AE +971', name: 'UAE', placeholder: '50 123 4567' },
  { code: '49', label: 'DE +49', name: 'Germany', placeholder: '151 23456789' },
  { code: '33', label: 'FR +33', name: 'France', placeholder: '6 12 34 56 78' },
  { code: '31', label: 'NL +31', name: 'Netherlands', placeholder: '6 12345678' },
  { code: '91', label: 'IN +91', name: 'India', placeholder: '98765 43210' },
  { code: 'OTHER', label: 'Other (+)', name: 'International', placeholder: '+countrycode...' },
] as const;

export function WhatsAppVerificationCard() {
  const { user, refreshAuth } = useAuth();
  const [countryCode, setCountryCode] = useState<string>('233');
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
  const isProviderConfigured = Boolean(
    status?.configured ?? (status?.infobipConfigured || status?.messageCentralConfigured || status?.novuConfigured),
  );
  const selectedCountry = COUNTRY_OPTIONS.find((c) => c.code === countryCode) || COUNTRY_OPTIONS[0];
  const activeProviderLabel =
    status?.provider === 'NOVU' ? 'Novu' : 'Infobip';
  const missingEnvList =
    status?.missingEnv && status.missingEnv.length > 0
      ? status.missingEnv
      : ['INFOBIP_BASE_URL', 'INFOBIP_API_KEY', 'INFOBIP_SMS_SENDER'];

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const trimmedPhone = phone.trim();
    if (!trimmedPhone) {
      setError('Enter your phone number first.');
      return;
    }

    const payload: { whatsappNumber: string; countryCode?: string } = {
      whatsappNumber: trimmedPhone,
    };
    if (countryCode !== 'OTHER' && !trimmedPhone.startsWith('+') && !trimmedPhone.startsWith('00')) {
      payload.countryCode = countryCode;
    }

    setSending(true);
    try {
      const res = await apiFetch('/api/auth/whatsapp/send-code', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        whatsappNumber?: string;
        retryAfterSeconds?: number;
        configured?: boolean;
        infobipConfigured?: boolean;
        novuConfigured?: boolean;
        messageCentralConfigured?: boolean;
      };
      if (!res.ok) {
        if (data.configured === false) {
          setStatus((prev) =>
            prev
              ? {
                  ...prev,
                  configured: false,
                  infobipConfigured: false,
                  messageCentralConfigured: false,
                  novuConfigured: false,
                  provider: 'INFOBIP',
                }
              : prev,
          );
        }
        if (data.retryAfterSeconds) {
          setCooldown(data.retryAfterSeconds);
        }
        setError(data.error || 'Could not send verification code.');
        return;
      }

      setCodeSentTo(data.whatsappNumber || trimmedPhone);
      setShowCodeInput(true);
      setCooldown(data.retryAfterSeconds ?? 60);
      setMessage(data.message || 'Verification code sent via SMS.');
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
      setError('Enter the 6-digit verification code sent to your phone via SMS.');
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
        provider?: 'INFOBIP' | 'MESSAGE_CENTRAL_NOW' | 'MESSAGE_CENTRAL' | 'NOVU';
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
        provider: data.provider || prev?.provider || 'INFOBIP',
        configured: prev?.configured ?? true,
        infobipConfigured: prev?.infobipConfigured ?? data.provider === 'INFOBIP',
        smsFallbackConfigured: prev?.smsFallbackConfigured ?? false,
        messageCentralConfigured: prev?.messageCentralConfigured ?? false,
        novuConfigured: prev?.novuConfigured ?? false,
        senderConfigured: prev?.senderConfigured ?? true,
        senderRegionHint: prev?.senderRegionHint ?? null,
        supportedRecipients: prev?.supportedRecipients ?? 'Ghana (+233) & international numbers',
        workflowId: prev?.workflowId ?? 'infobip-otp',
      }));
      setCode('');
      setCodeSentTo(null);
      setShowCodeInput(false);
      setMessage(`Phone number ${data.whatsappNumber || phone.trim()} is now verified via SMS and active.`);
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
            SMS Phone Number Verification
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Verify your Ghanaian (<span className="font-mono">+233</span>) or international phone number via {activeProviderLabel} SMS to receive one-time activation codes and delivery updates.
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
          Active verified phone number: <strong className="font-mono">{verifiedNumber}</strong>. You can update and re-verify it via SMS below anytime.
        </div>
      )}

      {status?.paused && (
        <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <strong>SMS &amp; WhatsApp verification temporarily paused:</strong> Dwadie Head Admin has paused OTP codes while messaging setup is inactive. You can keep using your account and activate normally without waiting for a code.
        </div>
      )}

      {status && !status.paused && !isProviderConfigured && (
        <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <strong>Infobip SMS setup pending:</strong> Add{' '}
          {missingEnvList.map((name, idx) => (
            <React.Fragment key={name}>
              <span className="font-mono font-semibold">{name}</span>
              {idx < missingEnvList.length - 1 ? ', ' : ''}
            </React.Fragment>
          ))}{' '}
          in your server environment variables (from <span className="font-mono">portal.infobip.com</span> → API Keys &amp; Senders) to turn on live SMS OTP delivery for Ghana (<span className="font-mono">+233</span>) and international numbers.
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

      <form onSubmit={handleSendCode} className="space-y-2">
        <label htmlFor="whatsapp-number-input" className="block text-xs font-semibold text-slate-700">
          Phone Number (SMS Verification)
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex flex-1 gap-2">
            <select
              aria-label="Country code"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-xs font-semibold text-[#07193f] focus:border-[#07193f] focus:outline-none min-h-[44px]"
            >
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              id="whatsapp-number-input"
              type="tel"
              inputMode="tel"
              placeholder={selectedCountry.placeholder}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono focus:border-[#07193f] focus:outline-none min-h-[44px]"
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
                  : 'Send SMS Code'}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Ghana (<span className="font-mono">+233</span>) local numbers like <span className="font-mono">024 123 4567</span> and full international numbers (e.g. <span className="font-mono">+44…</span>, <span className="font-mono">+234…</span>, <span className="font-mono">+971…</span>) are accepted.
          {status?.senderRegionHint ? (
            <> Verification messages are dispatched from Dwadie&apos;s verified {status.senderRegionHint} sender.</>
          ) : null}
        </p>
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
