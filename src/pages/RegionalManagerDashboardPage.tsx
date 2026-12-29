import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  Check,
  Copy,
  LayoutDashboard,
  LogOut,
  MapPin,
  RefreshCw,
  Send,
  Share2,
  Shield,
  Users,
  Warehouse,
} from 'lucide-react';
import { DwadieGhanaLogo } from '../components/DwadieGhanaBrand.tsx';
import { NotificationBoxButton } from '../components/NotificationBoxButton.tsx';
import { PendingDepositApprovalsPanel } from '../components/PendingDepositApprovalsPanel.tsx';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

type RegTab = 'OVERVIEW' | 'APPROVALS' | 'GROWTH' | 'DELIVERY_POINTS' | 'COLLECTION_CENTRES' | 'ISSUES';

interface CentreItem {
  id: string;
  kind: 'DELIVERY_POINT' | 'COLLECTION_CENTRE';
  code: string;
  name: string;
  streetAddress: string;
  operatingHours: string;
  contactPhone?: string;
  establishmentStatus?: string;
  cashCollectionEnabled?: boolean;
  active: boolean;
  admins: Array<{
    id: string;
    staffCode: string;
    fullName: string;
    email: string;
    phone: string | null;
    active: boolean;
  }>;
  depositStats: {
    totalRequests: number;
    pendingCollection: number;
    confirmedAwaiting: number;
    approvedTotal: string;
  };
}

interface IssueItem {
  id: string;
  reportRef: string;
  facilityType: string;
  facilityName: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  resolutionNotes: string;
  createdAt: string;
}

interface RegionalOverview {
  currencySymbol: string;
  region: { id: string; code: string; name: string } | null;
  manager: { staffCode: string; referralCode: string | null };
  kpis: {
    totalCustomers: number;
    newCustomers30d: number;
    totalTraders: number;
    approvedTraders: number;
    newTraders30d: number;
    activeDeliveryPoints: number;
    totalDeliveryPoints: number;
    activeCollectionCentres: number;
    totalCollectionCentres: number;
    totalDepositRequests: number;
    pendingCashCollection: number;
    awaitingFinalApproval: number;
    approvedDepositsCount: number;
    approvedDepositsTotal: string;
    rejectedDepositsCount: number;
    attributedCustomers: number;
    attributedTraders: number;
    openIssues: number;
  };
}

