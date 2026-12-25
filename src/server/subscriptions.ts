import { and, desc, eq, gte, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditEvents,
  ledgerEntries,
  liveSessions,
  notifications,
  platformSettings,
  traderProfiles,
} from '../db/schema.ts';
import { generateRef, logAuditEvent } from './security.ts';

export interface TraderStreamingUsage {
  dailyStreamingHours: number;
  dailyLimitMinutes: number;
  streamingMinutesUsedToday: number;
  streamingMinutesRemainingToday: number;
  streamingLimitReached: boolean;
  resetsAtUtc: string;
}

export interface TraderSubscriptionState {
  phase: 'PENDING_APPROVAL' | 'TRIAL' | 'ACTIVE' | 'DUE_REMINDER' | 'GRACE_PERIOD' | 'RESTRICTED';
  canCommunicate: boolean;
  isRestricted: boolean;
  showMonthlyReminder: boolean;
  inGracePeriod: boolean;
  monthlyFee: string;
  dailyRate: string;
  billingMode: 'DAILY' | 'WEEKLY';
  weeklyRate: string;
  dailyStreamingHours: number;
  streamingMinutesUsedToday?: number;
  streamingMinutesRemainingToday?: number;
  streamingLimitReached?: boolean;
  trialDays: number;
  billingReminderDay: number;
  gracePeriodDays: number;
  daysLeftInTrial: number;
  graceDaysRemaining: number;
  dueAt: string | null;
  graceEndsAt: string | null;
  paidThroughAt: string | null;
  customerFacingLabel: string | null;
  bannerMessage: string | null;
}

export interface SponsorAdRecord {
  id: string;
  sponsorName: string;
  title: string;
  subtitle: string;
  badgeLabel: string;
  imageUrl: string | null;
  ctaLabel: string;
  targetUrl: string | null;
  liveSessionId: string | null;
  isLive: boolean;
  active: boolean;
  priority: number;
  updatedAt: string;
}

type TraderSubFields = {
  verificationStatus: string;
  subscriptionStatus: string;
  trialEndsAt: Date | null;
  subscriptionRenewsAt: Date | null;
};

type SettingsSubFields = {
  traderSubscriptionFee: string;
  traderDailyRate?: string | null;
  traderBillingMode?: string | null;
  traderWeeklyRate?: string | null;
  dailyStreamingHours?: number | null;
  traderTrialDays: number;
  billingDayOfMonth: number;
  gracePeriodDays: number;
  currencySymbol: string;
};

const DAY_MS = 86_400_000;

export function getEffectiveDailyRate(settings: Pick<SettingsSubFields, 'traderDailyRate' | 'traderSubscriptionFee'>): number {
  const raw = settings.traderDailyRate;
  if (raw !== undefined && raw !== null && raw !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed * 100) / 100;
  }
  const fallback = Number(settings.traderSubscriptionFee || '5.00');
  return Number.isFinite(fallback) && fallback >= 0 ? Math.round(fallback * 100) / 100 : 5;
}

export function getEffectiveBillingMode(settings: Pick<SettingsSubFields, 'traderBillingMode'>): 'DAILY' | 'WEEKLY' {
  return String(settings.traderBillingMode || 'DAILY').toUpperCase() === 'WEEKLY' ? 'WEEKLY' : 'DAILY';
}

export function getEffectiveWeeklyRate(
  settings: Pick<SettingsSubFields, 'traderWeeklyRate' | 'traderDailyRate' | 'traderSubscriptionFee'>,
): number {
  const raw = settings.traderWeeklyRate;
  if (raw !== undefined && raw !== null && raw !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed * 100) / 100;
  }
  return Math.round(getEffectiveDailyRate(settings) * 7 * 100) / 100;
}

export function getEffectiveDailyStreamingHours(settings: Pick<SettingsSubFields, 'dailyStreamingHours'>): number {
  const raw = Number(settings.dailyStreamingHours ?? 4);
  if (!Number.isFinite(raw)) return 4;
  return Math.min(24, Math.max(1, Math.round(raw)));
}

