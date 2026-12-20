import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-1.5 rounded-xl bg-[#f5c418] text-[#07193f] font-bold hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-4 py-2 text-xs min-h-[40px]'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-xl border border-[#07193f]/20 bg-[#eef3fb] text-[#07193f] font-bold hover:bg-[#dfe8f7] transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-4 py-2 text-xs min-h-[40px]'
          }`}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          Install on iPhone
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 pb-safe">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-left text-slate-900 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-extrabold text-[#07193f]">
                    Add Dwadie to Home Screen
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Use Dwadie like a native app on your iPhone or iPad.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ol className="mt-4 space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#07193f] text-[11px] font-bold text-[#f5c418]">
                    1
                  </span>
                  <span>
                    Tap the <strong>Share</strong> icon <Share className="inline h-3.5 w-3.5 text-blue-600" /> in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#07193f] text-[11px] font-bold text-[#f5c418]">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#07193f] text-[11px] font-bold text-[#f5c418]">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong> in the top-right corner to launch Dwadie full screen.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-xl bg-[#07193f] py-2.5 text-xs font-bold text-white hover:bg-[#102a63] min-h-[44px]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 mb-safe inline-flex items-center gap-2 rounded-xl bg-[#07193f] px-4 py-2.5 text-xs font-semibold text-white shadow-lg border border-[#f5c418]/40"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-[#f5c418]" />
      <span>You are offline. Reconnect to place orders or join live rooms.</span>
    </div>
  );
}
