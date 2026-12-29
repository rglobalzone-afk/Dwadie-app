import fs from 'fs';
import path from 'path';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { db } from './index.ts';
import { liveSessions, parentOrders, platformSettings, traderProfiles } from './schema.ts';

type PlatformSettingsRow = typeof platformSettings.$inferSelect;
type TraderProfileRow = typeof traderProfiles.$inferSelect;
type TraderProfileInsert = typeof traderProfiles.$inferInsert;
type LiveSessionRow = typeof liveSessions.$inferSelect;
type LiveSessionInsert = typeof liveSessions.$inferInsert;
type ParentOrderRow = typeof parentOrders.$inferSelect;

export function extractPgErrorCode(err: unknown): string {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  if (typeof e?.code === 'string') return e.code;
  if (typeof e?.cause?.code === 'string') return e.cause.code;
  return '';
}

export function isMissingTableOrColumnError(err: unknown): boolean {
  const code = extractPgErrorCode(err);
  return code === '42703' || code === '42P01';
}

function mapRawPlatformSettingsRow(raw: Record<string, unknown>): PlatformSettingsRow {
  const str = (key: string, fallback: string) =>
    typeof raw[key] === 'string' ? raw[key] : raw[key] != null ? String(raw[key]) : fallback;
  const int = (key: string, fallback: number) => {
    const n = Number(raw[key]);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  };
  const bool = (key: string, fallback: boolean) =>
    typeof raw[key] === 'boolean' ? raw[key] : fallback;
  const date = (key: string) => {
    const v = raw[key];
    if (v instanceof Date) return v;
    if (typeof v === 'string' || typeof v === 'number') {
      const parsed = new Date(v);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  };

  return {
    id: int('id', 1),
    brandName: str('brand_name', 'Dwadie'),
    tagline: str('tagline', 'Trade. Connect. Discover.'),
    currencyCode: str('currency_code', 'GHS'),
    currencySymbol: str('currency_symbol', 'GH₵'),
    customerActivationFee: str('customer_activation_fee', '5.00'),
    traderSubscriptionFee: str('trader_subscription_fee', '50.00'),
    traderDailyRate: str('trader_daily_rate', '5.00'),
    traderBillingMode: str('trader_billing_mode', 'DAILY'),
    traderWeeklyRate: str('trader_weekly_rate', '25.00'),
    dailyStreamingHours: int('daily_streaming_hours', 4),
    traderTrialDays: int('trader_trial_days', 7),
    traderOrderFee: str('trader_order_fee', '3.00'),
    khayaAssistanceFee: str('khaya_assistance_fee', '3.00'),
    productsHandlingFee: str('products_handling_fee', '2.00'),
    customerReferralReward: str('customer_referral_reward', '2.00'),
    traderReferralReward: str('trader_referral_reward', '10.00'),
    billingDayOfMonth: int('billing_day_of_month', 29),
    gracePeriodDays: int('grace_period_days', 3),
    weightDiscrepancyTolerancePct: str('weight_discrepancy_tolerance_pct', '5.00'),
    maxLiveSpeakers: int('max_live_speakers', 4),
    maxLiveParticipants: int('max_live_participants', 500),
    maxWaitingRequests: int('max_waiting_requests', 25),
    purchaseRequestExpiryMinutes: int('purchase_request_expiry_minutes', 15),
    standardMaxWaitMinutes: int('standard_max_wait_minutes', 180),
    standardMinLoadPct: int('standard_min_load_pct', 60),
    standardDispatchCutoff: str('standard_dispatch_cutoff', '17:00'),
    premiumDispatchTargetMinutes: int('premium_dispatch_target_minutes', 45),
    premiumLiveEnabled: bool('premium_live_enabled', true),
    premiumTraderDailyRate: str('premium_trader_daily_rate', '15.00'),
    premiumStreamingHours: int('premium_streaming_hours', 6),
    premiumSubscriptionDays: int('premium_subscription_days', 30),
    standardVoiceMaxParticipants: int('standard_voice_max_participants', 1),
    premiumVoiceMaxParticipants: int('premium_voice_max_participants', 5),
    premiumMaxConcurrentSpeakers: int('premium_max_concurrent_speakers', 3),
    standardVoiceMonthlyMinutes: int('standard_voice_monthly_minutes', 120),
    premiumVoiceMonthlyMinutes: int('premium_voice_monthly_minutes', 600),
    voiceIdleGraceSeconds: int('voice_idle_grace_seconds', 90),
    livekitRatePerParticipantMinUsd: str('livekit_rate_per_participant_min_usd', '0.00400'),
    cloudflareStreamRatePer1kMinUsd: str('cloudflare_stream_rate_per_1k_min_usd', '1.0000'),
    cloudflareStorageRatePer1kMinUsd: str('cloudflare_storage_rate_per_1k_min_usd', '5.0000'),
    usdToGhsRate: str('usd_to_ghs_rate', '15.5000'),
    smsOtpEnabled: bool('sms_otp_enabled', false),
    whatsappOtpEnabled: bool('whatsapp_otp_enabled', false),
    customerActivationFeeEnabled: bool('customer_activation_fee_enabled', false),
    updatedAt: date('updated_at'),
  };
}

/**
 * Loads platform_settings row id=1. If the database is missing a newly added column
 * (PostgreSQL 42703) — e.g. on a published database before schema push completes —
 * triggers background schema sync and reads existing columns via SELECT * with schema
 * defaults for missing fields so payments, wallet funding, and checkout never go down.
 */
export async function loadPlatformSettingsSafe(options?: { createIfMissing?: boolean }): Promise<PlatformSettingsRow | null> {
  try {
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
    if (row) return row;
    if (!options?.createIfMissing) return null;
    const [inserted] = await db
      .insert(platformSettings)
      .values({
        id: 1,
        brandName: 'Dwadie',
        traderOrderFee: '3.00',
        khayaAssistanceFee: '3.00',
        productsHandlingFee: '2.00',
        traderSubscriptionFee: '50.00',
        traderDailyRate: '5.00',
        dailyStreamingHours: 4,
        traderTrialDays: 7,
        billingDayOfMonth: 29,
        gracePeriodDays: 1,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) return inserted;
    const [reloaded] = await db.select().from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
    return reloaded ?? null;
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') {
      throw err;
    }
    console.warn('platform_settings column mismatch (42703) — using SELECT * fallback with defaults while attempting schema sync.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(sql`SELECT * FROM platform_settings WHERE id = 1 LIMIT 1`);
    const rawRow = (result.rows?.[0] ?? null) as Record<string, unknown> | null;
    if (rawRow) {
      return mapRawPlatformSettingsRow(rawRow);
    }
    if (!options?.createIfMissing) return null;
    await db.execute(sql`INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    const afterInsert = await db.execute(sql`SELECT * FROM platform_settings WHERE id = 1 LIMIT 1`);
    const insertedRaw = (afterInsert.rows?.[0] ?? null) as Record<string, unknown> | null;
    return insertedRaw ? mapRawPlatformSettingsRow(insertedRaw) : mapRawPlatformSettingsRow({ id: 1 });
  }
}

function mapRawTraderProfileRow(raw: Record<string, unknown>): TraderProfileRow {
  const str = (key: string, fallback: string) =>
    typeof raw[key] === 'string' ? raw[key] : raw[key] != null ? String(raw[key]) : fallback;
  const optStr = (key: string): string | null =>
    typeof raw[key] === 'string' ? raw[key] : raw[key] != null ? String(raw[key]) : null;
  const int = (key: string, fallback: number) => {
    const n = Number(raw[key]);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  };
  const optInt = (key: string): number | null => {
    if (raw[key] == null) return null;
    const n = Number(raw[key]);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  };
  const bool = (key: string, fallback: boolean) =>
    typeof raw[key] === 'boolean' ? raw[key] : fallback;
  const optDate = (key: string): Date | null => {
    const v = raw[key];
    if (!v) return null;
    if (v instanceof Date) return v;
    if (typeof v === 'string' || typeof v === 'number') {
      const parsed = new Date(v);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return null;
  };
  const date = (key: string) => optDate(key) ?? new Date();

  return {
    id: str('id', ''),
    userId: str('user_id', ''),
    marketId: str('market_id', ''),
    businessName: str('business_name', ''),
    description: optStr('description') ?? '',
    logoUrl: optStr('logo_url'),
    bannerUrl: optStr('banner_url'),
    categoryId: optStr('category_id'),
    countryId: optStr('country_id'),
    regionId: optStr('region_id'),
    cityId: optStr('city_id'),
    areaId: optStr('area_id'),
    marketLocation: str('market_location', ''),
    marketCorner: str('market_corner', ''),
    pickupTag: optStr('pickup_tag'),
    businessAddress: str('business_address', ''),
    operatingHours: str('operating_hours', '07:00 - 18:00'),
    idDocumentRef: optStr('id_document_ref'),
    businessRegRef: optStr('business_reg_ref'),
    verificationStatus: str('verification_status', 'PENDING_VERIFICATION'),
    rejectionReason: optStr('rejection_reason'),
    subscriptionStatus: str('subscription_status', 'PENDING'),
    trialEndsAt: optDate('trial_ends_at'),
    subscriptionRenewsAt: optDate('subscription_renews_at'),
    ratingAvg: str('rating_avg', '0.00'),
    completedSalesCount: int('completed_sales_count', 0),
    isOnline: bool('is_online', false),
    isLive: bool('is_live', false),
    premiumLiveEnabled: bool('premium_live_enabled', false),
    premiumLiveSuspended: bool('premium_live_suspended', false),
    premiumLiveExpiresAt: optDate('premium_live_expires_at'),
    premiumVoiceCapacityOverride: optInt('premium_voice_capacity_override'),
    customStreamingHoursOverride: optInt('custom_streaming_hours_override'),
    referralCode: str('referral_code', ''),
    referredByTraderId: optStr('referred_by_trader_id'),
    referredByManagerId: optStr('referred_by_manager_id'),
    createdAt: date('created_at'),
    updatedAt: date('updated_at'),
  };
}

function mapRawLiveSessionRow(raw: Record<string, unknown>): LiveSessionRow {
  const str = (key: string, fallback: string) =>
    typeof raw[key] === 'string' ? raw[key] : raw[key] != null ? String(raw[key]) : fallback;
  const optStr = (key: string): string | null =>
    typeof raw[key] === 'string' ? raw[key] : raw[key] != null ? String(raw[key]) : null;
  const int = (key: string, fallback: number) => {
    const n = Number(raw[key]);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
  };
  const bool = (key: string, fallback: boolean) =>
    typeof raw[key] === 'boolean' ? raw[key] : fallback;
  const optDate = (key: string): Date | null => {
    const v = raw[key];
    if (!v) return null;
    if (v instanceof Date) return v;
    if (typeof v === 'string' || typeof v === 'number') {
      const parsed = new Date(v);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return null;
  };
  const date = (key: string) => optDate(key) ?? new Date();

  return {
    id: str('id', ''),
    traderId: str('trader_id', ''),
    title: str('title', ''),
    announcement: optStr('announcement') ?? '',
    pinnedAnnouncement: optStr('pinned_announcement') ?? '',
    provider: str('provider', 'SIGNALING_ONLY'),
    streamTier: str('stream_tier', 'STANDARD'),
    roomName: str('room_name', ''),
    activeProductId: optStr('active_product_id'),
    status: str('status', 'LIVE'),
    viewerCount: int('viewer_count', 0),
    registeredViewerCount: int('registered_viewer_count', 0),
    guestViewerCount: int('guest_viewer_count', 0),
    cloudflareLiveInputId: optStr('cloudflare_live_input_id'),
    cloudflareWhipUrl: optStr('cloudflare_whip_url'),
    cloudflareWhepUrl: optStr('cloudflare_whep_url'),
    cloudflareHlsUrl: optStr('cloudflare_hls_url'),
    cloudflareRtmpsUrl: optStr('cloudflare_rtmps_url'),
    cloudflareStreamKeyEnc: optStr('cloudflare_stream_key_enc'),
    recordingEnabled: bool('recording_enabled', false),
    livekitEgressId: optStr('livekit_egress_id'),
    audioMixStatus: str('audio_mix_status', 'IDLE'),
    activeVoiceMode: str('active_voice_mode', 'PRIVATE'),
    voiceMaxParticipants: int('voice_max_participants', 1),
    streamDurationSeconds: int('stream_duration_seconds', 0),
    startedAt: optDate('started_at'),
    endedAt: optDate('ended_at'),
    createdAt: date('created_at'),
  };
}

export async function loadApprovedTradersSafe(): Promise<TraderProfileRow[]> {
  try {
    return await db
      .select()
      .from(traderProfiles)
      .where(eq(traderProfiles.verificationStatus, 'APPROVED'))
      .orderBy(desc(traderProfiles.completedSalesCount), desc(traderProfiles.createdAt));
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('trader_profiles column mismatch (42703) — using SELECT * fallback with defaults.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(
      sql`SELECT * FROM trader_profiles WHERE verification_status = 'APPROVED' ORDER BY completed_sales_count DESC, created_at DESC`,
    );
    return (result.rows ?? []).map((r) => mapRawTraderProfileRow(r as Record<string, unknown>));
  }
}

export async function loadTraderByIdSafe(id: string): Promise<TraderProfileRow | null> {
  try {
    const [row] = await db.select().from(traderProfiles).where(eq(traderProfiles.id, id)).limit(1);
    return row ?? null;
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('trader_profiles column mismatch (42703) — using SELECT * fallback by id.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(sql`SELECT * FROM trader_profiles WHERE id = ${id} LIMIT 1`);
    const raw = (result.rows?.[0] ?? null) as Record<string, unknown> | null;
    return raw ? mapRawTraderProfileRow(raw) : null;
  }
}

export async function loadActiveLiveSessionsSafe(): Promise<LiveSessionRow[]> {
  try {
    return await db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.status, 'LIVE'))
      .orderBy(desc(liveSessions.viewerCount));
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('live_sessions column mismatch (42703) — using SELECT * fallback with defaults.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(
      sql`SELECT * FROM live_sessions WHERE status = 'LIVE' ORDER BY viewer_count DESC`,
    );
    return (result.rows ?? []).map((r) => mapRawLiveSessionRow(r as Record<string, unknown>));
  }
}

export async function loadLiveSessionsByTraderSafe(traderId: string, limit?: number): Promise<LiveSessionRow[]> {
  try {
    const query = db
      .select()
      .from(liveSessions)
      .where(and(eq(liveSessions.traderId, traderId), eq(liveSessions.status, 'LIVE')));
    return limit ? await query.limit(limit) : await query;
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('live_sessions column mismatch (42703) — using SELECT * fallback by trader.');
    void ensureRuntimeSchema({ force: true });
    const result = limit
      ? await db.execute(
          sql`SELECT * FROM live_sessions WHERE trader_id = ${traderId} AND status = 'LIVE' LIMIT ${limit}`,
        )
      : await db.execute(
          sql`SELECT * FROM live_sessions WHERE trader_id = ${traderId} AND status = 'LIVE'`,
        );
    return (result.rows ?? []).map((r) => mapRawLiveSessionRow(r as Record<string, unknown>));
  }
}

export async function loadAllLiveSessionsByTraderSafe(traderId: string): Promise<LiveSessionRow[]> {
  try {
    return await db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.traderId, traderId))
      .orderBy(desc(liveSessions.createdAt));
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('live_sessions column mismatch (42703) — using SELECT * fallback for trader dashboard.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(
      sql`SELECT * FROM live_sessions WHERE trader_id = ${traderId} ORDER BY created_at DESC`,
    );
    return (result.rows ?? []).map((r) => mapRawLiveSessionRow(r as Record<string, unknown>));
  }
}

export async function loadTraderByUserIdSafe(userId: string): Promise<TraderProfileRow | null> {
  try {
    const [row] = await db.select().from(traderProfiles).where(eq(traderProfiles.userId, userId)).limit(1);
    return row ?? null;
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('trader_profiles column mismatch (42703) — using SELECT * fallback by userId.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(sql`SELECT * FROM trader_profiles WHERE user_id = ${userId} LIMIT 1`);
    const raw = (result.rows?.[0] ?? null) as Record<string, unknown> | null;
    return raw ? mapRawTraderProfileRow(raw) : null;
  }
}

export async function loadAllTradersSafe(order: 'created_desc' | 'default' = 'default'): Promise<TraderProfileRow[]> {
  try {
    return order === 'created_desc'
      ? await db.select().from(traderProfiles).orderBy(desc(traderProfiles.createdAt))
      : await db.select().from(traderProfiles);
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('trader_profiles column mismatch (42703) — using SELECT * fallback for all traders.');
    void ensureRuntimeSchema({ force: true });
    const result =
      order === 'created_desc'
        ? await db.execute(sql`SELECT * FROM trader_profiles ORDER BY created_at DESC`)
        : await db.execute(sql`SELECT * FROM trader_profiles`);
    return (result.rows ?? []).map((r) => mapRawTraderProfileRow(r as Record<string, unknown>));
  }
}

export interface AdminUserSummaryRow {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  whatsappNumber: string | null;
  whatsappVerified: boolean;
  status: string;
  createdAt: Date;
}

export async function loadUsersForAdminSafe(): Promise<AdminUserSummaryRow[]> {
  try {
    const result = await db.execute(sql`SELECT * FROM users`);
    return (result.rows ?? []).map((raw) => {
      const r = raw as Record<string, unknown>;
      const str = (k: string, fb = '') => (typeof r[k] === 'string' ? (r[k] as string) : r[k] != null ? String(r[k]) : fb);
      const optStr = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : r[k] != null ? String(r[k]) : null);
      const dRaw = r['created_at'];
      const d = dRaw instanceof Date ? dRaw : dRaw ? new Date(String(dRaw)) : new Date();
      return {
        id: str('id'),
        fullName: str('full_name', 'Unknown'),
        email: str('email'),
        phone: optStr('phone'),
        whatsappNumber: optStr('whatsapp_number'),
        whatsappVerified: typeof r['whatsapp_verified'] === 'boolean' ? (r['whatsapp_verified'] as boolean) : false,
        status: str('status', 'ACTIVE'),
        createdAt: Number.isNaN(d.getTime()) ? new Date() : d,
      };
    });
  } catch (err) {
    console.warn('loadUsersForAdminSafe failed:', err);
    throw err;
  }
}

export async function loadParentOrdersSafe(): Promise<ParentOrderRow[]> {
  try {
    return await db.select().from(parentOrders).orderBy(desc(parentOrders.createdAt));
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('parent_orders column mismatch (42703) — using SELECT * fallback with defaults.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(sql`SELECT * FROM parent_orders ORDER BY created_at DESC`);
    return (result.rows ?? []).map((raw) => {
      const r = raw as Record<string, unknown>;
      const str = (k: string, fb = '') => (typeof r[k] === 'string' ? (r[k] as string) : r[k] != null ? String(r[k]) : fb);
      const optStr = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : r[k] != null ? String(r[k]) : null);
      const optNum = (k: string): number | null => {
        if (r[k] == null || r[k] === '') return null;
        const n = Number(r[k]);
        return Number.isFinite(n) ? n : null;
      };
      const bool = (k: string, fb = false) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : fb);
      const optDate = (k: string): Date | null => {
        const v = r[k];
        if (!v) return null;
        const d = v instanceof Date ? v : new Date(String(v));
        return Number.isNaN(d.getTime()) ? null : d;
      };
      const date = (k: string) => optDate(k) ?? new Date();
      return {
        id: str('id'),
        orderRef: str('order_ref'),
        customerId: str('customer_id'),
        customerMarketId: str('customer_market_id'),
        deliveryMethod: str('delivery_method', 'DELIVERY_POINT'),
        serviceLevel: str('service_level', 'STANDARD'),
        snapshotCountryName: str('snapshot_country_name'),
        snapshotRegionName: str('snapshot_region_name'),
        snapshotCityName: str('snapshot_city_name'),
        snapshotAreaName: str('snapshot_area_name'),
        snapshotStreetAddress: str('snapshot_street_address'),
        snapshotGhanaPostGps: str('snapshot_ghana_post_gps'),
        snapshotGpsLat: optNum('snapshot_gps_lat'),
        snapshotGpsLng: optNum('snapshot_gps_lng'),
        snapshotDeliveryPointId: optStr('snapshot_delivery_point_id'),
        snapshotDeliveryCode: optStr('snapshot_delivery_code'),
        snapshotDeliveryPointName: optStr('snapshot_delivery_point_name'),
        snapshotDeliveryPointAddress: optStr('snapshot_delivery_point_address'),
        pickupPinHash: str('pickup_pin_hash'),
        pickupPinPreview: str('pickup_pin_preview'),
        subtotalAmount: str('subtotal_amount', '0.00'),
        deliveryFeeAmount: str('delivery_fee_amount', '0.00'),
        khayaAssistanceFee: str('khaya_assistance_fee', '0.00'),
        productsHandlingFee: str('products_handling_fee', '0.00'),
        serviceFeeTotal: str('service_fee_total', '0.00'),
        activationFeeAmount: str('activation_fee_amount', '0.00'),
        totalPayableAmount: str('total_payable_amount', '0.00'),
        pricingRuleSnapshot: (r['pricing_rule_snapshot'] as Record<string, unknown> | null) ?? null,
        status: str('status', 'AWAITING_PAYMENT'),
        paymentStatus: str('payment_status', 'UNPAID'),
        specialDeliveryRequired: bool('special_delivery_required', false),
        specialDeliveryNote: optStr('special_delivery_note'),
        deliveryOtpConfirmedAt: optDate('delivery_otp_confirmed_at'),
        createdAt: date('created_at'),
        updatedAt: date('updated_at'),
      };
    });
  }
}

const tableColumnsCache = new Map<string, { cols: Set<string>; checkedAt: number; complete: boolean }>();

async function getExistingTableColumnsCached(
  tableName: 'trader_profiles' | 'live_sessions',
  requiredCols: string[],
  runner: { execute: typeof db.execute } = db,
): Promise<Set<string>> {
  const cached = tableColumnsCache.get(tableName);
  const ttlMs = cached?.complete ? 5 * 60_000 : 15_000;
  if (cached && Date.now() - cached.checkedAt < ttlMs) {
    return cached.cols;
  }
  const result = await runner.execute(
    sql`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${tableName}`,
  );
  const cols = new Set<string>();
  for (const row of result.rows ?? []) {
    const colName = (row as { column_name?: unknown }).column_name;
    if (typeof colName === 'string') cols.add(colName);
  }
  const complete = requiredCols.every((c) => cols.has(c));
  tableColumnsCache.set(tableName, { cols, checkedAt: Date.now(), complete });
  return cols;
}

const TRADER_PROFILE_OPTIONAL_SCHEMA_COLUMNS = [
  'market_location',
  'market_corner',
  'pickup_tag',
  'premium_live_enabled',
  'premium_live_suspended',
  'premium_live_expires_at',
  'premium_voice_capacity_override',
  'custom_streaming_hours_override',
];

const TRADER_PROFILE_INSERT_MAP: Array<[keyof TraderProfileInsert, string]> = [
  ['userId', 'user_id'],
  ['marketId', 'market_id'],
  ['businessName', 'business_name'],
  ['description', 'description'],
  ['logoUrl', 'logo_url'],
  ['bannerUrl', 'banner_url'],
  ['categoryId', 'category_id'],
  ['countryId', 'country_id'],
  ['regionId', 'region_id'],
  ['cityId', 'city_id'],
  ['areaId', 'area_id'],
  ['marketLocation', 'market_location'],
  ['marketCorner', 'market_corner'],
  ['pickupTag', 'pickup_tag'],
  ['businessAddress', 'business_address'],
  ['operatingHours', 'operating_hours'],
  ['idDocumentRef', 'id_document_ref'],
  ['businessRegRef', 'business_reg_ref'],
  ['verificationStatus', 'verification_status'],
  ['rejectionReason', 'rejection_reason'],
  ['subscriptionStatus', 'subscription_status'],
  ['trialEndsAt', 'trial_ends_at'],
  ['subscriptionRenewsAt', 'subscription_renews_at'],
  ['ratingAvg', 'rating_avg'],
  ['completedSalesCount', 'completed_sales_count'],
  ['isOnline', 'is_online'],
  ['isLive', 'is_live'],
  ['premiumLiveEnabled', 'premium_live_enabled'],
  ['premiumLiveSuspended', 'premium_live_suspended'],
  ['premiumLiveExpiresAt', 'premium_live_expires_at'],
  ['premiumVoiceCapacityOverride', 'premium_voice_capacity_override'],
  ['customStreamingHoursOverride', 'custom_streaming_hours_override'],
  ['referralCode', 'referral_code'],
  ['referredByTraderId', 'referred_by_trader_id'],
];

/**
 * Inserts a trader_profiles row inside a transaction without risking a 42703 error
 * (and subsequent 25P02 aborted transaction) when newer optional columns such as
 * premium_live_enabled are missing on a separate published database.
 */
export async function insertTraderProfileSafe(
  tx: { insert: typeof db.insert; execute: typeof db.execute },
  values: TraderProfileInsert,
): Promise<void> {
  const existingCols = await getExistingTableColumnsCached(
    'trader_profiles',
    TRADER_PROFILE_OPTIONAL_SCHEMA_COLUMNS,
    tx,
  );
  const allExpectedPresent = TRADER_PROFILE_OPTIONAL_SCHEMA_COLUMNS.every((c) => existingCols.has(c));
  if (allExpectedPresent || existingCols.size === 0) {
    await tx.insert(traderProfiles).values(values);
    return;
  }

  console.warn('trader_profiles missing newer column(s) — inserting with existing columns only while attempting schema sync.');
  void ensureRuntimeSchema({ force: true });

  const colNames: string[] = [];
  const boundValues: ReturnType<typeof sql>[] = [];
  for (const [jsKey, dbCol] of TRADER_PROFILE_INSERT_MAP) {
    if (!existingCols.has(dbCol)) continue;
    const rawVal = values[jsKey];
    if (rawVal === undefined) continue;
    colNames.push(`"${dbCol}"`);
    boundValues.push(sql`${rawVal}`);
  }

  if (colNames.length === 0) {
    await tx.insert(traderProfiles).values(values);
    return;
  }

  const colList = sql.raw(colNames.join(', '));
  const valList = sql.join(boundValues, sql`, `);
  await tx.execute(sql`INSERT INTO trader_profiles (${colList}) VALUES (${valList})`);
}

const LIVE_SESSION_OPTIONAL_SCHEMA_COLUMNS = [
  'pinned_announcement',
  'stream_tier',
  'registered_viewer_count',
  'guest_viewer_count',
  'cloudflare_live_input_id',
  'cloudflare_whip_url',
  'cloudflare_whep_url',
  'cloudflare_hls_url',
  'cloudflare_rtmps_url',
  'cloudflare_stream_key_enc',
  'recording_enabled',
  'livekit_egress_id',
  'audio_mix_status',
  'active_voice_mode',
  'voice_max_participants',
  'stream_duration_seconds',
];

const LIVE_SESSION_WRITE_MAP: Array<[keyof LiveSessionInsert, string]> = [
  ['traderId', 'trader_id'],
  ['title', 'title'],
  ['announcement', 'announcement'],
  ['pinnedAnnouncement', 'pinned_announcement'],
  ['provider', 'provider'],
  ['streamTier', 'stream_tier'],
  ['roomName', 'room_name'],
  ['activeProductId', 'active_product_id'],
  ['status', 'status'],
  ['viewerCount', 'viewer_count'],
  ['registeredViewerCount', 'registered_viewer_count'],
  ['guestViewerCount', 'guest_viewer_count'],
  ['cloudflareLiveInputId', 'cloudflare_live_input_id'],
  ['cloudflareWhipUrl', 'cloudflare_whip_url'],
  ['cloudflareWhepUrl', 'cloudflare_whep_url'],
  ['cloudflareHlsUrl', 'cloudflare_hls_url'],
  ['cloudflareRtmpsUrl', 'cloudflare_rtmps_url'],
  ['cloudflareStreamKeyEnc', 'cloudflare_stream_key_enc'],
  ['recordingEnabled', 'recording_enabled'],
  ['livekitEgressId', 'livekit_egress_id'],
  ['audioMixStatus', 'audio_mix_status'],
  ['activeVoiceMode', 'active_voice_mode'],
  ['voiceMaxParticipants', 'voice_max_participants'],
  ['streamDurationSeconds', 'stream_duration_seconds'],
  ['startedAt', 'started_at'],
  ['endedAt', 'ended_at'],
];

export async function hasLiveSessionColumnSafe(columnName: string): Promise<boolean> {
  try {
    const cols = await getExistingTableColumnsCached('live_sessions', LIVE_SESSION_OPTIONAL_SCHEMA_COLUMNS);
    return cols.size === 0 ? true : cols.has(columnName);
  } catch {
    return false;
  }
}

export async function loadLiveSessionByIdSafe(id: string): Promise<LiveSessionRow | null> {
  try {
    const [row] = await db.select().from(liveSessions).where(eq(liveSessions.id, id)).limit(1);
    return row ?? null;
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') throw err;
    console.warn('live_sessions column mismatch (42703) — using SELECT * fallback by id.');
    void ensureRuntimeSchema({ force: true });
    const result = await db.execute(sql`SELECT * FROM live_sessions WHERE id = ${id} LIMIT 1`);
    const raw = (result.rows?.[0] ?? null) as Record<string, unknown> | null;
    return raw ? mapRawLiveSessionRow(raw) : null;
  }
}

export async function insertLiveSessionSafe(values: LiveSessionInsert): Promise<LiveSessionRow> {
  const existingCols = await getExistingTableColumnsCached('live_sessions', LIVE_SESSION_OPTIONAL_SCHEMA_COLUMNS);
  const allExpectedPresent = LIVE_SESSION_OPTIONAL_SCHEMA_COLUMNS.every((c) => existingCols.has(c));
  if (allExpectedPresent || existingCols.size === 0) {
    const [inserted] = await db.insert(liveSessions).values(values).returning();
    return inserted;
  }

  console.warn('live_sessions missing newer column(s) — inserting with existing columns only while attempting schema sync.');
  void ensureRuntimeSchema({ force: true });

  const colNames: string[] = [];
  const boundValues: ReturnType<typeof sql>[] = [];
  for (const [jsKey, dbCol] of LIVE_SESSION_WRITE_MAP) {
    if (!existingCols.has(dbCol)) continue;
    const rawVal = values[jsKey];
    if (rawVal === undefined) continue;
    colNames.push(`"${dbCol}"`);
    boundValues.push(sql`${rawVal}`);
  }

  if (colNames.length === 0) {
    const [inserted] = await db.insert(liveSessions).values(values).returning();
    return inserted;
  }

  const colList = sql.raw(colNames.join(', '));
  const valList = sql.join(boundValues, sql`, `);
  const result = await db.execute(sql`INSERT INTO live_sessions (${colList}) VALUES (${valList}) RETURNING *`);
  const raw = (result.rows?.[0] ?? null) as Record<string, unknown> | null;
  if (!raw) throw new Error('Failed to insert live session row.');
  return mapRawLiveSessionRow(raw);
}

export async function updateLiveSessionSafe(
  id: string,
  traderId: string | null,
  patch: Partial<LiveSessionInsert>,
): Promise<LiveSessionRow | null> {
  const existingCols = await getExistingTableColumnsCached('live_sessions', LIVE_SESSION_OPTIONAL_SCHEMA_COLUMNS);
  const allExpectedPresent = LIVE_SESSION_OPTIONAL_SCHEMA_COLUMNS.every((c) => existingCols.has(c));
  if (allExpectedPresent || existingCols.size === 0) {
    const whereClause = traderId
      ? and(eq(liveSessions.id, id), eq(liveSessions.traderId, traderId))
      : eq(liveSessions.id, id);
    const [updated] = await db.update(liveSessions).set(patch).where(whereClause).returning();
    return updated ?? null;
  }

  console.warn('live_sessions missing newer column(s) — updating existing columns only while attempting schema sync.');
  void ensureRuntimeSchema({ force: true });

  const assignments: ReturnType<typeof sql>[] = [];
  for (const [jsKey, dbCol] of LIVE_SESSION_WRITE_MAP) {
    if (!existingCols.has(dbCol)) continue;
    const rawVal = patch[jsKey];
    if (rawVal === undefined) continue;
    assignments.push(sql`${sql.raw(`"${dbCol}"`)} = ${rawVal}`);
  }

  if (assignments.length === 0) {
    const existing = await loadLiveSessionByIdSafe(id);
    if (!existing) return null;
    if (traderId && existing.traderId !== traderId) return null;
    return existing;
  }

  const setList = sql.join(assignments, sql`, `);
  const result = traderId
    ? await db.execute(sql`UPDATE live_sessions SET ${setList} WHERE id = ${id} AND trader_id = ${traderId} RETURNING *`)
    : await db.execute(sql`UPDATE live_sessions SET ${setList} WHERE id = ${id} RETURNING *`);
  const raw = (result.rows?.[0] ?? null) as Record<string, unknown> | null;
  return raw ? mapRawLiveSessionRow(raw) : null;
}

export async function updateViewerCountsSafe(
  sessionId: string,
  viewerCount: number,
  registeredViewerCount: number,
  guestViewerCount: number,
): Promise<void> {
  try {
    await db
      .update(liveSessions)
      .set({ viewerCount, registeredViewerCount, guestViewerCount })
      .where(eq(liveSessions.id, sessionId));
  } catch (err) {
    if (extractPgErrorCode(err) !== '42703') return;
    try {
      await db.execute(sql`UPDATE live_sessions SET viewer_count = ${viewerCount} WHERE id = ${sessionId}`);
    } catch {
      // ignore non-critical viewer count update failure
    }
  }
}

const REQUIRED_COLUMNS: Array<{ table: string; column: string; ddl: string }> = [
  // users (WhatsApp verification columns)
  { table: 'users', column: 'whatsapp_number', ddl: `ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_number text` },
  { table: 'users', column: 'whatsapp_verified', ddl: `ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_verified boolean NOT NULL DEFAULT false` },
  { table: 'users', column: 'whatsapp_verified_at', ddl: `ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_verified_at timestamp` },

  // platform_settings (daily pay-as-you-go, fees, streaming, voice & Premium Live rates)
  { table: 'platform_settings', column: 'trader_daily_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS trader_daily_rate numeric(10, 2) NOT NULL DEFAULT '5.00'` },
  { table: 'platform_settings', column: 'trader_billing_mode', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS trader_billing_mode text NOT NULL DEFAULT 'DAILY'` },
  { table: 'platform_settings', column: 'trader_weekly_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS trader_weekly_rate numeric(10, 2) NOT NULL DEFAULT '25.00'` },
  { table: 'platform_settings', column: 'daily_streaming_hours', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS daily_streaming_hours integer NOT NULL DEFAULT 4` },
  { table: 'platform_settings', column: 'khaya_assistance_fee', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS khaya_assistance_fee numeric(10, 2) NOT NULL DEFAULT '3.00'` },
  { table: 'platform_settings', column: 'products_handling_fee', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS products_handling_fee numeric(10, 2) NOT NULL DEFAULT '2.00'` },
  { table: 'platform_settings', column: 'premium_live_enabled', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_live_enabled boolean NOT NULL DEFAULT true` },
  { table: 'platform_settings', column: 'premium_trader_daily_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_trader_daily_rate numeric(10, 2) NOT NULL DEFAULT '15.00'` },
  { table: 'platform_settings', column: 'premium_streaming_hours', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_streaming_hours integer NOT NULL DEFAULT 6` },
  { table: 'platform_settings', column: 'premium_subscription_days', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_subscription_days integer NOT NULL DEFAULT 30` },
  { table: 'platform_settings', column: 'standard_voice_max_participants', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS standard_voice_max_participants integer NOT NULL DEFAULT 1` },
  { table: 'platform_settings', column: 'premium_voice_max_participants', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_voice_max_participants integer NOT NULL DEFAULT 5` },
  { table: 'platform_settings', column: 'premium_max_concurrent_speakers', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_max_concurrent_speakers integer NOT NULL DEFAULT 3` },
  { table: 'platform_settings', column: 'standard_voice_monthly_minutes', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS standard_voice_monthly_minutes integer NOT NULL DEFAULT 120` },
  { table: 'platform_settings', column: 'premium_voice_monthly_minutes', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_voice_monthly_minutes integer NOT NULL DEFAULT 600` },
  { table: 'platform_settings', column: 'voice_idle_grace_seconds', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS voice_idle_grace_seconds integer NOT NULL DEFAULT 90` },
  { table: 'platform_settings', column: 'livekit_rate_per_participant_min_usd', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS livekit_rate_per_participant_min_usd numeric(10, 5) NOT NULL DEFAULT '0.00400'` },
  { table: 'platform_settings', column: 'cloudflare_stream_rate_per_1k_min_usd', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS cloudflare_stream_rate_per_1k_min_usd numeric(10, 4) NOT NULL DEFAULT '1.0000'` },
  { table: 'platform_settings', column: 'cloudflare_storage_rate_per_1k_min_usd', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS cloudflare_storage_rate_per_1k_min_usd numeric(10, 4) NOT NULL DEFAULT '5.0000'` },
  { table: 'platform_settings', column: 'usd_to_ghs_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS usd_to_ghs_rate numeric(10, 4) NOT NULL DEFAULT '15.5000'` },
  { table: 'platform_settings', column: 'sms_otp_enabled', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS sms_otp_enabled boolean NOT NULL DEFAULT false` },
  { table: 'platform_settings', column: 'whatsapp_otp_enabled', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS whatsapp_otp_enabled boolean NOT NULL DEFAULT false` },
  { table: 'platform_settings', column: 'customer_activation_fee_enabled', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS customer_activation_fee_enabled boolean NOT NULL DEFAULT false` },

  // GhanaPost GPS delivery columns
  { table: 'customer_profiles', column: 'ghana_post_gps', ddl: `ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS ghana_post_gps text DEFAULT ''` },
  { table: 'parent_orders', column: 'snapshot_ghana_post_gps', ddl: `ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS snapshot_ghana_post_gps text NOT NULL DEFAULT ''` },
  { table: 'parent_orders', column: 'snapshot_gps_lat', ddl: `ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS snapshot_gps_lat double precision` },
  { table: 'parent_orders', column: 'snapshot_gps_lng', ddl: `ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS snapshot_gps_lng double precision` },

  // trader_profiles (market location tags + Premium Trader Live entitlement columns)
  { table: 'trader_profiles', column: 'market_location', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS market_location text NOT NULL DEFAULT ''` },
  { table: 'trader_profiles', column: 'market_corner', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS market_corner text NOT NULL DEFAULT ''` },
  { table: 'trader_profiles', column: 'pickup_tag', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS pickup_tag text` },
  { table: 'trader_profiles', column: 'premium_live_enabled', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_live_enabled boolean NOT NULL DEFAULT false` },
  { table: 'trader_profiles', column: 'premium_live_suspended', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_live_suspended boolean NOT NULL DEFAULT false` },
  { table: 'trader_profiles', column: 'premium_live_expires_at', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_live_expires_at timestamp` },
  { table: 'trader_profiles', column: 'premium_voice_capacity_override', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_voice_capacity_override integer` },
  { table: 'trader_profiles', column: 'custom_streaming_hours_override', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS custom_streaming_hours_override integer` },

  // live_sessions (hybrid Cloudflare Stream + LiveKit voice columns)
  { table: 'live_sessions', column: 'pinned_announcement', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS pinned_announcement text DEFAULT ''` },
  { table: 'live_sessions', column: 'stream_tier', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS stream_tier text NOT NULL DEFAULT 'STANDARD'` },
  { table: 'live_sessions', column: 'registered_viewer_count', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS registered_viewer_count integer NOT NULL DEFAULT 0` },
  { table: 'live_sessions', column: 'guest_viewer_count', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS guest_viewer_count integer NOT NULL DEFAULT 0` },
  { table: 'live_sessions', column: 'cloudflare_live_input_id', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_live_input_id text` },
  { table: 'live_sessions', column: 'cloudflare_whip_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_whip_url text` },
  { table: 'live_sessions', column: 'cloudflare_whep_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_whep_url text` },
  { table: 'live_sessions', column: 'cloudflare_hls_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_hls_url text` },
  { table: 'live_sessions', column: 'cloudflare_rtmps_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_rtmps_url text` },
  { table: 'live_sessions', column: 'cloudflare_stream_key_enc', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_stream_key_enc text` },
  { table: 'live_sessions', column: 'recording_enabled', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS recording_enabled boolean NOT NULL DEFAULT false` },
  { table: 'live_sessions', column: 'livekit_egress_id', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS livekit_egress_id text` },
  { table: 'live_sessions', column: 'audio_mix_status', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS audio_mix_status text NOT NULL DEFAULT 'IDLE'` },
  { table: 'live_sessions', column: 'active_voice_mode', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS active_voice_mode text NOT NULL DEFAULT 'PRIVATE'` },
  { table: 'live_sessions', column: 'voice_max_participants', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS voice_max_participants integer NOT NULL DEFAULT 1` },
  { table: 'live_sessions', column: 'stream_duration_seconds', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS stream_duration_seconds integer NOT NULL DEFAULT 0` },

  // parent_orders (service fee breakdown columns)
  { table: 'parent_orders', column: 'khaya_assistance_fee', ddl: `ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS khaya_assistance_fee numeric(10, 2) NOT NULL DEFAULT '0.00'` },
  { table: 'parent_orders', column: 'products_handling_fee', ddl: `ALTER TABLE parent_orders ADD COLUMN IF NOT EXISTS products_handling_fee numeric(10, 2) NOT NULL DEFAULT '0.00'` },

  // Regional management & facility cash deposit columns
  { table: 'collection_centres', column: 'contact_phone', ddl: `ALTER TABLE collection_centres ADD COLUMN IF NOT EXISTS contact_phone text NOT NULL DEFAULT ''` },
  { table: 'collection_centres', column: 'cash_collection_enabled', ddl: `ALTER TABLE collection_centres ADD COLUMN IF NOT EXISTS cash_collection_enabled boolean NOT NULL DEFAULT true` },
  { table: 'collection_centres', column: 'establishment_status', ddl: `ALTER TABLE collection_centres ADD COLUMN IF NOT EXISTS establishment_status text NOT NULL DEFAULT 'OPERATIONAL'` },
  { table: 'delivery_points', column: 'contact_phone', ddl: `ALTER TABLE delivery_points ADD COLUMN IF NOT EXISTS contact_phone text NOT NULL DEFAULT ''` },
  { table: 'delivery_points', column: 'cash_collection_enabled', ddl: `ALTER TABLE delivery_points ADD COLUMN IF NOT EXISTS cash_collection_enabled boolean NOT NULL DEFAULT true` },
  { table: 'delivery_points', column: 'establishment_status', ddl: `ALTER TABLE delivery_points ADD COLUMN IF NOT EXISTS establishment_status text NOT NULL DEFAULT 'OPERATIONAL'` },
  { table: 'admin_accounts', column: 'assigned_region_id', ddl: `ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS assigned_region_id uuid REFERENCES regions(id)` },
  { table: 'admin_accounts', column: 'referral_code', ddl: `ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS referral_code text UNIQUE` },
  { table: 'admin_accounts', column: 'notes', ddl: `ALTER TABLE admin_accounts ADD COLUMN IF NOT EXISTS notes text DEFAULT ''` },
  { table: 'customer_profiles', column: 'referred_by_manager_id', ddl: `ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS referred_by_manager_id uuid REFERENCES admin_accounts(id)` },
  { table: 'trader_profiles', column: 'referred_by_manager_id', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS referred_by_manager_id uuid REFERENCES admin_accounts(id)` },
];

const REQUIRED_TABLES: Array<{ table: string; statements: string[] }> = [
  {
    table: 'voice_requests',
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid NOT NULL REFERENCES live_sessions(id),
        user_id uuid NOT NULL REFERENCES users(id),
        market_id text,
        display_name text NOT NULL,
        status text NOT NULL DEFAULT 'WAITING',
        requested_mode text NOT NULL DEFAULT 'PRIVATE',
        topic text DEFAULT '',
        queue_position integer NOT NULL DEFAULT 1,
        public_consent_confirmed_at timestamp,
        handled_by_user_id uuid REFERENCES users(id),
        decline_reason text,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        ended_at timestamp
      )`,
      `CREATE INDEX IF NOT EXISTS voice_requests_session_status_idx ON voice_requests (session_id, status)`,
      `CREATE INDEX IF NOT EXISTS voice_requests_session_user_idx ON voice_requests (session_id, user_id)`,
    ],
  },
  {
    table: 'voice_sessions',
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid NOT NULL REFERENCES live_sessions(id),
        trader_id uuid NOT NULL REFERENCES trader_profiles(id),
        customer_user_id uuid NOT NULL REFERENCES users(id),
        customer_market_id text,
        customer_name text NOT NULL,
        request_id uuid REFERENCES voice_requests(id),
        mode text NOT NULL DEFAULT 'PRIVATE',
        status text NOT NULL DEFAULT 'ACTIVE',
        is_muted boolean NOT NULL DEFAULT true,
        private_seconds integer NOT NULL DEFAULT 0,
        public_seconds integer NOT NULL DEFAULT 0,
        total_seconds integer NOT NULL DEFAULT 0,
        last_mode_switch_at timestamp NOT NULL DEFAULT now(),
        last_heartbeat_at timestamp NOT NULL DEFAULT now(),
        disconnected_at timestamp,
        ended_reason text,
        reminder_count integer NOT NULL DEFAULT 0,
        last_reminder_at timestamp,
        started_at timestamp NOT NULL DEFAULT now(),
        ended_at timestamp
      )`,
      `CREATE INDEX IF NOT EXISTS voice_sessions_session_status_idx ON voice_sessions (session_id, status)`,
      `CREATE INDEX IF NOT EXISTS voice_sessions_trader_started_idx ON voice_sessions (trader_id, started_at)`,
    ],
  },
  {
    table: 'voice_usage_records',
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_usage_records (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        trader_id uuid NOT NULL REFERENCES trader_profiles(id),
        month_key text NOT NULL,
        private_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        public_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        total_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        session_count integer NOT NULL DEFAULT 0,
        cloudflare_broadcast_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        cloudflare_delivery_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        estimated_livekit_usd numeric(10, 4) NOT NULL DEFAULT '0.0000',
        estimated_cloudflare_usd numeric(10, 4) NOT NULL DEFAULT '0.0000',
        provider_reported_livekit_usd numeric(10, 4),
        provider_reported_cloudflare_usd numeric(10, 4),
        updated_at timestamp NOT NULL DEFAULT now()
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS voice_usage_trader_month_idx ON voice_usage_records (trader_id, month_key)`,
      `CREATE INDEX IF NOT EXISTS voice_usage_month_idx ON voice_usage_records (month_key)`,
    ],
  },
  {
    table: 'verification_codes',
    statements: [
      `CREATE TABLE IF NOT EXISTS verification_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        channel text NOT NULL DEFAULT 'WHATSAPP_NOVU',
        target_phone text NOT NULL,
        target_email text NOT NULL,
        code_hash text NOT NULL,
        attempts integer NOT NULL DEFAULT 0,
        expires_at timestamp NOT NULL,
        used_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      )`,
    ],
  },
  {
    table: 'product_reports',
    statements: [
      `CREATE TABLE IF NOT EXISTS product_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        product_id uuid NOT NULL REFERENCES products(id),
        reporter_user_id uuid REFERENCES users(id),
        reason text NOT NULL,
        details text DEFAULT '',
        status text NOT NULL DEFAULT 'OPEN',
        resolution_notes text,
        resolved_by_user_id uuid REFERENCES users(id),
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )`,
    ],
  },
  {
    table: 'cash_deposit_requests',
    statements: [
      `CREATE TABLE IF NOT EXISTS cash_deposit_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        request_ref text NOT NULL UNIQUE,
        account_type text NOT NULL,
        user_id uuid NOT NULL REFERENCES users(id),
        customer_id uuid REFERENCES customer_profiles(id),
        trader_id uuid REFERENCES trader_profiles(id),
        region_id uuid NOT NULL REFERENCES regions(id),
        facility_type text NOT NULL,
        facility_id uuid NOT NULL,
        facility_name text NOT NULL,
        facility_code text NOT NULL,
        requested_amount numeric(12, 2) NOT NULL,
        actual_amount_received numeric(12, 2),
        discrepancy_flagged boolean NOT NULL DEFAULT false,
        status text NOT NULL DEFAULT 'PENDING_CASH_COLLECTION',
        customer_note text DEFAULT '',
        collection_note text DEFAULT '',
        collection_ref text DEFAULT '',
        confirmed_by_user_id uuid REFERENCES users(id),
        confirmed_by_staff_code text,
        confirmed_by_name text,
        confirmed_at timestamp,
        decided_by_user_id uuid REFERENCES users(id),
        decided_by_staff_code text,
        decided_by_name text,
        decided_by_role text,
        decided_at timestamp,
        rejection_reason text,
        refund_reconciliation_status text NOT NULL DEFAULT 'NONE',
        refund_reconciled_at timestamp,
        refund_reconciled_note text,
        ledger_entry_id uuid REFERENCES ledger_entries(id),
        wallet_transaction_ref text,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )`,
      `CREATE INDEX IF NOT EXISTS cash_deposit_region_status_idx ON cash_deposit_requests (region_id, status)`,
      `CREATE INDEX IF NOT EXISTS cash_deposit_facility_idx ON cash_deposit_requests (facility_type, facility_id)`,
      `CREATE INDEX IF NOT EXISTS cash_deposit_user_idx ON cash_deposit_requests (user_id)`,
    ],
  },
  {
    table: 'regional_issue_reports',
    statements: [
      `CREATE TABLE IF NOT EXISTS regional_issue_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        report_ref text NOT NULL UNIQUE,
        region_id uuid NOT NULL REFERENCES regions(id),
        reported_by_user_id uuid NOT NULL REFERENCES users(id),
        reported_by_staff_code text NOT NULL,
        facility_type text NOT NULL DEFAULT 'REGION',
        facility_id uuid,
        facility_name text DEFAULT '',
        title text NOT NULL,
        description text NOT NULL,
        priority text NOT NULL DEFAULT 'MEDIUM',
        status text NOT NULL DEFAULT 'OPEN',
        resolution_notes text,
        resolved_by_user_id uuid REFERENCES users(id),
        resolved_at timestamp,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )`,
    ],
  },
];

let inFlightSync: Promise<boolean> | null = null;
let lastSuccessAt = 0;

/**
 * Checks information_schema first (read-only) so databases that are already up to date
 * never execute unnecessary DDL (avoiding PostgreSQL 15+ code 42501 permission errors).
 * Only runs missing ALTER TABLE / CREATE TABLE statements when drift is actually detected.
 */
const CORE_BOOTSTRAP_TABLES = [
  'platform_settings',
  'countries',
  'regions',
  'cities',
  'areas',
  'collection_centres',
  'delivery_points',
  'delivery_pricing_rules',
  'users',
  'admin_accounts',
  'id_sequences',
  'customer_profiles',
  'categories',
  'trader_profiles',
  'products',
  'live_sessions',
  'parent_orders',
  'trader_sub_orders',
  'order_items',
  'payments',
  'verification_codes',
  'product_reports',
  'cash_deposit_requests',
  'regional_issue_reports',
];

function explainPgError(code: string): string {
  if (code === 'ECONNREFUSED') return ' (cannot reach PostgreSQL host/port — check SQL_HOST and that PostgreSQL is running)';
  if (code === 'ENOTFOUND') return ' (SQL_HOST DNS not found — use the internal Coolify Postgres hostname)';
  if (code === '28P01') return ' (authentication failed — check SQL_USER and SQL_PASSWORD)';
  if (code === '3D000') return ' (database does not exist — check SQL_DB_NAME)';
  if (code === '42501') return ' (permission denied — grant CREATE/ALTER on schema public to SQL_USER)';
  if (code === '42P01') return ' (core table missing)';
  return '';
}

export async function ensureRuntimeSchema(options?: { force?: boolean }): Promise<boolean> {
  if (!options?.force && lastSuccessAt > 0 && Date.now() - lastSuccessAt < 5 * 60_000) {
    return true;
  }
  if (inFlightSync) {
    return inFlightSync;
  }

  const host = process.env['SQL_HOST'];
  const port = Number(process.env['SQL_PORT'] || 5432);
  const database = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_USER']
    ? process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD']
    : process.env['SQL_PASSWORD'];

  if (!host || !database || !user) {
    console.warn('Runtime schema sync skipped: SQL_HOST, SQL_DB_NAME, or SQL_USER is missing.');
    return false;
  }

  inFlightSync = (async () => {
    const adminPool = new Pool({
      host,
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      database,
      user,
      password,
      max: 1,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 10_000,
    });
    adminPool.on('error', (err: Error & { code?: string }) => {
      console.warn(`Runtime schema sync pool reset (${err?.code || 'CLOSED'}): ${err?.message || 'idle close'}`);
    });

    try {
      // Step 1: Read-only check against information_schema — avoids DDL entirely when synced
      const readSchema = async () => {
        const res = await adminPool.query<{ table_name: string; column_name: string }>(
          `SELECT table_name, column_name
           FROM information_schema.columns
           WHERE table_schema = 'public'`,
        );
        const tables = new Set<string>();
        const cols = new Set<string>();
        for (const row of res.rows) {
          tables.add(row.table_name);
          cols.add(`${row.table_name}.${row.column_name}`);
        }
        return { tables, cols };
      };

      let { tables: existingTables, cols: existingCols } = await readSchema();

      // Step 2: If any core table is missing (fresh PostgreSQL database), run idempotent full bootstrap SQL
      const missingCoreTables = CORE_BOOTSTRAP_TABLES.filter((t) => !existingTables.has(t));
      if (missingCoreTables.length > 0) {
        const bootstrapPath = path.resolve(process.cwd(), 'src/db/schema-bootstrap.sql');
        if (fs.existsSync(bootstrapPath)) {
          console.log(
            `Fresh or incomplete database detected (${missingCoreTables.length} core table(s) missing). Applying schema-bootstrap.sql...`,
          );
          const bootstrapSql = fs.readFileSync(bootstrapPath, 'utf8');
          await adminPool.query(bootstrapSql);
          const refreshed = await readSchema();
          existingTables = refreshed.tables;
          existingCols = refreshed.cols;
          console.log(`Core schema bootstrap complete (${existingTables.size} table(s) present in public schema).`);
        } else {
          console.warn(`schema-bootstrap.sql not found at ${bootstrapPath}`);
        }
      }

      const missingColumnDdls = REQUIRED_COLUMNS.filter(
        (c) => existingTables.has(c.table) && !existingCols.has(`${c.table}.${c.column}`),
      ).map((c) => c.ddl);

      const missingTableDdls = REQUIRED_TABLES.filter(
        (t) => !existingTables.has(t.table),
      ).flatMap((t) => t.statements);

      const pendingStatements = [...missingColumnDdls, ...missingTableDdls];
      if (pendingStatements.length === 0) {
        lastSuccessAt = Date.now();
        console.log('Runtime schema sync verified (all required tables & columns already present; no DDL needed).');
        return true;
      }

      // Step 3: Apply ONLY genuinely missing incremental statements
      let applied = 0;
      let permissionDenied = false;
      for (const stmt of pendingStatements) {
        try {
          await adminPool.query(stmt);
          applied++;
        } catch (err) {
          const pgCode = (err as { code?: string })?.code || 'unknown';
          const pgMsg = (err as { message?: string })?.message || 'DDL skipped';
          if (pgCode === '42501') {
            permissionDenied = true;
            break;
          }
          console.warn(`Runtime schema sync skipped statement (code=${pgCode}): ${pgMsg}`);
        }
      }

      if (permissionDenied) {
        console.warn(
          `Runtime schema sync needs schema migration privileges (42501) to apply ${pendingStatements.length - applied} missing schema update(s).`,
        );
        return false;
      }

      lastSuccessAt = Date.now();
      console.log(`Runtime schema sync applied ${applied} missing schema update(s).`);
      return true;
    } catch (err) {
      const pgCode = extractPgErrorCode(err) || 'unknown';
      const pgMsg = err instanceof Error ? err.message : String(err);
      console.warn(`Runtime schema sync check deferred (code=${pgCode})${explainPgError(pgCode)}: ${pgMsg}`);
      return false;
    } finally {
      await adminPool.end().catch(() => {});
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}
