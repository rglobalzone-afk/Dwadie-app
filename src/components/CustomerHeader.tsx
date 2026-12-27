import { LogOut, User, Wallet } from 'lucide-react';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { buildWhatsAppUrl } from '../lib/whatsapp.ts';
import { NotificationBoxButton } from './NotificationBoxButton.tsx';

export function CustomerHeader() {
  const { user, settings, logout } = useAuth();
  const brand = settings?.brandName || 'Dwadie';
  const sym = settings?.currencySymbol || 'GH₵';
  const balance = user?.customerProfile?.walletBalance ?? '0.00';
  const dashboardPath = !user
    ? '/login'
    : user.role === 'MAIN_HEAD_ADMIN'
      ? '/admin'
      : user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN'
        ? '/ops'
        : user.role === 'TRADER'
          ? '/trader'
          : '/account';

  return (
    <header className="sticky top-0 z-30 w-full overflow-x-clip border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-6 sm:px-6 lg:px-8">
        <button
          onClick={() => navigate('/?view=market')}
          className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-[#07193f] whitespace-nowrap shrink-0 transition-opacity hover:opacity-80"
        >
          {brand}
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button onClick={() => navigate('/?view=market')} className="hover:text-[#07193f] transition-colors whitespace-nowrap shrink-0">
            Market
          </button>
          <button onClick={() => navigate('/orders')} className="hover:text-[#07193f] transition-colors whitespace-nowrap shrink-0">
            Orders
          </button>
          <button
            onClick={() => navigate('/wallet')}
            className="inline-flex items-center gap-1.5 text-[#07193f] font-semibold hover:text-violet-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Wallet className="h-4 w-4 text-[#07193f]" />
            Balance
            {user?.role === 'CUSTOMER' && (
              <span className="font-mono text-xs text-emerald-700 tabular-nums">
                {sym} {Number(balance).toFixed(2)}
              </span>
            )}
          </button>
          {user && (
            <button onClick={() => navigate(dashboardPath)} className="hover:text-[#07193f] transition-colors whitespace-nowrap shrink-0">
              {user.role === 'TRADER' ? 'Trader Studio' : 'My Account'}
            </button>
          )}
          <button onClick={() => navigate('/support')} className="hover:text-[#07193f] transition-colors whitespace-nowrap shrink-0">
            Support
          </button>
        </nav>

        <div className="flex min-w-0 items-center justify-end gap-1.5 sm:gap-2 shrink-0">
          {user?.role === 'CUSTOMER' && (
            <button
              onClick={() => navigate('/wallet')}
              className="md:hidden inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-[#07193f] tabular-nums whitespace-nowrap shrink-0"
            >
              <Wallet className="h-3.5 w-3.5 text-[#07193f] shrink-0" />
              <span className="max-w-[82px] truncate">{sym} {Number(balance).toFixed(2)}</span>
            </button>
          )}
          {user ? (
            <>
              {(user.role === 'CUSTOMER' || user.role === 'TRADER') && (
                <NotificationBoxButton variant="header" />
              )}
              <button
                onClick={() => navigate(dashboardPath)}
                aria-label="Open account"
                className="inline-flex items-center gap-1 rounded-lg bg-[#07193f] px-2.5 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-[#102a63] transition-colors whitespace-nowrap shrink-0"
              >
                <User className="h-3.5 w-3.5 text-[#f5c418] shrink-0" />
                <span className="hidden sm:inline max-w-[120px] truncate">{user.fullName.split(' ')[0]}</span>
                <span className="hidden min-[430px]:inline font-mono text-[11px] text-[#f5c418] tabular-nums max-w-[88px] truncate">
                  {user.customerProfile?.marketId || user.traderProfile?.marketId || 'Account'}
                </span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('/', true);
                }}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 sm:px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => navigate('/login?mode=register-customer')}
                className="hidden sm:inline-flex rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#07193f] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Register
              </button>
              <button
                onClick={() => navigate('/login')}
                className="rounded-lg bg-[#07193f] px-3.5 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-[#102a63] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            </>
          )}
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav className="flex md:hidden flex-wrap items-center justify-around gap-x-1 gap-y-0.5 border-t border-slate-100 bg-white px-1.5 py-2 text-[11px] font-medium text-slate-600">
        <button onClick={() => navigate('/?view=market')} className="px-2 py-1 hover:text-[#07193f] whitespace-nowrap">Market</button>
        <button onClick={() => navigate('/orders')} className="px-2 py-1 hover:text-[#07193f] whitespace-nowrap">Orders</button>
        <button onClick={() => navigate('/wallet')} className="px-2 py-1 font-semibold text-[#07193f] whitespace-nowrap">Balance</button>
        <button onClick={() => navigate(dashboardPath)} className="px-2 py-1 hover:text-[#07193f] whitespace-nowrap">
          {user?.role === 'TRADER' ? 'Studio' : 'Account'}
        </button>
        <button onClick={() => navigate('/support')} className="px-2 py-1 hover:text-[#07193f] whitespace-nowrap">
          Support
        </button>
      </nav>
    </header>
  );
}

export function MarketplaceFooter() {
  const { settings, customerCare } = useAuth();
  const brand = settings?.brandName || 'Dwadie';
  const contact = customerCare ?? settings?.customerCare;
  const waUrl = contact?.whatsapp
    ? buildWhatsAppUrl(contact.whatsapp, `Hello ${brand} Customer Care, I need assistance.`)
    : null;
  const telClean = contact?.phone?.trim().replace(/[^\d+]/g, '') || '';
  return (
    <footer className="mt-16 w-full overflow-x-clip border-t border-slate-200/80 bg-white sm:mt-20">
      <div className="mx-auto flex w-full max-w-7xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 sm:py-10 lg:px-8">
        <div className="min-w-0 space-y-1">
          <div>
            <span className="font-display text-sm font-bold text-slate-900">{brand}</span>
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            <span>{settings?.tagline || 'Trade. Connect. Discover.'}</span>
          </div>
          {(contact?.whatsapp?.trim() || contact?.phone?.trim() || contact?.email?.trim() || contact?.officeAddress?.trim()) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 break-words">
              {contact?.whatsapp?.trim() && (
                <a
                  href={waUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#066e5e] hover:underline break-all"
                >
                  WhatsApp: {contact.whatsapp}
                </a>
              )}
              {contact?.phone?.trim() && (
                <a href={telClean.length >= 6 ? `tel:${telClean}` : '#'} className="hover:text-[#07193f] hover:underline break-all">
                  Tel: {contact.phone}
                </a>
              )}
              {contact?.email?.trim() && (
                <a href={`mailto:${contact.email.trim()}`} className="hover:text-[#07193f] hover:underline break-all">
                  {contact.email}
                </a>
              )}
              {contact?.officeAddress?.trim() && (
                <span className="break-words">Head Office: {contact.officeAddress}</span>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <button onClick={() => navigate('/support')} className="hover:text-[#07193f] transition-colors whitespace-nowrap">
            Customer Care
          </button>
          <button onClick={() => navigate('/login')} className="hover:text-violet-900 transition-colors whitespace-nowrap">
            Customer &amp; Trader Portal
          </button>
        </div>
      </div>
    </footer>
  );
}
