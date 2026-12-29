import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Phone,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import {
  getCashDepositStatusBadgeClass,
  getCashDepositStatusLabel,
  getFacilityTypeLabel,
  type CashDepositRequestRecord,
} from '../lib/cashDeposits.ts';

interface Props {
  currencySymbol?: string;
}

export function OpsCashDepositsPanel({ currencySymbol = 'GH₵' }: Props) {
  const [requests, setRequests] = useState<CashDepositRequestRecord[]>([]);
  const [summary, setSummary] = useState({
    pendingCollection: 0,
    awaitingApproval: 0,
    approved: 0,
    rejected: 0,
  });
  const [filter, setFilter] = useState<'PENDING_CASH_COLLECTION' | 'CASH_RECEIVED_AWAITING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING_CASH_COLLECTION');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [confirmTarget, setConfirmTarget] = useState<CashDepositRequestRecord | null>(null);
  const [actualAmount, setActualAmount] = useState('');
  const [collectionRef, setCollectionRef] = useState('');
  const [collectionNote, setCollectionNote] = useState('');
  const [busy, setBusy] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<CashDepositRequestRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/ops/cash-deposits');
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        summary?: typeof summary;
        requests?: CashDepositRequestRecord[];
      } | null;
      if (!res.ok || !data) {
        setError(data?.error || 'Could not load cash deposit requests.');
        return;
      }
      if (data.summary) setSummary(data.summary);
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch {
      setError('Network error while loading deposit requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openConfirmModal = (row: CashDepositRequestRecord) => {
    setConfirmTarget(row);
    setActualAmount(Number(row.requestedAmount).toFixed(2));
    setCollectionRef('');
    setCollectionNote('');
    setError('');
  };

  const handleConfirmCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget) return;
    setError('');
    setMessage('');
    const num = Number(actualAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter the exact physical cash amount received.');
      return;
    }
    const requested = Number(confirmTarget.requestedAmount);
    const hasDiscrepancy = Math.abs(num - requested) > 0.009;
    if (hasDiscrepancy && collectionNote.trim().length < 5) {
      setError('Amount differs from requested. Enter a clear note (min 5 characters) explaining the discrepancy.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch(`/api/ops/cash-deposits/${confirmTarget.id}/confirm-cash`, {
        method: 'POST',
        body: JSON.stringify({
          actualAmountReceived: num,
          collectionRef: collectionRef.trim(),
          collectionNote: collectionNote.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not confirm physical cash receipt.');
        return;
      }
      setMessage(
        data?.message ||
          `Physical cash confirmed for ${confirmTarget.requestRef}. Sent for Regional Manager / Head Admin final approval.`,
      );
      setConfirmTarget(null);
      await loadData();
    } catch {
      setError('Network error while confirming cash.');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setError('');
    setMessage('');
    if (rejectReason.trim().length < 5) {
      setError('Enter a clear rejection reason (at least 5 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/ops/cash-deposits/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not reject request.');
        return;
      }
      setMessage(`Deposit request ${rejectTarget.requestRef} rejected.`);
      setRejectTarget(null);
      setRejectReason('');
      await loadData();
    } catch {
      setError('Network error while rejecting request.');
    } finally {
      setBusy(false);
    }
  };

  const visibleRequests = filter === 'ALL' ? requests : requests.filter((r) => r.status === filter);
  const confirmNum = Number(actualAmount || 0);
  const confirmDiscrepancy = confirmTarget ? Math.abs(confirmNum - Number(confirmTarget.requestedAmount)) > 0.009 : false;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <Banknote className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Physical Cash Deposit Collection
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Confirm physical cash received for requests assigned to your centre only. Wallets are never credited here — final approval is completed by your Regional Manager or Head Admin.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-violet-950">
        <ShieldCheck className="h-4 w-4 text-violet-700 shrink-0 mt-0.5" />
        <p>
          <strong>Important Control:</strong> Confirming cash moves the request to{' '}
          <strong>Cash Received – Awaiting Final Approval</strong>. Your account cannot directly credit customer or trader wallets.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
          <p className="text-[11px] font-semibold text-amber-800">Pending Collection</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-950 tabular-nums">{summary.pendingCollection}</p>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
          <p className="text-[11px] font-semibold text-sky-800">Awaiting Approval</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-sky-950 tabular-nums">{summary.awaitingApproval}</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <p className="text-[11px] font-semibold text-emerald-800">Approved &amp; Credited</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-950 tabular-nums">{summary.approved}</p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
          <p className="text-[11px] font-semibold text-rose-800">Rejected</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-rose-950 tabular-nums">{summary.rejected}</p>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
        {(
          [
            { id: 'PENDING_CASH_COLLECTION', label: `Pending Collection (${summary.pendingCollection})` },
            { id: 'CASH_RECEIVED_AWAITING_APPROVAL', label: `Awaiting Approval (${summary.awaitingApproval})` },
            { id: 'APPROVED', label: `Approved (${summary.approved})` },
            { id: 'REJECTED', label: `Rejected (${summary.rejected})` },
            { id: 'ALL', label: `All (${requests.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`rounded-lg px-3 py-1.5 transition-colors ${
              filter === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && requests.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-500">Loading assigned deposit requests...</p>
      ) : visibleRequests.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-500">
          No deposit requests found in this status for your centre.
        </p>
      ) : (
        <div className="divide-y divide-slate-100">
          {visibleRequests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 py-4 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-slate-900">{r.requestRef}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                    {r.accountType}
                  </span>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${getCashDepositStatusBadgeClass(r.status)}`}>
                    {getCashDepositStatusLabel(r.status)}
                  </span>
                  {r.discrepancyFlagged && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                      <AlertTriangle className="h-3 w-3" /> Discrepancy flagged
                    </span>
                  )}
                </div>
                <p className="font-semibold text-slate-800">
                  {r.accountHolderName}{' '}
                  <span className="font-mono text-slate-500">({r.marketId || 'ID pending'})</span>
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500">
                  <span>{getFacilityTypeLabel(r.facilityType)} · {new Date(r.createdAt).toLocaleString()}</span>
                  {r.accountContactPhone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {r.accountContactPhone}
                    </span>
                  )}
                </div>
                {r.customerNote && (
                  <p className="text-slate-600 italic">User note: {r.customerNote}</p>
                )}
                {r.collectionRef && (
                  <p className="font-mono text-[11px] text-slate-500">Receipt Ref: {r.collectionRef}</p>
                )}
                {r.collectionNote && (
                  <p className="text-slate-600">Internal note: {r.collectionNote}</p>
                )}
                {r.rejectionReason && (
                  <p className="font-medium text-rose-700">Rejected: {r.rejectionReason}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className="text-[10px] uppercase text-slate-500">Requested</p>
                  <p className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                    {currencySymbol} {Number(r.requestedAmount).toFixed(2)}
                  </p>
                  {r.actualAmountReceived && (
                    <p className="font-mono text-[11px] font-semibold text-sky-700 tabular-nums">
                      Received: {currencySymbol} {Number(r.actualAmountReceived).toFixed(2)}
                    </p>
                  )}
                </div>

                {r.status === 'PENDING_CASH_COLLECTION' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openConfirmModal(r)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-[11px] font-bold text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm Cash Received
                    </button>
                    <button
                      type="button"
                      onClick={() => { setRejectTarget(r); setRejectReason(''); setError(''); }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Confirm Cash Received Modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form onSubmit={handleConfirmCash} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-bold text-emerald-700">{confirmTarget.requestRef}</p>
                <h3 className="font-display text-lg font-extrabold text-slate-900">Confirm Physical Cash Received</h3>
              </div>
              <button type="button" onClick={() => setConfirmTarget(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
              <p><strong>Account:</strong> {confirmTarget.accountHolderName} ({confirmTarget.accountType})</p>
              <p><strong>Market ID:</strong> <span className="font-mono">{confirmTarget.marketId}</span></p>
              <p><strong>Requested Amount:</strong> <span className="font-mono font-bold">{currencySymbol} {Number(confirmTarget.requestedAmount).toFixed(2)}</span></p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Actual Physical Cash Received ({currencySymbol})
              </label>
              <input
                type="number"
                min={0.01}
                max={100000}
                step="0.01"
                required
                value={actualAmount}
                onChange={(e) => setActualAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              />
              {confirmDiscrepancy && (
                <p className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] font-medium text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  Amount differs from requested ({currencySymbol} {Number(confirmTarget.requestedAmount).toFixed(2)}). This will be flagged for review and requires an explanatory note below.
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Internal Receipt / Cash Book Reference (Optional)
              </label>
              <input
                type="text"
                maxLength={80}
                value={collectionRef}
                onChange={(e) => setCollectionRef(e.target.value)}
                placeholder="e.g. RCPT-0042"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Confirmation Note {confirmDiscrepancy ? '(Required — explain discrepancy)' : '(Optional)'}
              </label>
              <textarea
                rows={3}
                maxLength={400}
                required={confirmDiscrepancy}
                value={collectionNote}
                onChange={(e) => setCollectionNote(e.target.value)}
                placeholder={confirmDiscrepancy ? 'Explain why the actual cash received differs from the requested amount...' : 'Any helpful note for the Regional Manager / Head Admin...'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <p className="text-[11px] text-slate-500">
              Confirming does <strong>not</strong> credit the wallet yet. It forwards this record to your Regional Manager and Head Admin for final approval.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConfirmTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
                {busy ? 'Confirming...' : 'Approve Cash Collection Confirmation'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Request Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form onSubmit={handleReject} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-bold text-rose-700">{rejectTarget.requestRef}</p>
                <h3 className="font-display text-lg font-extrabold text-slate-900">Reject Deposit Request</h3>
              </div>
              <button type="button" onClick={() => setRejectTarget(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Use this if physical cash was not received or the amount does not match and cannot be accepted.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Rejection Reason (Required)</label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={400}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Customer did not arrive with cash / amount mismatch"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50">
                {busy ? 'Rejecting...' : 'Reject Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
