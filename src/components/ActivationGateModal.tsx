import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { getGhanaGpsRegionHint, normalizeGhanaPostGps } from '../lib/ghanaGps.ts';
import {
  isSafePaystackUrl,
  openPaystackInlineCheckout,
  verifyPaystackReference,
  type PaystackInitInfo,
} from '../lib/paystack.ts';
import { DynamicLocationSelect } from './DynamicLocationSelect.tsx';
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
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [localVerified, setLocalVerified] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [checkoutRef, setCheckoutRef] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [areaId, setAreaId] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [ghanaPostGps, setGhanaPostGps] = useState('');
  const [gpsLat, setGpsLat] = useState<number | null>(null);
  const [gpsLng, setGpsLng] = useState<number | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);
  const [areaCovered, setAreaCovered] = useState(true);
  const [dpPreview, setDpPreview] = useState('');
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);

  const otpRequired = Boolean(settings?.otpVerificationRequired);
  const feeEnabled = Boolean(settings?.customerActivationFeeEnabled);
  const hasSavedLocation = Boolean(user?.customerProfile?.areaId);
  const hasSavedWhatsApp = Boolean(user?.whatsappNumber || user?.phone);
  const isWhatsAppVerified = !otpRequired || localVerified;
  const hasStep1Done = detailsConfirmed || (hasSavedLocation && hasSavedWhatsApp && !editingDetails);
  const readyForPayment = hasStep1Done && isWhatsAppVerified && !editingDetails;
  const activeCustomerStep: 1 | 2 | 3 = !hasStep1Done || editingDetails ? 1 : !isWhatsAppVerified ? 2 : 3;
  const gpsRegionHint = getGhanaGpsRegionHint(ghanaPostGps);

  useEffect(() => {
    if (!open || !user) return;
    setWhatsappNumber(user.whatsappNumber || user.phone || '');
    setAreaId(user.customerProfile?.areaId || '');
    setStreetAddress(user.customerProfile?.streetAddress || '');
    setGhanaPostGps(user.customerProfile?.ghanaPostGps || '');
    setGpsLat(user.customerProfile?.gpsLat ?? null);
    setGpsLng(user.customerProfile?.gpsLng ?? null);
    setAreaCovered(user.customerProfile?.locationCovered ?? true);
    setDpPreview(
      user.defaultDeliveryPoint
        ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
        : '',
    );
    setLocalVerified(Boolean(user.whatsappVerified));
    setDetailsConfirmed(false);
    setEditingDetails(!(user.customerProfile?.areaId && (user.whatsappNumber || user.phone)));
    setOtpCode('');
    setOtpSentTo(null);
    setError('');
    setFeedback('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.userId]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [otpCooldown]);

  if (!open) return null;

  const sym = settings?.currencySymbol || 'GH₵';
  const feeNum = Number(activationFee ?? settings?.customerActivationFee ?? '5.00');
  const balanceNum = Number(user?.customerProfile?.walletBalance ?? '0.00');
  const isCustomer = user?.role === 'CUSTOMER';
  const canPayFromBalance = isCustomer && balanceNum >= feeNum;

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
        setError(data.error || 'Could not send the SMS verification code.');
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

  const handleCaptureDeviceGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Location services are not available in this browser.');
      return;
    }
    setError('');
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLat(Number(pos.coords.latitude.toFixed(6)));
        setGpsLng(Number(pos.coords.longitude.toFixed(6)));
        setFeedback('Device GPS coordinates captured for Ghana delivery routing.');
        setCapturingGps(false);
      },
      (geoErr) => {
        setError(geoErr.message || 'Could not access your GPS location.');
        setCapturingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!whatsappNumber.trim()) {
      setError('Please enter your phone number.');
      return;
    }
    if (!areaId) {
      setError('Please select your Country, Region, City, and Area.');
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
          ghanaPostGps: ghanaPostGps.trim() ? normalizeGhanaPostGps(ghanaPostGps) : undefined,
          gpsLat: gpsLat ?? undefined,
          gpsLng: gpsLng ?? undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        whatsappNumber?: string;
        whatsappVerified?: boolean;
        otpVerificationRequired?: boolean;
        ghanaPostGps?: string | null;
        specialDeliveryNotice?: string | null;
        location?: { area: string; city: string; covered: boolean; deliveryPoint?: { name: string; deliveryCode: string } | null };
      };
      if (!res.ok) {
        setError(data.error || 'Could not save your location and phone number.');
        return;
      }
      const savedNumber = data.whatsappNumber || whatsappNumber.trim();
      setWhatsappNumber(savedNumber);
      if (data.ghanaPostGps) setGhanaPostGps(data.ghanaPostGps);
      setLocalVerified(Boolean(data.whatsappVerified));
      setDetailsConfirmed(true);
      setEditingDetails(false);
      await refreshAuth();

      const skipOtp = data.whatsappVerified || data.otpVerificationRequired === false || !otpRequired;
      if (skipOtp) {
        if (data.specialDeliveryNotice) {
          setFeedback(data.specialDeliveryNotice);
        } else if (data.location?.deliveryPoint) {
          setFeedback(
            `Details saved! Assigned Delivery Point: ${data.location.deliveryPoint.name} (${data.location.deliveryPoint.deliveryCode}).`,
          );
        } else {
          setFeedback('Location and phone number saved.');
        }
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
      setError('Enter the 6-digit SMS code sent to your phone.');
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
      setFeedback(`Phone number ${data.whatsappNumber || whatsappNumber} verified via SMS! Complete your one-time activation fee below.`);
      await refreshAuth();
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleActivateFromBalance = async () => {
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/wallet/pay-activation', { method: 'POST' });
      const data = (await res.json()) as { error?: string; code?: string; balance?: string };
      if (!res.ok) {
        if (data.code === 'ACTIVATION_DETAILS_REQUIRED') {
          setEditingDetails(true);
          setDetailsConfirmed(false);
        } else if (data.code === 'WHATSAPP_VERIFICATION_REQUIRED') {
          setLocalVerified(false);
        }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm overflow-y-auto">
      <div className="relative my-auto w-full max-w-lg rounded-3xl border border-violet-200/20 bg-white p-6 text-slate-900 shadow-2xl sm:p-7 max-h-[92vh] overflow-y-auto">
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#07193f] text-[#f5c418]">
          <Lock className="h-6 w-6" />
        </div>

        <h2 className="mt-4 font-display text-xl font-extrabold tracking-tight text-[#07193f]">
          {!user
            ? contextLabel
              ? `Join ${contextLabel}`
              : 'Register to Join Live Markets'
            : contextLabel
              ? `Activate Account to Join ${contextLabel}`
              : 'Account Activation'}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
          {!user
            ? otpRequired
              ? 'Watch and hear live sessions freely anytime. To join the conversation, bargain, and buy: register, verify your phone number with a 6-digit SMS code, then continue.'
              : 'Watch and hear live sessions freely anytime. Register your free account to join the conversation, bargain, and order directly.'
            : feeEnabled
              ? otpRequired
                ? 'Complete activation in 3 quick steps: confirm your location & phone number, verify the 6-digit SMS code, then pay the one-time activation fee.'
                : 'Save your delivery location & phone number, then pay the one-time activation fee below.'
              : 'Confirm your delivery location and phone number to continue shopping.'}
        </p>

        {/* Step clarity indicator */}
        {!user ? (
          <div className={`mt-4 grid gap-2 text-[11px] ${feeEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div className="rounded-xl border border-[#07193f]/20 bg-[#eef3fb] px-3 py-2 font-semibold text-[#07193f]">
              {feeEnabled ? '1. Register Account' : 'Create Your Free Account to Join Live'}
            </div>
            {feeEnabled && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-500">
                2. {otpRequired ? 'Verify & Activate' : 'Activate'} ({sym} {feeNum.toFixed(2)})
              </div>
            )}
          </div>
        ) : (
          <div className={`mt-4 grid gap-2 text-[11px] ${otpRequired && feeEnabled ? 'grid-cols-3' : otpRequired || feeEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div
              className={`rounded-xl border px-2.5 py-2 font-semibold leading-snug ${
                activeCustomerStep > 1
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-[#07193f]/25 bg-[#eef3fb] text-[#07193f]'
              }`}
            >
              1. Location &amp; Number
            </div>
            {otpRequired && (
              <div
                className={`rounded-xl border px-2.5 py-2 font-semibold leading-snug ${
                  activeCustomerStep > 2
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : activeCustomerStep === 2
                      ? 'border-[#07193f]/25 bg-[#eef3fb] text-[#07193f]'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                {localVerified ? '2. SMS Verified' : '2. Verify SMS'}
              </div>
            )}
            {feeEnabled && (
              <div
                className={`rounded-xl border px-2.5 py-2 font-semibold leading-snug ${
                  readyForPayment
                    ? 'border-[#07193f]/25 bg-[#eef3fb] text-[#07193f]'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                {otpRequired ? '3' : '2'}. Pay ({sym} {feeNum.toFixed(2)})
              </div>
            )}
          </div>
        )}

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

        {!user ? (
          <div className="mt-5 space-y-2.5">
            <ul className="mb-3 space-y-1.5 text-xs text-slate-600">
              <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Join every verified trader&apos;s live room</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Chat, raise hand, speak &amp; bargain directly</li>
              <li className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Get Delivery Point or Special Delivery updates via SMS</li>
            </ul>
            <button
              onClick={() => {
                onClose();
                navigate('/login?mode=register-customer&reason=join-live');
              }}
              className="w-full rounded-xl bg-[#f5c418] py-3 text-xs font-extrabold text-[#07193f] hover:bg-amber-300 transition-colors"
            >
              Register to Join Free
            </button>
            <button
              onClick={() => {
                onClose();
                navigate('/login');
              }}
              className="w-full rounded-xl bg-[#07193f] py-2.5 text-xs font-semibold text-white hover:bg-[#12337d] transition-colors"
            >
              Already Registered? Sign In
            </button>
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
        ) : (
          <div className="mt-5 space-y-4">
            {/* Step 1: Location & WhatsApp Number */}
            {isCustomer && activeCustomerStep === 1 && (
              <form onSubmit={handleSaveDetails} className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-bold text-[#07193f] flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#07193f]" />
                  Step 1 — Your Delivery Location &amp; Phone Number
                </p>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">{otpRequired ? 'Phone Number (SMS)' : 'Phone Number'}</label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="tel"
                      required
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      placeholder="+233 24 000 0000"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm focus:border-[#07193f] focus:outline-none"
                    />
                  </div>
                  {otpRequired && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      We&apos;ll send a 6-digit SMS verification code to this phone number before payment.
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Your Location</label>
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
                      <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
                        Assigned Delivery Point: {dpPreview}
                      </p>
                    ) : (
                      <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-900">
                        <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>
                          <strong>Special Delivery Notice:</strong> Your area does not yet have a registered Delivery Point, so orders will kindly use Special Delivery. Our office will soon provide a Delivery Point and you can update your location anytime.
                        </span>
                      </div>
                    )
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Street / Residential Address (optional)</label>
                  <input
                    type="text"
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="House 8, Ring Road Lane"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#07193f] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-700">GhanaPost GPS Address (optional)</label>
                    <button
                      type="button"
                      onClick={handleCaptureDeviceGps}
                      disabled={capturingGps}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#07193f] hover:bg-slate-100 disabled:opacity-60"
                    >
                      <Navigation className="h-3 w-3" />
                      {capturingGps ? 'Locating...' : 'Use My GPS'}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={ghanaPostGps}
                    onChange={(e) => setGhanaPostGps(e.target.value.toUpperCase())}
                    placeholder="GA-183-8164"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase focus:border-[#07193f] focus:outline-none"
                  />
                  {(gpsRegionHint || (gpsLat !== null && gpsLng !== null)) && (
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      {gpsRegionHint && <span className="text-slate-500">{gpsRegionHint}</span>}
                      {gpsLat !== null && gpsLng !== null && (
                        <span className="font-mono font-semibold text-emerald-700">
                          Pin: {gpsLat.toFixed(4)}, {gpsLng.toFixed(4)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={detailsBusy || otpSending}
                  className="w-full rounded-xl bg-[#07193f] py-2.5 text-xs font-bold text-white hover:bg-[#12337d] disabled:opacity-60 transition-colors"
                >
                  {detailsBusy || otpSending
                    ? otpRequired
                      ? 'Saving & Sending Code...'
                      : 'Saving Details...'
                    : otpRequired
                      ? 'Save & Send SMS Verification Code'
                      : feeEnabled
                        ? 'Save & Continue to Payment'
                        : 'Save & Continue'}
                </button>
              </form>
            )}

            {/* Step 2: Mandatory SMS 6-Digit Code Verification */}
            {isCustomer && activeCustomerStep === 2 && (
              <div className="space-y-3 rounded-2xl border border-emerald-200/90 bg-emerald-50/50 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#07193f] flex items-center gap-1.5">
                      <MessageCircle className="h-4 w-4 text-[#066e5e]" />
                      Step 2 — Verify Your Phone Number (SMS)
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                      Enter the 6-digit activation code sent to{' '}
                      <strong className="font-mono text-[#07193f]">{otpSentTo || user.whatsappNumber || user.phone || whatsappNumber}</strong>{' '}
                      before paying the one-time activation fee.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingDetails(true)}
                    className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Change
                  </button>
                </div>

                {!otpSentTo && (
                  <button
                    type="button"
                    disabled={otpSending || otpCooldown > 0}
                    onClick={() => {
                      setError('');
                      setFeedback('');
                      void sendWhatsAppOtp(user.whatsappNumber || user.phone || whatsappNumber);
                    }}
                    className="w-full rounded-xl bg-[#f5c418] py-3 text-xs font-extrabold text-[#07193f] hover:bg-amber-300 disabled:opacity-60 transition-colors"
                  >
                    {otpSending
                      ? 'Sending Verification Code...'
                      : otpCooldown > 0
                        ? `Wait ${otpCooldown}s to Resend Code`
                        : 'Send SMS Code to Activate'}
                  </button>
                )}

                <form onSubmit={handleVerifyOtp} className="space-y-2.5">
                  <div>
                    <label htmlFor="activation-whatsapp-otp" className="mb-1 block text-xs font-semibold text-slate-700">
                      6-Digit SMS Code
                    </label>
                    <input
                      id="activation-whatsapp-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[0.35em] text-[#07193f] focus:border-[#066e5e] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={otpVerifying || otpCode.length !== 6}
                    className="w-full rounded-xl bg-[#066e5e] py-2.5 text-xs font-bold text-white hover:bg-[#05584b] disabled:opacity-55 transition-colors"
                  >
                    {otpVerifying ? 'Verifying...' : 'Verify SMS Code'}
                  </button>
                </form>

                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span className="text-slate-500">Didn&apos;t receive the code?</span>
                  <button
                    type="button"
                    disabled={otpSending || otpCooldown > 0}
                    onClick={() => {
                      setError('');
                      setFeedback('');
                      void sendWhatsAppOtp(user.whatsappNumber || user.phone || whatsappNumber);
                    }}
                    className="font-semibold text-[#07193f] underline underline-offset-2 hover:text-[#12337d] disabled:opacity-50"
                  >
                    {otpSending
                      ? 'Sending...'
                      : otpCooldown > 0
                        ? `Resend in ${otpCooldown}s`
                        : otpSentTo
                          ? 'Resend SMS Code'
                          : 'Send SMS Code'}
                  </button>
                </div>
              </div>
            )}

            {/* Step 3: Payment (only after Location saved AND WhatsApp verified) */}
            {(!isCustomer || activeCustomerStep === 3) && (
              <>
                {isCustomer && (
                  <div className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        {localVerified ? 'Location & Phone Verified' : 'Location & Phone Saved'}
                      </p>
                      <p className="truncate text-[11px] text-emerald-900">
                        Phone: <strong className="font-mono">{user.whatsappNumber || user.phone || whatsappNumber}</strong>
                        {localVerified ? ' (Verified)' : ''}
                      </p>
                      <p className="truncate text-[11px] text-emerald-900">
                        Delivery:{' '}
                        <strong>
                          {user.defaultDeliveryPoint?.name
                            ? `${user.defaultDeliveryPoint.name} (${user.defaultDeliveryPoint.deliveryCode})`
                            : 'Special Delivery (area not yet covered)'}
                        </strong>
                        {(user.customerProfile?.ghanaPostGps || ghanaPostGps)
                          ? ` · ${user.customerProfile?.ghanaPostGps || ghanaPostGps}`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingDetails(true)}
                      className="shrink-0 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      Edit
                    </button>
                  </div>
                )}

                {feeEnabled ? (
                  <>
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-violet-100 bg-violet-50/70 px-4 py-3.5">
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

                    <div className="space-y-2.5">
                      {canPayFromBalance ? (
                        <button
                          onClick={() => void handleActivateFromBalance()}
                          disabled={busy}
                          className="w-full min-h-[44px] rounded-xl bg-emerald-600 px-4 py-3 text-xs font-semibold leading-snug text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                        >
                          {busy ? 'Activating...' : `Activate Now from Balance (${sym} ${feeNum.toFixed(2)})`}
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            onClose();
                            navigate('/wallet');
                          }}
                          className="inline-flex w-full min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-3 text-center text-xs font-semibold leading-snug text-white hover:bg-emerald-700 transition-colors"
                        >
                          <Wallet className="h-4 w-4 shrink-0" />
                          <span>Fund Balance to Activate ({sym} {Math.max(0, feeNum - balanceNum).toFixed(2)} more needed)</span>
                        </button>
                      )}

                      {isCustomer && !canPayFromBalance && (
                        <button
                          onClick={() => void handlePayOnline()}
                          disabled={busy}
                          className="w-full min-h-[44px] rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-center text-xs font-semibold leading-snug text-violet-950 hover:bg-violet-100 disabled:opacity-60 transition-colors"
                        >
                          {busy ? 'Opening Paystack...' : `Pay ${sym} ${feeNum.toFixed(2)} via MoMo / Card (Paystack)`}
                        </button>
                      )}

                      {checkoutUrl && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <a
                            href={checkoutUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex w-full min-h-[42px] items-center justify-center gap-1 rounded-xl bg-violet-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-800"
                          >
                            Open Paystack <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                          {checkoutRef && (
                            <button
                              onClick={() => void verifyActivationRef(checkoutRef)}
                              disabled={busy}
                              className="w-full min-h-[42px] rounded-xl border border-violet-300 bg-white px-4 py-2.5 text-xs font-semibold text-violet-900 hover:bg-violet-50"
                            >
                              Verify
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onActivated?.();
                      onClose();
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-[#07193f] px-4 py-3 text-xs font-bold text-white hover:bg-[#12337d] transition-colors"
                  >
                    Continue to Live Market
                  </button>
                )}
              </>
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
        )}
      </div>
    </div>
  );
}
