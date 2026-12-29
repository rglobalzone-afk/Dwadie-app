import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  Edit3,
  Globe2,
  Plus,
  RefreshCw,
  Shield,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { PendingDepositApprovalsPanel } from './PendingDepositApprovalsPanel.tsx';

type SubTab = 'REGIONS' | 'MANAGERS' | 'APPROVALS' | 'CENTRES' | 'ISSUES';

interface RegionSummary {
  id: string;
  code: string;
  name: string;
  active: boolean;
  managers: Array<{ staffCode: string; fullName: string; active: boolean }>;
  deliveryPointsCount: number;
  activeDeliveryPointsCount: number;
  collectionCentresCount: number;
  activeCollectionCentresCount: number;
  customersCount: number;
  tradersCount: number;
  pendingCollection: number;
  awaitingApproval: number;
  approvedTotal: string;
  openIssuesCount: number;
}

interface ManagerRow {
  id: string;
  userId: string;
  staffCode: string;
  assignedRegionId: string | null;
  regionName: string;
  referralCode: string | null;
  notes: string;
  active: boolean;
  lastLoginAt: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  userStatus: string;
  attributedCustomers: number;
  attributedTraders: number;
}

interface FacilityRow {
  id: string;
  name: string;
  deliveryCode?: string;
  collectionCode?: string;
  regionId: string;
  regionName: string;
  streetAddress: string;
  operatingHours: string;
  contactPhone?: string;
  cashCollectionEnabled?: boolean;
  establishmentStatus?: string;
  active: boolean;
}

interface IssueRow {
  id: string;
  reportRef: string;
  regionName: string;
  reportedByStaffCode: string;
  facilityType: string;
  facilityName: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  resolutionNotes: string;
  createdAt: string;
}

interface AdminRegionalPayload {
  currencySymbol: string;
  regions: RegionSummary[];
  managers: ManagerRow[];
  deliveryPoints: FacilityRow[];
  collectionCentres: FacilityRow[];
  issues: IssueRow[];
}

