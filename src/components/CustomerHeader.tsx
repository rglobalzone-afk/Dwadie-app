import { Wallet } from 'lucide-react';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

export function CustomerHeader() {
  const { user, settings, logout } = useAuth();
  const brand = settings?.brandName || 'Dwadie';
  const sym = settings?.currencySymbol || 'GH₵';
  const balance = user?.customerProfile?.walletBalance ?? '0.00';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:gap-8 sm:px-6 lg:px-8">
        <button
          onClick={() => navigate('/')}
          className="font-display text-2xl font-extrabold tracking-tight text-violet-950 whitespace-nowrap shrink-0 transition-opacity hover:opacity-80"
        >
          {brand}
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <button onClick={() => navigate('/')} className="hover:text-violet-900 transition-colors whitespace-nowrap shrink-0">
            Market
          </button>
          <button onClick={() => navigate('/orders')} className="hover:text-violet-900 transition-colors whitespace-nowrap shrink-0">
            Orders
          </button>
          <button
            onClick={() => navigate('/wallet')}
            className="inline-flex items-center gap-1.5 text-violet-950 font-semibold hover:text-violet-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Wallet className="h-4 w-4 text-violet-700" />
            Balance
            {user?.role === 'CUSTOMER' && (
              <span className="font-mono text-xs text-emerald-700 tabular-nums">
                {sym} {Number(balance).toFixed(2)}
              </span>
            )}
          </button>
          <button onClick={() => navigate('/account')} className="hover:text-violet-900 transition-colors whitespace-nowrap shrink-0">
            Account
          </button>
          {user?.role === 'TRADER' && (
            <button onClick={() => navigate('/trader')} className="hover:text-violet-900 transition-colors whitespace-nowrap shrink-0">
              Trader Studio
            </button>
          )}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {user?.role === 'CUSTOMER' && (
            <button
              onClick={() => navigate('/wallet')}
              className="md:hidden inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-950 tabular-nums whitespace-nowrap shrink-0"
            >
              <Wallet className="h-3.5 w-3.5 text-violet-700" />
              {sym} {Number(balance).toFixed(2)}
            </button>
          )}
          {user ? (
            <button
              onClick={() => {
                if (user.role === 'MAIN_HEAD_ADMIN') navigate('/admin');
                else if (user.role === 'COLLECTION_POINT_ADMIN' || user.role === 'DELIVERY_POINT_ADMIN') navigate('/ops');
                else if (user.role === 'TRADER') navigate('/trader');
                else navigate('/account');
              }}
              onDoubleClick={() => void logout()}
              title="Click for account · Double-click to sign out"
              className="rounded-lg bg-violet-950 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-800 transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              {user.customerProfile?.marketId || user.traderProfile?.marketId || 'Dashboard'}
            </button>
          ) : (
            <button
              onClick={() => navigate('/login')}
              className="rounded-lg bg-violet-950 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-800 transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav className="flex md:hidden items-center justify-around border-t border-slate-100 bg-white px-2 py-2 text-xs font-medium text-slate-600">
        <button onClick={() => navigate('/')} className="px-2 py-1 hover:text-violet-900">Market</button>
        <button onClick={() => navigate('/orders')} className="px-2 py-1 hover:text-violet-900">Orders</button>
        <button onClick={() => navigate('/wallet')} className="px-2 py-1 font-semibold text-violet-900">Fund Balance</button>
        <button onClick={() => navigate('/account')} className="px-2 py-1 hover:text-violet-900">Account</button>
        {user?.role === 'TRADER' && (
          <button onClick={() => navigate('/trader')} className="px-2 py-1 hover:text-violet-900">Studio</button>
        )}
      </nav>
    </header>
  );
}

export function MarketplaceFooter() {
  const { settings } = useAuth();
  return (
    <footer className="mt-20 border-t border-slate-200/80 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-10 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
        <div>
          <span className="font-display text-sm font-bold text-slate-900">{settings?.brandName || 'Dwadie'}</span>
          <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
          <span>{settings?.tagline || 'Trade. Connect. Discover.'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <button onClick={() => navigate('/login')} className="hover:text-violet-900 transition-colors whitespace-nowrap">
            Customer &amp; Trader Portal
          </button>
          <button onClick={() => navigate('/ops/login')} className="hover:text-violet-900 transition-colors whitespace-nowrap">
            Collection &amp; Delivery Ops
          </button>
          <button onClick={() => navigate('/admin/login')} className="hover:text-violet-900 transition-colors whitespace-nowrap">
            Head Admin
          </button>
        </div>
      </div>
    </footer>
  );
}
