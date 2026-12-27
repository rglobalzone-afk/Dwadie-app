import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Store,
  UserCheck,
  CheckCircle2,
  Clock,
  Phone,
  Mail,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { ActivatedTag, VerifiedTag } from './VerificationTag.tsx';

interface AdminCustomerItem {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  declaredWeightKg: string;
  verifiedWeightKg: string | null;
}

interface AdminCustomerTraderBlock {
  subOrderId: string;
  subOrderRef: string;
  status: string;
  earningsStatus: string;
  collectionStatus: string;
  grossAmount: string;
  platformOrderFee: string;
  netTraderEarnings: string;
  collectionCentre: {
    code: string | null;
    name: string | null;
    address: string | null;
  } | null;
  trader: {
    id: string;
    marketId: string;
    pickupTag: string | null;
    businessName: string;
    ownerName: string | null;
    phone: string | null;
    whatsappNumber: string | null;
    email: string | null;
    marketLocation: string;
    marketCorner: string;
    businessAddress: string;
    verificationStatus?: string;
  };
  items: AdminCustomerItem[];
}

interface AdminCustomerPurchase {
  id: string;
  orderRef: string;
  createdAt: string;
  status: string;
  paymentStatus: string;
  deliveryMethod: string;
  serviceLevel: string;
  subtotalAmount: string;
  deliveryFeeAmount: string;
  khayaAssistanceFee: string;
  productsHandlingFee: string;
  serviceFeeTotal: string;
  activationFeeAmount: string;
  totalPayableAmount: string;
  specialDeliveryRequired: boolean;
  specialDeliveryNote: string | null;
  deliveryLocation: {
    countryName: string;
    regionName: string;
    cityName: string;
    areaName: string;
    streetAddress: string;
    deliveryPointCode: string | null;
    deliveryPointName: string | null;
    deliveryPointAddress: string | null;
    deliveredAt: string | null;
  };
  proofOfDelivery: {
    recipientName: string;
    pinVerified: boolean;
    signatureText: string | null;
    cashCollectedAmount: string | null;
    notes: string | null;
    releasedAt: string;
  } | null;
  traders: AdminCustomerTraderBlock[];
}

interface AdminCustomerRecord {
  id: string;
  userId: string;
  marketId: string;
  fullName: string;
  email: string;
  phone: string | null;
  whatsappNumber: string | null;
  whatsappVerified: boolean;
  status: string;
  isActivated: boolean;
  activationPaidAt: string | null;
  referralCode: string;
  createdAt: string;
  location: {
    regionName: string;
    cityName: string;
    areaName: string;
    streetAddress: string;
    locationCovered: boolean;
  };
  purchaseCount: number;
  confirmedPurchaseCount: number;
  completedPurchaseCount: number;
  totalSpentConfirmed: string;
  totalSpentAll: string;
  lastPurchaseAt: string | null;
  purchases: AdminCustomerPurchase[];
}

interface AdminCustomersSummary {
  totalCustomers: number;
  activatedCustomers: number;
  customersWithPurchases: number;
  totalPurchases: number;
  totalSalesValue: string;
}

