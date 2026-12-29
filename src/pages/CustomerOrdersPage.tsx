import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, CreditCard, ExternalLink, Navigation, PackageCheck, Truck, XCircle, AlertTriangle, Wallet } from 'lucide-react';
import { CustomerHeader, MarketplaceFooter } from '../components/CustomerHeader.tsx';
import { OrderGpsTrackerModal } from '../components/OrderGpsTrackerModal.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { isSafeEvidenceUrl } from '../lib/whatsapp.ts';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface PurchaseReq {
  id: string;
  requestRef: string;
  traderMarketId: string;
  productName: string;
  quantity: number;
  unit: string;
  agreedUnitPrice: string;
  discountAmount: string;
  declaredWeightKg: string;
  status: string;
  expiresAt: string;
}

interface OrderRecord {
  id: string;
  orderRef: string;
  deliveryMethod: string;
  serviceLevel: string;
  snapshotCountryName: string;
  snapshotRegionName: string;
  snapshotCityName: string;
  snapshotAreaName: string;
  snapshotStreetAddress: string;
  snapshotGhanaPostGps?: string | null;
  snapshotDeliveryCode: string | null;
  snapshotDeliveryPointName: string | null;
  snapshotDeliveryPointAddress: string | null;
  pickupPinPreview: string;
  subtotalAmount: string;
  deliveryFeeAmount: string;
  khayaAssistanceFee?: string;
  productsHandlingFee?: string;
  serviceFeeTotal?: string;
  activationFeeAmount: string;
  totalPayableAmount: string;
  specialDeliveryRequired?: boolean;
  specialDeliveryNote?: string | null;
  deliveryOtpConfirmedAt?: string | null;
  status: string;
  paymentStatus: string;
  createdAt: string;
  subOrders: Array<{
    id: string;
    subOrderRef: string;
    traderMarketId: string;
    snapshotCollectionCode: string | null;
    status: string;
    earningsStatus: string;
    traderHandoverConfirmed?: boolean;
    traderPaymentConfirmed?: boolean;
    collectionStatus?: string;
    collectionEvidenceUrl?: string | null;
    collectionNotes?: string | null;
    items: Array<{
      id: string;
      productName: string;
      quantity: number;
      unit: string;
      declaredWeightKg?: string;
      verifiedWeightKg?: string | null;
      lineTotal: string;
    }>;
  }>;
  statusEvents: Array<{ id: string; newStatus: string; notes: string; createdAt: string; actingRole: string; facilityCode: string | null }>;
}

