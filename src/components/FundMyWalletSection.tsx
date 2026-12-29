import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  MapPin,
  Phone,
  RefreshCw,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import {
  getCashDepositStatusBadgeClass,
  getCashDepositStatusLabel,
  getFacilityTypeLabel,
  type CashDepositCentre,
  type CashDepositRegion,
  type CashDepositRequestRecord,
} from '../lib/cashDeposits.ts';

interface Props {
  onBalanceUpdated?: () => void;
  title?: string;
}

export function FundMyWalletSection({ onBalanceUpdated, title = 'Fund My Wallet' }: Props) {
  const [regions, setRegions] = useState<CashDepositRegion[]>([]);
  const [centres, setCentres] = useState<CashDepositCentre[]>([]);
  const [requests, setRequests] = useState<CashDepositRequestRecord[]>([]);
  const [walletBalance, setWalletBalance] = useState('0.00');
  const [currencySymbol, setCurrencySymbol] = useState('GH₵');
  const [loading, setLoading] = useState(true);

  const [selectedRegionId, setSelectedRegionId] = useState('');
  const [selectedCentreKey, setSelectedCentreKey] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<CashDepositRequestRecord | null>(null);

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [myRes, centresRes] = await Promise.all([
        apiFetch('/api/cash-deposits/my'),
        apiFetch('/api/cash-deposits/centres'),
      ]);
      if (myRes.ok) {
        const myData = (await myRes.json()) as {
          currencySymbol?: string;
          walletBalance?: string;
          defaultRegionId?: string | null;
          requests?: CashDepositRequestRecord[];
        };
        setCurrencySymbol(myData.currencySymbol || 'GH₵');
        setWalletBalance(myData.walletBalance ?? '0.00');
        setRequests(Array.isArray(myData.requests) ? myData.requests : []);
        if (myData.defaultRegionId) {
          setSelectedRegionId((prev) => prev || myData.defaultRegionId || '');
        }
      } else {
        const err = (await myRes.json().catch(() => null)) as { error?: string } | null;
        setError(err?.error || 'Could not load your wallet details.');
      }

      if (centresRes.ok) {
        const cData = (await centresRes.json()) as {
          regions?: CashDepositRegion[];
          centres?: CashDepositCentre[];
        };
        setRegions(Array.isArray(cData.regions) ? cData.regions : []);
        setCentres(Array.isArray(cData.centres) ? cData.centres : []);
      }
    } catch {
      setError('Network error while loading cash deposit options.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredCentres = useMemo(() => {
    if (!selectedRegionId) return centres;
    return centres.filter((c) => c.regionId === selectedRegionId);
  }, [centres, selectedRegionId]);

  useEffect(() => {
    if (!selectedCentreKey) return;
    const stillVisible = filteredCentres.some((c) => `${c.type}:${c.id}` === selectedCentreKey);
    if (!stillVisible) setSelectedCentreKey('');
  }, [filteredCentres, selectedCentreKey]);

  const selectedCentre = useMemo(() => {
    if (!selectedCentreKey) return null;
    return centres.find((c) => `${c.type}:${c.id}` === selectedCentreKey) || null;
  }, [centres, selectedCentreKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 1) {
      setError(`Enter a valid deposit amount of at least ${currencySymbol} 1.00.`);
      return;
    }
    if (!selectedCentre) {
      setError('Select an active Delivery Point or Collection Centre where you will pay.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/cash-deposits/requests', {
        method: 'POST',
        body: JSON.stringify({
          amount: num,
          facilityType: selectedCentre.type,
          facilityId: selectedCentre.id,
          customerNote: note.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        request?: CashDepositRequestRecord;
      } | null;
      if (!res.ok || !data?.request) {
        setError(data?.error || 'Could not create deposit request.');
        return;
      }
      setMessage(
        `Deposit request ${data.request.requestRef} created for ${currencySymbol} ${Number(data.request.requestedAmount).toFixed(2)}. Visit ${selectedCentre.name} to hand over your physical cash. Your wallet will be credited once the cash is confirmed and finally approved.`,
      );
      setAmount('');
      setNote('');
      await loadData();
      onBalanceUpdated?.();
    } catch {
      setError('Network error while submitting request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (reqRow: CashDepositRequestRecord) => {
    setMessage('');
    setError('');
    setCancellingId(reqRow.id);
    try {
      const res = await apiFetch(`/api/cash-deposits/requests/${reqRow.id}/cancel`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not cancel request.');
        return;
      }
      setMessage(`Deposit request ${reqRow.requestRef} has been cancelled.`);
      if (selectedRequest?.id === reqRow.id) setSelectedRequest(null);
      await loadData();
    } catch {
      setError('Network error while cancelling request.');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Banknote className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#07193f]">{title}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Physical Cash Deposit — pay in person at any active Dwadie Delivery Point or Collection Centre across all 16 regions of Ghana.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-violet-100 bg-violet-50/70 px-3.5 py-2 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-700">Current Wallet Balance</p>
              <p className="font-mono text-base font-extrabold text-[#07193f] tabular-nums">
                {currencySymbol} {Number(walletBalance).toFixed(2)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              aria-label="Refresh deposit requests"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {message && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-relaxed text-emerald-900">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Deposit Method
                </label>
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs font-bold text-emerald-900">
                  <Banknote className="h-4 w-4 text-emerald-700 shrink-0" />
                  Physical Cash Deposit
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Deposit Amount ({currencySymbol})
                </label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 100.00"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm focus:border-violet-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Filter by Region (All 16 Regions)
                </label>
                <select
                  value={selectedRegionId}
                  onChange={(e) => setSelectedRegionId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 focus:border-violet-700 focus:outline-none"
                >
                  <option value="">All active regions ({centres.length} centres)</option>
                  {regions.map((reg) => {
                    const count = centres.filter((c) => c.regionId === reg.id).length;
                    return (
                      <option key={reg.id} value={reg.id}>
                        {reg.name} ({count} active)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Delivery Point or Collection Centre
                </label>
                <select
                  required
                  value={selectedCentreKey}
                  onChange={(e) => setSelectedCentreKey(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 focus:border-violet-700 focus:outline-none"
                >
                  <option value="">Select active cash location...</option>
                  {filteredCentres.map((c) => (
                    <option key={`${c.type}:${c.id}`} value={`${c.type}:${c.id}`}>
                      {c.name} · {getFacilityTypeLabel(c.type)} ({c.regionName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Note (Optional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Will visit around 2:00 PM today"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:border-violet-700 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={submitting || !selectedCentre}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#07193f] px-6 py-3 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#12337d] disabled:opacity-50 transition-colors"
              >
                <Wallet className="h-4 w-4" />
                {submitting ? 'Submitting...' : 'Request Deposit'}
              </button>
              <p className="text-[11px] text-slate-500">
                Only the centre you select will collect and confirm your cash.
              </p>
            </div>
          </div>

          <div className="lg:col-span-5">
            {selectedCentre ? (
              <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4 space-y-2.5 text-xs h-full">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-800 border border-violet-200">
                      <Building2 className="h-3 w-3" />
                      {getFacilityTypeLabel(selectedCentre.type)}
                    </span>
                    <h3 className="mt-2 font-display text-sm font-bold text-[#07193f]">
                      {selectedCentre.name}
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-violet-900 bg-white px-2 py-1 rounded-md border border-violet-100">
                    {selectedCentre.code}
                  </span>
                </div>
                <p className="flex items-start gap-1.5 text-slate-700">
                  <MapPin className="h-3.5 w-3.5 mt-0.5 text-violet-700 shrink-0" />
                  <span>{selectedCentre.streetAddress} · <strong>{selectedCentre.regionName}</strong></span>
                </p>
                <p className="flex items-center gap-1.5 text-slate-600">
                  <Clock className="h-3.5 w-3.5 text-violet-700 shrink-0" />
                  Hours: {selectedCentre.operatingHours}
                </p>
                {selectedCentre.contactPhone && (
                  <p className="flex items-center gap-1.5 text-slate-600">
                    <Phone className="h-3.5 w-3.5 text-violet-700 shrink-0" />
                    {selectedCentre.contactPhone}
                  </p>
                )}
                <div className="rounded-lg bg-white/80 border border-violet-100 p-2.5 text-[11px] leading-relaxed text-slate-600 mt-2">
                  <strong>How it works:</strong> Submit your request → visit this centre and pay physical cash → staff confirm receipt → Regional Manager or Head Admin approves → your wallet is credited immediately.
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-5 text-xs text-slate-600 h-full flex flex-col justify-center space-y-2">
                <p className="font-semibold text-slate-800">Choose a centre to see its location &amp; hours</p>
                <p className="leading-relaxed">
                  {filteredCentres.length > 0
                    ? `${filteredCentres.length} active cash deposit location${filteredCentres.length === 1 ? '' : 's'} available${selectedRegionId ? ' in this region' : ' nationwide'}.`
                    : 'No active cash deposit centres are currently operational in the selected region. Try selecting All active regions.'}
                </p>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Request History Table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-base font-extrabold text-[#07193f]">
              My Cash Deposit Requests ({requests.length})
            </h3>
            <p className="text-xs text-slate-500">Track every physical cash deposit from request to wallet credit.</p>
          </div>
        </div>

        {loading && requests.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading your deposit requests...</p>
        ) : requests.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No physical cash deposit requests yet. Submit your first request above.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {requests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#07193f]">{r.requestRef}</span>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${getCashDepositStatusBadgeClass(r.status)}`}>
                      {getCashDepositStatusLabel(r.status)}
                    </span>
                    {r.discrepancyFlagged && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        <AlertTriangle className="h-3 w-3" /> Amount adjusted
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600">
                    {r.facilityName} ({getFacilityTypeLabel(r.facilityType)}) · {r.regionName} · {new Date(r.createdAt).toLocaleString()}
                  </p>
                  {r.rejectionReason && (
                    <p className="text-rose-700 font-medium">Reason: {r.rejectionReason}</p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <p className="font-mono text-sm font-extrabold text-[#07193f] tabular-nums">
                      {currencySymbol} {Number(r.actualAmountReceived ?? r.requestedAmount).toFixed(2)}
                    </p>
                    {r.actualAmountReceived && Math.abs(Number(r.actualAmountReceived) - Number(r.requestedAmount)) > 0.009 && (
                      <p className="font-mono text-[10px] text-amber-700 tabular-nums">
                        Requested {currencySymbol} {Number(r.requestedAmount).toFixed(2)}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedRequest(r)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5" /> Details
                  </button>

                  {r.status === 'PENDING_CASH_COLLECTION' && (
                    <button
                      type="button"
                      disabled={cancellingId === r.id}
                      onClick={() => void handleCancel(r)}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      {cancellingId === r.id ? 'Cancelling...' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Progress Detail Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="font-mono text-xs font-bold text-violet-700">{selectedRequest.requestRef}</p>
                <h3 className="font-display text-lg font-extrabold text-[#07193f]">Cash Deposit Progress</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="text-slate-500">Status</p>
                <span className={`mt-1 inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${getCashDepositStatusBadgeClass(selectedRequest.status)}`}>
                  {getCashDepositStatusLabel(selectedRequest.status)}
                </span>
              </div>
              <div className="text-right">
                <p className="text-slate-500">Requested Amount</p>
                <p className="font-mono text-base font-extrabold text-[#07193f]">
                  {currencySymbol} {Number(selectedRequest.requestedAmount).toFixed(2)}
                </p>
              </div>
            </div>

            <ol className="space-y-3 text-xs">
              <li className="flex items-start gap-3">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-slate-900">1. Request Submitted</p>
                  <p className="text-slate-500">
                    {new Date(selectedRequest.createdAt).toLocaleString()} · {selectedRequest.facilityName} ({selectedRequest.facilityCode})
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                {selectedRequest.confirmedAt ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : selectedRequest.status === 'REJECTED' || selectedRequest.status === 'CANCELLED' ? (
                  <XCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold text-slate-900">2. Physical Cash Collection Confirmation</p>
                  <p className="text-slate-500">
                    {selectedRequest.confirmedAt
                      ? `Confirmed ${currencySymbol} ${Number(selectedRequest.actualAmountReceived ?? 0).toFixed(2)} by ${selectedRequest.confirmedByName || 'Centre Admin'} on ${new Date(selectedRequest.confirmedAt).toLocaleString()}`
                      : 'Visit the selected centre to hand over your physical cash.'}
                  </p>
                  {selectedRequest.collectionRef && (
                    <p className="font-mono text-[11px] text-slate-500">Receipt Ref: {selectedRequest.collectionRef}</p>
                  )}
                  {selectedRequest.collectionNote && (
                    <p className="text-slate-600 italic">Note: {selectedRequest.collectionNote}</p>
                  )}
                </div>
              </li>
              <li className="flex items-start gap-3">
                {selectedRequest.status === 'APPROVED' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : selectedRequest.status === 'REJECTED' ? (
                  <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold text-slate-900">3. Final Approval &amp; Wallet Credit</p>
                  {selectedRequest.status === 'APPROVED' ? (
                    <p className="text-emerald-700">
                      Approved by {selectedRequest.decidedByName || 'Approver'} · Wallet Ref{' '}
                      <span className="font-mono font-bold">{selectedRequest.walletTransactionRef}</span>
                    </p>
                  ) : selectedRequest.status === 'REJECTED' ? (
                    <p className="text-rose-700">
                      Rejected: {selectedRequest.rejectionReason}
                      {selectedRequest.refundReconciliationStatus === 'PENDING_RETURN'
                        ? ' (Physical cash return pending reconciliation.)'
                        : selectedRequest.refundReconciliationStatus === 'RETURNED'
                          ? ' (Physical cash returned.)'
                          : ''}
                    </p>
                  ) : (
                    <p className="text-slate-500">
                      Pending Regional Manager or Head Admin final approval before wallet is credited.
                    </p>
                  )}
                </div>
              </li>
            </ol>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              {selectedRequest.status === 'PENDING_CASH_COLLECTION' && (
                <button
                  type="button"
                  disabled={cancellingId === selectedRequest.id}
                  onClick={() => void handleCancel(selectedRequest)}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Cancel Request
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="rounded-lg bg-[#07193f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#12337d]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
