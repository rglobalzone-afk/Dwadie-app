import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  Bike,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  KeyRound,
  LogOut,
  MapPin,
  MessageCircle,
  PackageCheck,
  Printer,
  RefreshCw,
  Search,
  Shield,
  Truck,
  Upload,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { DwadieGhanaLogo, DwadieTrustFooter } from '../components/DwadieGhanaBrand.tsx';
import { OpsCashDepositsPanel } from '../components/OpsCashDepositsPanel.tsx';
import { NotificationBoxButton } from '../components/NotificationBoxButton.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { buildWhatsAppUrl, isSafeEvidenceUrl } from '../lib/whatsapp.ts';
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
    traderFullName?: string;
    traderPhone?: string | null;
    traderWhatsappNumber?: string | null;
    traderWhatsappVerified?: boolean;
    traderPickupTag?: string | null;
    traderMarketLocation?: string;
    traderMarketCorner?: string;
    grossAmount: string;
    platformOrderFee: string;
    netTraderEarnings: string;
    status: string;
    earningsStatus: string;
    hasAcceptedInspection: boolean;
    traderHandoverConfirmed?: boolean;
    traderHandoverConfirmedAt?: string | null;
    traderPaymentConfirmed?: boolean;
    traderPaymentConfirmedAt?: string | null;
    traderConfirmationNote?: string | null;
    collectionStatus?: string;
    collectionConfirmedAt?: string | null;
    collectionEvidenceUrl?: string | null;
    collectionNotes?: string | null;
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
    dailyRate?: string;
    dailyStreamingHours?: number;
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
    customerFullName?: string;
    customerPhone?: string | null;
    customerWhatsappNumber?: string | null;
    customerWhatsappVerified?: boolean;
    serviceLevel: string;
    deliveryMethod: string;
    specialDeliveryRequired?: boolean;
    specialDeliveryNote?: string | null;
    deliveryOtpConfirmedAt?: string | null;
    status: string;
    paymentStatus: string;
    totalPayableAmount: string;
    items?: Array<{
      id: string;
      productName: string;
      quantity: number;
      unit: string;
      declaredWeightKg: string;
      verifiedWeightKg?: string | null;
    }>;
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
    status?: string;
    balanceAfter?: string;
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

