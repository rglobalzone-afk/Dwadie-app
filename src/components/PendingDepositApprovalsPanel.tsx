import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  RefreshCw,
  RotateCcw,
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
  theme?: 'dark' | 'light';
  regionId?: string | null;
  onActionDone?: () => void;
}

interface DepositsSummary {
  totalRequests: number;
  pendingCollection: number;
  awaitingApproval: number;
  approvedCount: number;
  rejectedCount: number;
  approvedTotal: string;
}

export function PendingDepositApprovalsPanel({ theme = 'light', regionId = null, onActionDone }: Props) {
  const dark = theme === 'dark';
  const [requests, setRequests] = useState<CashDepositRequestRecord[]>([]);
  const [summary, setSummary] = useState<DepositsSummary>({
    totalRequests: 0,
    pendingCollection: 0,
    awaitingApproval: 0,
    approvedCount: 0,
    rejectedCount: 0,
    approvedTotal: '0.00',
  });
  const [currencySymbol, setCurrencySymbol] = useState('GH₵');
  const [statusFilter, setStatusFilter] = useState<
    'CASH_RECEIVED_AWAITING_APPROVAL' | 'PENDING_CASH_COLLECTION' | 'APPROVED' | 'REJECTED' | 'ALL'
  >('CASH_RECEIVED_AWAITING_APPROVAL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [detailTarget, setDetailTarget] = useState<CashDepositRequestRecord | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CashDepositRequestRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [refundTarget, setRefundTarget] = useState<CashDepositRequestRecord | null>(null);
  const [refundNote, setRefundNote] = useState('');

  const loadDeposits = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (regionId) qs.set('regionId', regionId);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      const res = await apiFetch(`/api/regional/deposits?${qs.toString()}`);
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        currencySymbol?: string;
        summary?: DepositsSummary;
        requests?: CashDepositRequestRecord[];
      } | null;
      if (!res.ok || !data) {
        setError(data?.error || 'Could not load deposit approval queue.');
        return;
      }
      setCurrencySymbol(data.currencySymbol || 'GH₵');
      if (data.summary) setSummary(data.summary);
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch {
      setError('Network error while loading deposit approvals.');
    } finally {
      setLoading(false);
    }
  }, [regionId, statusFilter]);

  useEffect(() => {
    void loadDeposits();
  }, [loadDeposits]);

  const handleApprove = async (row: CashDepositRequestRecord) => {
    setMessage('');
    setError('');
    setBusyId(row.id);
    try {
      const res = await apiFetch(`/api/regional/deposits/${row.id}/approve`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        walletTransactionRef?: string;
        newBalance?: string;
      } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not approve cash deposit.');
        return;
      }
      setMessage(
        `${row.requestRef} approved! Credited ${currencySymbol} ${Number(row.actualAmountReceived ?? 0).toFixed(2)} to ${row.accountHolderName}'s wallet (Ref: ${data?.walletTransactionRef || 'OK'}).`,
      );
      if (detailTarget?.id === row.id) setDetailTarget(null);
      await loadDeposits();
      onActionDone?.();
    } catch {
      setError('Network error while approving deposit.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setMessage('');
    setError('');
    if (rejectReason.trim().length < 5) {
      setError('Enter a clear rejection reason (at least 5 characters).');
      return;
    }
    setBusyId(rejectTarget.id);
    try {
      const res = await apiFetch(`/api/regional/deposits/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not reject deposit request.');
        return;
      }
      setMessage(`Deposit ${rejectTarget.requestRef} rejected. No wallet funds were credited.`);
      setRejectTarget(null);
      setRejectReason('');
      if (detailTarget?.id === rejectTarget.id) setDetailTarget(null);
      await loadDeposits();
      onActionDone?.();
    } catch {
      setError('Network error while rejecting deposit.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkRefunded = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    setMessage('');
    setError('');
    if (refundNote.trim().length < 5) {
      setError('Add a cash return receipt or reconciliation note (min 5 characters).');
      return;
    }
    setBusyId(refundTarget.id);
    try {
      const res = await apiFetch(`/api/regional/deposits/${refundTarget.id}/mark-refunded`, {
        method: 'POST',
        body: JSON.stringify({ note: refundNote.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not mark physical cash as returned.');
        return;
      }
      setMessage(`Cash return reconciled for ${refundTarget.requestRef}.`);
      setRefundTarget(null);
      setRefundNote('');
      await loadDeposits();
      onActionDone?.();
    } catch {
      setError('Network error while reconciling cash return.');
    } finally {
      setBusyId(null);
    }
  };

  const cardClass = dark
    ? 'rounded-2xl border border-slate-800 bg-[#111a2e] p-5 text-slate-100'
    : 'rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm text-slate-900';
  const mutedText = dark ? 'text-slate-400' : 'text-slate-500';
  const borderLine = dark ? 'border-slate-800' : 'border-slate-100';
  const modalBox = dark
    ? 'w-full max-w-lg rounded-2xl border border-slate-700 bg-[#111a2e] p-6 text-slate-100 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto'
    : 'w-full max-w-lg rounded-2xl bg-white p-6 text-slate-900 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto';

  return (
    <div className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <h2 className="font-display text-lg font-extrabold">Pending Deposit Approvals</h2>
          <p className={`mt-0.5 text-xs ${mutedText}`}>
            Review confirmed physical cash deposits. Approving atomically credits the exact actual cash amount received to the user’s wallet — duplicate approvals are blocked.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadDeposits()}
          disabled={loading}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
            dark
              ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 mb-5">
        {[
          { label: 'Awaiting Approval', value: summary.awaitingApproval, tone: dark ? 'text-sky-300' : 'text-sky-800' },
          { label: 'Pending Cash Collection', value: summary.pendingCollection, tone: dark ? 'text-amber-300' : 'text-amber-800' },
          { label: 'Approved Count', value: summary.approvedCount, tone: dark ? 'text-emerald-300' : 'text-emerald-800' },
          { label: 'Approved Total', value: `${currencySymbol} ${Number(summary.approvedTotal).toFixed(2)}`, tone: dark ? 'text-emerald-300' : 'text-emerald-800' },
          { label: 'Rejected', value: summary.rejectedCount, tone: dark ? 'text-rose-300' : 'text-rose-700' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className={`rounded-xl border p-3 ${
              dark ? 'border-slate-800 bg-[#0b1120]' : 'border-slate-200/80 bg-slate-50'
            }`}
          >
            <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>{kpi.label}</p>
            <p className={`mt-1 font-mono text-lg font-extrabold tabular-nums ${kpi.tone}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      {message && (
        <div className={`mb-4 rounded-xl border px-4 py-3 text-xs ${
          dark ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-emerald-200 bg-emerald-50 text-emerald-900'
        }`}>
          {message}
        </div>
      )}
      {error && (
        <div className={`mb-4 rounded-xl border px-4 py-3 text-xs ${
          dark ? 'border-rose-500/30 bg-rose-500/10 text-rose-200' : 'border-rose-200 bg-rose-50 text-rose-800'
        }`}>
          {error}
        </div>
      )}

      {/* Filter Tabs */}
      <div className={`mb-4 flex flex-wrap gap-1.5 rounded-xl p-1 text-xs font-semibold ${
        dark ? 'bg-[#0b1120]' : 'bg-slate-100'
      }`}>
        {(
          [
            { id: 'CASH_RECEIVED_AWAITING_APPROVAL', label: `Pending Approvals (${summary.awaitingApproval})` },
            { id: 'PENDING_CASH_COLLECTION', label: `Pending Collection (${summary.pendingCollection})` },
            { id: 'APPROVED', label: `Approved (${summary.approvedCount})` },
            { id: 'REJECTED', label: `Rejected (${summary.rejectedCount})` },
            { id: 'ALL', label: `All (${summary.totalRequests})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`rounded-lg px-3 py-1.5 transition-colors ${
              statusFilter === tab.id
                ? dark
                  ? 'bg-violet-600 text-white'
                  : 'bg-white text-[#07193f] shadow-xs'
                : dark
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading && requests.length === 0 ? (
        <p className={`py-10 text-center text-xs ${mutedText}`}>Loading deposit requests...</p>
      ) : requests.length === 0 ? (
        <p className={`py-10 text-center text-xs ${mutedText}`}>No cash deposit requests in this filter.</p>
      ) : (
        <div className={`divide-y ${dark ? 'divide-slate-800' : 'divide-slate-100'}`}>
          {requests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 py-4 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold">{r.requestRef}</span>
                  <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    r.accountType === 'TRADER'
                      ? dark ? 'bg-violet-500/20 text-violet-200' : 'bg-violet-100 text-violet-900'
                      : dark ? 'bg-blue-500/20 text-blue-200' : 'bg-blue-100 text-blue-900'
                  }`}>
                    {r.accountType}
                  </span>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${getCashDepositStatusBadgeClass(r.status, dark)}`}>
                    {getCashDepositStatusLabel(r.status)}
                  </span>
                  {r.discrepancyFlagged && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                      <AlertTriangle className="h-3 w-3" /> Amount Discrepancy
                    </span>
                  )}
                  {r.refundReconciliationStatus === 'PENDING_RETURN' && (
                    <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-400">
                      Cash Return Pending
                    </span>
                  )}
                </div>

                <p className="font-semibold">
                  {r.accountHolderName}{' '}
                  <span className={`font-mono font-normal ${mutedText}`}>({r.marketId || 'N/A'})</span>
                </p>
                <p className={mutedText}>
                  {r.facilityName} ({getFacilityTypeLabel(r.facilityType)}) · {r.regionName} · {new Date(r.createdAt).toLocaleString()}
                </p>
                {r.confirmedByName && (
                  <p className={mutedText}>
                    Cash confirmed by <strong>{r.confirmedByName}</strong> ({r.confirmedByStaffCode})
                    {r.collectionRef ? ` · Receipt: ${r.collectionRef}` : ''}
                  </p>
                )}
                {r.walletTransactionRef && (
                  <p className="font-mono text-[11px] text-emerald-500">
                    Wallet Credited Ref: {r.walletTransactionRef}
                  </p>
                )}
                {r.rejectionReason && (
                  <p className="text-rose-400 font-medium">Rejection reason: {r.rejectionReason}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className={`text-[10px] uppercase ${mutedText}`}>
                    {r.actualAmountReceived ? 'Actual Received' : 'Requested'}
                  </p>
                  <p className="font-mono text-base font-extrabold tabular-nums">
                    {currencySymbol} {Number(r.actualAmountReceived ?? r.requestedAmount).toFixed(2)}
                  </p>
                  {r.actualAmountReceived && Math.abs(Number(r.actualAmountReceived) - Number(r.requestedAmount)) > 0.009 && (
                    <p className="font-mono text-[10px] text-amber-400 tabular-nums">
                      Req: {currencySymbol} {Number(r.requestedAmount).toFixed(2)}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailTarget(r)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${
                      dark
                        ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" /> View Details
                  </button>

                  {r.status === 'CASH_RECEIVED_AWAITING_APPROVAL' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void handleApprove(r)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busyId === r.id
                          ? 'Crediting...'
                          : r.accountType === 'TRADER'
                            ? 'Approve Trader Deposit'
                            : 'Approve Customer Deposit'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => { setRejectTarget(r); setRejectReason(''); setError(''); }}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject Deposit
                      </button>
                    </>
                  )}

                  {r.status === 'PENDING_CASH_COLLECTION' && (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => { setRejectTarget(r); setRejectReason(''); setError(''); }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${
                        dark
                          ? 'border-rose-500/40 text-rose-300 hover:bg-rose-500/10'
                          : 'border-rose-200 text-rose-700 hover:bg-rose-50'
                      }`}
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  )}

                  {r.status === 'REJECTED' && r.refundReconciliationStatus === 'PENDING_RETURN' && (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => { setRefundTarget(r); setRefundNote(''); setError(''); }}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-amber-700"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Mark Cash Returned
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Detail Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className={modalBox}>
            <div className={`flex items-start justify-between gap-2 border-b pb-3 ${borderLine}`}>
              <div>
                <p className="font-mono text-xs font-bold text-violet-400">{detailTarget.requestRef}</p>
                <h3 className="font-display text-lg font-extrabold">Deposit Request Audit Details</h3>
              </div>
              <button type="button" onClick={() => setDetailTarget(null)} className="rounded-lg p-1 hover:opacity-75">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><p className={mutedText}>Account Holder</p><p className="font-semibold">{detailTarget.accountHolderName}</p></div>
              <div><p className={mutedText}>Account Type</p><p className="font-semibold">{detailTarget.accountType}</p></div>
              <div><p className={mutedText}>Market ID</p><p className="font-mono font-semibold">{detailTarget.marketId || '—'}</p></div>
              <div><p className={mutedText}>Phone</p><p className="font-mono">{detailTarget.accountContactPhone || '—'}</p></div>
              <div><p className={mutedText}>Centre</p><p className="font-semibold">{detailTarget.facilityName} ({detailTarget.facilityCode})</p></div>
              <div><p className={mutedText}>Region</p><p className="font-semibold">{detailTarget.regionName}</p></div>
              <div><p className={mutedText}>Requested Amount</p><p className="font-mono font-bold">{currencySymbol} {Number(detailTarget.requestedAmount).toFixed(2)}</p></div>
              <div><p className={mutedText}>Actual Cash Received</p><p className="font-mono font-bold">{detailTarget.actualAmountReceived ? `${currencySymbol} ${Number(detailTarget.actualAmountReceived).toFixed(2)}` : 'Pending'}</p></div>
            </div>

            {detailTarget.discrepancyFlagged && (
              <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-xs text-amber-300">
                <strong>Discrepancy Flagged:</strong> Actual cash confirmed differs from requested amount. Approval will credit the exact actual cash amount received ({currencySymbol} {Number(detailTarget.actualAmountReceived ?? 0).toFixed(2)}).
              </div>
            )}

            <div className={`rounded-xl border p-3 text-xs space-y-1.5 ${dark ? 'border-slate-800 bg-[#0b1120]' : 'border-slate-200 bg-slate-50'}`}>
              <p><strong>Status:</strong> {getCashDepositStatusLabel(detailTarget.status)}</p>
              <p><strong>User Note:</strong> {detailTarget.customerNote || '—'}</p>
              <p><strong>Confirmed By:</strong> {detailTarget.confirmedByName ? `${detailTarget.confirmedByName} (${detailTarget.confirmedByStaffCode}) · ${detailTarget.confirmedAt ? new Date(detailTarget.confirmedAt).toLocaleString() : ''}` : 'Not confirmed yet'}</p>
              <p><strong>Receipt Ref:</strong> {detailTarget.collectionRef || '—'}</p>
              <p><strong>Centre Note:</strong> {detailTarget.collectionNote || '—'}</p>
              <p><strong>Final Decision By:</strong> {detailTarget.decidedByName ? `${detailTarget.decidedByName} (${detailTarget.decidedByRole} · ${detailTarget.decidedByStaffCode})` : 'Pending'}</p>
              <p><strong>Wallet Transaction Ref:</strong> {detailTarget.walletTransactionRef || 'Not credited'}</p>
              {detailTarget.rejectionReason && <p className="text-rose-400"><strong>Rejection Reason:</strong> {detailTarget.rejectionReason}</p>}
              {detailTarget.refundReconciliationStatus !== 'NONE' && (
                <p><strong>Cash Return Status:</strong> {detailTarget.refundReconciliationStatus} {detailTarget.refundReconciledNote ? `(${detailTarget.refundReconciledNote})` : ''}</p>
              )}
            </div>

            <div className={`flex flex-wrap justify-end gap-2 border-t pt-3 ${borderLine}`}>
              {detailTarget.status === 'CASH_RECEIVED_AWAITING_APPROVAL' && (
                <>
                  <button
                    type="button"
                    disabled={busyId === detailTarget.id}
                    onClick={() => { setRejectTarget(detailTarget); setRejectReason(''); }}
                    className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
                  >
                    Reject Deposit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === detailTarget.id}
                    onClick={() => void handleApprove(detailTarget)}
                    className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    {detailTarget.accountType === 'TRADER' ? 'Approve Trader Deposit' : 'Approve Customer Deposit'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className={`rounded-lg border px-4 py-2 text-xs font-semibold ${dark ? 'border-slate-700' : 'border-slate-200'}`}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleReject} className={modalBox}>
            <h3 className="font-display text-lg font-extrabold">Reject Deposit {rejectTarget.requestRef}</h3>
            {rejectTarget.status === 'CASH_RECEIVED_AWAITING_APPROVAL' && (
              <p className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-xs text-amber-300">
                Physical cash was already confirmed at {rejectTarget.facilityName}. Rejecting will NOT credit the wallet and will mark this request as <strong>Cash Return Pending</strong> for separate reconciliation.
              </p>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold">Rejection Reason (Required)</label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={400}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="State clearly why this deposit request is being rejected..."
                className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                  dark ? 'border-slate-700 bg-[#0b1120] text-white' : 'border-slate-200 bg-white text-slate-900'
                }`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className={`rounded-lg border px-4 py-2 text-xs font-semibold ${dark ? 'border-slate-700' : 'border-slate-200'}`}>Cancel</button>
              <button type="submit" disabled={busyId === rejectTarget.id} className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700">
                {busyId === rejectTarget.id ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Refunded Reconciliation Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleMarkRefunded} className={modalBox}>
            <h3 className="font-display text-lg font-extrabold">Reconcile Physical Cash Return</h3>
            <p className={`text-xs ${mutedText}`}>
              Confirm that {currencySymbol} {Number(refundTarget.actualAmountReceived ?? refundTarget.requestedAmount).toFixed(2)} for <strong>{refundTarget.requestRef}</strong> was physically returned to {refundTarget.accountHolderName}.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold">Return Documentation / Receipt Note</label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={300}
                value={refundNote}
                onChange={(e) => setRefundNote(e.target.value)}
                placeholder="e.g. Returned in person with signed voucher REF-8821"
                className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                  dark ? 'border-slate-700 bg-[#0b1120] text-white' : 'border-slate-200 bg-white text-slate-900'
                }`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRefundTarget(null)} className={`rounded-lg border px-4 py-2 text-xs font-semibold ${dark ? 'border-slate-700' : 'border-slate-200'}`}>Cancel</button>
              <button type="submit" disabled={busyId === refundTarget.id} className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700">
                {busyId === refundTarget.id ? 'Saving...' : 'Mark Cash Returned'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
