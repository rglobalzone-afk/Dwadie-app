import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Store,
  MapPin,
  Warehouse,
  Users,
  Truck,
  AlertTriangle,
  Settings,
  ClipboardList,
  LogOut,
  Search,
  Copy,
  Check,
  Navigation,
  Wallet,
  CreditCard,
  Radio,
  Trash2,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  UserCheck,
  Megaphone,
  Headphones,
  Globe2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { AdminMarketplaceManager } from '../components/AdminMarketplaceManager.tsx';
import { AdminVoiceCostPanel } from '../components/AdminVoiceCostPanel.tsx';
import { AdminCustomersPanel } from '../components/AdminCustomersPanel.tsx';
import { AdminSecurityRecoveryPanel } from '../components/AdminSecurityRecoveryPanel.tsx';
import { AdminAnnouncementsPanel } from '../components/AdminAnnouncementsPanel.tsx';
import { AdminCustomerCarePanel } from '../components/AdminCustomerCarePanel.tsx';
import { AdminRegionalManagementPanel } from '../components/AdminRegionalManagementPanel.tsx';
import { GhanaGpsDeliveryPanel } from '../components/GhanaGpsDeliveryPanel.tsx';
import { VerifiedTag } from '../components/VerificationTag.tsx';
import type { FacilityRecord, LocationTree, PlatformSettings, SponsorAdRecord, TraderRecord } from '../types.ts';

type AdminTab =
  | 'OVERVIEW'
  | 'LEDGER'
  | 'TRANSACTIONS'
  | 'CUSTOMERS'
  | 'TRADERS'
  | 'SUBSCRIPTIONS'
  | 'SPONSORS'
  | 'LOCATIONS'
  | 'REGIONAL'
  | 'FACILITIES'
  | 'STAFF'
  | 'FLEET'
  | 'DISPUTES'
  | 'ANNOUNCEMENTS'
  | 'CUSTOMER_CARE'
  | 'SETTINGS'
  | 'AUDIT';

interface OverviewPayload {
  kpis: {
    totalCustomers: number;
    totalTraders: number;
    pendingTraders: number;
    approvedTraders: number;
    activeLiveSessions: number;
    currentLiveViewers: number;
    totalOrders: number;
    completedOrders: number;
    inTransitOrders: number;
    pendingOrders: number;
    openDisputes: number;
    totalSales: number;
    deliveryRevenue: number;
    collectionCentresCount: number;
    deliveryPointsCount: number;
    vehiclesCount: number;
    driversCount: number;
    confirmedPayments: number;
    totalCustomerWalletBalances?: number;
    totalDeliveryPointCredits?: number;
    totalTraderSettlementsPaid?: number;
    totalPlatformEncounterFees?: number;
    totalLedgerEntries?: number;
  };
  settings: PlatformSettings;
  providers: {
    video: { configured: boolean; provider: string; missingEnv: string[] };
    paymentsConfigured: boolean;
    payments?: { configured: boolean; mode: 'LIVE' | 'TEST' | 'UNCONFIGURED'; channels: string[]; provider: string };
  };
}