function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function OpsDashboardPage() {
  const { user, settings, logout } = useAuth();
  const [opsView, setOpsView] = useState<'OPERATIONS' | 'CASH_DEPOSITS'>('OPERATIONS');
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
  const [pickupSheetOpen, setPickupSheetOpen] = useState(false);

  // Collection trader monthly cash subscription confirmation state
  const [traderQuery, setTraderQuery] = useState('');
  const [traderMatches, setTraderMatches] = useState<TraderLookupMatch[]>([]);
  const [selectedTrader, setSelectedTrader] = useState<TraderLookupMatch | null>(null);
  const [subAmount, setSubAmount] = useState('');
  const [subReceiptRef, setSubReceiptRef] = useState('');
  const [subNotes, setSubNotes] = useState('');
  const [subDays, setSubDays] = useState(1);
  const [subBusy, setSubBusy] = useState(false);

  // Delivery release form state
  const [releaseOrderId, setReleaseOrderId] = useState<string | null>(null);
  const [pickupPin, setPickupPin] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [signatureText, setSignatureText] = useState('');

  // Collection Manager confirmation (collected / not collected) with evidence
  const [colConfirmSubId, setColConfirmSubId] = useState<string | null>(null);
  const [colConfirmStatus, setColConfirmStatus] = useState<'COLLECTED' | 'NOT_COLLECTED'>('COLLECTED');
  const [colEvidenceUrl, setColEvidenceUrl] = useState('');
  const [colEvidenceNotes, setColEvidenceNotes] = useState('');
  const [colConfirmBusy, setColConfirmBusy] = useState(false);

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
    if (user?.role === 'REGIONAL_MANAGER') {
      navigate('/regional', true);
      return;
    }
    if (user && (user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN')) {
      void load();
    }
  }, [user]);

  if (!user || (user.role !== 'COLLECTION_POINT_ADMIN' && user.role !== 'DELIVERY_POINT_ADMIN')) {
    return (
      <div className="min-h-screen bg-[#eef3fb] flex flex-col items-center justify-center p-6 text-center">
        <DwadieGhanaLogo dark={false} />
        <p className="mt-5 text-sm text-slate-600">Sign in via the shared Regional, Collection &amp; Delivery Ops portal.</p>
        <button
          onClick={() => navigate('/ops/login')}
          className="mt-4 rounded-xl bg-[#07193f] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#102a63]"
        >
          Go to Ops Sign In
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

  const handleEvidenceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Select a JPG, PNG, or WebP image as evidence.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.78);
        setColEvidenceUrl(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const submitCollectionConfirmation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colConfirmSubId) return;
    setError('');
    setNotice('');
    setColConfirmBusy(true);
    try {
      const res = await apiFetch('/api/ops/collection/confirm-collection', {
        method: 'POST',
        body: JSON.stringify({
          subOrderId: colConfirmSubId,
          status: colConfirmStatus,
          evidenceUrl: colEvidenceUrl.trim() || null,
          notes: colEvidenceNotes.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'Could not save collection confirmation.');
        return;
      }
      setNotice(
        colConfirmStatus === 'COLLECTED'
          ? 'Collection confirmed with evidence! Trader and order timeline updated.'
          : 'Reported as NOT collected with evidence/reason. Trader and customer notified.',
      );
      setColConfirmSubId(null);
      setColEvidenceUrl('');
      setColEvidenceNotes('');
      await load();
    } finally {
      setColConfirmBusy(false);
    }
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
      const unitRate = Number(list[0].subscriptionState?.dailyRate || settings?.traderDailyRate || '5.00');
      setSubAmount((unitRate * subDays).toFixed(2));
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
          days: subDays,
          amount: amt,
          receiptRef: subReceiptRef.trim(),
          notes: subNotes.trim(),
        }),
      });
      const json = (await res.json()) as { error?: string; payment?: { paymentRef: string } };
      if (!res.ok) {
        setError(json.error || 'Could not confirm daily pass cash payment.');
        return;
      }
      setNotice(
        `Daily pass cash confirmed (${json.payment?.paymentRef}) for ${selectedTrader.businessName} (${subDays} day${subDays === 1 ? '' : 's'}). Sent to Head Admin for final approval.`,
      );
      setSubReceiptRef('');
      setSubNotes('');
      setSubDays(1);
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
        `Cash deposit of ${sym} ${json.creditedAmount} logged for ${json.customerMarketId} (Ref: ${json.payment?.paymentRef}) and sent to Head Admin for approval and crediting.`,
      );
      setCreditAmount('');
      setCreditReceiptRef('');
      setCreditNotes('');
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
  const isCollection = user.role === 'COLLECTION_POINT_ADMIN';

  // Derived real metrics for Collection Point
  const colPending =
    data?.facilityType === 'COLLECTION_CENTRE'
      ? data.incomingSubOrders.filter((s) => !s.hasAcceptedInspection).length
      : 0;
  const colProcessed =
    data?.facilityType === 'COLLECTION_CENTRE' ? data.inspections.length : 0;
  const colSettled =
    data?.facilityType === 'COLLECTION_CENTRE' ? data.settlements.length : 0;

  // Derived real metrics for Delivery Point
  const delDelivered =
    data?.facilityType === 'DELIVERY_POINT'
      ? data.orders.filter((o) => o.status === 'DELIVERY_COMPLETED').length
      : 0;
  const delReady =
    data?.facilityType === 'DELIVERY_POINT'
      ? data.orders.filter((o) => o.status === 'READY_FOR_CUSTOMER_PICKUP').length
      : 0;
  const delPending =
    data?.facilityType === 'DELIVERY_POINT'
      ? data.orders.filter((o) => o.status !== 'DELIVERY_COMPLETED' && o.status !== 'READY_FOR_CUSTOMER_PICKUP').length
      : 0;
  const activeDeliveryOrder =
    data?.facilityType === 'DELIVERY_POINT'
      ? data.orders.find((o) => o.status === 'READY_FOR_CUSTOMER_PICKUP') ||
        data.orders.find((o) => o.status !== 'DELIVERY_COMPLETED') ||
        null
      : null;

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col">
      {/* Top White Mini-Bar */}
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/?view=market')} className="focus:outline-none">
              <DwadieGhanaLogo dark={false} />
            </button>
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                isCollection
                  ? 'bg-[#5d33bd]/10 text-[#4a269c]'
                  : 'bg-[#05695b]/10 text-[#034e44]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              {isCollection ? 'Collection Point Portal' : 'Delivery Point Portal'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Market ID or Order Ref..."
                className="w-56 rounded-xl bg-[#eef3fb] pl-8 pr-3 py-1.5 text-xs text-[#07193f] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#07193f]/20"
              />
            </div>
            <NotificationBoxButton />
            <button
              onClick={() => void load()}
              title="Refresh data"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={async () => {
                await logout();
                navigate('/ops/login', true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-5 sm:px-6 space-y-6">
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setOpsView('OPERATIONS')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
              opsView === 'OPERATIONS'
                ? 'bg-[#07193f] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Warehouse className="h-3.5 w-3.5" />
            Facility Operations
          </button>
          <button
            type="button"
            onClick={() => setOpsView('CASH_DEPOSITS')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
              opsView === 'CASH_DEPOSITS'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Banknote className="h-3.5 w-3.5" />
            Cash Deposits
          </button>
        </div>

        {opsView === 'CASH_DEPOSITS' && (
          <OpsCashDepositsPanel currencySymbol={settings?.currencySymbol || 'GH₵'} />
        )}

        {/* ============================================================ */}
        {/* COLLECTION POINT DASHBOARD (Purple theme matching Image 2)   */}
        {/* ============================================================ */}
        {opsView === 'OPERATIONS' && data?.facilityType === 'COLLECTION_CENTRE' && (
          <div className="space-y-6">
            {/* Rounded-3xl Royal Purple Showcase Card */}
            <div className="overflow-hidden rounded-3xl bg-white shadow-md border border-violet-200/70">
              {/* Gradient Header */}
              <div className="bg-gradient-to-r from-[#4a269c] via-[#5d33bd] to-[#7448d8] px-6 py-5 text-white flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-xs border border-white/20">
                    <Box className="h-8 w-8 text-white" />
                  </div>
                  <div>
                    <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                      Collection Point Dashboard
                    </h1>
                    <p className="text-xs sm:text-sm text-violet-100">
                      Receive &amp; verify products · {data.facility.collectionCode}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => scrollToSection('collection-incoming')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2 text-xs font-bold text-white transition-colors"
                >
                  View All <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Overview Bento Body */}
              <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-12 bg-[#f7f6fc]">
                {/* Hub Identity Card */}
                <div className="lg:col-span-3 rounded-2xl bg-white p-4 shadow-xs border border-violet-100 flex flex-col justify-between gap-3">
                  <div className="flex h-20 items-center justify-center rounded-xl bg-gradient-to-br from-[#4a269c] to-[#7448d8] text-white">
                    <Warehouse className="h-9 w-9 opacity-90" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#07193f] leading-snug">
                      {data.facility.name}
                    </h2>
                    <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Active
                    </p>
                    <div className="mt-2.5 rounded-xl bg-[#eef1fa] p-2.5 text-xs">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Location</p>
                      <p className="mt-0.5 flex items-start gap-1 font-semibold text-[#07193f]">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5d33bd] mt-0.5" />
                        <span>{data.facility.streetAddress}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Right 9 Columns: 3 KPIs + Recent Collections + Quick Actions */}
                <div className="lg:col-span-9 space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-violet-100 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                        <Box className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums leading-none">
                          {colPending}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Pending</p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-violet-100 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums leading-none">
                          {colProcessed}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Processed</p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-violet-100 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-[#5d33bd]">
                        <Truck className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums leading-none">
                          {colSettled}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Settled</p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                    <div className="md:col-span-7 rounded-2xl bg-white p-4 shadow-xs border border-violet-100">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-display text-sm font-extrabold text-[#07193f]">Recent Collections</h3>
                        <button
                          onClick={() => scrollToSection('collection-incoming')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#5d33bd] hover:text-[#4a269c]"
                        >
                          View All <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {data.incomingSubOrders.length === 0 ? (
                        <p className="rounded-xl bg-[#f7f6fc] px-3 py-6 text-center text-xs text-slate-500">
                          No incoming market deliveries assigned yet.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {data.incomingSubOrders.slice(0, 3).map((s) => (
                            <div
                              key={s.id}
                              className="flex items-center justify-between gap-3 rounded-xl bg-[#f7f6fc] px-3.5 py-2.5"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#07193f] truncate">
                                  {s.items[0]?.productName || s.subOrderRef}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  From: {s.traderBusinessName}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                  s.hasAcceptedInspection
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {s.hasAcceptedInspection ? 'Collected' : 'Awaiting'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="md:col-span-5 rounded-2xl bg-white p-4 shadow-xs border border-violet-100 flex flex-col justify-between gap-2.5">
                      <h3 className="font-display text-sm font-extrabold text-[#07193f]">Quick Actions</h3>
                      <button
                        onClick={() => scrollToSection('collection-incoming')}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-[#5d33bd]/12 hover:bg-[#5d33bd]/20 px-4 py-2.5 text-xs font-bold text-[#4a269c] transition-colors"
                      >
                        <ClipboardCheck className="h-4 w-4 text-[#5d33bd]" />
                        Inspect Parcel
                      </button>
                      <button
                        onClick={() => scrollToSection('collection-subscription')}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-[#5d33bd]/12 hover:bg-[#5d33bd]/20 px-4 py-2.5 text-xs font-bold text-[#4a269c] transition-colors"
                      >
                        <CreditCard className="h-4 w-4 text-[#5d33bd]" />
                        Confirm Cash Sub
                      </button>
                      <button
                        onClick={() => scrollToSection('collection-settlements')}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-[#5d33bd] hover:bg-[#4a269c] px-4 py-2.5 text-xs font-bold text-white transition-colors"
                      >
                        <Banknote className="h-4 w-4" />
                        Settle Trader
                      </button>
                      <button
                        type="button"
                        onClick={() => setPickupSheetOpen(true)}
                        className="flex w-full items-center gap-2.5 rounded-xl border border-[#07193f]/20 bg-[#eef3fb] hover:bg-[#e1ebff] px-4 py-2.5 text-xs font-bold text-[#07193f] transition-colors"
                      >
                        <Printer className="h-4 w-4 text-[#066e5e]" />
                        Khaya Pickup Sheet
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Mobile search */}
            <div className="sm:hidden relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Market ID or Order Ref..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
              />
            </div>

            {/* Full Incoming Deliveries Workspace */}
            <section id="collection-incoming" className="space-y-4 scroll-mt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-extrabold text-[#07193f]">
                  Incoming Market Deliveries, Confirmation &amp; Physical Settlement
                </h2>
                <button
                  type="button"
                  onClick={() => setPickupSheetOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Khaya Pickup Sheet
                </button>
              </div>
              {data.incomingSubOrders
                .filter(
                  (s) =>
                    !search ||
                    s.subOrderRef.toLowerCase().includes(search.toLowerCase()) ||
                    s.customerMarketId.toLowerCase().includes(search.toLowerCase()) ||
                    s.traderMarketId.toLowerCase().includes(search.toLowerCase()) ||
                    (s.traderPickupTag || '').toLowerCase().includes(search.toLowerCase()) ||
                    (s.traderMarketLocation || '').toLowerCase().includes(search.toLowerCase()) ||
                    (s.traderMarketCorner || '').toLowerCase().includes(search.toLowerCase()),
                )
                .map((s) => {
                  const canSettle =
                    s.earningsStatus === 'VERIFIED_EARNINGS' &&
                    s.hasAcceptedInspection &&
                    s.parentPaymentStatus === 'CONFIRMED';
                  return (
                    <div key={s.id} className="rounded-2xl border border-violet-200/70 bg-white p-5 shadow-xs space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="font-mono text-xs text-slate-500">
                            {s.subOrderRef} · {s.traderBusinessName} ({s.traderMarketId}) → {s.customerMarketId}
                          </p>
                          {(s.traderPickupTag || s.traderMarketLocation || s.traderMarketCorner) && (
                            <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 rounded-lg border-2 border-[#8a2be1] bg-[#f5c418] px-2.5 py-1 text-[11px] font-bold text-[#8a2be1]">
                              <span className="font-extrabold">Khaya Pickup:</span>
                              <span className="font-mono font-black text-[#8a2be1]">
                                {s.traderPickupTag || '—'}
                              </span>
                              {(s.traderMarketCorner || s.traderMarketLocation) && (
                                <span className="font-bold text-[#8a2be1]">
                                  · {[s.traderMarketCorner, s.traderMarketLocation].filter(Boolean).join(', ')}
                                </span>
                              )}
                            </p>
                          )}
                          <h3 className="mt-1 text-base font-extrabold text-[#07193f]">
                            {s.status.replace(/_/g, ' ')}
                            <span className="ml-2 text-xs font-semibold text-[#5d33bd]">
                              · Earnings: {s.earningsStatus.replace(/_/g, ' ')}
                            </span>
                          </h3>
                          <p className="text-xs text-slate-600 mt-1">
                            {s.items.map((it) => `${it.quantity}× ${it.productName} (${it.declaredWeightKg} kg)`).join(' · ')}
                          </p>
                          <p className="mt-1.5 font-mono text-xs text-slate-700 tabular-nums">
                            Gross {sym} {Number(s.grossAmount).toFixed(2)} · Platform Fee {sym} {Number(s.platformOrderFee).toFixed(2)} ·{' '}
                            <strong className="text-emerald-700">Net Trader Payout: {sym} {Number(s.netTraderEarnings).toFixed(2)}</strong>
                            {' '}· Customer Payment: {s.parentPaymentStatus}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {(() => {
                            const waMsg = `Hello ${s.traderBusinessName || s.traderFullName || 'Trader'}, Dwadie Collection Manager here. A customer has ${s.parentPaymentStatus === 'CONFIRMED' ? 'paid for' : 'placed'} order ${s.subOrderRef} (${s.items.map((it) => `${it.quantity}× ${it.productName}`).join(', ')}). The products will be collected soon by the Khaya Assistant.`;
                            const waUrl = buildWhatsAppUrl(s.traderWhatsappNumber || s.traderPhone, waMsg);
                            return waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-[#1fb858]"
                                title={`Contact ${s.traderWhatsappNumber || s.traderPhone} on WhatsApp`}
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                WhatsApp Trader
                              </a>
                            ) : null;
                          })()}

                          <button
                            onClick={() => {
                              setColConfirmSubId(colConfirmSubId === s.id ? null : s.id);
                              setColConfirmStatus(s.collectionStatus === 'NOT_COLLECTED' ? 'NOT_COLLECTED' : 'COLLECTED');
                              setColEvidenceUrl(s.collectionEvidenceUrl || '');
                              setColEvidenceNotes(s.collectionNotes || '');
                              setSelectedSubId(null);
                              setSettleSubId(null);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2 text-xs font-bold text-[#4a269c] hover:bg-violet-100"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            Confirm Collection
                          </button>

                          <button
                            onClick={() => {
                              setSelectedSubId(selectedSubId === s.id ? null : s.id);
                              setSettleSubId(null);
                              setColConfirmSubId(null);
                              setActualQty(s.items.reduce((a, b) => a + b.quantity, 0));
                              setActualWeightKg(String(s.items.reduce((a, b) => a + Number(b.declaredWeightKg), 0)));
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5d33bd] px-4 py-2 text-xs font-bold text-white hover:bg-[#4a269c]"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Inspect &amp; Confirm Goods
                          </button>

                          {s.earningsStatus === 'PAID' ? (
                            <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Trader Settled
                            </span>
                          ) : (
                            <button
                              disabled={!canSettle}
                              onClick={() => {
                                setSettleSubId(settleSubId === s.id ? null : s.id);
                                setSelectedSubId(null);
                                setColConfirmSubId(null);
                              }}
                              title={
                                canSettle
                                  ? 'Record physical payment to trader'
                                  : 'Requires confirmed customer payment and ACCEPTED final product inspection'
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              Settle Trader
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Trader & Collection Confirmation Status Badges */}
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {(s.traderWhatsappNumber || s.traderPhone) && (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-slate-700">
                            Trader WhatsApp: {s.traderWhatsappNumber || s.traderPhone}
                          </span>
                        )}
                        {s.collectionStatus === 'COLLECTED' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                            Collection Confirmed
                          </span>
                        )}
                        {s.collectionStatus === 'NOT_COLLECTED' && (
                          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
                            Not Collected
                          </span>
                        )}
                        {s.traderHandoverConfirmed && (
                          <span className="rounded-full bg-blue-100 px-2.5 py-0.5 font-bold text-blue-800">
                            Trader: Goods Taken
                          </span>
                        )}
                        {s.traderPaymentConfirmed && (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                            Trader: Payment Received
                          </span>
                        )}
                        {(() => {
                          const safeEv = isSafeEvidenceUrl(s.collectionEvidenceUrl);
                          return safeEv ? (
                            <a href={safeEv} target="_blank" rel="noopener noreferrer" className="font-bold text-[#5d33bd] underline">
                              View Evidence
                            </a>
                          ) : null;
                        })()}
                      </div>

                      {colConfirmSubId === s.id && (
                        <form onSubmit={submitCollectionConfirmation} className="grid grid-cols-1 gap-3 border-t border-violet-100 bg-violet-50/50 rounded-xl p-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Collection Status</label>
                            <select
                              value={colConfirmStatus}
                              onChange={(e) => setColConfirmStatus(e.target.value as 'COLLECTED' | 'NOT_COLLECTED')}
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                            >
                              <option value="COLLECTED">Collected (Products Received)</option>
                              <option value="NOT_COLLECTED">Not Collected (Provide Evidence / Reason)</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Photo Evidence (JPG / PNG / WebP)</label>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={handleEvidenceFileChange}
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                            />
                          </div>
                          <input
                            type="text"
                            value={colEvidenceUrl.startsWith('data:') ? '' : colEvidenceUrl}
                            onChange={(e) => setColEvidenceUrl(e.target.value)}
                            placeholder="Or paste https:// evidence photo link (optional if uploaded)"
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                          <input
                            type="text"
                            value={colEvidenceNotes}
                            onChange={(e) => setColEvidenceNotes(e.target.value)}
                            placeholder="Notes (e.g. Khaya assistant collected all bags / stall closed)"
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                          {colEvidenceUrl.startsWith('data:image/') && (
                            <div className="sm:col-span-2 flex items-center gap-3">
                              <img src={colEvidenceUrl} alt="Collection evidence preview" className="h-16 w-16 rounded-lg object-cover border border-violet-200" />
                              <button type="button" onClick={() => setColEvidenceUrl('')} className="text-xs font-semibold text-rose-600 underline">
                                Remove photo
                              </button>
                            </div>
                          )}
                          <div className="sm:col-span-2 flex justify-end">
                            <button
                              type="submit"
                              disabled={colConfirmBusy}
                              className="rounded-xl bg-[#5d33bd] px-5 py-2 text-xs font-bold text-white hover:bg-[#4a269c] disabled:opacity-60"
                            >
                              {colConfirmBusy ? 'Saving...' : 'Save Collection Confirmation'}
                            </button>
                          </div>
                        </form>
                      )}

                      {selectedSubId === s.id && (
                        <form onSubmit={submitInspection} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">Actual Qty</label>
                            <input type="number" min={0} value={actualQty} onChange={(e) => setActualQty(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">Measured Weight (kg)</label>
                            <input type="number" step="0.1" value={actualWeightKg} onChange={(e) => setActualWeightKg(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">Condition</label>
                            <select value={condition} onChange={(e) => setCondition(e.target.value as 'GOOD' | 'MINOR_DAMAGE' | 'DAMAGED' | 'SPOILED')} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs">
                              <option value="GOOD">Good Condition</option>
                              <option value="MINOR_DAMAGE">Minor Damage</option>
                              <option value="DAMAGED">Damaged</option>
                              <option value="SPOILED">Spoiled</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-600">Final Decision</label>
                            <select value={decision} onChange={(e) => setDecision(e.target.value as 'ACCEPTED' | 'REJECTED' | 'REVIEW_REQUIRED')} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs">
                              <option value="ACCEPTED">Confirm &amp; Accept for Settlement</option>
                              <option value="REVIEW_REQUIRED">Flag Discrepancy Review</option>
                              <option value="REJECTED">Reject Delivery</option>
                            </select>
                          </div>
                          <input type="text" value={inspectNotes} onChange={(e) => setInspectNotes(e.target.value)} placeholder="Inspection notes..." className="sm:col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-xs" />
                          <button type="submit" className="rounded-xl bg-[#5d33bd] px-4 py-2 text-xs font-bold text-white hover:bg-[#4a269c]">
                            Save Final Confirmation
                          </button>
                        </form>
                      )}

                      {settleSubId === s.id && (
                        <form onSubmit={submitPhysicalSettlement} className="grid grid-cols-1 gap-3 border-t border-emerald-100 bg-emerald-50/50 rounded-xl p-4 sm:grid-cols-4">
                          <div className="sm:col-span-4 text-xs text-emerald-900">
                            Paying physical settlement of <strong className="font-mono">{sym} {Number(s.netTraderEarnings).toFixed(2)}</strong> to{' '}
                            <strong>{s.traderBusinessName}</strong> ({s.traderMarketId}) after final product confirmation.
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Settlement Method</label>
                            <select value={settleMethod} onChange={(e) => setSettleMethod(e.target.value as 'OFFICE_CASH' | 'MOMO' | 'BANK')} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                              <option value="OFFICE_CASH">Physical Cash at Centre</option>
                              <option value="MOMO">Mobile Money</option>
                              <option value="BANK">Bank Transfer</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Receipt / Voucher Ref</label>
                            <input required value={settleReceipt} onChange={(e) => setSettleReceipt(e.target.value)} placeholder="e.g., CASH-RCPT-104" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono" />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">Handover Notes</label>
                            <input value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} placeholder="Paid to trader in person" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs" />
                          </div>
                          <div className="flex items-end">
                            <button type="submit" disabled={settleBusy} className="w-full rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                              {settleBusy ? 'Recording...' : 'Confirm Physical Payout'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              {data.incomingSubOrders.length === 0 && (
                <div className="rounded-2xl border border-violet-200/70 bg-white p-8 text-center text-sm text-slate-500">
                  No incoming trader deliveries assigned to this collection centre yet.
                </div>
              )}
            </section>

            {/* Confirm Trader Monthly Cash Subscription */}
            <section id="collection-subscription" className="rounded-2xl border border-violet-200/80 bg-white p-6 shadow-xs space-y-5 scroll-mt-6">
              <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#5d33bd]/12 text-[#5d33bd]">
                  <CreditCard className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-extrabold text-[#07193f]">
                    Confirm Trader Daily Pass (Cash)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Receive physical cash for a trader&apos;s daily pay-as-you-go pass ({sym} {Number(settings?.traderDailyRate || '5').toFixed(2)}/day · {settings?.dailyStreamingHours ?? 4}h/day live limit). Once confirmed here, the Head Admin approves it to unlock their shop.
                  </p>
                </div>
              </div>

              <form onSubmit={handleLookupTrader} className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={traderQuery}
                    onChange={(e) => setTraderQuery(e.target.value)}
                    placeholder="Lookup trader by Market ID (TR-...) or shop name"
                    className="w-full rounded-xl border border-slate-200 bg-[#f7f6fc] pl-9 pr-3 py-2 text-xs focus:border-[#5d33bd] focus:bg-white focus:outline-none"
                  />
                </div>
                <button type="submit" className="rounded-xl bg-[#5d33bd] px-4 py-2 text-xs font-bold text-white hover:bg-[#4a269c]">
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
                          const unitRate = Number(t.subscriptionState?.dailyRate || settings?.traderDailyRate || '5.00');
                          setSubAmount((unitRate * subDays).toFixed(2));
                        }}
                        className={`rounded-xl border p-3 text-left text-xs transition-colors ${
                          selected
                            ? 'border-[#5d33bd] bg-[#5d33bd]/10'
                            : 'border-slate-200 bg-white hover:border-violet-300'
                        }`}
                      >
                        <p className="font-mono font-bold text-[#07193f]">{t.marketId}</p>
                        <p className="mt-0.5 font-medium text-slate-700">{t.businessName}</p>
                        <p className="mt-1 text-[11px] font-semibold text-[#5d33bd]">
                          Pass: {(t.subscriptionState?.phase || t.subscriptionStatus).replace(/_/g, ' ')}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              <form onSubmit={submitTraderSubscriptionCash} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Trader Market ID</label>
                  <input
                    required
                    readOnly
                    value={selectedTrader?.marketId || ''}
                    placeholder="Select trader above"
                    className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Days</label>
                  <select
                    value={subDays}
                    onChange={(e) => {
                      const nextDays = Number(e.target.value) || 1;
                      setSubDays(nextDays);
                      const unitRate = Number(selectedTrader?.subscriptionState?.dailyRate || settings?.traderDailyRate || '5.00');
                      setSubAmount((unitRate * nextDays).toFixed(2));
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#5d33bd] focus:outline-none"
                  >
                    {[1, 2, 3, 5, 7, 14].map((d) => (
                      <option key={d} value={d}>{d} day{d === 1 ? '' : 's'}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Cash Amount ({sym})</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="1"
                    value={subAmount}
                    onChange={(e) => setSubAmount(e.target.value)}
                    placeholder={settings?.traderDailyRate || '5.00'}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-[#5d33bd] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Cash Receipt Ref</label>
                  <input
                    required
                    value={subReceiptRef}
                    onChange={(e) => setSubReceiptRef(e.target.value)}
                    placeholder="e.g., DAY-CASH-101"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-[#5d33bd] focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={subBusy || !selectedTrader}
                    className="w-full rounded-xl bg-[#5d33bd] px-4 py-2 text-xs font-bold text-white hover:bg-[#4a269c] disabled:opacity-45"
                  >
                    {subBusy ? 'Submitting...' : 'Confirm Cash Receipt'}
                  </button>
                </div>
                <input
                  value={subNotes}
                  onChange={(e) => setSubNotes(e.target.value)}
                  placeholder="Optional notes for Head Admin approval..."
                  className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </form>

              {(data.subscriptionConfirmations?.length ?? 0) > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-bold text-[#07193f] mb-2">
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
                            <td className="py-2 pr-4 font-mono font-semibold text-[#07193f]">{sc.paymentRef}</td>
                            <td className="py-2 pr-4">
                              {sc.traderBusinessName} <span className="font-mono text-slate-500">({sc.traderMarketId})</span>
                            </td>
                            <td className="py-2 pr-4">
                              <span
                                className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                  sc.status === 'CONFIRMED'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : sc.status === 'REJECTED'
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {sc.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="py-2 pr-4 text-right font-mono font-bold tabular-nums">
                              {sym} {Number(sc.amount).toFixed(2)}
                            </td>
                            <td className="py-2 text-slate-500">{new Date(sc.createdAt).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* Recorded Physical Settlements */}
            <section id="collection-settlements" className="rounded-2xl border border-violet-200/70 bg-white p-6 shadow-xs scroll-mt-6">
              <h3 className="font-display text-lg font-extrabold text-[#07193f] mb-3">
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
                          <td className="py-2.5 pr-4 font-mono font-semibold text-[#07193f]">{st.settlementRef}</td>
                          <td className="py-2.5 pr-4">{st.traderBusinessName}</td>
                          <td className="py-2.5 pr-4">{st.method}</td>
                          <td className="py-2.5 pr-4 font-mono text-slate-600">{st.receiptRef || '—'}</td>
                          <td className="py-2.5 pr-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                            {sym} {Number(st.amount).toFixed(2)}
                          </td>
                          <td className="py-2.5 text-slate-500">{new Date(st.createdAt).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ============================================================ */}
        {/* DELIVERY POINT DASHBOARD (Teal/Emerald theme matching Img 2) */}
        {/* ============================================================ */}
        {opsView === 'OPERATIONS' && data?.facilityType === 'DELIVERY_POINT' && (
          <div className="space-y-6">
            {/* Rounded-3xl Deep Emerald/Teal Showcase Card */}
            <div className="overflow-hidden rounded-3xl bg-white shadow-md border border-teal-200/80">
              {/* Gradient Header */}
              <div className="bg-gradient-to-r from-[#034e44] via-[#05695b] to-[#088270] px-6 py-5 text-white flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-xs border border-white/20">
                    <Bike className="h-8 w-8 text-white" />
                  </div>
                  <div>
                    <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                      Delivery Point Dashboard
                    </h1>
                    <p className="text-xs sm:text-sm text-teal-100">
                      Deliver faster, happier · {data.facility.deliveryCode}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => scrollToSection('delivery-parcels')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2 text-xs font-bold text-white transition-colors"
                >
                  View All <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Overview Bento Body */}
              <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-12 bg-[#f3faf8]">
                {/* Staff Profile Card */}
                <div className="lg:col-span-3 rounded-2xl bg-white p-4 shadow-xs border border-teal-100 flex flex-col items-center text-center justify-between gap-3">
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#034e44] to-[#088270] text-2xl font-extrabold text-white border-4 border-teal-50 shadow-sm">
                    {(user.fullName || 'S').slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-display text-sm font-extrabold text-[#07193f] inline-flex items-center gap-1">
                      {user.fullName}
                      <BadgeCheck className="h-4 w-4 text-emerald-600" />
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Online
                    </p>
                    <p className="mt-2 text-[11px] font-medium text-slate-500">Assigned Parcels</p>
                    <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums">
                      {data.orders.length}
                    </p>
                  </div>
                  <button
                    onClick={() => scrollToSection('delivery-credit')}
                    className="w-full rounded-xl bg-teal-50 hover:bg-teal-100 px-3 py-2 text-xs font-bold text-[#034e44] transition-colors"
                  >
                    Cash Credited: {sym} {Number(data.totalCashCredited || '0').toFixed(2)}
                  </button>
                </div>

                {/* Right 9 Columns: 3 KPIs + Active Delivery + Quick Actions */}
                <div className="lg:col-span-9 space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-teal-100 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums leading-none">
                          {delDelivered}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Delivered</p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-teal-100 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                        <Clock className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums leading-none">
                          {delPending}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Pending</p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white p-4 shadow-xs border border-teal-100 flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#05695b]">
                        <PackageCheck className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-display text-2xl font-extrabold text-[#07193f] tabular-nums leading-none">
                          {delReady}
                        </p>
                        <p className="mt-1 text-xs font-medium text-slate-500">Ready for PIN</p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                    {/* Honest Active Delivery Card (no fake GPS map pins) */}
                    <div className="md:col-span-7 rounded-2xl bg-white p-4 shadow-xs border border-teal-100 flex flex-col justify-between gap-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-sm font-extrabold text-[#07193f]">Active Delivery</h3>
                        <span className="text-[11px] font-semibold text-[#05695b]">{data.facility.name}</span>
                      </div>

                      {activeDeliveryOrder ? (
                        <div className="rounded-xl bg-[#f3faf8] border border-teal-200/70 p-3.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-[#07193f]">
                              {activeDeliveryOrder.orderRef}
                            </span>
                            <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                              {activeDeliveryOrder.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            Customer: <span className="font-mono font-semibold text-[#07193f]">{activeDeliveryOrder.customerMarketId}</span> ·{' '}
                            {sym} {activeDeliveryOrder.totalPayableAmount}
                          </p>
                          <p className="text-[11px] text-slate-500 flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-[#05695b]" />
                            {data.facility.streetAddress} · Real-time rider GPS coordinates are not active yet.
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-xl bg-[#f3faf8] border border-dashed border-teal-200 px-4 py-6 text-center">
                          <p className="text-xs font-medium text-slate-600">
                            No active parcels waiting for handover right now.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Quick Actions */}
                    <div className="md:col-span-5 rounded-2xl bg-white p-4 shadow-xs border border-teal-100 flex flex-col justify-between gap-2.5">
                      <h3 className="font-display text-sm font-extrabold text-[#07193f]">Quick Actions</h3>
                      <button
                        onClick={() => scrollToSection('delivery-credit')}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-[#05695b] hover:bg-[#034e44] px-4 py-2.5 text-xs font-bold text-white transition-colors"
                      >
                        <Wallet className="h-4 w-4" />
                        Credit Balance
                      </button>
                      <button
                        onClick={() => scrollToSection('delivery-parcels')}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-[#05695b]/12 hover:bg-[#05695b]/20 px-4 py-2.5 text-xs font-bold text-[#034e44] transition-colors"
                      >
                        <PackageCheck className="h-4 w-4 text-[#05695b]" />
                        Confirm Arrival
                      </button>
                      <button
                        onClick={() => scrollToSection('delivery-parcels')}
                        className="flex w-full items-center gap-2.5 rounded-xl bg-[#05695b]/12 hover:bg-[#05695b]/20 px-4 py-2.5 text-xs font-bold text-[#034e44] transition-colors"
                      >
                        <KeyRound className="h-4 w-4 text-[#05695b]" />
                        Verify Pickup PIN
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Credit-Only Customer Balance Funding Card */}
            <section id="delivery-credit" className="rounded-2xl border border-teal-200/80 bg-white p-6 shadow-xs space-y-5 scroll-mt-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-[#05695b]">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-extrabold text-[#07193f]">
                      Credit Customer Funding Balance (Credit-Only)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      When a customer funds their account with cash at this Delivery Point, verify their Market ID and credit their balance. Delivery Admins cannot debit or withdraw funds.
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-teal-50 px-4 py-2 text-right border border-teal-200/70">
                  <p className="text-[11px] font-semibold text-[#05695b]">Total Cash Credited Here</p>
                  <p className="font-mono text-lg font-extrabold text-[#034e44] tabular-nums">
                    {sym} {Number(data.totalCashCredited || '0').toFixed(2)}
                  </p>
                </div>
              </div>

              <form onSubmit={handleLookupCustomer} className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={lookupQuery}
                    onChange={(e) => setLookupQuery(e.target.value)}
                    placeholder="Lookup customer by Market ID (CN-...), name, or email"
                    className="w-full rounded-xl border border-slate-200 bg-[#f3faf8] pl-9 pr-3 py-2 text-xs focus:border-[#05695b] focus:bg-white focus:outline-none"
                  />
                </div>
                <button type="submit" className="rounded-xl bg-[#05695b] px-4 py-2 text-xs font-bold text-white hover:bg-[#034e44]">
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
                            ? 'border-[#05695b] bg-teal-50/70'
                            : 'border-slate-200 bg-white hover:border-teal-300'
                        }`}
                      >
                        <p className="font-mono font-bold text-[#07193f]">{c.marketId}</p>
                        <p className="mt-0.5 text-slate-600">{c.fullName}</p>
                        <p className="mt-1 font-mono text-[11px] font-semibold text-[#05695b] tabular-nums">
                          Balance: {sym} {Number(c.walletBalance).toFixed(2)} · {c.isActivated ? 'Activated' : 'Unactivated'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              <form onSubmit={submitCustomerCredit} className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Customer Market ID</label>
                  <input
                    required
                    readOnly
                    value={selectedCustomer?.marketId || ''}
                    placeholder="Select customer above"
                    className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Credit Amount ({sym})</label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={50000}
                    step="0.01"
                    value={creditAmount}
                    onChange={(e) => setCreditAmount(e.target.value)}
                    placeholder="e.g., 50.00"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-[#05695b] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Cash Receipt Ref</label>
                  <input
                    required
                    value={creditReceiptRef}
                    onChange={(e) => setCreditReceiptRef(e.target.value)}
                    placeholder="e.g., DP-RCPT-001"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-[#05695b] focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={creditBusy || !selectedCustomer}
                    className="w-full rounded-xl bg-[#05695b] px-4 py-2 text-xs font-bold text-white hover:bg-[#034e44] disabled:opacity-45"
                  >
                    {creditBusy ? 'Submitting...' : 'Submit Deposit for Approval'}
                  </button>
                </div>
                <input
                  value={creditNotes}
                  onChange={(e) => setCreditNotes(e.target.value)}
                  placeholder="Optional deposit notes (visible to Head Admin)"
                  className="sm:col-span-4 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </form>

              {data.walletCredits && data.walletCredits.length > 0 && (
                <div className="border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-bold text-[#07193f] mb-2">
                    Cash Deposits at {data.facility.deliveryCode} (Head Admin Approval Flow)
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Ref</th>
                          <th className="py-2 pr-4">Customer ID</th>
                          <th className="py-2 pr-4">Receipt</th>
                          <th className="py-2 pr-4 text-right">Amount</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.walletCredits.map((wc) => {
                          const st = wc.status || 'CONFIRMED';
                          const statusLabel =
                            st === 'CONFIRMED'
                              ? 'Approved & Credited'
                              : st === 'PENDING_ADMIN_APPROVAL'
                                ? 'Awaiting Head Admin'
                                : st === 'FAILED'
                                  ? 'Rejected'
                                  : st.replace(/_/g, ' ');
                          const statusCls =
                            st === 'CONFIRMED'
                              ? 'text-emerald-700 font-semibold'
                              : st === 'PENDING_ADMIN_APPROVAL'
                                ? 'text-amber-700 font-semibold'
                                : 'text-rose-700 font-semibold';
                          return (
                            <tr key={wc.id}>
                              <td className="py-2 pr-4 font-mono text-[#07193f]">{wc.paymentRef}</td>
                              <td className="py-2 pr-4 font-mono">{wc.customerMarketId}</td>
                              <td className="py-2 pr-4 font-mono text-slate-600">{wc.receiptRef}</td>
                              <td className="py-2 pr-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                                +{sym} {Number(wc.creditedAmount).toFixed(2)}
                              </td>
                              <td className={`py-2 pr-4 ${statusCls}`}>{statusLabel}</td>
                              <td className="py-2 text-slate-500">{new Date(wc.createdAt).toLocaleString()}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* Expected Parcels & Pickup PIN Release */}
            <section id="delivery-parcels" className="space-y-4 scroll-mt-6">
              <h2 className="font-display text-lg font-extrabold text-[#07193f]">
                Expected Parcels &amp; Pickup PIN Release
              </h2>
              {data.orders
                .filter(
                  (o) =>
                    !search ||
                    o.orderRef.toLowerCase().includes(search.toLowerCase()) ||
                    o.customerMarketId.toLowerCase().includes(search.toLowerCase()),
                )
                .map((o) => {
                  const custWaMsg = `Hello ${o.customerFullName || o.customerMarketId}, Dwadie Delivery Manager here. Your order ${o.orderRef} is available for pick up at ${data.facility.name}. Please bring your 4-digit delivery confirmation OTP code to collect your items.`;
                  const custWaUrl = buildWhatsAppUrl(o.customerWhatsappNumber || o.customerPhone, custWaMsg);
                  const isOtpConfirmed = Boolean(o.deliveryOtpConfirmedAt || o.status === 'DELIVERY_COMPLETED');
                  return (
                  <div key={o.id} className={`rounded-2xl border p-5 shadow-xs space-y-3 ${isOtpConfirmed ? 'border-emerald-400 bg-emerald-50/40' : 'border-teal-200/70 bg-white'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="font-mono text-xs text-slate-500">
                          {o.orderRef} · Customer {o.customerMarketId} · {o.serviceLevel}
                        </p>
                        <h3 className="mt-1 flex items-center gap-2 text-base font-extrabold text-[#07193f]">
                          {isOtpConfirmed && (
                            <span
                              className="inline-block h-3.5 w-3.5 rounded-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.95)]"
                              title="Confirmed received via Customer OTP"
                            />
                          )}
                          {o.status.replace(/_/g, ' ')}
                        </h3>
                        <p className="text-xs text-slate-600 tabular-nums">
                          Order Total: {sym} {o.totalPayableAmount}
                          {(o.customerWhatsappNumber || o.customerPhone) && (
                            <span className="ml-2 font-mono text-slate-500">· WhatsApp: {o.customerWhatsappNumber || o.customerPhone}</span>
                          )}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {custWaUrl && (
                          <a
                            href={custWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-[#1fb858]"
                            title={`Contact ${o.customerWhatsappNumber || o.customerPhone} on WhatsApp`}
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp Customer
                          </a>
                        )}
                        {o.status !== 'READY_FOR_CUSTOMER_PICKUP' && o.status !== 'DELIVERY_COMPLETED' && (
                          <button
                            onClick={() => void confirmArrival(o.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-bold text-[#034e44] hover:bg-teal-100"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            Confirm Arrival
                          </button>
                        )}
                        {o.status !== 'DELIVERY_COMPLETED' && (
                          <button
                            onClick={() => setReleaseOrderId(releaseOrderId === o.id ? null : o.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#05695b] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#034e44]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Verify OTP &amp; Release
                          </button>
                        )}
                      </div>
                    </div>

                    {o.specialDeliveryRequired && (
                      <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900">
                        Special Delivery Order — customer area does not yet have a registered delivery point.
                      </p>
                    )}

                    {/* Green Light Confirmation Summary with product names, weight, and quantity */}
                    {isOtpConfirmed && (
                      <div className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 text-xs text-emerald-950">
                        <div className="flex flex-wrap items-center gap-2 font-bold text-emerald-800">
                          <span className="h-3 w-3 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.95)]" />
                          <span>GREEN LIGHT — Goods Successfully Collected (Customer OTP Verified)</span>
                          {o.deliveryOtpConfirmedAt && (
                            <span className="ml-auto font-normal text-[11px] text-emerald-700">
                              {new Date(o.deliveryOtpConfirmedAt).toLocaleString()}
                            </span>
                          )}
                        </div>
                        {o.items && o.items.length > 0 ? (
                          <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {o.items.map((it) => (
                              <div key={it.id} className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2">
                                <span className="font-bold text-[#07193f]">{it.productName}</span>
                                <span className="font-mono text-[11px] text-emerald-800 whitespace-nowrap">
                                  Qty: {it.quantity} {it.unit} · {it.verifiedWeightKg || it.declaredWeightKg} kg
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 text-emerald-800">All order items confirmed handed over.</p>
                        )}
                      </div>
                    )}

                    {!isOtpConfirmed && o.items && o.items.length > 0 && (
                      <p className="text-xs text-slate-600">
                        Items: {o.items.map((it) => `${it.quantity}× ${it.productName} (${it.verifiedWeightKg || it.declaredWeightKg} kg)`).join(' · ')}
                      </p>
                    )}

                    {releaseOrderId === o.id && (
                      <form onSubmit={releaseParcel} className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
                        <input required maxLength={4} value={pickupPin} onChange={(e) => setPickupPin(e.target.value)} placeholder="Customer 4-digit OTP Code" className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono" />
                        <input required value={recipientName} onChange={(e) => setRecipientName(e.target.value)} placeholder="Collector Full Name" className="rounded-xl border border-slate-200 px-3 py-2 text-xs" />
                        <input required value={signatureText} onChange={(e) => setSignatureText(e.target.value)} placeholder="Authorised Signature / Initials" className="rounded-xl border border-slate-200 px-3 py-2 text-xs" />
                        <button type="submit" className="rounded-xl bg-[#05695b] px-4 py-2 text-xs font-bold text-white hover:bg-[#034e44]">
                          Confirm Handover
                        </button>
                      </form>
                    )}
                  </div>
                  );
                })}
              {data.orders.length === 0 && (
                <div className="rounded-2xl border border-teal-200/70 bg-white p-8 text-center text-sm text-slate-500">
                  No parcels assigned to this delivery point yet.
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <DwadieTrustFooter />

      {pickupSheetOpen && data?.facilityType === 'COLLECTION_CENTRE' && (() => {
        const pickupRows = [...data.incomingSubOrders]
          .filter((s) => !s.hasAcceptedInspection)
          .sort((a, b) => {
            const locA = (a.traderMarketLocation || '').toLowerCase();
            const locB = (b.traderMarketLocation || '').toLowerCase();
            if (locA !== locB) return locA.localeCompare(locB);
            const cornerA = (a.traderMarketCorner || '').toLowerCase();
            const cornerB = (b.traderMarketCorner || '').toLowerCase();
            if (cornerA !== cornerB) return cornerA.localeCompare(cornerB);
            return (a.traderPickupTag || a.traderMarketId).localeCompare(b.traderPickupTag || b.traderMarketId);
          });

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 pb-safe">
            <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
              <div className="flex items-start justify-between gap-3 no-print">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-[#07193f]">
                    Khaya Assistant Pickup Sheet
                  </h2>
                  <p className="text-xs text-slate-500">
                    Sorted by Market Location → Known Corner → Stall Tag so assistants collect all awaiting parcels in one run.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickupSheetOpen(false)}
                  aria-label="Close pickup sheet"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="printable-sheet mt-4 space-y-4">
                <div className="border-b-2 border-[#07193f] pb-3 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-extrabold text-[#07193f]">
                      Dwadie Ghana — Khaya Pickup Run Sheet
                    </p>
                    <p className="text-xs text-slate-600">
                      Collection Centre: <strong>{data.facility.name}</strong> ({data.facility.collectionCode})
                    </p>
                  </div>
                  <p className="font-mono text-xs text-slate-500">
                    {new Date().toLocaleString()} · {pickupRows.length} stop{pickupRows.length === 1 ? '' : 's'}
                  </p>
                </div>

                {pickupRows.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500">
                    No parcels are currently awaiting collection from market stalls.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-300 text-slate-600">
                          <th className="py-2 pr-2 w-8">Done</th>
                          <th className="py-2 pr-3">Stall Tag</th>
                          <th className="py-2 pr-3">Location &amp; Corner</th>
                          <th className="py-2 pr-3">Shop / Trader</th>
                          <th className="py-2 pr-3">Order &amp; Pay</th>
                          <th className="py-2">Items to Collect</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {pickupRows.map((row) => (
                          <tr key={row.id} className="align-top">
                            <td className="py-2.5 pr-2">
                              <span className="inline-block h-4 w-4 rounded border-2 border-slate-500" />
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <span className="inline-block rounded-md border-2 border-[#8a2be1] bg-[#f5c418] px-2 py-0.5 font-mono font-black text-[#8a2be1] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
                                {row.traderPickupTag || row.traderMarketId}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-800">
                              <p className="font-semibold">{row.traderMarketLocation || '—'}</p>
                              <p className="text-[11px] text-slate-600">{row.traderMarketCorner || '—'}</p>
                            </td>
                            <td className="py-2.5 pr-3 font-semibold text-[#07193f]">
                              {row.traderBusinessName}
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <p className="font-mono text-[11px] text-slate-700">{row.subOrderRef}</p>
                              <p className="text-[10px] font-semibold text-slate-500">{row.parentPaymentStatus}</p>
                            </td>
                            <td className="py-2.5 text-slate-700">
                              {row.items.map((it) => `${it.quantity}× ${it.productName} (${it.unit})`).join(', ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="mt-5 flex flex-wrap justify-end gap-2 no-print">
                <button
                  type="button"
                  onClick={() => setPickupSheetOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#102a63] min-h-[44px]"
                >
                  <Printer className="h-4 w-4" />
                  Print Pickup Sheet
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