export async function getTraderStreamingUsageToday(
  traderId: string,
  dailyStreamingHours: number,
  now: Date = new Date(),
): Promise<TraderStreamingUsage> {
  const safeHours = Math.min(24, Math.max(1, Math.round(dailyStreamingHours || 4)));
  const dailyLimitMinutes = safeHours * 60;
  const startOfUtcDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  const resetsAtUtc = new Date(startOfUtcDay.getTime() + DAY_MS).toISOString();

  const rows = await db
    .select({
      startedAt: liveSessions.startedAt,
      endedAt: liveSessions.endedAt,
      status: liveSessions.status,
    })
    .from(liveSessions)
    .where(
      and(
        eq(liveSessions.traderId, traderId),
        or(gte(liveSessions.endedAt, startOfUtcDay), isNull(liveSessions.endedAt)),
      ),
    );

  let usedMs = 0;
  const nowMs = now.getTime();
  const dayStartMs = startOfUtcDay.getTime();

  for (const row of rows) {
    if (!row.startedAt) continue;
    const startMs = Math.max(new Date(row.startedAt).getTime(), dayStartMs);
    const endMs = row.endedAt ? Math.min(new Date(row.endedAt).getTime(), nowMs) : nowMs;
    if (endMs > startMs) {
      usedMs += endMs - startMs;
    }
  }

  const usedMinutes = Math.min(dailyLimitMinutes, Math.ceil(usedMs / 60_000));
  const remainingMinutes = Math.max(0, dailyLimitMinutes - usedMinutes);

  return {
    dailyStreamingHours: safeHours,
    dailyLimitMinutes,
    streamingMinutesUsedToday: usedMinutes,
    streamingMinutesRemainingToday: remainingMinutes,
    streamingLimitReached: remainingMinutes <= 0,
    resetsAtUtc,
  };
}

export function isSafeHttpOrRelativeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

export function getNextMonthlyCycleEnd(fromDate: Date): Date {
  return new Date(fromDate.getTime() + DAY_MS);
}

