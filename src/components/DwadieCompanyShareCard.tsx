import { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Gift,
  Globe,
  Headphones,
  MapPin,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { navigate } from '../lib/router.ts';
import { QrCodeCard } from './QrCodeCard.tsx';
import { DwadieGhanaLogo } from './DwadieGhanaBrand.tsx';
import { PWAInstallButton } from './PWAControls.tsx';
import { CustomerCareContactCard } from './CustomerCareContactCard.tsx';

interface DwadieCompanyShareCardProps {
  accountType: 'CUSTOMER' | 'TRADER';
  referralCode?: string | null;
  currencySymbol?: string;
  rewardAmount?: string | number | null;
}

export function DwadieCompanyShareCard({
  accountType,
  referralCode,
  currencySymbol = 'GH₵',
  rewardAmount,
}: DwadieCompanyShareCardProps) {
  const { settings } = useAuth();
  const [copiedKey, setCopiedKey] = useState<'link' | 'code' | null>(null);
  const [qrMode, setQrMode] = useState<'install' | 'referral'>('install');

  const brandName = settings?.brandName || 'Dwadie';
  const tagline = settings?.tagline || 'Trade. Connect. Discover.';

  const origin = useMemo(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      if (host === 'dwadiegh.com' || host === 'www.dwadiegh.com') {
        return window.location.origin;
      }
    }
    return 'https://dwadiegh.com';
  }, []);

  const cleanCode = (referralCode || '').trim();
  const registerMode = accountType === 'TRADER' ? 'register-trader' : 'register-customer';
  const referralUrl = cleanCode
    ? `${origin}/login?mode=${registerMode}&ref=${encodeURIComponent(cleanCode)}`
    : `${origin}/login?mode=${registerMode}`;

  const activeQrUrl = qrMode === 'referral' && cleanCode ? referralUrl : origin;
  const displayReward =
    rewardAmount !== undefined && rewardAmount !== null && String(rewardAmount).trim() !== ''
      ? Number(rewardAmount).toFixed(2)
      : accountType === 'TRADER'
        ? Number(settings?.traderReferralReward ?? 10).toFixed(2)
        : Number(settings?.customerReferralReward ?? 2).toFixed(2);

  const copyValue = async (text: string, key: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const whatsappShareText = cleanCode
    ? accountType === 'TRADER'
      ? `Sell live with me on ${brandName} Ghana! Use my referral code ${cleanCode} when registering your shop: ${referralUrl}`
      : `Shop live from verified Ghanaian traders on ${brandName}! Sign up with my referral link (${cleanCode}): ${referralUrl}`
    : `Discover ${brandName} Ghana Live Marketplace — open and install the app here: ${origin}`;

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(whatsappShareText)}`;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      {/* Header Bar */}
      <div className="relative bg-gradient-to-r from-[#07193f] via-[#102c6c] to-[#07193f] px-5 py-4 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <DwadieGhanaLogo dark />
            <div className="hidden sm:block border-l border-white/20 pl-3">
              <p className="text-xs font-bold text-[#f5c418]">{tagline}</p>
              <p className="text-[11px] text-blue-100">Official Live Commerce &amp; Controlled Delivery Marketplace</p>
            </div>
          </div>
          <PWAInstallButton compact />
        </div>
        <div className="absolute bottom-0 left-0 right-0 flex h-1">
          <span className="h-full w-1/3 bg-[#CE1126]" />
          <span className="h-full w-1/3 bg-[#FCD116]" />
          <span className="h-full w-1/3 bg-[#006B3F]" />
        </div>
      </div>

      {/* Body */}
      <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12">
        {/* Column 1: Dwadie Company Details */}
        <div className="lg:col-span-5 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-[#07193f] flex items-center gap-1.5">
            <Building2 className="h-4 w-4 text-[#07193f]" />
            About {brandName} Ghana
          </h3>
          <p className="text-xs leading-relaxed text-slate-600">
            <strong>{brandName} Ghana Live Marketplace</strong> connects verified local traders and shoppers through real-time video shopping rooms, secure Paystack MoMo &amp; card payments, and PIN-protected delivery &amp; collection points across Ghana.
          </p>

          <ul className="space-y-2 text-xs text-slate-700">
            <li className="flex items-start gap-2">
              <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
              <span className="break-all">
                Official Site: <strong className="font-mono text-[#07193f]">{origin}</strong>
              </span>
            </li>
            <li className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>Verified traders, closed-loop store credit &amp; PIN-verified pickup release</span>
            </li>
            <li className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>In-person support at active Dwadie Collection Centres &amp; Delivery Points</span>
            </li>
            <li className="flex items-start gap-2">
              <Headphones className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#07193f]" />
              <span>
                Policies:{' '}
                <button type="button" onClick={() => navigate('/support')} className="font-semibold text-blue-700 hover:underline">
                  Help &amp; Support
                </button>
                {' · '}
                <button type="button" onClick={() => navigate('/privacy')} className="font-semibold text-blue-700 hover:underline">
                  Privacy
                </button>
                {' · '}
                <button type="button" onClick={() => navigate('/terms')} className="font-semibold text-blue-700 hover:underline">
                  Terms
                </button>
              </span>
            </li>
          </ul>
        </div>

        {/* Column 2: Referral Link & Rewards */}
        <div className="lg:col-span-4 space-y-3 lg:border-l lg:border-slate-100 lg:pl-6">
          <h3 className="font-display text-sm font-extrabold text-[#07193f] flex items-center gap-1.5">
            <Gift className="h-4 w-4 text-amber-500" />
            Invite &amp; Earn ({currencySymbol} {displayReward} reward)
          </h3>
          <p className="text-xs text-slate-600">
            {accountType === 'TRADER'
              ? `Share your link with fellow market sellers. You earn ${currencySymbol} ${displayReward} when a referred trader joins and gets active.`
              : `Invite friends and family to shop live on ${brandName}. Earn ${currencySymbol} ${displayReward} when a referred shopper activates.`}
          </p>

          {cleanCode ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Your Referral Code</p>
                  <p className="font-mono text-sm font-extrabold text-[#07193f]">{cleanCode}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue(cleanCode, 'code')}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#07193f] hover:bg-amber-100"
                >
                  {copiedKey === 'code' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'code' ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Referral Link</p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-700 break-all">{referralUrl}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyValue(referralUrl, 'link')}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#07193f] px-3 py-2 text-xs font-bold text-white hover:bg-[#102a63] min-h-[38px]"
                >
                  {copiedKey === 'link' ? <Check className="h-3.5 w-3.5 text-[#f5c418]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'link' ? 'Link Copied' : 'Copy Referral Link'}
                </button>
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#066e5e] px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 min-h-[38px]"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Share on WhatsApp
                </a>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
              Your personal referral link will appear here once your profile finishes loading.
            </p>
          )}
        </div>

        {/* Column 3: Scan QR Code to Install App (or Share Referral) */}
        <div className="lg:col-span-3 flex flex-col items-center justify-center gap-2.5 lg:border-l lg:border-slate-100 lg:pl-6">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setQrMode('install')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors ${
                qrMode === 'install' ? 'bg-[#07193f] text-white' : 'text-slate-600 hover:text-[#07193f]'
              }`}
            >
              <Smartphone className="h-3 w-3" />
              Install App
            </button>
            {cleanCode && (
              <button
                type="button"
                onClick={() => setQrMode('referral')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors ${
                  qrMode === 'referral' ? 'bg-[#07193f] text-white' : 'text-slate-600 hover:text-[#07193f]'
                }`}
              >
                <QrCode className="h-3 w-3" />
                My Referral
              </button>
            )}
          </div>

          <QrCodeCard
            value={activeQrUrl}
            size={132}
            label={qrMode === 'referral' ? 'Scan to join with my referral' : `Scan to install ${brandName} app`}
            fileName={qrMode === 'referral' ? `dwadie-referral-${cleanCode}.png` : 'dwadie-install-qr.png'}
            showDownload
          />
        </div>
      </div>

      <CustomerCareContactCard variant="compact" />
    </section>
  );
}
