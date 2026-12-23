import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, XCircle, ArrowRight, RefreshCw } from 'lucide-react';
import { CustomerHeader, MarketplaceFooter } from '../components/CustomerHeader.tsx';
import { verifyPaystackReference, type PaystackVerifyResponse } from '../lib/paystack.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

export function PaymentCallbackPage() {
  const { user, loading: authLoading, settings, refreshAuth } = useAuth();
  const [checking, setChecking] = useState(true);
  const [result, setResult] = useState<PaystackVerifyResponse | null>(null);
  const [error, setError] = useState('');

  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const reference = (params.get('reference') || params.get('trxref') || '').trim();

  const runVerify = async () => {
    if (!reference) {
      setError('Missing payment reference in callback URL.');
      setChecking(false);
      return;
    }
    setChecking(true);
    setError('');
    try {
      const { ok, data } = await verifyPaystackReference(reference);
      setResult(data);
      if (!ok && !data.verified) {
        setError(data.message || 'Could not confirm payment yet.');
      }
      if (data.verified) {
        await refreshAuth();
      }
    } catch {
      setError('Unable to reach server to verify payment.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setChecking(false);
      return;
    }
    void runVerify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.userId, reference]);

  const sym = settings?.currencySymbol || 'GH₵';
  const isTraderStreamingPayment =
    result?.purpose === 'TRADER_SUBSCRIPTION' || result?.purpose === 'PREMIUM_LIVE_SUBSCRIPTION';
  const destinationPath =
    result?.purpose === 'WALLET_TOPUP'
      ? '/wallet'
      : result?.purpose === 'ORDER_PAYMENT'
        ? '/orders'
        : isTraderStreamingPayment
          ? '/trader?tab=live'
          : '/';
  const destinationLabel =
    result?.purpose === 'WALLET_TOPUP'
      ? 'View Funding Balance'
      : result?.purpose === 'ORDER_PAYMENT'
        ? 'View Orders'
        : isTraderStreamingPayment
          ? 'Go to Live Room & Stream'
          : 'Back to Live Market';

  return (
    <div className="min-h-screen bg-[#f6f5fa] text-slate-900">
      <CustomerHeader />
      <main className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-3xl border border-slate-200/90 bg-white p-8 text-center shadow-sm">
          {!user && !authLoading ? (
            <>
              <Clock className="mx-auto h-12 w-12 text-violet-700" />
              <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">Sign In to Verify Payment</h1>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Sign in with the account that started reference <span className="font-mono font-semibold">{reference || '—'}</span> to confirm your Paystack payment status.
              </p>
              <button
                onClick={() => navigate('/login')}
                className="mt-6 rounded-xl bg-violet-950 px-6 py-2.5 text-xs font-semibold text-white hover:bg-violet-800"
              >
                Sign In
              </button>
            </>
          ) : checking ? (
            <>
              <Loader2 className="mx-auto h-12 w-12 animate-spin text-violet-700" />
              <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">Verifying Payment</h1>
              <p className="mt-2 text-xs text-slate-500">
                Confirming reference <span className="font-mono font-semibold text-slate-700">{reference}</span> with Paystack...
              </p>
            </>
          ) : result?.verified ? (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h1 className="mt-4 font-display text-2xl font-extrabold text-slate-900">Payment Confirmed!</h1>
              <p className="mt-2 text-sm text-slate-600">
                {result.amount ? `${sym} ${Number(result.amount).toFixed(2)}` : 'Your payment'} was verified via Paystack
                {result.channel ? ` (${result.channel.replace(/_/g, ' ')})` : ''}.
              </p>
              <div className="mt-5 rounded-xl bg-slate-50 p-4 text-left text-xs text-slate-600 space-y-1.5">
                <div className="flex justify-between">
                  <span>Reference</span>
                  <span className="font-mono font-semibold text-slate-900">{result.paymentRef}</span>
                </div>
                {result.purpose && (
                  <div className="flex justify-between">
                    <span>Type</span>
                    <span className="font-semibold text-slate-900">{result.purpose.replace(/_/g, ' ')}</span>
                  </div>
                )}
                {result.walletBalance != null && (
                  <div className="flex justify-between">
                    <span>Updated Funding Balance</span>
                    <span className="font-mono font-bold text-emerald-700">{sym} {result.walletBalance}</span>
                  </div>
                )}
              </div>
              {isTraderStreamingPayment && (
                <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                  {user?.traderProfile?.verificationStatus === 'APPROVED'
                    ? 'Your streaming access is now unlocked. Open the Live Room to start broadcasting.'
                    : 'Your payment is confirmed and streaming access is ready—live broadcasting will unlock as soon as Head Admin approves your store verification.'}
                </p>
              )}
              <button
                onClick={() => navigate(destinationPath)}
                className="mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-950 py-3 text-xs font-semibold text-white hover:bg-violet-800"
              >
                {destinationLabel}
                <ArrowRight className="h-4 w-4" />
              </button>
            </>
          ) : result?.status === 'FAILED' ? (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-700">
                <XCircle className="h-8 w-8" />
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">Payment Not Completed</h1>
              <p className="mt-2 text-xs text-slate-600">{error || result.message || 'This transaction failed or was cancelled.'}</p>
              <div className="mt-6 flex gap-2 justify-center">
                <button
                  onClick={() => navigate(destinationPath)}
                  className="rounded-xl bg-violet-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-800"
                >
                  Try Again
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <Clock className="h-8 w-8" />
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">Awaiting Confirmation</h1>
              <p className="mt-2 text-xs text-slate-600">
                {error || result?.message || 'If you just approved a Mobile Money prompt, wait a few seconds and check again.'}
              </p>
              <div className="mt-6 flex flex-wrap gap-2 justify-center">
                <button
                  onClick={() => void runVerify()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Re-check Payment
                </button>
                <button
                  onClick={() => navigate(isTraderStreamingPayment || user?.role === 'TRADER' ? '/trader?tab=subscription' : '/wallet')}
                  className="rounded-xl border border-slate-200 px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {isTraderStreamingPayment || user?.role === 'TRADER' ? 'Back to Daily Pass' : 'Go to Balance'}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
      <MarketplaceFooter />
    </div>
  );
}
