import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Lock,
  RefreshCw,
  Smartphone,
  Wallet,
  ExternalLink,
} from 'lucide-react';
import { CustomerHeader, MarketplaceFooter } from '../components/CustomerHeader.tsx';
import { FundMyWalletSection } from '../components/FundMyWalletSection.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackChannel,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface WalletPayload {
  marketId: string;
  isActivated: boolean;
  activationFee: string;
  currencyCode: string;
  currencySymbol: string;
  balance: string;
  totalCredited: string;
  totalSpent: string;
  transactions: Array<{
    id: string;
    entryRef: string;
    category: string;
    direction: 'CREDIT' | 'DEBIT';
    amount: string;
    description: string;
    createdAt: string;
  }>;
  topupAttempts: Array<{
    id: string;
    paymentRef: string;
    provider: string;
    amount: string;
    status: string;
    rawStatusNote: string | null;
    createdAt: string;
  }>;
  deliveryPoints: Array<{
    id: string;
    deliveryCode: string;
    name: string;
    streetAddress: string;
    operatingHours: string;
  }>;
}

export function CustomerWalletPage() {
  const { user, settings, refreshAuth } = useAuth();
  const [wallet, setWallet] = useState<WalletPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState('50');
  const [channelMode, setChannelMode] = useState<'both' | PaystackChannel>('both');
  const [busy, setBusy] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [pendingCheckoutUrl, setPendingCheckoutUrl] = useState<string | null>(null);
  const [pendingCheckoutRef, setPendingCheckoutRef] = useState<string | null>(null);
  const [actBusy, setActBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadWallet = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/wallet');
      if (res.ok) {
        setWallet((await res.json()) as WalletPayload);
      } else {
        const err = (await res.json()) as { error?: string };
        setError(err.error || 'Could not load your funding balance.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'CUSTOMER') {
      void loadWallet();
    }
  }, [user?.userId, user?.role]);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f6f5fa]">
        <CustomerHeader />
        <div className="mx-auto max-w-2xl px-4 py-20 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-100 text-violet-900">
            <Wallet className="h-7 w-7" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold text-slate-900">Customer Funding Balance</h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in with your customer account to view your balance, fund at any Dwadie Delivery Point, or pay online.
          </p>
          <button
            onClick={() => navigate('/login')}
            className="mt-6 rounded-lg bg-violet-950 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 transition-colors"
          >
            Sign In to Fund Balance
          </button>
        </div>
        <MarketplaceFooter />
      </div>
    );
  }

  if (user.role !== 'CUSTOMER') {
    return (
      <div className="min-h-screen bg-[#f6f5fa]">
        <CustomerHeader />
        <div className="mx-auto max-w-2xl px-4 py-20 text-center">
          <p className="text-sm text-slate-600">Funding balance is available for Customer accounts only.</p>
          <button
            onClick={() => navigate('/?view=market')}
            className="mt-5 rounded-lg bg-violet-950 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Back to Market
          </button>
        </div>
        <MarketplaceFooter />
      </div>
    );
  }

  const sym = wallet?.currencySymbol || settings?.currencySymbol || 'GH₵';
  const balNum = Number(wallet?.balance ?? user.customerProfile?.walletBalance ?? '0');
  const activationFee = Number(wallet?.activationFee ?? settings?.customerActivationFee ?? '5');

  const handleCopyId = () => {
    const id = wallet?.marketId || user.customerProfile?.marketId || '';
    if (!id) return;
    void navigator.clipboard.writeText(id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleVerifyRef = async (ref: string) => {
    setError('');
    setMessage('');
    setVerifyingRef(ref);
    try {
      const { ok, data } = await verifyPaystackReference(ref);
      if (data.verified) {
        setMessage(
          `Payment ${ref} verified${data.channel ? ` (${data.channel.replace(/_/g, ' ')})` : ''}! Updated balance: ${sym} ${data.walletBalance ?? ''}.`,
        );
        setPendingCheckoutUrl(null);
        setPendingCheckoutRef(null);
        await Promise.all([loadWallet(), refreshAuth()]);
      } else if (!ok) {
        setError(data.message || 'Could not verify payment right now.');
      } else {
        setMessage(data.message || `Payment ${ref} is still ${data.status}.`);
        await loadWallet();
      }
    } catch {
      setError('Network error while checking payment status. Please try again.');
    } finally {
      setVerifyingRef(null);
    }
  };

  const handleOnlineTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setPendingCheckoutUrl(null);
    setPendingCheckoutRef(null);
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 1) {
      setError('Enter a valid amount of at least 1.00.');
      return;
    }
    const channels: PaystackChannel[] =
      channelMode === 'both' ? ['mobile_money', 'card'] : [channelMode];

    setBusy(true);
    try {
      const res = await apiFetch('/api/wallet/topup/initiate', {
        method: 'POST',
        body: JSON.stringify({ amount: num, channels }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        payment?: { paymentRef: string; status: string; amount: string };
        paymentInit?: PaystackInitInfo;
      } | null;
      if (!res.ok || !data) {
        setError(data?.error || `Could not reach Paystack right now (HTTP ${res.status}). Please try again.`);
        return;
      }

      const ref = data.payment?.paymentRef || '';
      const safeUrl = isSafePaystackUrl(data.paymentInit?.authorizationUrl);

      if (data.paymentInit?.status !== 'PENDING' || (!safeUrl && !data.paymentInit?.accessCode)) {
        setError(
          data.paymentInit?.note ||
            data.error ||
            'Paystack could not start this checkout right now. Please check your amount and try again.',
        );
        await loadWallet();
        return;
      }

      // Always keep the hosted checkout link visible as an immediate backup (especially inside iframes/mobile browsers)
      if (safeUrl) {
        setPendingCheckoutRef(ref);
        setPendingCheckoutUrl(safeUrl);
      }

      // Inside embedded iframes some browsers block or silently hide Paystack inline overlays, so avoid hanging
      const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;
      if (!isEmbedded && data.paymentInit?.configured && data.paymentInit.accessCode) {
        const opened = await openPaystackInlineCheckout({
          accessCode: data.paymentInit.accessCode,
          onSuccess: (verifiedRef) => {
            void handleVerifyRef(verifiedRef || ref);
          },
          onCancel: () => {
            setMessage(`Checkout closed for ${ref}. You can open Paystack Checkout or verify anytime below.`);
            void loadWallet();
          },
          onError: (msg) => {
            setError(msg);
          },
        });
        if (!opened) {
          setMessage(
            `Paystack checkout is ready for ${ref} (${sym} ${Number(data.payment?.amount).toFixed(2)}). Tap "Open Paystack Checkout" below to complete payment.`,
          );
        }
        await loadWallet();
        return;
      }

      setMessage(
        `Paystack checkout is ready for ${ref} (${sym} ${Number(data.payment?.amount).toFixed(2)}). Tap "Open Paystack Checkout" below to pay with MoMo or Card.`,
      );
      await loadWallet();
    } catch {
      setError('Network error while connecting to Paystack. Please check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleActivateFromBalance = async () => {
    setError('');
    setMessage('');
    setActBusy(true);
    try {
      const res = await apiFetch('/api/wallet/pay-activation', { method: 'POST' });
      const data = (await res.json()) as { error?: string; balance?: string };
      if (!res.ok) {
        setError(data.error || 'Could not complete activation from balance.');
        return;
      }
      setMessage(`One-time live access activated from your balance! Remaining balance: ${sym} ${data.balance}.`);
      await Promise.all([loadWallet(), refreshAuth()]);
    } finally {
      setActBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f5fa] text-slate-900">
      <CustomerHeader />

      <main className="mx-auto max-w-5xl px-4 pt-10 sm:px-6 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-5">
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900">
              Funding Balance
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Fund your Dwadie account online or with cash at any Delivery Point to pay activation and orders instantly.
            </p>
          </div>
          <button
            onClick={() => void Promise.all([loadWallet(), refreshAuth()])}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Balance
          </button>
        </div>

        {message && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-relaxed text-emerald-900">
            {message}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Balance Hero Card */}
        <section className="rounded-3xl bg-gradient-to-br from-[#160a2f] via-[#24104e] to-[#34166d] p-5 sm:p-7 text-white shadow-sm">
          <div className="flex flex-col gap-5 sm:gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-violet-200/90">
                Available Customer Funding Balance
              </p>
              <p className="mt-2 font-mono text-3xl font-extrabold tracking-tight tabular-nums break-words sm:text-5xl">
                {sym} {balNum.toFixed(2)}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-violet-200">
                <span className="tabular-nums">Total Funded: <strong className="text-white">{sym} {Number(wallet?.totalCredited ?? '0').toFixed(2)}</strong></span>
                <span className="tabular-nums">Total Spent: <strong className="text-white">{sym} {Number(wallet?.totalSpent ?? '0').toFixed(2)}</strong></span>
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 p-4 sm:p-5 backdrop-blur-sm min-w-0 sm:min-w-[260px]">
              <p className="text-[11px] font-medium uppercase tracking-wide text-violet-200">
                Show This ID at a Delivery Point
              </p>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="font-mono text-xl font-bold tracking-wider tabular-nums">
                  {wallet?.marketId || user.customerProfile?.marketId}
                </span>
                <button
                  onClick={handleCopyId}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/25 transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-violet-200/85">
                Delivery Point staff submit your cash deposit with a receipt reference; Head Admin approves and credits your balance.
              </p>
            </div>
          </div>
        </section>

        {/* One-Time Activation Shortcut (only visible when Head Admin has Activation Fee ON) */}
        {!user.customerProfile?.isActivated && Boolean(settings?.customerActivationFeeEnabled) && (
          <section className="rounded-2xl border border-violet-200/90 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-900">
                <Lock className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Unlock Live Conversations ({sym} {activationFee.toFixed(2)} one-time)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">
                  {balNum >= activationFee
                    ? 'Your balance covers the one-time activation fee. Activate immediately below.'
                    : `Fund at least ${sym} ${(activationFee - balNum).toFixed(2)} more to pay the one-time activation from your balance.`}
                </p>
              </div>
            </div>
            <button
              onClick={() => void handleActivateFromBalance()}
              disabled={actBusy || balNum < activationFee}
              className="w-full sm:w-auto rounded-lg bg-violet-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-800 disabled:opacity-45 shrink-0 text-center"
            >
              {actBusy ? 'Activating...' : 'Activate from Balance'}
            </button>
          </section>
        )}

        {user.customerProfile?.isActivated && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            Live access is permanently activated. Use your funded balance to pay orders directly.
          </div>
        )}

        {/* Physical Cash Deposit Request Flow (Fund My Wallet) */}
        <FundMyWalletSection
          title="Fund My Wallet — Physical Cash Deposit"
          onBalanceUpdated={() => {
            void Promise.all([loadWallet(), refreshAuth()]);
          }}
        />

        {/* Two Ways to Fund Your Account */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Option 1: Delivery Point Cash Funding */}
          <section className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 space-y-5 min-w-0">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Fund with Cash at a Delivery Point
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Visit any active Dwadie Delivery Point below with your cash and permanent Market ID{' '}
                  <strong className="font-mono text-slate-800">{wallet?.marketId || user.customerProfile?.marketId}</strong>.
                  The Delivery Point Admin will record your cash deposit and give you a receipt reference. Once the Head Admin confirms and approves it, your balance is credited automatically.
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              {(wallet?.deliveryPoints ?? []).map((dp) => (
                <div key={dp.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{dp.name}</p>
                    <p className="mt-0.5 text-slate-500">{dp.streetAddress} · {dp.operatingHours}</p>
                  </div>
                  <span className="font-mono font-semibold text-violet-900 bg-violet-50 px-2.5 py-1 rounded-md">
                    {dp.deliveryCode}
                  </span>
                </div>
              ))}
              {(!wallet || wallet.deliveryPoints.length === 0) && (
                <p className="px-4 py-6 text-center text-xs text-slate-500">
                  Active delivery points will appear here once configured by the Head Admin.
                </p>
              )}
            </div>
          </section>

          {/* Option 2: Fund Online via Paystack */}
          <section className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-6 space-y-4 h-fit min-w-0">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-900">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">Fund Online</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Mobile Money or Card via Paystack Ghana. Balance updates automatically once confirmed.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setChannelMode('both')}
                className={`rounded-lg py-1.5 transition-colors ${channelMode === 'both' ? 'bg-white text-violet-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                MoMo &amp; Card
              </button>
              <button
                type="button"
                onClick={() => setChannelMode('mobile_money')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 transition-colors ${channelMode === 'mobile_money' ? 'bg-white text-violet-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <Smartphone className="h-3 w-3" /> MoMo
              </button>
              <button
                type="button"
                onClick={() => setChannelMode('card')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 transition-colors ${channelMode === 'card' ? 'bg-white text-violet-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <CreditCard className="h-3 w-3" /> Card
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {['20', '50', '100', '200', '500'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset)}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                    amount === preset
                      ? 'border-violet-900 bg-violet-950 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {sym} {preset}
                </button>
              ))}
            </div>

            <form onSubmit={handleOnlineTopup} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Amount ({sym})
                </label>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm focus:border-violet-700 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-violet-950 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60 transition-colors"
              >
                {busy
                  ? 'Connecting to Paystack...'
                  : `Fund ${sym} ${Number(amount || 0).toFixed(2)} via ${channelMode === 'mobile_money' ? 'MoMo' : channelMode === 'card' ? 'Card' : 'MoMo / Card'}`}
              </button>
            </form>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                {error}
              </div>
            )}

            {pendingCheckoutUrl && (
              <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3 space-y-2 text-xs">
                <p className="text-violet-900 font-medium">
                  Checkout ready for <span className="font-mono">{pendingCheckoutRef}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={pendingCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-950 px-3 py-1.5 font-semibold text-white hover:bg-violet-800"
                  >
                    Open Paystack Checkout <ExternalLink className="h-3 w-3" />
                  </a>
                  {pendingCheckoutRef && (
                    <button
                      type="button"
                      onClick={() => void handleVerifyRef(pendingCheckoutRef)}
                      disabled={verifyingRef === pendingCheckoutRef}
                      className="rounded-lg border border-violet-300 bg-white px-3 py-1.5 font-semibold text-violet-900 hover:bg-violet-100 disabled:opacity-60"
                    >
                      {verifyingRef === pendingCheckoutRef ? 'Checking...' : 'I Have Paid — Verify'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Wallet Transaction History */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h2 className="font-display text-lg font-bold text-slate-900 mb-4">Balance Transaction History</h2>
          {(!wallet || wallet.transactions.length === 0) ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No funding credits or balance payments yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {wallet.transactions.map((tx) => {
                const isCredit = tx.direction === 'CREDIT';
                return (
                  <div key={tx.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5 text-xs">
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isCredit ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isCredit ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900">{tx.description}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {tx.entryRef} · {tx.category.replace(/_/g, ' ')} · {new Date(tx.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <p
                      className={`font-mono text-sm font-bold tabular-nums ${
                        isCredit ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {isCredit ? '+' : '-'}{sym} {Number(tx.amount).toFixed(2)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {wallet && wallet.topupAttempts.filter((t) => t.status !== 'CONFIRMED').length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <h3 className="text-xs font-semibold text-slate-700 mb-2">Pending &amp; Unconfirmed Funding Requests</h3>
              <div className="space-y-2">
                {wallet.topupAttempts
                  .filter((t) => t.status !== 'CONFIRMED')
                  .map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                      <span className="font-mono">
                        {t.paymentRef} · {sym} {Number(t.amount).toFixed(2)} ·{' '}
                        {t.status === 'PENDING_ADMIN_APPROVAL' ? 'Awaiting Head Admin Approval' : t.status}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-amber-800 max-w-xs truncate">{t.rawStatusNote}</span>
                        {t.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyRef(t.paymentRef)}
                            disabled={verifyingRef === t.paymentRef}
                            className="rounded-md bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                          >
                            {verifyingRef === t.paymentRef ? 'Checking...' : 'Verify'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </section>
      </main>

      <MarketplaceFooter />
    </div>
  );
}