export function RegionalManagerDashboardPage() {
  const { user, loading: authLoading, logout } = useAuth();
  const [tab, setTab] = useState<RegTab>('OVERVIEW');
  const [overview, setOverview] = useState<RegionalOverview | null>(null);
  const [deliveryPoints, setDeliveryPoints] = useState<CentreItem[]>([]);
  const [collectionCentres, setCollectionCentres] = useState<CentreItem[]>([]);
  const [issues, setIssues] = useState<IssueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Issue report form
  const [issueFacilityType, setIssueFacilityType] = useState<'REGION' | 'DELIVERY_POINT' | 'COLLECTION_CENTRE'>('REGION');
  const [issueFacilityId, setIssueFacilityId] = useState('');
  const [issuePriority, setIssuePriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueDesc, setIssueDesc] = useState('');
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueNotice, setIssueNotice] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, ctRes, isRes] = await Promise.all([
        apiFetch('/api/regional/overview'),
        apiFetch('/api/regional/centres'),
        apiFetch('/api/regional/issues'),
      ]);
      if (ovRes.ok) {
        setOverview((await ovRes.json()) as RegionalOverview);
      } else {
        const d = (await ovRes.json().catch(() => null)) as { error?: string } | null;
        setError(d?.error || 'Could not load regional overview.');
      }
      if (ctRes.ok) {
        const ct = (await ctRes.json()) as { deliveryPoints?: CentreItem[]; collectionCentres?: CentreItem[] };
        setDeliveryPoints(Array.isArray(ct.deliveryPoints) ? ct.deliveryPoints : []);
        setCollectionCentres(Array.isArray(ct.collectionCentres) ? ct.collectionCentres : []);
      }
      if (isRes.ok) {
        const ir = (await isRes.json()) as { issues?: IssueItem[] };
        setIssues(Array.isArray(ir.issues) ? ir.issues : []);
      }
    } catch {
      setError('Network error while loading regional dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user && (user.role === 'REGIONAL_MANAGER' || user.role === 'MAIN_HEAD_ADMIN')) {
      void loadAll();
    }
  }, [user, loadAll]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#eef3fb] flex items-center justify-center p-6 text-sm text-slate-600">
        Loading Regional Manager Portal...
      </div>
    );
  }

  if (!user || (user.role !== 'REGIONAL_MANAGER' && user.role !== 'MAIN_HEAD_ADMIN')) {
    return (
      <div className="min-h-screen bg-[#eef3fb] flex flex-col items-center justify-center p-6 text-center">
        <DwadieGhanaLogo dark={false} />
        <p className="mt-5 text-sm text-slate-600">Sign in with your Regional Manager account via /ops/login.</p>
        <button
          onClick={() => navigate('/ops/login')}
          className="mt-4 rounded-xl bg-[#07193f] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#102a63]"
        >
          Go to Operations Sign In
        </button>
      </div>
    );
  }

  const sym = overview?.currencySymbol || 'GH₵';
  const kpis = overview?.kpis;
  const referralCode = overview?.manager.referralCode || user.adminAccount?.referralCode || '';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://dwadiegh.com';
  const customerRefUrl = referralCode ? `${origin}/login?mode=register-customer&ref=${encodeURIComponent(referralCode)}` : '';
  const traderRefUrl = referralCode ? `${origin}/login?mode=register-trader&ref=${encodeURIComponent(referralCode)}` : '';

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssueNotice('');
    setError('');
    setIssueBusy(true);
    try {
      const selectedFacility =
        issueFacilityType === 'DELIVERY_POINT'
          ? deliveryPoints.find((d) => d.id === issueFacilityId)
          : issueFacilityType === 'COLLECTION_CENTRE'
            ? collectionCentres.find((c) => c.id === issueFacilityId)
            : null;
      const res = await apiFetch('/api/regional/issues', {
        method: 'POST',
        body: JSON.stringify({
          facilityType: issueFacilityType,
          facilityId: selectedFacility?.id ?? null,
          facilityName: selectedFacility?.name ?? '',
          priority: issuePriority,
          title: issueTitle.trim(),
          description: issueDesc.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; issue?: IssueItem } | null;
      if (!res.ok) {
        setError(data?.error || 'Could not submit issue report.');
        return;
      }
      setIssueNotice(`Issue ${data?.issue?.reportRef || ''} reported to Head Admin.`);
      setIssueTitle('');
      setIssueDesc('');
      setIssueFacilityId('');
      await loadAll();
    } catch {
      setError('Network error while submitting issue report.');
    } finally {
      setIssueBusy(false);
    }
  };

  const navItems: Array<{ id: RegTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'OVERVIEW', label: 'Regional Overview', icon: LayoutDashboard },
    { id: 'APPROVALS', label: 'Deposit Approvals', icon: Banknote, badge: kpis?.awaitingFinalApproval || undefined },
    { id: 'GROWTH', label: 'Growth & Referrals', icon: Users },
    { id: 'DELIVERY_POINTS', label: 'Delivery Points', icon: MapPin, badge: deliveryPoints.length || undefined },
    { id: 'COLLECTION_CENTRES', label: 'Collection Centres', icon: Warehouse, badge: collectionCentres.length || undefined },
    { id: 'ISSUES', label: 'Issue Reports', icon: AlertTriangle, badge: kpis?.openIssues || undefined },
  ];

  const renderCentresTable = (list: CentreItem[], kindLabel: string) => (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-extrabold text-[#07193f]">{kindLabel} in {overview?.region?.name || 'Your Region'}</h2>
          <p className="text-xs text-slate-500">Monitor administrators, operational status, and physical cash deposit confirmations.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setIssueFacilityType(list[0]?.kind === 'COLLECTION_CENTRE' ? 'COLLECTION_CENTRE' : 'DELIVERY_POINT');
            setTab('ISSUES');
          }}
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
        >
          Report Operational Issue
        </button>
      </div>

      {list.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-500">No {kindLabel.toLowerCase()} assigned to this region yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {list.map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] font-bold text-violet-700">{c.code}</p>
                  <h3 className="font-display text-sm font-extrabold text-[#07193f]">{c.name}</h3>
                  <p className="text-slate-500">{c.streetAddress} · {c.operatingHours}</p>
                </div>
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  c.active ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600'
                }`}>
                  {c.establishmentStatus || (c.active ? 'OPERATIONAL' : 'INACTIVE')}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-center">
                <div>
                  <p className="text-[10px] text-slate-500">Pending Cash</p>
                  <p className="font-mono font-bold text-amber-800">{c.depositStats.pendingCollection}</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-500">Awaiting Appr.</p>
                  <p className="font-mono font-bold text-sky-800">{c.depositStats.confirmedAwaiting}</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-500">Approved</p>
                  <p className="font-mono font-bold text-emerald-800">{sym} {Number(c.depositStats.approvedTotal).toFixed(0)}</p>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-2">
                <p className="text-[10px] font-semibold uppercase text-slate-400 mb-1">Assigned Administrator(s)</p>
                {c.admins.length === 0 ? (
                  <p className="text-amber-700 font-medium">No administrator assigned yet.</p>
                ) : (
                  c.admins.map((a) => (
                    <p key={a.id} className="text-slate-700">
                      <strong>{a.fullName}</strong> ({a.staffCode}) · {a.phone || a.email}{' '}
                      {!a.active && <span className="text-rose-600 font-bold">[Inactive]</span>}
                    </p>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/?view=market')} className="focus:outline-none">
              <DwadieGhanaLogo dark={false} />
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-3 py-1 text-[11px] font-bold text-violet-900">
              <Shield className="h-3.5 w-3.5" />
              {overview?.region?.name || user.adminAccount?.assignedRegionName || 'Regional Manager'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline font-mono text-xs text-slate-500">
              {user.fullName} · {user.adminAccount?.staffCode}
            </span>
            <NotificationBoxButton />
            <button
              onClick={() => void loadAll()}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              aria-label="Refresh regional data"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={async () => { await logout(); navigate('/ops/login', true); }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 space-y-6">
        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                tab === item.id ? 'bg-[#07193f] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <item.icon className="h-3.5 w-3.5" />
              {item.label}
              {item.badge ? (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  tab === item.id ? 'bg-[#f5c418] text-[#07193f]' : 'bg-violet-100 text-violet-900'
                }`}>
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        {tab === 'OVERVIEW' && (
          <div className="space-y-6">
            <section className="rounded-3xl bg-gradient-to-r from-[#07193f] via-[#132d6b] to-[#3c1e78] p-6 text-white shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">Regional Operations Overview</p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold">
                {overview?.region?.name || 'Assigned Region'}
              </h1>
              <p className="mt-1 text-xs text-blue-100/90 max-w-2xl">
                Monitor customer and trader growth, supervise Delivery Points and Collection Centres, and approve confirmed physical cash deposits in your region only.
              </p>
            </section>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {[
                { label: 'Total Customers', value: kpis?.totalCustomers ?? 0, sub: `+${kpis?.newCustomers30d ?? 0} in 30d` },
                { label: 'Total Traders', value: kpis?.totalTraders ?? 0, sub: `+${kpis?.newTraders30d ?? 0} in 30d · ${kpis?.approvedTraders ?? 0} approved` },
                { label: 'Active Delivery Points', value: `${kpis?.activeDeliveryPoints ?? 0} / ${kpis?.totalDeliveryPoints ?? 0}`, sub: 'Regional network' },
                { label: 'Active Collection Centres', value: `${kpis?.activeCollectionCentres ?? 0} / ${kpis?.totalCollectionCentres ?? 0}`, sub: 'Inspection & cash' },
                { label: 'Total Deposit Requests', value: kpis?.totalDepositRequests ?? 0, sub: 'All statuses' },
                { label: 'Pending Cash Collection', value: kpis?.pendingCashCollection ?? 0, sub: 'At centres' },
                { label: 'Awaiting Final Approval', value: kpis?.awaitingFinalApproval ?? 0, sub: 'Action required' },
                { label: 'Approved Deposits Total', value: `${sym} ${Number(kpis?.approvedDepositsTotal ?? '0').toFixed(2)}`, sub: `${kpis?.approvedDepositsCount ?? 0} approved · ${kpis?.rejectedDepositsCount ?? 0} rejected` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <p className="text-[11px] font-semibold text-slate-500">{stat.label}</p>
                  <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#07193f] tabular-nums">{stat.value}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{stat.sub}</p>
                </div>
              ))}
            </div>

            {kpis && kpis.awaitingFinalApproval > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4 text-xs text-sky-950">
                <p>
                  <strong>{kpis.awaitingFinalApproval}</strong> physical cash deposit{kpis.awaitingFinalApproval === 1 ? ' is' : 's are'} confirmed and awaiting final approval in your region.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('APPROVALS')}
                  className="rounded-lg bg-[#07193f] px-4 py-2 font-bold text-white hover:bg-[#12337d]"
                >
                  Open Deposit Approvals
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'APPROVALS' && (
          <PendingDepositApprovalsPanel theme="light" onActionDone={() => void loadAll()} />
        )}

        {tab === 'GROWTH' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold text-slate-500">Customers Registered With Your Referral</p>
                <p className="mt-1 font-mono text-4xl font-extrabold text-[#07193f]">{kpis?.attributedCustomers ?? 0}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold text-slate-500">Traders Registered With Your Referral</p>
                <p className="mt-1 font-mono text-4xl font-extrabold text-violet-800">{kpis?.attributedTraders ?? 0}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#07193f]">Regional Referral Code &amp; Signup Links</h2>
                <p className="text-xs text-slate-500">Share these links to expand Dwadie across {overview?.region?.name}. Registrations are automatically attributed to your region without exposing private account credentials.</p>
              </div>

              <div className="rounded-xl bg-violet-50 border border-violet-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-violet-700">Your Unique Referral Code</p>
                  <p className="font-mono text-2xl font-extrabold text-[#07193f]">{referralCode || 'Not assigned'}</p>
                </div>
                {referralCode && (
                  <button
                    type="button"
                    onClick={() => copyText('code', referralCode)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#07193f] px-4 py-2 text-xs font-bold text-white"
                  >
                    {copiedKey === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'code' ? 'Copied' : 'Copy Code'}
                  </button>
                )}
              </div>

              {[
                { key: 'cust', label: 'Customer Registration Link', url: customerRefUrl },
                { key: 'trad', label: 'Trader Registration Link', url: traderRefUrl },
              ].map((link) => (
                <div key={link.key} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900">{link.label}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">{link.url}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(link.key, link.url)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedKey === link.key ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === link.key ? 'Copied' : 'Copy'}
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(`Join Dwadie Ghana using my regional link: ${link.url}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                    >
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'DELIVERY_POINTS' && renderCentresTable(deliveryPoints, 'Delivery Points')}
        {tab === 'COLLECTION_CENTRES' && renderCentresTable(collectionCentres, 'Collection Centres')}

        {tab === 'ISSUES' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form onSubmit={handleSubmitIssue} className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4 h-fit">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-amber-600" />
                <h2 className="font-display text-lg font-extrabold text-[#07193f]">Report Issue to Head Admin</h2>
              </div>
              {issueNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{issueNotice}</div>
              )}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">Scope</label>
                  <select
                    value={issueFacilityType}
                    onChange={(e) => { setIssueFacilityType(e.target.value as 'REGION' | 'DELIVERY_POINT' | 'COLLECTION_CENTRE'); setIssueFacilityId(''); }}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <option value="REGION">Entire Region</option>
                    <option value="DELIVERY_POINT">Delivery Point</option>
                    <option value="COLLECTION_CENTRE">Collection Centre</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Priority</label>
                  <select
                    value={issuePriority}
                    onChange={(e) => setIssuePriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT')}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
              </div>

              {issueFacilityType !== 'REGION' && (
                <div className="text-xs">
                  <label className="mb-1 block font-semibold">Select Centre</label>
                  <select
                    value={issueFacilityId}
                    onChange={(e) => setIssueFacilityId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <option value="">Choose centre...</option>
                    {(issueFacilityType === 'DELIVERY_POINT' ? deliveryPoints : collectionCentres).map((f) => (
                      <option key={f.id} value={f.id}>{f.name} ({f.code})</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="text-xs">
                <label className="mb-1 block font-semibold">Issue Title</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder="e.g. Network outage affecting cash confirmations"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>

              <div className="text-xs">
                <label className="mb-1 block font-semibold">Details</label>
                <textarea
                  rows={4}
                  required
                  minLength={10}
                  value={issueDesc}
                  onChange={(e) => setIssueDesc(e.target.value)}
                  placeholder="Describe the operational problem and any help needed..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>

              <button
                type="submit"
                disabled={issueBusy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#07193f] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#12337d] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {issueBusy ? 'Submitting...' : 'Send Issue Report'}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
              <h2 className="font-display text-lg font-extrabold text-[#07193f]">Submitted Issues ({issues.length})</h2>
              {issues.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">No operational issues reported yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {issues.map((i) => (
                    <div key={i.id} className="py-3.5 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#07193f]">{i.reportRef}</span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{i.priority}</span>
                          <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            i.status === 'RESOLVED' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'
                          }`}>{i.status}</span>
                        </div>
                        <span className="text-slate-400">{new Date(i.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="font-semibold text-slate-900">{i.title}</p>
                      <p className="text-slate-600">{i.description}</p>
                      {i.resolutionNotes && (
                        <p className="text-emerald-700 font-medium">Head Admin response: {i.resolutionNotes}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
