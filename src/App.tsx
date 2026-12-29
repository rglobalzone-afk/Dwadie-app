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
import { RegionalManagerDashboardPage } from './pages/RegionalManagerDashboardPage.tsx';
import { LegalAndSupportPage } from './pages/LegalAndSupportPage.tsx';
import { OfflineIndicator } from './components/PWAControls.tsx';
import { PWAInstallPromptModal } from './components/PWAInstallPromptModal.tsx';

function AppRoutes() {
  const rawPath = usePathname();
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;

  // Separate Head Admin Login URL
  if (path === '/admin/login') return <HeadAdminLoginPage />;
  if (path === '/admin' || path.startsWith('/admin/')) return <HeadAdminDashboardPage />;

  // Shared Unified Login URL for Regional Manager, Collection Point Admin & Delivery Point Admin
  if (path === '/ops/login') return <OpsLoginPage />;
  if (path === '/ops' || path.startsWith('/ops/')) return <OpsDashboardPage />;
  if (path === '/regional' || path.startsWith('/regional/')) return <RegionalManagerDashboardPage />;

  // Legal, Privacy & Support Pages (Google Play / App Store required)
  if (path === '/privacy') return <LegalAndSupportPage view="privacy" />;
  if (path === '/terms') return <LegalAndSupportPage view="terms" />;
  if (path === '/support' || path === '/help') return <LegalAndSupportPage view="support" />;

  // Customer & Trader Marketplace Routes
  if (path === '/login') return <MarketplaceLoginPage />;
  if (path === '/trader') return <TraderDashboardPage />;
  if (path === '/orders') return <CustomerOrdersPage />;
  if (path === '/wallet' || path === '/balance') return <CustomerWalletPage />;
  if (path === '/payment/callback') return <PaymentCallbackPage />;
  if (path === '/account' || path === '/activate') return <CustomerAccountPage />;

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
      <PWAInstallPromptModal />
      <OfflineIndicator />
    </AuthProvider>
  );
}