export function computeTraderSubscriptionState(
  trader: TraderSubFields,
  settings: SettingsSubFields,
  now: Date = new Date(),
  streamingUsage?: TraderStreamingUsage,
): TraderSubscriptionState {
  const sym = settings.currencySymbol || 'GH₵';
  const billingMode = getEffectiveBillingMode(settings);
  const dailyRateNum = getEffectiveDailyRate(settings);
  const dailyRate = dailyRateNum.toFixed(2);
  const weeklyRateNum = getEffectiveWeeklyRate(settings);
  const weeklyRate = weeklyRateNum.toFixed(2);
  const isWeekly = billingMode === 'WEEKLY';
  const activeRateLabel = isWeekly ? `${sym} ${weeklyRate}/week` : `${sym} ${dailyRate}/day`;
  const passName = isWeekly ? 'Weekly Subscription' : 'Daily Pass';
  const passLower = isWeekly ? 'weekly subscription' : 'daily pay-as-you-go pass';
  const dailyStreamingHours = getEffectiveDailyStreamingHours(settings);
  const trialDays = Math.max(0, settings.traderTrialDays ?? 7);
  const reminderDay = Math.min(31, Math.max(1, settings.billingDayOfMonth ?? 29));
  const graceDays = Math.max(0, settings.gracePeriodDays ?? 1);

  const base = {
    monthlyFee: isWeekly ? weeklyRate : dailyRate,
    dailyRate,
    billingMode,
    weeklyRate,
    dailyStreamingHours,
    ...(streamingUsage
      ? {
          streamingMinutesUsedToday: streamingUsage.streamingMinutesUsedToday,
          streamingMinutesRemainingToday: streamingUsage.streamingMinutesRemainingToday,
          streamingLimitReached: streamingUsage.streamingLimitReached,
        }
      : {}),
    trialDays,
    billingReminderDay: reminderDay,
    gracePeriodDays: graceDays,
    daysLeftInTrial: 0,
    graceDaysRemaining: 0,
    dueAt: null as string | null,
    graceEndsAt: null as string | null,
    paidThroughAt: trader.subscriptionRenewsAt ? trader.subscriptionRenewsAt.toISOString() : null,
  };

  if (trader.verificationStatus !== 'APPROVED') {
    return {
      ...base,
      phase: 'PENDING_APPROVAL',
      canCommunicate: false,
      isRestricted: true,
      showMonthlyReminder: false,
      inGracePeriod: false,
      customerFacingLabel: 'Pending Store Verification',
      bannerMessage: `Your store is awaiting Head Admin approval. Once approved, you get a ${trialDays}-day free trial (${dailyStreamingHours}h/day live streaming limit), then ${isWeekly ? 'weekly subscription' : 'pay-as-you-go'} at ${activeRateLabel}.`,
    };
  }

  if (trader.subscriptionStatus === 'SUSPENDED' || trader.subscriptionStatus === 'CANCELLED') {
    return {
      ...base,
      phase: 'RESTRICTED',
      canCommunicate: false,
      isRestricted: true,
      showMonthlyReminder: true,
      inGracePeriod: false,
      customerFacingLabel: `Temporarily Unavailable — ${passName} Needed`,
      bannerMessage: `Your trading access is paused. Activate a ${passLower} (${activeRateLabel} · ${dailyStreamingHours}h/day live limit) via Paystack MoMo or Collection Point cash to resume.`,
    };
  }

  const paidThrough = trader.subscriptionRenewsAt ? new Date(trader.subscriptionRenewsAt) : null;
  const trialEnds = trader.trialEndsAt ? new Date(trader.trialEndsAt) : null;

  // Determine the active entitlement anchor date (paid pass takes precedence over trial)
  const effectiveDue = paidThrough && (!trialEnds || paidThrough.getTime() >= trialEnds.getTime())
    ? paidThrough
    : trialEnds;

  // Active paid pass / weekly subscription
  if (paidThrough && now.getTime() <= paidThrough.getTime()) {
    const msLeft = paidThrough.getTime() - now.getTime();
    const hoursLeft = Math.ceil(msLeft / 3_600_000);
    const shouldRemind = hoursLeft <= (isWeekly ? 24 : 12);
    return {
      ...base,
      phase: shouldRemind ? 'DUE_REMINDER' : 'ACTIVE',
      canCommunicate: true,
      isRestricted: false,
      showMonthlyReminder: shouldRemind,
      inGracePeriod: false,
      dueAt: paidThrough.toISOString(),
      graceEndsAt: new Date(paidThrough.getTime() + graceDays * DAY_MS).toISOString(),
      customerFacingLabel: null,
      bannerMessage: shouldRemind
        ? `${passName} expires in ${hoursLeft} hour${hoursLeft === 1 ? '' : 's'} (${paidThrough.toLocaleString()}). Renew at ${activeRateLabel} to keep live selling (${dailyStreamingHours}h/day streaming cap).`
        : null,
    };
  }

  // Active free trial
  if (trialEnds && now.getTime() <= trialEnds.getTime()) {
    const daysLeftInTrial = Math.max(1, Math.ceil((trialEnds.getTime() - now.getTime()) / DAY_MS));
    const shouldRemind = daysLeftInTrial <= 2;
    return {
      ...base,
      phase: 'TRIAL',
      canCommunicate: true,
      isRestricted: false,
      showMonthlyReminder: shouldRemind,
      inGracePeriod: false,
      daysLeftInTrial,
      dueAt: trialEnds.toISOString(),
      graceEndsAt: new Date(trialEnds.getTime() + graceDays * DAY_MS).toISOString(),
      customerFacingLabel: null,
      bannerMessage: `Free trial active: ${daysLeftInTrial} day${daysLeftInTrial === 1 ? '' : 's'} left (${dailyStreamingHours}h/day live limit). After trial, ${isWeekly ? `subscribe weekly at ${activeRateLabel}` : `pay only on the days you sell at ${activeRateLabel}`}.`,
    };
  }

  // Expired — check grace period
  if (effectiveDue) {
    const graceEnds = new Date(effectiveDue.getTime() + graceDays * DAY_MS);
    if (now.getTime() <= graceEnds.getTime()) {
      const graceDaysRemaining = Math.max(1, Math.ceil((graceEnds.getTime() - now.getTime()) / DAY_MS));
      return {
        ...base,
        phase: 'GRACE_PERIOD',
        canCommunicate: true,
        isRestricted: false,
        showMonthlyReminder: true,
        inGracePeriod: true,
        graceDaysRemaining,
        dueAt: effectiveDue.toISOString(),
        graceEndsAt: graceEnds.toISOString(),
        customerFacingLabel: `${passName} Expiring`,
        bannerMessage: `Grace window active (${graceDaysRemaining} day${graceDaysRemaining === 1 ? '' : 's'} left). Renew your ${passLower} (${activeRateLabel} · ${dailyStreamingHours}h/day live limit) to keep customer replies and live rooms open.`,
      };
    }

    return {
      ...base,
      phase: 'RESTRICTED',
      canCommunicate: false,
      isRestricted: true,
      showMonthlyReminder: true,
      inGracePeriod: false,
      dueAt: effectiveDue.toISOString(),
      graceEndsAt: graceEnds.toISOString(),
      customerFacingLabel: `Limited Availability — ${passName} Required`,
      bannerMessage: `No active ${passLower}. You can still view waiting customers, but replies and live streaming (${dailyStreamingHours}h/day cap) stay paused until you activate at ${activeRateLabel}.`,
    };
  }

  // Approved trader with neither trial nor paid pass active
  return {
    ...base,
    phase: 'RESTRICTED',
    canCommunicate: false,
    isRestricted: true,
    showMonthlyReminder: true,
    inGracePeriod: false,
    customerFacingLabel: `Limited Availability — ${passName} Required`,
    bannerMessage: `Activate a ${passLower} (${activeRateLabel} · ${dailyStreamingHours}h/day live streaming limit) via Paystack MoMo or Collection Point cash to start live selling.`,
  };
}

