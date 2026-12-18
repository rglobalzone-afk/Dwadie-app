import React, { useEffect, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  LogOut,
  MapPin,
  PackageCheck,
  Search,
  Shield,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface OpsCollectionData {
  facilityType: 'COLLECTION_CENTRE';
  facility: { id: string; collectionCode: string; name: string; streetAddress: string; operatingHours: string };
  incomingSubOrders: Array<{
    id: string;
    subOrderRef: string;
    parentOrderRef: string;
    parentPaymentStatus: string;
    customerMarketId: string;
    traderMarketId: string;
    traderBusinessName: string;
    grossAmount: string;
    platformOrderFee: string;
    netTraderEarnings: string;
    status: string;
    earningsStatus: string;
    hasAcceptedInspection: boolean;
    items: Array<{ productName: string; quantity: number; unit: string; declaredWeightKg: string }>;
  }>;
  inspections: Array<{
    id: string;
    actualQty: number;
    declaredQty: number;
    actualWeightKg: string;
    declaredWeightKg: string;
    condition: string;
    discrepancyFlagged: boolean;
    decision: string;
    createdAt: string;
  }>;
  settlements: Array<{
    id: string;
    settlementRef: string;
    traderBusinessName: string;
    amount: string;
    method: string;
    status: string;
    receiptRef: string | null;
    notes: string | null;
    createdAt: string;
  }>;
  subscriptionConfirmations?: Array<{
    id: string;
    paymentRef: string;
    traderMarketId: string;
    traderBusinessName: string;
    amount: string;
    status: string;
    note: string | null;
    createdAt: string;
  }>;
}

interface TraderLookupMatch {
  traderId: string;
  userId: string;
  marketId: string;
  businessName: string;
  verificationStatus: string;
  subscriptionStatus: string;
  subscriptionState?: {
    phase: string;
    monthlyFee: string;
    isRestricted: boolean;
    inGracePeriod: boolean;
    graceDaysRemaining: number;
  };
}

interface OpsDeliveryData {
  facilityType: 'DELIVERY_POINT';
  facility: { id: string; deliveryCode: string; name: string; streetAddress: string; operatingHours: string };
  orders: Array<{
    id: string;
    orderRef: string;
    customerMarketId: string;
    serviceLevel: string;
    deliveryMethod: string;
    status: string;
    paymentStatus: string;
    totalPayableAmount: string;
  }>;
  proofsOfDelivery: Array<{
    id: string;
    recipientName: string;
    pinVerified: boolean;
    signatureText: string | null;
    createdAt: string;
  }>;
  walletCredits: Array<{
    id: string;
    paymentRef: string;
    customerMarketId: string;
    creditedAmount: string;
    receiptRef: string;
    balanceAfter: string;
    staffEmail: string | null;
    notes: string | null;
    createdAt: string;
  }>;
  totalCashCredited: string;
}

interface CustomerLookupMatch {
  customerId: string;
  marketId: string;
  fullName: string;
  isActivated: boolean;
  walletBalance: string;
}

export function OpsDashboardPage() {
  const { user, settings, logout } = useAuth();
  const [data, setData] = useState<OpsCollectionData | OpsDeliveryData | null>(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Collection inspection form state
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [actualQty, setActualQty] = useState(1);
  const [actualWeightKg, setActualWeightKg] = useState('1.0');
  const [condition, setCondition] = useState<'GOOD' | 'MINOR_DAMAGE' | 'DAMAGED' | 'SPOILED'>('GOOD');
  const [decision, setDecision] = useState<'ACCEPTED' | 'REJECTED' | 'REVIEW_REQUIRED'>('ACCEPTED');
  const [inspectNotes, setInspectNotes] = useState('');

  // Collection physical trader settlement form state
  const [settleSubId, setSettleSubId] = useState<string | null>(null);
  const [settleMethod, setSettleMethod] = useState<'OFFICE_CASH' | 'MOMO' | 'BANK'>('OFFICE_CASH');
  const [settleReceipt, setSettleReceipt] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);

  // Collection trader monthly cash subscription confirmation state
  const [traderQuery, setTraderQuery] = useState('');
  const [traderMatches, setTraderMatches] = useState<TraderLookupMatch[]>([]);
  const [selectedTrader, setSelectedTrader] = useState<TraderLookupMatch | null>(null);
  const [subAmount, setSubAmount] = useState('');
  const [subReceiptRef, setSubReceiptRef] = useState('');
  const [subNotes, setSubNotes] = useState('');
  const [subBusy, setSubBusy] = useState(false);

  // Delivery release form state
  const [releaseOrderId, setReleaseOrderId] = useState<string | null>(null);
  const [pickupPin, setPickupPin] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [signatureText, setSignatureText] = useState('');

  // Delivery Point credit-only customer balance funding state
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupMatches, setLookupMatches] = useState<CustomerLookupMatch[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerLookupMatch | null>(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditReceiptRef, setCreditReceiptRef] = useState('');
  const [creditNotes, setCreditNotes] = useState('');
  const [creditBusy, setCreditBusy] = useState(false);

  const load = async () => {
    const res = await apiFetch('/api/ops/overview');
    if (res.ok) {
      setData((await res.json()) as OpsCollectionData | OpsDeliveryData);
    } else {
      const err = (await res.json()) as { error?: string };
      setError(err.error || 'Could not load facility data.');
    }
  };

  useEffect(() => {
    if (user && (user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN')) {
      void load();
    }
  }, [user]);

  if (!user || (user.role !== 'COLLECTION_POINT_ADMIN' && user.role !== 'DELIVERY_POINT_ADMIN')) {
    return (
      <div className="min-h-screen bg-[#f4f2fa] flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-slate-600">Sign in via the shared Collection &amp; Delivery Ops portal.</p>
        <button onClick={() => navigate('/ops/login')} className="mt-4 rounded-lg bg-violet-950 px-5 py-2.5 text-sm font-semibold text-white">
          Go to /ops/login
        </button>
      </div>
    );
  }

  const submitInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubId) return;
    setError('');
    setNotice('');
    const res = await apiFetch('/api/ops/collection/inspect', {
      method: 'POST',
      body: JSON.stringify({
        subOrderId: selectedSubId,
        actualQty: Number(actualQty),
        actualWeightKg: Number(actualWeightKg),
        condition,
        decision,
        notes: inspectNotes,
      }),
    });
    const json = (await res.json()) as { error?: string; discrepancyFlagged?: boolean; status?: string };
    if (!res.ok) {
      setError(json.error || 'Inspection failed.');
      return;
    }
    setNotice(
      `Inspection saved (${json.status}).${json.discrepancyFlagged ? ' Discrepancy flagged for review!' : ' Product confirmed — physical settlement to trader is now unlocked once payment is confirmed.'}`,
    );
    setSelectedSubId(null);
    await load();
  };

  const submitPhysicalSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleSubId) return;
    setError('');
    setNotice('');
    setSettleBusy(true);
    try {
      const res = await apiFetch('/api/ops/collection/settle-trader', {
        method: 'POST',
        body: JSON.stringify({
          subOrderId: settleSubId,
          method: settleMethod,
          receiptRef: settleReceipt.trim(),
          notes: settleNotes.trim(),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        settlement?: { settlementRef: string; amount: string; method: string };
      };
      if (!res.ok) {
        setError(json.error || 'Could not record physical settlement.');
        return;
      }
      setNotice(
        `Physical payment settled (${json.settlement?.settlementRef}) — ${sym} ${json.settlement?.amount} via ${json.settlement?.method}. Visible on Head Admin dashboard.`,
      );
      setSettleSubId(null);
      setSettleReceipt('');
      setSettleNotes('');
      await load();
    } finally {
      setSettleBusy(false);
    }
  };

  const handleLookupTrader = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (traderQuery.trim().length < 2) {
      setError('Enter at least 2 characters of the trader Market ID or business name.');
      return;
    }
    const res = await apiFetch(`/api/ops/collection/lookup-trader?q=${encodeURIComponent(traderQuery.trim())}`);
    const json = (await res.json()) as { error?: string; matches?: TraderLookupMatch[] };
    if (!res.ok) {
      setError(json.error || 'Trader lookup failed.');
      return;
    }
    const list = json.matches || [];
    setTraderMatches(list);
    if (list.length === 1) {
      setSelectedTrader(list[0]);
      setSubAmount(list[0].subscriptionState?.monthlyFee || settings?.traderSubscriptionFee || '50.00');
    }
    if (list.length === 0) {
      setError('No trader matched that Market ID or business name.');
    }
  };

  const submitTraderSubscriptionCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrader) {
      setError('Search and select a trader first.');
      return;
    }
    const amt = Number(subAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid cash amount received.');
      return;
    }
    setError('');
    setNotice('');
    setSubBusy(true);
    try {
      const res = await apiFetch('/api/ops/collection/confirm-trader-subscription', {
        method: 'POST',
        body: JSON.stringify({
          traderMarketId: selectedTrader.marketId,
          amount: amt,
          receiptRef: subReceiptRef.trim(),
          notes: subNotes.trim(),
        }),
      });
      const json = (await res.json()) as { error?: string; payment?: { paymentRef: string } };
      if (!res.ok) {
        setError(json.error || 'Could not confirm cash subscription.');
        return;
      }
      setNotice(
        `Cash subscription confirmed (${json.payment?.paymentRef}) for ${selectedTrader.businessName}. Sent to Head Admin for final approval to unlock the trader's account.`,
      );
      setSubReceiptRef('');
      setSubNotes('');
      setSelectedTrader(null);
      setTraderMatches([]);
      setTraderQuery('');
      await load();
    } finally {
      setSubBusy(false);
    }
  };

  const handleLookupCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (lookupQuery.trim().length < 3) {
      setError('Enter at least 3 characters of the customer Market ID, name, or email.');
      return;
    }
    const res = await apiFetch(`/api/ops/delivery/lookup-customer?q=${encodeURIComponent(lookupQuery.trim())}`);
    const json = (await res.json()) as { error?: string; customers?: CustomerLookupMatch[] };
    if (!res.ok) {
      setError(json.error || 'Customer lookup failed.');
      return;
    }
    setLookupMatches(json.customers || []);
    if (json.customers?.length === 1) {
      setSelectedCustomer(json.customers[0]);
    }
    if (!json.customers || json.customers.length === 0) {
      setError('No customer account matched that search.');
    }
  };

  const submitCustomerCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) {
      setError('Search and select a customer first.');
      return;
    }
    const amt = Number(creditAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Credit amount must be a positive number (credit-only access).');
      return;
    }
    setError('');
    setNotice('');
    setCreditBusy(true);
    try {
      const res = await apiFetch('/api/ops/delivery/credit-customer', {
        method: 'POST',
        body: JSON.stringify({
          customerMarketId: selectedCustomer.marketId,
          amount: amt,
          receiptRef: creditReceiptRef.trim(),
          notes: creditNotes.trim(),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        creditedAmount?: string;
        balanceAfter?: string;
        customerMarketId?: string;
        payment?: { paymentRef: string };
      };
      if (!res.ok) {
        setError(json.error || 'Could not credit customer balance.');
        return;
      }
      setNotice(
        `Credited ${sym} ${json.creditedAmount} to ${json.customerMarketId} (Ref: ${json.payment?.paymentRef}). New balance: ${sym} ${json.balanceAfter}. Logged for Head Admin audit.`,
      );
      setCreditAmount('');
      setCreditReceiptRef('');
      setCreditNotes('');
      setSelectedCustomer((prev) =>
        prev && json.balanceAfter ? { ...prev, walletBalance: json.balanceAfter } : prev,
      );
      await load();
    } finally {
      setCreditBusy(false);
    }
  };

  const confirmArrival = async (parentOrderId: string) => {
    const res = await apiFetch('/api/ops/delivery/confirm-arrival', {
      method: 'POST',
      body: JSON.stringify({ parentOrderId }),
    });
    if (res.ok) {
      setNotice('Parcel arrival confirmed and marked Ready for Customer Pickup.');
      await load();
    }
  };

  const releaseParcel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releaseOrderId) return;
    setError('');
    setNotice('');
    const res = await apiFetch('/api/ops/delivery/release', {
      method: 'POST',
      body: JSON.stringify({
        parentOrderId: releaseOrderId,
        pickupPin,
        recipientName,
        signatureText,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error || 'PIN verification failed.');
      return;
    }
    setNotice('Pickup PIN verified! Proof of delivery recorded and order completed.');
    setReleaseOrderId(null);
    setPickupPin('');
    setRecipientName('');
    setSignatureText('');
    await load();
  };

  const sym = settings?.currencySymbol || 'GH₵';

  return (
    <div className="min-h-screen bg-[#f4f2fa] text-slate-900">
      <header className="border-b border-violet-100 bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-950 text-white">
              {user.role === 'COLLECTION_POINT_ADMIN' ? <Warehouse className="h-5 w-5" /> : <MapPin className="h-5 w-5" />}
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                {data?.facility?.name || 'Facility Operations'}
              </h1>
              <p className="font-mono text-xs text-slate-500">
                {user.role === 'COLLECTION_POINT_ADMIN'
                  ? (data as OpsCollectionData)?.facility?.collectionCode
                  : (data as OpsDeliveryData)?.facility?.deliveryCode}{' '}
                · Staff: {user.adminAccount?.staffCode}
              </p>
            </div>
          </div>
          <button
            onClick={async () => { await logout(); navigate('/ops/login', true); }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <Shield className="h-4 w-4 text-violet-700" />
            {user.role === 'DELIVERY_POINT_ADMIN'
              ? 'Strictly scoped to your Delivery Point · Customer Balance Credit-Only access.'
              : 'Strictly scoped to your Collection Centre · Inspect goods & settle physical trader payments after final confirmation.'}
          </p>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Market ID or Order Ref..."
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs w-64"
          />
        </div>

        {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">{notice}</div>}

        {/* Collection Point Admin Workspace */}
        {data?.facilityType === 'COLLECTION_CENTRE' && (
          <div className="space-y-8">
            <section className="space-y-4">
              <h2 className="font-display text-xl font-bold text-slate-900">
                Incoming Market Deliveries, Confirmation &amp; Physical Settlement
              </h2>
              {data.incomingSubOrders
                .filter(
                  (s) =>
                    !search ||
                    s.subOrderRef.toLowerCase().includes(search.toLowerCase()) ||
                    s.customerMarketId.toLowerCase().includes(search.toLowerCase()) ||
                    s.traderMarketId.toLowerCase().includes(search.toLowerCase()),
                )
                .map((s) => {
                  const canSettle =
                    s.earningsStatus === 'VERIFIED_EARNINGS' &&
                    s.hasAcceptedInspection &&
                    s.parentPaymentStatus === 'CONFIRMED';
                  return (
                    <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="font-mono text-xs text-slate-500">
                            {s.subOrderRef} · {s.traderBusinessName} ({s.traderMarketId}) → {s.customerMarketId}
                          </p>
                          <h3 className="mt-1 text-base font-bold text-slate-900">
                            {s.status.replace(/_/g, ' ')}
                            <span className="ml-2 text-xs font-medium text-violet-700">
                              · Earnings: {s.earningsStatus.replace(/_/g, ' ')}
                            </span>
                          </h3>
                          <p className="text-xs text-slate-600 mt-1">
                            {s.items.map((it) => `${it.quantity}× ${it.productName} (${it.declaredWeightKg} kg)`).join(' · ')}
                          </p>
                          <p className="mt-1.5 font-mono text-xs text-slate-700 tabular-nums">
                            Gross {sym} {Number(s.grossAmount).toFixed(2)} · Encounter Fee {sym} {Number(s.platformOrderFee).toFixed(2)} ·{' '}
                            <strong className="text-emerald-700">Net Trader Payout: {sym} {Number(s.netTraderEarnings).toFixed(2)}</strong>
                            {' '}· Customer Payment: {s.parentPaymentStatus}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() => {
                              setSelectedSubId(selectedSubId === s.id ? null : s.id);
                              setSettleSubId(null);
                              setActualQty(s.items.reduce((a, b) => a + b.quantity, 0));
                              setActualWeightKg(String(s.items.reduce((a, b) => a + Number(b.declaredWeightKg), 0)));
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Inspect &amp; Confirm Goods
                          </button>

                          {s.earningsStatus === 'PAID' ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Trader Settled
                            </span>
                          ) : (
                            <button
                              disabled={!canSettle}
                              onClick={() => {
                                setSettleSubId(settleSubId === s.id ? null : s.id);
                                setSelectedSubId(null);
                              }}
                              title={
                                canSettle
                                  ? 'Record physical payment to trader'
                                  : 'Requires confirmed customer payment and ACCEPTED final product inspection'
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              Settle Trader
                            </button>
                          )}
                        </div>
                      </div>

                      {selectedSubId === s.id && (
                        <form onSubmit={submitInspection} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                          <div>
                            <label className="mb-1 block text-xs text-slate-600">Actual Qty</label>
                            <input type="number" min={0} value={actualQty} onChange={(e) => setActualQty(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-slate-600">Measured Weight (kg)</label>
                            <input type="number" step="0.1" value={actualWeightKg} onChange={(e) => setActualWeightKg(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-slate-600">Condition</label>
                            <select value={condition} onChange={(e) => setCondition(e.target.value as 'GOOD' | 'MINOR_DAMAGE' | 'DAMAGED' | 'SPOILED')} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs">
                              <option value="GOOD">Good Condition</option>
                              <option value="MINOR_DAMAGE">Minor Damage</option>
                              <option value="DAMAGED">Damaged</option>
                              <option value="SPOILED">Spoiled</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-slate-600">Final Decision</label>
                            <select value={decision} onChange={(e) => setDecision(e.target.value as 'ACCEPTED' | 'REJECTED' | 'REVIEW_REQUIRED')} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs">
                              <option value="ACCEPTED">Confirm &amp; Accept for Settlement</option>
                              <option value="REVIEW_REQUIRED">Flag Discrepancy Review</option>
                              <option value="REJECTED">Reject Delivery</option>
                            </select>
                          </div>
                          <input type="text" value={inspectNotes} onChange={(e) => setInspectNotes(e.target.value)} placeholder="Inspection notes..." className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                          <button type="submit" className="rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800">
                            Save Final Confirmation
                          </button>
                        </form>
                      )}

                      {settleSubId === s.id && (
                        <form onSubmit={submitPhysicalSettlement} className="grid grid-cols-1 gap-3 border-t border-emerald-100 bg-emerald-50/40 rounded-xl p-4 sm:grid-cols-4">
                          <div className="sm:col-span-4 text-xs text-emerald-900">
                            Paying physical settlement of <strong className="font-mono">{sym} {Number(s.netTraderEarnings).toFixed(2)}</strong> to{' '}
                            <strong>{s.traderBusinessName}</strong> ({s.traderMarketId}) after final product confirmation.
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-slate-700">Settlement Method</label>
                            <select value={settleMethod} onChange={(e) => setSettleMethod(e.target.value as 'OFFICE_CASH' | 'MOMO' | 'BANK')} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                              <option value="OFFICE_CASH">Physical Cash at Centre</option>
                              <option value="MOMO">Mobile Money</option>
                              <option value="BANK">Bank Transfer</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-slate-700">Receipt / Voucher Ref</label>
                            <input required value={settleReceipt} onChange={(e) => setSettleReceipt(e.target.value)} placeholder="e.g., CASH-RCPT-104" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono" />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-slate-700">Handover Notes</label>
                            <input value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} placeholder="Paid to trader in person" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
                          </div>
                          <div className="flex items-end">
                            <button type="submit" disabled={settleBusy} className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                              {settleBusy ? 'Recording...' : 'Confirm Physical Payout'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              {data.incomingSubOrders.length === 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  No incoming trader deliveries assigned to this collection centre yet.
                </div>
              )}
            </section>

            {/* Recorded Physical Settlements */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <h3 className="font-display text-lg font-bold text-slate-900 mb-3">
                Physical Trader Settlements Paid ({data.settlements.length})
              </h3>
              {data.settlements.length === 0 ? (
                <p className="text-xs text-slate-500">No physical trader settlements recorded yet at this centre.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Settlement Ref</th>
                        <th className="py-2 pr-4">Trader</th>
                        <th className="py-2 pr-4">Method</th>
                        <th className="py-2 pr-4">Receipt</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.settlements.map((st) => (
                        <tr key={st.id}>
                          <td className="py-2.5 pr-4 font-mono text-slate-900">{st.settlementRef}</td>
                          <td className="py-2.5 pr-4">{st.traderBusinessName}</td>
                          <td className="py-2.5 pr-4">{st.method}</td>
                          <td className="py-2.5 pr-4 font-mono text-slate-600">{st.receiptRef || '—'}</td>
                          <td className="py-2.5 pr-4 text-right font-mono font-bold text-emerald-700 tabular-nums">{sym} {Number(st.amount).toFixed(2)}</td>
                          <td className="py-2.5 text-slate-500">{new Date(st.createdAt).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Confirm Trader Monthly Cash Subscription (Sent to Head Admin for Final Unlock) */}
            <section className="rounded-2xl border border-violet-200/90 bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-800">
                    <CreditCard className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Confirm Trader Monthly Subscription (Cash)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Receive physical cash for a trader&apos;s monthly subscription ({sym} {Number(settings?.traderSubscriptionFee || '50').toFixed(2)}/mo). Once you confirm receipt here, the Head Admin approves it to automatically lift any account block.
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleLookupTrader} className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={traderQuery}
                    onChange={(e) => setTraderQuery(e.target.value)}
                    placeholder="Lookup trader by Market ID (TR-...) or shop name"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:border-violet-700 focus:bg-white focus:outline-none"
                  />
                </div>
                <button type="submit" className="rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800">
                  Find Trader
                </button>
              </form>

              {traderMatches.length > 0 && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {traderMatches.map((t) => {
                    const selected = selectedTrader?.traderId === t.traderId;
                    return (
                      <button
                        key={t.traderId}
                        type="button"
                        onClick={() => {
                          setSelectedTrader(t);
                          setSubAmount(t.subscriptionState?.monthlyFee || settings?.traderSubscriptionFee || '50.00');
                        }}
                        className={`rounded-xl border p-3 text-left text-xs transition-colors ${
                          selected
                            ? 'border-violet-700 bg-violet-50/70'
                            : 'border-slate-200 bg-white hover:border-violet-300'
                        }`}
                      >
                        <p className="font-mono font-bold text-slate-900">{t.marketId}</p>
                        <p className="mt-0.5 font-medium text-slate-700">{t.businessName}</p>
                        <p className="mt-1 text-[11px] text-violet-700">
                          Plan: {(t.subscriptionState?.phase || t.subscriptionStatus).replace(/_/g, ' ')}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              <form onSubmit={submitTraderSubscriptionCash} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Trader Market ID</label>
                  <input
                    required
                    readOnly
                    value={selectedTrader?.marketId || ''}
                    placeholder="Select trader above"
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Cash Amount ({sym})</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="1"
                    value={subAmount}
                    onChange={(e) => setSubAmount(e.target.value)}
                    placeholder={settings?.traderSubscriptionFee || '50.00'}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-violet-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Cash Receipt Ref</label>
                  <input
                    required
                    value={subReceiptRef}
                    onChange={(e) => setSubReceiptRef(e.target.value)}
                    placeholder="e.g., SUB-CASH-101"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-violet-700 focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={subBusy || !selectedTrader}
                    className="w-full rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800 disabled:opacity-45"
                  >
                    {subBusy ? 'Submitting...' : 'Confirm Cash Receipt'}
                  </button>
                </div>
                <input
                  value={subNotes}
                  onChange={(e) => setSubNotes(e.target.value)}
                  placeholder="Optional notes for Head Admin approval..."
                  className="sm:col-span-4 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </form>

              {(data.subscriptionConfirmations?.length ?? 0) > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-semibold text-slate-700 mb-2">
                    Recent Cash Subscription Confirmations ({data.subscriptionConfirmations?.length ?? 0})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Payment Ref</th>
                          <th className="py-2 pr-4">Trader</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4 text-right">Amount</th>
                          <th className="py-2">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(data.subscriptionConfirmations ?? []).map((sc) => (
                          <tr key={sc.id}>
                            <td className="py-2 pr-4 font-mono text-slate-900">{sc.paymentRef}</td>
                            <td className="py-2 pr-4">
                              {sc.traderBusinessName} <span className="font-mono text-slate-500">({sc.traderMarketId})</span>
                            </td>
                            <td className="py-2 pr-4">
                              <span
                                className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                  sc.status === 'CONFIRMED'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : sc.status === 'REJECTED'
                                      ? 'bg-red-50 text-red-700'
                                      : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {sc.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="py-2 pr-4 text-right font-mono font-bold tabular-nums">{sym} {Number(sc.amount).toFixed(2)}</td>
                            <td className="py-2 text-slate-500">{new Date(sc.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* Delivery Point Admin Workspace */}
        {data?.facilityType === 'DELIVERY_POINT' && (
          <div className="space-y-8">
            {/* Credit-Only Customer Balance Funding Card */}
            <section className="rounded-2xl border border-emerald-200/90 bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Credit Customer Funding Balance (Credit-Only)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      When a customer funds their account with cash at this Delivery Point, verify their Market ID and credit their balance. Delivery Admins cannot debit or withdraw funds.
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-50 px-4 py-2 text-right">
                  <p className="text-[11px] font-medium text-emerald-800">Total Cash Credited Here</p>
                  <p className="font-mono text-lg font-bold text-emerald-900 tabular-nums">
                    {sym} {Number(data.totalCashCredited || '0').toFixed(2)}
                  </p>
                </div>
              </div>

              {/* Step 1: Lookup Customer */}
              <form onSubmit={handleLookupCustomer} className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={lookupQuery}
                    onChange={(e) => setLookupQuery(e.target.value)}
                    placeholder="Lookup customer by Market ID (CN-...), name, or email"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:border-violet-700 focus:bg-white focus:outline-none"
                  />
                </div>
                <button type="submit" className="rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800">
                  Find Customer
                </button>
              </form>

              {lookupMatches.length > 0 && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {lookupMatches.map((c) => {
                    const selected = selectedCustomer?.customerId === c.customerId;
                    return (
                      <button
                        key={c.customerId}
                        type="button"
                        onClick={() => setSelectedCustomer(c)}
                        className={`rounded-xl border p-3 text-left text-xs transition-colors ${
                          selected
                            ? 'border-emerald-600 bg-emerald-50/70'
                            : 'border-slate-200 bg-white hover:border-violet-300'
                        }`}
                      >
                        <p className="font-mono font-bold text-slate-900">{c.marketId}</p>
                        <p className="mt-0.5 text-slate-600">{c.fullName}</p>
                        <p className="mt-1 font-mono text-[11px] text-emerald-700 tabular-nums">
                          Balance: {sym} {Number(c.walletBalance).toFixed(2)} · {c.isActivated ? 'Activated' : 'Unactivated'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Step 2: Credit Form */}
              <form onSubmit={submitCustomerCredit} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Customer Market ID</label>
                  <input
                    required
                    readOnly
                    value={selectedCustomer?.marketId || ''}
                    placeholder="Select customer above"
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Credit Amount ({sym})</label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={50000}
                    step="0.01"
                    value={creditAmount}
                    onChange={(e) => setCreditAmount(e.target.value)}
                    placeholder="e.g., 50.00"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Cash Receipt Ref</label>
                  <input
                    required
                    value={creditReceiptRef}
                    onChange={(e) => setCreditReceiptRef(e.target.value)}
                    placeholder="e.g., DP-RCPT-001"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={creditBusy || !selectedCustomer}
                    className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
                  >
                    {creditBusy ? 'Crediting...' : 'Credit Customer Account'}
                  </button>
                </div>
                <input
                  value={creditNotes}
                  onChange={(e) => setCreditNotes(e.target.value)}
                  placeholder="Optional deposit notes (visible to Head Admin)"
                  className="sm:col-span-4 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </form>

              {/* Recent Credits at this Delivery Point */}
              {data.walletCredits && data.walletCredits.length > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-semibold text-slate-700 mb-2">
                    Recent Cash Credits at {data.facility.deliveryCode}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Ref</th>
                          <th className="py-2 pr-4">Customer ID</th>
                          <th className="py-2 pr-4">Receipt</th>
                          <th className="py-2 pr-4 text-right">Credited</th>
                          <th className="py-2 pr-4 text-right">Balance After</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.walletCredits.map((wc) => (
                          <tr key={wc.id}>
                            <td className="py-2 pr-4 font-mono text-slate-800">{wc.paymentRef}</td>
                            <td className="py-2 pr-4 font-mono">{wc.customerMarketId}</td>
                            <td className="py-2 pr-4 font-mono text-slate-600">{wc.receiptRef}</td>
                            <td className="py-2 pr-4 text-right font-mono font-bold text-emerald-700 tabular-nums">+{sym} {Number(wc.creditedAmount).toFixed(2)}</td>
                            <td className="py-2 pr-4 text-right font-mono tabular-nums">{sym} {Number(wc.balanceAfter).toFixed(2)}</td>
                            <td className="py-2 text-slate-500">{new Date(wc.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* Expected Parcels & Pickup PIN Release */}
            <section className="space-y-4">
              <h2 className="font-display text-xl font-bold text-slate-900">Expected Parcels &amp; Pickup PIN Release</h2>
              {data.orders
                .filter(
                  (o) =>
                    !search ||
                    o.orderRef.toLowerCase().includes(search.toLowerCase()) ||
                    o.customerMarketId.toLowerCase().includes(search.toLowerCase()),
                )
                .map((o) => (
                  <div key={o.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="font-mono text-xs text-slate-500">{o.orderRef} · Customer {o.customerMarketId} · {o.serviceLevel}</p>
                        <h3 className="mt-1 text-base font-bold text-slate-900">{o.status.replace(/_/g, ' ')}</h3>
                        <p className="text-xs text-slate-600 tabular-nums">Order Total: {sym} {o.totalPayableAmount}</p>
                      </div>
                      <div className="flex gap-2">
                        {o.status !== 'READY_FOR_CUSTOMER_PICKUP' && o.status !== 'DELIVERY_COMPLETED' && (
                          <button
                            onClick={() => void confirmArrival(o.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            Confirm Arrival
                          </button>
                        )}
                        {o.status !== 'DELIVERY_COMPLETED' && (
                          <button
                            onClick={() => setReleaseOrderId(releaseOrderId === o.id ? null : o.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verify PIN &amp; Release
                          </button>
                        )}
                      </div>
                    </div>

                    {releaseOrderId === o.id && (
                      <form onSubmit={releaseParcel} className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                        <input required maxLength={4} value={pickupPin} onChange={(e) => setPickupPin(e.target.value)} placeholder="4-digit Pickup PIN" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono" />
                        <input required value={recipientName} onChange={(e) => setRecipientName(e.target.value)} placeholder="Collector Full Name" className="rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                        <input required value={signatureText} onChange={(e) => setSignatureText(e.target.value)} placeholder="Authorised Signature / Initials" className="rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                        <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                          Confirm Handover
                        </button>
                      </form>
                    )}
                  </div>
                ))}
              {data.orders.length === 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  No parcels assigned to this delivery point yet.
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
