import { Building2, Headphones, Mail, MapPin, MessageCircle, Phone, ShieldCheck, Zap } from 'lucide-react';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { buildWhatsAppUrl } from '../lib/whatsapp.ts';
import { PWAInstallButton } from './PWAControls.tsx';

export function DwadieGhanaLogo({ dark = true }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f5c418] text-[#07193f] shadow-sm">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8h12l1 12H5L6 8Z" fill="#f5c418" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
          <path d="m12 12.2.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2.7-1.4Z" fill="#07193f" stroke="none" />
        </svg>
      </div>
      <div className="leading-none">
        <p className={`font-display text-lg font-extrabold tracking-tight ${dark ? 'text-white' : 'text-[#07193f]'}`}>
          DWADIE
        </p>
        <p className="mt-0.5 text-[10px] font-bold tracking-[0.26em] text-[#f5c418]">
          GHANA
        </p>
      </div>
    </div>
  );
}

export function GhanaFlagIcon({ className = 'h-3.5 w-[21px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 30 20"
      className={`${className} shrink-0 rounded-[2px] border border-slate-200/70`}
      role="img"
      aria-label="Flag of Ghana"
    >
      <rect width="30" height="6.67" y="0" fill="#CE1126" />
      <rect width="30" height="6.67" y="6.67" fill="#FCD116" />
      <rect width="30" height="6.67" y="13.33" fill="#006B3F" />
      <polygon
        points="15,6.8 15.83,9.34 18.5,9.34 16.34,10.91 17.16,13.45 15,11.88 12.84,13.45 13.66,10.91 11.5,9.34 14.17,9.34"
        fill="#000000"
      />
    </svg>
  );
}

export function GhanaFlagWave({ tagline, subline }: { tagline: string; subline?: string }) {
  return (
    <div className="relative mt-auto overflow-hidden pt-4">
      {/* Official horizontal Ghana Flag (Red top, Gold middle with centered Black Star, Green bottom) */}
      <svg
        viewBox="0 0 240 60"
        className="w-full h-auto block"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Flag of Ghana"
      >
        <path d="M0 10 C60 2, 120 18, 240 8 L240 24 C120 34, 60 18, 0 26 Z" fill="#CE1126" />
        <path d="M0 26 C60 18, 120 34, 240 24 L240 42 C120 52, 60 36, 0 44 Z" fill="#FCD116" />
        <path d="M0 44 C60 36, 120 52, 240 42 L240 60 L0 60 Z" fill="#006B3F" />
        <polygon
          points="120,27.5 122.1,34 128.9,34 123.4,38 125.5,44.5 120,40.5 114.5,44.5 116.6,38 111.1,34 117.9,34"
          fill="#000000"
        />
      </svg>
      <div className="px-4 pb-5 pt-2 text-center bg-gradient-to-b from-[#07193f] via-[#07193f] to-[#05122e]">
        <p className="font-display text-sm font-semibold italic leading-snug text-white">
          {tagline}
        </p>
        {subline && (
          <p className="mt-0.5 text-[11px] font-medium text-[#f5c418]">{subline}</p>
        )}
      </div>
    </div>
  );
}

