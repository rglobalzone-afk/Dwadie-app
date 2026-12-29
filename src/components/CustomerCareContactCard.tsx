import { useEffect, useState } from 'react';
import { Building2, Clock, Headphones, Mail, MessageCircle, Phone } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { buildWhatsAppUrl } from '../lib/whatsapp.ts';
import { PWAInstallButton } from './PWAControls.tsx';
import type { CustomerCareContact } from '../types.ts';

function sanitizeTelHref(phone: string): string | null {
  const cleaned = phone.trim().replace(/[^\d+]/g, '');
  if (cleaned.length < 6) return null;
  return `tel:${cleaned}`;
}

function sanitizeMailHref(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes('@') || /\s/.test(trimmed)) return null;
  return `mailto:${trimmed}`;
}

export function hasAnyCustomerCareInfo(contact?: CustomerCareContact | null): boolean {
  if (!contact) return false;
  return Boolean(
    contact.whatsapp?.trim() ||
      contact.phone?.trim() ||
      contact.email?.trim() ||
      contact.officeAddress?.trim(),
  );
}

interface CustomerCareContactCardProps {
  variant?: 'full' | 'compact';
  contactOverride?: CustomerCareContact | null;
  showInstallApp?: boolean;
}

export function CustomerCareContactCard({
  variant = 'full',
  contactOverride,
  showInstallApp = false,
}: CustomerCareContactCardProps) {
  const { settings, customerCare } = useAuth();
  const [liveContact, setLiveContact] = useState<CustomerCareContact | null>(null);
  const brand = settings?.brandName || 'Dwadie';

  useEffect(() => {
    if (contactOverride !== undefined) return;
    let active = true;
    fetch('/api/support/contact', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { customerCare?: CustomerCareContact } | null) => {
        if (active && data?.customerCare) {
          setLiveContact(data.customerCare);
        }
      })
      .catch(() => {
        // Keep context fallback silently
      });
    return () => {
      active = false;
    };
  }, [contactOverride]);

  const contact = contactOverride ?? liveContact ?? customerCare ?? settings?.customerCare;

  const waUrl = contact?.whatsapp
    ? buildWhatsAppUrl(contact.whatsapp, `Hello ${brand} Customer Care, I need assistance.`)
    : null;
  const telHref = contact?.phone ? sanitizeTelHref(contact.phone) : null;
  const mailHref = contact?.email ? sanitizeMailHref(contact.email) : null;
  const address = contact?.officeAddress?.trim() || '';
  const hours = contact?.officeHours?.trim() || '';
  const hasAny = hasAnyCustomerCareInfo(contact);

  if (!hasAny) {
    if (variant === 'compact') return null;
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center">
        <Headphones className="mx-auto h-6 w-6 text-slate-400" />
        <p className="mt-2 text-xs font-semibold text-slate-700">
          Customer care contact details will appear here once published by the Head Admin.
        </p>
        <p className="mt-1 text-[11px] text-slate-500">
          In the meantime, please visit your assigned Dwadie Delivery Point or Collection Centre for assistance.
        </p>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div className="border-t border-slate-100 bg-[#f8fafc] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#07193f]">
            <Headphones className="h-4 w-4 text-[#07193f]" />
            {brand} Customer Care &amp; Head Office
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            {hours && (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {hours}
              </span>
            )}
            {showInstallApp && <PWAInstallButton compact />}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          {contact?.whatsapp?.trim() && (
            <a
              href={waUrl || '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-slate-800 hover:bg-emerald-50/70 transition-colors"
            >
              <MessageCircle className="h-4 w-4 shrink-0 text-[#066e5e]" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">WhatsApp</p>
                <p className="truncate font-semibold text-[#07193f]">{contact.whatsapp}</p>
              </div>
            </a>
          )}

          {contact?.phone?.trim() && (
            <a
              href={telHref || '#'}
              className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-800 hover:bg-slate-50 transition-colors"
            >
              <Phone className="h-4 w-4 shrink-0 text-[#07193f]" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Telephone</p>
                <p className="truncate font-semibold text-[#07193f]">{contact.phone}</p>
              </div>
            </a>
          )}

          {contact?.email?.trim() && (
            <a
              href={mailHref || '#'}
              className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-800 hover:bg-slate-50 transition-colors"
            >
              <Mail className="h-4 w-4 shrink-0 text-blue-700" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Email</p>
                <p className="truncate font-semibold text-[#07193f]">{contact.email}</p>
              </div>
            </a>
          )}

          {address && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2.5 text-slate-800 sm:col-span-2 lg:col-span-1">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Head Office</p>
                <p className="text-[11px] leading-snug font-medium text-[#07193f] whitespace-pre-line break-words">{address}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {contact?.whatsapp?.trim() && (
          <a
            href={waUrl || '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 hover:bg-emerald-50 transition-colors"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#066e5e] text-white">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#066e5e]">WhatsApp Support</p>
              <p className="mt-0.5 text-sm font-bold text-[#07193f] break-all">{contact.whatsapp}</p>
              <p className="mt-1 text-[11px] text-emerald-800/80">Tap to start a chat</p>
            </div>
          </a>
        )}

        {contact?.phone?.trim() && (
          <a
            href={telHref || '#'}
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-[#eef3fb]/70 p-4 hover:bg-[#eef3fb] transition-colors"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#07193f] text-[#f5c418]">
              <Phone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#07193f]">Telephone</p>
              <p className="mt-0.5 text-sm font-bold text-[#07193f] break-all">{contact.phone}</p>
              <p className="mt-1 text-[11px] text-slate-500">Tap to call Customer Care</p>
            </div>
          </a>
        )}

        {contact?.email?.trim() && (
          <a
            href={mailHref || '#'}
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-[#eef3fb]/70 p-4 hover:bg-[#eef3fb] transition-colors"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white">
              <Mail className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-blue-900">Email</p>
              <p className="mt-0.5 text-sm font-bold text-[#07193f] break-all">{contact.email}</p>
              <p className="mt-1 text-[11px] text-slate-500">Send us a message anytime</p>
            </div>
          </a>
        )}
      </div>

      {(address || hours) && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          {address && (
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f5c418] text-[#07193f]">
                <Building2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-amber-900">Company Head Office Address</p>
                <p className="mt-1 text-sm font-semibold text-[#07193f] whitespace-pre-line break-words">{address}</p>
              </div>
            </div>
          )}
          {hours && (
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 shrink-0 sm:pl-4">
              <Clock className="h-4 w-4 text-amber-700" />
              <span>{hours}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