export function AdminRegionalManagementPanel() {
  const [subTab, setSubTab] = useState<SubTab>('REGIONS');
  const [data, setData] = useState<AdminRegionalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [approvalRegionFilter, setApprovalRegionFilter] = useState<string>('');

  // Create Manager Modal
  const [showCreateMgr, setShowCreateMgr] = useState(false);
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mRegionId, setMRegionId] = useState('');
  const [mPassword, setMPassword] = useState('');
  const [mStaffCode, setMStaffCode] = useState('');
  const [mNotes, setMNotes] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit Manager Modal
  const [editMgr, setEditMgr] = useState<ManagerRow | null>(null);
  const [eName, setEName] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eRegionId, setERegionId] = useState('');
  const [eNotes, setENotes] = useState('');
  const [ePassword, setEPassword] = useState('');

  // Issue Resolution Modal
  const [resolveIssue, setResolveIssue] = useState<IssueRow | null>(null);
  const [resStatus, setResStatus] = useState<'OPEN' | 'IN_REVIEW' | 'RESOLVED'>('RESOLVED');
  const [resNotes, setResNotes] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/regional/overview');
      const json = (await res.json().catch(() => null)) as (AdminRegionalPayload & { error?: string }) | null;
      if (!res.ok || !json) {
        setError(json?.error || 'Could not load regional management overview.');
        return;
      }
      setData(json);
    } catch {
      setError('Network error while loading regional management data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateManager = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await apiFetch('/api/admin/regional/managers', {
        method: 'POST',
        body: JSON.stringify({
          fullName: mName.trim(),
          phone: mPhone.trim(),
          email: mEmail.trim(),
          assignedRegionId: mRegionId,
          password: mPassword,
          staffCode: mStaffCode.trim() || undefined,
          notes: mNotes.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        manager?: { staffCode: string; referralCode: string; regionName: string };
      } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not create Regional Manager.');
        return;
      }
      setMessage(
        `Regional Manager ${json?.manager?.staffCode} created for ${json?.manager?.regionName} (Referral Code: ${json?.manager?.referralCode}). They sign in at /ops/login.`,
      );
      setShowCreateMgr(false);
      setMName(''); setMPhone(''); setMEmail(''); setMRegionId(''); setMPassword(''); setMStaffCode(''); setMNotes('');
      await loadAll();
    } catch {
      setError('Network error while creating Regional Manager.');
    } finally {
      setBusy(false);
    }
  };

  const openEditManager = (m: ManagerRow) => {
    setEditMgr(m);
    setEName(m.fullName);
    setEPhone(m.phone || '');
    setERegionId(m.assignedRegionId || '');
    setENotes(m.notes || '');
    setEPassword('');
    setError('');
  };

  const handleUpdateManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMgr) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const payload: Record<string, unknown> = {
        fullName: eName.trim(),
        phone: ePhone.trim(),
        assignedRegionId: eRegionId || undefined,
        notes: eNotes.trim(),
      };
      if (ePassword.trim()) payload.newPassword = ePassword.trim();
      const res = await apiFetch(`/api/admin/regional/managers/${editMgr.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error || 'Could not update Regional Manager.');
        return;
      }
      setMessage(`Updated Regional Manager ${editMgr.staffCode}.`);
      setEditMgr(null);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const toggleManagerActive = async (m: ManagerRow) => {
    setError('');
    setMessage('');
    const res = await apiFetch(`/api/admin/regional/managers/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !m.active }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(j?.error || 'Could not update manager status.');
      return;
    }
    setMessage(`Manager ${m.staffCode} ${!m.active ? 'reactivated' : 'suspended'}.`);
    await loadAll();
  };

  const patchFacility = async (
    kind: 'DELIVERY_POINT' | 'COLLECTION_CENTRE',
    id: string,
    patch: Record<string, unknown>,
  ) => {
    setError('');
    setMessage('');
    const res = await apiFetch(`/api/admin/regional/facilities/${kind}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(j?.error || 'Could not update facility settings.');
      return;
    }
    setMessage('Facility settings updated.');
    await loadAll();
  };

  const handleUpdateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveIssue) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/admin/regional/issues/${resolveIssue.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: resStatus, resolutionNotes: resNotes.trim() }),
      });
      if (!res.ok) {
        setError('Could not update issue.');
        return;
      }
      setMessage(`Issue ${resolveIssue.reportRef} updated to ${resStatus}.`);
      setResolveIssue(null);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const sym = data?.currencySymbol || 'GH₵';
  const regionsList = data?.regions ?? [];
  const totalAwaiting = regionsList.reduce((acc, r) => acc + r.awaitingApproval, 0);
  const totalOpenIssues = (data?.issues ?? []).filter((i) => i.status !== 'RESOLVED').length;

  return (
    <div className="space-y-6 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Regional Management</h1>
          <p className="mt-1 text-xs text-slate-400">
            National oversight across all 16 regions of Ghana — Regional Managers, Delivery Points, Collection Centres, physical cash deposit approvals, and issue reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setShowCreateMgr(true); setError(''); }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" /> Create Regional Manager
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">{message}</div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">{error}</div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-800 bg-[#0d1527] p-1.5 text-xs font-bold">
        {(
          [
            { id: 'REGIONS', label: `16 Regions (${regionsList.length})`, icon: Globe2 },
            { id: 'MANAGERS', label: `Regional Managers (${data?.managers.length ?? 0})`, icon: Shield },
            { id: 'APPROVALS', label: `Pending Deposit Approvals (${totalAwaiting})`, icon: Banknote },
            { id: 'CENTRES', label: 'Centres & Cash Control', icon: Building2 },
            { id: 'ISSUES', label: `Operational Issues (${totalOpenIssues})`, icon: AlertTriangle },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-colors ${
              subTab === t.id ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* 16 Regions Grid */}
      {subTab === 'REGIONS' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {regionsList.map((reg) => (
            <div key={reg.id} className="rounded-2xl border border-slate-800 bg-[#111a2e] p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold text-violet-400">{reg.code}</span>
                  <h3 className="font-display text-sm font-extrabold text-white">{reg.name}</h3>
                </div>
                {reg.awaitingApproval > 0 && (
                  <button
                    type="button"
                    onClick={() => { setApprovalRegionFilter(reg.id); setSubTab('APPROVALS'); }}
                    className="rounded-md bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300 border border-sky-500/30"
                  >
                    {reg.awaitingApproval} pending
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-[#0b1120] p-2">
                  <p className="text-slate-400">Customers</p>
                  <p className="font-mono text-sm font-bold text-white">{reg.customersCount}</p>
                </div>
                <div className="rounded-lg bg-[#0b1120] p-2">
                  <p className="text-slate-400">Traders</p>
                  <p className="font-mono text-sm font-bold text-white">{reg.tradersCount}</p>
                </div>
                <div className="rounded-lg bg-[#0b1120] p-2">
                  <p className="text-slate-400">Delivery Pts</p>
                  <p className="font-mono font-bold text-emerald-300">{reg.activeDeliveryPointsCount}/{reg.deliveryPointsCount}</p>
                </div>
                <div className="rounded-lg bg-[#0b1120] p-2">
                  <p className="text-slate-400">Collection Cts</p>
                  <p className="font-mono font-bold text-violet-300">{reg.activeCollectionCentresCount}/{reg.collectionCentresCount}</p>
                </div>
              </div>

              <div className="border-t border-slate-800 pt-2 space-y-1 text-[11px]">
                <p className="text-slate-400">
                  Approved Deposits: <strong className="font-mono text-emerald-300">{sym} {Number(reg.approvedTotal).toFixed(2)}</strong>
                </p>
                <p className="text-slate-400">
                  Manager:{' '}
                  {reg.managers.length > 0
                    ? reg.managers.map((m) => `${m.fullName}${m.active ? '' : ' (Suspended)'}`).join(', ')
                    : <span className="text-amber-400">Unassigned</span>}
                </p>
                {reg.openIssuesCount > 0 && (
                  <p className="text-amber-300 font-semibold">{reg.openIssuesCount} open issue(s)</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Regional Managers List */}
      {subTab === 'MANAGERS' && (
        <div className="rounded-2xl border border-slate-800 bg-[#111a2e] p-5 overflow-x-auto">
          {(data?.managers ?? []).length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">No Regional Managers created yet. Click “Create Regional Manager” to assign a region.</p>
          ) : (
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-3 font-semibold">Manager</th>
                  <th className="pb-3 font-semibold">Region</th>
                  <th className="pb-3 font-semibold">Referral Code</th>
                  <th className="pb-3 font-semibold">Growth (Cust / Trad)</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {(data?.managers ?? []).map((m) => (
                  <tr key={m.id}>
                    <td className="py-3.5">
                      <p className="font-bold text-white">{m.fullName}</p>
                      <p className="font-mono text-[11px] text-violet-300">{m.staffCode}</p>
                      <p className="text-[11px] text-slate-400">{m.email} · {m.phone || '—'}</p>
                    </td>
                    <td className="py-3.5 font-semibold text-slate-200">{m.regionName || 'Unassigned'}</td>
                    <td className="py-3.5 font-mono text-emerald-300">{m.referralCode || '—'}</td>
                    <td className="py-3.5 font-mono">{m.attributedCustomers} / {m.attributedTraders}</td>
                    <td className="py-3.5">
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        m.active ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                      }`}>
                        {m.active ? 'ACTIVE' : 'SUSPENDED'}
                      </span>
                    </td>
                    <td className="py-3.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => openEditManager(m)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-800"
                      >
                        <Edit3 className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleManagerActive(m)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                          m.active ? 'bg-rose-600/20 text-rose-300 hover:bg-rose-600/30' : 'bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30'
                        }`}
                      >
                        {m.active ? <UserX className="h-3 w-3" /> : <UserCheck className="h-3 w-3" />}
                        {m.active ? 'Suspend' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Pending Deposit Approvals */}
      {subTab === 'APPROVALS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="text-slate-400 font-semibold">Filter Region:</label>
            <select
              value={approvalRegionFilter}
              onChange={(e) => setApprovalRegionFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#111a2e] px-3 py-2 text-xs text-white"
            >
              <option value="">All 16 Regions (National)</option>
              {regionsList.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <PendingDepositApprovalsPanel
            theme="dark"
            regionId={approvalRegionFilter || null}
            onActionDone={() => void loadAll()}
          />
        </div>
      )}

      {/* Centres & Cash Control (Reassign Region, Cash Toggle, Establishment Status) */}
      {subTab === 'CENTRES' && (
        <div className="space-y-6">
          {(
            [
              { kind: 'DELIVERY_POINT' as const, title: 'Delivery Points', rows: data?.deliveryPoints ?? [] },
              { kind: 'COLLECTION_CENTRE' as const, title: 'Collection Centres', rows: data?.collectionCentres ?? [] },
            ]
          ).map((group) => (
            <div key={group.kind} className="rounded-2xl border border-slate-800 bg-[#111a2e] p-5 overflow-x-auto space-y-3">
              <h2 className="font-display text-base font-extrabold text-white">{group.title} ({group.rows.length})</h2>
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2.5 font-semibold">Centre</th>
                    <th className="pb-2.5 font-semibold">Assigned Region</th>
                    <th className="pb-2.5 font-semibold">Establishment</th>
                    <th className="pb-2.5 font-semibold">Cash Deposits</th>
                    <th className="pb-2.5 font-semibold">Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {group.rows.map((f) => (
                    <tr key={f.id}>
                      <td className="py-3">
                        <p className="font-bold text-white">{f.name}</p>
                        <p className="font-mono text-[11px] text-violet-300">{f.deliveryCode || f.collectionCode}</p>
                      </td>
                      <td className="py-3">
                        <select
                          value={f.regionId}
                          onChange={(e) => void patchFacility(group.kind, f.id, { regionId: e.target.value })}
                          className="rounded-lg border border-slate-700 bg-[#0b1120] px-2.5 py-1.5 text-xs text-white"
                        >
                          {regionsList.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3">
                        <select
                          value={f.establishmentStatus || 'OPERATIONAL'}
                          onChange={(e) => void patchFacility(group.kind, f.id, { establishmentStatus: e.target.value })}
                          className="rounded-lg border border-slate-700 bg-[#0b1120] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="PLANNING">PLANNING</option>
                          <option value="ESTABLISHING">ESTABLISHING</option>
                          <option value="OPERATIONAL">OPERATIONAL</option>
                          <option value="PAUSED">PAUSED</option>
                        </select>
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => void patchFacility(group.kind, f.id, { cashCollectionEnabled: !(f.cashCollectionEnabled ?? true) })}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                            (f.cashCollectionEnabled ?? true)
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {(f.cashCollectionEnabled ?? true) ? 'Enabled' : 'Disabled'}
                        </button>
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => void patchFacility(group.kind, f.id, { active: !f.active })}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                            f.active
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {f.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* Operational Issues */}
      {subTab === 'ISSUES' && (
        <div className="rounded-2xl border border-slate-800 bg-[#111a2e] p-5 space-y-3">
          {(data?.issues ?? []).length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">No issue reports submitted by Regional Managers yet.</p>
          ) : (
            <div className="divide-y divide-slate-800">
              {(data?.issues ?? []).map((i) => (
                <div key={i.id} className="flex flex-wrap items-start justify-between gap-4 py-4 text-xs">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-violet-300">{i.reportRef}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold">{i.regionName}</span>
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">{i.priority}</span>
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        i.status === 'RESOLVED' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/20 text-sky-300'
                      }`}>{i.status}</span>
                    </div>
                    <p className="font-bold text-white">{i.title}</p>
                    <p className="text-slate-300">{i.description}</p>
                    <p className="text-slate-500">By {i.reportedByStaffCode} · {new Date(i.createdAt).toLocaleString()}</p>
                    {i.resolutionNotes && <p className="text-emerald-300">Resolution: {i.resolutionNotes}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => { setResolveIssue(i); setResStatus((i.status === 'OPEN' || i.status === 'IN_REVIEW' || i.status === 'RESOLVED') ? i.status : 'OPEN'); setResNotes(i.resolutionNotes || ''); }}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    Update Status
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create Manager Modal */}
      {showCreateMgr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <form onSubmit={handleCreateManager} className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#111a2e] p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white">Create Regional Manager</h3>
              <button type="button" onClick={() => setShowCreateMgr(false)}><X className="h-5 w-5 text-slate-400" /></button>
            </div>
            <div className="space-y-3">
              <input required placeholder="Full Name" value={mName} onChange={(e) => setMName(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Phone (e.g. 024...)" value={mPhone} onChange={(e) => setMPhone(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
                <input placeholder="Custom ID (optional)" value={mStaffCode} onChange={(e) => setMStaffCode(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 font-mono text-white" />
              </div>
              <input required type="email" placeholder="Email Address" value={mEmail} onChange={(e) => setMEmail(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
              <select required value={mRegionId} onChange={(e) => setMRegionId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white">
                <option value="">Assign Region (16 regions)...</option>
                {regionsList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <input required type="password" minLength={8} placeholder="Initial Password (min 8 chars)" value={mPassword} onChange={(e) => setMPassword(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
              <input placeholder="Notes (optional)" value={mNotes} onChange={(e) => setMNotes(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateMgr(false)} className="rounded-lg border border-slate-700 px-4 py-2 font-semibold">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-violet-600 px-4 py-2 font-bold text-white hover:bg-violet-500">
                {busy ? 'Creating...' : 'Create Manager'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Manager Modal */}
      {editMgr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <form onSubmit={handleUpdateManager} className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#111a2e] p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white">Edit {editMgr.staffCode}</h3>
              <button type="button" onClick={() => setEditMgr(null)}><X className="h-5 w-5 text-slate-400" /></button>
            </div>
            <div className="space-y-3">
              <input required placeholder="Full Name" value={eName} onChange={(e) => setEName(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
              <input required placeholder="Phone" value={ePhone} onChange={(e) => setEPhone(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
              <select value={eRegionId} onChange={(e) => setERegionId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white">
                {regionsList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <input type="password" minLength={8} placeholder="Reset Password (leave blank to keep)" value={ePassword} onChange={(e) => setEPassword(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
              <input placeholder="Notes" value={eNotes} onChange={(e) => setENotes(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditMgr(null)} className="rounded-lg border border-slate-700 px-4 py-2 font-semibold">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-violet-600 px-4 py-2 font-bold text-white hover:bg-violet-500">
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Resolve Issue Modal */}
      {resolveIssue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <form onSubmit={handleUpdateIssue} className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#111a2e] p-6 space-y-4 text-xs shadow-2xl">
            <h3 className="font-display text-lg font-extrabold text-white">Update Issue {resolveIssue.reportRef}</h3>
            <select value={resStatus} onChange={(e) => setResStatus(e.target.value as 'OPEN' | 'IN_REVIEW' | 'RESOLVED')} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white">
              <option value="OPEN">OPEN</option>
              <option value="IN_REVIEW">IN_REVIEW</option>
              <option value="RESOLVED">RESOLVED</option>
            </select>
            <textarea rows={3} placeholder="Resolution or guidance note for the Regional Manager..." value={resNotes} onChange={(e) => setResNotes(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-[#0b1120] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResolveIssue(null)} className="rounded-lg border border-slate-700 px-4 py-2 font-semibold">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">
                {busy ? 'Saving...' : 'Save Update'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
