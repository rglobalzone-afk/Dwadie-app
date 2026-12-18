import { AuthProvider } from './context/AuthContext.tsx';
import { usePathname } from './lib/router.ts';
import { MarketplaceHomePage } from './pages/MarketplaceHomePage.tsx';
import { TraderStorefrontPage } from './pages/TraderStorefrontPage.tsx';
import { LiveRoomPage } from './pages/LiveRoomPage.tsx';
import { CustomerOrdersPage } from './pages/CustomerOrdersPage.tsx';
import { CustomerAccountPage } from './pages/CustomerAccountPage.tsx';
import { CustomerWalletPage } from './pages/CustomerWalletPage.tsx';
import { PaymentCallbackPage } from './pages/PaymentCallbackPage.tsx';
import { MarketplaceLoginPage } from './pages/MarketplaceLoginPage.tsx';
import { TraderDashboardPage } from './pages/TraderDashboardPage.tsx';
import { HeadAdminLoginPage } from './pages/HeadAdminLoginPage.tsx';
import { HeadAdminDashboardPage } from './pages/HeadAdminDashboardPage.tsx';
import { OpsLoginPage } from './pages/OpsLoginPage.tsx';
import { OpsDashboardPage } from './pages/OpsDashboardPage.tsx';

function AppRoutes() {
  const path = usePathname();

  // Separate Head Admin Login URL
  if (path === '/admin/login') return <HeadAdminLoginPage />;
  if (path === '/admin' || path.startsWith('/admin/')) return <HeadAdminDashboardPage />;

  // Shared Unified Login URL for Collection Point Admin & Delivery Point Admin
  if (path === '/ops/login') return <OpsLoginPage />;
  if (path === '/ops' || path.startsWith('/ops/')) return <OpsDashboardPage />;

  // Customer & Trader Marketplace Routes
  if (path === '/login') return <MarketplaceLoginPage />;
  if (path === '/trader') return <TraderDashboardPage />;
  if (path === '/orders') return <CustomerOrdersPage />;
  if (path === '/wallet' || path === '/balance') return <CustomerWalletPage />;
  if (path === '/payment/callback') return <PaymentCallbackPage />;
  if (path === '/account') return <CustomerAccountPage />;

  if (path.startsWith('/trader/')) {
    const id = path.slice('/trader/'.length).split('/')[0];
    return <TraderStorefrontPage traderId={id} />;
  }

  if (path.startsWith('/live/')) {
    const sessionId = path.slice('/live/'.length).split('/')[0];
    return <LiveRoomPage sessionId={sessionId} />;
  }

  return <MarketplaceHomePage />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
