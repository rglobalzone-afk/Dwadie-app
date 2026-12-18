import React, { useState } from 'react';
import { ExternalLink, Gift, Lock, LogOut, MapPin, ShieldCheck, CheckCircle2, Wallet } from 'lucide-react';
import { CustomerHeader, MarketplaceFooter } from '../components/CustomerHeader.tsx';
import { DynamicLocationSelect } from '../components/DynamicLocationSelect.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import { useAuth } from '../context/AuthContext.tsx';

export function CustomerAccountPage() {
  const { user, settings, refreshAuth, logout } = useAuth();
  const [editingLocation, setEditingLocation] = useState(false);
  const [areaId, setAreaId] = useState(user?.customerProfile?.areaId || '');
  const [streetAddress, setStreetAddress] = useState(user?.customerProfile?.streetAddress || '');
  const [covered, setCovered] = useState(true);
  const [previewDp, setPreviewDp] = useState('');
  const [busy, setBusy] = useState(false);
  const [actBusy, setActBusy] = useState(false);
  const [actCheckoutUrl, setActCheckoutUrl] = useState<string | null>(null);
  const [actCheckoutRef, setActCheckoutRef] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f6f5fa]">
        <CustomerHeader />
        <div className="mx-auto max-w-2xl px-4 py-20 text-center">
          <p className="text-sm text-slate-600">Sign in to view your permanent Market ID, one-time live access activation, and registered location.</p>
          <button onClick={() => navigate('/login')} className="mt-5 rounded-lg bg-violet-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-800">
            Sign In
          </button>
        </div>
      </div>
    );
  }

  const verifyActivationRef = async (ref: string) => {
    setError('');
    setMessage('');
    setActBusy(true);
    try {
      const { ok, data } = await verifyPaystackReference(ref);
      if (data.verified) {
        setMessage(`Account activated via Paystack${data.channel ? ` (${data.channel.replace(/_/g, ' ')})` : ''}!`);
        setActCheckoutUrl(null);
        setActCheckoutRef(null);
        await refreshAuth();
      } else if (!ok) {
        setError(data.message || 'Could not verify payment.');
      } else {
        setMessage(data.message || `Payment ${ref} is still ${data.status}.`);
      }
    } finally {
      setActBusy(false);
    }
  };

  const handleActivate = async () => {
    setError('');
    setMessage('');
    setActCheckoutUrl(null);
    setActCheckoutRef(null);
    setActBusy(true);
    try {
      const res = await apiFetch('/api/payments/customer-activation', {
        method: 'POST',
        body: JSON.stringify({ channels: ['mobile_money', 'card'] }),
      });
      const data = (await res.json()) as {
        error?: string;
        payment?: { paymentRef: string; status: string };
        paymentInit?: PaystackInitInfo;
      };
      if (!res.ok) {
        setError(data.error || 'Could not initiate activation payment.');
        return;
      }
      const ref = data.payment?.paymentRef || '';
      const safeUrl = isSafePaystackUrl(data.paymentInit?.authorizationUrl);
      if (data.paymentInit?.configured && data.paymentInit.accessCode) {
        const opened = await openPaystackInlineCheckout({
          accessCode: data.paymentInit.accessCode,
          onSuccess: (verifiedRef) => void verifyActivationRef(verifiedRef || ref),
          onCancel: () => {
            setActCheckoutRef(ref);
            setActCheckoutUrl(safeUrl);
            setMessage(`Checkout closed for ${ref}. You can resume or verify anytime below.`);
          },
          onError: (msg) => {
            setError(msg);
            setActCheckoutRef(ref);
            setActCheckoutUrl(safeUrl);
          },
        });
        if (!opened) {
          setActCheckoutRef(ref);
          setActCheckoutUrl(safeUrl);
          setMessage(`Payment ${ref} ready. Open Paystack checkout below to complete MoMo or Card payment.`);
        }
        return;
      }
      if (safeUrl) {
        setActCheckoutRef(ref);
        setActCheckoutUrl(safeUrl);
      }
      setMessage(
        `One-time activation payment ${ref} initiated (${data.payment?.status}). ${data.paymentInit?.note || ''}`,
      );
      await refreshAuth();
    } finally {
      setActBusy(false);
    }
  };

  const handleLocationSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaId) {
      setError('Select Country, Region, City, and Area.');
      return;
    }
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/customer/location', {
        method: 'POST',
        body: JSON.stringify({ areaId, streetAddress }),
      });
      const data = (await res.json()) as {
        error?: string;
        location?: { area: string; city: string; covered: boolean; deliveryPoint?: { name: string; deliveryCode: string } | null };
      };
      if (!res.ok) {
        setError(data.error || 'Could not update location.');
        return;
      }
      setMessage(
        data.location?.covered && data.location.deliveryPoint
          ? `Location updated to ${data.location.area}, ${data.location.city}. Future orders will use ${data.location.deliveryPoint.name} (${data.location.deliveryPoint.deliveryCode}). Existing orders remain protected and unchanged.`
          : `Location updated to ${data.location?.area}, ${data.location?.city}. This area is not yet covered by a delivery point.`,
      );
      setEditingLocation(false);
      await refreshAuth();
    } finally {
      setBusy(false);
    }
  };

  const sym = settings?.currencySymbol || 'GH₵';
  const fee = settings?.customerActivationFee || '5.00';

  return (
    <div className="min-h-screen bg-[#f6f5fa] text-slate-900">
      <CustomerHeader />

      <main className="mx-auto max-w-4xl px-4 pt-10 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-5">
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900">{user.fullName}</h1>
            <p className="mt-1 text-sm text-slate-500">{user.email} · {user.role}</p>
          </div>
          <button
            onClick={async () => {
              await logout();
              navigate('/', true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>

        {message && <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs leading-relaxed text-violet-950">{message}</div>}
        {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</div>}

        {user.customerProfile && (
          <>
            {/* Permanent Market ID Hero Card */}
            <section className="rounded-3xl bg-gradient-to-br from-[#1a0b38] to-[#2e1065] p-7 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
              <div>
                <p className="text-xs text-violet-200/90">Permanent Customer Market ID · Never changes on relocation</p>
                <p className="mt-2 font-mono text-3xl font-bold tracking-wider tabular-nums">{user.customerProfile.marketId}</p>
                <p className="mt-3 text-xs text-violet-100 inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  {user.customerProfile.isActivated
                    ? 'One-time live access activated'
                    : `One-time ${sym} ${Number(fee).toFixed(2)} activation required to join live conversations`}
                </p>
              </div>
              <div className="rounded-2xl bg-white/10 p-5 text-xs backdrop-blur-sm sm:min-w-[210px]">
                <p className="text-violet-200 flex items-center gap-1.5 font-medium"><Gift className="h-3.5 w-3.5" /> Referral Code</p>
                <p className="mt-1.5 font-mono text-lg font-bold tracking-wide">{user.customerProfile.referralCode}</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-violet-200/80">
                  Earn {sym} {Number(settings?.customerReferralReward || '2.00').toFixed(2)} when a referred friend activates.
                </p>
              </div>
            </section>

            {/* One-Time Live Conversation Activation */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${user.customerProfile.isActivated ? 'bg-emerald-50 text-emerald-700' : 'bg-violet-50 text-violet-900'}`}>
                    {user.customerProfile.isActivated ? <CheckCircle2 className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      {user.customerProfile.isActivated ? 'Live Access Activated' : 'One-Time Live Access Activation'}
                    </h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">
                      {user.customerProfile.isActivated
                        ? 'Your one-time fee is confirmed. You have permanent access to join live market rooms, chat, and bargain directly with every verified trader.'
                        : `Pay a single one-time fee of ${sym} ${Number(fee).toFixed(2)} to unlock live shopping conversations, private bargaining, and direct trader messaging. You are never charged this fee again.`}
                    </p>
                  </div>
                </div>

                {!user.customerProfile.isActivated && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={() => void handleActivate()}
                      disabled={actBusy}
                      className="rounded-lg bg-violet-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      {actBusy ? 'Opening Paystack...' : `Pay MoMo / Card (${sym} ${Number(fee).toFixed(2)})`}
                    </button>
                    {actCheckoutUrl && (
                      <a
                        href={actCheckoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-3 py-2.5 text-xs font-semibold text-violet-900 hover:bg-violet-100"
                      >
                        Open Paystack <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {actCheckoutRef && (
                      <button
                        onClick={() => void verifyActivationRef(actCheckoutRef)}
                        disabled={actBusy}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Verify
                      </button>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Funding Balance Quick Access */}
            <section className="rounded-2xl border border-emerald-200/80 bg-white p-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Funding Balance: <span className="font-mono text-emerald-700 tabular-nums">{sym} {Number(user.customerProfile.walletBalance ?? '0').toFixed(2)}</span>
                    </h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">
                      Fund your account online or deposit cash at any Delivery Point using your permanent Market ID <strong className="font-mono text-slate-800">{user.customerProfile.marketId}</strong>.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => navigate('/wallet')}
                  className="rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                >
                  Fund Balance
                </button>
              </div>
            </section>

            {/* My Location → Change Location */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                    <MapPin className="h-5 w-5 text-violet-900" />
                    My Location &amp; Default Delivery Point
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Relocating updates your default delivery point for future orders only. Existing orders keep their frozen original snapshot.
                  </p>
                </div>
                <button
                  onClick={() => setEditingLocation(!editingLocation)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {editingLocation ? 'Cancel' : 'Change Location'}
                </button>
              </div>

              <div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm">
                <p className="font-semibold text-slate-900">
                  {user.defaultDeliveryPoint
                    ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
                    : 'No active delivery point assigned to your current area'}
                </p>
                {user.defaultDeliveryPoint && (
                  <p className="mt-1 text-xs text-slate-600">
                    {user.defaultDeliveryPoint.streetAddress} · Hours: {user.defaultDeliveryPoint.operatingHours}
                  </p>
                )}
              </div>

              {editingLocation && (
                <form onSubmit={handleLocationSave} className="mt-5 space-y-4 border-t border-slate-100 pt-5">
                  <DynamicLocationSelect
                    valueAreaId={areaId}
                    onChangeArea={(id, isCov, name, code) => {
                      setAreaId(id);
                      setCovered(isCov);
                      setPreviewDp(name && code ? `${name} (${code})` : '');
                    }}
                  />
                  {areaId && (
                    <p className={`text-xs ${covered ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {covered
                        ? `New default delivery point: ${previewDp}`
                        : 'Notice: This area is not yet served by an active delivery point.'}
                    </p>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Street / Residential Address</label>
                    <input
                      type="text"
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-violet-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-800"
                  >
                    {busy ? 'Saving...' : 'Save New Location'}
                  </button>
                </form>
              )}
            </section>
          </>
        )}
      </main>
      <MarketplaceFooter />
    </div>
  );
}