export function CustomerOrdersPage() {
  const { user, settings, refreshAuth } = useAuth();
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [paystackOrderId, setPaystackOrderId] = useState<string | null>(null);
  const [pendingPaystack, setPendingPaystack] = useState<{ orderId: string; ref: string; url: string | null } | null>(null);
  const [requests, setRequests] = useState<PurchaseReq[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [deliveryMethod, setDeliveryMethod] = useState<'DELIVERY_POINT' | 'HOME_DELIVERY'>('DELIVERY_POINT');
  const [serviceLevel, setServiceLevel] = useState<'STANDARD' | 'PREMIUM'>('STANDARD');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [disputeOrderId, setDisputeOrderId] = useState<string | null>(null);
  const [disputeText, setDisputeText] = useState('');
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch('/api/customer/orders');
    if (res.ok) {
      const data = (await res.json()) as { orders: OrderRecord[]; purchaseRequests: PurchaseReq[] };
      setOrders(data.orders || []);
      setRequests(data.purchaseRequests || []);
    }
  };

  useEffect(() => {
    if (user?.role === 'CUSTOMER') {
      void load();
    }
  }, [user]);

  const verifyOrderRef = async (ref: string) => {
    setError('');
    setFeedback('');
    const { ok, data } = await verifyPaystackReference(ref);
    if (data.verified) {
      setFeedback(`Order payment ${ref} confirmed via Paystack${data.channel ? ` (${data.channel.replace(/_/g, ' ')})` : ''}!`);
      setPendingPaystack(null);
      await Promise.all([load(), refreshAuth()]);
    } else if (!ok) {
      setError(data.message || 'Could not verify payment right now.');
    } else {
      setFeedback(data.message || `Payment ${ref} is still ${data.status}.`);
      await load();
    }
  };

  const launchOrderPaystack = async (orderId: string, ref: string, init?: PaystackInitInfo) => {
    const safeUrl = isSafePaystackUrl(init?.authorizationUrl);
    if (init?.configured && init.accessCode) {
      const opened = await openPaystackInlineCheckout({
        accessCode: init.accessCode,
        onSuccess: (verifiedRef) => {
          void verifyOrderRef(verifiedRef || ref);
        },
        onCancel: () => {
          setPendingPaystack({ orderId, ref, url: safeUrl });
          setFeedback(`Checkout closed for ${ref}. You can retry or verify payment on this order.`);
        },
        onError: (msg) => {
          setError(msg);
          setPendingPaystack({ orderId, ref, url: safeUrl });
        },
      });
      if (!opened) {
        setPendingPaystack({ orderId, ref, url: safeUrl });
      }
      return true;
    }
    if (safeUrl) {
      setPendingPaystack({ orderId, ref, url: safeUrl });
    }
    return false;
  };

  const payOrderWithPaystack = async (orderId: string) => {
    setError('');
    setFeedback('');
    setPendingPaystack(null);
    setPaystackOrderId(orderId);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/pay-paystack`, {
        method: 'POST',
        body: JSON.stringify({ channels: ['mobile_money', 'card'] }),
      });
      const data = (await res.json()) as {
        error?: string;
        orderRef?: string;
        payment?: { paymentRef: string; status: string };
        paymentInit?: PaystackInitInfo;
      };
      if (!res.ok) {
        setError(data.error || 'Could not start Paystack checkout.');
        return;
      }
      const ref = data.payment?.paymentRef || '';
      const opened = await launchOrderPaystack(orderId, ref, data.paymentInit);
      if (!opened) {
        setFeedback(`Payment ${ref} (${data.payment?.status}): ${data.paymentInit?.note || 'Ready for checkout.'}`);
      }
      await load();
    } finally {
      setPaystackOrderId(null);
    }
  };

  const respond = async (id: string, action: 'ACCEPT' | 'REJECT' | 'CLARIFY') => {
    setError('');
    setFeedback('');
    const res = await apiFetch(`/api/purchase-requests/${id}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action, deliveryMethod, serviceLevel, channels: ['mobile_money', 'card'] }),
    });
    const data = (await res.json()) as {
      error?: string;
      message?: string;
      payment?: { paymentRef: string };
      paymentInit?: PaystackInitInfo;
      parentOrder?: { id: string; orderRef: string };
    };
    if (!res.ok) {
      setError(data.error || 'Could not process request.');
      return;
    }
    if (data.parentOrder && data.payment?.paymentRef && data.paymentInit?.configured) {
      const opened = await launchOrderPaystack(data.parentOrder.id, data.payment.paymentRef, data.paymentInit);
      setFeedback(
        opened
          ? `Order ${data.parentOrder.orderRef} created. Complete MoMo or Card payment in the Paystack window.`
          : `Order ${data.parentOrder.orderRef} created with immutable location snapshot. ${data.paymentInit.note || ''}`,
      );
    } else {
      setFeedback(
        data.parentOrder
          ? `Order ${data.parentOrder.orderRef} created with immutable location snapshot. ${data.paymentInit?.note || ''}`
          : data.message || 'Updated.',
      );
    }
    await load();
  };

  const fileDispute = async (parentOrderId: string) => {
    if (!disputeText.trim()) return;
    const res = await apiFetch('/api/customer/disputes', {
      method: 'POST',
      body: JSON.stringify({ parentOrderId, category: 'OTHER', description: disputeText.trim() }),
    });
    if (res.ok) {
      setFeedback('Dispute opened and logged for Head Admin review.');
      setDisputeOrderId(null);
      setDisputeText('');
    }
  };

  const payOrderFromBalance = async (orderId: string) => {
    setError('');
    setFeedback('');
    setPayingOrderId(orderId);
    try {
      const res = await apiFetch(`/api/wallet/pay-order/${orderId}`, { method: 'POST' });
      const data = (await res.json()) as { error?: string; balance?: string };
      if (!res.ok) {
        setError(data.error || 'Could not pay order from balance.');
        return;
      }
      setFeedback(`Order paid from your funding balance! Remaining balance: ${sym} ${data.balance}.`);
      await Promise.all([load(), refreshAuth()]);
    } finally {
      setPayingOrderId(null);
    }
  };

  const sym = settings?.currencySymbol || 'GH₵';

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f8f7fc]">
        <CustomerHeader />
        <div className="mx-auto max-w-2xl px-4 py-16 text-center">
          <p className="text-sm text-slate-600">Please sign in as a customer to view purchase requests and orders.</p>
          <button onClick={() => navigate('/login')} className="mt-4 rounded-lg bg-violet-700 px-5 py-2.5 text-sm font-semibold text-white">
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f7fc] text-slate-900">
      <CustomerHeader />

      <main className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 space-y-10">
        <div>
          <h1 className="font-display text-3xl font-bold text-slate-900">Orders &amp; Approvals</h1>
          <p className="mt-1 text-sm text-slate-500">
            Review trader purchase requests, inspect immutable delivery snapshots, and keep your Pickup PIN private until collection.
          </p>
        </div>

        {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</div>}
        {feedback && <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs text-violet-900">{feedback}</div>}

        {user.customerProfile && !user.customerProfile.locationCovered && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
            <Truck className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-bold text-sm">Special Delivery Active for Your Area</p>
              <p className="mt-0.5">
                Your registered area does not yet have a Delivery Point, so orders are kindly arranged through{' '}
                <strong>Special Delivery</strong>. Our office is working to provide a Delivery Point near you soon, and you can update your location anytime in your{' '}
                <button type="button" onClick={() => navigate('/account')} className="font-bold underline">Account Settings</button>.
              </p>
            </div>
          </div>
        )}

        {/* Purchase Requests */}
        <section>
          <h2 className="font-display text-xl font-bold text-slate-900">Trader Purchase Requests</h2>
          {requests.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No purchase requests yet. Join a live market room to request items.</p>
          ) : (
            <div className="mt-4 space-y-4">
              {requests.map((pr) => (
                <div key={pr.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-slate-500">
                        {pr.requestRef} · Trader {pr.traderMarketId} · {pr.status}
                      </p>
                      <h3 className="mt-1 text-base font-bold text-slate-900">
                        {pr.quantity}× {pr.productName} ({pr.unit})
                      </h3>
                      <p className="mt-1 font-mono text-sm text-violet-800 tabular-nums">
                        Agreed: {sym} {Number(pr.agreedUnitPrice).toFixed(2)} each · Weight {pr.declaredWeightKg} kg
                      </p>
                    </div>
                    {pr.status === 'AWAITING_CUSTOMER_APPROVAL' && (
                      <div className="flex flex-col gap-2 w-full sm:w-auto">
                        <div className="flex gap-2">
                          <select
                            value={deliveryMethod}
                            onChange={(e) => setDeliveryMethod(e.target.value as 'DELIVERY_POINT' | 'HOME_DELIVERY')}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          >
                            <option value="DELIVERY_POINT">Delivery Point Pickup</option>
                            <option value="HOME_DELIVERY">Home Delivery</option>
                          </select>
                          <select
                            value={serviceLevel}
                            onChange={(e) => setServiceLevel(e.target.value as 'STANDARD' | 'PREMIUM')}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          >
                            <option value="STANDARD">Standard Delivery</option>
                            <option value="PREMIUM">Premium Fast</option>
                          </select>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => void respond(pr.id, 'ACCEPT')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Accept &amp; Reserve
                          </button>
                          <button
                            onClick={() => void respond(pr.id, 'REJECT')}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Service fees apply: Khaya Assistance {sym} {Number(settings?.khayaAssistanceFee ?? 3).toFixed(2)} + Products Handling{' '}
                          {sym} {Number(settings?.productsHandlingFee ?? 2).toFixed(2)} = {sym}{' '}
                          {(Number(settings?.khayaAssistanceFee ?? 3) + Number(settings?.productsHandlingFee ?? 2)).toFixed(2)} (+ Delivery Fare)
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Active & Historical Orders */}
        <section>
          <h2 className="font-display text-xl font-bold text-slate-900">Your Consolidated Orders</h2>
          {orders.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No orders placed yet.</p>
          ) : (
            <div className="mt-4 space-y-5">
              {orders.map((ord) => (
                <div key={ord.id} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <p className="font-mono text-xs text-slate-500">
                        {ord.orderRef} · {ord.serviceLevel} · {ord.deliveryMethod === 'HOME_DELIVERY' ? 'Home Delivery' : 'Delivery Point Pickup'}
                      </p>
                      <h3 className="mt-1 text-lg font-bold text-slate-900">
                        Status: {ord.status.replace(/_/g, ' ')}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Payment: {ord.paymentStatus.replace(/_/g, ' ')} · Subtotal {sym} {ord.subtotalAmount} · Delivery {sym} {ord.deliveryFeeAmount}
                        {Number(ord.serviceFeeTotal ?? 0) > 0 && (
                          <>
                            {' '}· Khaya Assistance {sym} {Number(ord.khayaAssistanceFee ?? 0).toFixed(2)} · Products Handling {sym}{' '}
                            {Number(ord.productsHandlingFee ?? 0).toFixed(2)} (Service {sym} {Number(ord.serviceFeeTotal ?? 0).toFixed(2)})
                          </>
                        )}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-lg font-bold text-violet-800 tabular-nums">
                        {sym} {ord.totalPayableAmount}
                      </p>
                      <div className="mt-1.5 inline-flex flex-col items-end gap-0.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-right">
                        <p className="inline-flex items-center gap-1 font-mono text-xs font-extrabold text-violet-950">
                          <PackageCheck className="h-3.5 w-3.5 text-violet-700" />
                          Delivery OTP Code: {ord.pickupPinPreview}
                        </p>
                        <p className="text-[10px] text-violet-700">Give this code to confirm delivery received</p>
                      </div>
                      {ord.paymentStatus !== 'CONFIRMED' && (
                        <div className="mt-2 flex flex-col items-end gap-2">
                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              onClick={() => void payOrderWithPaystack(ord.id)}
                              disabled={paystackOrderId === ord.id}
                              className="inline-flex items-center gap-1 rounded-lg bg-violet-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-800 disabled:opacity-60"
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              {paystackOrderId === ord.id ? 'Opening...' : 'Pay MoMo / Card'}
                            </button>
                            <button
                              onClick={() => void payOrderFromBalance(ord.id)}
                              disabled={payingOrderId === ord.id}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              <Wallet className="h-3.5 w-3.5" />
                              {payingOrderId === ord.id ? 'Paying...' : 'Pay from Balance'}
                            </button>
                            <button
                              onClick={() => navigate('/wallet')}
                              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Fund Balance
                            </button>
                          </div>
                          {pendingPaystack?.orderId === ord.id && (
                            <div className="flex flex-wrap justify-end gap-2 text-[11px]">
                              {pendingPaystack.url && (
                                <a
                                  href={pendingPaystack.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md border border-violet-300 bg-violet-50 px-2.5 py-1 font-semibold text-violet-900 hover:bg-violet-100"
                                >
                                  Open Paystack <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              <button
                                onClick={() => void verifyOrderRef(pendingPaystack.ref)}
                                className="rounded-md bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                              >
                                Verify {pendingPaystack.ref}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {ord.specialDeliveryRequired && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <Truck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <p>
                        <strong>Special Delivery:</strong>{' '}
                        {ord.specialDeliveryNote || 'Your area does not yet have a registered delivery point. Our office will soon open a Delivery Point in your area.'}
                      </p>
                    </div>
                  )}

                  {(ord.deliveryOtpConfirmedAt || ord.status === 'DELIVERY_COMPLETED') && (
                    <div className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 text-xs text-emerald-950">
                      <div className="flex items-center gap-2 font-bold text-emerald-800">
                        <span className="h-3 w-3 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.9)]" />
                        Delivery Confirmed via OTP Code
                        {ord.deliveryOtpConfirmedAt && (
                          <span className="ml-auto text-[11px] font-normal text-emerald-700">
                            {new Date(ord.deliveryOtpConfirmedAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <ul className="mt-2 space-y-1">
                        {ord.subOrders.flatMap((s) => s.items).map((it) => (
                          <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-1.5 font-medium">
                            <span>{it.productName}</span>
                            <span className="font-mono text-[11px] text-emerald-800">
                              Qty: {it.quantity} {it.unit} · Weight: {it.verifiedWeightKg || it.declaredWeightKg || '—'} kg
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Immutable Snapshot Info */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs text-slate-600">
                    <div>
                      <p className="font-semibold text-slate-800">Frozen Order Location Snapshot</p>
                      <p>{ord.snapshotStreetAddress ? `${ord.snapshotStreetAddress}, ` : ''}{ord.snapshotAreaName}, {ord.snapshotCityName}, {ord.snapshotRegionName}</p>
                      {ord.snapshotGhanaPostGps && (
                        <p className="mt-1 inline-flex rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
                          GhanaPost GPS: {ord.snapshotGhanaPostGps}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="font-semibold text-slate-800">Assigned Delivery Point</p>
                      <p>
                        {ord.snapshotDeliveryPointName
                          ? `${ord.snapshotDeliveryPointName} (${ord.snapshotDeliveryCode || 'N/A'})`
                          : 'Special Delivery (Delivery Point coming soon)'}
                      </p>
                    </div>
                  </div>

                  {/* Collection & Trader Confirmation Badges */}
                  {ord.subOrders.length > 0 && (
                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      {ord.subOrders.map((sub) => {
                        const safeEv = isSafeEvidenceUrl(sub.collectionEvidenceUrl);
                        return (
                          <div key={sub.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="font-mono font-semibold text-slate-500">{sub.subOrderRef}:</span>
                            {sub.collectionStatus === 'COLLECTED' && (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
                                Collection Confirmed
                              </span>
                            )}
                            {sub.collectionStatus === 'NOT_COLLECTED' && (
                              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800">
                                Collection Not Made
                              </span>
                            )}
                            {sub.traderHandoverConfirmed && (
                              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 font-semibold text-blue-800">
                                Trader Confirmed Handover
                              </span>
                            )}
                            {safeEv && (
                              <a
                                href={safeEv}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-violet-700 underline"
                              >
                                View Evidence <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {sub.collectionNotes && (
                              <span className="text-slate-500">({sub.collectionNotes})</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-800 mb-2">Timeline</p>
                    <div className="space-y-1.5">
                      {ord.statusEvents.slice(0, 5).map((ev) => (
                        <div key={ev.id} className="flex items-start gap-2 text-xs text-slate-600">
                          <Clock className="h-3.5 w-3.5 mt-0.5 shrink-0 text-violet-600" />
                          <span>
                            <strong>{ev.newStatus.replace(/_/g, ' ')}</strong> — {ev.notes} ({new Date(ev.createdAt).toLocaleString()})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setTrackingOrderId(ord.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 transition-colors"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Track Delivery GPS
                    </button>
                    <button
                      onClick={() => setDisputeOrderId(disputeOrderId === ord.id ? null : ord.id)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Report issue / dispute
                    </button>
                  </div>
                  {disputeOrderId === ord.id && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={disputeText}
                        onChange={(e) => setDisputeText(e.target.value)}
                        placeholder="Describe wrong item, missing qty, or damage..."
                        className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                      <button
                        onClick={() => void fileDispute(ord.id)}
                        className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white"
                      >
                        Submit
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
      <MarketplaceFooter />
      <OrderGpsTrackerModal orderId={trackingOrderId} onClose={() => setTrackingOrderId(null)} />
    </div>
  );
}