export function HeadAdminDashboardPage() {
  const { user, loading: authLoading, logout, refreshSettings } = useAuth();
  const [tab, setTab] = useState<AdminTab>('OVERVIEW');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState('');
  const [transactions, setTransactions] = useState<Array<Record<string, unknown>>>([]);
  const [txQuery, setTxQuery] = useState('');
  const [traders, setTraders] = useState<TraderRecord[]>([]);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [tree, setTree] = useState<LocationTree | null>(null);
  const [facilities, setFacilities] = useState<{ collectionCentres: FacilityRecord[]; deliveryPoints: FacilityRecord[] }>({
    collectionCentres: [],
    deliveryPoints: [],
  });
  const [staff, setStaff] = useState<Array<{ id: string; staffCode: string; fullName: string; email: string; adminRole: string; assignedFacilityId: string | null; active: boolean }>>([]);
  const [fleet, setFleet] = useState<{ vehicles: Array<Record<string, unknown>>; drivers: Array<Record<string, unknown>>; gpsEvents: Array<Record<string, unknown>> }>({
    vehicles: [],
    drivers: [],
    gpsEvents: [],
  });
  const [disputesList, setDisputesList] = useState<Array<Record<string, unknown>>>([]);
  const [auditList, setAuditList] = useState<Array<Record<string, unknown>>>([]);
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [ledgerData, setLedgerData] = useState<{
    customerBalances: Array<{ customerId: string; marketId: string; fullName: string; email: string; isActivated: boolean; totalCredited: string; totalSpent: string; balance: string }>;
    ledgerEntries: Array<{ id: string; entryRef: string; category: string; direction: string; amount: string; description: string; customerMarketId: string | null; traderMarketId: string | null; createdAt: string }>;
    traderSettlements: Array<{ id: string; settlementRef: string; traderMarketId: string | null; traderName: string | null; amount: string; method: string; status: string; receiptRef: string | null; authorisedByName: string | null; authorisedByEmail: string | null; notes: string | null; createdAt: string }>;
    payments: Array<{ id: string; paymentRef: string; purpose: string; provider: string; amount: string; status: string; customerMarketId: string | null; payerName: string | null; payerEmail: string | null; rawStatusNote: string | null; createdAt: string }>;
  }>({ customerBalances: [], ledgerEntries: [], traderSettlements: [], payments: [] });
  const [subscriptionData, setSubscriptionData] = useState<{
    billingConfig?: {
      traderBillingMode: 'DAILY' | 'WEEKLY';
      traderDailyRate: string;
      traderWeeklyRate: string;
      dailyStreamingHours: number;
      currencySymbol: string;
    };
    subscriptions: Array<{
      id: string;
      paymentRef: string;
      provider: string;
      amount: string;
      status: string;
      rawStatusNote: string | null;
      createdAt: string;
      traderId: string | null;
      traderMarketId: string | null;
      traderBusinessName: string;
      traderEmail: string | null;
      subscriptionState: TraderRecord['subscriptionState'] | null;
    }>;
    traders: TraderRecord[];
  }>({ subscriptions: [], traders: [] });
  const [billingPlanBusy, setBillingPlanBusy] = useState(false);
  const [sponsorAds, setSponsorAds] = useState<SponsorAdRecord[]>([]);
  const [adSponsorName, setAdSponsorName] = useState('');
  const [adTitle, setAdTitle] = useState('');
  const [adSubtitle, setAdSubtitle] = useState('');
  const [adBadgeLabel, setAdBadgeLabel] = useState('Live Sponsor');
  const [adImageUrl, setAdImageUrl] = useState('');
  const [adCtaLabel, setAdCtaLabel] = useState('Explore Sponsor');
  const [adTargetUrl, setAdTargetUrl] = useState('');
  const [adPriority, setAdPriority] = useState(10);
  const [adIsLive, setAdIsLive] = useState(true);
  const [adActive, setAdActive] = useState(true);
  const [adBusy, setAdBusy] = useState(false);
  const [subDecisionBusy, setSubDecisionBusy] = useState<string | null>(null);
  const [walletDeposits, setWalletDeposits] = useState<
    Array<{
      id: string;
      paymentRef: string;
      amount: string;
      currencyCode: string;
      receiptRef: string | null;
      status: string;
      note: string | null;
      createdAt: string;
      customerMarketId: string | null;
      customerName: string | null;
      customerEmail: string | null;
      currentBalance: string;
    }>
  >([]);
  const [depositBusyId, setDepositBusyId] = useState<string | null>(null);
  const [liveReports, setLiveReports] = useState<Array<Record<string, unknown>>>([]);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Quick forms
  const [locCountryName, setLocCountryName] = useState('');
  const [locCountryCode, setLocCountryCode] = useState('');
  const [facName, setFacName] = useState('');
  const [facKind, setFacKind] = useState<'collection' | 'delivery'>('delivery');
  const [facAreaId, setFacAreaId] = useState('');
  const [facAddress, setFacAddress] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'COLLECTION_POINT_ADMIN' | 'DELIVERY_POINT_ADMIN' | 'MAIN_HEAD_ADMIN'>('COLLECTION_POINT_ADMIN');
  const [staffFacilityId, setStaffFacilityId] = useState('');
  const [vehPlate, setVehPlate] = useState('');
  const [vehType, setVehType] = useState<'MOTORCYCLE' | 'CAR' | 'PICKUP' | 'VAN'>('MOTORCYCLE');
  const [drvName, setDrvName] = useState('');
  const [drvPhone, setDrvPhone] = useState('');
  const [drvLicence, setDrvLicence] = useState('');

  // Editable settings draft
  const [settingsDraft, setSettingsDraft] = useState<Partial<PlatformSettings>>({});
  const [pricingRules, setPricingRules] = useState<Array<{
    id: string;
    name: string;
    countryId: string;
    deliveryMethod: string;
    serviceLevel: string;
    baseFee: string;
    perKgFee: string;
    promoFreeActive: boolean;
    active: boolean;
  }>>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleMethod, setRuleMethod] = useState<'DELIVERY_POINT' | 'HOME_DELIVERY'>('DELIVERY_POINT');
  const [ruleService, setRuleService] = useState<'STANDARD' | 'PREMIUM'>('STANDARD');
  const [ruleBaseFee, setRuleBaseFee] = useState('15.00');
  const [rulePerKgFee, setRulePerKgFee] = useState('1.50');

  const loadAll = async () => {
    setOverviewLoading(true);
    setOverviewError('');
    try {
      const [ovRes, locRes, facRes] = await Promise.all([
        apiFetch('/api/admin/overview'),
        fetch('/api/locations/tree'),
        apiFetch('/api/admin/facilities'),
      ]);
      if (ovRes.ok) {
        const o = (await ovRes.json()) as OverviewPayload;
        setOverview(o);
        setSettingsDraft(o.settings);
      } else {
        const errJson = (await ovRes.json().catch(() => ({}))) as { error?: string };
        setOverviewError(
          ovRes.status === 401
            ? 'Your Head Admin session expired or the server restarted. Please sign in again at /admin/login.'
            : errJson.error || `Could not load Head Admin overview (HTTP ${ovRes.status}).`,
        );
      }
      if (locRes.ok) {
        const t = (await locRes.json()) as LocationTree;
        setTree(t);
        if (t.areas[0] && !facAreaId) setFacAreaId(t.areas[0].id);
      }
      if (facRes.ok) {
        setFacilities((await facRes.json()) as { collectionCentres: FacilityRecord[]; deliveryPoints: FacilityRecord[] });
      }
    } catch {
      setOverviewError('Network error while loading Head Admin data. Please retry.');
    } finally {
      setOverviewLoading(false);
    }
  };

  const loadTab = async (active: AdminTab) => {
    setError('');
    try {
      if (active === 'OVERVIEW') {
        await loadAll();
      } else if (active === 'LEDGER') {
        const [r, dRes] = await Promise.all([
          apiFetch(`/api/admin/ledger?q=${encodeURIComponent(ledgerQuery)}`),
          apiFetch('/api/admin/wallet-deposits'),
        ]);
        if (r.ok) setLedgerData((await r.json()) as typeof ledgerData);
        else setError(`Could not load ledger (HTTP ${r.status}).`);
        if (dRes.ok) {
          const dJson = (await dRes.json()) as { deposits: typeof walletDeposits };
          setWalletDeposits(dJson.deposits || []);
        }
      } else if (active === 'TRANSACTIONS') {
        const r = await apiFetch(`/api/admin/transactions?q=${encodeURIComponent(txQuery)}`);
        if (r.ok) setTransactions(((await r.json()) as { orders: Array<Record<string, unknown>> }).orders);
        else setError(`Could not load orders (HTTP ${r.status}).`);
      } else if (active === 'TRADERS') {
        const r = await apiFetch('/api/admin/traders');
        if (r.ok) {
          setTraders(((await r.json()) as { traders: TraderRecord[] }).traders);
        } else {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          setError(j.error || `Could not load traders (HTTP ${r.status}).`);
        }
      } else if (active === 'SUBSCRIPTIONS') {
        const r = await apiFetch('/api/admin/trader-subscriptions');
        if (r.ok) setSubscriptionData((await r.json()) as typeof subscriptionData);
        else setError(`Could not load trader subscriptions (HTTP ${r.status}).`);
      } else if (active === 'SPONSORS') {
        const r = await apiFetch('/api/admin/sponsor-ads');
        if (r.ok) setSponsorAds(((await r.json()) as { sponsorAds: SponsorAdRecord[] }).sponsorAds || []);
        else setError(`Could not load sponsor ads (HTTP ${r.status}).`);
      } else if (active === 'STAFF') {
        const r = await apiFetch('/api/admin/staff');
        if (r.ok) setStaff(((await r.json()) as { staff: typeof staff }).staff);
        else setError(`Could not load staff directory (HTTP ${r.status}).`);
      } else if (active === 'FLEET') {
        const r = await apiFetch('/api/admin/fleet');
        if (r.ok) setFleet((await r.json()) as typeof fleet);
        else setError(`Could not load fleet data (HTTP ${r.status}).`);
      } else if (active === 'DISPUTES') {
        const [r, repRes] = await Promise.all([
          apiFetch('/api/admin/disputes'),
          apiFetch('/api/admin/live-reports'),
        ]);
        if (r.ok) setDisputesList(((await r.json()) as { disputes: Array<Record<string, unknown>> }).disputes);
        else setError(`Could not load disputes (HTTP ${r.status}).`);
        if (repRes.ok) setLiveReports(((await repRes.json()) as { reports: Array<Record<string, unknown>> }).reports || []);
      } else if (active === 'SETTINGS') {
        const r = await apiFetch('/api/admin/pricing-rules');
        if (r.ok) {
          const json = (await r.json()) as { rules: typeof pricingRules };
          setPricingRules(json.rules || []);
        } else {
          setError(`Could not load pricing rules (HTTP ${r.status}).`);
        }
      } else if (active === 'AUDIT') {
        const r = await apiFetch('/api/admin/audit-events');
        if (r.ok) setAuditList(((await r.json()) as { events: Array<Record<string, unknown>> }).events);
        else setError(`Could not load audit trail (HTTP ${r.status}).`);
      }
    } catch {
      setError('Network error while loading this section. Please try again.');
    }
  };

  useEffect(() => {
    if (user?.role === 'MAIN_HEAD_ADMIN') {
      void loadAll();
    }
  }, [user]);

  useEffect(() => {
    if (user?.role === 'MAIN_HEAD_ADMIN') {
      void loadTab(tab);
    }
  }, [tab, user]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0b1120] text-slate-200 flex flex-col items-center justify-center p-6 text-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-violet-400" />
        <p className="text-sm text-slate-300">Loading Head Admin Control Centre...</p>
      </div>
    );
  }

  if (!user || user.role !== 'MAIN_HEAD_ADMIN') {
    return (
      <div className="min-h-screen bg-[#0b1120] text-white flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-slate-300">Main Head Admin access requires signing in through the separate portal.</p>
        <button onClick={() => navigate('/admin/login')} className="mt-4 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white">
          Go to /admin/login
        </button>
      </div>
    );
  }

  const copyPortalUrl = (path: string) => {
    const full = `${window.location.origin}${path}`;
    void navigator.clipboard.writeText(full);
    setCopiedUrl(path);
    setTimeout(() => setCopiedUrl(null), 1800);
  };

  const reviewTrader = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    setError('');
    setNotice('');
    setReviewBusyId(id);
    try {
      const r = await apiFetch(`/api/admin/traders/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: decision === 'REJECTED' ? 'Verification incomplete' : 'Approved by Head Admin',
        }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setError(j.error || `Could not update trader status (HTTP ${r.status}).`);
        return;
      }
      setNotice(`Trader application ${decision}.`);
      await Promise.all([loadTab('TRADERS'), loadAll()]);
    } catch {
      setError('Network error while updating trader approval status. Please try again.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const createCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await apiFetch('/api/admin/locations/country', {
      method: 'POST',
      body: JSON.stringify({ name: locCountryName, code: locCountryCode }),
    });
    if (r.ok) {
      setNotice('New country added to dynamic location database.');
      setLocCountryName('');
      setLocCountryCode('');
      await loadAll();
    }
  };

  const createFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const r = await apiFetch(`/api/admin/facilities/${facKind}`, {
      method: 'POST',
      body: JSON.stringify({ name: facName, areaId: facAreaId, streetAddress: facAddress }),
    });
    const j = (await r.json()) as { error?: string; facility?: { collectionCode?: string; deliveryCode?: string } };
    if (!r.ok) {
      setError(j.error || 'Failed to create facility.');
      return;
    }
    setNotice(`Facility created: ${j.facility?.collectionCode || j.facility?.deliveryCode}`);
    setFacName('');
    setFacAddress('');
    await loadAll();
  };

  const createStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const r = await apiFetch('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify({
        fullName: staffName,
        email: staffEmail,
        password: staffPassword,
        adminRole: staffRole,
        assignedFacilityId: staffRole === 'MAIN_HEAD_ADMIN' ? null : staffFacilityId || null,
      }),
    });
    const j = (await r.json()) as { error?: string; staff?: { staffCode: string } };
    if (!r.ok) {
      setError(j.error || 'Could not create staff account.');
      return;
    }
    setNotice(`Staff account created (${j.staff?.staffCode}). They sign in at ${staffRole === 'MAIN_HEAD_ADMIN' ? '/admin/login' : '/ops/login'}.`);
    setStaffName('');
    setStaffEmail('');
    setStaffPassword('');
    await loadTab('STAFF');
  };

  const createVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await apiFetch('/api/admin/fleet/vehicle', {
      method: 'POST',
      body: JSON.stringify({ plateNumber: vehPlate, vehicleType: vehType }),
    });
    if (r.ok) {
      setNotice('Vehicle added to company fleet.');
      setVehPlate('');
      await loadTab('FLEET');
      await loadAll();
    }
  };

  const createDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await apiFetch('/api/admin/fleet/driver', {
      method: 'POST',
      body: JSON.stringify({ fullName: drvName, phone: drvPhone, licenceNumber: drvLicence }),
    });
    if (r.ok) {
      setNotice('Rider/driver added to fleet.');
      setDrvName('');
      setDrvPhone('');
      setDrvLicence('');
      await loadTab('FLEET');
      await loadAll();
    }
  };

  const decideSubscription = async (paymentId: string, decision: 'APPROVE' | 'REJECT') => {
    setError('');
    setNotice('');
    setSubDecisionBusy(paymentId);
    try {
      const r = await apiFetch(`/api/admin/trader-subscriptions/${paymentId}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: decision === 'APPROVE' ? 'Approved by Head Admin — account block lifted' : 'Receipt could not be verified',
        }),
      });
      const j = (await r.json()) as { error?: string; result?: { paymentRef: string; traderMarketId: string; decision: string } };
      if (!r.ok) {
        setError(j.error || 'Could not update subscription approval.');
        return;
      }
      setNotice(
        decision === 'APPROVE'
          ? `Approved ${j.result?.paymentRef} for ${j.result?.traderMarketId}. Trader account unlocked automatically for the next billing month.`
          : `Rejected subscription confirmation ${j.result?.paymentRef}.`,
      );
      await loadTab('SUBSCRIPTIONS');
      await loadAll();
    } finally {
      setSubDecisionBusy(null);
    }
  };

  const createSponsorAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setAdBusy(true);
    try {
      const r = await apiFetch('/api/admin/sponsor-ads', {
        method: 'POST',
        body: JSON.stringify({
          sponsorName: adSponsorName.trim(),
          title: adTitle.trim(),
          subtitle: adSubtitle.trim(),
          badgeLabel: adBadgeLabel.trim() || 'Live Sponsor',
          imageUrl: adImageUrl.trim() || undefined,
          ctaLabel: adCtaLabel.trim() || 'Explore Sponsor',
          targetUrl: adTargetUrl.trim() || undefined,
          priority: Number(adPriority) || 10,
          isLive: adIsLive,
          active: adActive,
        }),
      });
      const j = (await r.json()) as { error?: string; ad?: SponsorAdRecord };
      if (!r.ok) {
        setError(j.error || 'Could not publish sponsor ad.');
        return;
      }
      setNotice(`Sponsor ad published for ${j.ad?.sponsorName}. Visible live on the landing page.`);
      setAdSponsorName('');
      setAdTitle('');
      setAdSubtitle('');
      setAdImageUrl('');
      setAdTargetUrl('');
      await loadTab('SPONSORS');
    } finally {
      setAdBusy(false);
    }
  };

  const toggleSponsorAd = async (ad: SponsorAdRecord, patch: { active?: boolean; isLive?: boolean }) => {
    setError('');
    const r = await apiFetch(`/api/admin/sponsor-ads/${ad.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setError(j.error || 'Could not update sponsor ad.');
      return;
    }
    setNotice(`Updated sponsor ad "${ad.sponsorName}".`);
    await loadTab('SPONSORS');
  };

  const deleteSponsorAd = async (ad: SponsorAdRecord) => {
    setError('');
    const r = await apiFetch(`/api/admin/sponsor-ads/${ad.id}`, { method: 'DELETE' });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setError(j.error || 'Could not delete sponsor ad.');
      return;
    }
    setNotice(`Removed sponsor ad "${ad.sponsorName}".`);
    await loadTab('SPONSORS');
  };

  const saveBillingPlan = async (overrideMode?: 'DAILY' | 'WEEKLY') => {
    setError('');
    setNotice('');
    setBillingPlanBusy(true);
    const nextMode = overrideMode ?? (settingsDraft.traderBillingMode === 'WEEKLY' ? 'WEEKLY' : 'DAILY');
    try {
      const r = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          traderBillingMode: nextMode,
          traderDailyRate: Number(settingsDraft.traderDailyRate ?? subscriptionData.billingConfig?.traderDailyRate ?? 5),
          traderWeeklyRate: Number(settingsDraft.traderWeeklyRate ?? subscriptionData.billingConfig?.traderWeeklyRate ?? 25),
        }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setError(j.error || 'Could not update trader subscription billing plan.');
        return;
      }
      setSettingsDraft((prev) => ({ ...prev, traderBillingMode: nextMode }));
      setNotice(
        nextMode === 'WEEKLY'
          ? 'Trader subscription switched to Weekly Subscription.'
          : 'Trader subscription switched to Daily Pay-As-You-Go.',
      );
      await refreshSettings();
      await Promise.all([loadAll(), loadTab('SUBSCRIPTIONS')]);
    } finally {
      setBillingPlanBusy(false);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await apiFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        brandName: settingsDraft.brandName,
        tagline: settingsDraft.tagline,
        customerActivationFee: Number(settingsDraft.customerActivationFee),
        traderSubscriptionFee: Number(settingsDraft.traderSubscriptionFee),
        traderDailyRate: Number(settingsDraft.traderDailyRate ?? 5),
        traderBillingMode: settingsDraft.traderBillingMode === 'WEEKLY' ? 'WEEKLY' : 'DAILY',
        traderWeeklyRate: Number(settingsDraft.traderWeeklyRate ?? 25),
        dailyStreamingHours: Number(settingsDraft.dailyStreamingHours ?? 4),
        traderTrialDays: Number(settingsDraft.traderTrialDays),
        billingDayOfMonth: Number(settingsDraft.billingDayOfMonth ?? 29),
        gracePeriodDays: Number(settingsDraft.gracePeriodDays ?? 1),
        traderOrderFee: Number(settingsDraft.traderOrderFee),
        khayaAssistanceFee: Number(settingsDraft.khayaAssistanceFee ?? 3),
        productsHandlingFee: Number(settingsDraft.productsHandlingFee ?? 2),
        customerReferralReward: Number(settingsDraft.customerReferralReward),
        traderReferralReward: Number(settingsDraft.traderReferralReward),
        maxLiveSpeakers: Number(settingsDraft.maxLiveSpeakers),
        standardMaxWaitMinutes: Number(settingsDraft.standardMaxWaitMinutes),
        smsOtpEnabled: Boolean(settingsDraft.smsOtpEnabled),
        whatsappOtpEnabled: Boolean(settingsDraft.whatsappOtpEnabled),
        customerActivationFeeEnabled: Boolean(settingsDraft.customerActivationFeeEnabled),
      }),
    });
    if (r.ok) {
      setNotice('Platform settings saved and audited.');
      await refreshSettings();
      await loadAll();
    }
  };

  const createPricingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const countryId = tree?.countries[0]?.id;
    if (!countryId) {
      setError('Add a country in Locations before creating delivery fare rules.');
      return;
    }
    setError('');
    setNotice('');
    const r = await apiFetch('/api/admin/pricing-rules', {
      method: 'POST',
      body: JSON.stringify({
        name: ruleName.trim(),
        countryId,
        deliveryMethod: ruleMethod,
        serviceLevel: ruleService,
        baseFee: Number(ruleBaseFee),
        perKgFee: Number(rulePerKgFee),
      }),
    });
    const json = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) {
      setError(json.error || 'Could not add delivery fare rule.');
      return;
    }
    setRuleName('');
    setNotice('Delivery fare rule added.');
    await loadTab('SETTINGS');
  };

  const handleDepositDecision = async (depositId: string, decision: 'APPROVE' | 'REJECT') => {
    setError('');
    setNotice('');
    setDepositBusyId(depositId);
    try {
      const res = await apiFetch(`/api/admin/wallet-deposits/${depositId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; payment?: { paymentRef: string }; balanceAfter?: string };
      if (!res.ok) {
        setError(json.error || 'Could not update cash deposit.');
        return;
      }
      setNotice(
        decision === 'APPROVE'
          ? `Deposit ${json.payment?.paymentRef || ''} approved and credited! Customer balance: ${sym} ${json.balanceAfter || '0.00'}.`
          : `Deposit ${json.payment?.paymentRef || ''} rejected.`,
      );
      await loadTab('LEDGER');
      await loadAll();
    } finally {
      setDepositBusyId(null);
    }
  };

  const sym = overview?.settings.currencySymbol || 'GH₵';
  const kpis = overview?.kpis;
  const totalOrdersForDonut = Math.max(1, kpis?.totalOrders ?? 0);
  const compPct = Math.round(((kpis?.completedOrders ?? 0) / totalOrdersForDonut) * 100);
  const transitPct = Math.round(((kpis?.inTransitOrders ?? 0) / totalOrdersForDonut) * 100);

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'OVERVIEW', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'LEDGER', label: 'Balances & Ledger', icon: Wallet },
    { id: 'SUBSCRIPTIONS', label: 'Subscriptions', icon: CreditCard },
    { id: 'SPONSORS', label: 'Sponsor Ads', icon: Radio },
    { id: 'TRANSACTIONS', label: 'Orders', icon: ShoppingCart },
    { id: 'CUSTOMERS', label: 'Customers', icon: UserCheck },
    { id: 'TRADERS', label: 'Traders', icon: Store },
    { id: 'LOCATIONS', label: 'Marketplace', icon: MapPin },
    { id: 'REGIONAL', label: 'Regional Management', icon: Globe2 },
    { id: 'FACILITIES', label: 'Facilities', icon: Warehouse },
    { id: 'STAFF', label: 'Staff & URLs', icon: Users },
    { id: 'FLEET', label: 'Fleet Centre', icon: Truck },
    { id: 'ANNOUNCEMENTS', label: 'Announcements', icon: Megaphone },
    { id: 'CUSTOMER_CARE', label: 'Customer Care', icon: Headphones },
    { id: 'DISPUTES', label: 'Disputes', icon: AlertTriangle },
    { id: 'SETTINGS', label: 'Settings', icon: Settings },
    { id: 'AUDIT', label: 'Audit Trail', icon: ClipboardList },
  ];

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex">
      {/* Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-800 bg-[#0d1527] p-4">
        <div className="px-3 py-2 mb-4">
          <p className="font-display text-xl font-bold text-white">{overview?.settings.brandName || 'Dwadie'}</p>
          <p className="text-xs text-slate-400">Main Head Admin</p>
        </div>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                tab === item.id
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="border-t border-slate-800 pt-4 mt-4">
          <p className="px-3 text-xs font-medium text-white truncate">{user.fullName}</p>
          <p className="px-3 font-mono text-[11px] text-slate-500">{user.adminAccount?.staffCode}</p>
          <button
            onClick={async () => { await logout(); navigate('/admin/login', true); }}
            className="mt-3 flex w-full items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="border-b border-slate-800 bg-[#0d1527]/80 px-4 py-3 sm:px-6 sm:py-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-white">
              Global Operations Control Centre
            </h1>
            <p className="text-xs text-slate-400 break-words">
              {overview
                ? `${
                    overview.providers.paymentsConfigured
                      ? `Paystack ${overview.providers.payments?.mode || 'ACTIVE'} (MoMo & Card)`
                      : 'Payment gateway awaiting PAYSTACK_SECRET_KEY'
                  } · ${overview.providers.video.configured ? 'Dwadie Live video active' : 'Real-time chat active'}`
                : overviewLoading
                  ? 'Loading gateway status…'
                  : 'Gateway status unavailable until overview loads'}
            </p>
          </div>
          <div className="flex w-full gap-2 overflow-x-auto pb-1 lg:hidden">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs ${tab === item.id ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-6 overflow-y-auto">
          {error && <div className="rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200">{error}</div>}
          {overviewError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-xs text-red-200">
              <span>{overviewError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600/80 px-3 py-1.5 font-semibold text-white hover:bg-red-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/admin/login')}
                  className="rounded-lg border border-red-400/50 px-3 py-1.5 font-semibold text-red-100 hover:bg-red-900/50"
                >
                  Sign In Again
                </button>
              </div>
            </div>
          )}
          {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-3 text-xs text-emerald-200">{notice}</div>}

          {tab === 'OVERVIEW' && !kpis && (
            <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center text-sm text-slate-300">
              {overviewLoading ? (
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
                  <span>Loading global marketplace metrics...</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-slate-300">{overviewError || 'Dashboard metrics have not loaded yet.'}</p>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Load Dashboard
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'OVERVIEW' && kpis && (
            <div className="space-y-6">
              {/* Separated Login URL Quick Reference */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-violet-500/30 bg-[#111827] p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-violet-300">Head Admin Separate Login Link</p>
                    <p className="font-mono text-sm font-semibold text-white mt-0.5">/admin/login</p>
                  </div>
                  <button
                    onClick={() => copyPortalUrl('/admin/login')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                  >
                    {copiedUrl === '/admin/login' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUrl === '/admin/login' ? 'Copied' : 'Copy Link'}
                  </button>
                </div>
                <div className="rounded-2xl border border-teal-500/30 bg-[#111827] p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-teal-300">Shared Collection &amp; Delivery Ops Link</p>
                    <p className="font-mono text-sm font-semibold text-white mt-0.5">/ops/login</p>
                  </div>
                  <button
                    onClick={() => copyPortalUrl('/ops/login')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500"
                  >
                    {copiedUrl === '/ops/login' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUrl === '/ops/login' ? 'Copied' : 'Copy Link'}
                  </button>
                </div>
              </div>

              {/* 5 KPI Cards matching DeliverX layout */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5">
                  <p className="text-xs text-blue-100">Total Orders</p>
                  <p className="mt-2 font-mono text-3xl font-bold tabular-nums">{kpis.totalOrders}</p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-5">
                  <p className="text-xs text-emerald-100">Completed</p>
                  <p className="mt-2 font-mono text-3xl font-bold tabular-nums">{kpis.completedOrders}</p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 p-5">
                  <p className="text-xs text-amber-100">Pending Traders</p>
                  <p className="mt-2 font-mono text-3xl font-bold tabular-nums">{kpis.pendingTraders}</p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-violet-600 to-purple-700 p-5">
                  <p className="text-xs text-violet-100">Live Viewers</p>
                  <p className="mt-2 font-mono text-3xl font-bold tabular-nums">{kpis.currentLiveViewers}</p>
                </div>
                <div className="rounded-2xl bg-gradient-to-br from-pink-600 to-rose-700 p-5">
                  <p className="text-xs text-pink-100">Gross Sales</p>
                  <p className="mt-2 font-mono text-2xl font-bold tabular-nums">{sym} {kpis.totalSales.toFixed(0)}</p>
                </div>
              </div>

              {/* Recorded Customers & Traders Quick Access */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setTab('CUSTOMERS')}
                  className="rounded-2xl border border-cyan-500/30 bg-[#111827] p-5 text-left hover:border-cyan-400 transition-colors flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-xs text-cyan-300">Recorded Customers &amp; Purchases</p>
                    <p className="mt-1 font-mono text-3xl font-bold text-white tabular-nums">{kpis.totalCustomers}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Click to inspect purchase list, items, traders &amp; deliveries</p>
                  </div>
                  <UserCheck className="h-7 w-7 text-cyan-400 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setTab('TRADERS')}
                  className="rounded-2xl border border-violet-500/30 bg-[#111827] p-5 text-left hover:border-violet-400 transition-colors flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-xs text-violet-300">Recorded Traders</p>
                    <p className="mt-1 font-mono text-3xl font-bold text-white tabular-nums">{kpis.totalTraders}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {kpis.approvedTraders} approved · {kpis.pendingTraders} pending review
                    </p>
                  </div>
                  <Store className="h-7 w-7 text-violet-400 shrink-0" />
                </button>
              </div>

              {/* Financial Controls Row: Balances, Delivery Credits, Trader Settlements, Encounter Fees */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  onClick={() => setTab('LEDGER')}
                  className="rounded-2xl border border-emerald-500/30 bg-[#111827] p-5 text-left hover:border-emerald-400 transition-colors"
                >
                  <p className="text-xs text-emerald-300">Customer Funding Balances</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                    {sym} {(kpis.totalCustomerWalletBalances ?? 0).toFixed(2)}
                  </p>
                </button>
                <button
                  onClick={() => setTab('LEDGER')}
                  className="rounded-2xl border border-teal-500/30 bg-[#111827] p-5 text-left hover:border-teal-400 transition-colors"
                >
                  <p className="text-xs text-teal-300">Delivery Point Cash Credits</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                    {sym} {(kpis.totalDeliveryPointCredits ?? 0).toFixed(2)}
                  </p>
                </button>
                <button
                  onClick={() => setTab('LEDGER')}
                  className="rounded-2xl border border-amber-500/30 bg-[#111827] p-5 text-left hover:border-amber-400 transition-colors"
                >
                  <p className="text-xs text-amber-300">Trader Physical Settlements Paid</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                    {sym} {(kpis.totalTraderSettlementsPaid ?? 0).toFixed(2)}
                  </p>
                </button>
                <button
                  onClick={() => setTab('LEDGER')}
                  className="rounded-2xl border border-violet-500/30 bg-[#111827] p-5 text-left hover:border-violet-400 transition-colors"
                >
                  <p className="text-xs text-violet-300">Encounter Fees Earned</p>
                  <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                    {sym} {(kpis.totalPlatformEncounterFees ?? 0).toFixed(2)}
                  </p>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Order Status Donut */}
                <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#111827] p-6">
                  <h2 className="font-display text-base font-bold text-white mb-4">Order Status Distribution</h2>
                  <div className="flex items-center gap-6">
                    <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0">
                      <circle cx="60" cy="60" r="46" fill="none" stroke="#1e293b" strokeWidth="14" />
                      <circle
                        cx="60"
                        cy="60"
                        r="46"
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="14"
                        strokeDasharray={`${(compPct / 100) * 289} 289`}
                        transform="rotate(-90 60 60)"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r="46"
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="14"
                        strokeDasharray={`${(transitPct / 100) * 289} 289`}
                        strokeDashoffset={-((compPct / 100) * 289)}
                        transform="rotate(-90 60 60)"
                      />
                      <text x="60" y="58" textAnchor="middle" className="fill-white text-xl font-bold font-mono">
                        {kpis.totalOrders}
                      </text>
                      <text x="60" y="74" textAnchor="middle" className="fill-slate-400 text-[10px]">
                        Orders
                      </text>
                    </svg>
                    <div className="space-y-2.5 text-xs">
                      <p className="text-emerald-400 tabular-nums">Delivered: {kpis.completedOrders}</p>
                      <p className="text-amber-400 tabular-nums">In Transit: {kpis.inTransitOrders}</p>
                      <p className="text-rose-400 tabular-nums">Pending: {kpis.pendingOrders}</p>
                      <p className="text-slate-400 tabular-nums pt-2 border-t border-slate-800">
                        Collection Hubs: {kpis.collectionCentresCount} · Delivery Points: {kpis.deliveryPointsCount}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Live Fleet & GPS Telemetry Honesty Panel */}
                <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#111827] p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                      <Navigation className="h-4 w-4 text-violet-400" />
                      Fleet GPS Telemetry Readiness
                    </h2>
                    <span className="font-mono text-xs text-slate-400">
                      {kpis.vehiclesCount} vehicles · {kpis.driversCount} drivers
                    </span>
                  </div>
                  <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-6 text-center">
                    <p className="text-sm font-medium text-slate-200">
                      Awaiting real mobile / hardware GPS pings
                    </p>
                    <p className="mt-1.5 text-xs text-slate-400 max-w-md mx-auto">
                      No fabricated vehicle markers are displayed. Once rider devices post consent-verified coordinates to <span className="font-mono text-violet-300">POST /api/fleet/gps-events</span>, live positions appear here.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'LEDGER' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">All Balances, Cash Credits, Settlements &amp; Ledger</h2>
                  <p className="text-xs text-slate-400">Live master visibility across Delivery Points, Collection Centres, and Marketplace payments.</p>
                </div>
                <div className="flex gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                    <input
                      value={ledgerQuery}
                      onChange={(e) => setLedgerQuery(e.target.value)}
                      placeholder="Filter Market ID, receipt, ref..."
                      className="rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white w-64"
                    />
                  </div>
                  <button onClick={() => void loadTab('LEDGER')} className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white">
                    Refresh
                  </button>
                </div>
              </div>

              {/* Pending Delivery Point Cash Deposits awaiting Head Admin confirmation */}
              <div className="overflow-x-auto rounded-2xl border border-amber-500/30 bg-[#111827] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Delivery Point Cash Deposits ({walletDeposits.filter((d) => d.status === 'PENDING_ADMIN_APPROVAL').length} pending approval)
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Confirm verified cash receipts from Delivery Points to credit the customer&apos;s closed-loop Dwadie Shopping Balance.
                    </p>
                  </div>
                </div>
                {walletDeposits.length === 0 ? (
                  <p className="text-xs text-slate-400">No Delivery Point cash deposits recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-2 pr-4">Ref</th>
                        <th className="py-2 pr-4">Customer</th>
                        <th className="py-2 pr-4">Receipt</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {walletDeposits.map((dep) => (
                        <tr key={dep.id}>
                          <td className="py-2.5 pr-4 font-mono text-amber-300">{dep.paymentRef}</td>
                          <td className="py-2.5 pr-4 text-white">
                            <span className="font-mono text-violet-300">{dep.customerMarketId || '—'}</span>
                            <span className="ml-1.5 text-slate-300">{dep.customerName || ''}</span>
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-slate-300">{dep.receiptRef || '—'}</td>
                          <td className="py-2.5 pr-4 text-right font-mono font-bold text-emerald-300 tabular-nums">
                            {sym} {Number(dep.amount).toFixed(2)}
                          </td>
                          <td className="py-2.5 pr-4">
                            {dep.status === 'PENDING_ADMIN_APPROVAL' ? (
                              <span className="font-semibold text-amber-300">Pending Approval</span>
                            ) : dep.status === 'CONFIRMED' ? (
                              <span className="font-semibold text-emerald-400">Approved &amp; Credited</span>
                            ) : (
                              <span className="font-semibold text-rose-400">Rejected</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            {dep.status === 'PENDING_ADMIN_APPROVAL' ? (
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  disabled={depositBusyId === dep.id}
                                  onClick={() => void handleDepositDecision(dep.id, 'APPROVE')}
                                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                >
                                  {depositBusyId === dep.id ? '...' : 'Approve & Credit'}
                                </button>
                                <button
                                  type="button"
                                  disabled={depositBusyId === dep.id}
                                  onClick={() => void handleDepositDecision(dep.id, 'REJECT')}
                                  className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-500">{new Date(dep.createdAt).toLocaleDateString()}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>

              {/* Customer Funding Balances */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827] p-5">
                <h3 className="text-sm font-bold text-white mb-3">Customer Funding Balances ({ledgerData.customerBalances.length})</h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Market ID</th>
                      <th className="py-2 pr-4">Customer</th>
                      <th className="py-2 pr-4">Activation</th>
                      <th className="py-2 pr-4 text-right">Total Funded</th>
                      <th className="py-2 pr-4 text-right">Total Spent</th>
                      <th className="py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {ledgerData.customerBalances.map((c) => (
                      <tr key={c.customerId}>
                        <td className="py-2.5 pr-4 font-mono text-violet-300">{c.marketId}</td>
                        <td className="py-2.5 pr-4 text-white">{c.fullName} <span className="text-slate-500">· {c.email}</span></td>
                        <td className="py-2.5 pr-4">{c.isActivated ? <span className="text-emerald-400">Activated</span> : <span className="text-slate-400">Pending</span>}</td>
                        <td className="py-2.5 pr-4 text-right font-mono text-emerald-300 tabular-nums">{sym} {c.totalCredited}</td>
                        <td className="py-2.5 pr-4 text-right font-mono text-slate-400 tabular-nums">{sym} {c.totalSpent}</td>
                        <td className="py-2.5 text-right font-mono font-bold text-white tabular-nums">{sym} {c.balance}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Physical Trader Settlements (from Collection Centres) */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827] p-5">
                <h3 className="text-sm font-bold text-white mb-3">Physical Trader Settlements ({ledgerData.traderSettlements.length})</h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Ref</th>
                      <th className="py-2 pr-4">Trader</th>
                      <th className="py-2 pr-4">Method &amp; Receipt</th>
                      <th className="py-2 pr-4">Settled By</th>
                      <th className="py-2 pr-4 text-right">Amount</th>
                      <th className="py-2">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {ledgerData.traderSettlements.map((st) => (
                      <tr key={st.id}>
                        <td className="py-2.5 pr-4 font-mono text-white">{st.settlementRef}</td>
                        <td className="py-2.5 pr-4">{st.traderName} <span className="font-mono text-slate-400">{st.traderMarketId}</span></td>
                        <td className="py-2.5 pr-4 text-amber-300">{st.method} · <span className="font-mono text-slate-300">{st.receiptRef || '—'}</span></td>
                        <td className="py-2.5 pr-4 text-slate-400">{st.authorisedByEmail || st.authorisedByName || '—'}</td>
                        <td className="py-2.5 pr-4 text-right font-mono font-bold text-emerald-400 tabular-nums">{sym} {Number(st.amount).toFixed(2)}</td>
                        <td className="py-2.5 text-slate-500">{new Date(st.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                    {ledgerData.traderSettlements.length === 0 && (
                      <tr><td colSpan={6} className="py-6 text-center text-slate-500">No trader settlements recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* All Payments (Delivery Point Cash Top-ups, Online Top-ups, Activations, Orders) */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827] p-5">
                <h3 className="text-sm font-bold text-white mb-3">All Payments &amp; Top-Ups ({ledgerData.payments.length})</h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Payment Ref</th>
                      <th className="py-2 pr-4">Purpose</th>
                      <th className="py-2 pr-4">Provider</th>
                      <th className="py-2 pr-4">Customer</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4 text-right">Amount</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {ledgerData.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-4 font-mono text-white">{p.paymentRef}</td>
                        <td className="py-2.5 pr-4 text-violet-300">{p.purpose}</td>
                        <td className="py-2.5 pr-4 text-slate-300">{p.provider}</td>
                        <td className="py-2.5 pr-4 font-mono text-slate-300">{p.customerMarketId || p.payerEmail || '—'}</td>
                        <td className="py-2.5 pr-4 text-emerald-300">{p.status}</td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{sym} {Number(p.amount).toFixed(2)}</td>
                        <td className="py-2.5 text-slate-400 max-w-xs truncate">{p.rawStatusNote || '—'}</td>
                      </tr>
                    ))}
                    {ledgerData.payments.length === 0 && (
                      <tr><td colSpan={7} className="py-6 text-center text-slate-500">No payments recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Complete Platform Ledger */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827] p-5">
                <h3 className="text-sm font-bold text-white mb-3">Complete Platform Ledger ({ledgerData.ledgerEntries.length})</h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Entry Ref</th>
                      <th className="py-2 pr-4">Category</th>
                      <th className="py-2 pr-4">Description</th>
                      <th className="py-2 pr-4 text-right">Amount</th>
                      <th className="py-2">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {ledgerData.ledgerEntries.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 pr-4 font-mono text-slate-300">{l.entryRef}</td>
                        <td className="py-2.5 pr-4 text-violet-300">{l.category}</td>
                        <td className="py-2.5 pr-4 text-slate-200">{l.description}</td>
                        <td className={`py-2.5 pr-4 text-right font-mono font-bold tabular-nums ${l.direction === 'CREDIT' ? 'text-emerald-400' : 'text-rose-300'}`}>
                          {l.direction === 'CREDIT' ? '+' : '-'}{sym} {Number(l.amount).toFixed(2)}
                        </td>
                        <td className="py-2.5 text-slate-500">{new Date(l.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                    {ledgerData.ledgerEntries.length === 0 && (
                      <tr><td colSpan={5} className="py-6 text-center text-slate-500">No ledger entries yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'TRANSACTIONS' && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    value={txQuery}
                    onChange={(e) => setTxQuery(e.target.value)}
                    placeholder="Search Order Ref, Customer Market ID, Delivery ID..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white"
                  />
                </div>
                <button onClick={() => void loadTab('TRANSACTIONS')} className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white">
                  Search
                </button>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Order Ref</th>
                      <th className="px-4 py-3">Customer ID</th>
                      <th className="px-4 py-3">Delivery Point</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {transactions.map((t) => (
                      <tr key={String(t.id)} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-white">{String(t.orderRef)}</td>
                        <td className="px-4 py-3 font-mono text-slate-300">{String(t.customerMarketId)}</td>
                        <td className="px-4 py-3 font-mono text-slate-400">{String(t.snapshotDeliveryCode || 'N/A')}</td>
                        <td className="px-4 py-3 text-violet-300">{String(t.status)}</td>
                        <td className="px-4 py-3 text-amber-300">{String(t.paymentStatus)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{sym} {String(t.totalPayableAmount)}</td>
                      </tr>
                    ))}
                    {transactions.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No transactions found.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'CUSTOMERS' && <AdminCustomersPanel currencySymbol={sym} />}

          {tab === 'ANNOUNCEMENTS' && <AdminAnnouncementsPanel />}

          {tab === 'CUSTOMER_CARE' && <AdminCustomerCarePanel />}
          {tab === 'REGIONAL' && <AdminRegionalManagementPanel />}

          {tab === 'TRADERS' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Registered Traders</h2>
                  <p className="text-xs text-slate-400">
                    {traders.length} total · {traders.filter((t) => t.verificationStatus === 'PENDING_VERIFICATION').length} pending review · {traders.filter((t) => t.verificationStatus === 'APPROVED').length} approved
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void Promise.all([loadAll(), loadTab('TRADERS')])}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
              </div>
              {traders.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-[#111827] px-5 py-10 text-center text-xs text-slate-400">
                  No registered traders found yet. New trader sign-ups appear here immediately.
                </div>
              ) : (
                traders.map((t) => (
                  <div key={t.id} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-xs text-violet-300">
                          {t.marketId}
                          {t.pickupTag ? ` · Tag: ${t.pickupTag}` : ''}
                          {' '}· Plan: {t.subscriptionStatus}
                        </p>
                        {t.verificationStatus === 'APPROVED' ? (
                          <VerifiedTag variant="dark" compact />
                        ) : (
                          <span className="rounded-full border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            {t.verificationStatus.replace(/_/g, ' ')}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 text-base font-bold text-white flex flex-wrap items-center gap-2">
                        {t.businessName}
                      </h3>
                      <p className="text-xs text-slate-400">
                        {t.marketLocation || t.marketCorner
                          ? `${[t.marketCorner, t.marketLocation].filter(Boolean).join(', ')} · `
                          : ''}
                        {t.businessAddress}
                      </p>
                      {(t.ownerName || t.ownerEmail || t.ownerPhone || t.createdAt) && (
                        <p className="mt-1 text-[11px] text-slate-500 break-words">
                          {[
                            t.ownerName,
                            t.ownerPhone,
                            t.ownerEmail && !t.ownerEmail.endsWith('@whatsapp.dwadie.local') ? t.ownerEmail : null,
                            t.createdAt ? `Joined ${new Date(t.createdAt).toLocaleString()}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {t.verificationStatus !== 'APPROVED' && (
                        <button
                          type="button"
                          disabled={reviewBusyId === t.id}
                          onClick={() => void reviewTrader(t.id, 'APPROVED')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        >
                          {reviewBusyId === t.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          {reviewBusyId === t.id ? 'Updating...' : 'Approve + Start Trial'}
                        </button>
                      )}
                      {t.verificationStatus === 'PENDING_VERIFICATION' && (
                        <button
                          type="button"
                          disabled={reviewBusyId === t.id}
                          onClick={() => void reviewTrader(t.id, 'REJECTED')}
                          className="rounded-lg border border-red-500/40 bg-red-950/40 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-900/60 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'SUBSCRIPTIONS' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Trader Subscriptions &amp; Cash Approvals</h2>
                  <p className="text-xs text-slate-400">
                    Switch between Daily Pay-As-You-Go and Weekly Subscription billing, set rates, and approve cash receipts logged by Collection Centres.
                  </p>
                </div>
                <button
                  onClick={() => void loadTab('SUBSCRIPTIONS')}
                  className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  Refresh
                </button>
              </div>

              {/* Active Billing Mode Switcher (Daily <-> Weekly) */}
              <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Trader Subscription Plan Mode</h3>
                    <p className="text-xs text-slate-400">
                      Currently active:{' '}
                      <strong className="text-violet-300">
                        {(settingsDraft.traderBillingMode ?? subscriptionData.billingConfig?.traderBillingMode ?? 'DAILY') === 'WEEKLY'
                          ? `Weekly Subscription (${sym} ${Number(settingsDraft.traderWeeklyRate ?? subscriptionData.billingConfig?.traderWeeklyRate ?? 25).toFixed(2)}/week)`
                          : `Daily Pay-As-You-Go (${sym} ${Number(settingsDraft.traderDailyRate ?? subscriptionData.billingConfig?.traderDailyRate ?? 5).toFixed(2)}/day)`}
                      </strong>
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1 text-xs">
                    {(['DAILY', 'WEEKLY'] as const).map((mode) => {
                      const active = (settingsDraft.traderBillingMode ?? subscriptionData.billingConfig?.traderBillingMode ?? 'DAILY') === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          disabled={billingPlanBusy}
                          onClick={() => setSettingsDraft((prev) => ({ ...prev, traderBillingMode: mode }))}
                          className={`rounded-lg px-3.5 py-1.5 font-semibold transition-colors ${
                            active ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {mode === 'DAILY' ? 'Daily Pay-As-You-Go' : 'Weekly Subscription'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs items-end">
                  <div>
                    <label className="mb-1 block text-slate-400">Daily Rate ({sym} / day)</label>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step="0.01"
                      value={settingsDraft.traderDailyRate ?? subscriptionData.billingConfig?.traderDailyRate ?? '5.00'}
                      onChange={(e) => setSettingsDraft((prev) => ({ ...prev, traderDailyRate: e.target.value }))}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Weekly Rate ({sym} / week)</label>
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      step="0.01"
                      value={settingsDraft.traderWeeklyRate ?? subscriptionData.billingConfig?.traderWeeklyRate ?? '25.00'}
                      onChange={(e) => setSettingsDraft((prev) => ({ ...prev, traderWeeklyRate: e.target.value }))}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={billingPlanBusy}
                    onClick={() => void saveBillingPlan()}
                    className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                  >
                    {billingPlanBusy ? 'Saving...' : 'Save Plan & Rates'}
                  </button>
                </div>
              </div>

              {/* Pending & Recent Subscription Payments */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827] p-5">
                <h3 className="text-sm font-bold text-white mb-3">
                  Subscription Payments &amp; Pending Cash Confirmations ({subscriptionData.subscriptions.length})
                </h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Payment Ref</th>
                      <th className="py-2 pr-4">Trader</th>
                      <th className="py-2 pr-4">Method</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4 text-right">Amount</th>
                      <th className="py-2 pr-4">Notes</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {subscriptionData.subscriptions.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-4 font-mono text-white">{s.paymentRef}</td>
                        <td className="py-2.5 pr-4">
                          <span className="font-semibold text-white">{s.traderBusinessName}</span>
                          <span className="ml-1.5 font-mono text-slate-400">{s.traderMarketId}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-slate-300">{s.provider.replace(/_/g, ' ')}</td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              s.status === 'CONFIRMED'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/30'
                                : s.status === 'AWAITING_HEAD_ADMIN_APPROVAL'
                                  ? 'bg-amber-950 text-amber-300 border border-amber-500/30'
                                  : s.status === 'REJECTED'
                                    ? 'bg-red-950 text-red-300 border border-red-500/30'
                                    : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {s.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono font-bold text-white tabular-nums">
                          {sym} {Number(s.amount).toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-400 max-w-xs truncate">{s.rawStatusNote || '—'}</td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {s.status === 'AWAITING_HEAD_ADMIN_APPROVAL' ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                disabled={subDecisionBusy === s.id}
                                onClick={() => void decideSubscription(s.id, 'APPROVE')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve &amp; Unlock
                              </button>
                              <button
                                disabled={subDecisionBusy === s.id}
                                onClick={() => void decideSubscription(s.id, 'REJECT')}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-red-900/50 disabled:opacity-50"
                              >
                                <XCircle className="h-3 w-3" />
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {subscriptionData.subscriptions.length === 0 && (
                      <tr><td colSpan={7} className="py-6 text-center text-slate-500">No trader subscription payments logged yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Live Trader Subscription Status Matrix */}
              <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827] p-5">
                <h3 className="text-sm font-bold text-white mb-3">All Traders — Subscription &amp; Grace Status ({subscriptionData.traders.length})</h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4">Market ID</th>
                      <th className="py-2 pr-4">Shop Name</th>
                      <th className="py-2 pr-4">Phase</th>
                      <th className="py-2 pr-4">Messaging</th>
                      <th className="py-2 pr-4">Due / Trial Ends</th>
                      <th className="py-2">Grace Ends</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {subscriptionData.traders.map((t) => {
                      const st = t.subscriptionState;
                      return (
                        <tr key={t.id}>
                          <td className="py-2.5 pr-4 font-mono text-violet-300">{t.marketId}</td>
                          <td className="py-2.5 pr-4 font-semibold text-white">{t.businessName}</td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                st?.isRestricted
                                  ? 'bg-red-950 text-red-300 border border-red-500/30'
                                  : st?.inGracePeriod
                                    ? 'bg-amber-950 text-amber-300 border border-amber-500/30'
                                    : st?.phase === 'TRIAL'
                                      ? 'bg-blue-950 text-blue-300 border border-blue-500/30'
                                      : 'bg-emerald-950 text-emerald-300 border border-emerald-500/30'
                              }`}
                            >
                              {(st?.phase || t.subscriptionStatus).replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4">
                            {st?.isRestricted ? (
                              <span className="text-rose-300 font-semibold">Paused</span>
                            ) : (
                              <span className="text-emerald-300">Open</span>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-300">
                            {st?.dueAt ? new Date(st.dueAt).toLocaleDateString() : '—'}
                          </td>
                          <td className="py-2.5 text-slate-400">
                            {st?.graceEndsAt ? new Date(st.graceEndsAt).toLocaleDateString() : '—'}
                          </td>
                        </tr>
                      );
                    })}
                    {subscriptionData.traders.length === 0 && (
                      <tr><td colSpan={6} className="py-6 text-center text-slate-500">No traders registered yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'SPONSORS' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form onSubmit={createSponsorAd} className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 h-fit">
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Radio className="h-4 w-4 text-rose-400" />
                  Publish Live Sponsor Ad
                </h2>
                <p className="text-xs text-slate-400">
                  Real sponsor campaigns published here appear immediately in the Live Sponsor spotlight on the Dwadie landing page.
                </p>
                <input required value={adSponsorName} onChange={(e) => setAdSponsorName(e.target.value)} placeholder="Sponsor Brand Name" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <input required value={adTitle} onChange={(e) => setAdTitle(e.target.value)} placeholder="Campaign Headline" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <textarea rows={2} value={adSubtitle} onChange={(e) => setAdSubtitle(e.target.value)} placeholder="Short promotional message..." className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <div className="grid grid-cols-2 gap-2">
                  <input value={adBadgeLabel} onChange={(e) => setAdBadgeLabel(e.target.value)} placeholder="Badge (e.g., Live Sponsor)" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                  <input type="number" min={0} max={100} value={adPriority} onChange={(e) => setAdPriority(Number(e.target.value))} placeholder="Priority (0-100)" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                </div>
                <input value={adImageUrl} onChange={(e) => setAdImageUrl(e.target.value)} placeholder="Banner Image URL (https://... or /images/...)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <div className="grid grid-cols-2 gap-2">
                  <input value={adCtaLabel} onChange={(e) => setAdCtaLabel(e.target.value)} placeholder="CTA Button Label" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                  <input value={adTargetUrl} onChange={(e) => setAdTargetUrl(e.target.value)} placeholder="Target URL (https://... or /path)" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                </div>
                <div className="flex items-center gap-6 text-xs text-slate-300 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={adIsLive} onChange={(e) => setAdIsLive(e.target.checked)} className="accent-rose-500" />
                    Show LIVE badge
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={adActive} onChange={(e) => setAdActive(e.target.checked)} className="accent-emerald-500" />
                    Active on landing page
                  </label>
                </div>
                <button disabled={adBusy} type="submit" className="w-full rounded-lg bg-violet-600 py-2.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-60">
                  {adBusy ? 'Publishing...' : 'Publish Sponsor Ad'}
                </button>
              </form>

              <div className="lg:col-span-7 space-y-3">
                <h3 className="text-sm font-bold text-white">Published Sponsor Campaigns ({sponsorAds.length})</h3>
                {sponsorAds.length === 0 ? (
                  <div className="rounded-2xl border border-slate-800 bg-[#111827] p-10 text-center text-xs text-slate-400">
                    No live sponsor ads published yet. The landing page honestly shows an open sponsor slot until you add a real sponsor campaign.
                  </div>
                ) : (
                  sponsorAds.map((ad) => (
                    <div key={ad.id} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex gap-4 min-w-0">
                        {ad.imageUrl && (
                          <img src={ad.imageUrl} alt={ad.sponsorName} referrerPolicy="no-referrer" className="h-16 w-24 rounded-lg object-cover shrink-0 border border-slate-700" />
                        )}
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono text-violet-300">
                            {ad.sponsorName} · Priority {ad.priority} · {ad.isLive ? 'LIVE' : 'Standard'} · {ad.active ? 'Active' : 'Paused'}
                          </p>
                          <h4 className="mt-0.5 text-sm font-bold text-white">{ad.title}</h4>
                          {ad.subtitle && <p className="mt-1 text-xs text-slate-400 line-clamp-2">{ad.subtitle}</p>}
                          {ad.targetUrl && <p className="mt-1 text-[11px] font-mono text-teal-300 truncate">{ad.targetUrl}</p>}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          onClick={() => void toggleSponsorAd(ad, { active: !ad.active })}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                        >
                          {ad.active ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          onClick={() => void toggleSponsorAd(ad, { isLive: !ad.isLive })}
                          className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-900/50"
                        >
                          {ad.isLive ? 'Set Standard' : 'Mark Live'}
                        </button>
                        <button
                          onClick={() => void deleteSponsorAd(ad)}
                          title="Delete sponsor ad"
                          className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-rose-400 hover:border-rose-500/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'LOCATIONS' && (
            <AdminMarketplaceManager
              tree={tree}
              onRefreshLocations={async () => {
                const loc = await fetch('/api/locations/tree').then((r) => (r.ok ? r.json() : null));
                if (loc) setTree(loc as LocationTree);
              }}
              onNotice={setNotice}
              onError={setError}
            />
          )}

          {tab === 'FACILITIES' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form onSubmit={createFacility} className="lg:col-span-4 rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 h-fit">
                <h2 className="font-display text-base font-bold text-white">Create Facility</h2>
                <select value={facKind} onChange={(e) => setFacKind(e.target.value as 'collection' | 'delivery')} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                  <option value="collection">Collection Centre (COL-...)</option>
                  <option value="delivery">Delivery Point (DLV-...)</option>
                </select>
                <input required value={facName} onChange={(e) => setFacName(e.target.value)} placeholder="Facility name" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <select required value={facAreaId} onChange={(e) => setFacAreaId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                  {(tree?.areas ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <input required value={facAddress} onChange={(e) => setFacAddress(e.target.value)} placeholder="Street address" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <button type="submit" className="w-full rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white">Create Facility</button>
              </form>
              <div className="lg:col-span-8 space-y-4">
                <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
                  <h3 className="text-sm font-bold text-white mb-3">Collection Centres ({facilities.collectionCentres.length})</h3>
                  <div className="space-y-2 text-xs">
                    {facilities.collectionCentres.map((c) => (
                      <div key={c.id} className="flex justify-between rounded-lg bg-slate-900/70 px-3 py-2">
                        <span><strong>{c.name}</strong> — {c.streetAddress}</span>
                        <span className="font-mono text-violet-300">{c.collectionCode}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
                  <h3 className="text-sm font-bold text-white mb-3">Delivery Points ({facilities.deliveryPoints.length})</h3>
                  <div className="space-y-2 text-xs">
                    {facilities.deliveryPoints.map((d) => (
                      <div key={d.id} className="flex justify-between rounded-lg bg-slate-900/70 px-3 py-2">
                        <span><strong>{d.name}</strong> — {d.streetAddress}</span>
                        <span className="font-mono text-teal-300">{d.deliveryCode}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'STAFF' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form onSubmit={createStaff} className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3 h-fit">
                <h2 className="font-display text-base font-bold text-white">Provision Admin Staff Account</h2>
                <p className="text-xs text-slate-400">
                  Collection &amp; Delivery admins share the single login URL <span className="font-mono text-teal-300">/ops/login</span>. Head Admins use <span className="font-mono text-violet-300">/admin/login</span>.
                </p>
                <input required value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="Staff Full Name" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <input required type="email" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} placeholder="staff@yourdomain.com" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <input required minLength={8} type="password" value={staffPassword} onChange={(e) => setStaffPassword(e.target.value)} placeholder="Initial password (min 8 chars)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                <select value={staffRole} onChange={(e) => { setStaffRole(e.target.value as typeof staffRole); setStaffFacilityId(''); }} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                  <option value="COLLECTION_POINT_ADMIN">Collection Point Admin (/ops/login)</option>
                  <option value="DELIVERY_POINT_ADMIN">Delivery Point Admin (/ops/login)</option>
                  <option value="MAIN_HEAD_ADMIN">Main Head Admin (/admin/login)</option>
                </select>
                {staffRole !== 'MAIN_HEAD_ADMIN' && (
                  <select required value={staffFacilityId} onChange={(e) => setStaffFacilityId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                    <option value="">Assign facility...</option>
                    {(staffRole === 'COLLECTION_POINT_ADMIN' ? facilities.collectionCentres : facilities.deliveryPoints).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.collectionCode || f.deliveryCode})
                      </option>
                    ))}
                  </select>
                )}
                <button type="submit" className="w-full rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white">Create Staff Account</button>
              </form>
              <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-2">
                <h3 className="text-sm font-bold text-white mb-3">Admin Staff Directory ({staff.length})</h3>
                {staff.map((st) => (
                  <div key={st.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/70 px-3 py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-white">{st.fullName} · {st.email}</p>
                      <p className="font-mono text-slate-400">{st.staffCode} · {st.adminRole}</p>
                    </div>
                    <span className="font-mono text-[11px] text-violet-300">
                      {st.adminRole === 'MAIN_HEAD_ADMIN' ? '/admin/login' : '/ops/login'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'FLEET' && <GhanaGpsDeliveryPanel />}

          {tab === 'DISPUTES' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <h2 className="font-display text-lg font-bold text-white">Order Disputes ({disputesList.length})</h2>
                {disputesList.length === 0 ? (
                  <p className="text-sm text-slate-400">No disputes filed.</p>
                ) : (
                  disputesList.map((d) => (
                    <div key={String(d.id)} className="rounded-2xl border border-slate-800 bg-[#111827] p-5 text-xs">
                      <p className="font-mono text-violet-300">{String(d.disputeRef)} · {String(d.category)} · {String(d.status)}</p>
                      <p className="mt-1 text-slate-200">{String(d.description)}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-3 border-t border-slate-800 pt-6">
                <h2 className="font-display text-lg font-bold text-white">Live Room Safety Reports ({liveReports.length})</h2>
                {liveReports.length === 0 ? (
                  <p className="text-sm text-slate-400">No live room content or user reports submitted.</p>
                ) : (
                  liveReports.map((rep) => {
                    const meta = (rep.newValue as Record<string, unknown>) || {};
                    return (
                      <div key={String(rep.id)} className="rounded-2xl border border-rose-500/30 bg-[#111827] p-5 text-xs space-y-1.5">
                        <p className="font-mono text-rose-300">
                          {String(meta.reportRef || 'RPT')} · {String(meta.reason || 'REPORT')} · Reported by {String(meta.reporterName || rep.actorEmail || 'User')}
                        </p>
                        <p className="text-white font-semibold">
                          Target: {String(meta.reportedDisplayName || 'Live Room')} · Room: {String(meta.sessionTitle || rep.entityId)}
                        </p>
                        {Boolean(meta.messageSnippet) && (
                          <p className="rounded-lg bg-black/30 px-3 py-2 text-slate-300">
                            &ldquo;{String(meta.messageSnippet)}&rdquo;
                          </p>
                        )}
                        {Boolean(rep.reason) && (
                          <p className="text-slate-400">Details: {String(rep.reason)}</p>
                        )}
                        <p className="text-[11px] text-slate-500">{new Date(String(rep.createdAt)).toLocaleString()}</p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'SETTINGS' && (
            <div className="mb-6 max-w-4xl rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-white">Feature Controls (OTP &amp; Customer Activation Fee)</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Turn each feature ON or PAUSE it anytime. When paused, it is completely hidden from customers and traders (no paused notices appear on their dashboards). Only features turned ON are visible to users.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                {(
                  [
                    {
                      key: 'customerActivationFeeEnabled' as const,
                      label: 'Customer Activation Fee',
                      desc: 'Requires customers to pay the one-time activation fee to chat and order.',
                      enabled: Boolean(settingsDraft.customerActivationFeeEnabled),
                    },
                    {
                      key: 'smsOtpEnabled' as const,
                      label: 'SMS OTP & Verification',
                      desc: 'Controls Infobip SMS activation, login, and reset codes.',
                      enabled: Boolean(settingsDraft.smsOtpEnabled),
                    },
                    {
                      key: 'whatsappOtpEnabled' as const,
                      label: 'WhatsApp OTP & Verification',
                      desc: 'Controls Infobip WhatsApp fallback OTP and verification codes.',
                      enabled: Boolean(settingsDraft.whatsappOtpEnabled),
                    },
                  ]
                ).map((item) => (
                  <div
                    key={item.key}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                      item.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-amber-500/40 bg-amber-500/10'
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-white leading-snug">{item.label}</span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                            item.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {item.enabled ? 'ON' : 'Paused'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-300 leading-relaxed">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const nextVal = !item.enabled;
                        setSettingsDraft({ ...settingsDraft, [item.key]: nextVal });
                        const res = await apiFetch('/api/admin/settings', {
                          method: 'PUT',
                          body: JSON.stringify({ [item.key]: nextVal }),
                        });
                        if (res.ok) {
                          setNotice(`${item.label} ${nextVal ? 'turned ON' : 'PAUSED (hidden from users)'} and saved.`);
                          await refreshSettings();
                        } else {
                          setError(`Could not update ${item.label}.`);
                          setSettingsDraft({ ...settingsDraft, [item.key]: item.enabled });
                        }
                      }}
                      className={`w-full rounded-lg px-3 py-2.5 text-xs font-bold leading-snug transition-colors ${
                        item.enabled
                          ? 'bg-amber-600 text-white hover:bg-amber-500'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {item.enabled ? 'Pause' : 'Turn ON'}
                    </button>
                  </div>
                ))}
              </div>
              {(!settingsDraft.customerActivationFeeEnabled || (!settingsDraft.smsOtpEnabled && !settingsDraft.whatsappOtpEnabled)) && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-950/40 px-3.5 py-2.5 text-[11px] text-amber-200 leading-relaxed">
                  Paused items are hidden from customer and trader dashboards. Customers can join live rooms and place orders freely while Customer Activation Fee is paused, and Infobip is never called while SMS &amp; WhatsApp OTP are paused.
                </p>
              )}
            </div>
          )}

          {tab === 'SETTINGS' && (
            <form onSubmit={saveSettings} className="max-w-3xl rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-white">Configurable Business Rules &amp; Branding</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                <div>
                  <label className="mb-1 block text-slate-400">Brand Name</label>
                  <input value={settingsDraft.brandName ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, brandName: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Tagline</label>
                  <input value={settingsDraft.tagline ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, tagline: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">One-Time Customer Activation Fee ({sym})</label>
                  <input type="number" step="0.01" value={settingsDraft.customerActivationFee ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, customerActivationFee: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-slate-400">Trader Subscription Billing Cycle</label>
                  <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1">
                    {(['DAILY', 'WEEKLY'] as const).map((mode) => {
                      const active = (settingsDraft.traderBillingMode ?? 'DAILY') === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setSettingsDraft({ ...settingsDraft, traderBillingMode: mode })}
                          className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
                            active ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {mode === 'DAILY' ? 'Daily Pay-As-You-Go' : 'Weekly Subscription'}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Controls whether traders pay daily passes or weekly subscriptions via Paystack MoMo and Collection Points.
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">
                    Trader Daily Pay-As-You-Go Rate ({sym} / day)
                    {(settingsDraft.traderBillingMode ?? 'DAILY') === 'DAILY' ? ' · Active' : ''}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step="0.01"
                    value={settingsDraft.traderDailyRate ?? '5.00'}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, traderDailyRate: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">Used when billing cycle is set to Daily.</p>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">
                    Trader Weekly Subscription Rate ({sym} / week)
                    {settingsDraft.traderBillingMode === 'WEEKLY' ? ' · Active' : ''}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50000}
                    step="0.01"
                    value={settingsDraft.traderWeeklyRate ?? '25.00'}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, traderWeeklyRate: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">7-day subscription rate used when billing cycle is Weekly.</p>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Daily Live Streaming Limit (Hours / day, 1–12)</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    step={1}
                    value={settingsDraft.dailyStreamingHours ?? 4}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, dailyStreamingHours: Math.min(12, Math.max(1, Number(e.target.value) || 1)) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">Strictly capped below 24h; resets at midnight UTC.</p>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Trader Free Trial (Days)</label>
                  <input type="number" value={settingsDraft.traderTrialDays ?? 7} onChange={(e) => setSettingsDraft({ ...settingsDraft, traderTrialDays: Number(e.target.value) })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Trader Encounter Fee per Paid Order ({sym})</label>
                  <input type="number" step="0.01" value={settingsDraft.traderOrderFee ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, traderOrderFee: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Khaya Assistance Fee ({sym})</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={settingsDraft.khayaAssistanceFee ?? '3.00'}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, khayaAssistanceFee: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Products Handling Fee ({sym})</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={settingsDraft.productsHandlingFee ?? '2.00'}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, productsHandlingFee: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
                  <span>
                    Total Service Fee per Order:{' '}
                    <strong className="font-mono text-white">
                      {sym}{' '}
                      {(
                        Number(settingsDraft.khayaAssistanceFee ?? 3) +
                        Number(settingsDraft.productsHandlingFee ?? 2)
                      ).toFixed(2)}
                    </strong>{' '}
                    (Khaya Assistance {sym} {Number(settingsDraft.khayaAssistanceFee ?? 3).toFixed(2)} + Products Handling{' '}
                    {sym} {Number(settingsDraft.productsHandlingFee ?? 2).toFixed(2)})
                  </span>
                  <button
                    type="button"
                    onClick={() => document.getElementById('delivery-fare-rules')?.scrollIntoView({ behavior: 'smooth' })}
                    className="font-semibold text-violet-300 underline hover:text-white"
                  >
                    Regulate Delivery Fares ↓
                  </button>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Monthly Reminder Day (1–31, e.g., 29)</label>
                  <input type="number" min={1} max={31} value={settingsDraft.billingDayOfMonth ?? 29} onChange={(e) => setSettingsDraft({ ...settingsDraft, billingDayOfMonth: Number(e.target.value) })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Grace Period After Due Date (Days)</label>
                  <input type="number" min={0} max={30} value={settingsDraft.gracePeriodDays ?? 3} onChange={(e) => setSettingsDraft({ ...settingsDraft, gracePeriodDays: Number(e.target.value) })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Customer Referral Reward ({sym})</label>
                  <input type="number" step="0.01" value={settingsDraft.customerReferralReward ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, customerReferralReward: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Trader Referral Reward ({sym})</label>
                  <input type="number" step="0.01" value={settingsDraft.traderReferralReward ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, traderReferralReward: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                </div>
              </div>
              <button type="submit" className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-500">
                Save Platform Settings
              </button>
            </form>
          )}

          {tab === 'SETTINGS' && (
            <div className="mt-6 max-w-5xl">
              <AdminVoiceCostPanel />
            </div>
          )}

          {tab === 'SETTINGS' && (
            <div id="delivery-fare-rules" className="mt-6 max-w-3xl rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-white">Delivery Fare Pricing Rules</h3>
                <p className="text-xs text-slate-400">
                  Regulate base delivery fares and per-kilogram rates applied alongside Khaya Assistance and Products Handling fees.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Rule</th>
                      <th className="py-2 pr-3">Method</th>
                      <th className="py-2 pr-3">Tier</th>
                      <th className="py-2 pr-3 text-right">Base Fare</th>
                      <th className="py-2 text-right">Per Extra kg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {pricingRules.map((rule) => (
                      <tr key={rule.id}>
                        <td className="py-2.5 pr-3 text-white font-medium">{rule.name}</td>
                        <td className="py-2.5 pr-3 text-slate-300">{rule.deliveryMethod.replace(/_/g, ' ')}</td>
                        <td className="py-2.5 pr-3 text-violet-300">{rule.serviceLevel}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-white">{sym} {Number(rule.baseFee).toFixed(2)}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-300">{sym} {Number(rule.perKgFee).toFixed(2)}</td>
                      </tr>
                    ))}
                    {pricingRules.length === 0 && (
                      <tr><td colSpan={5} className="py-4 text-center text-slate-500">No custom delivery fare rules yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <form onSubmit={createPricingRule} className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 sm:grid-cols-2 text-xs">
                <input
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Rule name (e.g. Accra Standard Pickup)"
                  className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
                <select value={ruleMethod} onChange={(e) => setRuleMethod(e.target.value as 'DELIVERY_POINT' | 'HOME_DELIVERY')} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white">
                  <option value="DELIVERY_POINT">Delivery Point Pickup</option>
                  <option value="HOME_DELIVERY">Home Delivery</option>
                </select>
                <select value={ruleService} onChange={(e) => setRuleService(e.target.value as 'STANDARD' | 'PREMIUM')} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white">
                  <option value="STANDARD">Standard</option>
                  <option value="PREMIUM">Premium Fast</option>
                </select>
                <input type="number" min={0} step="0.01" required value={ruleBaseFee} onChange={(e) => setRuleBaseFee(e.target.value)} placeholder={`Base Fare (${sym})`} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                <input type="number" min={0} step="0.01" required value={rulePerKgFee} onChange={(e) => setRulePerKgFee(e.target.value)} placeholder={`Per Extra kg (${sym})`} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                <button type="submit" className="sm:col-span-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500">
                  Add Delivery Fare Rule
                </button>
              </form>
            </div>
          )}

          {tab === 'SETTINGS' && (
            <div className="mt-6">
              <AdminSecurityRecoveryPanel />
            </div>
          )}

          {tab === 'AUDIT' && (
            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#111827]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor &amp; Role</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">Facility</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {auditList.map((e) => (
                    <tr key={String(e.id)}>
                      <td className="px-4 py-2.5 font-mono text-slate-400 whitespace-nowrap">{new Date(String(e.createdAt)).toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-white font-medium">{String(e.action)}</td>
                      <td className="px-4 py-2.5">
                        <span className="text-violet-300">{String(e.actorRole)}</span>
                        {e.actorEmail ? <span className="block text-slate-400 text-[11px]">{String(e.actorEmail)}</span> : null}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">{String(e.entityId || '—')}</td>
                      <td className="px-4 py-2.5 font-mono text-teal-300">{String(e.facilityCode || '—')}</td>
                      <td className="px-4 py-2.5 text-slate-400 max-w-xs truncate">{String(e.reason || (e.newValue ? JSON.stringify(e.newValue) : '—'))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
