import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditEvents,
  ledgerEntries,
  notifications,
  platformSettings,
  traderProfiles,
} from '../db/schema.ts';
import { generateRef, logAuditEvent } from './security.ts';

export interface TraderSubscriptionState {
  phase: 'PENDING_APPROVAL' | 'TRIAL' | 'ACTIVE' | 'DUE_REMINDER' | 'GRACE_PERIOD' | 'RESTRICTED';
  canCommunicate: boolean;
  isRestricted: boolean;
  showMonthlyReminder: boolean;
  inGracePeriod: boolean;
  monthlyFee: string;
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
  traderTrialDays: number;
  billingDayOfMonth: number;
  gracePeriodDays: number;
  currencySymbol: string;
};

const DAY_MS = 86_400_000;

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
  // Always grant at least a full calendar month from the later of now / existing expiry
  const next = new Date(fromDate.getTime());
  const targetMonth = next.getMonth() + 1;
  next.setMonth(targetMonth);
  return next;
}

export function computeTraderSubscriptionState(
  trader: TraderSubFields,
  settings: SettingsSubFields,
  now: Date = new Date(),
): TraderSubscriptionState {
  const sym = settings.currencySymbol || 'GH₵';
  const monthlyFee = Number(settings.traderSubscriptionFee || '50').toFixed(2);
  const trialDays = Math.max(0, settings.traderTrialDays ?? 7);
  const reminderDay = Math.min(31, Math.max(1, settings.billingDayOfMonth ?? 29));
  const graceDays = Math.max(0, settings.gracePeriodDays ?? 3);

  const base = {
    monthlyFee,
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
      bannerMessage: `Your store is awaiting Head Admin approval. Once approved, you receive a ${trialDays}-day free trial.`,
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
      customerFacingLabel: 'Temporarily Unavailable — Limited Availability',
      bannerMessage: `Your trading communication is paused. Settle your monthly subscription (${sym} ${monthlyFee}) via Paystack MoMo or Collection Point cash to restore access.`,
    };
  }

  const paidThrough = trader.subscriptionRenewsAt ? new Date(trader.subscriptionRenewsAt) : null;
  const trialEnds = trader.trialEndsAt ? new Date(trader.trialEndsAt) : null;

  // Determine the active entitlement anchor date (paid cycle takes precedence over trial)
  const effectiveDue = paidThrough && (!trialEnds || paidThrough.getTime() >= trialEnds.getTime())
    ? paidThrough
    : trialEnds;

  const isReminderCalendarWindow = now.getDate() >= reminderDay;

  // Active paid subscription
  if (paidThrough && now.getTime() <= paidThrough.getTime()) {
    const msLeft = paidThrough.getTime() - now.getTime();
    const daysLeft = Math.ceil(msLeft / DAY_MS);
    const shouldRemind = isReminderCalendarWindow && daysLeft <= 10;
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
        ? `Monthly subscription reminder (${reminderDay}th cycle): Renew ${sym} ${monthlyFee} before ${paidThrough.toLocaleDateString()} to avoid the ${graceDays}-day grace period and communication pause.`
        : null,
    };
  }

  // Active 7-day free trial
  if (trialEnds && now.getTime() <= trialEnds.getTime()) {
    const daysLeftInTrial = Math.max(1, Math.ceil((trialEnds.getTime() - now.getTime()) / DAY_MS));
    const shouldRemind = isReminderCalendarWindow || daysLeftInTrial <= 2;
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
      bannerMessage: `Free trial active: ${daysLeftInTrial} day${daysLeftInTrial === 1 ? '' : 's'} remaining. Monthly subscription of ${sym} ${monthlyFee} starts after your trial (reminders begin on the ${reminderDay}th of each month).`,
    };
  }

  // If expired (or no date set yet), compute grace period end = effectiveDue + graceDays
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
        customerFacingLabel: 'Renewal Due Soon',
        bannerMessage: `Grace period active (${graceDaysRemaining} of ${graceDays} day${graceDays === 1 ? '' : 's'} left). Settle ${sym} ${monthlyFee} via Paystack MoMo or Collection Point cash before ${graceEnds.toLocaleDateString()} or customer messaging will be paused.`,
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
      customerFacingLabel: 'Limited Availability — Subscription Renewal Pending',
      bannerMessage: `Your ${graceDays}-day grace period has ended. You can still view awaiting and requested customers online, but you cannot reply, host live chat, or send purchase requests until your ${sym} ${monthlyFee} monthly subscription is settled and approved.`,
    };
  }

  // Approved trader with neither trialEndsAt nor subscriptionRenewsAt set — treat as restricted until settled or trial granted
  return {
    ...base,
    phase: 'RESTRICTED',
    canCommunicate: false,
    isRestricted: true,
    showMonthlyReminder: true,
    inGracePeriod: false,
    customerFacingLabel: 'Limited Availability — Subscription Renewal Pending',
    bannerMessage: `Settle your monthly subscription (${sym} ${monthlyFee}) via Paystack MoMo or Collection Point cash to unlock customer messaging and live selling.`,
  };
}

// Fire one monthly reminder notification per billing month starting on the configured day (e.g., 29th)
export async function maybeSendMonthlyTraderReminder(
  trader: typeof traderProfiles.$inferSelect,
  settings: SettingsSubFields,
  subState: TraderSubscriptionState,
): Promise<void> {
  if (!subState.showMonthlyReminder) return;
  const now = new Date();
  const cycleKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${subState.phase}`;
  const markerTitle =
    subState.phase === 'RESTRICTED'
      ? `Action Required: Account Paused (${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')})`
      : subState.phase === 'GRACE_PERIOD'
        ? `Grace Period Reminder (${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')})`
        : `Subscription Reminder (${settings.billingDayOfMonth}th · ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')})`;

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
      `Reminder (${cycleKey}): Please settle your monthly subscription (${settings.currencySymbol} ${subState.monthlyFee}) via Paystack MoMo or Collection Point cash.`,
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

  const now = new Date();
  const baseDate =
    trader.subscriptionRenewsAt && trader.subscriptionRenewsAt.getTime() > now.getTime()
      ? trader.subscriptionRenewsAt
      : now;
  const newRenewsAt = getNextMonthlyCycleEnd(baseDate);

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
    description: `Trader monthly subscription confirmed (${methodLabel}) — ${paymentRef}. Active through ${newRenewsAt.toLocaleDateString()}.`,
  });

  await executor.insert(notifications).values({
    userId: trader.userId,
    title: 'Subscription Active — Account Unlocked',
    message: `Your monthly subscription of ${settings.currencySymbol}${Number(amount).toFixed(2)} (${methodLabel}, ${paymentRef}) is approved. Full customer messaging and live market access are active through ${newRenewsAt.toLocaleDateString()}.`,
    linkPath: '/trader',
  });

  if (!skipAudit) {
    await logAuditEvent({
      actorUserId: actingUserId ?? null,
      actorRole: actingRole,
      action: 'TRADER_SUBSCRIPTION_ACTIVATED',
      entityType: 'trader_profiles',
      entityId: trader.marketId,
      previousValue: { subscriptionStatus: trader.subscriptionStatus, subscriptionRenewsAt: trader.subscriptionRenewsAt },
      newValue: { subscriptionStatus: 'ACTIVE', subscriptionRenewsAt: newRenewsAt.toISOString(), paymentRef, methodLabel, amount },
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
