import React, { useEffect, useState } from 'react';
import {
  Activity,
  Crown,
  DollarSign,
  Mic,
  Radio,
  Save,
  Settings,
  Users,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { HybridStreamingStatus, TraderVoiceEntitlement } from '../types.ts';

interface OverviewResponse {
  monthKey: string;
  streamingStatus: HybridStreamingStatus;
  totals: {
    privateMinutes: number;
    publicMinutes: number;
    totalMinutes: number;
    sessionCount: number;
    avgDurationMin: number;
    activeVoiceParticipants: number;
    cloudflareBroadcastMinutes: number;
    cloudflareDeliveryMinutes: number;
    estimatedLivekitUsd: number;
    estimatedCloudflareUsd: number;
    estimatedTotalUsd: number;
    estimatedTotalGhs: number;
    providerReportedLivekitUsd: number | null;
    providerReportedCloudflareUsd: number | null;
    usdToGhsRate: number;
  };
  perTrader: Array<{
    traderId: string;
    businessName: string;
    marketId: string;
    privateMinutes: string;
    publicMinutes: string;
    totalMinutes: string;
    sessionCount: number;
    avgDurationMin: number;
    estimatedLivekitUsd: string;
    estimatedCloudflareUsd: string;
    providerReportedLivekitUsd: string | null;
    providerReportedCloudflareUsd: string | null;
  }>;
  traders: Array<{
    id: string;
    marketId: string;
    businessName: string;
    verificationStatus: string;
    subscriptionStatus?: string;
    subscriptionRenewsAt?: string | null;
    premiumLiveEnabled: boolean;
    premiumLiveSuspended: boolean;
    premiumLiveExpiresAt: string | null;
    premiumVoiceCapacityOverride: number | null;
    customStreamingHoursOverride?: number | null;
    entitlement: TraderVoiceEntitlement;
  }>;
  currencySymbol: string;
}

export function AdminVoiceCostPanel() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [settingsForm, setSettingsForm] = useState({
    premiumLiveEnabled: true,
    traderBillingMode: 'DAILY' as 'DAILY' | 'WEEKLY',
    traderDailyRate: '5.00',
    traderWeeklyRate: '25.00',
    dailyStreamingHours: '4',
    premiumTraderDailyRate: '15.00',
    premiumStreamingHours: '6',
    premiumSubscriptionDays: '30',
    standardVoiceMaxParticipants: '1',
    premiumVoiceMaxParticipants: '5',
    premiumMaxConcurrentSpeakers: '3',
    standardVoiceMonthlyMinutes: '120',
    premiumVoiceMonthlyMinutes: '600',
    voiceIdleGraceSeconds: '90',
    livekitRatePerParticipantMinUsd: '0.00400',
    cloudflareStreamRatePer1kMinUsd: '1.0000',
    cloudflareStorageRatePer1kMinUsd: '5.0000',
    usdToGhsRate: '15.5000',
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [actualTarget, setActualTarget] = useState<{ traderId: string; businessName: string; monthKey: string; lk: string; cf: string } | null>(null);
  const [grantForm, setGrantForm] = useState<{
    traderId: string;
    tier: 'STANDARD' | 'PREMIUM';
    days: string;
    streamingHoursOverride: string;
    note: string;
  }>({
    traderId: '',
    tier: 'PREMIUM',
    days: '1',
    streamingHoursOverride: '',
    note: '',
  });

  const load = async () => {
    try {
      const [ovRes, setRes] = await Promise.all([
        apiFetch('/api/admin/voice-cost-overview'),
        apiFetch('/api/admin/settings'),
      ]);
      if (ovRes.ok) {
        setData((await ovRes.json()) as OverviewResponse);
        setError('');
      } else {
        const errJson = (await ovRes.json().catch(() => ({}))) as { error?: string };
        setError(errJson.error || `Unable to load voice & streaming cost monitoring (HTTP ${ovRes.status}).`);
      }
      if (setRes.ok) {
        const sJson = (await setRes.json()) as { settings?: Record<string, unknown> };
        const s = sJson.settings || {};
        setSettingsForm({
          premiumLiveEnabled: Boolean(s.premiumLiveEnabled ?? true),
          traderBillingMode: String(s.traderBillingMode ?? 'DAILY').toUpperCase() === 'WEEKLY' ? 'WEEKLY' : 'DAILY',
          traderDailyRate: String(s.traderDailyRate ?? '5.00'),
          traderWeeklyRate: String(s.traderWeeklyRate ?? '25.00'),
          dailyStreamingHours: String(s.dailyStreamingHours ?? '4'),
          premiumTraderDailyRate: String(s.premiumTraderDailyRate ?? '15.00'),
          premiumStreamingHours: String(s.premiumStreamingHours ?? '6'),
          premiumSubscriptionDays: String(s.premiumSubscriptionDays ?? '30'),
          standardVoiceMaxParticipants: String(s.standardVoiceMaxParticipants ?? '1'),
          premiumVoiceMaxParticipants: String(s.premiumVoiceMaxParticipants ?? '5'),
          premiumMaxConcurrentSpeakers: String(s.premiumMaxConcurrentSpeakers ?? '3'),
          standardVoiceMonthlyMinutes: String(s.standardVoiceMonthlyMinutes ?? '120'),
          premiumVoiceMonthlyMinutes: String(s.premiumVoiceMonthlyMinutes ?? '600'),
          voiceIdleGraceSeconds: String(s.voiceIdleGraceSeconds ?? '90'),
          livekitRatePerParticipantMinUsd: String(s.livekitRatePerParticipantMinUsd ?? '0.00400'),
          cloudflareStreamRatePer1kMinUsd: String(s.cloudflareStreamRatePer1kMinUsd ?? '1.0000'),
          cloudflareStorageRatePer1kMinUsd: String(s.cloudflareStorageRatePer1kMinUsd ?? '5.0000'),
          usdToGhsRate: String(s.usdToGhsRate ?? '15.5000'),
        });
      }
    } catch {
      setError('Unable to load voice & streaming cost monitoring data.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          premiumLiveEnabled: settingsForm.premiumLiveEnabled,
          traderBillingMode: settingsForm.traderBillingMode,
          traderDailyRate: Number(settingsForm.traderDailyRate),
          traderWeeklyRate: Number(settingsForm.traderWeeklyRate),
          dailyStreamingHours: Number(settingsForm.dailyStreamingHours),
          premiumTraderDailyRate: Number(settingsForm.premiumTraderDailyRate),
          premiumStreamingHours: Number(settingsForm.premiumStreamingHours),
          premiumSubscriptionDays: Number(settingsForm.premiumSubscriptionDays),
          standardVoiceMaxParticipants: Number(settingsForm.standardVoiceMaxParticipants),
          premiumVoiceMaxParticipants: Number(settingsForm.premiumVoiceMaxParticipants),
          premiumMaxConcurrentSpeakers: Number(settingsForm.premiumMaxConcurrentSpeakers),
          standardVoiceMonthlyMinutes: Number(settingsForm.standardVoiceMonthlyMinutes),
          premiumVoiceMonthlyMinutes: Number(settingsForm.premiumVoiceMonthlyMinutes),
          voiceIdleGraceSeconds: Number(settingsForm.voiceIdleGraceSeconds),
          livekitRatePerParticipantMinUsd: Number(settingsForm.livekitRatePerParticipantMinUsd),
          cloudflareStreamRatePer1kMinUsd: Number(settingsForm.cloudflareStreamRatePer1kMinUsd),
          cloudflareStorageRatePer1kMinUsd: Number(settingsForm.cloudflareStorageRatePer1kMinUsd),
          usdToGhsRate: Number(settingsForm.usdToGhsRate),
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error || 'Could not save streaming settings.');
        return;
      }
      setNotice('Streaming prices, durations, voice limits, and cost rates saved.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleGrantStreaming = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantForm.traderId) {
      setError('Select a trader to grant streaming access.');
      return;
    }
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const hoursRaw = grantForm.streamingHoursOverride.trim();
      const res = await apiFetch(`/api/admin/traders/${grantForm.traderId}/grant-streaming`, {
        method: 'POST',
        body: JSON.stringify({
          tier: grantForm.tier,
          days: Math.max(1, Number(grantForm.days) || 1),
          streamingHoursOverride: hoursRaw === '' ? undefined : Number(hoursRaw),
          note: grantForm.note.trim() || undefined,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string; trader?: { businessName?: string }; entitlement?: TraderVoiceEntitlement };
      if (!res.ok) {
        setError(j.error || 'Could not grant streaming access.');
        return;
      }
      setNotice(
        `Granted ${grantForm.tier} streaming access to ${j.trader?.businessName || 'trader'} for ${grantForm.days} ${Number(grantForm.days) === 1 ? 'day' : 'days'} (${j.entitlement?.effectiveDailyStreamingHours ?? '?'} hrs/day).`,
      );
      setGrantForm((prev) => ({ ...prev, note: '', streamingHoursOverride: '' }));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const updateTraderPremium = async (
    traderId: string,
    payload: { premiumLiveEnabled?: boolean; premiumLiveSuspended?: boolean; extendDays?: number; premiumVoiceCapacityOverride?: number | null },
  ) => {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await apiFetch(`/api/admin/traders/${traderId}/premium-live`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error || 'Failed to update trader Premium Live access.');
        return;
      }
      setNotice('Trader Premium Live entitlement updated.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const openActualEditor = (row: OverviewResponse['perTrader'][number], monthKey: string) => {
    setActualTarget({
      traderId: row.traderId,
      businessName: row.businessName,
      monthKey,
      lk: row.providerReportedLivekitUsd ?? '',
      cf: row.providerReportedCloudflareUsd ?? '',
    });
  };

  const saveActual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actualTarget) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        traderId: actualTarget.traderId,
        monthKey: actualTarget.monthKey,
        providerReportedLivekitUsd: actualTarget.lk.trim() === '' ? null : Number(actualTarget.lk),
        providerReportedCloudflareUsd: actualTarget.cf.trim() === '' ? null : Number(actualTarget.cf),
      };
      const res = await apiFetch('/api/admin/voice-cost-overview/provider-actuals', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setNotice(`Actual provider-reported cost saved for ${actualTarget.businessName}.`);
        setActualTarget(null);
        await load();
      } else {
        setError('Could not save provider-reported costs.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-3">
        <span>{error || 'Loading streaming & voice cost monitoring…'}</span>
        {error && (
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  const { totals, streamingStatus, currencySymbol } = data;

  return (
    <div className="space-y-5 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
            <Activity className="h-5 w-5 text-emerald-700" />
            Streaming, Voice Cost Monitoring &amp; Premium Live ({data.monthKey})
          </h2>
          <p className="mt-1 text-xs text-slate-600">{streamingStatus.note}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] font-bold">
          <span
            className={`rounded-full px-3 py-1 ${
              streamingStatus.cloudflare.configured
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            Broadcast: {streamingStatus.cloudflare.configured ? 'Configured' : 'Not Configured'}
          </span>
          <span
            className={`rounded-full px-3 py-1 ${
              streamingStatus.livekit.configured
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-rose-100 text-rose-800'
            }`}
          >
            Voice Bridge: {streamingStatus.livekit.configured ? 'Configured' : 'Missing'}
          </span>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {notice}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" /> {error}
        </div>
      )}

      {/* Monthly KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Mic className="h-3.5 w-3.5 text-emerald-600" /> Voice Minutes
          </p>
          <p className="mt-1 text-xl font-black text-slate-900">{totals.totalMinutes.toFixed(1)}</p>
          <p className="text-[10px] text-slate-500">
            {totals.privateMinutes.toFixed(1)} private · {totals.publicMinutes.toFixed(1)} public
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Users className="h-3.5 w-3.5 text-emerald-600" /> Sessions / Live Now
          </p>
          <p className="mt-1 text-xl font-black text-slate-900">
            {totals.sessionCount} <span className="text-sm font-semibold text-emerald-700">({totals.activeVoiceParticipants} active)</span>
          </p>
          <p className="text-[10px] text-slate-500">Avg duration: {totals.avgDurationMin.toFixed(1)} min</p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
            <DollarSign className="h-3.5 w-3.5" /> Estimated Cost (Formula)
          </p>
          <p className="mt-1 text-xl font-black text-amber-950">
            ${totals.estimatedTotalUsd.toFixed(4)}
          </p>
          <p className="text-[10px] text-amber-800">
            ≈ {currencySymbol} {totals.estimatedTotalGhs.toFixed(2)} (Voice ${totals.estimatedLivekitUsd.toFixed(3)} · Broadcast ${totals.estimatedCloudflareUsd.toFixed(3)})
          </p>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-800">
            <Radio className="h-3.5 w-3.5" /> Provider-Reported Actual
          </p>
          <p className="mt-1 text-xl font-black text-blue-950">
            {totals.providerReportedLivekitUsd !== null || totals.providerReportedCloudflareUsd !== null
              ? `$${((totals.providerReportedLivekitUsd || 0) + (totals.providerReportedCloudflareUsd || 0)).toFixed(4)}`
              : 'Not recorded'}
          </p>
          <p className="text-[10px] text-blue-700">Entered manually from provider invoices</p>
        </div>
      </div>

      {/* Per-Trader Usage Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Trader</th>
              <th className="px-3 py-2">Private Min</th>
              <th className="px-3 py-2">Public Min</th>
              <th className="px-3 py-2">Sessions</th>
              <th className="px-3 py-2">Est. USD</th>
              <th className="px-3 py-2">Actual USD</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.perTrader.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-center text-slate-400">
                  No voice sessions recorded yet for {data.monthKey}.
                </td>
              </tr>
            ) : (
              data.perTrader.map((row) => (
                <tr key={row.traderId}>
                  <td className="px-3 py-2 font-semibold text-slate-900">
                    {row.businessName} <span className="block text-[10px] font-normal text-slate-400">{row.marketId}</span>
                  </td>
                  <td className="px-3 py-2 font-mono">{Number(row.privateMinutes).toFixed(1)}</td>
                  <td className="px-3 py-2 font-mono">{Number(row.publicMinutes).toFixed(1)}</td>
                  <td className="px-3 py-2 font-mono">{row.sessionCount}</td>
                  <td className="px-3 py-2 font-mono text-amber-800">
                    ${(Number(row.estimatedLivekitUsd) + Number(row.estimatedCloudflareUsd)).toFixed(4)}
                  </td>
                  <td className="px-3 py-2 font-mono text-blue-800">
                    {row.providerReportedLivekitUsd || row.providerReportedCloudflareUsd
                      ? `$${(Number(row.providerReportedLivekitUsd || 0) + Number(row.providerReportedCloudflareUsd || 0)).toFixed(4)}`
                      : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => openActualEditor(row, data.monthKey)}
                      className="rounded-lg border border-blue-200 px-2.5 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-50"
                    >
                      Set Actual
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {actualTarget && (
        <form
          onSubmit={saveActual}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs"
        >
          <div className="min-w-[160px]">
            <p className="font-bold text-blue-950">{actualTarget.businessName}</p>
            <p className="text-[10px] text-blue-700">Invoice actuals for {actualTarget.monthKey}</p>
          </div>
          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase text-blue-800">Voice Bridge USD</span>
            <input
              type="number"
              step="any"
              min="0"
              placeholder="Leave blank"
              value={actualTarget.lk}
              onChange={(e) => setActualTarget((prev) => (prev ? { ...prev, lk: e.target.value } : null))}
              className="w-32 rounded-lg border border-blue-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase text-blue-800">Broadcast USD</span>
            <input
              type="number"
              step="any"
              min="0"
              placeholder="Leave blank"
              value={actualTarget.cf}
              onChange={(e) => setActualTarget((prev) => (prev ? { ...prev, cf: e.target.value } : null))}
              className="w-32 rounded-lg border border-blue-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
            />
          </label>
          <div className="flex gap-1.5">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              Save Actuals
            </button>
            <button
              type="button"
              onClick={() => setActualTarget(null)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Head Admin Direct Streaming Grant + Premium Trader Live Controls */}
      <div className="space-y-3">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
          <Crown className="h-4 w-4 text-amber-500" /> Grant Streaming Access &amp; Trader Entitlements
        </h3>

        <form
          onSubmit={handleGrantStreaming}
          className="grid grid-cols-1 gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs sm:grid-cols-2 lg:grid-cols-5"
        >
          <label className="space-y-1 lg:col-span-2">
            <span className="block text-[10px] font-bold uppercase text-emerald-900">Select Trader</span>
            <select
              value={grantForm.traderId}
              onChange={(e) => setGrantForm((prev) => ({ ...prev, traderId: e.target.value }))}
              className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
            >
              <option value="">Choose a trader…</option>
              {data.traders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.businessName} ({t.marketId}) — {t.verificationStatus}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase text-emerald-900">Access Tier</span>
            <select
              value={grantForm.tier}
              onChange={(e) => setGrantForm((prev) => ({ ...prev, tier: e.target.value as 'STANDARD' | 'PREMIUM' }))}
              className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
            >
              <option value="STANDARD">Standard Live</option>
              <option value="PREMIUM">Premium Live</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase text-emerald-900">Days Valid</span>
            <input
              type="number"
              min={1}
              max={365}
              value={grantForm.days}
              onChange={(e) => setGrantForm((prev) => ({ ...prev, days: e.target.value }))}
              className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase text-emerald-900">Custom Hrs/Day</span>
            <input
              type="number"
              min={1}
              max={24}
              placeholder={`Default (${grantForm.tier === 'PREMIUM' ? settingsForm.premiumStreamingHours : settingsForm.dailyStreamingHours}h)`}
              value={grantForm.streamingHoursOverride}
              onChange={(e) => setGrantForm((prev) => ({ ...prev, streamingHoursOverride: e.target.value }))}
              className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-5">
            <input
              type="text"
              placeholder="Optional note sent to trader (e.g., Complimentary 6h showcase pass)"
              value={grantForm.note}
              onChange={(e) => setGrantForm((prev) => ({ ...prev, note: e.target.value }))}
              className="min-w-0 w-full sm:min-w-[200px] flex-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            />
            <div className="flex items-center gap-1">
              {['1', '7', '30'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setGrantForm((prev) => ({ ...prev, days: d }))}
                  className="rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  {d}d
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={busy || !grantForm.traderId}
              className="rounded-xl bg-emerald-700 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Grant Streaming Access
            </button>
          </div>
        </form>

        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {data.traders.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <div>
                <span className="font-bold text-slate-900">{t.businessName}</span>{' '}
                <span className="font-mono text-[10px] text-slate-500">{t.marketId}</span>
                <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  {t.entitlement.tier} · {t.entitlement.effectiveDailyStreamingHours ?? settingsForm.dailyStreamingHours}h/day · max {t.entitlement.maxVoiceParticipants} guests
                </span>
                {t.subscriptionStatus === 'ACTIVE' && (
                  <span className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Active Pass
                  </span>
                )}
                {t.premiumLiveSuspended && (
                  <span className="ml-1.5 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                    Suspended
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setGrantForm({
                      traderId: t.id,
                      tier: t.premiumLiveEnabled ? 'PREMIUM' : 'STANDARD',
                      days: '1',
                      streamingHoursOverride: t.customStreamingHoursOverride ? String(t.customStreamingHoursOverride) : '',
                      note: '',
                    })
                  }
                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100"
                >
                  Grant Access
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateTraderPremium(t.id, { premiumLiveEnabled: !t.premiumLiveEnabled, premiumLiveSuspended: false })}
                  className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                    t.premiumLiveEnabled
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                  }`}
                >
                  {t.premiumLiveEnabled ? 'Premium On' : 'Enable Premium'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateTraderPremium(t.id, { extendDays: 30, premiumLiveEnabled: true })}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  +30 days
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateTraderPremium(t.id, { premiumLiveSuspended: !t.premiumLiveSuspended })}
                  className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50"
                >
                  {t.premiumLiveSuspended ? 'Unsuspend' : 'Suspend'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Configurable Streaming, Limits & Cost Rate Settings */}
      <form onSubmit={saveSettings} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
            <Settings className="h-4 w-4 text-emerald-700" /> Configurable Streaming Prices, Durations &amp; Limits
          </h3>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={settingsForm.premiumLiveEnabled}
              onChange={(e) => setSettingsForm((s) => ({ ...s, premiumLiveEnabled: e.target.checked }))}
              className="rounded"
            />
            Premium Live Globally Enabled
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-900">
          <span>
            Preview: <strong>Standard</strong> ={' '}
            {settingsForm.traderBillingMode === 'WEEKLY'
              ? `${currencySymbol} ${Number(settingsForm.traderWeeklyRate || 0).toFixed(2)}/week (Weekly Subscription)`
              : `${currencySymbol} ${Number(settingsForm.traderDailyRate || 0).toFixed(2)}/day (Daily Pay-As-You-Go)`}{' '}
            for <strong>{settingsForm.dailyStreamingHours || 4} hrs/day</strong>
            {' · '}
            <strong>Premium</strong> = {currencySymbol} {Number(settingsForm.premiumTraderDailyRate || 0).toFixed(2)}{' '}
            {Number(settingsForm.premiumSubscriptionDays || 30) === 1
              ? `for ${settingsForm.premiumStreamingHours || 6} hrs streaming (1 day pass)`
              : `for ${settingsForm.premiumSubscriptionDays || 30} days (${settingsForm.premiumStreamingHours || 6} hrs/day)`}
          </span>
          <label className="inline-flex items-center gap-1.5 font-bold">
            <span>Billing:</span>
            <select
              value={settingsForm.traderBillingMode}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  traderBillingMode: e.target.value === 'WEEKLY' ? 'WEEKLY' : 'DAILY',
                }))
              }
              className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] text-slate-900"
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-4">
          {[
            ['traderDailyRate', `Standard Rate (${currencySymbol}/day)`],
            ['traderWeeklyRate', `Weekly Rate (${currencySymbol}/week)`],
            ['dailyStreamingHours', 'Standard Hrs / Day (1-24)'],
            ['premiumTraderDailyRate', `Premium Price (${currencySymbol})`],
            ['premiumStreamingHours', 'Premium Hrs / Day (1-24)'],
            ['premiumSubscriptionDays', 'Premium Validity (days, 1=single day)'],
            ['standardVoiceMaxParticipants', 'Standard Max Guests'],
            ['premiumVoiceMaxParticipants', 'Premium Max Guests'],
            ['premiumMaxConcurrentSpeakers', 'Premium Active Mics'],
            ['standardVoiceMonthlyMinutes', 'Standard Min/Month'],
            ['premiumVoiceMonthlyMinutes', 'Premium Min/Month'],
            ['voiceIdleGraceSeconds', 'Idle Grace (sec)'],
            ['livekitRatePerParticipantMinUsd', 'Voice USD/p-min'],
            ['cloudflareStreamRatePer1kMinUsd', 'Broadcast Delivery $/1k min'],
            ['cloudflareStorageRatePer1kMinUsd', 'Broadcast Storage $/1k min'],
            ['usdToGhsRate', 'USD → GHS Rate'],
          ].map(([key, label]) => (
            <label key={key} className="space-y-1">
              <span className="block text-[10px] font-bold uppercase text-slate-500">{label}</span>
              <input
                type="number"
                step="any"
                value={settingsForm[key as keyof typeof settingsForm] as string}
                onChange={(e) => setSettingsForm((s) => ({ ...s, [key]: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
              />
            </label>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" /> Save Streaming &amp; Voice Config
          </button>
        </div>
      </form>
    </div>
  );
}
