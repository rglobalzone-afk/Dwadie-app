import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { usePathname } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DwadieGhanaLogo } from './DwadieGhanaBrand.tsx';
import { QrCodeCard } from './QrCodeCard.tsx';

const SESSION_DISMISS_KEY = 'dwadie_install_popup_dismissed';

export function PWAInstallPromptModal() {
  const path = usePathname();
  const { settings } = useAuth();
  const { isInstallable, isInstalled, isIOS, install, markInstalled } = usePWAInstall();
  const [open, setOpen] = useState(false);

  const isStaffPortal = path.startsWith('/admin') || path.startsWith('/ops') || path === '/login';
  const appUrl = useMemo(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      if (host === 'dwadiegh.com' || host === 'www.dwadiegh.com') {
        return window.location.origin;
      }
    }
    return 'https://dwadiegh.com';
  }, []);

  useEffect(() => {
    if (isInstalled || isStaffPortal) {
      setOpen(false);
      return;
    }
    let dismissed = false;
    try {
      dismissed = window.sessionStorage.getItem(SESSION_DISMISS_KEY) === '1';
    } catch {
      dismissed = false;
    }
    if (dismissed) return;

    const timer = window.setTimeout(() => {
      if (!isInstalled) setOpen(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isInstalled, isStaffPortal]);

  if (!open || isInstalled || isStaffPortal) return null;

  const brandName = settings?.brandName || 'Dwadie';

  const handleDismissForSession = () => {
    setOpen(false);
    try {
      window.sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    const installed = await install();
    if (installed) {
      setOpen(false);
    }
  };

  const handleAlreadyInstalled = () => {
    markInstalled();
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dwadie-install-title"
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl bg-white text-slate-900 shadow-2xl border border-slate-200/80">
        {/* Brand Top Header */}
        <div className="relative bg-gradient-to-br from-[#07193f] via-[#0f2b6a] to-[#07193f] px-6 py-5 text-white">
          <button
            type="button"
            onClick={handleDismissForSession}
            aria-label="Close install prompt"
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>

          <DwadieGhanaLogo dark />
          <h2 id="dwadie-install-title" className="mt-3 font-display text-xl font-extrabold tracking-tight">
            Install {brandName} App
          </h2>
          <p className="mt-1 text-xs text-blue-100 leading-relaxed">
            Get instant access on your home screen—faster live shopping, quick order tracking, and no app-store download size.
          </p>
          <div className="absolute bottom-0 left-0 right-0 flex h-1">
            <span className="h-full w-1/3 bg-[#CE1126]" />
            <span className="h-full w-1/3 bg-[#FCD116]" />
            <span className="h-full w-1/3 bg-[#006B3F]" />
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Primary Action: One-tap install OR iOS/Browser guide */}
          {isInstallable ? (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#f5c418] px-5 py-3.5 text-sm font-extrabold text-[#07193f] shadow-md hover:bg-amber-300 transition-colors min-h-[48px]"
            >
              <Download className="h-4 w-4" />
              Install {brandName} Now
            </button>
          ) : isIOS ? (
            <div className="rounded-2xl border border-blue-200 bg-[#eef3fb] p-4 space-y-2 text-xs text-slate-700">
              <p className="font-bold text-[#07193f] flex items-center gap-1.5">
                <Smartphone className="h-4 w-4 text-blue-700" />
                Install on iPhone / iPad (3 quick taps)
              </p>
              <ol className="space-y-1.5 pl-1">
                <li>
                  1. Tap <strong>Share</strong> <Share className="inline h-3.5 w-3.5 text-blue-600" /> in Safari.
                </li>
                <li>
                  2. Scroll down and choose <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong>Add</strong>—the prompt stops automatically once installed.
                </li>
              </ol>
            </div>
          ) : (
            <div className="rounded-2xl border border-blue-200 bg-[#eef3fb] p-4 text-xs text-slate-700 space-y-1.5">
              <p className="font-bold text-[#07193f] flex items-center gap-1.5">
                <Smartphone className="h-4 w-4 text-blue-700" />
                Add {brandName} to your phone or browser
              </p>
              <p>
                On Android Chrome, tap the menu (<strong>⋮</strong>) and pick <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                Or scan the QR code below with your phone camera.
              </p>
            </div>
          )}

          {/* QR Code for New Visitors */}
          <div className="flex flex-col sm:flex-row items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <QrCodeCard
              value={appUrl}
              size={116}
              fileName="dwadie-install-qr.png"
              label=""
            />
            <div className="text-center sm:text-left space-y-1">
              <p className="text-xs font-extrabold text-[#07193f]">
                Scan QR Code to Open &amp; Install
              </p>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                New visitor on another device? Point your phone camera at this QR code to open {brandName} instantly.
              </p>
              <p className="font-mono text-[10px] text-slate-500 break-all">{appUrl}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleAlreadyInstalled}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Already installed? Stop showing
            </button>
            <button
              type="button"
              onClick={handleDismissForSession}
              className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