function formatDate(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeClass(status: string): string {
  if (status === 'DELIVERY_COMPLETED' || status === 'CONFIRMED' || status === 'PAID') {
    return 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300';
  }
  if (status === 'FAILED' || status === 'CANCELLED' || status === 'REFUNDED') {
    return 'border-red-500/40 bg-red-950/60 text-red-300';
  }
  if (status === 'AWAITING_PAYMENT' || status === 'UNPAID' || status === 'PENDING') {
    return 'border-amber-500/40 bg-amber-950/60 text-amber-200';
  }
  return 'border-blue-500/40 bg-blue-950/60 text-blue-200';
}

export function AdminCustomersPanel({ currencySymbol }: { currencySymbol: string }) {
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<AdminCustomerRecord[]>([]);
  const [summary, setSummary] = useState<AdminCustomersSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [onlyWithPurchases, setOnlyWithPurchases] = useState(false);

  const loadCustomers = useCallback(async (search = '') => {
    setLoading(true);
    setError('');
    try {
      const r = await apiFetch(`/api/admin/customers?q=${encodeURIComponent(search.trim())}`);
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setError(j.error || `Could not load customers (HTTP ${r.status}).`);
        return;
      }
      const data = (await r.json()) as {
        customers: AdminCustomerRecord[];
        summary: AdminCustomersSummary;
      };
      setCustomers(data.customers || []);
      setSummary(data.summary || null);
    } catch {
      setError('Network error while loading customer records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers('');
  }, [loadCustomers]);

  const visibleCustomers = onlyWithPurchases
    ? customers.filter((c) => c.purchaseCount > 0)
    : customers;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void loadCustomers(query);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-emerald-400" />
            Recorded Customers &amp; Purchase History
          </h2>
          <p className="text-xs text-slate-400">
            View every registered customer, total purchases made, items bought, agreed prices, trader details, and delivery locations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadCustomers(query)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Summary KPI Row */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
            <p className="text-[11px] text-slate-400">Total Recorded Customers</p>
            <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{summary.totalCustomers}</p>
          </div>
          <div className="rounded-xl border border-emerald-500/30 bg-[#111827] p-4">
            <p className="text-[11px] text-emerald-300">Activated Accounts</p>
            <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{summary.activatedCustomers}</p>
          </div>
          <div className="rounded-xl border border-blue-500/30 bg-[#111827] p-4">
            <p className="text-[11px] text-blue-300">Customers With Purchases</p>
            <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{summary.customersWithPurchases}</p>
          </div>
          <div className="rounded-xl border border-amber-500/30 bg-[#111827] p-4">
            <p className="text-[11px] text-amber-300">Total Purchases Recorded</p>
            <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
              {summary.totalPurchases}
              <span className="ml-2 text-xs font-normal text-slate-400">
                ({currencySymbol} {Number(summary.totalSalesValue || 0).toFixed(2)} confirmed)
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Search & Filter */}
      <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer name, CN-ID, phone, order ref, trader, item, or delivery location..."
            className="w-full rounded-xl border border-slate-700 bg-[#111827] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-slate-800 border border-slate-700 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
        >
          Search
        </button>
        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={onlyWithPurchases}
            onChange={(e) => setOnlyWithPurchases(e.target.checked)}
            className="rounded border-slate-600"
          />
          Only buyers (1+ purchase)
        </label>
      </form>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200">{error}</div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center text-xs text-slate-400">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-violet-400" />
          Loading recorded customers and purchase history...
        </div>
      ) : visibleCustomers.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center text-xs text-slate-400">
          No customer records match your current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleCustomers.map((c) => {
            const isOpen = expandedId === c.id;
            const currentLocation = [
              c.location.streetAddress,
              c.location.areaName,
              c.location.cityName,
              c.location.regionName,
            ]
              .filter(Boolean)
              .join(', ');

            return (
              <div key={c.id} className="rounded-2xl border border-slate-800 bg-[#111827] overflow-hidden">
                {/* Summary Header Row */}
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : c.id)}
                  className="w-full p-5 text-left hover:bg-slate-800/40 transition-colors flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 w-full sm:min-w-[220px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-violet-300">{c.marketId}</span>
                      {c.isActivated ? (
                        <ActivatedTag variant="dark" compact />
                      ) : (
                        <span className="rounded-full border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                          Unactivated
                        </span>
                      )}
                      {c.whatsappVerified && (
                        <span className="rounded-full border border-teal-500/40 bg-teal-950/60 px-2 py-0.5 text-[10px] font-semibold text-teal-300">
                          WhatsApp Verified
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-base font-bold text-white">{c.fullName}</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {[c.email, c.phone || c.whatsappNumber].filter(Boolean).join(' · ') || 'No contact info'}
                    </p>
                    {currentLocation && (
                      <p className="mt-0.5 text-[11px] text-slate-400 flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-500 shrink-0" />
                        {currentLocation}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-5">
                    <div className="text-right">
                      <p className="text-[11px] text-slate-400">Purchases Made</p>
                      <p className="font-mono text-lg font-bold text-white tabular-nums">
                        {c.purchaseCount}
                        <span className="ml-1.5 text-[11px] font-normal text-emerald-300">
                          ({c.completedPurchaseCount} delivered)
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-400">Confirmed Spend</p>
                      <p className="font-mono text-base font-bold text-emerald-300 tabular-nums">
                        {currencySymbol} {Number(c.totalSpentConfirmed || 0).toFixed(2)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-800 p-2 text-slate-300">
                      {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </div>
                  </div>
                </button>

                {/* Expanded Customer Details + Full Purchase List */}
                {isOpen && (
                  <div className="border-t border-slate-800 bg-[#0d1527]/70 p-5 space-y-5">
                    {/* Customer Meta Strip */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                      <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                        <p className="text-[10px] uppercase text-slate-500">Customer Contact</p>
                        <p className="mt-1 text-slate-200 flex items-center gap-1.5 break-all">
                          <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {c.email || '—'}
                        </p>
                        <p className="mt-1 text-slate-200 flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {c.phone || c.whatsappNumber || '—'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                        <p className="text-[10px] uppercase text-slate-500">Saved Location</p>
                        <p className="mt-1 text-slate-200">{currentLocation || 'Not set yet'}</p>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                        <p className="text-[10px] uppercase text-slate-500">Referral Code &amp; Joined</p>
                        <p className="mt-1 font-mono text-violet-300">{c.referralCode}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{formatDate(c.createdAt)}</p>
                      </div>
                      <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                        <p className="text-[10px] uppercase text-slate-500">Order Totals</p>
                        <p className="mt-1 text-slate-200">
                          Confirmed: <strong className="font-mono text-emerald-300">{currencySymbol} {Number(c.totalSpentConfirmed || 0).toFixed(2)}</strong>
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          All orders: {currencySymbol} {Number(c.totalSpentAll || 0).toFixed(2)}
                        </p>
                      </div>
                    </div>

                    {/* Purchasing List */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <Package className="h-4 w-4 text-violet-400" />
                        Purchasing List ({c.purchases.length})
                      </h4>

                      {c.purchases.length === 0 ? (
                        <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 text-center text-xs text-slate-400">
                          This customer has not placed any orders yet.
                        </div>
                      ) : (
                        c.purchases.map((p) => {
                          const deliveredAddress = [
                            p.deliveryLocation.streetAddress,
                            p.deliveryLocation.areaName,
                            p.deliveryLocation.cityName,
                            p.deliveryLocation.regionName,
                            p.deliveryLocation.countryName,
                          ]
                            .filter(Boolean)
                            .join(', ');

                          return (
                            <div key={p.id} className="rounded-xl border border-slate-700/80 bg-[#111827] p-4 space-y-4">
                              {/* Order Header */}
                              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-sm font-bold text-white">{p.orderRef}</span>
                                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(p.status)}`}>
                                      {p.status.replace(/_/g, ' ')}
                                    </span>
                                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(p.paymentStatus)}`}>
                                      Payment: {p.paymentStatus.replace(/_/g, ' ')}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-[11px] text-slate-400 flex items-center gap-1">
                                    <Clock className="h-3 w-3" /> Placed {formatDate(p.createdAt)}
                                  </p>
                                </div>
                                <div className="text-right text-xs">
                                  <p className="text-slate-400">Agreed Total Payable</p>
                                  <p className="font-mono text-lg font-bold text-emerald-300 tabular-nums">
                                    {currencySymbol} {Number(p.totalPayableAmount || 0).toFixed(2)}
                                  </p>
                                  <p className="text-[10px] text-slate-400">
                                    Items {currencySymbol} {Number(p.subtotalAmount || 0).toFixed(2)}
                                    {' · '}Delivery {currencySymbol} {Number(p.deliveryFeeAmount || 0).toFixed(2)}
                                    {Number(p.serviceFeeTotal || 0) > 0
                                      ? ` · Service ${currencySymbol} ${Number(p.serviceFeeTotal).toFixed(2)}`
                                      : ''}
                                  </p>
                                </div>
                              </div>

                              {/* Delivery Details & Location Delivered */}
                              <div className="rounded-xl border border-teal-500/30 bg-teal-950/20 p-3.5 text-xs space-y-1.5">
                                <p className="font-semibold text-teal-300 flex items-center gap-1.5">
                                  <MapPin className="h-3.5 w-3.5" />
                                  Delivery Details &amp; Location Delivered
                                </p>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div>
                                    <p className="text-slate-300">
                                      <span className="text-slate-400">Method:</span>{' '}
                                      <strong>{p.deliveryMethod.replace(/_/g, ' ')}</strong> ({p.serviceLevel})
                                    </p>
                                    <p className="text-slate-300">
                                      <span className="text-slate-400">Location:</span>{' '}
                                      {deliveredAddress || '—'}
                                    </p>
                                    {p.deliveryLocation.deliveryPointName && (
                                      <p className="text-slate-300">
                                        <span className="text-slate-400">Delivery Point:</span>{' '}
                                        {p.deliveryLocation.deliveryPointName}
                                        {p.deliveryLocation.deliveryPointCode ? ` (${p.deliveryLocation.deliveryPointCode})` : ''}
                                        {p.deliveryLocation.deliveryPointAddress ? ` — ${p.deliveryLocation.deliveryPointAddress}` : ''}
                                      </p>
                                    )}
                                    {p.specialDeliveryNote && (
                                      <p className="text-amber-200 mt-1">
                                        <span className="text-amber-400">Special note:</span> {p.specialDeliveryNote}
                                      </p>
                                    )}
                                  </div>
                                  <div className="sm:border-l sm:border-teal-500/20 sm:pl-3">
                                    {p.proofOfDelivery ? (
                                      <>
                                        <p className="text-emerald-300 font-semibold flex items-center gap-1">
                                          <CheckCircle2 className="h-3.5 w-3.5" />
                                          Delivered &amp; Released
                                        </p>
                                        <p className="text-slate-300">
                                          <span className="text-slate-400">Recipient:</span> {p.proofOfDelivery.recipientName}
                                          {p.proofOfDelivery.pinVerified ? ' (PIN Verified)' : ''}
                                        </p>
                                        <p className="text-slate-300">
                                          <span className="text-slate-400">Released At:</span> {formatDate(p.proofOfDelivery.releasedAt)}
                                        </p>
                                        {p.proofOfDelivery.notes && (
                                          <p className="text-slate-400">Note: {p.proofOfDelivery.notes}</p>
                                        )}
                                      </>
                                    ) : p.deliveryLocation.deliveredAt ? (
                                      <p className="text-emerald-300">
                                        Delivered at {formatDate(p.deliveryLocation.deliveredAt)}
                                      </p>
                                    ) : (
                                      <p className="text-slate-400">Not yet released / delivered.</p>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Trader(s) & Items Purchased */}
                              <div className="space-y-3">
                                {p.traders.map((tb) => {
                                  const traderLoc = [tb.trader.marketCorner, tb.trader.marketLocation, tb.trader.businessAddress]
                                    .filter(Boolean)
                                    .join(', ');

                                  return (
                                    <div key={tb.subOrderId} className="rounded-xl border border-slate-800 bg-[#0d1527] p-3.5 space-y-2.5">
                                      <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                                        <div>
                                          <p className="font-bold text-white flex flex-wrap items-center gap-1.5">
                                            <Store className="h-3.5 w-3.5 text-amber-400" />
                                            {tb.trader.businessName}
                                            {tb.trader.verificationStatus === 'APPROVED' && (
                                              <VerifiedTag variant="dark" compact />
                                            )}
                                            <span className="font-mono text-[11px] font-normal text-violet-300">
                                              ({tb.trader.marketId}{tb.trader.pickupTag ? ` · Tag: ${tb.trader.pickupTag}` : ''})
                                            </span>
                                          </p>
                                          <p className="mt-0.5 text-[11px] text-slate-300">
                                            {[
                                              tb.trader.ownerName ? `Owner: ${tb.trader.ownerName}` : null,
                                              tb.trader.phone || tb.trader.whatsappNumber,
                                              tb.trader.email,
                                            ]
                                              .filter(Boolean)
                                              .join(' · ') || 'No trader contact listed'}
                                          </p>
                                          {traderLoc && (
                                            <p className="text-[11px] text-slate-400">Location: {traderLoc}</p>
                                          )}
                                          {tb.collectionCentre?.name && (
                                            <p className="text-[11px] text-slate-400">
                                              Collection Centre: {tb.collectionCentre.name}
                                              {tb.collectionCentre.code ? ` (${tb.collectionCentre.code})` : ''}
                                            </p>
                                          )}
                                        </div>
                                        <div className="text-right">
                                          <span className="font-mono text-[11px] text-slate-400">{tb.subOrderRef}</span>
                                          <p className="font-mono text-xs font-bold text-white">
                                            Agreed Subtotal: {currencySymbol} {Number(tb.grossAmount || 0).toFixed(2)}
                                          </p>
                                          <span className={`inline-block mt-0.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(tb.status)}`}>
                                            {tb.status.replace(/_/g, ' ')}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Items Purchased Table */}
                                      <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs">
                                          <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                                            <tr>
                                              <th className="py-1.5 pr-3">Item Name</th>
                                              <th className="py-1.5 px-2">Qty / Unit</th>
                                              <th className="py-1.5 px-2 text-right">Agreed Unit Price</th>
                                              <th className="py-1.5 px-2 text-right">Line Total</th>
                                              <th className="py-1.5 pl-2 text-right">Weight</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-800/70">
                                            {tb.items.map((it) => (
                                              <tr key={it.id}>
                                                <td className="py-1.5 pr-3 font-medium text-slate-100">{it.productName}</td>
                                                <td className="py-1.5 px-2 text-slate-300">
                                                  {it.quantity} × {it.unit}
                                                </td>
                                                <td className="py-1.5 px-2 text-right font-mono text-slate-200 tabular-nums">
                                                  {currencySymbol} {Number(it.unitPrice || 0).toFixed(2)}
                                                </td>
                                                <td className="py-1.5 px-2 text-right font-mono font-semibold text-emerald-300 tabular-nums">
                                                  {currencySymbol} {Number(it.lineTotal || 0).toFixed(2)}
                                                </td>
                                                <td className="py-1.5 pl-2 text-right font-mono text-[11px] text-slate-400">
                                                  {it.verifiedWeightKg ? `${it.verifiedWeightKg} kg (verified)` : `${it.declaredWeightKg} kg`}
                                                </td>
                                              </tr>
                                            ))}
                                            {tb.items.length === 0 && (
                                              <tr>
                                                <td colSpan={5} className="py-2 text-center text-slate-500">
                                                  No items recorded on this sub-order.
                                                </td>
                                              </tr>
                                            )}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
