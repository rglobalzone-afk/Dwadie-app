import { useState } from 'react';
import { Eye, ExternalLink, Lock, Wallet, X, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface ActivationGateModalProps {
  open: boolean;
  onClose: () => void;
  contextLabel?: string; // e.g., "Fresh Foods Market"
  activationFee?: string;
  onPreviewInstead?: () => void;
  previewButtonLabel?: string;
  onActivated?: () => void;
}

export function ActivationGateModal({
  open,
  onClose,
  contextLabel,
  activationFee,
  onPreviewInstead,
  previewButtonLabel = 'Continue Watching (Preview Only)',
  onActivated,
}: ActivationGateModalProps) {
  const { user, settings, refreshAuth } = useAuth();
  const [busy, setBusy] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [checkoutRef, setCheckoutRef] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const sym = settings?.currencySymbol || 'GH₵';
  const feeNum = Number(activationFee ?? settings?.customerActivationFee ?? '5.00');
  const balanceNum = Number(user?.customerProfile?.walletBalance ?? '0.00');
  const isCustomer = user?.role === 'CUSTOMER';
  const canPayFromBalance = isCustomer && balanceNum >= feeNum;

  const handleActivateFromBalance = async () => {
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/wallet/pay-activation', { method: 'POST' });
      const data = (await res.json()) as { error?: string; balance?: string };
      if (!res.ok) {
        setError(data.error || 'Could not activate from balance.');
        return;
      }
      setFeedback(`Account activated! Remaining balance: ${sym} ${data.balance}.`);
      await refreshAuth();
      setTimeout(() => {
        onActivated?.();
        onClose();
      }, 650);
    } finally {
      setBusy(false);
    }
  };

  const verifyActivationRef = async (ref: string) => {
    setError('');
    setBusy(true);
    try {
      const { ok, data } = await verifyPaystackReference(ref);
      if (data.verified) {
        setFeedback('Account activated via Paystack! You can now join live market rooms.');
        setCheckoutUrl(null);
        setCheckoutRef(null);
        await refreshAuth();
        setTimeout(() => {
          onActivated?.();
          onClose();
        }, 650);
      } else if (!ok) {
        setError(data.message || 'Could not verify payment.');
      } else {
        setFeedback(data.message || `Payment ${ref} is still ${data.status}.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePayOnline = async () => {
    setError('');
    setFeedback('');
    setCheckoutUrl(null);
    setCheckoutRef(null);
    setBusy(true);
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
        setError(data.error || 'Could not start online activation payment.');
        return;
      }
      const ref = data.payment?.paymentRef || '';
      const safeUrl = isSafePaystackUrl(data.paymentInit?.authorizationUrl);
      if (data.paymentInit?.configured && data.paymentInit.accessCode) {
        const opened = await openPaystackInlineCheckout({
          accessCode: data.paymentInit.accessCode,
          onSuccess: (verifiedRef) => void verifyActivationRef(verifiedRef || ref),
          onCancel: () => {
            setCheckoutRef(ref);
            setCheckoutUrl(safeUrl);
            setFeedback(`Checkout closed for ${ref}. Click below to finish or verify payment.`);
          },
          onError: (msg) => {
            setError(msg);
            setCheckoutRef(ref);
            setCheckoutUrl(safeUrl);
          },
        });
        if (!opened) {
          setCheckoutRef(ref);
          setCheckoutUrl(safeUrl);
          setFeedback(`Payment ${ref} ready. Open Paystack checkout below to pay with MoMo or Card.`);
        }
        return;
      }
      if (safeUrl) {
        setCheckoutRef(ref);
        setCheckoutUrl(safeUrl);
      }
      setFeedback(
        `Activation request ${ref} created (${data.payment?.status}). ${data.paymentInit?.note || ''}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-3xl border border-violet-200/20 bg-white p-6 text-slate-900 shadow-2xl sm:p-7">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-900">
          <Lock className="h-6 w-6" />
        </div>

        <h2 className="mt-4 font-display text-xl font-extrabold tracking-tight text-slate-900">
          {contextLabel ? `Activate to Join ${contextLabel}` : 'One-Time Account Activation'}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          You can freely browse products and watch live market activity in preview mode. To join the live conversation, talk to traders, bargain, and place orders, complete the one-time activation fee set by Head Admin.
        </p>

        <div className="mt-5 flex items-center justify-between rounded-2xl border border-violet-100 bg-violet-50/70 px-4 py-3.5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-violet-800">One-Time Fee</p>
            <p className="font-mono text-2xl font-extrabold text-violet-950 tabular-nums">
              {sym} {feeNum.toFixed(2)}
            </p>
          </div>
          {isCustomer && (
            <div className="text-right">
              <p className="text-[11px] font-medium text-slate-500">Your Balance</p>
              <p className={`font-mono text-base font-bold tabular-nums ${canPayFromBalance ? 'text-emerald-700' : 'text-slate-800'}`}>
                {sym} {balanceNum.toFixed(2)}
              </p>
            </div>
          )}
        </div>

        <ul className="mt-4 space-y-1.5 text-xs text-slate-600">
          <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Join every verified trader&apos;s live room</li>
          <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Chat, raise hand, speak &amp; bargain directly</li>
          <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Confirm purchase requests &amp; place orders</li>
        </ul>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {feedback && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            {feedback}
          </div>
        )}

        <div className="mt-5 space-y-2.5">
          {!user ? (
            <button
              onClick={() => {
                onClose();
                navigate('/login');
              }}
              className="w-full rounded-xl bg-violet-950 py-3 text-xs font-semibold text-white hover:bg-violet-800 transition-colors"
            >
              Sign In / Create Customer Account
            </button>
          ) : canPayFromBalance ? (
            <button
              onClick={() => void handleActivateFromBalance()}
              disabled={busy}
              className="w-full rounded-xl bg-emerald-600 py-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
            >
              {busy ? 'Activating...' : `Activate Now from Balance (${sym} ${feeNum.toFixed(2)})`}
            </button>
          ) : (
            <button
              onClick={() => {
                onClose();
                navigate('/wallet');
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
            >
              <Wallet className="h-4 w-4" />
              Fund Balance to Activate ({sym} {Math.max(0, feeNum - balanceNum).toFixed(2)} more needed)
            </button>
          )}

          {isCustomer && !canPayFromBalance && (
            <button
              onClick={() => void handlePayOnline()}
              disabled={busy}
              className="w-full rounded-xl border border-violet-200 bg-violet-50 py-2.5 text-xs font-semibold text-violet-950 hover:bg-violet-100 disabled:opacity-60 transition-colors"
            >
              {busy ? 'Opening Paystack...' : `Pay ${sym} ${feeNum.toFixed(2)} via MoMo / Card (Paystack)`}
            </button>
          )}

          {checkoutUrl && (
            <div className="flex flex-wrap gap-2">
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-violet-950 py-2.5 text-xs font-semibold text-white hover:bg-violet-800"
              >
                Open Paystack <ExternalLink className="h-3 w-3" />
              </a>
              {checkoutRef && (
                <button
                  onClick={() => void verifyActivationRef(checkoutRef)}
                  disabled={busy}
                  className="rounded-xl border border-violet-300 bg-white px-4 py-2.5 text-xs font-semibold text-violet-900 hover:bg-violet-50"
                >
                  Verify
                </button>
              )}
            </div>
          )}

          <button
            onClick={() => {
              if (onPreviewInstead) onPreviewInstead();
              onClose();
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Eye className="h-3.5 w-3.5" />
            {previewButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