// Fire one reminder notification per day when a trader's pass is expiring or paused
export async function maybeSendMonthlyTraderReminder(
  trader: typeof traderProfiles.$inferSelect,
  settings: SettingsSubFields,
  subState: TraderSubscriptionState,
): Promise<void> {
  if (!subState.showMonthlyReminder) return;
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const isWeekly = subState.billingMode === 'WEEKLY';
  const passTitle = isWeekly ? 'Weekly Subscription' : 'Daily Pass';
  const markerTitle =
    subState.phase === 'RESTRICTED'
      ? `${passTitle} Required (${dayKey})`
      : subState.phase === 'GRACE_PERIOD'
        ? `Grace Window Reminder (${dayKey})`
        : `${passTitle} Reminder (${dayKey})`;

  const existing = await db
    .select({ id: notifications.id, title: notifications.title })
    .from(notifications)
    .where(eq(notifications.userId, trader.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(20);

  if (existing.some((n) => n.title === markerTitle)) return;

  await db.insert(notifications).values({
    userId: trader.userId,
    title: markerTitle,
    message:
      subState.bannerMessage ||
      `Activate a ${isWeekly ? `weekly subscription (${settings.currencySymbol} ${subState.weeklyRate}/week` : `daily pay-as-you-go pass (${settings.currencySymbol} ${subState.dailyRate}/day`} · ${subState.dailyStreamingHours}h/day live limit) via Paystack MoMo or Collection Point cash.`,
    linkPath: '/trader',
  });
}

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update'>;

export async function activateTraderSubscriptionCycle(params: {
  executor: DbExecutor;
  traderId: string;
  settings: typeof platformSettings.$inferSelect;
  amount: string;
  paymentRef: string;
  methodLabel: string;
  daysCount?: number;
  actingUserId?: string | null;
  actingRole: string;
  skipAudit?: boolean;
}) {
  const { executor, traderId, settings, amount, paymentRef, methodLabel, actingUserId, actingRole, skipAudit } = params;
  const [trader] = await executor
    .select()
    .from(traderProfiles)
    .where(eq(traderProfiles.id, traderId))
    .for('update')
    .limit(1);
  if (!trader) return null;

  const billingMode = getEffectiveBillingMode(settings);
  const isWeekly = billingMode === 'WEEKLY';
  const dailyRate = getEffectiveDailyRate(settings);
  const weeklyRate = getEffectiveWeeklyRate(settings);
  const dailyHours = getEffectiveDailyStreamingHours(settings);
  const computedDays =
    params.daysCount && Number.isFinite(params.daysCount) && params.daysCount > 0
      ? Math.round(params.daysCount)
      : isWeekly
        ? (weeklyRate > 0 ? Math.max(1, Math.round(Number(amount) / weeklyRate)) : 1) * 7
        : dailyRate > 0
          ? Math.max(1, Math.round(Number(amount) / dailyRate))
          : 1;
  const maxDays = isWeekly ? 84 : 30;
  const days = Math.min(maxDays, Math.max(1, computedDays));
  const weeks = Math.max(1, Math.round(days / 7));
  const planLabel = isWeekly
    ? `${weeks} week${weeks === 1 ? '' : 's'} (${days} days)`
    : `${days} day${days === 1 ? '' : 's'}`;

  const now = new Date();
  const baseDate =
    trader.subscriptionRenewsAt && trader.subscriptionRenewsAt.getTime() > now.getTime()
      ? trader.subscriptionRenewsAt
      : now;
  const newRenewsAt = new Date(baseDate.getTime() + days * DAY_MS);

  const [updated] = await executor
    .update(traderProfiles)
    .set({
      subscriptionStatus: 'ACTIVE',
      subscriptionRenewsAt: newRenewsAt,
      updatedAt: now,
    })
    .where(eq(traderProfiles.id, trader.id))
    .returning();

  await executor.insert(ledgerEntries).values({
    entryRef: await generateRef('LDG'),
    category: 'PLATFORM_FEE',
    direction: 'CREDIT',
    amount: Number(amount).toFixed(2),
    currencyCode: settings.currencyCode,
    traderId: trader.id,
    description: `Trader ${isWeekly ? 'weekly subscription' : 'daily pay-as-you-go pass'} (${planLabel}, ${dailyHours}h/day live limit, ${methodLabel}) — ${paymentRef}. Active through ${newRenewsAt.toLocaleString()}.`,
  });

  await executor.insert(notifications).values({
    userId: trader.userId,
    title: isWeekly
      ? `Weekly Subscription Active — ${weeks} Week${weeks === 1 ? '' : 's'} Unlocked`
      : `Daily Pass Active — ${days} Day${days === 1 ? '' : 's'} Unlocked`,
    message: `Your ${isWeekly ? 'weekly subscription' : 'daily pay-as-you-go pass'} of ${settings.currencySymbol}${Number(amount).toFixed(2)} (${planLabel}, ${dailyHours}h/day live streaming limit, ${methodLabel}, ${paymentRef}) is approved and active through ${newRenewsAt.toLocaleString()}.`,
    linkPath: '/trader?tab=live',
  });

  if (!skipAudit) {
    await logAuditEvent({
      actorUserId: actingUserId ?? null,
      actorRole: actingRole,
      action: isWeekly ? 'TRADER_WEEKLY_SUBSCRIPTION_ACTIVATED' : 'TRADER_DAILY_PASS_ACTIVATED',
      entityType: 'trader_profiles',
      entityId: trader.marketId,
      previousValue: { subscriptionStatus: trader.subscriptionStatus, subscriptionRenewsAt: trader.subscriptionRenewsAt },
      newValue: {
        billingMode,
        subscriptionStatus: 'ACTIVE',
        subscriptionRenewsAt: newRenewsAt.toISOString(),
        days,
        ...(isWeekly ? { weeks, weeklyRate: weeklyRate.toFixed(2) } : {}),
        dailyRate: dailyRate.toFixed(2),
        dailyStreamingHours: dailyHours,
        paymentRef,
        methodLabel,
        amount,
      },
    });
  }

  return updated;
}

// ── Live Sponsor Ads (Zero-DDL persistent store backed by audit_events) ──────
export async function loadSponsorAds(activeOnly = false): Promise<SponsorAdRecord[]> {
  const rows = await db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.entityType, 'sponsor_ad'))
    .orderBy(desc(auditEvents.createdAt))
    .limit(200);

  const latestById = new Map<string, { deleted?: boolean; ad?: SponsorAdRecord }>();
  for (const row of rows) {
    const id = row.entityId;
    if (!id || latestById.has(id)) continue;
    const val = row.newValue as Record<string, unknown> | null;
    if (!val) continue;
    if (val.deleted === true) {
      latestById.set(id, { deleted: true });
      continue;
    }
    const ad: SponsorAdRecord = {
      id,
      sponsorName: String(val.sponsorName || ''),
      title: String(val.title || ''),
      subtitle: String(val.subtitle || ''),
      badgeLabel: String(val.badgeLabel || 'Sponsored Live'),
      imageUrl: isSafeHttpOrRelativeUrl(typeof val.imageUrl === 'string' ? val.imageUrl : null),
      ctaLabel: String(val.ctaLabel || 'Watch Live Ad'),
      targetUrl: isSafeHttpOrRelativeUrl(typeof val.targetUrl === 'string' ? val.targetUrl : null),
      liveSessionId: typeof val.liveSessionId === 'string' && val.liveSessionId ? val.liveSessionId : null,
      isLive: Boolean(val.isLive),
      active: Boolean(val.active),
      priority: Number.isFinite(Number(val.priority)) ? Number(val.priority) : 0,
      updatedAt: row.createdAt.toISOString(),
    };
    latestById.set(id, { ad });
  }

  const ads = Array.from(latestById.values())
    .filter((entry) => !entry.deleted && entry.ad)
    .map((entry) => entry.ad!)
    .filter((ad) => (activeOnly ? ad.active : true))
    .sort((a, b) => b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt));

  return ads;
}