export function DwadieGhanaHeroBanner({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#071b4a] via-[#12337d] to-[#081f54] text-white shadow-sm ${
        compact ? 'px-5 py-4 sm:px-7 sm:py-5' : 'px-6 py-5 sm:px-8 sm:py-6'
      }`}
    >
      <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#f5c418]/15 blur-2xl" />
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex h-1">
        <span className="h-full w-1/3 bg-[#CE1126]" />
        <span className="h-full w-1/3 bg-[#FCD116]" />
        <span className="h-full w-1/3 bg-[#006B3F]" />
      </div>

      <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              DWADIE
            </span>
            <span className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#f5c418]">
              GHANA
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm font-medium text-blue-100">
            Your Trusted Marketplace in Ghana
          </p>
          <p className="mt-2 inline-flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-wide text-[#f5c418]">
            <span>Buy</span>
            <span className="opacity-60">•</span>
            <span>Sell</span>
            <span className="opacity-60">•</span>
            <span>Connect</span>
            <span className="opacity-60">•</span>
            <span>Get it Today!</span>
          </p>
        </div>

        <div className="inline-flex w-fit max-w-full shrink-0 items-center gap-3 rounded-2xl bg-[#f5c418] px-4 py-2.5 sm:px-5 sm:py-3 text-[#07193f] shadow-md">
          <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-[#07193f] text-[#f5c418]">
            <Zap className="h-5 w-5" />
          </div>
          <div className="min-w-0 leading-tight">
            <p className="font-display text-sm font-extrabold uppercase tracking-tight">
              Same-Day Delivery
            </p>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#07193f]/80">
              Across Ghana
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DwadieTrustFooter({
  hideCustomerCareDetails = false,
  id,
}: {
  hideCustomerCareDetails?: boolean;
  id?: string;
} = {}) {
  const { settings, customerCare } = useAuth();
  const brand = settings?.brandName || 'Dwadie';
  const contact = customerCare ?? settings?.customerCare;
  const waUrl = contact?.whatsapp
    ? buildWhatsAppUrl(contact.whatsapp, `Hello ${brand} Customer Care, I need assistance.`)
    : null;
  const telClean = contact?.phone?.trim().replace(/[^\d+]/g, '') || '';
  const hasContact = Boolean(
    contact?.whatsapp?.trim() ||
      contact?.phone?.trim() ||
      contact?.email?.trim() ||
      contact?.officeAddress?.trim(),
  );

  return (
    <footer
      id={id ?? (!hideCustomerCareDetails ? 'customer-care' : undefined)}
      className="mt-8 w-full scroll-mt-20 overflow-x-clip border-t border-slate-200/80 bg-white pb-safe"
    >
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-3 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigate('/support')}
              className="inline-flex items-center gap-1.5 hover:text-[#07193f] transition-colors"
            >
              <Headphones className="h-4 w-4 text-[#07193f]" />
              Customer Care
            </button>
            <span className="inline-flex items-center gap-1.5">
              <GhanaFlagIcon />
              Local Marketplace
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="h-4 w-4 text-[#f5c418]" />
              Same-Day Delivery
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#066e5e]" />
              PIN-Protected Pickup
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <PWAInstallButton compact />
            <div className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-2xl bg-[#07193f] px-3.5 py-1.5 text-xs font-semibold text-white">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#f5c418]" />
              <span className="text-[#f5c418]">{brand}</span>
              <span className="text-slate-300">— Bringing Ghana Closer Together</span>
            </div>
          </div>
        </div>

        {!hideCustomerCareDetails && hasContact && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-700 break-words">
            {contact?.whatsapp?.trim() && (
              <a
                href={waUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-[#066e5e] hover:underline"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp: {contact.whatsapp}
              </a>
            )}
            {contact?.phone?.trim() && (
              <a
                href={telClean.length >= 6 ? `tel:${telClean}` : '#'}
                className="inline-flex items-center gap-1.5 font-semibold text-[#07193f] hover:underline"
              >
                <Phone className="h-3.5 w-3.5" />
                Tel: {contact.phone}
              </a>
            )}
            {contact?.email?.trim() && (
              <a
                href={`mailto:${contact.email.trim()}`}
                className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline"
              >
                <Mail className="h-3.5 w-3.5" />
                {contact.email}
              </a>
            )}
            {contact?.officeAddress?.trim() && (
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <Building2 className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>Head Office: {contact.officeAddress}</span>
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => navigate('/privacy')}
              className="hover:text-[#07193f] hover:underline whitespace-nowrap py-1"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => navigate('/terms')}
              className="hover:text-[#07193f] hover:underline whitespace-nowrap py-1"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => navigate('/support')}
              className="hover:text-[#07193f] hover:underline whitespace-nowrap py-1"
            >
              Help &amp; Support
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Closed-loop store credit · Physical goods marketplace
          </p>
        </div>
      </div>
    </footer>
  );
}
