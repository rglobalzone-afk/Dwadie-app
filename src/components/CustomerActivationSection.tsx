import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Lock,
  MapPin,
  MessageCircle,
  Phone,
  Truck,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import { DynamicLocationSelect } from './DynamicLocationSelect.tsx';
import { useAuth } from '../context/AuthContext.tsx';

interface CustomerActivationSectionProps {
  activationFee: string;
  onBackToDashboard: () => void;
  onActivated: () => void;
}

export function CustomerActivationSection({
  activationFee,
  onBackToDashboard,
  onActivated,
}: CustomerActivationSectionProps) {
  const { user, settings, refreshAuth } = useAuth();

  const [whatsappNumber, setWhatsappNumber] = useState(user?.whatsappNumber || user?.phone || '');
  const [areaId, setAreaId] = useState(user?.customerProfile?.areaId || '');
  const [streetAddress, setStreetAddress] = useState(user?.customerProfile?.streetAddress || '');
  const [areaCovered, setAreaCovered] = useState(user?.customerProfile?.locationCovered ?? true);
  const [dpPreview, setDpPreview] = useState(
    user?.defaultDeliveryPoint
      ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
      : '',
  );

  const [editingDetails, setEditingDetails] = useState(
    !(user?.customerProfile?.areaId && (user?.whatsappNumber || user?.phone)),
  );
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);
  const [localVerified, setLocalVerified] = useState(Boolean(user?.whatsappVerified));

  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpCooldown, setOtpCooldown] = useState(0);

  const [detailsBusy, setDetailsBusy] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [payBusy, setPayBusy] = useState(false);

  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [checkoutRef, setCheckoutRef] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setWhatsappNumber(user.whatsappNumber || user.phone || '');
    setAreaId(user.customerProfile?.areaId || '');
    setStreetAddress(user.customerProfile?.streetAddress || '');
    setAreaCovered(user.customerProfile?.locationCovered ?? true);
    setDpPreview(
      user.defaultDeliveryPoint
        ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
        : '',
    );
    setLocalVerified(Boolean(user.whatsappVerified));
  }, [user?.userId, user?.whatsappVerified, user?.customerProfile?.areaId]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  if (!user) return null;

  const sym = settings?.currencySymbol || 'GH₵';
  const feeNum = Number(activationFee || settings?.customerActivationFee || '5.00');
  const balanceNum = Number(user.customerProfile?.walletBalance ?? '0.00');
  const canPayFromBalance = balanceNum >= feeNum;
  const shortfall = Math.max(0, feeNum - balanceNum);

  const hasSavedLocation = Boolean(user.customerProfile?.areaId);
  const hasSavedWhatsApp = Boolean(user.whatsappNumber || user.phone);
  const hasStep1Done = detailsConfirmed || (hasSavedLocation && hasSavedWhatsApp && !editingDetails);
  const hasStep2Done = localVerified;

  const activeStep: 1 | 2 | 3 = !hasStep1Done || editingDetails ? 1 : !hasStep2Done ? 2 : 3;

  const savedWhatsAppLabel = otpSentTo || user.whatsappNumber || user.phone || whatsappNumber || 'Not set';
  const savedLocationLabel = user.defaultDeliveryPoint?.name
    ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
    : hasSavedLocation
      ? 'Special Delivery Area'
      : 'Not set';

  const sendWhatsAppOtp = async (targetNumber: string) => {
    setOtpSending(true);
    try {
      const res = await apiFetch('/api/auth/whatsapp/send-code', {
        method: 'POST',
        body: JSON.stringify({ whatsappNumber: targetNumber }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        whatsappNumber?: string;
        retryAfterSeconds?: number;
      };
      if (!res.ok) {
        if (data.retryAfterSeconds) setOtpCooldown(data.retryAfterSeconds);
        setError(data.error || 'Could not send the WhatsApp verification code.');
        return false;
      }
      setOtpSentTo(data.whatsappNumber || targetNumber);
      setOtpCooldown(data.retryAfterSeconds ?? 60);
      setFeedback(data.message || `A 6-digit verification code was sent to ${data.whatsappNumber || targetNumber}.`);
      return true;
    } finally {
      setOtpSending(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!whatsappNumber.trim()) {
      setError('Enter your WhatsApp phone number to continue.');
      return;
    }
    if (!areaId) {
      setError('Select your Country, Region, City, and Area to continue.');
      return;
    }
    setDetailsBusy(true);
    try {
      const res = await apiFetch('/api/customer/activation-details', {
        method: 'POST',
        body: JSON.stringify({
          whatsappNumber: whatsappNumber.trim(),
          areaId,
          streetAddress: streetAddress.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        whatsappNumber?: string;
        whatsappVerified?: boolean;
        specialDeliveryNotice?: string | null;
        location?: { area: string; city: string; covered: boolean; deliveryPoint?: { name: string; deliveryCode: string } | null };
      };
      if (!res.ok) {
        setError(data.error || 'Could not save your location and WhatsApp number.');
        return;
      }
      const savedNumber = data.whatsappNumber || whatsappNumber.trim();
      setWhatsappNumber(savedNumber);
      setLocalVerified(Boolean(data.whatsappVerified));
      setDetailsConfirmed(true);
      setEditingDetails(false);
      await refreshAuth();

      if (data.whatsappVerified) {
        setFeedback(
          data.specialDeliveryNotice ||
            (data.location?.deliveryPoint
              ? `Details saved. Assigned Delivery Point: ${data.location.deliveryPoint.name} (${data.location.deliveryPoint.deliveryCode}).`
              : 'Location and WhatsApp number saved. Ready for activation payment.'),
        );
      } else {
        await sendWhatsAppOtp(savedNumber);
      }
    } finally {
      setDetailsBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    const trimmed = otpCode.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Enter the 6-digit code sent to your WhatsApp.');
      return;
    }
    setOtpVerifying(true);
    try {
      const res = await apiFetch('/api/auth/whatsapp/verify-code', {
        method: 'POST',
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        verified?: boolean;
        whatsappNumber?: string;
      };
      if (!res.ok || !data.verified) {
        setError(data.error || 'Incorrect or expired verification code.');
        return;
      }
      setLocalVerified(true);
      setOtpCode('');
      setOtpSentTo(null);
      setFeedback(`WhatsApp number ${data.whatsappNumber || whatsappNumber} verified. Proceed to Step 3 below.`);
      await refreshAuth();
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleActivateFromBalance = async () => {
    setError('');
    setFeedback('');
    setPayBusy(true);
    try {
      const res = await apiFetch('/api/wallet/pay-activation', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; balance?: string };
      if (!res.ok) {
        if (data.code === 'ACTIVATION_DETAILS_REQUIRED') {
          setEditingDetails(true);
          setDetailsConfirmed(false);
        } else if (data.code === 'WHATSAPP_VERIFICATION_REQUIRED') {
          setLocalVerified(false);
        }
        setError(data.error || 'Could not activate from wallet balance.');
        return;
      }
      await refreshAuth();
      onActivated();
    } finally {
      setPayBusy(false);
    }
  };

  const verifyActivationRef = async (ref: string) => {
    setError('');
    setPayBusy(true);
    try {
      const { ok, data } = await verifyPaystackReference(ref);
      if (data.verified) {
        setCheckoutUrl(null);
        setCheckoutRef(null);
        await refreshAuth();
        onActivated();
      } else if (!ok) {
        setError(data.message || 'Could not verify payment.');
      } else {
        setFeedback(data.message || `Payment ${ref} is still ${data.status}.`);
      }
    } finally {
      setPayBusy(false);
    }
  };

  const handlePayOnline = async () => {
    setError('');
    setFeedback('');
    setCheckoutUrl(null);
    setCheckoutRef(null);
    setPayBusy(true);
    try {
      const res = await apiFetch('/api/payments/customer-activation', {
        method: 'POST',
        body: JSON.stringify({ channels: ['mobile_money', 'card'] }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        payment?: { paymentRef: string; status: string };
        paymentInit?: PaystackInitInfo;
      };
      if (!res.ok) {
        if (data.code === 'ACTIVATION_DETAILS_REQUIRED') {
          setEditingDetails(true);
          setDetailsConfirmed(false);
        } else if (data.code === 'WHATSAPP_VERIFICATION_REQUIRED') {
          setLocalVerified(false);
        }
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
            setFeedback(`Checkout closed for ${ref}. You can reopen checkout or verify below.`);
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
          setFeedback(`Payment ${ref} is ready. Open Paystack checkout below to pay with MoMo or Card.`);
        }
        return;
      }
      if (safeUrl) {
        setCheckoutRef(ref);
        setCheckoutUrl(safeUrl);
      }
      setFeedback(`Activation request ${ref} created (${data.payment?.status}). ${data.paymentInit?.note || ''}`);
    } finally {
      setPayBusy(false);
    }
  };

  const steps: Array<{
    num: 1 | 2 | 3;
    title: string;
    subtitle: string;
    done: boolean;
  }> = [
    { num: 1, title: '01. Location & WhatsApp', subtitle: hasStep1Done ? 'Completed' : 'Delivery details', done: hasStep1Done && !editingDetails },
    { num: 2, title: '02. Verify WhatsApp', subtitle: hasStep2Done ? 'Verified' : '6-digit code', done: hasStep2Done },
    { num: 3, title: '03. Activation Payment', subtitle: `${sym} ${feeNum.toFixed(2)} one-time`, done: false },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header & Breadcrumb */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1.5 max-w-2xl">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#07193f] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#07193f]">
            Account Activation
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Customer ID{' '}
            <span className="font-mono font-semibold text-[#07193f] tabular-nums">
              {user.customerProfile?.marketId || 'Pending'}
            </span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            One-time fee{' '}
            <span className="font-mono font-semibold text-[#07193f] tabular-nums">
              {sym} {feeNum.toFixed(2)}
            </span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            Wallet balance{' '}
            <span className="font-mono font-semibold text-[#07193f] tabular-nums">
              {sym} {balanceNum.toFixed(2)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/wallet')}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#07193f] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Wallet className="h-4 w-4 text-[#07193f]" />
          Manage Wallet
        </button>
      </div>

      {/* Horizontal 3-Step Progress Navigation */}
      <nav
        aria-label="Activation steps"
        className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 bg-white rounded-2xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        {steps.map((s) => {
          const isCurrent = activeStep === s.num;
          const canJumpToStep1 = s.num === 1;
          const clickable = canJumpToStep1 || (s.num === 2 && hasStep1Done);
          return (
            <button
              key={s.num}
              type="button"
              disabled={!clickable}
              onClick={() => {
                setError('');
                if (s.num === 1) {
                  setEditingDetails(true);
                } else if (s.num === 2 && hasStep1Done) {
                  setEditingDetails(false);
                }
              }}
              className={`flex items-center justify-between gap-3 px-5 py-4 text-left transition-colors disabled:cursor-default ${
                isCurrent ? 'bg-[#07193f] text-white' : s.done ? 'bg-emerald-50/60 text-[#07193f]' : 'bg-white text-slate-600'
              }`}
            >
              <div className="min-w-0">
                <p className={`text-xs font-bold whitespace-nowrap truncate ${isCurrent ? 'text-white' : 'text-[#07193f]'}`}>
                  {s.title}
                </p>
                <p className={`mt-0.5 text-[11px] tabular-nums ${isCurrent ? 'text-[#f5c418]' : s.done ? 'text-emerald-700' : 'text-slate-500'}`}>
                  {isCurrent ? 'Active step' : s.subtitle}
                </p>
              </div>
              {s.done && !isCurrent ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Completed" />
              ) : isCurrent ? (
                <span className="font-mono text-[11px] font-bold text-[#f5c418] shrink-0">0{s.num}/03</span>
              ) : (
                <span className="font-mono text-[11px] text-slate-400 shrink-0">0{s.num}/03</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Main Balanced Two-Column Activation Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left Column: Active Step Form */}
        <section className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {feedback && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
              {feedback}
            </div>
          )}

          {/* STEP 1: Delivery Location & WhatsApp Number */}
          {activeStep === 1 && (
            <form onSubmit={handleSaveDetails} className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="font-display text-lg font-bold text-[#07193f] flex items-center gap-2">
                  <MapPin className="h-5 w-5 text-[#07193f]" />
                  Step 1 — Confirm Delivery Location &amp; WhatsApp Number
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  We use your delivery location to assign the closest Delivery Point (or Special Delivery) and your WhatsApp number for order updates and Pickup PIN alerts.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label htmlFor="activation-whatsapp-number" className="mb-1.5 block text-xs font-semibold text-slate-800">
                    WhatsApp Phone Number
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      id="activation-whatsapp-number"
                      type="tel"
                      required
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      placeholder="+233 24 000 0000"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-sm text-[#07193f] focus:border-[#07193f] focus:outline-none"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Ghana (+233) and international WhatsApp numbers are accepted.
                  </p>
                </div>

                <div className="pt-1">
                  <p className="mb-2 text-xs font-semibold text-slate-800">Country, Region, City &amp; Area</p>
                  <DynamicLocationSelect
                    valueAreaId={areaId}
                    onChangeArea={(id, covered, dpName, dpCode) => {
                      setAreaId(id);
                      setAreaCovered(covered);
                      setDpPreview(dpName && dpCode ? `${dpName} (${dpCode})` : '');
                    }}
                  />
                  {areaId && (
                    areaCovered ? (
                      <p className="mt-2 text-xs font-medium text-emerald-700">
                        Assigned Delivery Point: {dpPreview}
                      </p>
                    ) : (
                      <div className="mt-2.5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-950">
                        <Truck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <span>
                          <strong>Special Delivery Area:</strong> There is no registered Delivery Point in this area yet, so orders will be arranged as Special Delivery. You can update your location anytime later.
                        </span>
                      </div>
                    )
                  )}
                </div>

                <div>
                  <label htmlFor="activation-street-address" className="mb-1.5 block text-xs font-semibold text-slate-800">
                    Street / Residential Address <span className="font-normal text-slate-500">(optional)</span>
                  </label>
                  <input
                    id="activation-street-address"
                    type="text"
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="House 8, Ring Road Lane"
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-[#07193f] focus:border-[#07193f] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                {hasSavedLocation && hasSavedWhatsApp ? (
                  <button
                    type="button"
                    onClick={() => setEditingDetails(false)}
                    className="text-xs font-semibold text-slate-600 hover:text-[#07193f]"
                  >
                    Cancel editing
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500">Step 1 of 3</span>
                )}
                <button
                  type="submit"
                  disabled={detailsBusy || otpSending}
                  className="inline-flex items-center justify-center rounded-xl bg-[#f5c418] px-6 py-3 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {detailsBusy || otpSending ? 'Saving & Sending Code...' : 'Save & Continue to Verification'}
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: Verify 6-Digit WhatsApp Code */}
          {activeStep === 2 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#07193f] flex items-center gap-2">
                    <MessageCircle className="h-5 w-5 text-[#066e5e]" />
                    Step 2 — Verify Your WhatsApp Number
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Verify{' '}
                    <span className="font-mono font-semibold text-[#07193f] tabular-nums">{savedWhatsAppLabel}</span>{' '}
                    with a 6-digit code before paying the one-time activation fee.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingDetails(true)}
                  className="text-xs font-semibold text-[#07193f] underline underline-offset-4 hover:text-violet-700 whitespace-nowrap"
                >
                  Change details
                </button>
              </div>

              {!otpSentTo && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#eef3fb] px-4 py-4">
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Tap the button to send a fresh 6-digit verification code to your WhatsApp number.
                  </p>
                  <button
                    type="button"
                    disabled={otpSending || otpCooldown > 0}
                    onClick={() => {
                      setError('');
                      setFeedback('');
                      void sendWhatsAppOtp(user.whatsappNumber || user.phone || whatsappNumber);
                    }}
                    className="shrink-0 rounded-xl bg-[#f5c418] px-5 py-2.5 text-xs font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {otpSending
                      ? 'Sending Code...'
                      : otpCooldown > 0
                        ? `Resend in ${otpCooldown}s`
                        : 'Send Verification Code'}
                  </button>
                </div>
              )}

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label htmlFor="page-activation-otp" className="mb-1.5 block text-xs font-semibold text-slate-800">
                    Enter 6-Digit WhatsApp Code
                  </label>
                  <input
                    id="page-activation-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="123456"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full max-w-xs rounded-xl border border-slate-300 bg-white px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.35em] text-[#07193f] focus:border-[#066e5e] focus:outline-none tabular-nums"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                  <button
                    type="button"
                    disabled={otpSending || otpCooldown > 0}
                    onClick={() => {
                      setError('');
                      setFeedback('');
                      void sendWhatsAppOtp(user.whatsappNumber || user.phone || whatsappNumber);
                    }}
                    className="text-xs font-semibold text-slate-600 underline underline-offset-4 hover:text-[#07193f] disabled:opacity-50"
                  >
                    {otpSending
                      ? 'Sending...'
                      : otpCooldown > 0
                        ? `Resend code in ${otpCooldown}s`
                        : 'Resend WhatsApp code'}
                  </button>

                  <button
                    type="submit"
                    disabled={otpVerifying || otpCode.length !== 6}
                    className="rounded-xl bg-[#066e5e] px-6 py-3 text-sm font-bold text-white hover:bg-[#05584b] disabled:opacity-55 transition-colors whitespace-nowrap"
                  >
                    {otpVerifying ? 'Verifying...' : 'Verify Code & Continue'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* STEP 3: One-Time Activation Payment */}
          {activeStep === 3 && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="font-display text-lg font-bold text-[#07193f] flex items-center gap-2">
                  <Lock className="h-5 w-5 text-[#07193f]" />
                  Step 3 — Complete One-Time Activation
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Your delivery location and WhatsApp number are verified. Pay the one-time activation fee below to permanently unlock live shopping and ordering.
                </p>
              </div>

              <div className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <span className="text-slate-600">One-Time Activation Fee</span>
                  <span className="font-mono text-lg font-extrabold text-[#07193f] tabular-nums">
                    {sym} {feeNum.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <span className="text-slate-600">Available Wallet Balance</span>
                  <span className={`font-mono font-bold tabular-nums ${canPayFromBalance ? 'text-emerald-700' : 'text-[#07193f]'}`}>
                    {sym} {balanceNum.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <span className="text-slate-600">Verified WhatsApp</span>
                  <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                    {savedWhatsAppLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <span className="text-slate-600">Delivery Location</span>
                  <span className="text-right text-xs font-semibold text-[#07193f]">
                    {savedLocationLabel}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-1">
                {canPayFromBalance ? (
                  <button
                    type="button"
                    onClick={() => void handleActivateFromBalance()}
                    disabled={payBusy}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#f5c418] px-6 py-3.5 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <Lock className="h-4 w-4" />
                    {payBusy ? 'Activating...' : `Activate Account Now (${sym} ${feeNum.toFixed(2)})`}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handlePayOnline()}
                      disabled={payBusy}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#f5c418] px-6 py-3.5 text-sm font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <Lock className="h-4 w-4" />
                      {payBusy ? 'Opening Paystack...' : `Activate & Pay ${sym} ${feeNum.toFixed(2)} (MoMo / Card)`}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/wallet')}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-xs font-bold text-[#07193f] hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <Wallet className="h-4 w-4" />
                      Top Up Wallet ({sym} {shortfall.toFixed(2)} needed)
                    </button>
                  </>
                )}
              </div>

              {checkoutUrl && (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                  <a
                    href={checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#102a63] whitespace-nowrap"
                  >
                    Open Paystack Checkout
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  {checkoutRef && (
                    <button
                      type="button"
                      onClick={() => void verifyActivationRef(checkoutRef)}
                      disabled={payBusy}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-[#07193f] hover:bg-slate-50 whitespace-nowrap"
                    >
                      I&apos;ve Paid — Verify Now
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
                <button
                  type="button"
                  onClick={() => setEditingDetails(true)}
                  className="font-semibold text-slate-600 hover:text-[#07193f]"
                >
                  Edit delivery location or number
                </button>
                <span className="text-slate-500">Step 3 of 3</span>
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Clean Account Summary & Benefits */}
        <aside className="lg:col-span-4 rounded-2xl bg-[#07193f] p-6 text-white space-y-5">
          <div>
            <p className="text-[11px] font-semibold text-[#f5c418]">Activation Summary</p>
            <h3 className="mt-1 font-display text-lg font-bold text-white">{user.fullName}</h3>
            <p className="mt-0.5 font-mono text-xs text-blue-200 tabular-nums">
              {user.customerProfile?.marketId || 'Market ID Pending'}
            </p>
          </div>

          <div className="space-y-3 border-t border-white/15 pt-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <span className="text-blue-200">Delivery Area</span>
              <span className="text-right font-semibold text-white">{savedLocationLabel}</span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="text-blue-200">WhatsApp</span>
              <span className="text-right font-mono font-semibold text-white tabular-nums">
                {savedWhatsAppLabel}
                {hasStep2Done ? ' (Verified)' : ''}
              </span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="text-blue-200">Activation Fee</span>
              <span className="text-right font-mono font-bold text-[#f5c418] tabular-nums">
                {sym} {feeNum.toFixed(2)} once
              </span>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-white/15 pt-4">
            <p className="text-xs font-bold text-white">Included after activation</p>
            <ul className="space-y-2 text-xs text-blue-100/90">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f5c418]" />
                <span>Join live market rooms with chat, voice, and video calls</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f5c418]" />
                <span>Bargain directly with verified traders across Ghana</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f5c418]" />
                <span>Receive WhatsApp order tracking and Pickup PIN alerts</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f5c418]" />
                <span>Keep your Activated Member tag permanently</span>
              </li>
            </ul>
          </div>

          <div className="border-t border-white/15 pt-4">
            <button
              type="button"
              onClick={() => navigate('/support')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200 hover:text-white transition-colors"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Need help activating? Contact Support
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
