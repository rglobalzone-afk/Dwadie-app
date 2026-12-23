import React, { useEffect, useState } from 'react';
import { Crown, Mic, Users, ShieldCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { TraderVoiceEntitlement } from '../types.ts';

interface VoiceUsageResponse {
  monthKey: string;
  entitlement: TraderVoiceEntitlement;
  usage: {
    privateMinutes: string;
    publicMinutes: string;
    totalMinutes: string;
    sessionCount: number;
    estimatedLivekitUsd: string;
    estimatedCloudflareUsd: string;
  };
  currencySymbol: string;
  needsReceiptEmail?: boolean;
}

export function PremiumLiveTraderCard() {
  const [data, setData] = useState<VoiceUsageResponse | null>(null);
  const [receiptEmail, setReceiptEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const r = await apiFetch('/api/trader/voice-usage');
      if (r.ok) {
        setData((await r.json()) as VoiceUsageResponse);
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleUpgrade = async () => {
    const trimmedEmail = receiptEmail.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setErr('Please enter a valid receipt email address or leave it blank.');
      return;
    }
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const r = await apiFetch('/api/trader/premium-live/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          channels: ['mobile_money', 'card'],
          ...(trimmedEmail ? { receiptEmail: trimmedEmail } : {}),
        }),
      });
      const json = (await r.json().catch(() => ({}))) as {
        error?: string;
        paymentInit?: { authorizationUrl?: string; note?: string; mode?: string; status?: string };
      };
      if (!r.ok) {
        setErr(json.error || 'Could not initiate Premium Trader Live payment.');
        return;
      }
      if (json.paymentInit?.authorizationUrl) {
        window.location.href = json.paymentInit.authorizationUrl;
        return;
      }
      const note =
        json.paymentInit?.note ||
        'Could not open Paystack checkout right now. Please try again.';
      if (json.paymentInit?.status === 'AWAITING_PROVIDER_CONFIG') {
        setErr(note);
      } else {
        setMsg(note);
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;

  const { entitlement, usage, currencySymbol } = data;
  const used = Number(usage.totalMinutes || 0);
  const allowance = entitlement.monthlyVoiceMinuteAllowance;
  const pct = Math.min(100, Math.round((used / Math.max(1, allowance)) * 100));
  const premHours = entitlement.premiumStreamingHours ?? 6;
  const stdHours = entitlement.standardStreamingHours ?? 4;
  const effHours = entitlement.effectiveDailyStreamingHours ?? (entitlement.premiumEligible ? premHours : stdHours);
  const validityDays = entitlement.premiumSubscriptionDays;
  const upgradeLabel =
    validityDays === 1
      ? `Upgrade (${currencySymbol} ${entitlement.premiumDailyRate} · ${premHours} hrs streaming / 1 day)`
      : `Upgrade (${currencySymbol} ${entitlement.premiumDailyRate} · ${premHours} hrs/day for ${validityDays} days)`;

  return (
    <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-[#04301c] to-[#064327] p-5 text-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Crown className={`h-5 w-5 ${entitlement.premiumEligible ? 'text-[#facc15]' : 'text-emerald-300'}`} />
            <h3 className="text-base font-extrabold">
              {entitlement.premiumEligible ? 'Premium Trader Live Active' : 'Standard Trader Live'}
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                entitlement.premiumEligible
                  ? 'bg-[#facc15] text-[#052917]'
                  : 'bg-white/15 text-emerald-100'
              }`}
            >
              {entitlement.tier}
            </span>
          </div>
          <p className="text-xs text-emerald-100/85">
            {entitlement.premiumEligible
              ? `Up to ${effHours} hrs/day live streaming & expanded voice guests unlocked until ${
                  entitlement.premiumExpiresAt
                    ? new Date(entitlement.premiumExpiresAt).toLocaleDateString()
                    : 'admin-managed'
                }.`
              : entitlement.premiumSuspended
                ? 'Premium Trader Live is currently suspended by administration.'
                : validityDays === 1
                  ? `Upgrade to get ${premHours} hours of live streaming (single-day pass) plus multi-guest voice shopping.`
                  : `Upgrade for ${currencySymbol} ${entitlement.premiumDailyRate} (valid for ${validityDays} days) — includes up to ${premHours} hrs/day live streaming and multi-guest voice shopping.`}
          </p>
        </div>

        {!entitlement.premiumEligible && !entitlement.premiumSuspended && (
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            {data.needsReceiptEmail && (
              <input
                type="email"
                value={receiptEmail}
                onChange={(e) => setReceiptEmail(e.target.value)}
                placeholder="Email for payment receipt (optional)"
                className="w-full rounded-xl border border-emerald-300/40 bg-black/25 px-3 py-1.5 text-xs text-white placeholder:text-emerald-200/60 focus:border-[#facc15] focus:outline-none sm:w-64"
              />
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleUpgrade}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#facc15] px-4 py-2 text-xs font-extrabold text-[#052917] shadow hover:bg-yellow-300 disabled:opacity-60"
            >
              <Crown className="h-4 w-4" />
              {busy ? 'Starting…' : upgradeLabel}
            </button>
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
        <div className="rounded-xl bg-black/25 p-3">
          <div className="flex items-center gap-1.5 text-emerald-200/80">
            <Crown className="h-3.5 w-3.5 text-[#facc15]" /> Streaming Time
          </div>
          <p className="mt-1 text-lg font-black">{effHours} hrs/day</p>
        </div>
        <div className="rounded-xl bg-black/25 p-3">
          <div className="flex items-center gap-1.5 text-emerald-200/80">
            <Users className="h-3.5 w-3.5 text-[#facc15]" /> Max Voice Guests
          </div>
          <p className="mt-1 text-lg font-black">{entitlement.maxVoiceParticipants}</p>
        </div>
        <div className="rounded-xl bg-black/25 p-3">
          <div className="flex items-center gap-1.5 text-emerald-200/80">
            <Mic className="h-3.5 w-3.5 text-[#10b981]" /> Concurrent Mics
          </div>
          <p className="mt-1 text-lg font-black">{entitlement.maxConcurrentSpeakers}</p>
        </div>
        <div className="rounded-xl bg-black/25 p-3">
          <div className="flex items-center gap-1.5 text-emerald-200/80">
            <ShieldCheck className="h-3.5 w-3.5 text-[#facc15]" /> Sessions ({data.monthKey})
          </div>
          <p className="mt-1 text-lg font-black">{usage.sessionCount}</p>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between text-[11px] text-emerald-100/90">
          <span>
            Voice minutes ({Number(usage.privateMinutes).toFixed(1)} private · {Number(usage.publicMinutes).toFixed(1)} public)
          </span>
          <strong className="text-white">
            {used.toFixed(1)} / {allowance} min ({pct}%)
          </strong>
        </div>
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-black/35">
          <div
            className={`h-full rounded-full ${pct >= 90 ? 'bg-[#ef4444]' : pct >= 70 ? 'bg-[#facc15]' : 'bg-[#10b981]'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {msg && (
        <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-emerald-900/60 px-3 py-2 text-xs text-emerald-100">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10b981]" /> {msg}
        </p>
      )}
      {err && (
        <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-rose-950/70 px-3 py-2 text-xs text-rose-100">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" /> {err}
        </p>
      )}
    </div>
  );
}
