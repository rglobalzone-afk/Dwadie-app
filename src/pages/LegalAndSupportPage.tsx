import { ArrowLeft, FileText, HelpCircle, Mail, MapPin, ShieldCheck, Trash2 } from 'lucide-react';
import { DwadieGhanaLogo, DwadieTrustFooter } from '../components/DwadieGhanaBrand.tsx';
import { DeleteAccountSection } from '../components/DeleteAccountSection.tsx';
import { CustomerCareContactCard } from '../components/CustomerCareContactCard.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { navigate } from '../lib/router.ts';

type LegalView = 'privacy' | 'terms' | 'support';

function SectionBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-slate-100 pb-6 last:border-b-0 last:pb-0">
      <h2 className="font-display text-lg font-bold text-[#07193f]">{title}</h2>
      <div className="mt-2.5 space-y-2.5 text-sm leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

export function LegalAndSupportPage({ view }: { view: LegalView }) {
  const { user } = useAuth();

  const meta: Record<LegalView, { title: string; subtitle: string; icon: typeof ShieldCheck }> = {
    privacy: {
      title: 'Privacy Policy',
      subtitle: 'How Dwadie Ghana collects, uses, protects, and lets you delete your personal data.',
      icon: ShieldCheck,
    },
    terms: {
      title: 'Terms of Service',
      subtitle: 'Rules for shopping, selling, closed-loop store credit, pickup verification, and live market rooms.',
      icon: FileText,
    },
    support: {
      title: 'Help & Support',
      subtitle: 'Guidance on orders, Delivery Point deposits, pickup PINs, disputes, and account settings.',
      icon: HelpCircle,
    },
  };

  const ActiveIcon = meta[view].icon;

  return (
    <div className="min-h-screen bg-[#eef3fb] text-slate-900 flex flex-col">
      <header className="sticky top-0 z-30 w-full overflow-x-clip border-b border-slate-200/80 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:flex-nowrap sm:gap-6 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('/?view=market')}
            className="flex items-center gap-2 text-left shrink-0 whitespace-nowrap"
          >
            <DwadieGhanaLogo dark={false} />
          </button>

          <button
            type="button"
            onClick={() => navigate('/?view=market')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#07193f] px-3 py-2 text-xs font-bold text-white hover:bg-[#102a63] whitespace-nowrap shrink-0 min-h-[36px] sm:order-3 sm:px-3.5 sm:min-h-[38px]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </button>

          <nav className="flex w-full items-center justify-around gap-3 border-t border-slate-100 pt-2 text-xs font-semibold text-slate-600 sm:order-2 sm:w-auto sm:justify-center sm:gap-4 sm:border-t-0 sm:pt-0 sm:text-sm">
            <button
              type="button"
              onClick={() => navigate('/privacy')}
              className={`whitespace-nowrap transition-colors ${view === 'privacy' ? 'text-[#07193f] underline underline-offset-4' : 'hover:text-[#07193f]'}`}
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => navigate('/terms')}
              className={`whitespace-nowrap transition-colors ${view === 'terms' ? 'text-[#07193f] underline underline-offset-4' : 'hover:text-[#07193f]'}`}
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => navigate('/support')}
              className={`whitespace-nowrap transition-colors ${view === 'support' ? 'text-[#07193f] underline underline-offset-4' : 'hover:text-[#07193f]'}`}
            >
              Support
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <div className="rounded-2xl bg-[#07193f] px-5 py-6 sm:px-6 sm:py-7 text-white shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f5c418] text-[#07193f]">
              <ActiveIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
                {meta[view].title}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-blue-100">
                {meta[view].subtitle}
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-300">
            Last updated: December 2026 · Dwadie Ghana Live Marketplace
          </p>
        </div>

        <article className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-sm space-y-6">
          {view === 'privacy' && (
            <>
              <SectionBlock title="1. Information We Collect">
                <p>
                  When you register as a customer or trader, we collect your name, email address, phone or WhatsApp number (when provided), permanent Market ID, and selected delivery area (region, city, area, and street address).
                </p>
                <p>
                  For traders, we also collect business details such as shop name, operating hours, product listings, and verification references submitted during onboarding.
                </p>
              </SectionBlock>

              <SectionBlock title="2. Camera, Microphone & Live Shopping Rooms">
                <p>
                  Live video shopping rooms use real-time audio and video streaming. We only request access to your device&apos;s camera and microphone when you actively join or broadcast as a speaker or host in a live session. You can mute your microphone or turn off your camera at any time inside the room or in your device settings.
                </p>
              </SectionBlock>

              <SectionBlock title="3. Orders, Locations & Store Credit Records">
                <p>
                  Each placed order stores a snapshot of the chosen delivery point or address at the time of purchase so changing your location later never alters past deliveries. All store credit deposits, order deductions, and inspection outcomes are recorded in Dwadie&apos;s internal ledger to protect both buyers and sellers.
                </p>
                <p>
                  We do not sell your personal information to third-party advertisers. Payment processing details for online Mobile Money or card payments are handled directly by licensed payment providers.
                </p>
              </SectionBlock>

              <SectionBlock title="4. Security & Data Retention">
                <p>
                  Sessions are protected by encrypted server-side tokens and secure cookies. Passwords and pickup PINs are stored using cryptographic hashing. We keep personal contact information only while your account is active.
                </p>
              </SectionBlock>

              <SectionBlock title="5. Your Rights & Account Deletion">
                <p>
                  You can update your delivery location inside your account settings and delete your account at any time directly inside the app. Deleting your account removes your personal contact details (name, email, phone, WhatsApp, and profile photo) and blocks future sign-in. Completed transaction records remain archived anonymously for accounting and dispute resolution.
                </p>
              </SectionBlock>

              <SectionBlock title="6. Contact">
                <p>
                  For privacy questions or data requests, reach Dwadie Ghana Customer Care below or through your nearest verified Delivery Point.
                </p>
                <CustomerCareContactCard variant="full" />
              </SectionBlock>
            </>
          )}

          {view === 'terms' && (
            <>
              <SectionBlock title="1. Marketplace for Physical Goods">
                <p>
                  Dwadie Ghana connects verified local traders and customers across Ghana to buy and sell physical goods through storefronts and live shopping rooms. Orders are fulfilled via Dwadie Collection Centres, verified fleet dispatch, and PIN-protected Delivery Points or home delivery.
                </p>
              </SectionBlock>

              <SectionBlock title="2. Closed-Loop Dwadie Store Credit (Shopping Balance)">
                <p>
                  Your Dwadie Shopping Balance is a <strong>closed-loop prepaid store credit</strong> usable exclusively to pay for orders and marketplace fees within Dwadie Ghana.
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>Balances may be funded through approved online payment channels (when active) or cash deposits at verified Dwadie Delivery Points subject to Head Admin confirmation.</li>
                  <li>Store credit is <strong>non-transferable</strong> between users and cannot be used to pay external merchants or operate as a bank account.</li>
                  <li>Refunds from approved disputes or cancelled orders are returned to your Dwadie Shopping Balance unless otherwise required by law.</li>
                </ul>
              </SectionBlock>

              <SectionBlock title="3. Customer Activation & Trader Daily Passes">
                <p>
                  Browsing products and approved shops is free. One-time buyer activation verifies your shopping account for live room participation and direct purchase requests. Approved traders pay the published daily pay-as-you-go rate (after any eligible trial period) with a fixed daily live streaming hour limit set by the Head Admin, plus the per-order marketplace fee.
                </p>
              </SectionBlock>

              <SectionBlock title="4. Inspection, Pickup PIN & Disputes">
                <p>
                  Traders drop sold orders at assigned Collection Centres for weight and quality inspection before dispatch. Customers receive a confidential pickup PIN and must present it alongside their Market ID when collecting an order. Any wrong, missing, or damaged item should be reported promptly via the Disputes button inside your order history.
                </p>
              </SectionBlock>

              <SectionBlock title="5. Live Room Conduct & Safety">
                <p>
                  Harassment, counterfeit listings, spam, fraud, or sharing external scam links in live video rooms or chat is strictly prohibited. Hosts and administrators may mute, block, or suspend accounts that violate community standards.
                </p>
              </SectionBlock>

              <SectionBlock title="6. Account Closure">
                <p>
                  You may close your account from your dashboard settings once any active orders are completed or resolved.
                </p>
              </SectionBlock>
            </>
          )}

          {view === 'support' && (
            <>
              <SectionBlock title="Customer Care & Head Office">
                <CustomerCareContactCard variant="full" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2">
                  <div className="rounded-xl bg-[#eef3fb] p-4">
                    <p className="flex items-center gap-2 text-xs font-bold text-[#07193f]">
                      <MapPin className="h-4 w-4 text-[#066e5e]" />
                      In-Person Support
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Visit your assigned Dwadie Delivery Point or Collection Centre during posted operating hours with your Market ID.
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#eef3fb] p-4">
                    <p className="flex items-center gap-2 text-xs font-bold text-[#07193f]">
                      <Mail className="h-4 w-4 text-[#07193f]" />
                      Account &amp; Privacy Help
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Manage location updates, disputes, or account deletion anytime from your signed-in dashboard settings.
                    </p>
                  </div>
                </div>
              </SectionBlock>

              <SectionBlock title="How Dwadie Works">
                <ul className="list-disc pl-5 space-y-2">
                  <li><strong>Browse &amp; Join Live Rooms:</strong> Explore verified traders and join live video rooms to inspect fresh stock and ask questions.</li>
                  <li>
                    <strong>Fund Your Shopping Balance:</strong> Top up in two convenient ways:
                    <ul className="list-disc pl-5 mt-1.5 space-y-1 text-slate-600">
                      <li><strong>MoMo, Mobile Transfer &amp; Card (Online via Paystack):</strong> Fund your wallet anytime directly from <strong>My Wallet</strong> using Mobile Money, mobile/bank transfer, or card through Paystack Ghana. Your balance updates automatically once payment is confirmed.</li>
                      <li><strong>Physical Payment at a Delivery Point:</strong> Visit the nearest verified Dwadie Delivery Point with your permanent Market ID to make a physical cash payment; once confirmed by the Head Admin, your balance is credited.</li>
                    </ul>
                    {user?.role === 'CUSTOMER' && (
                      <button
                        type="button"
                        onClick={() => navigate('/wallet')}
                        className="mt-2.5 inline-flex items-center gap-2 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] min-h-[38px]"
                      >
                        Fund My Wallet
                      </button>
                    )}
                  </li>
                  <li><strong>Safe Collection &amp; Delivery:</strong> Orders are checked at Collection Centres before dispatch. Keep your pickup PIN private until collection.</li>
                </ul>
              </SectionBlock>

              <SectionBlock title="Order Issues & Disputes">
                <p>
                  If an order arrives damaged, incomplete, or incorrect, open <strong>My Orders</strong> and tap <strong>Report issue / dispute</strong> on that order so our team can review inspection records and assist you.
                </p>
                {user?.role === 'CUSTOMER' && (
                  <button
                    type="button"
                    onClick={() => navigate('/orders')}
                    className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] min-h-[40px]"
                  >
                    Open My Orders
                  </button>
                )}
              </SectionBlock>

              <SectionBlock title="Managing or Deleting Your Account">
                <p className="flex items-start gap-2 text-sm text-slate-700">
                  <Trash2 className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" />
                  <span>
                    {user
                      ? 'Signed-in customers and traders can permanently delete their account below.'
                      : 'Sign in to your customer or trader account to update your location or permanently delete your account.'}
                  </span>
                </p>
                {!user && (
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#07193f] px-4 py-2 text-xs font-bold text-white hover:bg-[#102a63] min-h-[40px]"
                  >
                    Sign In
                  </button>
                )}
              </SectionBlock>
            </>
          )}
        </article>

        {/* Signed-in customers and traders can also access account deletion straight from Support/Privacy */}
        {user && user.role !== 'MAIN_HEAD_ADMIN' && (view === 'privacy' || view === 'support') && (
          <DeleteAccountSection />
        )}
      </main>

      <DwadieTrustFooter hideCustomerCareDetails={view === 'support' || view === 'privacy'} />
    </div>
  );
}
